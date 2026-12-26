BEGIN;

ALTER TYPE "LedgerPostingPurpose" ADD VALUE 'purchaseServiceExpense';
ALTER TYPE "LedgerPostingPurpose" ADD VALUE 'purchaseVarianceGain';
ALTER TYPE "LedgerPostingPurpose" ADD VALUE 'purchaseVarianceLoss';
ALTER TABLE "VendorBill" ALTER COLUMN "ledgerEntryId" DROP NOT NULL;
ALTER TABLE "StockDocument" ADD COLUMN "purchaseLinked" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "VendorBillLine" ADD COLUMN "baseNet" DECIMAL(20,4) NOT NULL DEFAULT 0,
  ADD COLUMN "baseTax" DECIMAL(20,4) NOT NULL DEFAULT 0, ADD COLUMN "baseTotal" DECIMAL(20,4) NOT NULL DEFAULT 0;
ALTER TABLE "VendorBillLine" ALTER COLUMN "baseNet" DROP DEFAULT, ALTER COLUMN "baseTax" DROP DEFAULT, ALTER COLUMN "baseTotal" DROP DEFAULT,
  ADD CHECK ("baseNet" >= 0 AND "baseTax" >= 0 AND "baseTotal" = "baseNet" + "baseTax");



CREATE FUNCTION stock_document_post_permitted(tenant_arg uuid, company_arg uuid, document_arg uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $scope$
  SELECT stock_scope(tenant_arg,company_arg,'post') IS TRUE OR (
    purchase_scope(tenant_arg,company_arg,'post') IS TRUE AND org_feature_permitted(tenant_arg,'inventory') AND (
      EXISTS (SELECT 1 FROM "PurchaseReceipt" r WHERE r."tenantId" = tenant_arg AND r."companyId" = company_arg AND r."stockDocumentId" = document_arg)
      OR EXISTS (SELECT 1 FROM "PurchaseReturn" r WHERE r."tenantId" = tenant_arg AND r."companyId" = company_arg AND r."stockDocumentId" = document_arg)
    )
  )
$scope$;

CREATE FUNCTION purchase_exchange(tenant_arg uuid, company_arg uuid, currency_arg text, date_arg date)
RETURNS TABLE(base_currency text, exchange_rate numeric, exchange_date date, exchange_source text)
LANGUAGE plpgsql STABLE AS $fx$
DECLARE company_timezone text;
BEGIN
  SELECT c."baseCurrency",c."timeZone" INTO base_currency,company_timezone FROM "OrgCompany" c WHERE c."tenantId" = tenant_arg AND c."id" = company_arg;
  IF base_currency IS NULL OR date_arg > (CURRENT_TIMESTAMP AT TIME ZONE company_timezone)::date OR NOT EXISTS (
    SELECT 1 FROM "LedgerPeriod" p JOIN "LedgerYear" y ON y."id" = p."yearId"
      WHERE p."tenantId" = tenant_arg AND p."companyId" = company_arg AND p."closedAt" IS NULL AND y."closedAt" IS NULL
        AND date_arg BETWEEN p."start" AND p."end"
  ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Purchasing requires an open fiscal date'; END IF;
  IF currency_arg = base_currency THEN
    exchange_rate := 1; exchange_date := date_arg; exchange_source := 'base';
  ELSE
    SELECT r."rate",r."date",r."source" INTO exchange_rate,exchange_date,exchange_source
      FROM "LedgerRate" r WHERE r."tenantId" = tenant_arg AND r."companyId" = company_arg
        AND r."from" = currency_arg AND r."to" = base_currency AND r."date" <= date_arg
      ORDER BY r."date" DESC LIMIT 1;
    IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Configure a purchase exchange rate for the business date'; END IF;
  END IF;
  RETURN NEXT;
END
$fx$;

CREATE FUNCTION purchase_post_options(tenant_arg uuid, company_arg uuid)
RETURNS TABLE(locations jsonb, journals jsonb)
LANGUAGE sql STABLE SECURITY DEFINER AS $options$
  SELECT coalesce((SELECT jsonb_agg(jsonb_build_object('id',l."id",'code',l."code",'name',l."name",'warehouse',w."name") ORDER BY w."code",l."code")
    FROM "StockLocation" l JOIN "StockWarehouse" w ON w."id" = l."warehouseId"
    WHERE l."tenantId" = tenant_arg AND l."companyId" = company_arg AND l."active" AND w."active"
      AND org_feature_permitted(tenant_arg,'inventory')), '[]'::jsonb),
  coalesce((SELECT jsonb_agg(jsonb_build_object('id',j."id",'code',j."code",'name',j."name") ORDER BY j."code")
    FROM "LedgerJournal" j WHERE j."tenantId" = tenant_arg AND j."companyId" = company_arg AND j."type" = 'purchases'), '[]'::jsonb)
  WHERE purchase_scope(tenant_arg,company_arg,'view') IS TRUE
$options$;

CREATE FUNCTION purchase_receive(tenant_arg uuid, company_arg uuid, order_arg uuid, key_arg uuid, fingerprint_arg text,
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
    IF order_line."snapshotKind" = 'stockable' THEN
      receipt_value := round(
        round(order_line."unitPrice" * line_quantity / CASE WHEN order_line."taxInclusive" THEN (1 + order_line."taxPercent" / 100) ELSE 1 END,4)
        * fx.exchange_rate,4);
      stock_line_id := gen_random_uuid();
      INSERT INTO "StockDocumentLine" ("id","tenantId","companyId","documentId","position","productId","destinationId",
        "quantity","unitId","baseQuantity","inboundValue")
        VALUES (stock_line_id,tenant_arg,company_arg,doc_id,input_line.ordinality,order_line."productId",location_id,
          line_quantity,order_line."unitId",line_quantity * order_line."baseFactor",receipt_value)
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

CREATE FUNCTION purchase_trusted_writer() RETURNS boolean LANGUAGE sql STABLE AS $trusted$
  SELECT current_user = (SELECT pg_get_userbyid(relowner) FROM pg_class WHERE oid = '"VendorBill"'::regclass)
$trusted$;

CREATE FUNCTION purchase_ledger_source_guard() RETURNS trigger LANGUAGE plpgsql AS $guard$
BEGIN
  IF (NEW."sourceType" IN ('vendorBill','purchaseReturn') OR (TG_OP = 'UPDATE' AND OLD."sourceType" IN ('vendorBill','purchaseReturn')))
    AND NOT purchase_trusted_writer() THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Use the originating purchase document for the ledger posting';
  END IF;
  IF NEW."reversesId" IS NOT NULL AND EXISTS (
    SELECT 1 FROM "LedgerEntry" e WHERE e."tenantId" = NEW."tenantId" AND e."companyId" = NEW."companyId"
      AND e."id" = NEW."reversesId" AND e."sourceType" IN ('vendorBill','purchaseReturn')
  ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Correct purchase postings through the purchase workflow'; END IF;
  RETURN NEW;
END
$guard$;
CREATE TRIGGER ledger_purchase_source BEFORE INSERT OR UPDATE ON "LedgerEntry" FOR EACH ROW EXECUTE FUNCTION purchase_ledger_source_guard();

CREATE FUNCTION purchase_ledger_authorized(tenant_arg uuid, company_arg uuid, source_arg text, document_arg uuid)
RETURNS boolean LANGUAGE sql STABLE AS $guard$
  SELECT purchase_trusted_writer() AND purchase_scope(tenant_arg,company_arg,'post') IS TRUE AND (
    (source_arg = 'vendorBill' AND EXISTS (
      SELECT 1 FROM "VendorBill" b WHERE b."tenantId" = tenant_arg AND b."companyId" = company_arg AND b."id" = document_arg
    )) OR (source_arg = 'purchaseReturn' AND EXISTS (
      SELECT 1 FROM "PurchaseReturn" r WHERE r."tenantId" = tenant_arg AND r."companyId" = company_arg AND r."id" = document_arg
    ))
  )
$guard$;

CREATE FUNCTION purchase_control_account(tenant_arg uuid, company_arg uuid, purpose_arg "LedgerPostingPurpose")
RETURNS uuid LANGUAGE plpgsql STABLE AS $account$
DECLARE result_id uuid;
BEGIN
  SELECT m."accountId" INTO result_id FROM "LedgerPostingMap" m WHERE m."tenantId" = tenant_arg AND m."companyId" = company_arg AND m."purpose" = purpose_arg;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Configure purchase posting account ' || purpose_arg; END IF;
  RETURN result_id;
END
$account$;

CREATE FUNCTION purchase_finance_line(account_arg uuid, debit_arg numeric)
RETURNS jsonb LANGUAGE sql IMMUTABLE AS $line$
  SELECT CASE WHEN debit_arg = 0 THEN '[]'::jsonb ELSE jsonb_build_array(jsonb_build_object('account',account_arg,
    'debit',greatest(debit_arg,0),'credit',greatest(-debit_arg,0))) END
$line$;

CREATE FUNCTION purchase_ledger_draft(tenant_arg uuid, company_arg uuid, journal_arg uuid, document_arg uuid,
  source_arg text, date_arg date, description_arg text, currency_arg text, ledger_lines jsonb)
RETURNS uuid LANGUAGE plpgsql AS $draft$
DECLARE entry_id uuid := gen_random_uuid();
BEGIN
  IF jsonb_array_length(ledger_lines) = 0 THEN RETURN NULL; END IF;
  IF NOT EXISTS (SELECT 1 FROM "LedgerJournal" j WHERE j."tenantId" = tenant_arg AND j."companyId" = company_arg AND j."id" = journal_arg AND j."type" = 'purchases')
  THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Select an eligible purchases journal'; END IF;
  INSERT INTO "LedgerEntry" ("id","tenantId","companyId","journalId","date","description","currency","baseCurrency",
    "rate","rateDate","rateSource","idempotencyKey","fingerprint","sourceType","sourceId","sourceEvent")
    VALUES (entry_id,tenant_arg,company_arg,journal_arg,date_arg,left(description_arg,250),currency_arg,currency_arg,
      1,date_arg,'base',gen_random_uuid(),encode(sha256(document_arg::text::bytea),'hex'),source_arg,document_arg,'posted');
  INSERT INTO "LedgerLine" ("id","tenantId","companyId","entryId","accountId","position","debit","credit","baseDebit","baseCredit")
    SELECT gen_random_uuid(),tenant_arg,company_arg,entry_id,(element->>'account')::uuid,ordinal,
      (element->>'debit')::numeric,(element->>'credit')::numeric,(element->>'debit')::numeric,(element->>'credit')::numeric
      FROM jsonb_array_elements(ledger_lines) WITH ORDINALITY AS lines(element,ordinal);
  RETURN entry_id;
END
$draft$;

CREATE FUNCTION purchase_bill(tenant_arg uuid, company_arg uuid, order_arg uuid, key_arg uuid, fingerprint_arg text,
  date_arg date, reference_arg text, journal_arg uuid, variance_arg text, payload jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $bill$
DECLARE
  prior "VendorBill"%ROWTYPE;
  po "PurchaseOrder"%ROWTYPE;
  matched record;
  fx record;
  line jsonb;
  qty numeric;
  unit_price numeric;
  net numeric;
  tax numeric;
  total numeric;
  line_base_gross numeric;
  line_base_tax numeric;
  line_base_net numeric;
  recorded_qty numeric;
  recorded_accrual numeric;
  returned_qty numeric;
  returned_accrual numeric;
  remaining_qty numeric;
  accrued numeric;
  variance numeric;
  payable uuid;
  bill_id uuid := gen_random_uuid();
  ledger_id uuid;
  net_total numeric := 0;
  tax_total numeric := 0;
  ap_total numeric := 0;
  bill_number text;
  bill_lines jsonb := '[]'::jsonb;
  ledger_lines jsonb := '[]'::jsonb;
BEGIN
  IF purchase_scope(tenant_arg,company_arg,'post') IS NOT TRUE THEN RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Vendor bill unavailable'; END IF;
  PERFORM ledger_lock(company_arg);
  SELECT * INTO prior FROM "VendorBill" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "idempotencyKey" = key_arg;
  IF FOUND THEN
    IF prior."fingerprint" <> fingerprint_arg THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Bill retry differs'; END IF;
    RETURN prior."id";
  END IF;
  SELECT * INTO po FROM "PurchaseOrder" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "id" = order_arg;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF po."status" <> 'approved' OR date_arg < po."date" OR jsonb_array_length(payload) NOT BETWEEN 1 AND 100
    OR (SELECT count(DISTINCT x->>'receiptLineId') FROM jsonb_array_elements(payload) x) <> jsonb_array_length(payload) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'An approved order and distinct receipt lines are required for vendor billing';
  END IF;
  SELECT * INTO fx FROM purchase_exchange(tenant_arg,company_arg,po."currency",date_arg);
  SELECT c."payableAccountId" INTO payable FROM "TradeContact" c
    WHERE c."tenantId" = tenant_arg AND c."companyId" = company_arg AND c."id" = po."supplierId";
  FOR line IN SELECT value FROM jsonb_array_elements(payload) LOOP
    SELECT l."id",l."quantity",l."receiptValue",o."snapshotKind",o."unitPrice",o."taxPercent",o."taxInclusive" INTO matched
      FROM "PurchaseReceiptLine" l JOIN "PurchaseReceipt" r ON r."id" = l."receiptId" JOIN "PurchaseOrderLine" o ON o."id" = l."orderLineId"
      WHERE r."orderId" = order_arg AND r."date" <= date_arg AND l."id" = (line->>'receiptLineId')::uuid;
    IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Match the bill to an eligible receipt line from its order'; END IF;
    qty := (line->>'quantity')::numeric;
    unit_price := coalesce((line->>'unitPrice')::numeric,matched."unitPrice");
    IF unit_price < 0 OR qty <= 0 THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Bill line quantity or price is invalid'; END IF;
    IF unit_price <> matched."unitPrice" AND (purchase_scope(tenant_arg,company_arg,'approve') IS NOT TRUE OR coalesce(length(trim(variance_arg)),0) = 0) THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Approve and record a reason for a changed supplier price';
    END IF;
    SELECT coalesce(sum(CASE WHEN b."kind" = 'bill' THEN l."quantity" ELSE -l."quantity" END),0),
      coalesce(sum(CASE WHEN b."kind" = 'bill' THEN l."accrualValue" ELSE -l."accrualValue" END),0)
      INTO recorded_qty,recorded_accrual FROM "VendorBillLine" l JOIN "VendorBill" b ON b."id" = l."billId" WHERE l."receiptLineId" = matched."id";
    SELECT coalesce(sum(q."quantity"),0),coalesce(sum(q."adjustmentValue"),0) INTO returned_qty,returned_accrual
      FROM "PurchaseReturnLine" q WHERE q."receiptLineId" = matched."id";
    remaining_qty := matched."quantity" - returned_qty - recorded_qty;
    IF qty > remaining_qty THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Bill exceeds received and unmatched stock or service quantity'; END IF;
    accrued := CASE WHEN qty = remaining_qty THEN matched."receiptValue" - returned_accrual - recorded_accrual
      ELSE least(matched."receiptValue" - returned_accrual - recorded_accrual,round(matched."receiptValue" * qty / matched."quantity",4)) END;
    IF accrued < 0 THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Clear the existing return and debit notes before billing'; END IF;
    IF matched."taxInclusive" THEN
      total := round(qty * unit_price,4); net := round(total / (1 + matched."taxPercent" / 100),4); tax := total - net;
    ELSE
      net := round(qty * unit_price,4); tax := round(net * matched."taxPercent" / 100,4); total := net + tax;
    END IF;
    line_base_gross := round(total * fx.exchange_rate,4);
    line_base_tax := round(tax * fx.exchange_rate,4);
    line_base_net := line_base_gross - line_base_tax;
    IF matched."snapshotKind" = 'stockable' THEN
      IF accrued > 0 THEN ledger_lines := ledger_lines || purchase_finance_line(purchase_control_account(tenant_arg,company_arg,'goodsReceived'),accrued); END IF;
      variance := line_base_net - accrued;
      IF variance <> 0 THEN
        ledger_lines := ledger_lines || purchase_finance_line(purchase_control_account(tenant_arg,company_arg,
          CASE WHEN variance > 0 THEN 'purchaseVarianceLoss'::"LedgerPostingPurpose" ELSE 'purchaseVarianceGain'::"LedgerPostingPurpose" END),variance);
      END IF;
    ELSIF line_base_net > 0 THEN
      ledger_lines := ledger_lines || purchase_finance_line(purchase_control_account(tenant_arg,company_arg,'purchaseServiceExpense'),line_base_net);
    END IF;
    IF line_base_tax > 0 THEN ledger_lines := ledger_lines || purchase_finance_line(purchase_control_account(tenant_arg,company_arg,'inputTax'),line_base_tax); END IF;
    net_total := net_total + net; tax_total := tax_total + tax; ap_total := ap_total + line_base_gross;
    bill_lines := bill_lines || jsonb_build_array(jsonb_build_object('receiptLineId',matched."id",'quantity',qty,'price',unit_price,
      'net',net,'tax',tax,'total',total,'baseNet',line_base_net,'baseTax',line_base_tax,'baseTotal',line_base_gross,'accrual',accrued));
  END LOOP;
  IF ap_total > 0 THEN ledger_lines := ledger_lines || purchase_finance_line(coalesce(payable,purchase_control_account(tenant_arg,company_arg,'payables')),-ap_total); END IF;
  bill_number := document_number(tenant_arg,company_arg,'VB',date_arg);
  ledger_id := purchase_ledger_draft(tenant_arg,company_arg,journal_arg,bill_id,'vendorBill',date_arg,bill_number || ' · ' || reference_arg,fx.base_currency,ledger_lines);
  INSERT INTO "VendorBill" ("id","tenantId","companyId","orderId","ledgerEntryId","supplierId","kind","number","supplierReference","date","dueDate",
    "currency","net","tax","total","rate","rateDate","rateSource","varianceReason","idempotencyKey","fingerprint","actorId")
    VALUES (bill_id,tenant_arg,company_arg,order_arg,ledger_id,po."supplierId",'bill',bill_number,reference_arg,date_arg,date_arg + po."paymentDays",
      po."currency",net_total,tax_total,net_total + tax_total,fx.exchange_rate,fx.exchange_date,fx.exchange_source,variance_arg,key_arg,fingerprint_arg,org_actor());
  INSERT INTO "VendorBillLine" ("id","tenantId","companyId","billId","receiptLineId","quantity","unitPrice","net","tax","total","baseNet","baseTax","baseTotal","accrualValue")
    SELECT gen_random_uuid(),tenant_arg,company_arg,bill_id,(l->>'receiptLineId')::uuid,(l->>'quantity')::numeric,(l->>'price')::numeric,
      (l->>'net')::numeric,(l->>'tax')::numeric,(l->>'total')::numeric,(l->>'baseNet')::numeric,(l->>'baseTax')::numeric,
      (l->>'baseTotal')::numeric,(l->>'accrual')::numeric FROM jsonb_array_elements(bill_lines) l;
  IF ledger_id IS NOT NULL THEN UPDATE "LedgerEntry" SET "status" = 'posted',"postedById" = org_actor() WHERE "id" = ledger_id; END IF;
  RETURN bill_id;
END
$bill$;

CREATE FUNCTION purchase_return(tenant_arg uuid, company_arg uuid, order_arg uuid, key_arg uuid, fingerprint_arg text,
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
      INSERT INTO "StockDocumentLine" ("id","tenantId","companyId","documentId","position","productId","sourceId","originalLineId","quantity","unitId","baseQuantity")
        VALUES (line_id,tenant_arg,company_arg,doc_id,item.ordinality,original."productId",original."destinationId",original."stockLineId",
          qty,original."unitId",qty * original."baseFactor") RETURNING "baseQuantity" INTO computed_base;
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

CREATE FUNCTION purchase_debit_note(tenant_arg uuid, company_arg uuid, bill_arg uuid, key_arg uuid, fingerprint_arg text,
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
      coalesce(sum(l."baseTotal"),0) AS base_total,coalesce(sum(l."baseTax"),0) AS base_tax,coalesce(sum(l."accrualValue"),0) AS accrual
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
    base_gross := CASE WHEN is_final THEN match."baseTotal" - credited.base_total ELSE least(match."baseTotal" - credited.base_total,round(match."baseTotal" * portion,4)) END;
    base_tax := CASE WHEN is_final THEN match."baseTax" - credited.base_tax ELSE least(match."baseTax" - credited.base_tax,round(match."baseTax" * portion,4),base_gross) END;
    base_net := base_gross - base_tax;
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
        AND stock_document_post_permitted(NEW."tenantId", NEW."companyId", NEW."sourceId"))
      OR (NEW."sourceType" IN ('vendorBill','purchaseReturn') AND NEW."sourceEvent" = 'posted'
        AND purchase_ledger_authorized(NEW."tenantId",NEW."companyId",NEW."sourceType",NEW."sourceId"))) IS NOT TRUE THEN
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

CREATE FUNCTION purchase_stock_return_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $guard$
BEGIN
  IF NEW."originalLineId" IS NOT NULL AND EXISTS (
    SELECT 1 FROM "PurchaseReceiptLine" l WHERE l."tenantId" = NEW."tenantId" AND l."companyId" = NEW."companyId" AND l."stockLineId" = NEW."originalLineId"
  ) AND NOT EXISTS (
    SELECT 1 FROM "PurchaseReturn" r WHERE r."tenantId" = NEW."tenantId" AND r."companyId" = NEW."companyId" AND r."stockDocumentId" = NEW."documentId"
  ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Use Purchasing to return goods received on a purchase order'; END IF;
  RETURN NEW;
END
$guard$;
CREATE TRIGGER preserve_purchase_stock_chain BEFORE INSERT OR UPDATE ON "StockDocumentLine"
  FOR EACH ROW EXECUTE FUNCTION purchase_stock_return_guard();

DO $scope$
DECLARE ns text := current_schema();
BEGIN
  EXECUTE format('ALTER FUNCTION stock_document_post_permitted(uuid,uuid,uuid) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION purchase_exchange(uuid,uuid,text,date) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION purchase_post_options(uuid,uuid) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION purchase_receive(uuid,uuid,uuid,uuid,text,date,text,jsonb) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION purchase_trusted_writer() SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION purchase_ledger_source_guard() SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION purchase_ledger_authorized(uuid,uuid,text,uuid) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION purchase_control_account(uuid,uuid,%I."LedgerPostingPurpose") SET search_path TO pg_catalog, %I', ns, ns);
  EXECUTE format('ALTER FUNCTION purchase_ledger_draft(uuid,uuid,uuid,uuid,text,date,text,text,jsonb) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION purchase_bill(uuid,uuid,uuid,uuid,text,date,text,uuid,text,jsonb) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION purchase_return(uuid,uuid,uuid,uuid,text,date,text,text,uuid,jsonb) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION purchase_debit_note(uuid,uuid,uuid,uuid,text,date,text,uuid,jsonb) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION purchase_stock_return_guard() SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION stock_post(uuid,uuid,uuid) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION ledger_post_guard() SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION ledger_mapping_guard() SET search_path TO pg_catalog, %I', ns);
END
$scope$;
REVOKE ALL ON FUNCTION stock_document_post_permitted(uuid,uuid,uuid), purchase_exchange(uuid,uuid,text,date), purchase_post_options(uuid,uuid),
  purchase_receive(uuid,uuid,uuid,uuid,text,date,text,jsonb), purchase_trusted_writer(), purchase_ledger_source_guard(),
  purchase_ledger_authorized(uuid,uuid,text,uuid), purchase_control_account(uuid,uuid,"LedgerPostingPurpose"), purchase_finance_line(uuid,numeric),
  purchase_ledger_draft(uuid,uuid,uuid,uuid,text,date,text,text,jsonb), purchase_bill(uuid,uuid,uuid,uuid,text,date,text,uuid,text,jsonb),
  purchase_return(uuid,uuid,uuid,uuid,text,date,text,text,uuid,jsonb), purchase_debit_note(uuid,uuid,uuid,uuid,text,date,text,uuid,jsonb),
  purchase_stock_return_guard() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION stock_document_post_permitted(uuid,uuid,uuid), purchase_post_options(uuid,uuid),
  purchase_receive(uuid,uuid,uuid,uuid,text,date,text,jsonb), purchase_trusted_writer(), purchase_ledger_authorized(uuid,uuid,text,uuid),
  purchase_bill(uuid,uuid,uuid,uuid,text,date,text,uuid,text,jsonb), purchase_return(uuid,uuid,uuid,uuid,text,date,text,text,uuid,jsonb),
  purchase_debit_note(uuid,uuid,uuid,uuid,text,date,text,uuid,jsonb) TO erp_platform_organization;

COMMIT;
