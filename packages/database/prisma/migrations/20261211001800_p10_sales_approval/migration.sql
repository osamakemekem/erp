BEGIN;

ALTER TYPE "SalesDocumentStatus" ADD VALUE 'approved';
ALTER TABLE "SalesDocument" ADD COLUMN "approvedDate" date, ADD COLUMN "approvedBaseTotal" decimal(20,4);
ALTER TABLE "SalesDocument" DROP CONSTRAINT "SalesDocument_check";
ALTER TABLE "SalesDocument" ADD CONSTRAINT sales_document_state CHECK (
  ("kind" = 'quote' AND "quoteId" IS NULL AND "status"::text IN ('draft','sent','accepted','converted','cancelled')
    AND ("validThrough" IS NULL OR "validThrough" >= "date"))
  OR ("kind" = 'order' AND "validThrough" IS NULL AND "status"::text IN ('draft','submitted','cancelled','approved'))
);
ALTER TABLE "SalesDocument" ADD CONSTRAINT sales_document_approval CHECK (
  ("approvedDate" IS NULL AND "approvedBaseTotal" IS NULL AND "status"::text <> 'approved')
  OR ("kind" = 'order' AND "status"::text IN ('approved','cancelled') AND
    "approvedDate" IS NOT NULL AND "approvedDate" >= "date" AND "approvedBaseTotal" IS NOT NULL AND "approvedBaseTotal" >= 0)
);
CREATE INDEX "SalesDocument_tenantId_companyId_customerId_status_idx" ON "SalesDocument"("tenantId","companyId","customerId","status");
ALTER TABLE "SalesLine" ADD COLUMN "reservationId" uuid;
ALTER TABLE "SalesLine" ADD CONSTRAINT "SalesLine_tenantId_companyId_reservationId_fkey"
  FOREIGN KEY ("tenantId","companyId","reservationId") REFERENCES "StockReservation"("tenantId","companyId","id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE UNIQUE INDEX "SalesLine_tenantId_companyId_reservationId_key" ON "SalesLine"("tenantId","companyId","reservationId");

CREATE FUNCTION sales_approval_locations(tenant_arg uuid, company_arg uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER AS $locations$
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',l."id",'code',l."code",'name',l."name",'warehouse',w."name")
    ORDER BY w."code", l."code"),'[]'::jsonb)
  FROM "StockLocation" l JOIN "StockWarehouse" w ON w."id" = l."warehouseId"
  WHERE l."tenantId" = tenant_arg AND l."companyId" = company_arg AND l."active" AND w."active"
    AND sales_scope(tenant_arg,company_arg,'approve') IS TRUE AND org_feature_permitted(tenant_arg,'inventory')
    AND org_can(tenant_arg,'sales.approve',company_arg,w."branchId",false)
$locations$;

