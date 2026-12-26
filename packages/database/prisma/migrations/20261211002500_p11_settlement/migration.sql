BEGIN;

-- CreateEnum
CREATE TYPE "TreasurySettlementKind" AS ENUM ('collection', 'payment', 'expense', 'receipt');

-- CreateTable
CREATE TABLE "TreasurySettlement" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "kind" "TreasurySettlementKind" NOT NULL,
    "accountId" UUID NOT NULL,
    "methodId" UUID NOT NULL,
    "contactId" UUID,
    "offsetAccountId" UUID,
    "ledgerEntryId" UUID NOT NULL,
    "reversesId" UUID,
    "number" VARCHAR(40) NOT NULL,
    "date" DATE NOT NULL,
    "reference" VARCHAR(120) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "amount" DECIMAL(20,4) NOT NULL,
    "idempotencyKey" UUID NOT NULL,
    "fingerprint" CHAR(64) NOT NULL,
    "actorId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TreasurySettlement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TreasuryAllocation" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "settlementId" UUID NOT NULL,
    "invoiceId" UUID,
    "billId" UUID,
    "amount" DECIMAL(20,4) NOT NULL,

    CONSTRAINT "TreasuryAllocation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TreasurySettlement_tenantId_companyId_date_idx" ON "TreasurySettlement"("tenantId", "companyId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "TreasurySettlement_tenantId_companyId_id_key" ON "TreasurySettlement"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "TreasurySettlement_tenantId_companyId_ledgerEntryId_key" ON "TreasurySettlement"("tenantId", "companyId", "ledgerEntryId");

-- CreateIndex
CREATE UNIQUE INDEX "TreasurySettlement_tenantId_companyId_reversesId_key" ON "TreasurySettlement"("tenantId", "companyId", "reversesId");

-- CreateIndex
CREATE UNIQUE INDEX "TreasurySettlement_tenantId_companyId_number_key" ON "TreasurySettlement"("tenantId", "companyId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "TreasurySettlement_tenantId_companyId_idempotencyKey_key" ON "TreasurySettlement"("tenantId", "companyId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "TreasuryAllocation_tenantId_companyId_invoiceId_idx" ON "TreasuryAllocation"("tenantId", "companyId", "invoiceId");

-- CreateIndex
CREATE INDEX "TreasuryAllocation_tenantId_companyId_billId_idx" ON "TreasuryAllocation"("tenantId", "companyId", "billId");

-- CreateIndex
CREATE UNIQUE INDEX "TreasuryAllocation_tenantId_companyId_settlementId_invoiceI_key" ON "TreasuryAllocation"("tenantId", "companyId", "settlementId", "invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "TreasuryAllocation_tenantId_companyId_settlementId_billId_key" ON "TreasuryAllocation"("tenantId", "companyId", "settlementId", "billId");

-- AddForeignKey
ALTER TABLE "TreasurySettlement" ADD CONSTRAINT "TreasurySettlement_tenantId_companyId_accountId_fkey" FOREIGN KEY ("tenantId", "companyId", "accountId") REFERENCES "TreasuryAccount"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TreasurySettlement" ADD CONSTRAINT "TreasurySettlement_tenantId_companyId_methodId_fkey" FOREIGN KEY ("tenantId", "companyId", "methodId") REFERENCES "TreasuryMethod"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TreasurySettlement" ADD CONSTRAINT "TreasurySettlement_tenantId_companyId_contactId_fkey" FOREIGN KEY ("tenantId", "companyId", "contactId") REFERENCES "TradeContact"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TreasurySettlement" ADD CONSTRAINT "TreasurySettlement_tenantId_companyId_offsetAccountId_fkey" FOREIGN KEY ("tenantId", "companyId", "offsetAccountId") REFERENCES "LedgerAccount"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TreasurySettlement" ADD CONSTRAINT "TreasurySettlement_tenantId_companyId_ledgerEntryId_fkey" FOREIGN KEY ("tenantId", "companyId", "ledgerEntryId") REFERENCES "LedgerEntry"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TreasurySettlement" ADD CONSTRAINT "TreasurySettlement_tenantId_companyId_reversesId_fkey" FOREIGN KEY ("tenantId", "companyId", "reversesId") REFERENCES "TreasurySettlement"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TreasuryAllocation" ADD CONSTRAINT "TreasuryAllocation_tenantId_companyId_settlementId_fkey" FOREIGN KEY ("tenantId", "companyId", "settlementId") REFERENCES "TreasurySettlement"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TreasuryAllocation" ADD CONSTRAINT "TreasuryAllocation_tenantId_companyId_invoiceId_fkey" FOREIGN KEY ("tenantId", "companyId", "invoiceId") REFERENCES "SalesInvoice"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TreasuryAllocation" ADD CONSTRAINT "TreasuryAllocation_tenantId_companyId_billId_fkey" FOREIGN KEY ("tenantId", "companyId", "billId") REFERENCES "VendorBill"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "TreasurySettlement" ADD CONSTRAINT treasury_settlement_values CHECK (
  "amount" > 0 AND ("kind" IN ('collection','payment')) = ("contactId" IS NOT NULL)
  AND ("kind" IN ('expense','receipt')) = ("offsetAccountId" IS NOT NULL)
);
ALTER TABLE "TreasuryAllocation" ADD CONSTRAINT treasury_allocation_values CHECK ("amount" > 0 AND num_nonnulls("invoiceId","billId") = 1);
ALTER TABLE "TreasurySettlement" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "TreasurySettlement" FORCE ROW LEVEL SECURITY;
ALTER TABLE "TreasuryAllocation" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "TreasuryAllocation" FORCE ROW LEVEL SECURITY;
GRANT SELECT ON "TreasurySettlement","TreasuryAllocation" TO erp_platform_organization;
CREATE POLICY treasury_settlement_read ON "TreasurySettlement" FOR SELECT TO erp_platform_organization
  USING (EXISTS (SELECT 1 FROM "TreasuryAccount" a WHERE a."tenantId" = "TreasurySettlement"."tenantId"
    AND a."companyId" = "TreasurySettlement"."companyId" AND a."id" = "TreasurySettlement"."accountId")
    AND ("contactId" IS NULL OR treasury_scope("tenantId","companyId",NULL,'view',false)));
CREATE POLICY treasury_allocation_read ON "TreasuryAllocation" FOR SELECT TO erp_platform_organization
  USING (EXISTS (SELECT 1 FROM "TreasurySettlement" s WHERE s."tenantId" = "TreasuryAllocation"."tenantId"
    AND s."companyId" = "TreasuryAllocation"."companyId" AND s."id" = "TreasuryAllocation"."settlementId"));
CREATE TRIGGER treasury_settlement_immutable BEFORE UPDATE OR DELETE ON "TreasurySettlement"
  FOR EACH ROW EXECUTE FUNCTION treasury_transfer_immutable();
CREATE TRIGGER treasury_allocation_immutable BEFORE UPDATE OR DELETE ON "TreasuryAllocation"
  FOR EACH ROW EXECUTE FUNCTION treasury_transfer_immutable();

CREATE FUNCTION treasury_open_documents(tenant_arg uuid,company_arg uuid,kind_arg text,cutoff_arg date,document_arg uuid)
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
    SELECT coalesce(sum(CASE WHEN p."reversesId" IS NULL THEN a."amount" ELSE -a."amount" END),0) AS applied
    FROM "TreasuryAllocation" a JOIN "TreasurySettlement" p ON p."id" = a."settlementId"
    WHERE a."tenantId" = tenant_arg AND a."companyId" = company_arg
      AND (CASE WHEN kind_arg = 'collection' THEN a."invoiceId" ELSE a."billId" END) = d."id"
      AND (cutoff_arg IS NULL OR p."date" <= cutoff_arg)
  ) totals
$open$;

CREATE FUNCTION treasury_open_items(tenant_arg uuid,company_arg uuid,kind_arg text,cutoff_arg date,search_arg text,page_arg integer)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER AS $open$
  SELECT jsonb_build_object(
    'rows',coalesce((SELECT jsonb_agg(to_jsonb(q) ORDER BY q."dueDate",q.id)
      FROM (
        SELECT id,doc_number AS number,contact_id AS "contactId",contact_name AS "contactName",
          doc_date AS date,due_date AS "dueDate",booked::text,credits::text,applied::text,open_amount::text AS balance
        FROM treasury_open_documents(tenant_arg,company_arg,kind_arg,cutoff_arg,NULL)
        WHERE open_amount <> 0 AND strpos(lower(doc_number || ' ' || contact_name),lower(search_arg)) > 0
        ORDER BY due_date,id OFFSET ((page_arg - 1) * 30) LIMIT 30
      ) q),'[]'::jsonb),
    'totals',(SELECT jsonb_build_object(
      'current',coalesce(sum(open_amount) FILTER (WHERE cutoff_arg <= due_date AND open_amount > 0),0)::text,
      'days30',coalesce(sum(open_amount) FILTER (WHERE cutoff_arg - due_date BETWEEN 1 AND 30 AND open_amount > 0),0)::text,
      'days60',coalesce(sum(open_amount) FILTER (WHERE cutoff_arg - due_date BETWEEN 31 AND 60 AND open_amount > 0),0)::text,
      'days90',coalesce(sum(open_amount) FILTER (WHERE cutoff_arg - due_date BETWEEN 61 AND 90 AND open_amount > 0),0)::text,
      'over90',coalesce(sum(open_amount) FILTER (WHERE cutoff_arg - due_date > 90 AND open_amount > 0),0)::text,
      'credit',coalesce(sum(open_amount) FILTER (WHERE open_amount < 0),0)::text,
      'total',coalesce(sum(open_amount),0)::text,
      'count',count(*) FILTER (WHERE open_amount <> 0)
    ) FROM treasury_open_documents(tenant_arg,company_arg,kind_arg,cutoff_arg,NULL)
        WHERE strpos(lower(doc_number || ' ' || contact_name),lower(search_arg)) > 0)
  ) WHERE treasury_scope(tenant_arg,company_arg,NULL,'view',false) IS TRUE
$open$;

CREATE FUNCTION treasury_settlement_ledger_authorized(tenant_arg uuid,company_arg uuid,source_arg uuid,entry_arg uuid)
RETURNS boolean LANGUAGE sql STABLE AS $permit$
  SELECT treasury_trusted_writer() AND EXISTS (
    SELECT 1 FROM "TreasurySettlement" p JOIN "TreasuryAccount" a ON a."id" = p."accountId"
    WHERE p."tenantId" = tenant_arg AND p."companyId" = company_arg AND p."id" = source_arg AND p."ledgerEntryId" = entry_arg
      AND treasury_scope(tenant_arg,company_arg,a."branchId",CASE WHEN p."reversesId" IS NULL THEN 'post' ELSE 'reverse' END,false)
  )
$permit$;
CREATE FUNCTION treasury_settlement_source_guard() RETURNS trigger LANGUAGE plpgsql AS $guard$
BEGIN
  IF (NEW."sourceType" = 'treasurySettlement' OR (TG_OP = 'UPDATE' AND OLD."sourceType" = 'treasurySettlement')) AND NOT treasury_trusted_writer() THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Post this entry from Treasury';
  END IF;
  IF NEW."reversesId" IS NOT NULL AND NEW."sourceType" IS DISTINCT FROM 'treasurySettlement'
    AND EXISTS (SELECT 1 FROM "LedgerEntry" WHERE "id" = NEW."reversesId" AND "sourceType" = 'treasurySettlement') THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Reverse the payment from Treasury';
  END IF;
  RETURN NEW;
END
$guard$;
CREATE TRIGGER ledger_treasury_settlement_source BEFORE INSERT OR UPDATE ON "LedgerEntry"
  FOR EACH ROW EXECUTE FUNCTION treasury_settlement_source_guard();

CREATE FUNCTION treasury_post_settlement(tenant_arg uuid,company_arg uuid,kind_arg "TreasurySettlementKind",account_arg uuid,
  method_arg uuid,journal_arg uuid,offset_arg uuid,reverse_arg uuid,day_arg date,reference_arg text,amount_arg numeric,
  key_arg uuid,fingerprint_arg text,payload jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $post$
DECLARE
  existing "TreasurySettlement"%ROWTYPE;
  original "TreasurySettlement"%ROWTYPE;
  account_record "TreasuryAccount"%ROWTYPE;
  obligation record;
  item jsonb;
  line_document uuid;
  line_amount numeric;
  party uuid;
  direction numeric;
  journal_kind "LedgerJournalType";
  currency_code text;
  permission text := CASE WHEN reverse_arg IS NULL THEN 'post' ELSE 'reverse' END;
  settlement_id uuid := gen_random_uuid();
  entry_id uuid := gen_random_uuid();
  settlement_number text;
  allocation_total numeric := 0;
  ledger_lines jsonb := '[]'::jsonb;
BEGIN
  IF treasury_scope(tenant_arg,company_arg,NULL,permission,true) IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Treasury posting unavailable';
  END IF;
  PERFORM ledger_lock(company_arg);
  SELECT * INTO existing FROM "TreasurySettlement" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "idempotencyKey" = key_arg;
  IF FOUND THEN
    IF existing."fingerprint" <> fingerprint_arg THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Settlement retry differs'; END IF;
    IF NOT EXISTS (SELECT 1 FROM "TreasuryAccount" a WHERE a."tenantId" = tenant_arg AND a."companyId" = company_arg
      AND a."id" = existing."accountId" AND treasury_scope(tenant_arg,company_arg,a."branchId",permission,false))
      OR (existing."contactId" IS NOT NULL AND treasury_scope(tenant_arg,company_arg,NULL,permission,false) IS NOT TRUE) THEN
      RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Settlement unavailable';
    END IF;
    RETURN existing."id";
  END IF;
  IF reverse_arg IS NOT NULL THEN
    SELECT * INTO original FROM "TreasurySettlement" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "id" = reverse_arg;
    IF NOT FOUND THEN RETURN NULL; END IF;
    IF original."reversesId" IS NOT NULL OR day_arg < original."date" OR EXISTS (
      SELECT 1 FROM "TreasurySettlement" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "reversesId" = reverse_arg
    ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Settlement cannot be reversed again'; END IF;
    kind_arg := original."kind";
    account_arg := original."accountId";
    method_arg := original."methodId";
    offset_arg := original."offsetAccountId";
    party := original."contactId";
    amount_arg := original."amount";
    SELECT "journalId" INTO journal_arg FROM "LedgerEntry" WHERE "id" = original."ledgerEntryId";
  END IF;
  SELECT * INTO account_record FROM "TreasuryAccount" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "id" = account_arg;
  IF NOT FOUND OR treasury_scope(tenant_arg,company_arg,account_record."branchId",permission,false) IS NOT TRUE
    OR (kind_arg IN ('collection','payment') AND treasury_scope(tenant_arg,company_arg,NULL,permission,false) IS NOT TRUE) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Settlement account or counterparty access unavailable';
  END IF;
  SELECT "type" INTO journal_kind FROM "LedgerJournal" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "id" = journal_arg;
  SELECT "baseCurrency" INTO currency_code FROM "OrgCompany" WHERE "tenantId" = tenant_arg AND "id" = company_arg;
  IF kind_arg IS NULL OR amount_arg IS NULL OR amount_arg <= 0 OR round(amount_arg,4) <> amount_arg
    OR (reverse_arg IS NULL AND (
      journal_kind::text IS DISTINCT FROM account_record."kind"::text OR NOT account_record."active"
      OR NOT treasury_ledger_eligible(tenant_arg,company_arg,account_record."ledgerAccountId")
      OR NOT EXISTS (SELECT 1 FROM "TreasuryMethod" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "id" = method_arg AND "active")
    )) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Settlement requires an amount, an eligible account, method and journal'; END IF;
  PERFORM purchase_exchange(tenant_arg,company_arg,currency_code,day_arg);
  direction := (CASE WHEN kind_arg IN ('receipt','collection') THEN 1 ELSE -1 END) * (CASE WHEN reverse_arg IS NULL THEN 1 ELSE -1 END);
  IF direction < 0 AND treasury_available(tenant_arg,company_arg,account_record."ledgerAccountId",day_arg) < amount_arg THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Treasury account has insufficient funds';
  END IF;
  IF reverse_arg IS NULL THEN
    ledger_lines := ledger_lines || purchase_finance_line(account_record."ledgerAccountId",direction * amount_arg);
    IF kind_arg IN ('collection','payment') THEN
      IF offset_arg IS NOT NULL OR jsonb_array_length(payload) NOT BETWEEN 1 AND 100 OR
        (SELECT count(DISTINCT x.element->>'documentId') FROM jsonb_array_elements(payload) x(element)) <> jsonb_array_length(payload) THEN
        RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Allocate the entire payment to distinct documents';
      END IF;
      FOR item IN SELECT value FROM jsonb_array_elements(payload) LOOP
        line_document := (item->>'documentId')::uuid;
        line_amount := (item->>'amount')::numeric;
        SELECT * INTO obligation FROM treasury_open_documents(tenant_arg,company_arg,kind_arg::text,NULL,line_document);
        IF NOT FOUND OR line_amount IS NULL OR line_amount <= 0 OR round(line_amount,4) <> line_amount OR
          line_amount > obligation.open_amount OR obligation.doc_date > day_arg OR obligation.ledger_id IS NULL OR
          (party IS NOT NULL AND party <> obligation.contact_id) THEN
          RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Allocation exceeds an eligible open document for the counterparty';
        END IF;
        party := obligation.contact_id;
        allocation_total := allocation_total + line_amount;
        ledger_lines := ledger_lines || purchase_finance_line(obligation.ledger_id,-direction * line_amount);
      END LOOP;
      IF allocation_total <> amount_arg THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Allocations must equal the payment amount'; END IF;
    ELSE
      IF jsonb_array_length(payload) <> 0 OR NOT master_eligible_account(tenant_arg,company_arg,offset_arg,
        (CASE WHEN kind_arg = 'expense' THEN 'expense' ELSE 'revenue' END)::"LedgerAccountType") THEN
        RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Use an eligible expense or income account';
      END IF;
      ledger_lines := ledger_lines || purchase_finance_line(offset_arg,-direction * amount_arg);
    END IF;
  END IF;

  settlement_number := document_number(tenant_arg,company_arg,
    CASE WHEN reverse_arg IS NOT NULL THEN 'TV' WHEN direction > 0 THEN 'CR' ELSE 'CP' END,day_arg);
  INSERT INTO "LedgerEntry" ("id","tenantId","companyId","journalId","date","description","currency","baseCurrency","rate","rateDate",
    "rateSource","idempotencyKey","fingerprint","sourceType","sourceId","sourceEvent","reversesId")
  VALUES (entry_id,tenant_arg,company_arg,journal_arg,day_arg,settlement_number || ' / ' || reference_arg,currency_code,currency_code,1,
    coalesce((SELECT "rateDate" FROM "LedgerEntry" WHERE "id" = original."ledgerEntryId"),day_arg),
    'base',entry_id,fingerprint_arg,'treasurySettlement',settlement_id,'posted',original."ledgerEntryId");
  INSERT INTO "TreasurySettlement" ("id","tenantId","companyId","kind","accountId","methodId","contactId","offsetAccountId",
    "ledgerEntryId","reversesId","number","date","reference","currency","amount","idempotencyKey","fingerprint","actorId")
  VALUES (settlement_id,tenant_arg,company_arg,kind_arg,account_arg,method_arg,party,offset_arg,entry_id,reverse_arg,
    settlement_number,day_arg,reference_arg,currency_code,amount_arg,key_arg,fingerprint_arg,org_actor());
  IF reverse_arg IS NULL THEN
    INSERT INTO "LedgerLine" ("id","tenantId","companyId","entryId","accountId","position","debit","credit","baseDebit","baseCredit")
    SELECT gen_random_uuid(),tenant_arg,company_arg,entry_id,(entries.element->>'account')::uuid,entries.ordinality,
      (entries.element->>'debit')::numeric,(entries.element->>'credit')::numeric,
      (entries.element->>'debit')::numeric,(entries.element->>'credit')::numeric
      FROM jsonb_array_elements(ledger_lines) WITH ORDINALITY AS entries(element,ordinality);
    INSERT INTO "TreasuryAllocation" ("id","tenantId","companyId","settlementId","invoiceId","billId","amount")
    SELECT gen_random_uuid(),tenant_arg,company_arg,settlement_id,
      CASE WHEN kind_arg = 'collection' THEN (x->>'documentId')::uuid END,
      CASE WHEN kind_arg = 'payment' THEN (x->>'documentId')::uuid END,(x->>'amount')::numeric
      FROM jsonb_array_elements(payload) x;
  ELSE
    INSERT INTO "LedgerLine" ("id","tenantId","companyId","entryId","accountId","position","debit","credit","baseDebit","baseCredit")
      SELECT gen_random_uuid(),tenant_arg,company_arg,entry_id,"accountId","position","credit","debit","baseCredit","baseDebit"
      FROM "LedgerLine" WHERE "entryId" = original."ledgerEntryId";
    INSERT INTO "TreasuryAllocation" ("id","tenantId","companyId","settlementId","invoiceId","billId","amount")
      SELECT gen_random_uuid(),tenant_arg,company_arg,settlement_id,"invoiceId","billId","amount"
      FROM "TreasuryAllocation" WHERE "settlementId" = reverse_arg;
  END IF;
  UPDATE "LedgerEntry" SET "status" = 'posted',"postedById" = org_actor() WHERE "id" = entry_id;
  RETURN settlement_id;
END
$post$;

CREATE FUNCTION treasury_offset_accounts(tenant_arg uuid,company_arg uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER AS $options$
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',a."id",'code',a."code",'name',a."name",'kind',a."type") ORDER BY a."code"),'[]'::jsonb)
  FROM "LedgerAccount" a WHERE a."tenantId" = tenant_arg AND a."companyId" = company_arg AND a."type" IN ('expense','revenue')
    AND a."active" AND a."postable" AND treasury_scope(tenant_arg,company_arg,NULL,'post',true)
$options$;

DO $scope$ DECLARE ns text := current_schema(); BEGIN
  EXECUTE format('ALTER FUNCTION treasury_open_documents(uuid,uuid,text,date,uuid) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION treasury_open_items(uuid,uuid,text,date,text,integer) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION treasury_settlement_ledger_authorized(uuid,uuid,uuid,uuid) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION treasury_settlement_source_guard() SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION treasury_post_settlement(uuid,uuid,"TreasurySettlementKind",uuid,uuid,uuid,uuid,uuid,date,text,numeric,uuid,text,jsonb) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION treasury_offset_accounts(uuid,uuid) SET search_path TO pg_catalog, %I',ns);
END $scope$;
REVOKE ALL ON FUNCTION treasury_open_documents(uuid,uuid,text,date,uuid),treasury_open_items(uuid,uuid,text,date,text,integer),
  treasury_settlement_ledger_authorized(uuid,uuid,uuid,uuid),treasury_settlement_source_guard(),
  treasury_post_settlement(uuid,uuid,"TreasurySettlementKind",uuid,uuid,uuid,uuid,uuid,date,text,numeric,uuid,text,jsonb),
  treasury_offset_accounts(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION treasury_open_items(uuid,uuid,text,date,text,integer),treasury_settlement_ledger_authorized(uuid,uuid,uuid,uuid),
  treasury_post_settlement(uuid,uuid,"TreasurySettlementKind",uuid,uuid,uuid,uuid,uuid,date,text,numeric,uuid,text,jsonb),
  treasury_offset_accounts(uuid,uuid) TO erp_platform_organization;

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
      OR (NEW."sourceType" = 'treasurySettlement' AND NEW."sourceEvent" = 'posted'
        AND treasury_settlement_ledger_authorized(NEW."tenantId",NEW."companyId",NEW."sourceId",NEW."id"))
      OR (NEW."sourceType" = 'treasuryTransfer' AND NEW."sourceEvent" = 'posted'
        AND treasury_ledger_authorized(NEW."tenantId",NEW."companyId",NEW."sourceId",NEW."id"))
      OR (NEW."sourceType" = 'salesInvoice' AND NEW."sourceEvent" = 'posted'
        AND sales_ledger_authorized(NEW."tenantId",NEW."companyId",NEW."sourceId",NEW."id"))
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
    SELECT coalesce(sum(CASE WHEN p."reversesId" IS NULL THEN a."amount" ELSE -a."amount" END),0) AS applied
      FROM "TreasuryAllocation" a JOIN "TreasurySettlement" p ON p."id" = a."settlementId"
      JOIN "SalesInvoice" i ON i."id" = a."invoiceId"
      WHERE a."tenantId" = tenant_arg AND a."companyId" = company_arg AND i."orderId" = d."id"
  ) collections ON true
  WHERE d."tenantId" = tenant_arg AND d."companyId" = company_arg AND d."customerId" = customer_arg
    AND d."kind" = 'order' AND d."status" IN ('approved','cancelled') AND d."approvedDate" IS NOT NULL
$exposure$;

DO $scope$ DECLARE ns text := current_schema(); BEGIN
  EXECUTE format('ALTER FUNCTION ledger_post_guard() SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION sales_customer_exposure(uuid,uuid,uuid) SET search_path TO pg_catalog, %I',ns);
END $scope$;

COMMIT;
