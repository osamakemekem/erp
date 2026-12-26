BEGIN;

-- CreateTable
CREATE TABLE "TreasuryReconciliation" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "number" VARCHAR(40) NOT NULL,
    "start" DATE NOT NULL,
    "end" DATE NOT NULL,
    "opening" DECIMAL(20,4) NOT NULL,
    "closing" DECIMAL(20,4) NOT NULL,
    "bookBalance" DECIMAL(20,4) NOT NULL,
    "reference" VARCHAR(120) NOT NULL,
    "idempotencyKey" UUID NOT NULL,
    "fingerprint" CHAR(64) NOT NULL,
    "actorId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TreasuryReconciliation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TreasuryReconciliationLine" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "reconciliationId" UUID NOT NULL,
    "ledgerLineId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "amount" DECIMAL(20,4) NOT NULL,
    "reference" VARCHAR(120) NOT NULL,

    CONSTRAINT "TreasuryReconciliationLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TreasuryCashClose" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "number" VARCHAR(40) NOT NULL,
    "date" DATE NOT NULL,
    "count" DECIMAL(20,4) NOT NULL,
    "note" VARCHAR(120) NOT NULL,
    "idempotencyKey" UUID NOT NULL,
    "fingerprint" CHAR(64) NOT NULL,
    "actorId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TreasuryCashClose_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TreasuryReconciliation_tenantId_companyId_id_key" ON "TreasuryReconciliation"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "TreasuryReconciliation_tenantId_companyId_number_key" ON "TreasuryReconciliation"("tenantId", "companyId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "TreasuryReconciliation_tenantId_companyId_idempotencyKey_key" ON "TreasuryReconciliation"("tenantId", "companyId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "TreasuryReconciliation_tenantId_companyId_accountId_end_key" ON "TreasuryReconciliation"("tenantId", "companyId", "accountId", "end");

-- CreateIndex
CREATE INDEX "TreasuryReconciliationLine_tenantId_companyId_reconciliatio_idx" ON "TreasuryReconciliationLine"("tenantId", "companyId", "reconciliationId");

-- CreateIndex
CREATE UNIQUE INDEX "TreasuryReconciliationLine_tenantId_companyId_ledgerLineId_key" ON "TreasuryReconciliationLine"("tenantId", "companyId", "ledgerLineId");

-- CreateIndex
CREATE UNIQUE INDEX "TreasuryCashClose_tenantId_companyId_id_key" ON "TreasuryCashClose"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "TreasuryCashClose_tenantId_companyId_number_key" ON "TreasuryCashClose"("tenantId", "companyId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "TreasuryCashClose_tenantId_companyId_idempotencyKey_key" ON "TreasuryCashClose"("tenantId", "companyId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "TreasuryCashClose_tenantId_companyId_accountId_date_key" ON "TreasuryCashClose"("tenantId", "companyId", "accountId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "LedgerLine_tenantId_companyId_id_key" ON "LedgerLine"("tenantId", "companyId", "id");

-- AddForeignKey
ALTER TABLE "TreasuryReconciliation" ADD CONSTRAINT "TreasuryReconciliation_tenantId_companyId_accountId_fkey" FOREIGN KEY ("tenantId", "companyId", "accountId") REFERENCES "TreasuryAccount"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TreasuryReconciliationLine" ADD CONSTRAINT "TreasuryReconciliationLine_tenantId_companyId_reconciliati_fkey" FOREIGN KEY ("tenantId", "companyId", "reconciliationId") REFERENCES "TreasuryReconciliation"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TreasuryReconciliationLine" ADD CONSTRAINT "TreasuryReconciliationLine_tenantId_companyId_ledgerLineId_fkey" FOREIGN KEY ("tenantId", "companyId", "ledgerLineId") REFERENCES "LedgerLine"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TreasuryCashClose" ADD CONSTRAINT "TreasuryCashClose_tenantId_companyId_accountId_fkey" FOREIGN KEY ("tenantId", "companyId", "accountId") REFERENCES "TreasuryAccount"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "TreasuryReconciliation" ADD CONSTRAINT treasury_reconciliation_dates CHECK ("start" <= "end");
ALTER TABLE "TreasuryReconciliationLine" ADD CONSTRAINT treasury_reconciliation_amount CHECK ("amount" <> 0);
ALTER TABLE "TreasuryCashClose" ADD CONSTRAINT treasury_cash_count CHECK ("count" >= 0);
ALTER TABLE "TreasuryReconciliation" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "TreasuryReconciliation" FORCE ROW LEVEL SECURITY;
ALTER TABLE "TreasuryReconciliationLine" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "TreasuryReconciliationLine" FORCE ROW LEVEL SECURITY;
ALTER TABLE "TreasuryCashClose" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "TreasuryCashClose" FORCE ROW LEVEL SECURITY;
GRANT SELECT ON "TreasuryReconciliation","TreasuryReconciliationLine","TreasuryCashClose" TO erp_platform_organization;
CREATE POLICY treasury_reconciliation_read ON "TreasuryReconciliation" FOR SELECT TO erp_platform_organization
  USING (EXISTS (SELECT 1 FROM "TreasuryAccount" a WHERE a."tenantId" = "TreasuryReconciliation"."tenantId"
    AND a."companyId" = "TreasuryReconciliation"."companyId" AND a."id" = "TreasuryReconciliation"."accountId"));
CREATE POLICY treasury_reconciliation_line_read ON "TreasuryReconciliationLine" FOR SELECT TO erp_platform_organization
  USING (EXISTS (SELECT 1 FROM "TreasuryReconciliation" r WHERE r."tenantId" = "TreasuryReconciliationLine"."tenantId"
    AND r."companyId" = "TreasuryReconciliationLine"."companyId" AND r."id" = "TreasuryReconciliationLine"."reconciliationId"));
CREATE POLICY treasury_cash_close_read ON "TreasuryCashClose" FOR SELECT TO erp_platform_organization
  USING (EXISTS (SELECT 1 FROM "TreasuryAccount" a WHERE a."tenantId" = "TreasuryCashClose"."tenantId"
    AND a."companyId" = "TreasuryCashClose"."companyId" AND a."id" = "TreasuryCashClose"."accountId"));
CREATE FUNCTION treasury_cash_control_immutable() RETURNS trigger LANGUAGE plpgsql AS $immutable$
BEGIN
  RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Posted cash closings and bank reconciliations are immutable';
END
$immutable$;
CREATE TRIGGER treasury_bank_close_immutable BEFORE UPDATE OR DELETE ON "TreasuryReconciliation"
  FOR EACH ROW EXECUTE FUNCTION treasury_cash_control_immutable();
CREATE TRIGGER treasury_bank_line_immutable BEFORE UPDATE OR DELETE ON "TreasuryReconciliationLine"
  FOR EACH ROW EXECUTE FUNCTION treasury_cash_control_immutable();
CREATE TRIGGER treasury_cash_close_immutable BEFORE UPDATE OR DELETE ON "TreasuryCashClose"
  FOR EACH ROW EXECUTE FUNCTION treasury_cash_control_immutable();

CREATE FUNCTION treasury_book_balance(tenant_arg uuid,company_arg uuid,ledger_arg uuid,day_arg date) RETURNS numeric
LANGUAGE sql STABLE AS $balance$
  SELECT coalesce(sum(l."baseDebit" - l."baseCredit"),0)
    FROM "LedgerLine" l JOIN "LedgerEntry" e ON e."id" = l."entryId" AND e."status" = 'posted'
    WHERE l."tenantId" = tenant_arg AND l."companyId" = company_arg AND l."accountId" = ledger_arg AND e."date" <= day_arg
$balance$;

CREATE FUNCTION treasury_cash_control_options(tenant_arg uuid,company_arg uuid,account_arg uuid,day_arg date,search_arg text,page_arg integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER AS $options$
DECLARE cash_account "TreasuryAccount"%ROWTYPE; previous "TreasuryReconciliation"%ROWTYPE; result jsonb;
BEGIN
  SELECT * INTO cash_account FROM "TreasuryAccount" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "id" = account_arg;
  IF NOT FOUND OR treasury_scope(tenant_arg,company_arg,cash_account."branchId",'approve',false) IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Treasury account approval unavailable';
  END IF;
  IF cash_account."kind" = 'bank' THEN
    SELECT * INTO previous FROM "TreasuryReconciliation"
      WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "accountId" = account_arg ORDER BY "end" DESC LIMIT 1;
    SELECT jsonb_agg(to_jsonb(q) ORDER BY q.date,q.number,q.id) INTO result FROM (
      SELECT l."id",e."number",e."date" AS date,e."description",(l."baseDebit" - l."baseCredit")::text AS amount
      FROM "LedgerLine" l JOIN "LedgerEntry" e ON e."id" = l."entryId" AND e."status" = 'posted'
      WHERE l."tenantId" = tenant_arg AND l."companyId" = company_arg AND l."accountId" = cash_account."ledgerAccountId"
        AND e."date" <= day_arg AND strpos(lower(e."number" || ' ' || e."description"),lower(search_arg)) > 0
        AND NOT EXISTS (SELECT 1 FROM "TreasuryReconciliationLine" m WHERE m."ledgerLineId" = l."id")
      ORDER BY e."date",e."number",l."id" LIMIT 50 OFFSET ((page_arg - 1) * 50)
    ) q;
  END IF;
  RETURN jsonb_build_object('balance',treasury_book_balance(tenant_arg,company_arg,cash_account."ledgerAccountId",day_arg)::text,
    'previousEnd',previous."end",'previousClosing',previous."closing"::text,'lines',coalesce(result,'[]'::jsonb),'pageSize',50);
END
$options$;

CREATE FUNCTION treasury_reconcile_bank(tenant_arg uuid,company_arg uuid,account_arg uuid,start_arg date,end_arg date,opening_arg numeric,
  closing_arg numeric,reference_arg text,key_arg uuid,fingerprint_arg text,payload jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $reconcile$
DECLARE
  bank "TreasuryAccount"%ROWTYPE;
  prior "TreasuryReconciliation"%ROWTYPE;
  existing "TreasuryReconciliation"%ROWTYPE;
  record_id uuid := gen_random_uuid();
  counted numeric;
  statement_line jsonb;
  line_amount numeric;
  line_date date;
  line_id uuid;
BEGIN
  IF treasury_scope(tenant_arg,company_arg,NULL,'approve',true) IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Treasury approval unavailable';
  END IF;
  PERFORM ledger_lock(company_arg);
  SELECT * INTO bank FROM "TreasuryAccount" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "id" = account_arg AND "kind" = 'bank' AND "active";
  IF NOT FOUND OR treasury_scope(tenant_arg,company_arg,bank."branchId",'approve',false) IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Bank reconciliation unavailable';
  END IF;
  SELECT * INTO existing FROM "TreasuryReconciliation" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "idempotencyKey" = key_arg;
  IF FOUND THEN
    IF existing."fingerprint" <> fingerprint_arg THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Bank reconciliation retry differs'; END IF;
    RETURN existing."id";
  END IF;
  SELECT * INTO prior FROM "TreasuryReconciliation" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg
    AND "accountId" = account_arg ORDER BY "end" DESC LIMIT 1;
  IF start_arg > end_arg OR (prior."id" IS NOT NULL AND (start_arg <> prior."end" + 1 OR opening_arg <> prior."closing"))
    OR end_arg > (SELECT (CURRENT_TIMESTAMP AT TIME ZONE "timeZone")::date FROM "OrgCompany" WHERE "id" = company_arg)
    OR round(opening_arg,4) <> opening_arg OR round(closing_arg,4) <> closing_arg OR jsonb_array_length(payload) > 1000 THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Statement must continue the previous statement and use valid dates and amounts';
  END IF;
  SELECT coalesce(sum((x->>'amount')::numeric),0) INTO counted FROM jsonb_array_elements(payload) x;
  IF opening_arg + counted <> closing_arg THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Statement amounts do not reconcile'; END IF;
  INSERT INTO "TreasuryReconciliation" ("id","tenantId","companyId","accountId","number","start","end","opening","closing",
    "bookBalance","reference","idempotencyKey","fingerprint","actorId")
  VALUES (record_id,tenant_arg,company_arg,account_arg,document_number(tenant_arg,company_arg,'BR',end_arg),
    start_arg,end_arg,opening_arg,closing_arg,treasury_book_balance(tenant_arg,company_arg,bank."ledgerAccountId",end_arg),
    reference_arg,key_arg,fingerprint_arg,org_actor());
  FOR statement_line IN SELECT value FROM jsonb_array_elements(payload) LOOP
    line_amount := (statement_line->>'amount')::numeric;
    line_date := (statement_line->>'date')::date;
    line_id := (statement_line->>'ledgerLineId')::uuid;
    IF line_date NOT BETWEEN start_arg AND end_arg OR NOT EXISTS (
      SELECT 1 FROM "LedgerLine" l JOIN "LedgerEntry" e ON e."id" = l."entryId" AND e."status" = 'posted'
        WHERE l."tenantId" = tenant_arg AND l."companyId" = company_arg AND l."accountId" = bank."ledgerAccountId"
          AND l."id" = line_id AND e."date" <= line_date AND l."baseDebit" - l."baseCredit" = line_amount
    ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Statement line must match an unused posted bank ledger line'; END IF;
    INSERT INTO "TreasuryReconciliationLine" ("id","tenantId","companyId","reconciliationId","ledgerLineId","date","amount","reference")
      VALUES (gen_random_uuid(),tenant_arg,company_arg,record_id,line_id,line_date,line_amount,statement_line->>'reference');
  END LOOP;
  RETURN record_id;
END
$reconcile$;

CREATE FUNCTION treasury_close_cash(tenant_arg uuid,company_arg uuid,account_arg uuid,day_arg date,count_arg numeric,note_arg text,
  key_arg uuid,fingerprint_arg text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $close$
DECLARE cash_account "TreasuryAccount"%ROWTYPE; prior "TreasuryCashClose"%ROWTYPE; record_id uuid := gen_random_uuid();
BEGIN
  IF treasury_scope(tenant_arg,company_arg,NULL,'approve',true) IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Treasury approval unavailable';
  END IF;
  PERFORM ledger_lock(company_arg);
  SELECT * INTO cash_account FROM "TreasuryAccount" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg
    AND "id" = account_arg AND "kind" = 'cash' AND "active";
  IF NOT FOUND OR treasury_scope(tenant_arg,company_arg,cash_account."branchId",'approve',false) IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Cash closing unavailable';
  END IF;
  SELECT * INTO prior FROM "TreasuryCashClose" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "idempotencyKey" = key_arg;
  IF FOUND THEN
    IF prior."fingerprint" <> fingerprint_arg THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Cash closing retry differs'; END IF;
    RETURN prior."id";
  END IF;
  IF day_arg > (SELECT (CURRENT_TIMESTAMP AT TIME ZONE "timeZone")::date FROM "OrgCompany" WHERE "id" = company_arg)
    OR EXISTS (SELECT 1 FROM "TreasuryCashClose" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "accountId" = account_arg AND "date" >= day_arg)
    OR treasury_book_balance(tenant_arg,company_arg,cash_account."ledgerAccountId",day_arg) <> count_arg THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Cash count must match the book balance on a new closing date';
  END IF;
  INSERT INTO "TreasuryCashClose" ("id","tenantId","companyId","accountId","number","date","count","note","idempotencyKey","fingerprint","actorId")
  VALUES (record_id,tenant_arg,company_arg,account_arg,document_number(tenant_arg,company_arg,'CC',day_arg),day_arg,count_arg,
    note_arg,key_arg,fingerprint_arg,org_actor());
  RETURN record_id;
END
$close$;

CREATE FUNCTION treasury_closed_cash_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $guard$
BEGIN
  PERFORM ledger_lock(NEW."companyId");
  IF EXISTS (
    SELECT 1 FROM "LedgerLine" l JOIN "TreasuryAccount" a ON a."ledgerAccountId" = l."accountId"
      JOIN "TreasuryCashClose" c ON c."accountId" = a."id"
    WHERE l."tenantId" = NEW."tenantId" AND l."companyId" = NEW."companyId" AND l."entryId" = NEW."id" AND c."date" >= NEW."date"
  ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Post movements after the previously closed cash date'; END IF;
  RETURN NEW;
END
$guard$;
CREATE TRIGGER ledger_closed_cash BEFORE UPDATE OF "status" ON "LedgerEntry"
  FOR EACH ROW WHEN (NEW."status" = 'posted' AND OLD."status" <> 'posted') EXECUTE FUNCTION treasury_closed_cash_guard();

DO $scope$ DECLARE ns text := current_schema(); BEGIN
  EXECUTE format('ALTER FUNCTION treasury_book_balance(uuid,uuid,uuid,date) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION treasury_cash_control_options(uuid,uuid,uuid,date,text,integer) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION treasury_reconcile_bank(uuid,uuid,uuid,date,date,numeric,numeric,text,uuid,text,jsonb) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION treasury_close_cash(uuid,uuid,uuid,date,numeric,text,uuid,text) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION treasury_closed_cash_guard() SET search_path TO pg_catalog, %I',ns);
END $scope$;
REVOKE ALL ON FUNCTION treasury_cash_control_immutable(),treasury_book_balance(uuid,uuid,uuid,date),
  treasury_cash_control_options(uuid,uuid,uuid,date,text,integer),treasury_reconcile_bank(uuid,uuid,uuid,date,date,numeric,numeric,text,uuid,text,jsonb),
  treasury_close_cash(uuid,uuid,uuid,date,numeric,text,uuid,text),treasury_closed_cash_guard() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION treasury_cash_control_options(uuid,uuid,uuid,date,text,integer),
  treasury_reconcile_bank(uuid,uuid,uuid,date,date,numeric,numeric,text,uuid,text,jsonb),
  treasury_close_cash(uuid,uuid,uuid,date,numeric,text,uuid,text) TO erp_platform_organization;

CREATE FUNCTION treasury_statement_parties(tenant_arg uuid,company_arg uuid,kind_arg text,search_arg text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER AS $parties$
  SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.code),'[]'::jsonb)
  FROM (SELECT c."id",c."code",c."name" FROM "TradeContact" c WHERE c."tenantId" = tenant_arg AND c."companyId" = company_arg
    AND CASE WHEN kind_arg = 'collection' THEN c."customer" ELSE c."supplier" END
    AND strpos(lower(c."code" || ' ' || c."name"),lower(search_arg)) > 0
    AND treasury_scope(tenant_arg,company_arg,NULL,'view',false) IS TRUE ORDER BY c."code" LIMIT 100) q
$parties$;

CREATE FUNCTION treasury_party_statement(tenant_arg uuid,company_arg uuid,kind_arg text,contact_arg uuid,from_arg date,to_arg date,page_arg integer)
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
      CASE WHEN p."reversesId" IS NULL THEN -p."amount" ELSE p."amount" END
    FROM "TreasurySettlement" p WHERE p."tenantId" = tenant_arg AND p."companyId" = company_arg AND p."contactId" = contact_arg
      AND p."kind"::text = kind_arg AND p."date" <= to_arg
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

DO $scope$ DECLARE ns text := current_schema(); BEGIN
  EXECUTE format('ALTER FUNCTION treasury_statement_parties(uuid,uuid,text,text) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION treasury_party_statement(uuid,uuid,text,uuid,date,date,integer) SET search_path TO pg_catalog, %I',ns);
END $scope$;
REVOKE ALL ON FUNCTION treasury_statement_parties(uuid,uuid,text,text),treasury_party_statement(uuid,uuid,text,uuid,date,date,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION treasury_statement_parties(uuid,uuid,text,text),treasury_party_statement(uuid,uuid,text,uuid,date,date,integer)
  TO erp_platform_organization;

COMMIT;
