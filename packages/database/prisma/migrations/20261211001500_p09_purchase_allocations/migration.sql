BEGIN;

CREATE OR REPLACE FUNCTION purchase_new_order(tenant_arg uuid, company_arg uuid, key_arg uuid, fingerprint_arg text,
  request_arg uuid, quote_arg uuid, supplier_arg uuid, date_arg date, expected_arg date, currency_arg text, notes_arg text, payload jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $order$
DECLARE prior "PurchaseOrder"%ROWTYPE; supplier "TradeContact"%ROWTYPE; quote "SupplierQuote"%ROWTYPE;
  record_id uuid := gen_random_uuid(); item record; snapshot record; product_id uuid; unit_id uuid; line_qty numeric;
  request_limit numeric; allocated numeric; selected_lines jsonb := payload;
BEGIN
  IF purchase_scope(tenant_arg,company_arg,'create') IS NOT TRUE THEN RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Purchase order unavailable'; END IF;
  PERFORM ledger_lock(company_arg);
  SELECT * INTO prior FROM "PurchaseOrder" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "idempotencyKey" = key_arg;
  IF FOUND THEN
    IF prior."fingerprint" <> fingerprint_arg THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Order retry differs'; END IF;
    RETURN prior."id";
  END IF;
  IF quote_arg IS NOT NULL THEN
    SELECT * INTO quote FROM "SupplierQuote" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "id" = quote_arg AND "status" = 'received';
    IF NOT FOUND OR quote."date" > date_arg OR quote."expiration" < date_arg OR (supplier_arg IS NOT NULL AND supplier_arg <> quote."supplierId")
      OR (request_arg IS NOT NULL AND request_arg IS DISTINCT FROM quote."requestId")
      OR (currency_arg IS NOT NULL AND currency_arg <> quote."currency") THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'An order needs a currently valid supplier quote';
    END IF;
    supplier_arg := quote."supplierId";
    request_arg := quote."requestId";
    currency_arg := quote."currency";
    SELECT jsonb_agg(jsonb_build_object('productId',l."productId",'unitId',l."unitId",'quantity',l."quantity",'unitPrice',l."unitPrice")
      ORDER BY l."position") INTO selected_lines FROM "SupplierQuoteLine" l WHERE l."quoteId" = quote_arg;
  END IF;
  SELECT * INTO supplier FROM "TradeContact" c WHERE c."tenantId" = tenant_arg AND c."companyId" = company_arg AND c."id" = supplier_arg
    AND c."supplier" AND c."active";
  IF NOT FOUND OR expected_arg < date_arg OR currency_arg IS NULL OR selected_lines IS NULL OR jsonb_array_length(selected_lines) NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Order requires supplier, currency, valid lines and dates';
  END IF;
  IF request_arg IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "PurchaseRequest" r WHERE r."tenantId" = tenant_arg AND r."companyId" = company_arg AND r."id" = request_arg
      AND r."status" = 'approved' AND r."date" <= date_arg
  ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Order requires an approved purchase request'; END IF;
  INSERT INTO "PurchaseOrder" ("id","tenantId","companyId","requestId","quoteId","supplierId","number","supplierName","supplierTaxNumber",
    "paymentDays","currency","date","expectedDate","notes","requestedById","idempotencyKey","fingerprint")
    VALUES (record_id,tenant_arg,company_arg,request_arg,quote_arg,supplier_arg,document_number(tenant_arg,company_arg,'PO',date_arg),
      supplier."name",supplier."taxNumber",supplier."paymentDays",currency_arg,date_arg,expected_arg,notes_arg,org_actor(),key_arg,fingerprint_arg);
  FOR item IN SELECT value,ordinality FROM jsonb_array_elements(selected_lines) WITH ORDINALITY LOOP
    product_id := (item.value->>'productId')::uuid;
    unit_id := (item.value->>'unitId')::uuid;
    line_qty := (item.value->>'quantity')::numeric;
    SELECT * INTO snapshot FROM purchase_product_line(tenant_arg,company_arg,product_id,unit_id,line_qty);
    IF request_arg IS NOT NULL THEN
      SELECT coalesce(sum(l."quantity"),0) INTO request_limit FROM "PurchaseRequestLine" l
        WHERE l."requestId" = request_arg AND l."productId" = product_id AND l."unitId" = unit_id;
      SELECT coalesce(sum(CASE WHEN o."status" = 'closed' THEN coalesce((
          SELECT sum(r."quantity" - coalesce((SELECT sum(t."quantity") FROM "PurchaseReturnLine" t WHERE t."receiptLineId" = r."id"),0))
            FROM "PurchaseReceiptLine" r WHERE r."orderLineId" = l."id"
        ),0) ELSE l."quantity" END),0) INTO allocated FROM "PurchaseOrderLine" l JOIN "PurchaseOrder" o ON o."id" = l."orderId"
        WHERE o."requestId" = request_arg AND o."status" NOT IN ('rejected','cancelled') AND l."productId" = product_id AND l."unitId" = unit_id;
      IF line_qty > request_limit - allocated THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Order exceeds the approved request'; END IF;
    END IF;
    INSERT INTO "PurchaseOrderLine" ("id","tenantId","companyId","orderId","productId","unitId","quantity","position",
      "unitPrice","baseFactor","taxPercent","taxInclusive","snapshotName","snapshotSku","snapshotUnit","snapshotKind")
      VALUES (gen_random_uuid(),tenant_arg,company_arg,record_id,product_id,unit_id,line_qty,item.ordinality,
        (item.value->>'unitPrice')::numeric,snapshot.factor,snapshot.percent,snapshot.inclusive,snapshot.name,snapshot.sku,snapshot.unit,snapshot.kind);
  END LOOP;
  IF quote_arg IS NOT NULL THEN UPDATE "SupplierQuote" SET "status" = 'selected' WHERE "id" = quote_arg; END IF;
  RETURN record_id;
END
$order$;

CREATE OR REPLACE FUNCTION purchase_new_quote(tenant_arg uuid, company_arg uuid, key_arg uuid, fingerprint_arg text,
  request_arg uuid, supplier_arg uuid, date_arg date, currency_arg text, notes_arg text, payload jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $quote$
DECLARE prior "SupplierQuote"%ROWTYPE; supplier "TradeContact"%ROWTYPE;
  record_id uuid := gen_random_uuid(); item record; snapshot record;
BEGIN
  IF purchase_scope(tenant_arg,company_arg,'create') IS NOT TRUE THEN RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Supplier quote unavailable'; END IF;
  PERFORM ledger_lock(company_arg);
  SELECT * INTO prior FROM "SupplierQuote" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "idempotencyKey" = key_arg;
  IF FOUND THEN
    IF prior."fingerprint" <> fingerprint_arg THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Quote retry differs'; END IF;
    RETURN prior."id";
  END IF;
  SELECT * INTO supplier FROM "TradeContact" c WHERE c."tenantId" = tenant_arg AND c."companyId" = company_arg AND c."id" = supplier_arg
    AND c."supplier" AND c."active";
  IF NOT FOUND OR jsonb_array_length(payload) NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Quote requires an active supplier and at least one line';
  END IF;
  IF request_arg IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "PurchaseRequest" r WHERE r."tenantId" = tenant_arg AND r."companyId" = company_arg AND r."id" = request_arg
      AND r."status" = 'approved' AND r."date" <= date_arg
  ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Quote requires an approved purchase request'; END IF;
  INSERT INTO "SupplierQuote" ("id","tenantId","companyId","requestId","supplierId","number","supplierName","currency","date","notes",
    "idempotencyKey","fingerprint") VALUES (record_id,tenant_arg,company_arg,request_arg,supplier_arg,
    document_number(tenant_arg,company_arg,'RFQ',date_arg),supplier."name",currency_arg,date_arg,notes_arg,key_arg,fingerprint_arg);
  FOR item IN SELECT value,ordinality FROM jsonb_array_elements(payload) WITH ORDINALITY LOOP
    SELECT * INTO snapshot FROM purchase_product_line(tenant_arg,company_arg,(item.value->>'productId')::uuid,
      (item.value->>'unitId')::uuid,(item.value->>'quantity')::numeric);
    IF request_arg IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM "PurchaseRequestLine" l WHERE l."requestId" = request_arg AND l."productId" = (item.value->>'productId')::uuid
        AND l."unitId" = (item.value->>'unitId')::uuid
      GROUP BY l."productId",l."unitId" HAVING sum(l."quantity") >= (item.value->>'quantity')::numeric + coalesce((
        SELECT sum(q."quantity") FROM "SupplierQuoteLine" q WHERE q."quoteId" = record_id
          AND q."productId" = l."productId" AND q."unitId" = l."unitId"
      ),0)
    ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Quote line exceeds the approved request'; END IF;
    INSERT INTO "SupplierQuoteLine" ("id","tenantId","companyId","quoteId","productId","unitId","quantity","position",
      "snapshotName","snapshotSku","snapshotUnit") VALUES (gen_random_uuid(),tenant_arg,company_arg,record_id,
      (item.value->>'productId')::uuid,(item.value->>'unitId')::uuid,(item.value->>'quantity')::numeric,item.ordinality,snapshot.name,snapshot.sku,snapshot.unit);
  END LOOP;
  RETURN record_id;
END
$quote$;

CREATE OR REPLACE FUNCTION purchase_debit_note(tenant_arg uuid, company_arg uuid, bill_arg uuid, key_arg uuid, fingerprint_arg text,
  date_arg date, reference_arg text, journal_arg uuid, payload jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $credit$
DECLARE
  prior "VendorBill"%ROWTYPE;
  original_bill "VendorBill"%ROWTYPE;
  match record;
  credited record;
  similar_qty numeric;
  fx record;
  item jsonb;
  qty numeric;
  portion numeric;
  is_final boolean;
  net_amount numeric;
  tax_amount numeric;
  base_gross numeric;
  base_tax numeric;
  base_net numeric;
  accrued numeric;
  variance numeric;
  original_ap uuid;
  note_id uuid := gen_random_uuid();
  ledger_id uuid;
  net_total numeric := 0;
  tax_total numeric := 0;
  ap_total numeric := 0;
  number_arg text;
  note_lines jsonb := '[]'::jsonb;
  ledger_lines jsonb := '[]'::jsonb;
BEGIN
  IF purchase_scope(tenant_arg,company_arg,'post') IS NOT TRUE THEN RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Supplier debit note unavailable'; END IF;
  PERFORM ledger_lock(company_arg);
  SELECT * INTO prior FROM "VendorBill" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "idempotencyKey" = key_arg;
  IF FOUND THEN
    IF prior."fingerprint" <> fingerprint_arg THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Debit note retry differs'; END IF;
    RETURN prior."id";
  END IF;
  SELECT * INTO original_bill FROM "VendorBill" b WHERE b."tenantId" = tenant_arg AND b."companyId" = company_arg AND b."id" = bill_arg AND b."kind" = 'bill';
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF date_arg < original_bill."date" OR jsonb_array_length(payload) NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Debit note must follow the original bill and reference return quantities';
  END IF;
  SELECT * INTO fx FROM purchase_exchange(tenant_arg,company_arg,(SELECT c."baseCurrency" FROM "OrgCompany" c WHERE c."id" = company_arg),date_arg);
  FOR item IN SELECT value FROM jsonb_array_elements(payload) LOOP
    SELECT l.*,q."id" AS return_line_id,q."quantity" AS returned_quantity,o."snapshotKind" AS product_kind INTO match
      FROM "PurchaseReturnLine" q JOIN "PurchaseReturn" r ON r."id" = q."returnId"
      JOIN "VendorBillLine" l ON l."receiptLineId" = q."receiptLineId" JOIN "PurchaseReceiptLine" rl ON rl."id" = q."receiptLineId"
      JOIN "PurchaseOrderLine" o ON o."id" = rl."orderLineId"
      WHERE q."id" = (item->>'returnLineId')::uuid AND l."billId" = bill_arg AND r."date" <= date_arg;
    IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Debit note must match the original billed receipt and a completed return'; END IF;
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(note_lines) x WHERE x->>'receiptLineId' = match."receiptLineId"::text) THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Include each billed receipt line once per debit note';
    END IF;
    SELECT coalesce(sum(l."quantity"),0) AS quantity,coalesce(sum(l."net"),0) AS net,coalesce(sum(l."tax"),0) AS tax,
      coalesce(sum(l."baseNet"),0) AS base_net,coalesce(sum(l."baseTax"),0) AS base_tax,coalesce(sum(l."accrualValue"),0) AS accrual
      INTO credited FROM "VendorBillLine" l JOIN "VendorBill" b ON b."id" = l."billId"
      WHERE b."originalBillId" = bill_arg AND l."receiptLineId" = match."receiptLineId";
    SELECT coalesce(sum(l."quantity"),0) INTO similar_qty FROM "VendorBillLine" l WHERE l."returnLineId" = match.return_line_id;
    qty := (item->>'quantity')::numeric;
    IF qty <= 0 OR qty + credited.quantity > match."quantity" OR qty + similar_qty > match.returned_quantity THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Debit note exceeds the returned or still creditable billed quantity';
    END IF;
    portion := qty / match."quantity";
    is_final := qty + credited.quantity = match."quantity";
    net_amount := CASE WHEN is_final THEN match."net" - credited.net ELSE least(match."net" - credited.net,round(match."net" * portion,4)) END;
    tax_amount := CASE WHEN is_final THEN match."tax" - credited.tax ELSE least(match."tax" - credited.tax,round(match."tax" * portion,4)) END;
    base_net := CASE WHEN is_final THEN match."baseNet" - credited.base_net ELSE least(match."baseNet" - credited.base_net,round(match."baseNet" * portion,4)) END;
    base_tax := CASE WHEN is_final THEN match."baseTax" - credited.base_tax ELSE least(match."baseTax" - credited.base_tax,round(match."baseTax" * portion,4)) END;
    base_gross := base_net + base_tax;
    accrued := CASE WHEN is_final THEN match."accrualValue" - credited.accrual
      ELSE least(match."accrualValue" - credited.accrual,round(match."accrualValue" * portion,4)) END;
    IF match.product_kind = 'stockable' THEN
      IF accrued > 0 THEN ledger_lines := ledger_lines || purchase_finance_line(purchase_control_account(tenant_arg,company_arg,'goodsReceived'),-accrued); END IF;
      variance := base_net - accrued;
      IF variance <> 0 THEN ledger_lines := ledger_lines || purchase_finance_line(purchase_control_account(tenant_arg,company_arg,
        CASE WHEN variance > 0 THEN 'purchaseVarianceLoss'::"LedgerPostingPurpose" ELSE 'purchaseVarianceGain'::"LedgerPostingPurpose" END),-variance); END IF;
    ELSIF base_net > 0 THEN ledger_lines := ledger_lines || purchase_finance_line(purchase_control_account(tenant_arg,company_arg,'purchaseServiceExpense'),-base_net); END IF;
    IF base_tax > 0 THEN ledger_lines := ledger_lines || purchase_finance_line(purchase_control_account(tenant_arg,company_arg,'inputTax'),-base_tax); END IF;
    net_total := net_total + net_amount; tax_total := tax_total + tax_amount; ap_total := ap_total + base_gross;
    note_lines := note_lines || jsonb_build_array(jsonb_build_object('receiptLineId',match."receiptLineId",'returnLineId',match.return_line_id,
      'quantity',qty,'price',match."unitPrice",'net',net_amount,'tax',tax_amount,'total',net_amount + tax_amount,'baseNet',base_net,
      'baseTax',base_tax,'baseTotal',base_gross,'accrual',accrued));
  END LOOP;
  IF ap_total > 0 THEN
    SELECT l."accountId" INTO original_ap FROM "LedgerLine" l WHERE l."entryId" = original_bill."ledgerEntryId" ORDER BY l."position" DESC LIMIT 1;
    IF original_ap IS NULL THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Original supplier payable is missing'; END IF;
    ledger_lines := ledger_lines || purchase_finance_line(original_ap,ap_total);
  END IF;
  number_arg := document_number(tenant_arg,company_arg,'DN',date_arg);
  ledger_id := purchase_ledger_draft(tenant_arg,company_arg,journal_arg,note_id,'vendorBill',date_arg,number_arg || ' · ' || reference_arg,fx.base_currency,ledger_lines);
  INSERT INTO "VendorBill" ("id","tenantId","companyId","orderId","originalBillId","ledgerEntryId","supplierId","kind","number","supplierReference",
    "date","dueDate","currency","net","tax","total","rate","rateDate","rateSource","idempotencyKey","fingerprint","actorId")
    VALUES (note_id,tenant_arg,company_arg,original_bill."orderId",bill_arg,ledger_id,original_bill."supplierId",'debitNote',number_arg,reference_arg,
      date_arg,date_arg,original_bill."currency",net_total,tax_total,net_total + tax_total,original_bill."rate",original_bill."rateDate",
      original_bill."rateSource",key_arg,fingerprint_arg,org_actor());
  INSERT INTO "VendorBillLine" ("id","tenantId","companyId","billId","receiptLineId","returnLineId","quantity","unitPrice","net","tax","total",
    "baseNet","baseTax","baseTotal","accrualValue")
    SELECT gen_random_uuid(),tenant_arg,company_arg,note_id,(l->>'receiptLineId')::uuid,(l->>'returnLineId')::uuid,(l->>'quantity')::numeric,
      (l->>'price')::numeric,(l->>'net')::numeric,(l->>'tax')::numeric,(l->>'total')::numeric,
      (l->>'baseNet')::numeric,(l->>'baseTax')::numeric,(l->>'baseTotal')::numeric,(l->>'accrual')::numeric FROM jsonb_array_elements(note_lines) l;
  IF ledger_id IS NOT NULL THEN UPDATE "LedgerEntry" SET "status" = 'posted',"postedById" = org_actor() WHERE "id" = ledger_id; END IF;
  RETURN note_id;
END
$credit$;

DO $scope$
DECLARE ns text := current_schema();
BEGIN
  EXECUTE format('ALTER FUNCTION purchase_new_order(uuid,uuid,uuid,text,uuid,uuid,uuid,date,date,text,text,jsonb) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION purchase_new_quote(uuid,uuid,uuid,text,uuid,uuid,date,text,text,jsonb) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION purchase_debit_note(uuid,uuid,uuid,uuid,text,date,text,uuid,jsonb) SET search_path TO pg_catalog, %I', ns);
END
$scope$;

COMMIT;
