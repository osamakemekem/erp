BEGIN;

-- CreateEnum
CREATE TYPE "StockTrackingMode" AS ENUM ('none', 'lot', 'serial');

-- AlterTable
ALTER TABLE "CatalogProduct" ADD COLUMN     "trackingMode" "StockTrackingMode" NOT NULL DEFAULT 'none';

-- AlterTable
ALTER TABLE "StockDocumentLine" ADD COLUMN     "traceInputs" JSONB NOT NULL DEFAULT '[]';

-- CreateTable
CREATE TABLE "StockTraceCode" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "code" VARCHAR(64) NOT NULL,
    "expiresOn" DATE,

    CONSTRAINT "StockTraceCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockTraceMovement" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "codeId" UUID NOT NULL,
    "lineId" UUID NOT NULL,
    "originLineId" UUID NOT NULL,
    "sourceId" UUID,
    "destinationId" UUID,
    "returnOfId" UUID,
    "position" INTEGER NOT NULL,
    "quantity" DECIMAL(21,6) NOT NULL,

    CONSTRAINT "StockTraceMovement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "StockTraceCode_tenantId_companyId_productId_code_key" ON "StockTraceCode"("tenantId", "companyId", "productId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "StockTraceCode_tenantId_companyId_id_key" ON "StockTraceCode"("tenantId", "companyId", "id");

-- CreateIndex
CREATE INDEX "stock_trace_movement_source_idx" ON "StockTraceMovement"("tenantId", "companyId", "codeId", "sourceId");

-- CreateIndex
CREATE INDEX "stock_trace_movement_dest_idx" ON "StockTraceMovement"("tenantId", "companyId", "codeId", "destinationId");

-- CreateIndex
CREATE INDEX "stock_trace_movement_return_idx" ON "StockTraceMovement"("tenantId", "companyId", "returnOfId");

-- CreateIndex
CREATE UNIQUE INDEX "StockTraceMovement_tenantId_companyId_id_key" ON "StockTraceMovement"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_trace_movement_position_key" ON "StockTraceMovement"("tenantId", "companyId", "lineId", "position");

-- AddForeignKey
ALTER TABLE "StockTraceCode" ADD CONSTRAINT "StockTraceCode_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockTraceCode" ADD CONSTRAINT "StockTraceCode_tenantId_companyId_productId_fkey" FOREIGN KEY ("tenantId", "companyId", "productId") REFERENCES "CatalogProduct"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockTraceMovement" ADD CONSTRAINT "StockTraceMovement_tenantId_companyId_codeId_fkey" FOREIGN KEY ("tenantId", "companyId", "codeId") REFERENCES "StockTraceCode"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockTraceMovement" ADD CONSTRAINT "StockTraceMovement_tenantId_companyId_lineId_fkey" FOREIGN KEY ("tenantId", "companyId", "lineId") REFERENCES "StockDocumentLine"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockTraceMovement" ADD CONSTRAINT "StockTraceMovement_tenantId_companyId_originLineId_fkey" FOREIGN KEY ("tenantId", "companyId", "originLineId") REFERENCES "StockDocumentLine"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockTraceMovement" ADD CONSTRAINT "StockTraceMovement_tenantId_companyId_sourceId_fkey" FOREIGN KEY ("tenantId", "companyId", "sourceId") REFERENCES "StockLocation"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockTraceMovement" ADD CONSTRAINT "StockTraceMovement_tenantId_companyId_destinationId_fkey" FOREIGN KEY ("tenantId", "companyId", "destinationId") REFERENCES "StockLocation"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockTraceMovement" ADD CONSTRAINT "StockTraceMovement_tenantId_companyId_returnOfId_fkey" FOREIGN KEY ("tenantId", "companyId", "returnOfId") REFERENCES "StockTraceMovement"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "StockTraceMovement" ADD CONSTRAINT stock_trace_movement_positions CHECK (
  position > 0 AND quantity > 0 AND ("sourceId" IS NOT NULL OR "destinationId" IS NOT NULL)
  AND ("sourceId" IS NULL OR "destinationId" IS NULL OR "sourceId" <> "destinationId")
);
ALTER TABLE "StockDocumentLine" ADD CONSTRAINT stock_line_trace_array CHECK (jsonb_typeof("traceInputs") = 'array');
ALTER TABLE "StockTraceCode" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "StockTraceCode" FORCE ROW LEVEL SECURITY;
ALTER TABLE "StockTraceMovement" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "StockTraceMovement" FORCE ROW LEVEL SECURITY;
GRANT SELECT ON "StockTraceCode","StockTraceMovement" TO erp_platform_organization;
CREATE POLICY stock_trace_code_read ON "StockTraceCode" FOR SELECT TO erp_platform_organization
  USING (stock_scope("tenantId","companyId",'view'));
