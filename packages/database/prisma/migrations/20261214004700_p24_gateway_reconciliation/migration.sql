BEGIN;

ALTER TYPE "TreasurySettlementKind" ADD VALUE 'customerRefund';

CREATE OR REPLACE FUNCTION treasury_open_documents(tenant_arg uuid,company_arg uuid,kind_arg text,cutoff_arg date,document_arg uuid)
RETURNS TABLE(id uuid,doc_number text,contact_id uuid,contact_name text,ledger_id uuid,doc_date date,due_date date,
  booked numeric,credits numeric,applied numeric,open_amount numeric)
LANGUAGE sql STABLE AS $open$
  WITH sources AS (
    SELECT i."id",i."number",o."customerId" AS party_id,o."customerName" AS party_name,i."receivableAccountId" AS account_id,
      i."date",i."dueDate",i."baseTotal" AS booked,coalesce((
        SELECT sum(n."baseTotal") FROM "SalesInvoice" n WHERE n."tenantId" = tenant_arg AND n."companyId" = company_arg
          AND n."originalInvoiceId" = i."id" AND (cutoff_arg IS NULL OR n."date" <= cutoff_arg)
      ),0) AS credits
    FROM "SalesInvoice" i JOIN "SalesDocument" o ON o."id" = i."orderId"
    WHERE kind_arg = 'collection' AND i."tenantId" = tenant_arg AND i."companyId" = company_arg AND i."kind" = 'invoice'
      AND (document_arg IS NULL OR i."id" = document_arg) AND (cutoff_arg IS NULL OR i."date" <= cutoff_arg)
    UNION ALL
    SELECT b."id",b."number",b."supplierId",o."supplierName",l."accountId",b."date",b."dueDate",l."baseCredit",coalesce((
      SELECT sum(n."baseTotal") FROM "VendorBill" note JOIN "VendorBillLine" n ON n."billId" = note."id"
        WHERE note."tenantId" = tenant_arg AND note."companyId" = company_arg AND note."originalBillId" = b."id"
          AND (cutoff_arg IS NULL OR note."date" <= cutoff_arg)
    ),0)
    FROM "VendorBill" b JOIN "PurchaseOrder" o ON o."id" = b."orderId"
    JOIN LATERAL (SELECT "accountId","baseCredit" FROM "LedgerLine" WHERE "entryId" = b."ledgerEntryId"
      ORDER BY "position" DESC LIMIT 1) l ON true
    WHERE kind_arg = 'payment' AND b."tenantId" = tenant_arg AND b."companyId" = company_arg AND b."kind" = 'bill'
      AND (document_arg IS NULL OR b."id" = document_arg) AND (cutoff_arg IS NULL OR b."date" <= cutoff_arg)
  )
  SELECT d."id",d."number",d.party_id,d.party_name,d.account_id,d."date",d."dueDate",d.booked,d.credits,totals.applied,
    d.booked - d.credits - totals.applied
  FROM sources d CROSS JOIN LATERAL (
    SELECT coalesce(sum(CASE WHEN p."reversesId" IS NULL AND p."kind"::text <> 'customerRefund' THEN a."amount" ELSE -a."amount" END),0) AS applied
    FROM "TreasuryAllocation" a JOIN "TreasurySettlement" p ON p."id" = a."settlementId"
    WHERE a."tenantId" = tenant_arg AND a."companyId" = company_arg
      AND (CASE WHEN kind_arg = 'collection' THEN a."invoiceId" ELSE a."billId" END) = d."id"
      AND (cutoff_arg IS NULL OR p."date" <= cutoff_arg)
  ) totals
$open$;

