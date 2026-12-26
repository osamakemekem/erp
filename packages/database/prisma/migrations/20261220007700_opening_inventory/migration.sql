BEGIN;

ALTER TABLE "StockDocument" ADD COLUMN "openingImportedById" uuid REFERENCES "AuthIdentity"(id) ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION stock_opening_actor() RETURNS trigger LANGUAGE plpgsql AS $actor$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."kind" = 'opening' THEN
      NEW."openingImportedById" := org_actor();
      IF NEW."openingImportedById" IS NULL THEN
        RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Opening stock requires a scoped importing actor';
      END IF;
    ELSE
      NEW."openingImportedById" := NULL;
    END IF;
  ELSIF NEW."openingImportedById" IS DISTINCT FROM OLD."openingImportedById" THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Opening stock importer is immutable';
  ELSIF OLD."kind" = 'opening' AND (NEW."date",NEW."reference",NEW."notes",NEW."fingerprint") IS DISTINCT FROM
    (OLD."date",OLD."reference",OLD."notes",OLD."fingerprint") THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Opening stock import details are immutable';
  END IF;
  RETURN NEW;
END
$actor$;
CREATE TRIGGER stock_opening_actor BEFORE INSERT OR UPDATE ON "StockDocument" FOR EACH ROW EXECUTE FUNCTION stock_opening_actor();

CREATE FUNCTION stock_opening_blocked(tenant_arg uuid, company_arg uuid, product_arg uuid, location_arg uuid, day_arg date, except_arg uuid)
RETURNS boolean LANGUAGE sql STABLE AS $blocked$
  SELECT EXISTS (
    SELECT FROM "StockDocumentLine" l JOIN "StockDocument" d
      ON (d."tenantId",d."companyId",d.id) = (l."tenantId",l."companyId",l."documentId")
    WHERE l."tenantId" = tenant_arg AND l."companyId" = company_arg AND l."productId" = product_arg
      AND d."status" = 'posted' AND d.id IS DISTINCT FROM except_arg
      AND (d."kind" <> 'opening' OR d."date" <> day_arg OR l."destinationId" = location_arg)
  )
$blocked$;

CREATE FUNCTION stock_opening_inputs(tenant_arg uuid, company_arg uuid, day_arg date, items jsonb)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER AS $inputs$
  SELECT jsonb_build_object(
    'currency', c."baseCurrency",
    'openPeriod', day_arg <= (CURRENT_TIMESTAMP AT TIME ZONE c."timeZone")::date AND EXISTS (
      SELECT FROM "LedgerPeriod" p JOIN "LedgerYear" y ON y.id = p."yearId"
      WHERE p."tenantId" = tenant_arg AND p."companyId" = company_arg
        AND p."closedAt" IS NULL AND y."closedAt" IS NULL AND day_arg BETWEEN p."start" AND p."end"
    ),
    'journalReady', EXISTS (SELECT FROM "LedgerJournal" j WHERE j."tenantId" = tenant_arg AND j."companyId" = company_arg AND j."type" = 'inventory'),
    'rows', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'productId', p.id, 'name', p.name, 'unitId', u.id, 'precision', u.precision, 'tracking', p."trackingMode",
        'locationId', l.id, 'priorStock', stock_opening_blocked(tenant_arg, company_arg, p.id, l.id, day_arg, NULL),
        'traceExists', t.id IS NOT NULL, 'traceExpiry', t."expiresOn",
        'accountsReady', m."accountId" IS NOT NULL AND master_eligible_account(tenant_arg,company_arg,m."accountId",'equity')
          AND a."accountId" IS DISTINCT FROM m."accountId" AND master_eligible_account(tenant_arg,company_arg,a."accountId",'asset')
      ) ORDER BY r.position), '[]'::jsonb)
      FROM jsonb_array_elements(items) WITH ORDINALITY AS r(item,position)
      LEFT JOIN "CatalogProduct" p ON p."tenantId" = tenant_arg AND p."companyId" = company_arg
        AND p.sku = r.item->>'sku' AND p."active" AND p."kind" = 'stockable'
      LEFT JOIN "CatalogUnit" u ON (u."tenantId",u."companyId",u.id) = (p."tenantId",p."companyId",p."unitId") AND u."active"
      LEFT JOIN "StockWarehouse" w ON w."tenantId" = tenant_arg AND w."companyId" = company_arg AND w.code = r.item->>'warehouseCode' AND w."active"
      LEFT JOIN "StockLocation" l ON (l."tenantId",l."companyId",l."warehouseId") = (w."tenantId",w."companyId",w.id)
        AND l.code = r.item->>'locationCode' AND l."active"
      LEFT JOIN "StockTraceCode" t ON (t."tenantId",t."companyId",t."productId") = (p."tenantId",p."companyId",p.id)
        AND t.code = r.item->>'traceCode'
      LEFT JOIN "LedgerPostingMap" m ON m."tenantId" = tenant_arg AND m."companyId" = company_arg AND m."purpose" = 'stockOpeningClearing'
      LEFT JOIN "LedgerPostingMap" fallback ON fallback."tenantId" = tenant_arg AND fallback."companyId" = company_arg AND fallback."purpose" = 'stockAsset'
      CROSS JOIN LATERAL (SELECT coalesce(p."inventoryAccountId",fallback."accountId") AS "accountId") a
    )
  )
  FROM "OrgCompany" c
  WHERE c."tenantId" = tenant_arg AND c.id = company_arg
    AND stock_scope(tenant_arg,company_arg,'view') IS TRUE AND stock_scope(tenant_arg,company_arg,'create') IS TRUE
