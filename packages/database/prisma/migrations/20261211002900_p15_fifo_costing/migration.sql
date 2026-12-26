BEGIN;

-- CreateEnum
CREATE TYPE "StockCostMethod" AS ENUM ('weightedAverage', 'fifo');

-- AlterTable
ALTER TABLE "CatalogProduct" ADD COLUMN     "costMethod" "StockCostMethod" NOT NULL DEFAULT 'weightedAverage';

-- CreateTable
CREATE TABLE "StockCostLayer" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "locationId" UUID NOT NULL,
    "originLineId" UUID NOT NULL,
    "createdLineId" UUID NOT NULL,
    "receivedAt" DATE NOT NULL,
    "receivedSequence" BIGINT NOT NULL,
    "remainingQuantity" DECIMAL(21,6) NOT NULL,
    "remainingValue" DECIMAL(20,4) NOT NULL,

    CONSTRAINT "StockCostLayer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockCostAllocation" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "lineId" UUID NOT NULL,
    "layerId" UUID NOT NULL,
    "returnedFromId" UUID,
    "quantity" DECIMAL(21,6) NOT NULL,
    "value" DECIMAL(20,4) NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "StockCostAllocation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "stock_cost_layer_fifo_lookup_idx" ON "StockCostLayer"("tenantId", "companyId", "productId", "locationId", "receivedAt", "receivedSequence");

-- CreateIndex
CREATE INDEX "StockCostLayer_tenantId_companyId_createdLineId_idx" ON "StockCostLayer"("tenantId", "companyId", "createdLineId");

-- CreateIndex
CREATE UNIQUE INDEX "StockCostLayer_tenantId_companyId_id_key" ON "StockCostLayer"("tenantId", "companyId", "id");

-- CreateIndex
CREATE INDEX "stock_cost_allocation_return_idx" ON "StockCostAllocation"("tenantId", "companyId", "returnedFromId");

-- CreateIndex
CREATE UNIQUE INDEX "StockCostAllocation_tenantId_companyId_id_key" ON "StockCostAllocation"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_cost_allocation_line_position_key" ON "StockCostAllocation"("tenantId", "companyId", "lineId", "position");

-- AddForeignKey
ALTER TABLE "StockCostLayer" ADD CONSTRAINT "StockCostLayer_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockCostLayer" ADD CONSTRAINT "StockCostLayer_tenantId_companyId_productId_fkey" FOREIGN KEY ("tenantId", "companyId", "productId") REFERENCES "CatalogProduct"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockCostLayer" ADD CONSTRAINT "StockCostLayer_tenantId_companyId_locationId_fkey" FOREIGN KEY ("tenantId", "companyId", "locationId") REFERENCES "StockLocation"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockCostLayer" ADD CONSTRAINT "StockCostLayer_tenantId_companyId_originLineId_fkey" FOREIGN KEY ("tenantId", "companyId", "originLineId") REFERENCES "StockDocumentLine"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockCostLayer" ADD CONSTRAINT "StockCostLayer_tenantId_companyId_createdLineId_fkey" FOREIGN KEY ("tenantId", "companyId", "createdLineId") REFERENCES "StockDocumentLine"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockCostAllocation" ADD CONSTRAINT "StockCostAllocation_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockCostAllocation" ADD CONSTRAINT "StockCostAllocation_tenantId_companyId_lineId_fkey" FOREIGN KEY ("tenantId", "companyId", "lineId") REFERENCES "StockDocumentLine"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockCostAllocation" ADD CONSTRAINT "StockCostAllocation_tenantId_companyId_layerId_fkey" FOREIGN KEY ("tenantId", "companyId", "layerId") REFERENCES "StockCostLayer"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockCostAllocation" ADD CONSTRAINT "StockCostAllocation_tenantId_companyId_returnedFromId_fkey" FOREIGN KEY ("tenantId", "companyId", "returnedFromId") REFERENCES "StockCostAllocation"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "StockCostLayer" ADD CONSTRAINT stock_cost_layer_remaining CHECK (
  "remainingQuantity" >= 0 AND "remainingValue" >= 0 AND ("remainingQuantity" > 0 OR "remainingValue" = 0)
);
ALTER TABLE "StockCostAllocation" ADD CONSTRAINT stock_cost_allocation_amounts CHECK ("quantity" > 0 AND "value" >= 0 AND "position" > 0);
CREATE SEQUENCE stock_cost_receipt_sequence;
ALTER TABLE "StockCostLayer" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "StockCostLayer" FORCE ROW LEVEL SECURITY;
ALTER TABLE "StockCostAllocation" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "StockCostAllocation" FORCE ROW LEVEL SECURITY;
GRANT SELECT ON "StockCostLayer","StockCostAllocation" TO erp_platform_organization;
CREATE POLICY stock_layers_read ON "StockCostLayer" FOR SELECT TO erp_platform_organization
  USING (stock_scope("tenantId","companyId",'view'));