CREATE POLICY stock_trace_movement_read ON "StockTraceMovement" FOR SELECT TO erp_platform_organization
  USING (stock_scope("tenantId","companyId",'view'));
CREATE TRIGGER stock_trace_movement_immutable BEFORE UPDATE OR DELETE ON "StockTraceMovement"
  FOR EACH ROW EXECUTE FUNCTION stock_movement_immutable();

CREATE FUNCTION stock_tracking_mode(tenant_arg uuid, company_arg uuid, product_arg uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER AS $mode$
  SELECT "trackingMode"::text FROM "CatalogProduct"
    WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND id = product_arg AND kind = 'stockable'
      AND stock_scope(tenant_arg,company_arg,'view') IS TRUE
$mode$;

CREATE FUNCTION stock_set_tracking_mode(tenant_arg uuid, company_arg uuid, product_arg uuid, mode_arg "StockTrackingMode")
RETURNS text LANGUAGE plpgsql SECURITY DEFINER AS $mode$
DECLARE
  current_mode "StockTrackingMode";
BEGIN
  IF stock_scope(tenant_arg,company_arg,'admin') IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Inventory tracking setup unavailable';
  END IF;
  PERFORM ledger_lock(company_arg);
  SELECT "trackingMode" INTO current_mode FROM "CatalogProduct"
    WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND id = product_arg AND kind = 'stockable';
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF current_mode = mode_arg THEN RETURN current_mode::text; END IF;
  IF EXISTS (
    SELECT FROM "StockDocumentLine" l JOIN "StockMovement" m
      ON m."tenantId" = l."tenantId" AND m."companyId" = l."companyId" AND m."lineId" = l.id
      WHERE l."tenantId" = tenant_arg AND l."companyId" = company_arg AND l."productId" = product_arg
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Tracking mode is fixed after the first posted stock movement';
  END IF;
  UPDATE "CatalogProduct" SET "trackingMode" = mode_arg WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND id = product_arg;
  RETURN mode_arg::text;
END
$mode$;

CREATE FUNCTION stock_trace_available(tenant_arg uuid, company_arg uuid, product_arg uuid, location_arg uuid)
RETURNS TABLE ("codeId" uuid, code varchar(64), "expiresOn" date, "originLineId" uuid, quantity numeric,
  "receivedDate" date, "receivedAt" timestamptz, "originPosition" integer)
LANGUAGE sql STABLE AS $trace$
  WITH changes AS (
    SELECT t."codeId",t."originLineId",t.quantity FROM "StockTraceCode" c JOIN "StockTraceMovement" t
      ON t."tenantId" = c."tenantId" AND t."companyId" = c."companyId" AND t."codeId" = c.id
      WHERE c."tenantId" = tenant_arg AND c."companyId" = company_arg AND c."productId" = product_arg
        AND t."destinationId" = location_arg
    UNION ALL
    SELECT t."codeId",t."originLineId",-t.quantity FROM "StockTraceCode" c JOIN "StockTraceMovement" t
      ON t."tenantId" = c."tenantId" AND t."companyId" = c."companyId" AND t."codeId" = c.id
      WHERE c."tenantId" = tenant_arg AND c."companyId" = company_arg AND c."productId" = product_arg
        AND t."sourceId" = location_arg
  )
  SELECT c.id,c.code,c."expiresOn",g."originLineId",sum(g.quantity),d.date,d."postedAt",l.position
    FROM changes g JOIN "StockTraceCode" c ON c.id = g."codeId" JOIN "StockDocumentLine" l ON l.id = g."originLineId"
    JOIN "StockDocument" d ON d.id = l."documentId"
    GROUP BY c.id,c.code,c."expiresOn",g."originLineId",d.date,d."postedAt",l.position HAVING sum(g.quantity) > 0
$trace$;

CREATE FUNCTION stock_track_post(line_arg "StockDocumentLine", kind_arg "StockDocumentKind", date_arg date,
  mode_arg "StockTrackingMode", scale_arg integer) RETURNS void LANGUAGE plpgsql AS $trace$
DECLARE
  chosen record;
  candidate record;
  inputs jsonb := line_arg."traceInputs";
  total numeric;
  outstanding numeric;
  taken numeric;
  part_position integer := 0;
  trace_code "StockTraceCode"%ROWTYPE;
BEGIN
  IF mode_arg = 'none' THEN
    IF inputs <> '[]'::jsonb THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'This product does not track lots or serials'; END IF;
    RETURN;
  END IF;
  IF mode_arg = 'serial' AND trunc(line_arg."baseQuantity") <> line_arg."baseQuantity" THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Serialized stock requires whole base units';
  END IF;
  IF jsonb_array_length(inputs) > 200 OR EXISTS (
    SELECT FROM jsonb_to_recordset(inputs) AS i(code text, quantity text, "expiresOn" text)
    WHERE i.code IS NULL OR i.code <> btrim(i.code) OR char_length(i.code) NOT BETWEEN 1 AND 64
      OR i.quantity IS NULL OR i.quantity !~ '^[0-9]{1,15}([.][0-9]{1,6})?$'
      OR i."expiresOn" IS NOT NULL AND (line_arg."sourceId" IS NOT NULL OR kind_arg = 'deliveryReturn')
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Invalid lot or serial inputs';
  END IF;
  IF inputs <> '[]'::jsonb THEN
    SELECT sum(i.quantity::numeric) INTO total FROM jsonb_to_recordset(inputs) AS i(code text, quantity text);
    IF total IS DISTINCT FROM line_arg."baseQuantity" OR (
      SELECT count(DISTINCT i.code) FROM jsonb_to_recordset(inputs) AS i(code text)
    ) <> jsonb_array_length(inputs) OR EXISTS (
      SELECT FROM jsonb_to_recordset(inputs) AS i(quantity text)
      WHERE i.quantity::numeric <= 0 OR round(i.quantity::numeric,scale_arg) <> i.quantity::numeric
        OR mode_arg = 'serial' AND i.quantity::numeric <> 1
    ) THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Use distinct codes and tracked quantities matching the base quantity';
    END IF;
  END IF;

  IF line_arg."sourceId" IS NULL AND kind_arg <> 'deliveryReturn' THEN
    IF inputs = '[]'::jsonb THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Tracked receipts and stock gains require lot or serial inputs';
    END IF;
    FOR chosen IN SELECT i.code,i.quantity::numeric AS quantity,i."expiresOn"::date AS expiry
      FROM jsonb_to_recordset(inputs) AS i(code text, quantity text, "expiresOn" text)
    LOOP
      INSERT INTO "StockTraceCode"(id,"tenantId","companyId","productId",code,"expiresOn")
        VALUES(gen_random_uuid(),line_arg."tenantId",line_arg."companyId",line_arg."productId",chosen.code,chosen.expiry)
        ON CONFLICT ("tenantId","companyId","productId",code) DO NOTHING RETURNING * INTO trace_code;
      IF NOT FOUND THEN
        SELECT * INTO trace_code FROM "StockTraceCode" c
          WHERE c."tenantId" = line_arg."tenantId" AND c."companyId" = line_arg."companyId"
            AND c."productId" = line_arg."productId" AND c.code = chosen.code;
        IF mode_arg = 'serial' OR trace_code."expiresOn" IS DISTINCT FROM chosen.expiry THEN
          RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Serials cannot repeat and lot expiry must match its original record';
        END IF;
      END IF;
      part_position := part_position + 1;
      INSERT INTO "StockTraceMovement"(id,"tenantId","companyId","codeId","lineId","originLineId","destinationId",position,quantity)
        VALUES(gen_random_uuid(),line_arg."tenantId",line_arg."companyId",trace_code.id,line_arg.id,line_arg.id,
          line_arg."destinationId",part_position,chosen.quantity);
    END LOOP;
    RETURN;
  END IF;

  FOR chosen IN
    SELECT i.code,i.quantity::numeric AS quantity FROM jsonb_to_recordset(inputs) AS i(code text, quantity text)
    UNION ALL SELECT NULL,line_arg."baseQuantity" WHERE inputs = '[]'::jsonb
  LOOP
    outstanding := chosen.quantity;
    IF kind_arg = 'deliveryReturn' THEN
      FOR candidate IN
        SELECT t.id,t."codeId",t."originLineId",t.quantity - coalesce((
          SELECT sum(r.quantity) FROM "StockTraceMovement" r WHERE r."tenantId" = t."tenantId" AND r."companyId" = t."companyId"
            AND r."returnOfId" = t.id
        ),0) AS remaining
        FROM "StockTraceMovement" t JOIN "StockTraceCode" c ON c.id = t."codeId"
        WHERE t."tenantId" = line_arg."tenantId" AND t."companyId" = line_arg."companyId" AND t."lineId" = line_arg."originalLineId"
          AND (chosen.code IS NULL OR c.code = chosen.code)
        ORDER BY t.position
      LOOP
        CONTINUE WHEN candidate.remaining <= 0;
        taken := least(outstanding,candidate.remaining);
        part_position := part_position + 1;
        INSERT INTO "StockTraceMovement"(id,"tenantId","companyId","codeId","lineId","originLineId","destinationId",
          "returnOfId",position,quantity)
          VALUES(gen_random_uuid(),line_arg."tenantId",line_arg."companyId",candidate."codeId",line_arg.id,candidate."originLineId",
            line_arg."destinationId",candidate.id,part_position,taken);
        outstanding := outstanding - taken;
        EXIT WHEN outstanding = 0;
      END LOOP;
    ELSE
      FOR candidate IN
        SELECT a.* FROM stock_trace_available(line_arg."tenantId",line_arg."companyId",line_arg."productId",line_arg."sourceId") a
        WHERE (chosen.code IS NULL OR a.code = chosen.code)
          AND (kind_arg <> 'delivery' OR a."expiresOn" IS NULL OR a."expiresOn" >= date_arg)
          AND (kind_arg <> 'receiptReturn' OR a."originLineId" = line_arg."originalLineId")
        ORDER BY a."expiresOn" NULLS LAST,a."receivedDate",a."receivedAt",a."originPosition",a."originLineId",a."codeId"
      LOOP
        taken := least(outstanding,candidate.quantity);
        part_position := part_position + 1;
        INSERT INTO "StockTraceMovement"(id,"tenantId","companyId","codeId","lineId","originLineId","sourceId","destinationId",position,quantity)
          VALUES(gen_random_uuid(),line_arg."tenantId",line_arg."companyId",candidate."codeId",line_arg.id,candidate."originLineId",
            line_arg."sourceId",line_arg."destinationId",part_position,taken);
        outstanding := outstanding - taken;
        EXIT WHEN outstanding = 0;
      END LOOP;
    END IF;
    IF outstanding <> 0 THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'The requested unexpired or original tracked quantity is unavailable';
    END IF;
  END LOOP;
END
$trace$;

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
    PERFORM stock_track_post(current_line,document."kind",document."date",product."trackingMode",quantity_scale);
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

CREATE OR REPLACE FUNCTION purchase_receive(tenant_arg uuid, company_arg uuid, order_arg uuid, key_arg uuid, fingerprint_arg text,
  date_arg date, reference_arg text, payload jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $receipt$
DECLARE
  prior "PurchaseReceipt"%ROWTYPE;
  po "PurchaseOrder"%ROWTYPE;
  order_line "PurchaseOrderLine"%ROWTYPE;
  fx record;
  input_line record;
  quantity_received numeric;
  line_quantity numeric;
  receipt_value numeric;
  computed_base numeric;
  receipt_id uuid := gen_random_uuid();
  doc_id uuid;
  stock_line_id uuid;
  receipt_number text;
  location_id uuid;
BEGIN
  IF purchase_scope(tenant_arg,company_arg,'post') IS NOT TRUE THEN RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Purchase receipt unavailable'; END IF;
  PERFORM ledger_lock(company_arg);
  SELECT * INTO prior FROM "PurchaseReceipt" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "idempotencyKey" = key_arg;
  IF FOUND THEN
    IF prior."fingerprint" <> fingerprint_arg THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Receipt retry differs'; END IF;
    RETURN prior."id";
  END IF;
  SELECT * INTO po FROM "PurchaseOrder" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "id" = order_arg;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF po."status" <> 'approved' OR date_arg < po."date" OR jsonb_array_length(payload) NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'A receipt requires an approved order, a valid date and receipt lines';
  END IF;
  IF (SELECT count(DISTINCT x->>'orderLineId') FROM jsonb_array_elements(payload) x) <> jsonb_array_length(payload) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Include each order line once per goods receipt';
  END IF;
  SELECT * INTO fx FROM purchase_exchange(tenant_arg,company_arg,po."currency",date_arg);
  receipt_number := document_number(tenant_arg,company_arg,'GR',date_arg);
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(payload) x JOIN "PurchaseOrderLine" l ON l."id" = (x->>'orderLineId')::uuid
      WHERE l."orderId" = order_arg AND l."snapshotKind" = 'stockable'
  ) THEN
    doc_id := gen_random_uuid();
    INSERT INTO "StockDocument" ("id","tenantId","companyId","kind","date","reference","notes","idempotencyKey","fingerprint","purchaseLinked")
      VALUES (doc_id,tenant_arg,company_arg,'receipt',date_arg,receipt_number,'Purchase order ' || po."number",gen_random_uuid(),fingerprint_arg,true);
  END IF;
  INSERT INTO "PurchaseReceipt" ("id","tenantId","companyId","orderId","stockDocumentId","number","reference","date","rate","rateDate",
    "rateSource","idempotencyKey","fingerprint","actorId")
    VALUES (receipt_id,tenant_arg,company_arg,order_arg,doc_id,receipt_number,reference_arg,date_arg,fx.exchange_rate,fx.exchange_date,
      fx.exchange_source,key_arg,fingerprint_arg,org_actor());
  FOR input_line IN SELECT value,ordinality FROM jsonb_array_elements(payload) WITH ORDINALITY LOOP
    SELECT * INTO order_line FROM "PurchaseOrderLine" l WHERE l."orderId" = order_arg AND l."id" = (input_line.value->>'orderLineId')::uuid;
    IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Receipt line must belong to the approved purchase order'; END IF;
    line_quantity := (input_line.value->>'quantity')::numeric;
    PERFORM purchase_product_line(tenant_arg,company_arg,order_line."productId",order_line."unitId",line_quantity);
    location_id := (input_line.value->>'locationId')::uuid;
    SELECT coalesce(sum(l."quantity" - coalesce((SELECT sum(q."quantity") FROM "PurchaseReturnLine" q WHERE q."receiptLineId" = l."id"),0)),0)
      INTO quantity_received FROM "PurchaseReceiptLine" l WHERE l."orderLineId" = order_line."id";
    IF line_quantity <= 0 OR line_quantity + quantity_received > order_line."quantity"
      OR ((location_id IS NOT NULL) <> (order_line."snapshotKind" = 'stockable')) THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Receipt exceeds remaining order quantity or has an ineligible location';
    END IF;
    stock_line_id := NULL;
    receipt_value := 0;
    IF order_line."snapshotKind" <> 'stockable' AND coalesce(input_line.value->'traceInputs','[]'::jsonb) <> '[]'::jsonb THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Service lines cannot track stock';
    END IF;
    IF order_line."snapshotKind" = 'stockable' THEN
      receipt_value := round(
        round(order_line."unitPrice" * line_quantity / CASE WHEN order_line."taxInclusive" THEN (1 + order_line."taxPercent" / 100) ELSE 1 END,4)
        * fx.exchange_rate,4);
      stock_line_id := gen_random_uuid();
      INSERT INTO "StockDocumentLine" ("id","tenantId","companyId","documentId","position","productId","destinationId",
        "quantity","unitId","baseQuantity","inboundValue","traceInputs")
        VALUES (stock_line_id,tenant_arg,company_arg,doc_id,input_line.ordinality,order_line."productId",location_id,
          line_quantity,order_line."unitId",line_quantity * order_line."baseFactor",receipt_value,coalesce(input_line.value->'traceInputs','[]'::jsonb))
        RETURNING "baseQuantity" INTO computed_base;
      IF computed_base <> line_quantity * order_line."baseFactor" THEN
        RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Stock unit conversion changed after the purchase order';
      END IF;
    END IF;
    INSERT INTO "PurchaseReceiptLine" ("id","tenantId","companyId","receiptId","orderLineId","stockLineId","quantity","receiptValue")
      VALUES (gen_random_uuid(),tenant_arg,company_arg,receipt_id,order_line."id",stock_line_id,line_quantity,receipt_value);
  END LOOP;
  IF doc_id IS NOT NULL THEN PERFORM stock_post(tenant_arg,company_arg,doc_id); END IF;
  RETURN receipt_id;
END
$receipt$;

CREATE OR REPLACE FUNCTION purchase_return(tenant_arg uuid, company_arg uuid, order_arg uuid, key_arg uuid, fingerprint_arg text,
  date_arg date, reference_arg text, reason_arg text, journal_arg uuid, payload jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $return$
DECLARE
  prior "PurchaseReturn"%ROWTYPE;
  po "PurchaseOrder"%ROWTYPE;
  original record;
  fx record;
  item record;
  return_id uuid := gen_random_uuid();
  doc_id uuid;
  line_id uuid;
  ledger_id uuid;
  qty numeric;
  prior_qty numeric;
  prior_value numeric;
  original_value numeric;
  stock_variance numeric;
  computed_base numeric;
  return_number text;
  ledger_lines jsonb;
BEGIN
  IF purchase_scope(tenant_arg,company_arg,'post') IS NOT TRUE THEN RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Purchase return unavailable'; END IF;
  PERFORM ledger_lock(company_arg);
  SELECT * INTO prior FROM "PurchaseReturn" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "idempotencyKey" = key_arg;
  IF FOUND THEN
    IF prior."fingerprint" <> fingerprint_arg THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Return retry differs'; END IF;
    RETURN prior."id";
  END IF;
  SELECT * INTO po FROM "PurchaseOrder" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "id" = order_arg;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF po."status" <> 'approved' OR jsonb_array_length(payload) NOT BETWEEN 1 AND 100 OR
    (SELECT count(DISTINCT x->>'receiptLineId') FROM jsonb_array_elements(payload) x) <> jsonb_array_length(payload) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Return requires an active approved order and distinct receipt lines';
  END IF;
  SELECT * INTO fx FROM purchase_exchange(tenant_arg,company_arg,(SELECT c."baseCurrency" FROM "OrgCompany" c WHERE c."id" = company_arg),date_arg);
  return_number := document_number(tenant_arg,company_arg,'PRT',date_arg);
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(payload) x JOIN "PurchaseReceiptLine" l ON l."id" = (x->>'receiptLineId')::uuid
    JOIN "PurchaseReceipt" r ON r."id" = l."receiptId" WHERE r."orderId" = order_arg AND l."stockLineId" IS NOT NULL) THEN
    doc_id := gen_random_uuid();
    INSERT INTO "StockDocument" ("id","tenantId","companyId","kind","date","reference","notes","idempotencyKey","fingerprint","purchaseLinked")
      VALUES (doc_id,tenant_arg,company_arg,'receiptReturn',date_arg,return_number,reason_arg,gen_random_uuid(),fingerprint_arg,true);
  END IF;
  INSERT INTO "PurchaseReturn" ("id","tenantId","companyId","orderId","stockDocumentId","number","reference","date","reason",
    "idempotencyKey","fingerprint","actorId")
    VALUES (return_id,tenant_arg,company_arg,order_arg,doc_id,return_number,reference_arg,date_arg,reason_arg,key_arg,fingerprint_arg,org_actor());
  FOR item IN SELECT value,ordinality FROM jsonb_array_elements(payload) WITH ORDINALITY LOOP
    SELECT l."id",l."stockLineId",l."quantity",l."receiptValue",s."destinationId",o."productId",o."unitId",o."baseFactor" INTO original
      FROM "PurchaseReceiptLine" l JOIN "PurchaseReceipt" r ON r."id" = l."receiptId" JOIN "PurchaseOrderLine" o ON o."id" = l."orderLineId"
      LEFT JOIN "StockDocumentLine" s ON s."id" = l."stockLineId"
      WHERE r."orderId" = order_arg AND r."date" <= date_arg AND l."id" = (item.value->>'receiptLineId')::uuid;
    IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Return must reference an earlier receipt line from its order'; END IF;
    qty := (item.value->>'quantity')::numeric;
    SELECT coalesce(sum(q."quantity"),0),coalesce(sum(q."adjustmentValue"),0) INTO prior_qty,prior_value
      FROM "PurchaseReturnLine" q WHERE q."receiptLineId" = original."id";
    IF qty <= 0 OR qty + prior_qty > original."quantity" THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Return exceeds original receipt'; END IF;
    original_value := CASE WHEN qty + prior_qty = original."quantity" THEN original."receiptValue" - prior_value
      ELSE least(original."receiptValue" - prior_value,round(original."receiptValue" * qty / original."quantity",4)) END;
    line_id := NULL;
    IF original."stockLineId" IS NOT NULL THEN
      line_id := gen_random_uuid();
      INSERT INTO "StockDocumentLine" ("id","tenantId","companyId","documentId","position","productId","sourceId","originalLineId","quantity","unitId","baseQuantity","traceInputs")
        VALUES (line_id,tenant_arg,company_arg,doc_id,item.ordinality,original."productId",original."destinationId",original."stockLineId",
          qty,original."unitId",qty * original."baseFactor",coalesce(item.value->'traceInputs','[]'::jsonb)) RETURNING "baseQuantity" INTO computed_base;
      IF computed_base <> qty * original."baseFactor" THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Return unit conversion changed'; END IF;
    END IF;
    INSERT INTO "PurchaseReturnLine" ("id","tenantId","companyId","returnId","receiptLineId","stockLineId","quantity","adjustmentValue")
      VALUES (gen_random_uuid(),tenant_arg,company_arg,return_id,original."id",line_id,qty,original_value);
  END LOOP;
  IF doc_id IS NOT NULL THEN
    PERFORM stock_post(tenant_arg,company_arg,doc_id);
    SELECT coalesce(sum(m."value" - l."adjustmentValue"),0) INTO stock_variance FROM "PurchaseReturnLine" l
      JOIN "StockMovement" m ON m."lineId" = l."stockLineId" WHERE l."returnId" = return_id;
    IF stock_variance <> 0 THEN
      ledger_lines := purchase_finance_line(purchase_control_account(tenant_arg,company_arg,'goodsReceived'),-stock_variance)
        || purchase_finance_line(purchase_control_account(tenant_arg,company_arg,
          CASE WHEN stock_variance > 0 THEN 'purchaseVarianceLoss'::"LedgerPostingPurpose" ELSE 'purchaseVarianceGain'::"LedgerPostingPurpose" END),stock_variance);
      ledger_id := purchase_ledger_draft(tenant_arg,company_arg,journal_arg,return_id,'purchaseReturn',date_arg,return_number,fx.base_currency,ledger_lines);
      UPDATE "LedgerEntry" SET "status" = 'posted',"postedById" = org_actor() WHERE "id" = ledger_id;
    END IF;
  END IF;
  RETURN return_id;
END
$return$;

CREATE OR REPLACE FUNCTION sales_post_shipment(tenant_arg uuid,company_arg uuid,order_arg uuid,kind_arg "SalesShipmentKind",key_arg uuid,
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
  IF (order_doc."status" <> 'approved' AND NOT (kind_arg = 'returnGoods' AND order_doc."status" = 'cancelled' AND order_doc."approvedDate" IS NOT NULL)) OR day_arg < order_doc."approvedDate" OR jsonb_array_length(payload) NOT BETWEEN 1 AND 100 THEN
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
        "sourceId","destinationId","reservationId","originalLineId","traceInputs")
        VALUES (stock_line_id,tenant_arg,company_arg,stock_document_id,item.ordinality,order_line."productId",base_qty,base_unit_id,base_qty,
          CASE WHEN kind_arg = 'delivery' THEN location_id END,CASE WHEN kind_arg = 'returnGoods' THEN location_id END,
          CASE WHEN kind_arg = 'delivery' THEN order_line."reservationId" END,
          CASE WHEN kind_arg = 'returnGoods' THEN source_line."stockLineId" END,coalesce(item.value->'traceInputs','[]'::jsonb));
    END IF;
    INSERT INTO "SalesShipmentLine" ("id","tenantId","companyId","shipmentId","orderLineId","originalLineId","stockLineId","quantity")
      VALUES (gen_random_uuid(),tenant_arg,company_arg,shipment_id,order_line."id",
        CASE WHEN kind_arg = 'returnGoods' THEN original_id END,stock_line_id,qty);
  END LOOP;
  IF stock_document_id IS NOT NULL THEN PERFORM stock_post(tenant_arg,company_arg,stock_document_id); END IF;
  RETURN shipment_id;
END
$shipment$;

CREATE OR REPLACE FUNCTION stock_count_post(tenant_arg uuid, company_arg uuid, product_arg uuid, location_arg uuid,
  date_arg date, reference_arg text, counted_arg numeric, expected_arg numeric, value_arg numeric, key_arg uuid, fingerprint_arg text, trace_arg jsonb)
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
  IF variance = 0 AND trace_arg <> '[]'::jsonb THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Trace inputs apply to count adjustments';
  END IF;
  IF (variance > 0 AND (value_arg IS NULL OR value_arg < 0)) OR (variance <= 0 AND value_arg IS NOT NULL) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Supply value only for a positive count variance';
  END IF;
  IF variance <> 0 THEN
    adjustment_id := gen_random_uuid();
    INSERT INTO "StockDocument" ("id","tenantId","companyId","kind","date","reference","notes","idempotencyKey","fingerprint")
      VALUES (adjustment_id,tenant_arg,company_arg,'adjustment',date_arg,reference_arg,'Physical count variance',gen_random_uuid(),fingerprint_arg);
    INSERT INTO "StockDocumentLine" ("id","tenantId","companyId","documentId","position","productId","sourceId","destinationId",
      "quantity","unitId","baseQuantity","inboundValue","traceInputs")
      VALUES (gen_random_uuid(),tenant_arg,company_arg,adjustment_id,1,product_arg,
        CASE WHEN variance < 0 THEN location_arg END, CASE WHEN variance > 0 THEN location_arg END,
        abs(variance),unit_id,abs(variance),value_arg,trace_arg);
    PERFORM stock_post(tenant_arg,company_arg,adjustment_id);
  END IF;
  INSERT INTO "StockCount" ("id","tenantId","companyId","productId","locationId","date","reference","counted","expected",
    "variance","documentId","actorId","idempotencyKey","fingerprint")
    VALUES (count_id,tenant_arg,company_arg,product_arg,location_arg,date_arg,reference_arg,counted_arg,balance,variance,
      adjustment_id,org_actor(),key_arg,fingerprint_arg);
  RETURN count_id;
END
$count$;

DO $scope$ DECLARE ns text := current_schema(); BEGIN
  EXECUTE format('ALTER FUNCTION stock_tracking_mode(uuid,uuid,uuid) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION stock_set_tracking_mode(uuid,uuid,uuid,"StockTrackingMode") SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION stock_trace_available(uuid,uuid,uuid,uuid) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION stock_track_post("StockDocumentLine","StockDocumentKind",date,"StockTrackingMode",integer) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION stock_count_post(uuid,uuid,uuid,uuid,date,text,numeric,numeric,numeric,uuid,text,jsonb) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION stock_post(uuid,uuid,uuid) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION purchase_receive(uuid,uuid,uuid,uuid,text,date,text,jsonb) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION purchase_return(uuid,uuid,uuid,uuid,text,date,text,text,uuid,jsonb) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION sales_post_shipment(uuid,uuid,uuid,"SalesShipmentKind",uuid,text,date,text,jsonb) SET search_path TO pg_catalog, %I', ns);
END $scope$;
REVOKE ALL ON FUNCTION stock_tracking_mode(uuid,uuid,uuid),
  stock_set_tracking_mode(uuid,uuid,uuid,"StockTrackingMode"),
  stock_trace_available(uuid,uuid,uuid,uuid),
  stock_track_post("StockDocumentLine","StockDocumentKind",date,"StockTrackingMode",integer),
  stock_count_post(uuid,uuid,uuid,uuid,date,text,numeric,numeric,numeric,uuid,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION stock_tracking_mode(uuid,uuid,uuid),
  stock_set_tracking_mode(uuid,uuid,uuid,"StockTrackingMode"),
  stock_count_post(uuid,uuid,uuid,uuid,date,text,numeric,numeric,numeric,uuid,text,jsonb) TO erp_platform_organization;

COMMIT;
