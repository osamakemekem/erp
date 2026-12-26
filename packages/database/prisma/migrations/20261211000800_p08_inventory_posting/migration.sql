BEGIN;

CREATE UNIQUE INDEX stock_journal_per_company ON "LedgerJournal"("tenantId","companyId") WHERE "type" = 'inventory';

CREATE OR REPLACE FUNCTION ledger_mapping_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $guard$
BEGIN
  PERFORM ledger_lock(NEW."companyId");
  IF NOT master_eligible_account(NEW."tenantId", NEW."companyId", NEW."accountId",
    (CASE NEW."purpose"
      WHEN 'receivables' THEN 'asset'
      WHEN 'payables' THEN 'liability'
      WHEN 'salesRevenue' THEN 'revenue'
      WHEN 'stockAsset' THEN 'asset'
      WHEN 'goodsReceived' THEN 'liability'
      WHEN 'costOfSales' THEN 'expense'
      WHEN 'inputTax' THEN 'asset'
      WHEN 'outputTax' THEN 'liability'
      WHEN 'cash' THEN 'asset'
      WHEN 'roundingGain' THEN 'revenue'
      WHEN 'roundingLoss' THEN 'expense'
      WHEN 'stockAdjustmentGain' THEN 'revenue'
      WHEN 'stockAdjustmentLoss' THEN 'expense'
    END)::"LedgerAccountType")
  THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Posting account does not match its configured purpose'; END IF;
  IF TG_OP = 'UPDATE' AND OLD."purpose" = 'stockAsset' AND OLD."accountId" <> NEW."accountId" AND EXISTS (
      SELECT 1 FROM "StockValuation" v JOIN "CatalogProduct" p ON p."id" = v."productId"
      WHERE v."tenantId" = OLD."tenantId" AND v."companyId" = OLD."companyId" AND v."value" > 0 AND p."inventoryAccountId" IS NULL
  ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Clear or reclassify inventory value before changing its control account'; END IF;
  RETURN NEW;
END
$guard$;

CREATE FUNCTION stock_location_active(tenant_arg uuid, company_arg uuid, location_arg uuid)
RETURNS boolean LANGUAGE sql STABLE AS $lookup$
  SELECT EXISTS (SELECT 1 FROM "StockLocation" l JOIN "StockWarehouse" w ON w."id" = l."warehouseId"
    WHERE l."tenantId" = tenant_arg AND l."companyId" = company_arg AND l."id" = location_arg AND l."active" AND w."active")
$lookup$;

CREATE FUNCTION stock_apply_balance(tenant_arg uuid, company_arg uuid, product_arg uuid, location_arg uuid, hand_delta numeric, reserve_delta numeric)
RETURNS void LANGUAGE plpgsql AS $trigger$
BEGIN
  INSERT INTO "StockBalance" ("id","tenantId","companyId","productId","locationId","onHand","reserved")
    VALUES (gen_random_uuid(),tenant_arg,company_arg,product_arg,location_arg,0,0)
    ON CONFLICT ("tenantId","companyId","locationId","productId") DO NOTHING;
  UPDATE "StockBalance" SET "onHand" = "onHand" + hand_delta, "reserved" = "reserved" + reserve_delta
    WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "productId" = product_arg AND "locationId" = location_arg;
END
$trigger$;

CREATE FUNCTION stock_reserve(tenant_arg uuid, company_arg uuid, product_arg uuid, location_arg uuid,
  quantity_arg numeric, key_arg uuid, fingerprint_arg text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $reserve$
DECLARE previous "StockReservation"%ROWTYPE; result_id uuid; qty_scale int;
BEGIN
  IF stock_scope(tenant_arg, company_arg, 'create') IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Stock reservation unavailable';
  END IF;
  PERFORM ledger_lock(company_arg);
  SELECT * INTO previous FROM "StockReservation" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "idempotencyKey" = key_arg;
  IF FOUND THEN
    IF previous."fingerprint" <> fingerprint_arg THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Reservation retry differs from its original request';
    END IF;
    RETURN previous."id";
  END IF;
  SELECT u."precision" INTO qty_scale FROM "CatalogProduct" p JOIN "CatalogUnit" u ON u."id" = p."unitId"
    WHERE p."tenantId" = tenant_arg AND p."companyId" = company_arg AND p."id" = product_arg
      AND p."active" AND p."kind" = 'stockable' AND u."active";
  IF qty_scale IS NULL OR quantity_arg <= 0 OR round(quantity_arg, qty_scale) <> quantity_arg
    OR NOT stock_location_active(tenant_arg, company_arg, location_arg) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Reservation references unavailable stock or an unsupported quantity';
  END IF;
  PERFORM stock_apply_balance(tenant_arg,company_arg,product_arg,location_arg,0,quantity_arg);
  INSERT INTO "StockReservation" ("id","tenantId","companyId","productId","locationId","quantity","idempotencyKey","fingerprint")
    VALUES (gen_random_uuid(),tenant_arg,company_arg,product_arg,location_arg,quantity_arg,key_arg,fingerprint_arg)
    RETURNING "id" INTO result_id;
  RETURN result_id;
END
$reserve$;

CREATE FUNCTION stock_release(tenant_arg uuid, company_arg uuid, reservation_arg uuid)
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
    PERFORM stock_apply_balance(tenant_arg, company_arg, reserved."productId", reserved."locationId", 0, reserved."consumed" - reserved."quantity");
    UPDATE "StockReservation" SET "releasedAt" = clock_timestamp() WHERE "id" = reservation_arg;
  END IF;
  RETURN reservation_arg;
END
$release$;

CREATE FUNCTION stock_trusted_writer() RETURNS boolean LANGUAGE sql STABLE
AS $trusted$
  SELECT current_user = (SELECT pg_get_userbyid(relowner) FROM pg_class WHERE oid = '"StockDocument"'::regclass)
$trusted$;

CREATE FUNCTION stock_ledger_source_guard() RETURNS trigger LANGUAGE plpgsql AS $guard$
BEGIN
  IF (NEW."sourceType" = 'inventory' OR (TG_OP = 'UPDATE' AND OLD."sourceType" = 'inventory')) AND NOT stock_trusted_writer() THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Use the originating inventory document to post changes';
  END IF;
  IF NEW."reversesId" IS NOT NULL AND EXISTS (
    SELECT 1 FROM "LedgerEntry" e WHERE e."tenantId" = NEW."tenantId" AND e."companyId" = NEW."companyId"
      AND e."id" = NEW."reversesId" AND e."sourceType" = 'inventory'
  ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Correct inventory postings using an inventory return or adjustment'; END IF;
  RETURN NEW;
END
$guard$;
CREATE TRIGGER ledger_inventory_source BEFORE INSERT OR UPDATE ON "LedgerEntry" FOR EACH ROW EXECUTE FUNCTION stock_ledger_source_guard();

CREATE FUNCTION stock_inventory_entry(tenant_arg uuid, company_arg uuid, document_arg uuid, date_arg date,
  description_arg text, currency_arg text, lines_arg jsonb) RETURNS uuid LANGUAGE plpgsql AS $entry$
DECLARE journal_id uuid; entry_id uuid := gen_random_uuid();
BEGIN
  SELECT "id" INTO journal_id FROM "LedgerJournal" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "type" = 'inventory';
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Configure a dedicated inventory journal'; END IF;
  INSERT INTO "LedgerEntry" ("id","tenantId","companyId","journalId","date","description","currency","baseCurrency",
    "rate","rateDate","rateSource","idempotencyKey","fingerprint","sourceType","sourceId","sourceEvent")
    VALUES (entry_id,tenant_arg,company_arg,journal_id,date_arg,left(description_arg,250),currency_arg,currency_arg,
      1,date_arg,'base',gen_random_uuid(),encode(sha256(document_arg::text::bytea),'hex'),'inventory',document_arg,'posted');
  INSERT INTO "LedgerLine" ("id","tenantId","companyId","entryId","accountId","position","debit","credit","baseDebit","baseCredit")
    SELECT gen_random_uuid(),tenant_arg,company_arg,entry_id,(element->>'account')::uuid,ordinal,
      (element->>'debit')::numeric,(element->>'credit')::numeric,(element->>'debit')::numeric,(element->>'credit')::numeric
      FROM jsonb_array_elements(lines_arg) WITH ORDINALITY AS lines(element, ordinal);
  UPDATE "LedgerEntry" SET "status" = 'posted', "postedById" = org_actor() WHERE "id" = entry_id;
  RETURN entry_id;
END
$entry$;

CREATE OR REPLACE FUNCTION ledger_post_guard() RETURNS trigger LANGUAGE plpgsql AS $guard$
DECLARE
  valid_lines int;
  total_lines int;
  debit_total numeric;
  credit_total numeric;
  base_debit_total numeric;
  base_credit_total numeric;
  open_period uuid;
  journal_code text;
  allocated int;
  journal_kind "LedgerJournalType";
BEGIN
  PERFORM ledger_lock(CASE WHEN TG_OP = 'DELETE' THEN OLD."companyId" ELSE NEW."companyId" END);
  IF TG_OP <> 'INSERT' AND OLD."status" = 'posted' THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Posted ledger entries are immutable';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  IF TG_OP = 'UPDATE' AND (NEW."tenantId", NEW."companyId", NEW."id", NEW."idempotencyKey") IS DISTINCT FROM
     (OLD."tenantId", OLD."companyId", OLD."id", OLD."idempotencyKey") THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Ledger entry identity is immutable';
  END IF;
  IF NEW."status" = 'draft' THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' OR NEW."postedById" IS DISTINCT FROM org_actor()
    OR (ledger_scope(NEW."tenantId", NEW."companyId", CASE WHEN NEW."reversesId" IS NULL THEN 'accounting.post' ELSE 'accounting.reverse' END)
      OR (NEW."sourceType" = 'inventory' AND NEW."sourceEvent" = 'posted' AND stock_trusted_writer()
        AND stock_scope(NEW."tenantId", NEW."companyId", 'post'))) IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Use authorized ledger posting';
  END IF;
  SELECT p."id" INTO open_period FROM "LedgerPeriod" p JOIN "LedgerYear" y ON y."id" = p."yearId"
    WHERE p."tenantId" = NEW."tenantId" AND p."companyId" = NEW."companyId"
    AND p."closedAt" IS NULL AND y."closedAt" IS NULL AND NEW."date" BETWEEN p."start" AND p."end";
  IF open_period IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'No open fiscal period for entry date';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "OrgCompany" c WHERE c."tenantId" = NEW."tenantId"
    AND c."id" = NEW."companyId" AND c."baseCurrency" = NEW."baseCurrency") THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Ledger base currency does not match the company';
  END IF;
  IF (NEW."currency" = NEW."baseCurrency" AND NEW."rate" <> 1)
    OR (NEW."currency" <> NEW."baseCurrency" AND NEW."reversesId" IS NULL AND NOT EXISTS (
      SELECT 1 FROM "LedgerRate" r WHERE r."tenantId" = NEW."tenantId" AND r."companyId" = NEW."companyId"
      AND r."from" = NEW."currency" AND r."to" = NEW."baseCurrency" AND r."date" = NEW."rateDate"
      AND r."rate" = NEW."rate" AND r."source" = NEW."rateSource"
    )) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Ledger exchange-rate snapshot is invalid';
  END IF;
  SELECT j."type" INTO journal_kind FROM "LedgerJournal" j WHERE j."tenantId" = NEW."tenantId"
    AND j."companyId" = NEW."companyId" AND j."id" = NEW."journalId";
  SELECT count(*), sum(l."debit"), sum(l."credit"), sum(l."baseDebit"), sum(l."baseCredit")
    INTO total_lines, debit_total, credit_total, base_debit_total, base_credit_total FROM "LedgerLine" l WHERE l."tenantId" = NEW."tenantId" AND l."companyId" = NEW."companyId" AND l."entryId" = NEW."id";
  SELECT count(*) INTO valid_lines FROM "LedgerLine" l JOIN "LedgerAccount" a ON a."id" = l."accountId"
    WHERE l."tenantId" = NEW."tenantId" AND l."companyId" = NEW."companyId" AND l."entryId" = NEW."id"
    AND (a."active" OR NEW."reversesId" IS NOT NULL) AND a."postable"
    AND l."baseDebit" = round(l."debit" * NEW."rate", 4) AND l."baseCredit" = round(l."credit" * NEW."rate", 4)
    AND (journal_kind <> 'opening' OR a."type" IN ('asset', 'liability', 'equity'));
  IF total_lines < 2 OR valid_lines <> total_lines THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Invalid ledger lines';
  END IF;
  IF debit_total <> credit_total OR base_debit_total <> base_credit_total THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Ledger entry is unbalanced';
  END IF;
  IF NEW."reversesId" IS NOT NULL AND (
    NOT EXISTS (SELECT 1 FROM "LedgerEntry" e WHERE e."id" = NEW."reversesId" AND e."status" = 'posted'
      AND e."journalId" = NEW."journalId" AND e."date" <= NEW."date" AND e."currency" = NEW."currency" AND e."rate" = NEW."rate"
      AND e."rateDate" = NEW."rateDate" AND e."rateSource" = NEW."rateSource" AND e."baseCurrency" = NEW."baseCurrency"
      AND e."reversesId" IS NULL)
    OR EXISTS (
      SELECT 1 FROM (SELECT "position", "accountId", "debit", "credit" FROM "LedgerLine" WHERE "entryId" = NEW."reversesId") old_line
      FULL JOIN (SELECT "position", "accountId", "debit", "credit" FROM "LedgerLine" WHERE "entryId" = NEW."id") new_line USING ("position")
      WHERE old_line."accountId" IS DISTINCT FROM new_line."accountId"
        OR old_line."debit" IS DISTINCT FROM new_line."credit" OR old_line."credit" IS DISTINCT FROM new_line."debit"
    )
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Reversal does not match its original entry';
  END IF;
  UPDATE "LedgerJournal" SET "nextNumber" = "nextNumber" + 1
    WHERE "tenantId" = NEW."tenantId" AND "companyId" = NEW."companyId" AND "id" = NEW."journalId"
    RETURNING "code", "nextNumber" - 1 INTO journal_code, allocated;
  IF allocated IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Journal numbering is unavailable';
  END IF;
  NEW."periodId" = open_period;
  NEW."number" = journal_code || '-' || lpad(allocated::text, greatest(6, length(allocated::text)), '0');
  NEW."postedAt" = clock_timestamp();
  RETURN NEW;
END
$guard$;

CREATE FUNCTION stock_post(tenant_arg uuid, company_arg uuid, document_arg uuid)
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
  IF stock_scope(tenant_arg, company_arg, 'post') IS NOT TRUE THEN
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
      UPDATE "StockReservation" SET "consumed" = "consumed" + quantity WHERE "id" = reservation."id";
    END IF;

    next_quantity := valuation."quantity";
    next_value := valuation."value";
    movement_value := 0;
    IF current_line."sourceId" IS NOT NULL THEN
      PERFORM stock_apply_balance(tenant_arg, company_arg, product."id", current_line."sourceId", -quantity, reserved_delta);
      IF valuation."quantity" < quantity THEN
        RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Stock quantity cannot become negative';
      END IF;
      movement_value := CASE WHEN quantity = valuation."quantity" THEN valuation."value"
        ELSE round(valuation."value" * quantity / valuation."quantity",4) END;
      IF document."kind" <> 'transfer' THEN
        next_quantity := next_quantity - quantity;
        next_value := next_value - movement_value;
      END IF;
    END IF;
    IF current_line."destinationId" IS NOT NULL THEN
      PERFORM stock_apply_balance(tenant_arg, company_arg, product."id", current_line."destinationId", quantity, 0);
      IF document."kind" <> 'transfer' THEN
        movement_value := CASE WHEN document."kind" = 'deliveryReturn' AND total_returned + quantity = original_quantity
          THEN original_value - returned_value
          WHEN document."kind" = 'deliveryReturn' THEN least(original_value - returned_value, round(original_value * quantity / original_quantity,4))
          ELSE current_line."inboundValue" END;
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

CREATE FUNCTION stock_master_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $guard$
BEGIN
  PERFORM ledger_lock(OLD."companyId");
  IF TG_TABLE_NAME = 'CatalogProduct' THEN
    IF (OLD."kind",OLD."unitId") IS DISTINCT FROM (NEW."kind",NEW."unitId") AND EXISTS (
      SELECT 1 FROM "StockValuation" v WHERE v."productId" = OLD."id" AND v."lastDate" IS NOT NULL
    ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'A product with stock history keeps its classification and base unit'; END IF;
    IF (NOT NEW."active" OR OLD."inventoryAccountId" IS DISTINCT FROM NEW."inventoryAccountId") AND EXISTS (
      SELECT 1 FROM "StockValuation" v WHERE v."productId" = OLD."id" AND v."quantity" > 0
    ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Clear or reclassify inventory before changing its stock account or activity'; END IF;
  ELSIF TG_TABLE_NAME = 'StockLocation' THEN
    IF (NOT NEW."active" OR OLD."warehouseId" <> NEW."warehouseId") AND EXISTS (
      SELECT 1 FROM "StockBalance" b WHERE b."locationId" = OLD."id" AND b."onHand" > 0
    ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Move all stock before archiving or relocating the location'; END IF;
  ELSIF NOT NEW."active" AND EXISTS (
    SELECT 1 FROM "StockLocation" l JOIN "StockBalance" b ON b."locationId" = l."id" WHERE l."warehouseId" = OLD."id" AND b."onHand" > 0
  ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Move all stock before archiving the warehouse'; END IF;
  RETURN NEW;
END
$guard$;
CREATE TRIGGER stock_master_guard BEFORE UPDATE ON "CatalogProduct" FOR EACH ROW EXECUTE FUNCTION stock_master_guard();
CREATE TRIGGER stock_master_guard BEFORE UPDATE ON "StockWarehouse" FOR EACH ROW EXECUTE FUNCTION stock_master_guard();
CREATE TRIGGER stock_master_guard BEFORE UPDATE ON "StockLocation" FOR EACH ROW EXECUTE FUNCTION stock_master_guard();

DO $scope$
DECLARE ns text := current_schema();
BEGIN
  EXECUTE format('ALTER FUNCTION ledger_post_guard() SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION ledger_mapping_guard() SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION stock_location_active(uuid,uuid,uuid) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION stock_apply_balance(uuid,uuid,uuid,uuid,numeric,numeric) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION stock_reserve(uuid,uuid,uuid,uuid,numeric,uuid,text) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION stock_release(uuid,uuid,uuid) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION stock_trusted_writer() SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION stock_ledger_source_guard() SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION stock_inventory_entry(uuid,uuid,uuid,date,text,text,jsonb) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION stock_post(uuid,uuid,uuid) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION stock_master_guard() SET search_path TO pg_catalog, %I', ns);
END
$scope$;
REVOKE ALL ON FUNCTION stock_location_active(uuid,uuid,uuid), stock_apply_balance(uuid,uuid,uuid,uuid,numeric,numeric),
  stock_reserve(uuid,uuid,uuid,uuid,numeric,uuid,text), stock_release(uuid,uuid,uuid),
  stock_trusted_writer(), stock_ledger_source_guard(), stock_inventory_entry(uuid,uuid,uuid,date,text,text,jsonb),
  stock_post(uuid,uuid,uuid), stock_master_guard() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION stock_reserve(uuid,uuid,uuid,uuid,numeric,uuid,text), stock_release(uuid,uuid,uuid),
  stock_trusted_writer(), stock_post(uuid,uuid,uuid) TO erp_platform_organization;

COMMIT;
