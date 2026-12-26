BEGIN;

ALTER TABLE "TreasurySettlement" DROP CONSTRAINT treasury_settlement_values;
ALTER TABLE "TreasurySettlement" ADD CONSTRAINT treasury_settlement_values CHECK (
  amount > 0 AND (kind IN ('collection','payment')) = ("contactId" IS NOT NULL)
  AND (kind IN ('expense','receipt','payroll','employeeLoan')) = ("offsetAccountId" IS NOT NULL)
);

CREATE OR REPLACE FUNCTION treasury_post_settlement(tenant_arg uuid,company_arg uuid,kind_arg "TreasurySettlementKind",account_arg uuid,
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

  IF kind_arg IN ('payroll','employeeLoan') AND hr_scope(tenant_arg,company_arg,account_record."branchId",'pay',account_record."branchId" IS NULL) IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'HR disbursement unavailable';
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
        (CASE kind_arg WHEN 'expense' THEN 'expense' WHEN 'receipt' THEN 'revenue'
          WHEN 'payroll' THEN 'liability' WHEN 'employeeLoan' THEN 'asset' END)::"LedgerAccountType") THEN
        RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Use an eligible offset account';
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

DO $scope$ BEGIN
  EXECUTE format('ALTER FUNCTION treasury_post_settlement(uuid,uuid,"TreasurySettlementKind",uuid,uuid,uuid,uuid,uuid,date,text,numeric,uuid,text,jsonb) SET search_path TO pg_catalog, %I',current_schema());
END $scope$;

COMMIT;
