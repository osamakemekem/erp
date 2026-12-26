BEGIN;

-- CreateEnum
CREATE TYPE "SalesShipmentKind" AS ENUM ('delivery', 'returnGoods');

-- CreateTable
CREATE TABLE "SalesShipment" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "stockDocumentId" UUID,
    "kind" "SalesShipmentKind" NOT NULL,
    "number" VARCHAR(40) NOT NULL,
    "date" DATE NOT NULL,
    "reference" VARCHAR(80) NOT NULL,
    "idempotencyKey" UUID NOT NULL,
    "fingerprint" CHAR(64) NOT NULL,
    "actorId" UUID NOT NULL,

    CONSTRAINT "SalesShipment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SalesShipmentLine" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "shipmentId" UUID NOT NULL,
    "orderLineId" UUID NOT NULL,
    "originalLineId" UUID,
    "stockLineId" UUID,
    "quantity" DECIMAL(21,6) NOT NULL,

    CONSTRAINT "SalesShipmentLine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SalesShipment_tenantId_companyId_orderId_kind_idx" ON "SalesShipment"("tenantId", "companyId", "orderId", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "SalesShipment_tenantId_companyId_id_key" ON "SalesShipment"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "SalesShipment_tenantId_companyId_stockDocumentId_key" ON "SalesShipment"("tenantId", "companyId", "stockDocumentId");

-- CreateIndex
CREATE UNIQUE INDEX "SalesShipment_tenantId_companyId_idempotencyKey_key" ON "SalesShipment"("tenantId", "companyId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "SalesShipment_tenantId_companyId_number_key" ON "SalesShipment"("tenantId", "companyId", "number");

-- CreateIndex
CREATE INDEX "SalesShipmentLine_tenantId_companyId_orderLineId_idx" ON "SalesShipmentLine"("tenantId", "companyId", "orderLineId");

-- CreateIndex
CREATE INDEX "SalesShipmentLine_tenantId_companyId_originalLineId_idx" ON "SalesShipmentLine"("tenantId", "companyId", "originalLineId");

-- CreateIndex
CREATE UNIQUE INDEX "SalesShipmentLine_tenantId_companyId_id_key" ON "SalesShipmentLine"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "SalesShipmentLine_tenantId_companyId_stockLineId_key" ON "SalesShipmentLine"("tenantId", "companyId", "stockLineId");

-- AddForeignKey
ALTER TABLE "SalesShipment" ADD CONSTRAINT "SalesShipment_tenantId_companyId_orderId_fkey" FOREIGN KEY ("tenantId", "companyId", "orderId") REFERENCES "SalesDocument"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesShipment" ADD CONSTRAINT "SalesShipment_tenantId_companyId_stockDocumentId_fkey" FOREIGN KEY ("tenantId", "companyId", "stockDocumentId") REFERENCES "StockDocument"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesShipmentLine" ADD CONSTRAINT "SalesShipmentLine_tenantId_companyId_shipmentId_fkey" FOREIGN KEY ("tenantId", "companyId", "shipmentId") REFERENCES "SalesShipment"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesShipmentLine" ADD CONSTRAINT "SalesShipmentLine_tenantId_companyId_orderLineId_fkey" FOREIGN KEY ("tenantId", "companyId", "orderLineId") REFERENCES "SalesLine"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesShipmentLine" ADD CONSTRAINT "SalesShipmentLine_tenantId_companyId_originalLineId_fkey" FOREIGN KEY ("tenantId", "companyId", "originalLineId") REFERENCES "SalesShipmentLine"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesShipmentLine" ADD CONSTRAINT "SalesShipmentLine_tenantId_companyId_stockLineId_fkey" FOREIGN KEY ("tenantId", "companyId", "stockLineId") REFERENCES "StockDocumentLine"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "SalesShipmentLine" ADD CONSTRAINT sales_shipment_positive_quantity CHECK ("quantity" > 0);
ALTER TABLE "SalesShipment" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SalesShipment" FORCE ROW LEVEL SECURITY;
ALTER TABLE "SalesShipmentLine" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SalesShipmentLine" FORCE ROW LEVEL SECURITY;
CREATE POLICY sales_shipment_read ON "SalesShipment" FOR SELECT TO erp_platform_organization
  USING (sales_scope("tenantId","companyId",'view'));
CREATE POLICY sales_shipment_line_read ON "SalesShipmentLine" FOR SELECT TO erp_platform_organization
  USING (sales_scope("tenantId","companyId",'view'));
GRANT SELECT ON "SalesShipment", "SalesShipmentLine" TO erp_platform_organization;

CREATE OR REPLACE FUNCTION stock_document_post_permitted(tenant_arg uuid, company_arg uuid, document_arg uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $scope$
  SELECT stock_scope(tenant_arg,company_arg,'post') IS TRUE OR (
    org_feature_permitted(tenant_arg,'inventory') AND (
      (purchase_scope(tenant_arg,company_arg,'post') IS TRUE AND (
        EXISTS (SELECT 1 FROM "PurchaseReceipt" r WHERE r."tenantId" = tenant_arg AND r."companyId" = company_arg AND r."stockDocumentId" = document_arg)
        OR EXISTS (SELECT 1 FROM "PurchaseReturn" r WHERE r."tenantId" = tenant_arg AND r."companyId" = company_arg AND r."stockDocumentId" = document_arg)
      ))
      OR (sales_scope(tenant_arg,company_arg,'post') IS TRUE AND EXISTS (
        SELECT 1 FROM "SalesShipment" s WHERE s."tenantId" = tenant_arg AND s."companyId" = company_arg AND s."stockDocumentId" = document_arg
      ))
    )
  )
$scope$;

DROP TRIGGER preserve_sales_reservation ON "StockDocumentLine";

CREATE OR REPLACE FUNCTION sales_reservation_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $reserved$
BEGIN
  IF EXISTS (SELECT 1 FROM "SalesLine" WHERE "tenantId" = NEW."tenantId" AND "companyId" = NEW."companyId"
    AND "reservationId" = NEW."reservationId") AND NOT EXISTS (
      SELECT 1 FROM "SalesShipment" s JOIN "SalesLine" l ON l."documentId" = s."orderId"
      WHERE s."tenantId" = NEW."tenantId" AND s."companyId" = NEW."companyId" AND s."stockDocumentId" = NEW."documentId"
        AND s."kind" = 'delivery' AND l."reservationId" = NEW."reservationId" AND l."productId" = NEW."productId"
    ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Use the originating sales order to fulfill this reservation'; END IF;
  IF EXISTS (SELECT 1 FROM "SalesShipmentLine" WHERE "tenantId" = NEW."tenantId" AND "companyId" = NEW."companyId"
    AND "stockLineId" = NEW."originalLineId") AND NOT EXISTS (
      SELECT 1 FROM "SalesShipment" s JOIN "SalesShipmentLine" l ON l."stockLineId" = NEW."originalLineId"
      JOIN "SalesShipment" origin ON origin."id" = l."shipmentId" AND origin."orderId" = s."orderId"
      WHERE s."tenantId" = NEW."tenantId" AND s."companyId" = NEW."companyId" AND s."stockDocumentId" = NEW."documentId"
        AND s."kind" = 'returnGoods' AND origin."kind" = 'delivery'
    ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Use a sales return to reverse a sales delivery'; END IF;
  RETURN NEW;
END
$reserved$;
CREATE TRIGGER preserve_sales_reservation BEFORE INSERT OR UPDATE OF "reservationId","originalLineId" ON "StockDocumentLine"
  FOR EACH ROW WHEN (NEW."reservationId" IS NOT NULL OR NEW."originalLineId" IS NOT NULL)
  EXECUTE FUNCTION sales_reservation_guard();

CREATE FUNCTION sales_post_shipment(tenant_arg uuid,company_arg uuid,order_arg uuid,kind_arg "SalesShipmentKind",key_arg uuid,
  fingerprint_arg text,day_arg date,reference_arg text,payload jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER AS $shipment$
DECLARE
  order_doc "SalesDocument"%ROWTYPE;
  existing "SalesShipment"%ROWTYPE;
  source_line "SalesShipmentLine"%ROWTYPE;
  order_line "SalesLine"%ROWTYPE;
  source_stock "StockDocumentLine"%ROWTYPE;
  item record;
  shipment_id uuid := gen_random_uuid();
  stock_document_id uuid;
  stock_line_id uuid;
  qty numeric;
  base_qty numeric;
  previously_posted numeric;
  base_unit_id uuid;
  location_id uuid;
  document_ref text;
  original_id uuid;
BEGIN
  IF sales_scope(tenant_arg,company_arg,'post') IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Sales posting unavailable';
  END IF;
  PERFORM ledger_lock(company_arg);
  SELECT * INTO existing FROM "SalesShipment" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "idempotencyKey" = key_arg;
  IF FOUND THEN
    IF existing."fingerprint" <> fingerprint_arg THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Sales shipment retry differs';
    END IF;
    RETURN existing."id";
  END IF;
  SELECT * INTO order_doc FROM "SalesDocument"
    WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "id" = order_arg AND "kind" = 'order';
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF order_doc."status" <> 'approved' OR day_arg < order_doc."approvedDate" OR jsonb_array_length(payload) NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Shipment requires an approved order, date and lines';
  END IF;
  PERFORM purchase_exchange(tenant_arg,company_arg,(SELECT "baseCurrency" FROM "OrgCompany" WHERE "id" = company_arg),day_arg);
  document_ref := document_number(tenant_arg,company_arg,CASE WHEN kind_arg = 'delivery' THEN 'SD' ELSE 'SR' END,day_arg);
  INSERT INTO "SalesShipment" ("id","tenantId","companyId","orderId","kind","number","date","reference","idempotencyKey","fingerprint","actorId")
    VALUES (shipment_id,tenant_arg,company_arg,order_arg,kind_arg,document_ref,day_arg,reference_arg,key_arg,fingerprint_arg,org_actor());
  FOR item IN SELECT value,ordinality FROM jsonb_array_elements(payload) WITH ORDINALITY LOOP
    qty := (item.value->>'quantity')::numeric;
    original_id := (item.value->>'lineId')::uuid;
    IF kind_arg = 'returnGoods' THEN
      SELECT l.* INTO source_line FROM "SalesShipmentLine" l JOIN "SalesShipment" s ON s."id" = l."shipmentId"
        WHERE l."tenantId" = tenant_arg AND l."companyId" = company_arg AND l."id" = original_id
          AND s."orderId" = order_arg AND s."kind" = 'delivery' AND s."date" <= day_arg;
      IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Return must match an original delivery line'; END IF;
      SELECT coalesce(sum(l."quantity"),0) INTO previously_posted FROM "SalesShipmentLine" l
        WHERE l."tenantId" = tenant_arg AND l."companyId" = company_arg AND l."originalLineId" = original_id;
      IF qty + previously_posted > source_line."quantity" THEN
        RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Return exceeds the remaining delivery quantity';
      END IF;
      SELECT * INTO order_line FROM "SalesLine" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "id" = source_line."orderLineId";
    ELSE
      SELECT * INTO order_line FROM "SalesLine"
        WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "id" = original_id AND "documentId" = order_arg;
      IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Delivery line must belong to the sales order'; END IF;
      SELECT coalesce(sum(l."quantity"),0) INTO previously_posted FROM "SalesShipmentLine" l
        WHERE l."tenantId" = tenant_arg AND l."companyId" = company_arg AND l."orderLineId" = original_id AND l."originalLineId" IS NULL;
      IF qty + previously_posted > order_line."quantity" THEN
        RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Delivery exceeds the remaining order quantity';
      END IF;
    END IF;
    IF qty IS NULL OR qty <= 0 OR round(qty,(SELECT "precision" FROM "CatalogUnit" WHERE "id" = order_line."unitId")) <> qty THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Shipment has an unsupported quantity';
    END IF;
    stock_line_id := NULL;
    IF order_line."snapshotKind" = 'stockable' THEN
      IF org_feature_permitted(tenant_arg,'inventory') IS NOT TRUE THEN
        RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Inventory is unavailable';
      END IF;
      IF kind_arg = 'delivery' THEN
        SELECT r."locationId" INTO location_id FROM "StockReservation" r
          WHERE r."id" = order_line."reservationId" AND r."releasedAt" IS NULL;
        SELECT "unitId" INTO base_unit_id FROM "CatalogProduct" WHERE "id" = order_line."productId";
      ELSE
        SELECT * INTO source_stock FROM "StockDocumentLine" WHERE "id" = source_line."stockLineId";
        location_id := source_stock."sourceId";
        base_unit_id := source_stock."unitId";
      END IF;
      IF NOT EXISTS (
        SELECT 1 FROM "StockLocation" l JOIN "StockWarehouse" w ON w."id" = l."warehouseId"
          WHERE l."id" = location_id AND l."tenantId" = tenant_arg AND l."companyId" = company_arg
            AND org_can(tenant_arg,'sales.post',company_arg,w."branchId",false)
      ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Shipment has no available stock location'; END IF;
      IF stock_document_id IS NULL THEN
        stock_document_id := gen_random_uuid();
        INSERT INTO "StockDocument" ("id","tenantId","companyId","kind","date","reference","idempotencyKey","fingerprint")
          VALUES (stock_document_id,tenant_arg,company_arg,
            CASE WHEN kind_arg = 'delivery' THEN 'delivery'::"StockDocumentKind" ELSE 'deliveryReturn'::"StockDocumentKind" END,
            day_arg,document_ref,stock_document_id,fingerprint_arg);
        UPDATE "SalesShipment" SET "stockDocumentId" = stock_document_id WHERE "id" = shipment_id;
      END IF;
      stock_line_id := gen_random_uuid();
      base_qty := qty * order_line."baseFactor";
      INSERT INTO "StockDocumentLine" ("id","tenantId","companyId","documentId","position","productId","quantity","unitId","baseQuantity",
        "sourceId","destinationId","reservationId","originalLineId")
        VALUES (stock_line_id,tenant_arg,company_arg,stock_document_id,item.ordinality,order_line."productId",base_qty,base_unit_id,base_qty,
          CASE WHEN kind_arg = 'delivery' THEN location_id END,CASE WHEN kind_arg = 'returnGoods' THEN location_id END,
          CASE WHEN kind_arg = 'delivery' THEN order_line."reservationId" END,
          CASE WHEN kind_arg = 'returnGoods' THEN source_line."stockLineId" END);
    END IF;
    INSERT INTO "SalesShipmentLine" ("id","tenantId","companyId","shipmentId","orderLineId","originalLineId","stockLineId","quantity")
      VALUES (gen_random_uuid(),tenant_arg,company_arg,shipment_id,order_line."id",
        CASE WHEN kind_arg = 'returnGoods' THEN original_id END,stock_line_id,qty);
  END LOOP;
  IF stock_document_id IS NOT NULL THEN PERFORM stock_post(tenant_arg,company_arg,stock_document_id); END IF;
  RETURN shipment_id;
END
$shipment$;

CREATE FUNCTION sales_guard_shipped_cancellation() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $cancel$
BEGIN
  IF NEW."kind" = 'order' AND OLD."status" = 'approved' AND NEW."status" = 'cancelled' AND EXISTS (
    SELECT 1 FROM "SalesShipment" WHERE "tenantId" = OLD."tenantId" AND "companyId" = OLD."companyId" AND "orderId" = OLD."id"
  ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'The order already has posted fulfillment'; END IF;
  RETURN NEW;
END
$cancel$;
CREATE TRIGGER sales_guard_shipped_cancellation BEFORE UPDATE OF "status" ON "SalesDocument"
  FOR EACH ROW EXECUTE FUNCTION sales_guard_shipped_cancellation();

DO $scope$
DECLARE ns text := current_schema();
BEGIN
  EXECUTE format('ALTER FUNCTION stock_document_post_permitted(uuid,uuid,uuid) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION sales_reservation_guard() SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION sales_guard_shipped_cancellation() SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION sales_post_shipment(uuid,uuid,uuid,"SalesShipmentKind",uuid,text,date,text,jsonb) SET search_path TO pg_catalog, %I', ns);
END
$scope$;
REVOKE ALL ON FUNCTION sales_guard_shipped_cancellation(),
  sales_post_shipment(uuid,uuid,uuid,"SalesShipmentKind",uuid,text,date,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION sales_post_shipment(uuid,uuid,uuid,"SalesShipmentKind",uuid,text,date,text,jsonb) TO erp_platform_organization;

COMMIT;