CREATE OR REPLACE FUNCTION sales_customer_exposure(tenant_arg uuid,company_arg uuid,customer_arg uuid)
RETURNS numeric LANGUAGE sql STABLE AS $exposure$
  SELECT coalesce(sum(
    greatest(0,(CASE WHEN d."status" = 'approved' THEN greatest(d."approvedBaseTotal",invoiced.balance)
      ELSE greatest(invoiced.balance,coalesce(round(d."approvedBaseTotal" * fulfillment.gross / nullif(fulfillment.full_gross,0),4),0))
    END) - collections.applied)
  ),0)
  FROM "SalesDocument" d
  LEFT JOIN LATERAL (
    SELECT coalesce(sum(l."total"),0) AS full_gross,
      coalesce(sum(l."total" * coalesce(progress.quantity,0) / l."quantity"),0) AS gross
    FROM "SalesLine" l
    LEFT JOIN LATERAL (
      SELECT sum(CASE WHEN s."originalLineId" IS NULL THEN s."quantity" ELSE -s."quantity" END) AS quantity
      FROM "SalesShipmentLine" s WHERE s."tenantId" = tenant_arg AND s."companyId" = company_arg AND s."orderLineId" = l."id"
    ) progress ON true
    WHERE l."tenantId" = tenant_arg AND l."companyId" = company_arg AND l."documentId" = d."id"
  ) fulfillment ON d."status" = 'cancelled'
  LEFT JOIN LATERAL (
    SELECT coalesce(sum(CASE WHEN i."kind" = 'invoice' THEN i."baseTotal" ELSE -i."baseTotal" END),0) AS balance
    FROM "SalesInvoice" i WHERE i."tenantId" = tenant_arg AND i."companyId" = company_arg AND i."orderId" = d."id"
  ) invoiced ON true
  LEFT JOIN LATERAL (
    SELECT coalesce(sum(CASE WHEN p."reversesId" IS NULL AND p."kind"::text <> 'customerRefund' THEN a."amount" ELSE -a."amount" END),0) AS applied
      FROM "TreasuryAllocation" a JOIN "TreasurySettlement" p ON p."id" = a."settlementId"
      JOIN "SalesInvoice" i ON i."id" = a."invoiceId"
      WHERE a."tenantId" = tenant_arg AND a."companyId" = company_arg AND i."orderId" = d."id"
  ) collections ON true
  WHERE d."tenantId" = tenant_arg AND d."companyId" = company_arg AND d."customerId" = customer_arg
    AND d."kind" = 'order' AND d."status" IN ('approved','cancelled') AND d."approvedDate" IS NOT NULL
$exposure$;

CREATE OR REPLACE FUNCTION treasury_party_statement(tenant_arg uuid,company_arg uuid,kind_arg text,contact_arg uuid,from_arg date,to_arg date,page_arg integer)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER AS $statement$
  WITH events AS (
    SELECT i."id",i."number",i."date",i."kind"::text AS kind,i."reference",
      CASE WHEN i."kind" = 'invoice' THEN i."baseTotal" ELSE -i."baseTotal" END AS amount
    FROM "SalesInvoice" i JOIN "SalesDocument" o ON o."id" = i."orderId"
    WHERE kind_arg = 'collection' AND i."tenantId" = tenant_arg AND i."companyId" = company_arg AND o."customerId" = contact_arg
      AND i."date" <= to_arg
    UNION ALL
    SELECT b."id",b."number",b."date",b."kind"::text,b."supplierReference",
      CASE WHEN b."kind" = 'bill' THEN totals.base ELSE -totals.base END
    FROM "VendorBill" b JOIN LATERAL (SELECT coalesce(sum(l."baseTotal"),0) AS base FROM "VendorBillLine" l WHERE l."billId" = b."id") totals ON true
    WHERE kind_arg = 'payment' AND b."tenantId" = tenant_arg AND b."companyId" = company_arg AND b."supplierId" = contact_arg AND b."date" <= to_arg
    UNION ALL
    SELECT p."id",p."number",p."date",CASE WHEN p."reversesId" IS NULL THEN p."kind"::text ELSE 'reversal' END,p."reference",
      CASE WHEN p."reversesId" IS NULL AND p."kind"::text <> 'customerRefund' THEN -p."amount" ELSE p."amount" END
    FROM "TreasurySettlement" p WHERE p."tenantId" = tenant_arg AND p."companyId" = company_arg AND p."contactId" = contact_arg
      AND (p."kind"::text = kind_arg OR (kind_arg = 'collection' AND p."kind"::text = 'customerRefund')) AND p."date" <= to_arg
  ), running AS (
    SELECT e.*,sum(e.amount) OVER (ORDER BY e."date",e."number",e."id" ROWS UNBOUNDED PRECEDING) AS balance FROM events e
  )
  SELECT jsonb_build_object('opening',coalesce(sum(amount) FILTER (WHERE "date" < from_arg),0)::text,
    'closing',coalesce(sum(amount),0)::text,'total',count(*) FILTER (WHERE "date" >= from_arg),
    'rows',coalesce((
      SELECT jsonb_agg(to_jsonb(q) ORDER BY q.date,q.number,q.id) FROM (
        SELECT "id","number","date",kind,reference,amount::text,balance::text FROM running WHERE "date" >= from_arg
        ORDER BY "date","number","id" LIMIT 30 OFFSET ((page_arg - 1) * 30)
      ) q
    ),'[]'::jsonb))
  FROM events
  HAVING treasury_scope(tenant_arg,company_arg,NULL,'view',false) IS TRUE
    AND EXISTS (SELECT 1 FROM "TradeContact" c WHERE c."tenantId" = tenant_arg AND c."companyId" = company_arg AND c."id" = contact_arg
      AND CASE WHEN kind_arg = 'collection' THEN c."customer" ELSE c."supplier" END)