$inputs$;


CREATE OR REPLACE FUNCTION stock_line_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $guard$
DECLARE
  scope_tenant uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD."tenantId" ELSE NEW."tenantId" END;
  scope_company uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD."companyId" ELSE NEW."companyId" END;
  document_id uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD."documentId" ELSE NEW."documentId" END;
  doc_kind "StockDocumentKind";
  doc_state "StockDocumentStatus";
  quantity_factor numeric;
  quantity_scale integer;
BEGIN
  PERFORM ledger_lock(scope_company);
  SELECT d."kind", d."status" INTO doc_kind, doc_state FROM "StockDocument" d
    WHERE d."tenantId" = scope_tenant AND d."companyId" = scope_company AND d."id" = document_id;
  IF doc_state IS DISTINCT FROM 'draft' THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Only a draft stock document can change lines';
  END IF;
  IF doc_kind = 'opening' AND TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Opening stock import lines are immutable';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  IF TG_OP = 'UPDATE' AND (OLD."id", OLD."tenantId", OLD."companyId", OLD."documentId") IS DISTINCT FROM
    (NEW."id", NEW."tenantId", NEW."companyId", NEW."documentId") THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Stock line identity is immutable';
  END IF;
  SELECT CASE WHEN p."unitId" = u."id" THEN 1 ELSE c."baseQuantity" END, u."precision"
    INTO quantity_factor, quantity_scale
    FROM "CatalogProduct" p JOIN "CatalogUnit" u ON u."id" = NEW."unitId" AND u."tenantId" = scope_tenant AND u."companyId" = scope_company AND u."active"
    LEFT JOIN "CatalogConversion" c ON c."productId" = p."id" AND c."unitId" = u."id" AND c."active"
    WHERE p."tenantId" = scope_tenant AND p."companyId" = scope_company AND p."id" = NEW."productId"
      AND p."kind" = 'stockable' AND p."active";
  IF quantity_factor IS NULL OR round(NEW."quantity", quantity_scale) <> NEW."quantity" OR
    round(NEW."quantity" * quantity_factor, 6) <> NEW."quantity" * quantity_factor THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Use an active stockable product and a supported unit quantity';
  END IF;
  NEW."baseQuantity" := NEW."quantity" * quantity_factor;
  IF NOT (
    CASE doc_kind
      WHEN 'opening' THEN NEW."sourceId" IS NULL AND NEW."destinationId" IS NOT NULL
      WHEN 'receipt' THEN NEW."sourceId" IS NULL AND NEW."destinationId" IS NOT NULL
      WHEN 'delivery' THEN NEW."sourceId" IS NOT NULL AND NEW."destinationId" IS NULL
      WHEN 'transfer' THEN NEW."sourceId" IS NOT NULL AND NEW."destinationId" IS NOT NULL
      WHEN 'adjustment' THEN (NEW."sourceId" IS NOT NULL) <> (NEW."destinationId" IS NOT NULL)
      WHEN 'receiptReturn' THEN NEW."sourceId" IS NOT NULL AND NEW."destinationId" IS NULL
      WHEN 'deliveryReturn' THEN NEW."sourceId" IS NULL AND NEW."destinationId" IS NOT NULL
    END
  ) OR (NEW."originalLineId" IS NOT NULL) <> (doc_kind IN ('receiptReturn','deliveryReturn'))
    OR (NEW."id" = NEW."originalLineId")
    OR (NEW."reservationId" IS NOT NULL AND doc_kind <> 'delivery')
    OR (NEW."inboundValue" IS NOT NULL) <> (doc_kind IN ('receipt','opening') OR (doc_kind = 'adjustment' AND NEW."destinationId" IS NOT NULL)) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Stock line does not match its document kind';
  END IF;
  RETURN NEW;
