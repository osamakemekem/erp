BEGIN;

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
      UPDATE "StockReservation" SET "consumed" = "consumed" + current_line."baseQuantity" WHERE "id" = reservation."id";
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

DO $scope$
BEGIN
  EXECUTE format('ALTER FUNCTION stock_post(uuid,uuid,uuid) SET search_path TO pg_catalog, %I', current_schema());
END
$scope$;

COMMIT;