$statement$;

CREATE FUNCTION gateway_treasury_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $guard$
BEGIN
  IF NEW."reversesId" IS NOT NULL AND (
    EXISTS (SELECT 1 FROM "PaymentRequest" WHERE "tenantId" = NEW."tenantId"
      AND "companyId" = NEW."companyId" AND "settlementId" = NEW."reversesId")
    OR EXISTS (SELECT 1 FROM "PaymentRefund" WHERE "tenantId" = NEW."tenantId"
      AND "companyId" = NEW."companyId" AND "settlementId" = NEW."reversesId")) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Reconcile this movement from Payment gateways';
  END IF;
  RETURN NEW;
END
$guard$;
CREATE TRIGGER gateway_treasury_linked BEFORE INSERT ON "TreasurySettlement"
  FOR EACH ROW EXECUTE FUNCTION gateway_treasury_guard();

CREATE FUNCTION gateway_reconcile(tenant_arg uuid,company_arg uuid,request_arg uuid,refund_arg uuid,day_arg date)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $reconcile$
DECLARE
  request_row "PaymentRequest"%ROWTYPE;
  refund_row "PaymentRefund"%ROWTYPE;
  connection_row "PaymentConnection"%ROWTYPE;
  original "TreasurySettlement"%ROWTYPE;
  source_entry "LedgerEntry"%ROWTYPE;
  allocation "TreasuryAllocation"%ROWTYPE;
  account_ledger uuid;
  receivable_ledger uuid;
  amount_value numeric;
  result uuid;
  entry uuid;
  number_value text;
  reference_value text;
  fingerprint_value text;