END
$guard$;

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
      WHEN 'stockOpeningClearing' THEN 'equity'
      WHEN 'stockAdjustmentGain' THEN 'revenue'
      WHEN 'stockAdjustmentLoss' THEN 'expense'
      WHEN 'purchaseServiceExpense' THEN 'expense'
      WHEN 'purchaseVarianceGain' THEN 'revenue'
      WHEN 'purchaseVarianceLoss' THEN 'expense'
    END)::"LedgerAccountType")
  THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Posting account does not match its configured purpose'; END IF;
  IF TG_OP = 'UPDATE' AND OLD."purpose" = 'stockAsset' AND OLD."accountId" <> NEW."accountId" AND EXISTS (
      SELECT 1 FROM "StockValuation" v JOIN "CatalogProduct" p ON p."id" = v."productId"
      WHERE v."tenantId" = OLD."tenantId" AND v."companyId" = OLD."companyId" AND v."value" > 0 AND p."inventoryAccountId" IS NULL
  ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Clear or reclassify inventory value before changing its control account'; END IF;
  RETURN NEW;
END
$guard$;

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
  IF document."kind" = 'opening' AND EXISTS (
    SELECT FROM "StockDocumentLine" l WHERE l."tenantId" = tenant_arg AND l."companyId" = company_arg AND l."documentId" = document_arg
      AND stock_opening_blocked(tenant_arg, company_arg, l."productId", l."destinationId", document."date", document_arg)
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Opening stock already exists here or ordinary stock activity has started';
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
        WHEN document."kind" = 'opening' THEN 'stockOpeningClearing'::"LedgerPostingPurpose"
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


DO $path$
BEGIN
  EXECUTE format('ALTER FUNCTION stock_opening_actor() SET search_path TO pg_catalog, %I, pg_temp', current_schema());
  EXECUTE format('ALTER FUNCTION stock_opening_blocked(uuid,uuid,uuid,uuid,date,uuid) SET search_path TO pg_catalog, %I, pg_temp', current_schema());
  EXECUTE format('ALTER FUNCTION stock_opening_inputs(uuid,uuid,date,jsonb) SET search_path TO pg_catalog, %I, pg_temp', current_schema());
END
$path$;
REVOKE ALL ON FUNCTION stock_opening_actor(), stock_opening_blocked(uuid,uuid,uuid,uuid,date,uuid), stock_opening_inputs(uuid,uuid,date,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION stock_opening_inputs(uuid,uuid,date,jsonb) TO erp_platform_organization;

COMMIT;
