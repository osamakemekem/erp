BEGIN;

-- CreateEnum
CREATE TYPE "TreasuryAccountKind" AS ENUM ('cash', 'bank');

-- CreateEnum
CREATE TYPE "TreasuryMethodKind" AS ENUM ('cash', 'bankTransfer', 'cheque', 'card');

-- CreateTable
CREATE TABLE "TreasuryAccount" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "kind" "TreasuryAccountKind" NOT NULL,
    "code" VARCHAR(24) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "ledgerAccountId" UUID NOT NULL,
    "branchId" UUID,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "actorId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TreasuryAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TreasuryMethod" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "kind" "TreasuryMethodKind" NOT NULL,
    "code" VARCHAR(24) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "actorId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TreasuryMethod_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TreasuryTransfer" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "sourceId" UUID NOT NULL,
    "destinationId" UUID NOT NULL,
    "methodId" UUID NOT NULL,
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

    CONSTRAINT "TreasuryTransfer_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TreasuryAccount_tenantId_companyId_id_key" ON "TreasuryAccount"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "TreasuryAccount_tenantId_companyId_code_key" ON "TreasuryAccount"("tenantId", "companyId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "TreasuryAccount_tenantId_companyId_ledgerAccountId_key" ON "TreasuryAccount"("tenantId", "companyId", "ledgerAccountId");

-- CreateIndex
CREATE UNIQUE INDEX "TreasuryMethod_tenantId_companyId_id_key" ON "TreasuryMethod"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "TreasuryMethod_tenantId_companyId_code_key" ON "TreasuryMethod"("tenantId", "companyId", "code");

-- CreateIndex
CREATE INDEX "TreasuryTransfer_tenantId_companyId_date_idx" ON "TreasuryTransfer"("tenantId", "companyId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "TreasuryTransfer_tenantId_companyId_id_key" ON "TreasuryTransfer"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "TreasuryTransfer_tenantId_companyId_ledgerEntryId_key" ON "TreasuryTransfer"("tenantId", "companyId", "ledgerEntryId");

-- CreateIndex
CREATE UNIQUE INDEX "TreasuryTransfer_tenantId_companyId_reversesId_key" ON "TreasuryTransfer"("tenantId", "companyId", "reversesId");

-- CreateIndex
CREATE UNIQUE INDEX "TreasuryTransfer_tenantId_companyId_number_key" ON "TreasuryTransfer"("tenantId", "companyId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "TreasuryTransfer_tenantId_companyId_idempotencyKey_key" ON "TreasuryTransfer"("tenantId", "companyId", "idempotencyKey");

-- AddForeignKey
ALTER TABLE "TreasuryAccount" ADD CONSTRAINT "TreasuryAccount_tenantId_companyId_ledgerAccountId_fkey" FOREIGN KEY ("tenantId", "companyId", "ledgerAccountId") REFERENCES "LedgerAccount"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TreasuryAccount" ADD CONSTRAINT "TreasuryAccount_tenantId_companyId_branchId_fkey" FOREIGN KEY ("tenantId", "companyId", "branchId") REFERENCES "OrgBranch"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TreasuryMethod" ADD CONSTRAINT "TreasuryMethod_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TreasuryTransfer" ADD CONSTRAINT "TreasuryTransfer_tenantId_companyId_sourceId_fkey" FOREIGN KEY ("tenantId", "companyId", "sourceId") REFERENCES "TreasuryAccount"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TreasuryTransfer" ADD CONSTRAINT "TreasuryTransfer_tenantId_companyId_destinationId_fkey" FOREIGN KEY ("tenantId", "companyId", "destinationId") REFERENCES "TreasuryAccount"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TreasuryTransfer" ADD CONSTRAINT "TreasuryTransfer_tenantId_companyId_methodId_fkey" FOREIGN KEY ("tenantId", "companyId", "methodId") REFERENCES "TreasuryMethod"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TreasuryTransfer" ADD CONSTRAINT "TreasuryTransfer_tenantId_companyId_ledgerEntryId_fkey" FOREIGN KEY ("tenantId", "companyId", "ledgerEntryId") REFERENCES "LedgerEntry"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TreasuryTransfer" ADD CONSTRAINT "TreasuryTransfer_tenantId_companyId_reversesId_fkey" FOREIGN KEY ("tenantId", "companyId", "reversesId") REFERENCES "TreasuryTransfer"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "TreasuryTransfer" ADD CONSTRAINT treasury_transfer_values CHECK ("sourceId" <> "destinationId" AND "amount" > 0);
ALTER TABLE "TreasuryAccount" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "TreasuryAccount" FORCE ROW LEVEL SECURITY;
ALTER TABLE "TreasuryMethod" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "TreasuryMethod" FORCE ROW LEVEL SECURITY;
ALTER TABLE "TreasuryTransfer" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "TreasuryTransfer" FORCE ROW LEVEL SECURITY;
GRANT SELECT ON "TreasuryAccount","TreasuryMethod","TreasuryTransfer" TO erp_platform_organization;

CREATE FUNCTION treasury_scope(tenant_arg uuid,company_arg uuid,branch_arg uuid,action_arg text,discover_arg boolean)
RETURNS boolean LANGUAGE sql STABLE AS $scope$
  SELECT tenant_arg = org_tenant() AND company_arg = org_company()
    AND org_can(tenant_arg,'payments.view',company_arg,branch_arg,discover_arg)
    AND (action_arg = 'view' OR org_can(tenant_arg,'payments.' || action_arg,company_arg,branch_arg,discover_arg))
    AND org_feature_permitted(tenant_arg,'payments') AND org_feature_permitted(tenant_arg,'accounting')
$scope$;
CREATE POLICY treasury_account_read ON "TreasuryAccount" FOR SELECT TO erp_platform_organization
  USING (treasury_scope("tenantId","companyId","branchId",'view',false));
CREATE POLICY treasury_method_read ON "TreasuryMethod" FOR SELECT TO erp_platform_organization
  USING (treasury_scope("tenantId","companyId",NULL,'view',true));
CREATE POLICY treasury_transfer_read ON "TreasuryTransfer" FOR SELECT TO erp_platform_organization
  USING (
    EXISTS (SELECT 1 FROM "TreasuryAccount" a WHERE a."tenantId" = "TreasuryTransfer"."tenantId" AND a."companyId" = "TreasuryTransfer"."companyId" AND a."id" = "TreasuryTransfer"."sourceId")
    AND EXISTS (SELECT 1 FROM "TreasuryAccount" a WHERE a."tenantId" = "TreasuryTransfer"."tenantId" AND a."companyId" = "TreasuryTransfer"."companyId" AND a."id" = "TreasuryTransfer"."destinationId")
  );

CREATE FUNCTION treasury_available(tenant_arg uuid,company_arg uuid,ledger_arg uuid,day_arg date)
RETURNS numeric LANGUAGE sql STABLE AS $balance$
  WITH daily AS (
    SELECT greatest(e."date",day_arg) AS day,sum(l."baseDebit" - l."baseCredit") AS amount
      FROM "LedgerLine" l JOIN "LedgerEntry" e ON e."id" = l."entryId" AND e."status" = 'posted'
      WHERE l."tenantId" = tenant_arg AND l."companyId" = company_arg AND l."accountId" = ledger_arg
      GROUP BY greatest(e."date",day_arg)
    UNION ALL SELECT day_arg,0
  ), balances AS (
    SELECT sum(sum(amount)) OVER (ORDER BY day) AS value FROM daily GROUP BY day
  )
  SELECT coalesce(min(value),0) FROM balances
$balance$;

CREATE FUNCTION treasury_ledger_eligible(tenant_arg uuid,company_arg uuid,ledger_arg uuid) RETURNS boolean LANGUAGE sql STABLE AS $account$
  SELECT master_eligible_account(tenant_arg,company_arg,ledger_arg,'asset') AND NOT EXISTS (
    SELECT 1 FROM "LedgerPostingMap" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg
      AND "accountId" = ledger_arg AND "purpose" <> 'cash'
  ) AND NOT EXISTS (
    SELECT 1 FROM "TradeContact" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "receivableAccountId" = ledger_arg
  ) AND NOT EXISTS (
    SELECT 1 FROM "CatalogProduct" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "inventoryAccountId" = ledger_arg
  )
$account$;

CREATE FUNCTION treasury_create_account(tenant_arg uuid,company_arg uuid,branch_arg uuid,ledger_arg uuid,
  kind_arg "TreasuryAccountKind",code_arg text,name_arg text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $create$
DECLARE record_id uuid := gen_random_uuid();
BEGIN
  IF treasury_scope(tenant_arg,company_arg,branch_arg,'admin',false) IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Treasury account setup unavailable';
  END IF;
  PERFORM ledger_lock(company_arg);
  IF NOT treasury_ledger_eligible(tenant_arg,company_arg,ledger_arg) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Use an eligible, dedicated cash or bank ledger account';
  END IF;
  INSERT INTO "TreasuryAccount" ("id","tenantId","companyId","branchId","ledgerAccountId","kind","code","name","actorId")
    VALUES (record_id,tenant_arg,company_arg,branch_arg,ledger_arg,kind_arg,code_arg,name_arg,org_actor());
  RETURN record_id;
END
$create$;

CREATE FUNCTION treasury_create_method(tenant_arg uuid,company_arg uuid,kind_arg "TreasuryMethodKind",code_arg text,name_arg text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $method$
DECLARE record_id uuid := gen_random_uuid();
BEGIN
  IF treasury_scope(tenant_arg,company_arg,NULL,'admin',false) IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Payment method setup unavailable';
  END IF;
  INSERT INTO "TreasuryMethod" ("id","tenantId","companyId","kind","code","name","actorId")
    VALUES (record_id,tenant_arg,company_arg,kind_arg,code_arg,name_arg,org_actor());
  RETURN record_id;
END
$method$;

CREATE FUNCTION treasury_setup_options(tenant_arg uuid,company_arg uuid)
RETURNS TABLE(ledgers jsonb,journals jsonb) LANGUAGE sql STABLE SECURITY DEFINER AS $options$
  SELECT coalesce((SELECT jsonb_agg(jsonb_build_object('id',a."id",'code',a."code",'name',a."name") ORDER BY a."code")
    FROM "LedgerAccount" a WHERE a."tenantId" = tenant_arg AND a."companyId" = company_arg
      AND treasury_scope(tenant_arg,company_arg,NULL,'admin',false)
      AND treasury_ledger_eligible(tenant_arg,company_arg,a."id")
      AND NOT EXISTS (SELECT 1 FROM "TreasuryAccount" t WHERE t."tenantId" = tenant_arg AND t."companyId" = company_arg AND t."ledgerAccountId" = a."id")
  ),'[]'::jsonb),
  coalesce((SELECT jsonb_agg(jsonb_build_object('id',j."id",'code',j."code",'name',j."name",'kind',j."type") ORDER BY j."code")
    FROM "LedgerJournal" j WHERE j."tenantId" = tenant_arg AND j."companyId" = company_arg AND j."type" IN ('cash','bank')
      AND treasury_scope(tenant_arg,company_arg,NULL,'post',true)
  ),'[]'::jsonb)
$options$;

CREATE FUNCTION treasury_list_balances(tenant_arg uuid,company_arg uuid)
RETURNS TABLE(id uuid,balance text) LANGUAGE sql STABLE SECURITY DEFINER AS $list$
  SELECT a."id",coalesce((SELECT sum(l."baseDebit" - l."baseCredit") FROM "LedgerLine" l
    JOIN "LedgerEntry" e ON e."id" = l."entryId" AND e."status" = 'posted'
    WHERE l."tenantId" = tenant_arg AND l."companyId" = company_arg AND l."accountId" = a."ledgerAccountId"
  ),0)::text FROM "TreasuryAccount" a WHERE a."tenantId" = tenant_arg AND a."companyId" = company_arg
    AND treasury_scope(tenant_arg,company_arg,a."branchId",'view',false)
$list$;

CREATE FUNCTION treasury_transfer_immutable() RETURNS trigger LANGUAGE plpgsql AS $immutable$
BEGIN
  RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Posted treasury transfers are immutable';
END
$immutable$;
CREATE TRIGGER treasury_transfer_immutable BEFORE UPDATE OR DELETE ON "TreasuryTransfer"
  FOR EACH ROW EXECUTE FUNCTION treasury_transfer_immutable();

CREATE FUNCTION treasury_trusted_writer() RETURNS boolean LANGUAGE sql STABLE AS $trusted$
  SELECT current_user = (SELECT pg_get_userbyid(relowner) FROM pg_class WHERE oid = '"TreasuryTransfer"'::regclass)
$trusted$;

CREATE FUNCTION treasury_ledger_authorized(tenant_arg uuid,company_arg uuid,source_arg uuid,entry_arg uuid)
RETURNS boolean LANGUAGE sql STABLE AS $permit$
  SELECT treasury_trusted_writer() AND EXISTS (
    SELECT 1 FROM "TreasuryTransfer" t JOIN "TreasuryAccount" a ON a."id" = t."sourceId"
    JOIN "TreasuryAccount" b ON b."id" = t."destinationId"
    WHERE t."tenantId" = tenant_arg AND t."companyId" = company_arg AND t."id" = source_arg AND t."ledgerEntryId" = entry_arg
      AND treasury_scope(tenant_arg,company_arg,a."branchId",CASE WHEN t."reversesId" IS NULL THEN 'post' ELSE 'reverse' END,false)
      AND treasury_scope(tenant_arg,company_arg,b."branchId",CASE WHEN t."reversesId" IS NULL THEN 'post' ELSE 'reverse' END,false)
  )
$permit$;

CREATE FUNCTION treasury_ledger_source_guard() RETURNS trigger LANGUAGE plpgsql AS $guard$
BEGIN
  IF (NEW."sourceType" = 'treasuryTransfer' OR (TG_OP = 'UPDATE' AND OLD."sourceType" = 'treasuryTransfer')) AND NOT treasury_trusted_writer() THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Post this entry from Treasury';
  END IF;
  IF NEW."reversesId" IS NOT NULL AND NEW."sourceType" IS DISTINCT FROM 'treasuryTransfer'
    AND EXISTS (SELECT 1 FROM "LedgerEntry" WHERE "id" = NEW."reversesId" AND "sourceType" = 'treasuryTransfer') THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Reverse the transfer from Treasury';
  END IF;
  RETURN NEW;
END
$guard$;
CREATE TRIGGER ledger_treasury_source BEFORE INSERT OR UPDATE ON "LedgerEntry"
  FOR EACH ROW EXECUTE FUNCTION treasury_ledger_source_guard();

CREATE FUNCTION treasury_post_transfer(tenant_arg uuid,company_arg uuid,source_arg uuid,destination_arg uuid,method_arg uuid,journal_arg uuid,
  reverse_arg uuid,day_arg date,reference_arg text,amount_arg numeric,key_arg uuid,fingerprint_arg text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER AS $transfer$
DECLARE
  existing "TreasuryTransfer"%ROWTYPE;
  original "TreasuryTransfer"%ROWTYPE;
  source_record "TreasuryAccount"%ROWTYPE;
  destination_record "TreasuryAccount"%ROWTYPE;
  tender "TreasuryMethodKind";
  journal_kind "LedgerJournalType";
  currency_code text;
  permission text := CASE WHEN reverse_arg IS NULL THEN 'post' ELSE 'reverse' END;
  transfer_id uuid := gen_random_uuid();
  entry_id uuid := gen_random_uuid();
  transfer_number text;
BEGIN
  IF treasury_scope(tenant_arg,company_arg,NULL,permission,true) IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Treasury posting unavailable';
  END IF;
  PERFORM ledger_lock(company_arg);
  SELECT * INTO existing FROM "TreasuryTransfer" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "idempotencyKey" = key_arg;
  IF FOUND THEN
    IF existing."fingerprint" <> fingerprint_arg THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Transfer retry differs'; END IF;
    IF EXISTS (
      SELECT 1 FROM "TreasuryAccount" a WHERE a."tenantId" = tenant_arg AND a."companyId" = company_arg
        AND a."id" IN (existing."sourceId",existing."destinationId") AND treasury_scope(tenant_arg,company_arg,a."branchId",permission,false) IS NOT TRUE
    ) THEN RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Transfer unavailable'; END IF;
    RETURN existing."id";
  END IF;
  IF reverse_arg IS NOT NULL THEN
    SELECT * INTO original FROM "TreasuryTransfer" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "id" = reverse_arg;
    IF NOT FOUND THEN RETURN NULL; END IF;
    IF original."reversesId" IS NOT NULL OR day_arg < original."date" OR EXISTS (
      SELECT 1 FROM "TreasuryTransfer" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "reversesId" = reverse_arg
    ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Transfer cannot be reversed again'; END IF;
    source_arg := original."destinationId";
    destination_arg := original."sourceId";
    method_arg := original."methodId";
    amount_arg := original."amount";
    SELECT "journalId" INTO journal_arg FROM "LedgerEntry" WHERE "id" = original."ledgerEntryId";
  END IF;
  SELECT * INTO source_record FROM "TreasuryAccount" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "id" = source_arg;
  SELECT * INTO destination_record FROM "TreasuryAccount" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "id" = destination_arg;
  IF source_record."id" IS NULL OR destination_record."id" IS NULL
    OR treasury_scope(tenant_arg,company_arg,source_record."branchId",permission,false) IS NOT TRUE
    OR treasury_scope(tenant_arg,company_arg,destination_record."branchId",permission,false) IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Select available treasury accounts';
  END IF;
  SELECT "kind" INTO tender FROM "TreasuryMethod" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "id" = method_arg AND "active";
  SELECT "type" INTO journal_kind FROM "LedgerJournal" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "id" = journal_arg;
  SELECT "baseCurrency" INTO currency_code FROM "OrgCompany" WHERE "tenantId" = tenant_arg AND "id" = company_arg;
  IF source_arg = destination_arg OR amount_arg IS NULL OR amount_arg <= 0 OR round(amount_arg,4) <> amount_arg
    OR (reverse_arg IS NULL AND (
      tender IS NULL OR journal_kind::text IS DISTINCT FROM source_record."kind"::text OR NOT source_record."active" OR NOT destination_record."active"
      OR NOT treasury_ledger_eligible(tenant_arg,company_arg,source_record."ledgerAccountId")
      OR NOT treasury_ledger_eligible(tenant_arg,company_arg,destination_record."ledgerAccountId")
    )) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Transfer requires two eligible accounts, an amount, method and source journal'; END IF;
  PERFORM purchase_exchange(tenant_arg,company_arg,currency_code,day_arg);
  IF treasury_available(tenant_arg,company_arg,source_record."ledgerAccountId",day_arg) < amount_arg THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Treasury source has insufficient funds';
  END IF;
  transfer_number := document_number(tenant_arg,company_arg,CASE WHEN reverse_arg IS NULL THEN 'TR' ELSE 'TX' END,day_arg);
  INSERT INTO "LedgerEntry" ("id","tenantId","companyId","journalId","date","description","currency","baseCurrency","rate","rateDate",
    "rateSource","idempotencyKey","fingerprint","sourceType","sourceId","sourceEvent","reversesId")
  VALUES (entry_id,tenant_arg,company_arg,journal_arg,day_arg,transfer_number || ' / ' || reference_arg,currency_code,currency_code,1,
    coalesce((SELECT "rateDate" FROM "LedgerEntry" WHERE "id" = original."ledgerEntryId"),day_arg),
    'base',entry_id,fingerprint_arg,'treasuryTransfer',transfer_id,'posted',original."ledgerEntryId");
  IF reverse_arg IS NULL THEN
    INSERT INTO "LedgerLine" ("id","tenantId","companyId","entryId","accountId","position","debit","credit","baseDebit","baseCredit")
      VALUES (gen_random_uuid(),tenant_arg,company_arg,entry_id,destination_record."ledgerAccountId",1,amount_arg,0,amount_arg,0),
             (gen_random_uuid(),tenant_arg,company_arg,entry_id,source_record."ledgerAccountId",2,0,amount_arg,0,amount_arg);
  ELSE
    INSERT INTO "LedgerLine" ("id","tenantId","companyId","entryId","accountId","position","debit","credit","baseDebit","baseCredit")
      SELECT gen_random_uuid(),tenant_arg,company_arg,entry_id,"accountId","position","credit","debit","baseCredit","baseDebit"
      FROM "LedgerLine" WHERE "entryId" = original."ledgerEntryId";
  END IF;
  INSERT INTO "TreasuryTransfer" ("id","tenantId","companyId","sourceId","destinationId","methodId","ledgerEntryId","reversesId",
    "number","date","reference","currency","amount","idempotencyKey","fingerprint","actorId")
  VALUES (transfer_id,tenant_arg,company_arg,source_arg,destination_arg,method_arg,entry_id,reverse_arg,
    transfer_number,day_arg,reference_arg,currency_code,amount_arg,key_arg,fingerprint_arg,org_actor());
  UPDATE "LedgerEntry" SET "status" = 'posted',"postedById" = org_actor() WHERE "id" = entry_id;
  RETURN transfer_id;
END
$transfer$;

DO $scope$ DECLARE ns text := current_schema(); BEGIN
  EXECUTE format('ALTER FUNCTION treasury_scope(uuid,uuid,uuid,text,boolean) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION treasury_available(uuid,uuid,uuid,date) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION treasury_ledger_eligible(uuid,uuid,uuid) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION treasury_create_account(uuid,uuid,uuid,uuid,"TreasuryAccountKind",text,text) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION treasury_create_method(uuid,uuid,"TreasuryMethodKind",text,text) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION treasury_setup_options(uuid,uuid) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION treasury_list_balances(uuid,uuid) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION treasury_trusted_writer() SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION treasury_ledger_authorized(uuid,uuid,uuid,uuid) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION treasury_ledger_source_guard() SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION treasury_post_transfer(uuid,uuid,uuid,uuid,uuid,uuid,uuid,date,text,numeric,uuid,text) SET search_path TO pg_catalog, %I', ns);
END $scope$;
REVOKE ALL ON FUNCTION treasury_scope(uuid,uuid,uuid,text,boolean), treasury_available(uuid,uuid,uuid,date),
  treasury_ledger_eligible(uuid,uuid,uuid), treasury_create_account(uuid,uuid,uuid,uuid,"TreasuryAccountKind",text,text),
  treasury_create_method(uuid,uuid,"TreasuryMethodKind",text,text), treasury_setup_options(uuid,uuid), treasury_list_balances(uuid,uuid),
  treasury_transfer_immutable(), treasury_trusted_writer(), treasury_ledger_authorized(uuid,uuid,uuid,uuid), treasury_ledger_source_guard(),
  treasury_post_transfer(uuid,uuid,uuid,uuid,uuid,uuid,uuid,date,text,numeric,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION treasury_scope(uuid,uuid,uuid,text,boolean),
  treasury_create_account(uuid,uuid,uuid,uuid,"TreasuryAccountKind",text,text), treasury_create_method(uuid,uuid,"TreasuryMethodKind",text,text),
  treasury_setup_options(uuid,uuid), treasury_list_balances(uuid,uuid), treasury_trusted_writer(), treasury_ledger_authorized(uuid,uuid,uuid,uuid),
  treasury_post_transfer(uuid,uuid,uuid,uuid,uuid,uuid,uuid,date,text,numeric,uuid,text) TO erp_platform_organization;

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
DO $scope$ BEGIN EXECUTE format('ALTER FUNCTION ledger_post_guard() SET search_path TO pg_catalog, %I', current_schema()); END $scope$;

COMMIT;