CREATE FUNCTION sales_approve(tenant_arg uuid, company_arg uuid, order_arg uuid, day_arg date, picks jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $approve$
DECLARE
  current_doc "SalesDocument"%ROWTYPE;
  customer "TradeContact"%ROWTYPE;
  line "SalesLine"%ROWTYPE;
  location_id uuid;
  reserved_id uuid;
  ready_stock_count int;
  base_quantity numeric;
  exchange numeric;
  order_total numeric;
  exposure numeric;
BEGIN
  IF sales_scope(tenant_arg,company_arg,'approve') IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Sales approval unavailable';
  END IF;
  PERFORM ledger_lock(company_arg);
  SELECT * INTO current_doc FROM "SalesDocument"
    WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "id" = order_arg AND "kind" = 'order';
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF current_doc."status" = 'approved' THEN
    IF current_doc."approvedDate" = day_arg AND picks = coalesce((
      SELECT jsonb_object_agg(l."id",r."locationId") FROM "SalesLine" l JOIN "StockReservation" r ON r."id" = l."reservationId"
        WHERE l."tenantId" = tenant_arg AND l."companyId" = company_arg AND l."documentId" = order_arg
    ),'{}'::jsonb) THEN RETURN order_arg; END IF;
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Sales approval retry differs';
  END IF;
  IF current_doc."status" <> 'submitted' OR day_arg < current_doc."date" THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Approve a submitted order on or after its business date';
  END IF;
  SELECT * INTO customer FROM "TradeContact" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg
    AND "id" = current_doc."customerId" AND "active" AND "customer";
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Sales approval requires an active customer'; END IF;
  SELECT exchange_rate INTO exchange FROM purchase_exchange(tenant_arg,company_arg,current_doc."currency",day_arg);
  SELECT round(sum("total") * exchange,4), count(*) FILTER (WHERE "snapshotKind" = 'stockable')
    INTO order_total, ready_stock_count FROM "SalesLine"
    WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "documentId" = order_arg;
  IF jsonb_typeof(picks) <> 'object' OR ready_stock_count <> (SELECT count(*) FROM jsonb_object_keys(picks)) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Choose a stock location for each stockable order line';
  END IF;
  IF customer."creditLimit" IS NOT NULL THEN
    SELECT coalesce(sum("approvedBaseTotal"),0) INTO exposure FROM "SalesDocument"
      WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "customerId" = customer."id" AND "status" = 'approved';
    IF exposure + order_total > customer."creditLimit" THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Sales order exceeds the available customer credit limit';
    END IF;
  END IF;
  FOR line IN SELECT * FROM "SalesLine" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg
    AND "documentId" = order_arg AND "snapshotKind" = 'stockable' ORDER BY "position"
  LOOP
    location_id := (picks ->> line."id"::text)::uuid;
    IF NOT EXISTS (
      SELECT 1 FROM "StockLocation" l JOIN "StockWarehouse" w ON w."id" = l."warehouseId"
      WHERE l."tenantId" = tenant_arg AND l."companyId" = company_arg AND l."id" = location_id AND l."active" AND w."active"
        AND org_can(tenant_arg,'sales.approve',company_arg,w."branchId",false)
        AND org_feature_permitted(tenant_arg,'inventory')
    ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Order line requires an eligible stock location'; END IF;
    base_quantity := line."quantity" * line."baseFactor";
    IF NOT EXISTS (
      SELECT 1 FROM "CatalogProduct" p JOIN "CatalogUnit" u ON u."id" = p."unitId"
      WHERE p."tenantId" = tenant_arg AND p."companyId" = company_arg AND p."id" = line."productId"
        AND p."active" AND p."kind" = 'stockable' AND u."active" AND round(base_quantity,u."precision") = base_quantity
    ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Stockable product or order quantity is unavailable'; END IF;
    PERFORM stock_apply_balance(tenant_arg,company_arg,line."productId",location_id,0,base_quantity);
    reserved_id := gen_random_uuid();
    INSERT INTO "StockReservation" ("id","tenantId","companyId","productId","locationId","quantity","idempotencyKey","fingerprint")
      VALUES (reserved_id,tenant_arg,company_arg,line."productId",location_id,base_quantity,reserved_id,
        encode(sha256(line."id"::text::bytea),'hex'));
    UPDATE "SalesLine" SET "reservationId" = reserved_id WHERE "id" = line."id";
  END LOOP;
  UPDATE "SalesDocument" SET "status" = 'approved', "approvedDate" = day_arg, "approvedBaseTotal" = order_total WHERE "id" = order_arg;
  RETURN order_arg;
END
$approve$;

CREATE FUNCTION sales_cancel_approved(tenant_arg uuid, company_arg uuid, order_arg uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $cancel$
DECLARE current_doc "SalesDocument"%ROWTYPE; reserved "StockReservation"%ROWTYPE;
BEGIN
  IF sales_scope(tenant_arg,company_arg,'approve') IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Sales cancellation unavailable';
  END IF;
  PERFORM ledger_lock(company_arg);
  SELECT * INTO current_doc FROM "SalesDocument"
    WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "id" = order_arg AND "kind" = 'order';
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF current_doc."status" = 'cancelled' AND current_doc."approvedDate" IS NOT NULL THEN RETURN order_arg; END IF;
  IF current_doc."status" <> 'approved' THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Only an approved order has stock commitments to release';
  END IF;
  FOR reserved IN SELECT r.* FROM "StockReservation" r JOIN "SalesLine" l ON l."reservationId" = r."id"
    WHERE l."tenantId" = tenant_arg AND l."companyId" = company_arg AND l."documentId" = order_arg AND r."releasedAt" IS NULL
  LOOP
    PERFORM stock_apply_balance(tenant_arg,company_arg,reserved."productId",reserved."locationId",0,reserved."consumed" - reserved."quantity");
    UPDATE "StockReservation" SET "releasedAt" = clock_timestamp() WHERE "id" = reserved."id";
  END LOOP;
  UPDATE "SalesDocument" SET "status" = 'cancelled' WHERE "id" = order_arg;
  RETURN order_arg;
END
$cancel$;

CREATE OR REPLACE FUNCTION stock_release(tenant_arg uuid, company_arg uuid, reservation_arg uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $release$
DECLARE reserved "StockReservation"%ROWTYPE;
BEGIN
  IF stock_scope(tenant_arg, company_arg, 'update') IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Stock reservation unavailable';
  END IF;
  PERFORM ledger_lock(company_arg);
  SELECT * INTO reserved FROM "StockReservation"
    WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "id" = reservation_arg;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF reserved."releasedAt" IS NULL THEN
    IF EXISTS (SELECT 1 FROM "SalesLine" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "reservationId" = reservation_arg) THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Release this reservation from the originating sales order';
    END IF;
    PERFORM stock_apply_balance(tenant_arg, company_arg, reserved."productId", reserved."locationId", 0, reserved."consumed" - reserved."quantity");
    UPDATE "StockReservation" SET "releasedAt" = clock_timestamp() WHERE "id" = reservation_arg;
  END IF;
  RETURN reservation_arg;
END
$release$;

CREATE FUNCTION sales_reservation_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $reserved$
BEGIN
  IF EXISTS (SELECT 1 FROM "SalesLine" WHERE "tenantId" = NEW."tenantId" AND "companyId" = NEW."companyId"
    AND "reservationId" = NEW."reservationId") THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Use the originating sales order to fulfill this reservation';
  END IF;
  RETURN NEW;
END
$reserved$;

CREATE TRIGGER preserve_sales_reservation BEFORE INSERT OR UPDATE OF "reservationId" ON "StockDocumentLine"
  FOR EACH ROW WHEN (NEW."reservationId" IS NOT NULL) EXECUTE FUNCTION sales_reservation_guard();

DO $scope$
DECLARE ns text := current_schema();
BEGIN
  EXECUTE format('ALTER FUNCTION sales_approval_locations(uuid,uuid) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION sales_approve(uuid,uuid,uuid,date,jsonb) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION sales_cancel_approved(uuid,uuid,uuid) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION sales_reservation_guard() SET search_path TO pg_catalog, %I', ns);
END
$scope$;
REVOKE ALL ON FUNCTION sales_approval_locations(uuid,uuid), sales_approve(uuid,uuid,uuid,date,jsonb),
  sales_cancel_approved(uuid,uuid,uuid), sales_reservation_guard() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION sales_approval_locations(uuid,uuid), sales_approve(uuid,uuid,uuid,date,jsonb),
  sales_cancel_approved(uuid,uuid,uuid) TO erp_platform_organization;

COMMIT;
