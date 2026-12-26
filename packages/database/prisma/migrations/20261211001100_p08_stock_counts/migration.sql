BEGIN;

-- CreateTable
CREATE TABLE "StockCount" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "locationId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "reference" VARCHAR(80) NOT NULL,
    "counted" DECIMAL(21,6) NOT NULL,
    "expected" DECIMAL(21,6) NOT NULL,
    "variance" DECIMAL(21,6) NOT NULL,
    "documentId" UUID,
    "actorId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "idempotencyKey" UUID NOT NULL,
    "fingerprint" CHAR(64) NOT NULL,

    CONSTRAINT "StockCount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockReorderRule" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "locationId" UUID NOT NULL,
    "minimum" DECIMAL(21,6) NOT NULL,
    "target" DECIMAL(21,6) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockReorderRule_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StockCount_tenantId_companyId_date_idx" ON "StockCount"("tenantId", "companyId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "StockCount_tenantId_companyId_id_key" ON "StockCount"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "StockCount_tenantId_companyId_documentId_key" ON "StockCount"("tenantId", "companyId", "documentId");

-- CreateIndex
CREATE UNIQUE INDEX "StockCount_tenantId_companyId_idempotencyKey_key" ON "StockCount"("tenantId", "companyId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "StockReorderRule_tenantId_companyId_id_key" ON "StockReorderRule"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "StockReorderRule_tenantId_companyId_productId_locationId_key" ON "StockReorderRule"("tenantId", "companyId", "productId", "locationId");

-- AddForeignKey
ALTER TABLE "StockCount" ADD CONSTRAINT "StockCount_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockCount" ADD CONSTRAINT "StockCount_tenantId_companyId_productId_fkey" FOREIGN KEY ("tenantId", "companyId", "productId") REFERENCES "CatalogProduct"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockCount" ADD CONSTRAINT "StockCount_tenantId_companyId_locationId_fkey" FOREIGN KEY ("tenantId", "companyId", "locationId") REFERENCES "StockLocation"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockCount" ADD CONSTRAINT "StockCount_tenantId_companyId_documentId_fkey" FOREIGN KEY ("tenantId", "companyId", "documentId") REFERENCES "StockDocument"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockCount" ADD CONSTRAINT "StockCount_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "AuthIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockReorderRule" ADD CONSTRAINT "StockReorderRule_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockReorderRule" ADD CONSTRAINT "StockReorderRule_tenantId_companyId_productId_fkey" FOREIGN KEY ("tenantId", "companyId", "productId") REFERENCES "CatalogProduct"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockReorderRule" ADD CONSTRAINT "StockReorderRule_tenantId_companyId_locationId_fkey" FOREIGN KEY ("tenantId", "companyId", "locationId") REFERENCES "StockLocation"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "StockCount" ADD CHECK ("counted" >= 0 AND "expected" >= 0 AND "variance" = "counted" - "expected");
ALTER TABLE "StockCount" ADD CHECK (("variance" = 0) = ("documentId" IS NULL));
ALTER TABLE "StockReorderRule" ADD CHECK ("minimum" > 0 AND "target" >= "minimum");

ALTER TABLE "StockCount" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "StockCount" FORCE ROW LEVEL SECURITY;
ALTER TABLE "StockReorderRule" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "StockReorderRule" FORCE ROW LEVEL SECURITY;
GRANT SELECT ON "StockCount" TO erp_platform_organization;
GRANT SELECT, INSERT, UPDATE ON "StockReorderRule" TO erp_platform_organization;
CREATE POLICY stock_read ON "StockCount" FOR SELECT TO erp_platform_organization
  USING (stock_scope("tenantId","companyId",'view'));
CREATE POLICY stock_read ON "StockReorderRule" FOR SELECT TO erp_platform_organization
  USING (stock_scope("tenantId","companyId",'view'));
CREATE POLICY stock_admin ON "StockReorderRule" FOR ALL TO erp_platform_organization
  USING (stock_scope("tenantId","companyId",'admin'));
CREATE TRIGGER stock_count_immutable BEFORE UPDATE OR DELETE ON "StockCount" FOR EACH ROW EXECUTE FUNCTION stock_movement_immutable();

CREATE FUNCTION stock_count_post(tenant_arg uuid, company_arg uuid, product_arg uuid, location_arg uuid,
  date_arg date, reference_arg text, counted_arg numeric, expected_arg numeric, value_arg numeric, key_arg uuid, fingerprint_arg text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $count$
DECLARE
  prior "StockCount"%ROWTYPE;
  balance numeric;
  variance numeric;
  unit_id uuid;
  qty_precision integer;
  company_time_zone text;
  count_id uuid := gen_random_uuid();
  adjustment_id uuid;
BEGIN
  IF stock_scope(tenant_arg, company_arg, 'post') IS NOT TRUE OR stock_scope(tenant_arg, company_arg, 'create') IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Stock count posting unavailable';
  END IF;
  PERFORM ledger_lock(company_arg);
  SELECT * INTO prior FROM "StockCount" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "idempotencyKey" = key_arg;
  IF FOUND THEN
    IF prior."fingerprint" <> fingerprint_arg THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Count retry differs from the original'; END IF;
    RETURN prior."id";
  END IF;
  SELECT p."unitId",u."precision" INTO unit_id,qty_precision FROM "CatalogProduct" p JOIN "CatalogUnit" u ON u."id" = p."unitId"
    WHERE p."tenantId" = tenant_arg AND p."companyId" = company_arg AND p."id" = product_arg AND p."kind" = 'stockable' AND p."active" AND u."active";
  IF unit_id IS NULL OR counted_arg < 0 OR round(counted_arg,qty_precision) <> counted_arg
    OR NOT stock_location_active(tenant_arg,company_arg,location_arg) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Physical counts require an eligible product, location and base quantity';
  END IF;
  SELECT "timeZone" INTO company_time_zone FROM "OrgCompany" WHERE "tenantId" = tenant_arg AND "id" = company_arg;
  IF date_arg > (CURRENT_TIMESTAMP AT TIME ZONE company_time_zone)::date OR NOT EXISTS (
    SELECT 1 FROM "LedgerPeriod" p JOIN "LedgerYear" y ON y."id" = p."yearId" WHERE p."tenantId" = tenant_arg AND p."companyId" = company_arg
      AND p."closedAt" IS NULL AND y."closedAt" IS NULL AND date_arg BETWEEN p."start" AND p."end"
  ) OR EXISTS (SELECT 1 FROM "StockValuation" v WHERE v."tenantId" = tenant_arg AND v."companyId" = company_arg
    AND v."productId" = product_arg AND v."lastDate" > date_arg) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Count requires an open fiscal date on or after the last product event';
  END IF;
  SELECT "onHand" INTO balance FROM "StockBalance"
    WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "productId" = product_arg AND "locationId" = location_arg;
  balance := coalesce(balance,0);
  IF balance IS DISTINCT FROM expected_arg THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Stock changed after count basis was read';
  END IF;
  variance := counted_arg - balance;
  IF (variance > 0 AND (value_arg IS NULL OR value_arg < 0)) OR (variance <= 0 AND value_arg IS NOT NULL) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Supply value only for a positive count variance';
  END IF;
  IF variance <> 0 THEN
    adjustment_id := gen_random_uuid();
    INSERT INTO "StockDocument" ("id","tenantId","companyId","kind","date","reference","notes","idempotencyKey","fingerprint")
      VALUES (adjustment_id,tenant_arg,company_arg,'adjustment',date_arg,reference_arg,'Physical count variance',gen_random_uuid(),fingerprint_arg);
    INSERT INTO "StockDocumentLine" ("id","tenantId","companyId","documentId","position","productId","sourceId","destinationId",
      "quantity","unitId","baseQuantity","inboundValue")
      VALUES (gen_random_uuid(),tenant_arg,company_arg,adjustment_id,1,product_arg,
        CASE WHEN variance < 0 THEN location_arg END, CASE WHEN variance > 0 THEN location_arg END,
        abs(variance),unit_id,abs(variance),value_arg);
    PERFORM stock_post(tenant_arg,company_arg,adjustment_id);
  END IF;
  INSERT INTO "StockCount" ("id","tenantId","companyId","productId","locationId","date","reference","counted","expected",
    "variance","documentId","actorId","idempotencyKey","fingerprint")
    VALUES (count_id,tenant_arg,company_arg,product_arg,location_arg,date_arg,reference_arg,counted_arg,balance,variance,
      adjustment_id,org_actor(),key_arg,fingerprint_arg);
  RETURN count_id;
END
$count$;

CREATE FUNCTION stock_reorder_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $guard$
DECLARE qty_precision integer;
BEGIN
  PERFORM ledger_lock(NEW."companyId");
  IF NOT NEW."active" THEN RETURN NEW; END IF;
  SELECT u."precision" INTO qty_precision FROM "CatalogProduct" p JOIN "CatalogUnit" u ON u."id" = p."unitId"
    WHERE p."tenantId" = NEW."tenantId" AND p."companyId" = NEW."companyId" AND p."id" = NEW."productId"
      AND p."kind" = 'stockable' AND p."active" AND u."active";
  IF qty_precision IS NULL OR round(NEW."minimum",qty_precision) <> NEW."minimum" OR round(NEW."target",qty_precision) <> NEW."target"
    OR NOT stock_location_active(NEW."tenantId",NEW."companyId",NEW."locationId") THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Reorder rule requires eligible stock and supported quantities';
  END IF;
  RETURN NEW;
END
$guard$;
CREATE TRIGGER stock_reorder_guard BEFORE INSERT OR UPDATE ON "StockReorderRule" FOR EACH ROW EXECUTE FUNCTION stock_reorder_guard();

DO $scope$
DECLARE ns text := current_schema();
BEGIN
  EXECUTE format('ALTER FUNCTION stock_count_post(uuid,uuid,uuid,uuid,date,text,numeric,numeric,numeric,uuid,text) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION stock_reorder_guard() SET search_path TO pg_catalog, %I', ns);
END
$scope$;
REVOKE ALL ON FUNCTION stock_count_post(uuid,uuid,uuid,uuid,date,text,numeric,numeric,numeric,uuid,text), stock_reorder_guard() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION stock_count_post(uuid,uuid,uuid,uuid,date,text,numeric,numeric,numeric,uuid,text) TO erp_platform_organization;

COMMIT;
