BEGIN;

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
    UNION ALL
    SELECT i.id,i."sourceNumber",i."contactId",i."contactName",i."controlAccountId",i."sourceDate",i."dueDate",i.amount,0
    FROM "TreasuryOpeningItem" i JOIN "TreasuryOpeningBatch" b
      ON (b."tenantId",b."companyId",b.id) = (i."tenantId",i."companyId",i."batchId")
    WHERE i."tenantId" = tenant_arg AND i."companyId" = company_arg AND b.status = 'posted'
      AND ((kind_arg = 'collection' AND i.kind = 'receivable') OR (kind_arg = 'payment' AND i.kind = 'payable'))
      AND (document_arg IS NULL OR i.id = document_arg) AND (cutoff_arg IS NULL OR b.date <= cutoff_arg)
  )
  SELECT d."id",d."number",d.party_id,d.party_name,d.account_id,d."date",d."dueDate",d.booked,d.credits,totals.applied,
    d.booked - d.credits - totals.applied
  FROM sources d CROSS JOIN LATERAL (
    SELECT coalesce(sum(CASE WHEN p."reversesId" IS NULL AND p."kind"::text <> 'customerRefund' THEN a."amount" ELSE -a."amount" END),0) AS applied
    FROM "TreasuryAllocation" a JOIN "TreasurySettlement" p ON p."id" = a."settlementId"
    WHERE a."tenantId" = tenant_arg AND a."companyId" = company_arg
      AND coalesce(a."openingItemId",CASE WHEN kind_arg = 'collection' THEN a."invoiceId" ELSE a."billId" END) = d."id"
      AND (cutoff_arg IS NULL OR p."date" <= cutoff_arg)
  ) totals
$open$;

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
    SELECT i.id,i."sourceNumber",b.date,'opening',b.reference,i.amount
    FROM "TreasuryOpeningItem" i JOIN "TreasuryOpeningBatch" b
      ON (b."tenantId",b."companyId",b.id) = (i."tenantId",i."companyId",i."batchId")
    WHERE i."tenantId" = tenant_arg AND i."companyId" = company_arg AND i."contactId" = contact_arg AND b.status = 'posted' AND b.date <= to_arg
      AND ((kind_arg = 'collection' AND i.kind = 'receivable') OR (kind_arg = 'payment' AND i.kind = 'payable'))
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

CREATE OR REPLACE FUNCTION sales_customer_exposure(tenant_arg uuid,company_arg uuid,customer_arg uuid)
RETURNS numeric LANGUAGE sql STABLE AS $exposure$
  SELECT coalesce(sum(
    greatest(0,(CASE WHEN d."status" = 'approved' THEN greatest(d."approvedBaseTotal",invoiced.balance)
      ELSE greatest(invoiced.balance,coalesce(round(d."approvedBaseTotal" * fulfillment.gross / nullif(fulfillment.full_gross,0),4),0))
    END) - collections.applied)
  ),0) + coalesce((
    SELECT greatest(sum(i.amount - settled.applied),0)
    FROM "TreasuryOpeningItem" i JOIN "TreasuryOpeningBatch" b
      ON (b."tenantId",b."companyId",b.id) = (i."tenantId",i."companyId",i."batchId")
    CROSS JOIN LATERAL (
      SELECT coalesce(sum(CASE WHEN p."reversesId" IS NULL THEN a.amount ELSE -a.amount END),0) AS applied
      FROM "TreasuryAllocation" a JOIN "TreasurySettlement" p
        ON (p."tenantId",p."companyId",p.id) = (a."tenantId",a."companyId",a."settlementId")
      WHERE a."tenantId" = tenant_arg AND a."companyId" = company_arg AND a."openingItemId" = i.id
    ) settled
    WHERE i."tenantId" = tenant_arg AND i."companyId" = company_arg AND i."contactId" = customer_arg
      AND i.kind = 'receivable' AND b.status = 'posted'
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
          line_amount > obligation.open_amount OR obligation.doc_date > day_arg OR obligation.ledger_id IS NULL OR EXISTS (
            SELECT FROM "TreasuryOpeningItem" i JOIN "TreasuryOpeningBatch" b
              ON (b."tenantId",b."companyId",b.id) = (i."tenantId",i."companyId",i."batchId")
            WHERE i."tenantId" = tenant_arg AND i."companyId" = company_arg AND i.id = line_document AND b.date > day_arg
          ) OR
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
    INSERT INTO "TreasuryAllocation" ("id","tenantId","companyId","settlementId","invoiceId","billId","openingItemId","amount")
    SELECT gen_random_uuid(),tenant_arg,company_arg,settlement_id,
      CASE WHEN i.id IS NULL AND kind_arg = 'collection' THEN (x.item->>'documentId')::uuid END,
      CASE WHEN i.id IS NULL AND kind_arg = 'payment' THEN (x.item->>'documentId')::uuid END,i.id,(x.item->>'amount')::numeric
    FROM jsonb_array_elements(payload) AS x(item)
    LEFT JOIN "TreasuryOpeningItem" i ON i."tenantId" = tenant_arg AND i."companyId" = company_arg
      AND i.id = (x.item->>'documentId')::uuid;
  ELSE
    INSERT INTO "LedgerLine" ("id","tenantId","companyId","entryId","accountId","position","debit","credit","baseDebit","baseCredit")
      SELECT gen_random_uuid(),tenant_arg,company_arg,entry_id,"accountId","position","credit","debit","baseCredit","baseDebit"
      FROM "LedgerLine" WHERE "entryId" = original."ledgerEntryId";
    INSERT INTO "TreasuryAllocation" ("id","tenantId","companyId","settlementId","invoiceId","billId","openingItemId","amount")
      SELECT gen_random_uuid(),tenant_arg,company_arg,settlement_id,"invoiceId","billId","openingItemId","amount"
      FROM "TreasuryAllocation" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "settlementId" = reverse_arg;
  END IF;
  UPDATE "LedgerEntry" SET "status" = 'posted',"postedById" = org_actor() WHERE "id" = entry_id;
  RETURN settlement_id;
END
$post$;

DO $path$
DECLARE ns text := current_schema();
BEGIN
  EXECUTE format('ALTER FUNCTION treasury_open_documents(uuid,uuid,text,date,uuid) SET search_path TO pg_catalog, %I, pg_temp', ns);
  EXECUTE format('ALTER FUNCTION treasury_party_statement(uuid,uuid,text,uuid,date,date,integer) SET search_path TO pg_catalog, %I, pg_temp', ns);
  EXECUTE format('ALTER FUNCTION sales_customer_exposure(uuid,uuid,uuid) SET search_path TO pg_catalog, %I, pg_temp', ns);
  EXECUTE format('ALTER FUNCTION treasury_post_settlement(uuid,uuid,"TreasurySettlementKind",uuid,uuid,uuid,uuid,uuid,date,text,numeric,uuid,text,jsonb) SET search_path TO pg_catalog, %I, pg_temp', ns);
END
$path$;

COMMIT;