CREATE POLICY stock_allocations_read ON "StockCostAllocation" FOR SELECT TO erp_platform_organization
  USING (stock_scope("tenantId","companyId",'view'));

CREATE FUNCTION stock_cost_method(tenant_arg uuid, company_arg uuid, product_arg uuid)
RETURNS "StockCostMethod" LANGUAGE sql STABLE SECURITY DEFINER AS $method$
  SELECT "costMethod" FROM "CatalogProduct"
    WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND id = product_arg AND kind = 'stockable'
      AND stock_scope(tenant_arg,company_arg,'view') IS TRUE
$method$;

CREATE FUNCTION stock_set_cost_method(tenant_arg uuid, company_arg uuid, product_arg uuid, method_arg "StockCostMethod")
RETURNS "StockCostMethod" LANGUAGE plpgsql SECURITY DEFINER AS $method$
DECLARE
  current_method "StockCostMethod";
BEGIN
  IF stock_scope(tenant_arg,company_arg,'admin') IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Inventory costing setup unavailable';
  END IF;
  PERFORM ledger_lock(company_arg);
  SELECT "costMethod" INTO current_method FROM "CatalogProduct"
    WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND id = product_arg AND kind = 'stockable';
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF current_method = method_arg THEN RETURN current_method; END IF;
  IF EXISTS (
    SELECT 1 FROM "StockDocumentLine" l JOIN "StockMovement" m
      ON m."tenantId" = l."tenantId" AND m."companyId" = l."companyId" AND m."lineId" = l.id
      WHERE l."tenantId" = tenant_arg AND l."companyId" = company_arg AND l."productId" = product_arg
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Costing method is fixed after the first posted stock movement';
  END IF;
  UPDATE "CatalogProduct" SET "costMethod" = method_arg WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND id = product_arg;
  RETURN method_arg;
END
$method$;

CREATE FUNCTION stock_fifo_post(line_arg "StockDocumentLine", kind_arg "StockDocumentKind", date_arg date)
RETURNS numeric LANGUAGE plpgsql AS $fifo$
DECLARE
  layer "StockCostLayer"%ROWTYPE;
  allocation record;
  outstanding numeric := line_arg."baseQuantity";
  total_value numeric := 0;
  quantity_to_use numeric;
  applied_value numeric;
  available_quantity numeric;
  available_value numeric;
  part_position int := 0;
BEGIN
  IF line_arg."sourceId" IS NOT NULL THEN
    FOR layer IN
      SELECT * FROM "StockCostLayer" f WHERE f."tenantId" = line_arg."tenantId" AND f."companyId" = line_arg."companyId"
        AND f."productId" = line_arg."productId" AND f."locationId" = line_arg."sourceId" AND f."remainingQuantity" > 0
        AND (kind_arg <> 'receiptReturn' OR f."originLineId" = line_arg."originalLineId")
      ORDER BY f."receivedAt", f."receivedSequence", f.id
    LOOP
      quantity_to_use := least(outstanding, layer."remainingQuantity");
      applied_value := CASE WHEN quantity_to_use = layer."remainingQuantity" THEN layer."remainingValue"
        ELSE least(layer."remainingValue", round(layer."remainingValue" * quantity_to_use / layer."remainingQuantity",4)) END;

      UPDATE "StockCostLayer" SET "remainingQuantity" = "remainingQuantity" - quantity_to_use,
        "remainingValue" = "remainingValue" - applied_value WHERE id = layer.id;
      part_position := part_position + 1;
      INSERT INTO "StockCostAllocation" (id,"tenantId","companyId","lineId","layerId",quantity,value,position)
        VALUES (gen_random_uuid(),line_arg."tenantId",line_arg."companyId",line_arg.id,layer.id,quantity_to_use,applied_value,part_position);

      IF kind_arg = 'transfer' THEN
        INSERT INTO "StockCostLayer" (id,"tenantId","companyId","productId","locationId","originLineId","createdLineId","receivedAt",
          "receivedSequence","remainingQuantity","remainingValue")
        VALUES (gen_random_uuid(),line_arg."tenantId",line_arg."companyId",line_arg."productId",line_arg."destinationId",layer."originLineId",
          line_arg.id,layer."receivedAt",layer."receivedSequence",quantity_to_use,applied_value);
      END IF;
      outstanding := outstanding - quantity_to_use;
      total_value := total_value + applied_value;
      EXIT WHEN outstanding = 0;
    END LOOP;
  ELSIF kind_arg = 'deliveryReturn' THEN
    FOR allocation IN
      SELECT a.id, a."layerId", a.quantity - coalesce(r.quantity,0) AS quantity, a.value - coalesce(r.value,0) AS value,
        f."originLineId", f."receivedAt", f."receivedSequence"
      FROM "StockCostAllocation" a JOIN "StockCostLayer" f
        ON f."tenantId" = a."tenantId" AND f."companyId" = a."companyId" AND f.id = a."layerId"
      LEFT JOIN LATERAL (
        SELECT sum(q.quantity) AS quantity, sum(q.value) AS value FROM "StockCostAllocation" q
        WHERE q."tenantId" = a."tenantId" AND q."companyId" = a."companyId" AND q."returnedFromId" = a.id
      ) r ON true
      WHERE a."tenantId" = line_arg."tenantId" AND a."companyId" = line_arg."companyId"
        AND a."lineId" = line_arg."originalLineId" AND a."returnedFromId" IS NULL AND a.quantity > coalesce(r.quantity,0)
      ORDER BY a.position
    LOOP
      available_quantity := allocation.quantity;
      available_value := allocation.value;
      quantity_to_use := least(outstanding, available_quantity);
      applied_value := CASE WHEN quantity_to_use = available_quantity THEN available_value
        ELSE least(available_value, round(available_value * quantity_to_use / available_quantity,4)) END;
      part_position := part_position + 1;

      INSERT INTO "StockCostAllocation" (id,"tenantId","companyId","lineId","layerId","returnedFromId",quantity,value,position)
        VALUES (gen_random_uuid(),line_arg."tenantId",line_arg."companyId",line_arg.id,allocation."layerId",allocation.id,
          quantity_to_use,applied_value,part_position);
      INSERT INTO "StockCostLayer" (id,"tenantId","companyId","productId","locationId","originLineId","createdLineId","receivedAt",
        "receivedSequence","remainingQuantity","remainingValue")
      VALUES (gen_random_uuid(),line_arg."tenantId",line_arg."companyId",line_arg."productId",line_arg."destinationId",allocation."originLineId",
        line_arg.id,allocation."receivedAt",allocation."receivedSequence",quantity_to_use,applied_value);
      outstanding := outstanding - quantity_to_use;
      total_value := total_value + applied_value;
      EXIT WHEN outstanding = 0;
    END LOOP;
  ELSE
    INSERT INTO "StockCostLayer" (id,"tenantId","companyId","productId","locationId","originLineId","createdLineId","receivedAt",
      "receivedSequence","remainingQuantity","remainingValue")
    VALUES (gen_random_uuid(),line_arg."tenantId",line_arg."companyId",line_arg."productId",line_arg."destinationId",line_arg.id,
      line_arg.id,date_arg,nextval('stock_cost_receipt_sequence'),outstanding,line_arg."inboundValue");
    total_value := line_arg."inboundValue";
    outstanding := 0;
  END IF;
  IF outstanding <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'FIFO layers do not cover the requested quantity at this location';
  END IF;
  RETURN total_value;
END
$fifo$;

DO $scope$ DECLARE ns text := current_schema(); BEGIN
  EXECUTE format('ALTER FUNCTION stock_cost_method(uuid,uuid,uuid) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION stock_set_cost_method(uuid,uuid,uuid,"StockCostMethod") SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION stock_fifo_post("StockDocumentLine","StockDocumentKind",date) SET search_path TO pg_catalog, %I', ns);
END $scope$;
REVOKE ALL ON FUNCTION stock_cost_method(uuid,uuid,uuid),stock_set_cost_method(uuid,uuid,uuid,"StockCostMethod"),
  stock_fifo_post("StockDocumentLine","StockDocumentKind",date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION stock_cost_method(uuid,uuid,uuid),stock_set_cost_method(uuid,uuid,uuid,"StockCostMethod") TO erp_platform_organization;

CREATE OR REPLACE FUNCTION stock_post(tenant_arg uuid, company_arg uuid, document_arg uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $post$
DECLARE
  document "StockDocument"%ROWTYPE;
  company "OrgCompany"%ROWTYPE;
  current_line "StockDocumentLine"%ROWTYPE;
  product "CatalogProduct"%ROWTYPE;
  valuation "StockValuation"%ROWTYPE;
  reservation "StockReservation"%ROWTYPE;
  original_quantity numeric;
  original_value numeric;
  total_returned numeric;
  returned_value numeric;
  quantity numeric;
  movement_value numeric;
  next_quantity numeric;
  next_value numeric;
  reserved_delta numeric;
  quantity_scale int;
  stock_account uuid;
  offset_account uuid;
  debit_account uuid;
  credit_account uuid;
  offset_purpose "LedgerPostingPurpose";
  entry_id uuid;
  entry_lines jsonb := '[]'::jsonb;
BEGIN
  IF stock_document_post_permitted(tenant_arg, company_arg, document_arg) IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Stock posting unavailable';
  END IF;
  PERFORM ledger_lock(company_arg);
  SELECT * INTO document FROM "StockDocument"
    WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "id" = document_arg FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF document."status" = 'posted' THEN RETURN document_arg; END IF;
  IF document."status" <> 'draft' THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Only a stock draft can be posted'; END IF;
  SELECT * INTO company FROM "OrgCompany" WHERE "tenantId" = tenant_arg AND "id" = company_arg;
  IF document."date" > (CURRENT_TIMESTAMP AT TIME ZONE company."timeZone")::date OR NOT EXISTS (
    SELECT 1 FROM "LedgerPeriod" p JOIN "LedgerYear" y ON y."id" = p."yearId"
      WHERE p."tenantId" = tenant_arg AND p."companyId" = company_arg AND p."closedAt" IS NULL AND y."closedAt" IS NULL
      AND document."date" BETWEEN p."start" AND p."end"
  ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Stock posting requires an open period and a current or past date'; END IF;

  IF NOT EXISTS (SELECT 1 FROM "StockDocumentLine" l WHERE l."documentId" = document_arg) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Provide at least one stock line';
  END IF;
  FOR current_line IN SELECT * FROM "StockDocumentLine" l WHERE l."documentId" = document_arg ORDER BY l."position" LOOP
    quantity := current_line."baseQuantity";
    SELECT * INTO product FROM "CatalogProduct" p WHERE p."tenantId" = tenant_arg AND p."companyId" = company_arg
      AND p."id" = current_line."productId" AND p."active" AND p."kind" = 'stockable';
    IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Stock posting requires an active stockable product'; END IF;
    SELECT u."precision" INTO quantity_scale FROM "CatalogUnit" u WHERE u."id" = product."unitId" AND u."active";
    IF quantity_scale IS NULL OR round(quantity, quantity_scale) <> quantity
      OR (current_line."sourceId" IS NOT NULL AND NOT stock_location_active(tenant_arg, company_arg, current_line."sourceId"))
      OR (current_line."destinationId" IS NOT NULL AND NOT stock_location_active(tenant_arg, company_arg, current_line."destinationId"))
    THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Use eligible stock locations and a representable base quantity'; END IF;

    INSERT INTO "StockValuation" ("id","tenantId","companyId","productId") VALUES (gen_random_uuid(),tenant_arg,company_arg,product."id")
      ON CONFLICT ("tenantId","companyId","productId") DO NOTHING;
    SELECT * INTO valuation FROM "StockValuation" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "productId" = product."id";
    IF document."date" < valuation."lastDate" THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Document predates the last stock event for this product';
    END IF;

    IF current_line."originalLineId" IS NOT NULL THEN
      SELECT l."baseQuantity", m."value" INTO original_quantity, original_value
        FROM "StockDocumentLine" l JOIN "StockDocument" d ON d."id" = l."documentId" JOIN "StockMovement" m ON m."lineId" = l."id"
        WHERE l."tenantId" = tenant_arg AND l."companyId" = company_arg AND l."id" = current_line."originalLineId"
          AND l."productId" = product."id" AND d."status" = 'posted' AND d."date" <= document."date"
          AND ((document."kind" = 'receiptReturn' AND d."kind" = 'receipt' AND current_line."sourceId" = l."destinationId")
            OR (document."kind" = 'deliveryReturn' AND d."kind" = 'delivery' AND current_line."destinationId" = l."sourceId"));
      IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Return does not match the original posted location and product'; END IF;
      SELECT coalesce(sum(m."baseQuantity"),0), coalesce(sum(m."value"),0) INTO total_returned, returned_value
        FROM "StockMovement" m JOIN "StockDocumentLine" l ON l."id" = m."lineId" WHERE l."originalLineId" = current_line."originalLineId";
      IF total_returned + quantity > original_quantity THEN
        RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Return exceeds the quantity remaining on the original movement';
      END IF;
    END IF;

    reserved_delta := 0;
    IF current_line."reservationId" IS NOT NULL THEN
      SELECT * INTO reservation FROM "StockReservation"
        WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "id" = current_line."reservationId"
          AND "productId" = product."id" AND "locationId" = current_line."sourceId" AND "releasedAt" IS NULL;
      IF NOT FOUND OR quantity > reservation."quantity" - reservation."consumed" THEN
        RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Delivery exceeds its available reservation';
      END IF;
      reserved_delta := -quantity;
      UPDATE "StockReservation" SET "consumed" = "consumed" + current_line."baseQuantity" WHERE "id" = reservation."id";
    END IF;

    next_quantity := valuation."quantity";
    next_value := valuation."value";
    movement_value := 0;
    IF product."costMethod" = 'fifo' THEN
      movement_value := stock_fifo_post(current_line,document."kind",document."date");
      IF document."kind" = 'transfer' THEN movement_value := 0; END IF;
    END IF;
    IF current_line."sourceId" IS NOT NULL THEN
      PERFORM stock_apply_balance(tenant_arg, company_arg, product."id", current_line."sourceId", -quantity, reserved_delta);
      IF valuation."quantity" < quantity THEN
        RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Stock quantity cannot become negative';
      END IF;
      IF product."costMethod" = 'weightedAverage' THEN
        movement_value := CASE WHEN quantity = valuation."quantity" THEN valuation."value"
          ELSE round(valuation."value" * quantity / valuation."quantity",4) END;
      END IF;
      IF document."kind" <> 'transfer' THEN
        next_quantity := next_quantity - quantity;
        next_value := next_value - movement_value;
      END IF;
    END IF;
    IF current_line."destinationId" IS NOT NULL THEN
      PERFORM stock_apply_balance(tenant_arg, company_arg, product."id", current_line."destinationId", quantity, 0);
      IF document."kind" <> 'transfer' THEN
        IF product."costMethod" = 'weightedAverage' THEN
          movement_value := CASE WHEN document."kind" = 'deliveryReturn' AND total_returned + quantity = original_quantity
            THEN original_value - returned_value
            WHEN document."kind" = 'deliveryReturn' THEN least(original_value - returned_value, round(original_value * quantity / original_quantity,4))
            ELSE current_line."inboundValue" END;
        END IF;
        next_quantity := next_quantity + quantity;
        next_value := next_value + movement_value;
      END IF;
    END IF;

    UPDATE "StockValuation" SET "quantity" = next_quantity, "value" = next_value, "lastDate" = document."date" WHERE "id" = valuation."id";
    INSERT INTO "StockMovement" ("id","tenantId","companyId","lineId","date","baseQuantity","value")
      VALUES (gen_random_uuid(),tenant_arg,company_arg,current_line."id",document."date",quantity,movement_value);

    IF document."kind" <> 'transfer' AND movement_value > 0 THEN
      stock_account := product."inventoryAccountId";
      IF stock_account IS NULL THEN
        SELECT "accountId" INTO stock_account FROM "LedgerPostingMap"
          WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "purpose" = 'stockAsset';
      END IF;
      offset_purpose := CASE
        WHEN document."kind" IN ('receipt','receiptReturn') THEN 'goodsReceived'::"LedgerPostingPurpose"
        WHEN document."kind" IN ('delivery','deliveryReturn') THEN 'costOfSales'::"LedgerPostingPurpose"
        WHEN current_line."destinationId" IS NOT NULL THEN 'stockAdjustmentGain'::"LedgerPostingPurpose"
        ELSE 'stockAdjustmentLoss'::"LedgerPostingPurpose" END;
      SELECT "accountId" INTO offset_account FROM "LedgerPostingMap"
        WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "purpose" = offset_purpose;
      IF stock_account IS NULL OR offset_account IS NULL OR stock_account = offset_account THEN
        RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Configure distinct inventory control and offset accounts';
      END IF;
      debit_account := CASE WHEN current_line."destinationId" IS NOT NULL THEN stock_account ELSE offset_account END;
      credit_account := CASE WHEN current_line."destinationId" IS NOT NULL THEN offset_account ELSE stock_account END;
      entry_lines := entry_lines || jsonb_build_array(
        jsonb_build_object('account',debit_account,'debit',movement_value,'credit',0),
        jsonb_build_object('account',credit_account,'debit',0,'credit',movement_value));
    END IF;
  END LOOP;
  IF jsonb_array_length(entry_lines) > 0 THEN
    entry_id := stock_inventory_entry(tenant_arg, company_arg, document_arg, document."date", document."reference", company."baseCurrency", entry_lines);
  END IF;
  UPDATE "StockDocument" SET "status" = 'posted', "postedAt" = clock_timestamp(),
    "postedById" = org_actor(), "ledgerEntryId" = entry_id WHERE "id" = document_arg;
  RETURN document_arg;
END
$post$;

DO $scope$ BEGIN
  EXECUTE format('ALTER FUNCTION stock_post(uuid,uuid,uuid) SET search_path TO pg_catalog, %I', current_schema());
END $scope$;

COMMIT;
