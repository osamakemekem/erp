BEGIN;

CREATE TABLE "SupplierPrice" (
  "id" uuid PRIMARY KEY,
  "tenantId" uuid NOT NULL,
  "companyId" uuid NOT NULL,
  "supplierId" uuid NOT NULL,
  "productId" uuid NOT NULL,
  "unitId" uuid NOT NULL,
  "currency" char(3) NOT NULL,
  "effectiveFrom" date NOT NULL,
  "effectiveThrough" date,
  "unitPrice" decimal(19,4) NOT NULL CHECK ("unitPrice" >= 0),
  CHECK ("effectiveThrough" >= "effectiveFrom"),
  CONSTRAINT "SupplierPrice_effective_key" UNIQUE ("tenantId","companyId","supplierId","productId","unitId","currency","effectiveFrom"),
  FOREIGN KEY ("tenantId","companyId","supplierId") REFERENCES "TradeContact" ("tenantId","companyId","id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("tenantId","companyId","productId") REFERENCES "CatalogProduct" ("tenantId","companyId","id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("tenantId","companyId","unitId") REFERENCES "CatalogUnit" ("tenantId","companyId","id") ON DELETE RESTRICT ON UPDATE CASCADE
);
ALTER TABLE "SupplierPrice" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SupplierPrice" FORCE ROW LEVEL SECURITY;
GRANT SELECT ON "SupplierPrice" TO erp_platform_organization;
CREATE POLICY supplier_price_read ON "SupplierPrice" FOR SELECT TO erp_platform_organization
  USING (purchase_scope("tenantId","companyId",'view'));

CREATE FUNCTION purchase_save_price(tenant_arg uuid, company_arg uuid, supplier_arg uuid, product_arg uuid, unit_arg uuid,
  currency_arg text, start_arg date, end_arg date, price_arg numeric)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $price$
DECLARE price_id uuid;
BEGIN
  IF purchase_scope(tenant_arg,company_arg,'update') IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Supplier price unavailable';
  END IF;
  PERFORM ledger_lock(company_arg);
  IF NOT EXISTS (SELECT 1 FROM "TradeContact" c WHERE c."tenantId" = tenant_arg AND c."companyId" = company_arg
    AND c."id" = supplier_arg AND c."supplier" AND c."active") THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Price needs an active supplier';
  END IF;
  PERFORM purchase_product_line(tenant_arg,company_arg,product_arg,unit_arg,1);
  INSERT INTO "SupplierPrice" ("id","tenantId","companyId","supplierId","productId","unitId","currency","effectiveFrom","effectiveThrough","unitPrice")
    VALUES (gen_random_uuid(),tenant_arg,company_arg,supplier_arg,product_arg,unit_arg,currency_arg,start_arg,end_arg,price_arg)
    ON CONFLICT ON CONSTRAINT "SupplierPrice_effective_key" DO UPDATE
    SET "effectiveThrough" = excluded."effectiveThrough", "unitPrice" = excluded."unitPrice"
    RETURNING "id" INTO price_id;
  RETURN price_id;
END
$price$;

CREATE FUNCTION purchase_snapshot_supplier_price() RETURNS trigger LANGUAGE plpgsql AS $price$
BEGIN
  SELECT p."unitPrice" INTO NEW."unitPrice"
    FROM "PurchaseOrder" o JOIN "SupplierPrice" p
      ON p."tenantId" = o."tenantId" AND p."companyId" = o."companyId" AND p."supplierId" = o."supplierId"
      AND p."currency" = o."currency" AND p."productId" = NEW."productId" AND p."unitId" = NEW."unitId"
    WHERE o."id" = NEW."orderId" AND o."tenantId" = NEW."tenantId" AND o."companyId" = NEW."companyId"
      AND p."effectiveFrom" <= o."date" AND (p."effectiveThrough" IS NULL OR p."effectiveThrough" >= o."date")
    ORDER BY p."effectiveFrom" DESC LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'No effective supplier price for the order line';
  END IF;
  RETURN NEW;
END
$price$;

CREATE TRIGGER purchase_snapshot_supplier_price BEFORE INSERT ON "PurchaseOrderLine"
  FOR EACH ROW WHEN (NEW."unitPrice" IS NULL) EXECUTE FUNCTION purchase_snapshot_supplier_price();

DO $scope$
DECLARE ns text := current_schema();
BEGIN
  EXECUTE format('ALTER FUNCTION purchase_save_price(uuid,uuid,uuid,uuid,uuid,text,date,date,numeric) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION purchase_snapshot_supplier_price() SET search_path TO pg_catalog, %I', ns);
END
$scope$;
REVOKE ALL ON FUNCTION purchase_save_price(uuid,uuid,uuid,uuid,uuid,text,date,date,numeric), purchase_snapshot_supplier_price() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION purchase_save_price(uuid,uuid,uuid,uuid,uuid,text,date,date,numeric) TO erp_platform_organization;

COMMIT;