BEGIN
  IF treasury_scope(tenant_arg,company_arg,NULL,'post',false) IS NOT TRUE
    OR (refund_arg IS NOT NULL AND treasury_scope(tenant_arg,company_arg,NULL,'reverse',false) IS NOT TRUE) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Gateway reconciliation unavailable';
  END IF;
  PERFORM ledger_lock(company_arg);
  SELECT * INTO request_row FROM "PaymentRequest"
    WHERE ("tenantId","companyId","id") = (tenant_arg,company_arg,request_arg);
  IF NOT FOUND OR request_row."status" <> 'paid' THEN RETURN NULL; END IF;
  SELECT * INTO connection_row FROM "PaymentConnection"
    WHERE ("tenantId","companyId","id") = (tenant_arg,company_arg,request_row."connectionId");
  IF connection_row."mode" <> 'live' THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Test payments cannot post to Treasury';
  END IF;
  IF refund_arg IS NULL THEN
    IF request_row."settlementId" IS NOT NULL THEN RETURN request_row."settlementId"; END IF;
    amount_value := request_row."amountMinor"::numeric / power(10::numeric,request_row."fractionDigits");
    reference_value := connection_row."code" || ' / Payment ' || request_arg::text;
    fingerprint_value := encode(sha256(convert_to(reference_value,'UTF8')),'hex');
    result := treasury_post_settlement(tenant_arg,company_arg,'collection',
      connection_row."accountId",connection_row."methodId",connection_row."journalId",NULL,NULL,day_arg,
      reference_value,amount_value,request_arg,fingerprint_value,
      jsonb_build_array(jsonb_build_object('documentId',request_row."invoiceId",'amount',amount_value)));
    UPDATE "PaymentRequest" SET "settlementId" = result,"updatedAt" = now() WHERE "id" = request_arg;
    RETURN result;
  END IF;

  SELECT * INTO refund_row FROM "PaymentRefund"
    WHERE ("tenantId","companyId","id","requestId") = (tenant_arg,company_arg,refund_arg,request_arg);
  IF NOT FOUND OR refund_row."status" <> 'succeeded' OR request_row."settlementId" IS NULL THEN RETURN NULL; END IF;
  IF refund_row."settlementId" IS NOT NULL THEN RETURN refund_row."settlementId"; END IF;
  SELECT * INTO original FROM "TreasurySettlement"
    WHERE ("tenantId","companyId","id") = (tenant_arg,company_arg,request_row."settlementId");
  SELECT * INTO source_entry FROM "LedgerEntry" WHERE "id" = original."ledgerEntryId";
  SELECT * INTO allocation FROM "TreasuryAllocation"
    WHERE ("tenantId","companyId","settlementId","invoiceId") = (tenant_arg,company_arg,original."id",request_row."invoiceId");
  SELECT "receivableAccountId" INTO receivable_ledger FROM "SalesInvoice"
    WHERE ("tenantId","companyId","id") = (tenant_arg,company_arg,request_row."invoiceId");
  SELECT "ledgerAccountId" INTO account_ledger FROM "TreasuryAccount"
    WHERE ("tenantId","companyId","id") = (tenant_arg,company_arg,original."accountId");
  amount_value := refund_row."amountMinor"::numeric / power(10::numeric,request_row."fractionDigits");
  IF original."kind" IS DISTINCT FROM 'collection' OR allocation."id" IS NULL OR receivable_ledger IS NULL
    OR account_ledger IS NULL OR day_arg < original."date"
    OR amount_value + coalesce((SELECT sum("amountMinor")::numeric / power(10::numeric,request_row."fractionDigits")
      FROM "PaymentRefund" WHERE "requestId" = request_arg AND "settlementId" IS NOT NULL),0) > allocation."amount"
    OR treasury_available(tenant_arg,company_arg,account_ledger,day_arg) < amount_value THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Refund requires the original allocation, an eligible date and available funds';
  END IF;
  result := gen_random_uuid();
  entry := gen_random_uuid();
  number_value := document_number(tenant_arg,company_arg,'PR',day_arg);
  reference_value := connection_row."code" || ' / Refund ' || refund_arg::text;
  fingerprint_value := encode(sha256(convert_to(reference_value,'UTF8')),'hex');
  INSERT INTO "LedgerEntry" ("id","tenantId","companyId","journalId","date","description","currency","baseCurrency","rate",
    "rateDate","rateSource","idempotencyKey","fingerprint","sourceType","sourceId","sourceEvent")
  VALUES (entry,tenant_arg,company_arg,source_entry."journalId",day_arg,number_value || ' / ' || reference_value,
    original."currency",original."currency",1,day_arg,'base',entry,fingerprint_value,'treasurySettlement',result,'posted');
  INSERT INTO "TreasurySettlement" ("id","tenantId","companyId","kind","accountId","methodId","contactId","ledgerEntryId",
    "number","date","reference","currency","amount","idempotencyKey","fingerprint","actorId")
  VALUES (result,tenant_arg,company_arg,'customerRefund',original."accountId",original."methodId",original."contactId",
    entry,number_value,day_arg,reference_value,original."currency",amount_value,refund_arg,fingerprint_value,org_actor());
  INSERT INTO "LedgerLine" ("id","tenantId","companyId","entryId","accountId","position","debit","credit","baseDebit","baseCredit")
  VALUES (gen_random_uuid(),tenant_arg,company_arg,entry,receivable_ledger,1,amount_value,0,amount_value,0),
    (gen_random_uuid(),tenant_arg,company_arg,entry,account_ledger,2,0,amount_value,0,amount_value);
  INSERT INTO "TreasuryAllocation" ("id","tenantId","companyId","settlementId","invoiceId","amount")
  VALUES (gen_random_uuid(),tenant_arg,company_arg,result,request_row."invoiceId",amount_value);
  UPDATE "LedgerEntry" SET "status" = 'posted',"postedById" = org_actor() WHERE "id" = entry;
  UPDATE "PaymentRefund" SET "settlementId" = result,"updatedAt" = now() WHERE "id" = refund_arg;
  RETURN result;
END
$reconcile$;

DO $scope$ DECLARE ns text := current_schema(); BEGIN
  EXECUTE format('ALTER FUNCTION treasury_open_documents(uuid,uuid,text,date,uuid) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION sales_customer_exposure(uuid,uuid,uuid) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION treasury_party_statement(uuid,uuid,text,uuid,date,date,integer) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION gateway_treasury_guard() SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION gateway_reconcile(uuid,uuid,uuid,uuid,date) SET search_path TO pg_catalog, %I',ns);
END $scope$;
REVOKE ALL ON FUNCTION gateway_treasury_guard(),gateway_reconcile(uuid,uuid,uuid,uuid,date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION gateway_reconcile(uuid,uuid,uuid,uuid,date) TO erp_platform_organization;

COMMIT;
