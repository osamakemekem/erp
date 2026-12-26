BEGIN;

CREATE TYPE "TreasuryOpeningKind" AS ENUM ('receivable','payable');
CREATE TYPE "TreasuryOpeningStatus" AS ENUM ('draft','posted','cancelled');

CREATE TABLE "TreasuryOpeningBatch" (
  id uuid PRIMARY KEY,
  "tenantId" uuid NOT NULL,
  "companyId" uuid NOT NULL,
  "journalId" uuid NOT NULL,
  "clearingAccountId" uuid NOT NULL,
  "ledgerEntryId" uuid,
  currency char(3) NOT NULL,
  date date NOT NULL,
  reference varchar(120) NOT NULL,
  status "TreasuryOpeningStatus" NOT NULL DEFAULT 'draft',
  "idempotencyKey" uuid NOT NULL,
  fingerprint char(64) NOT NULL,
  "importedById" uuid NOT NULL REFERENCES "AuthIdentity"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "postedById" uuid REFERENCES "AuthIdentity"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "createdAt" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "postedAt" timestamptz(3),
  UNIQUE ("tenantId","companyId",id),
  UNIQUE ("tenantId","companyId","ledgerEntryId"),
  UNIQUE ("tenantId","companyId","idempotencyKey"),
  FOREIGN KEY ("tenantId","companyId") REFERENCES "OrgCompany"("tenantId",id) ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("tenantId","companyId","journalId") REFERENCES "LedgerJournal"("tenantId","companyId",id) ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("tenantId","companyId","clearingAccountId") REFERENCES "LedgerAccount"("tenantId","companyId",id) ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("tenantId","companyId","ledgerEntryId") REFERENCES "LedgerEntry"("tenantId","companyId",id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT treasury_opening_batch_state CHECK (
    (status = 'posted' AND num_nonnulls("ledgerEntryId","postedById","postedAt") = 3)
    OR (status <> 'posted' AND num_nonnulls("ledgerEntryId","postedById","postedAt") = 0)
  )
);
CREATE INDEX "TreasuryOpeningBatch_tenantId_companyId_date_idx" ON "TreasuryOpeningBatch"("tenantId","companyId",date);

CREATE TABLE "TreasuryOpeningItem" (
  id uuid PRIMARY KEY,
  "tenantId" uuid NOT NULL,
  "companyId" uuid NOT NULL,
  "batchId" uuid NOT NULL,
  "contactId" uuid NOT NULL,
  "controlAccountId" uuid NOT NULL,
  "contactCode" varchar(32) NOT NULL,
  "contactName" varchar(160) NOT NULL,
  kind "TreasuryOpeningKind" NOT NULL,
  "sourceNumber" varchar(100) NOT NULL,
  "sourceDate" date NOT NULL,
  "dueDate" date NOT NULL,
  amount numeric(20,4) NOT NULL,
  position integer NOT NULL,
  UNIQUE ("tenantId","companyId",id),
  UNIQUE ("tenantId","companyId","batchId",position),
  FOREIGN KEY ("tenantId","companyId","batchId") REFERENCES "TreasuryOpeningBatch"("tenantId","companyId",id) ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("tenantId","companyId","contactId") REFERENCES "TradeContact"("tenantId","companyId",id) ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("tenantId","companyId","controlAccountId") REFERENCES "LedgerAccount"("tenantId","companyId",id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT treasury_opening_item_values CHECK (amount <> 0 AND "dueDate" >= "sourceDate" AND position > 0)
);
CREATE INDEX treasury_opening_item_source_idx ON "TreasuryOpeningItem"("tenantId","companyId",kind,"contactId","sourceNumber");

ALTER TABLE "TreasuryAllocation" ADD COLUMN "openingItemId" uuid;
ALTER TABLE "TreasuryAllocation" ADD CONSTRAINT "TreasuryAllocation_tenantId_companyId_openingItemId_fkey"
  FOREIGN KEY ("tenantId","companyId","openingItemId") REFERENCES "TreasuryOpeningItem"("tenantId","companyId",id) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TreasuryAllocation" DROP CONSTRAINT treasury_allocation_values;
ALTER TABLE "TreasuryAllocation" ADD CONSTRAINT treasury_allocation_values
  CHECK (amount > 0 AND num_nonnulls("invoiceId","billId","openingItemId") = 1);
CREATE UNIQUE INDEX treasury_allocation_opening_item_key ON "TreasuryAllocation"("tenantId","companyId","settlementId","openingItemId");
CREATE INDEX treasury_allocation_opening_item_idx ON "TreasuryAllocation"("tenantId","companyId","openingItemId");

ALTER TABLE "TreasuryOpeningBatch" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "TreasuryOpeningBatch" FORCE ROW LEVEL SECURITY;
ALTER TABLE "TreasuryOpeningItem" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "TreasuryOpeningItem" FORCE ROW LEVEL SECURITY;
GRANT SELECT ON "TreasuryOpeningBatch","TreasuryOpeningItem" TO erp_platform_organization;
CREATE POLICY treasury_opening_read ON "TreasuryOpeningBatch" FOR SELECT TO erp_platform_organization
  USING (treasury_scope("tenantId","companyId",NULL,'view',false));
CREATE POLICY treasury_opening_item_read ON "TreasuryOpeningItem" FOR SELECT TO erp_platform_organization
  USING (treasury_scope("tenantId","companyId",NULL,'view',false));

CREATE FUNCTION treasury_opening_allowed(tenant_arg uuid, company_arg uuid, action_arg text)
RETURNS boolean LANGUAGE sql STABLE AS $scope$
  SELECT treasury_scope(tenant_arg,company_arg,NULL,'view',false) IS TRUE
    AND org_feature_permitted(tenant_arg,'accounting')
    AND ledger_scope(tenant_arg,company_arg,'accounting.view')
    AND ledger_scope(tenant_arg,company_arg,'accounting.' || action_arg)
$scope$;

CREATE FUNCTION treasury_opening_options(tenant_arg uuid, company_arg uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER AS $options$
  SELECT jsonb_build_object(
    'journals', coalesce((SELECT jsonb_agg(jsonb_build_object('id',id,'code',code,'name',name) ORDER BY code)
      FROM "LedgerJournal" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND type = 'opening'), '[]'::jsonb),
    'accounts', coalesce((SELECT jsonb_agg(jsonb_build_object('id',id,'code',code,'name',name) ORDER BY code)
      FROM "LedgerAccount" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND type = 'equity' AND active AND postable), '[]'::jsonb)
  ) WHERE treasury_opening_allowed(tenant_arg,company_arg,'create') IS TRUE
$options$;

CREATE FUNCTION treasury_opening_plan(tenant_arg uuid, company_arg uuid, journal_arg uuid, clearing_arg uuid, day_arg date, payload jsonb)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER AS $plan$
  WITH candidates AS (
    SELECT r.position, r.item->>'kind' AS kind, r.item->>'contactCode' AS code, r.item->>'sourceNumber' AS number,
      (r.item->>'sourceDate')::date AS source_date, (r.item->>'dueDate')::date AS due_date, (r.item->>'amount')::numeric AS amount
    FROM jsonb_array_elements(payload) WITH ORDINALITY AS r(item,position)
  ), resolved AS (
    SELECT i.*, c.id AS contact_id,c.name AS contact_name,
      CASE i.kind WHEN 'receivable' THEN coalesce(c."receivableAccountId",m."accountId")
        WHEN 'payable' THEN coalesce(c."payableAccountId",m."accountId") END AS control_id,
      count(*) OVER (PARTITION BY i.kind,i.code,lower(i.number)) > 1 AS duplicate
    FROM candidates i
    LEFT JOIN "TradeContact" c ON c."tenantId" = tenant_arg AND c."companyId" = company_arg AND c.code = i.code AND c.active
      AND CASE i.kind WHEN 'receivable' THEN c.customer WHEN 'payable' THEN c.supplier ELSE false END
    LEFT JOIN "LedgerPostingMap" m ON m."tenantId" = tenant_arg AND m."companyId" = company_arg
      AND m.purpose::text = CASE i.kind WHEN 'receivable' THEN 'receivables' WHEN 'payable' THEN 'payables' END
  ), reviewed AS (
    SELECT i.*, array_remove(ARRAY[
      CASE WHEN i.contact_id IS NULL THEN 'contactCode' END,
      CASE WHEN i.number IS NULL OR char_length(i.number) NOT BETWEEN 1 AND 100 OR i.number <> btrim(i.number) THEN 'sourceNumber' END,
      CASE WHEN i.source_date IS NULL OR i.source_date > day_arg THEN 'sourceDate' END,
      CASE WHEN i.due_date IS NULL OR i.due_date < i.source_date THEN 'dueDate' END,
      CASE WHEN i.amount IS NULL OR i.amount = 0 OR round(i.amount,4) <> i.amount OR abs(i.amount) >= 10000000000000000 THEN 'amount' END,
      CASE WHEN i.contact_id IS NOT NULL AND (i.control_id IS NULL OR i.control_id = clearing_arg OR
        NOT master_eligible_account(tenant_arg,company_arg,i.control_id,
          (CASE i.kind WHEN 'receivable' THEN 'asset' ELSE 'liability' END)::"LedgerAccountType")) THEN 'controlAccount' END
    ],NULL) AS fields,
    EXISTS (
      SELECT FROM "TreasuryOpeningItem" p JOIN "TreasuryOpeningBatch" b
        ON (b."tenantId",b."companyId",b.id) = (p."tenantId",p."companyId",p."batchId")
      WHERE p."tenantId" = tenant_arg AND p."companyId" = company_arg AND p.kind::text = i.kind
        AND p."contactId" = i.contact_id AND lower(p."sourceNumber") = lower(i.number) AND b.status = 'posted'
    ) AS booked
    FROM resolved i
  ), decisions AS (
    SELECT *, CASE WHEN duplicate THEN 'duplicate' WHEN booked THEN 'conflict'
      WHEN cardinality(fields) > 0 THEN 'invalid' ELSE 'ready' END AS status
    FROM reviewed
  )
  SELECT jsonb_build_object(
    'currency',c."baseCurrency",
    'problems',array_remove(ARRAY[
      CASE WHEN NOT EXISTS (SELECT FROM "LedgerJournal" j WHERE j."tenantId" = tenant_arg AND j."companyId" = company_arg
        AND j.id = journal_arg AND j.type = 'opening') THEN 'journal' END,
      CASE WHEN clearing_arg IS NULL OR NOT master_eligible_account(tenant_arg,company_arg,clearing_arg,'equity') THEN 'clearingAccount' END,
      CASE WHEN day_arg IS NULL OR day_arg > (CURRENT_TIMESTAMP AT TIME ZONE c."timeZone")::date OR NOT EXISTS (
        SELECT FROM "LedgerPeriod" p JOIN "LedgerYear" y ON y.id = p."yearId" AND y."tenantId" = p."tenantId" AND y."companyId" = p."companyId"
        WHERE p."tenantId" = tenant_arg AND p."companyId" = company_arg AND p."closedAt" IS NULL AND y."closedAt" IS NULL
          AND day_arg BETWEEN p."start" AND p."end") THEN 'period' END
    ],NULL),
    'receivables',coalesce((SELECT sum(amount) FROM decisions WHERE kind = 'receivable'),0)::numeric(24,4)::text,
    'payables',coalesce((SELECT sum(amount) FROM decisions WHERE kind = 'payable'),0)::numeric(24,4)::text,
    'rows',coalesce((SELECT jsonb_agg(jsonb_build_object(
      'kind',kind,'code',code,'sourceNumber',number,'sourceDate',source_date,'dueDate',due_date,'amount',amount::text,
      'name',contact_name,'contactId',contact_id,'controlAccountId',control_id,'status',status,'problems',fields
    ) ORDER BY position) FROM decisions),'[]'::jsonb)
  ) FROM "OrgCompany" c WHERE c."tenantId" = tenant_arg AND c.id = company_arg
    AND treasury_opening_allowed(tenant_arg,company_arg,'create') IS TRUE
$plan$;

CREATE FUNCTION treasury_stage_opening(tenant_arg uuid, company_arg uuid, journal_arg uuid, clearing_arg uuid, day_arg date,
  reference_arg text, key_arg uuid, fingerprint_arg text, payload jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $stage$
DECLARE prior "TreasuryOpeningBatch"%ROWTYPE; plan jsonb; batch_id uuid := gen_random_uuid();
BEGIN
  IF treasury_opening_allowed(tenant_arg,company_arg,'create') IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Opening items creation unavailable';
  END IF;
  PERFORM ledger_lock(company_arg);
  SELECT * INTO prior FROM "TreasuryOpeningBatch" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "idempotencyKey" = key_arg;
  IF FOUND THEN
    IF prior.fingerprint <> fingerprint_arg THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Opening item retry differs'; END IF;
    RETURN prior.id;
  END IF;
  IF payload IS NULL OR jsonb_array_length(payload) NOT BETWEEN 1 AND 250 THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Provide opening item rows';
  END IF;
  plan := treasury_opening_plan(tenant_arg,company_arg,journal_arg,clearing_arg,day_arg,payload);
  IF plan IS NULL OR plan->'problems' <> '[]'::jsonb OR EXISTS (
    SELECT FROM jsonb_array_elements(plan->'rows') row WHERE row->>'status' <> 'ready'
  ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Opening items require valid accounts, dates and unique source references'; END IF;
  INSERT INTO "TreasuryOpeningBatch" (id,"tenantId","companyId","journalId","clearingAccountId",currency,date,reference,"idempotencyKey",fingerprint,"importedById")
  VALUES (batch_id,tenant_arg,company_arg,journal_arg,clearing_arg,plan->>'currency',day_arg,reference_arg,key_arg,fingerprint_arg,org_actor());
  INSERT INTO "TreasuryOpeningItem" (id,"tenantId","companyId","batchId","contactId","controlAccountId","contactCode","contactName",kind,
    "sourceNumber","sourceDate","dueDate",amount,position)
  SELECT gen_random_uuid(),tenant_arg,company_arg,batch_id,(row->>'contactId')::uuid,(row->>'controlAccountId')::uuid,
    row->>'code',row->>'name',(row->>'kind')::"TreasuryOpeningKind",row->>'sourceNumber',(row->>'sourceDate')::date,
    (row->>'dueDate')::date,(row->>'amount')::numeric,position
  FROM jsonb_array_elements(plan->'rows') WITH ORDINALITY AS records(row,position);
  RETURN batch_id;
END
$stage$;

CREATE FUNCTION treasury_opening_gl_guard() RETURNS trigger LANGUAGE plpgsql AS $guard$
BEGIN
  IF (NEW."sourceType" = 'openingTrade' OR (TG_OP = 'UPDATE' AND OLD."sourceType" = 'openingTrade')) AND NOT treasury_trusted_writer() THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Opening trade ledger entry requires a trusted posting';
  END IF;
  IF NEW."reversesId" IS NOT NULL AND EXISTS (
    SELECT FROM "LedgerEntry" e WHERE e."tenantId" = NEW."tenantId" AND e."companyId" = NEW."companyId"
      AND e.id = NEW."reversesId" AND e."sourceType" = 'openingTrade'
  ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Opening trade balances are controlled by Treasury'; END IF;
  RETURN NEW;
END
$guard$;
CREATE TRIGGER treasury_opening_ledger_source BEFORE INSERT OR UPDATE ON "LedgerEntry"
  FOR EACH ROW EXECUTE FUNCTION treasury_opening_gl_guard();

CREATE FUNCTION treasury_finish_opening(tenant_arg uuid, company_arg uuid, batch_arg uuid, cancel_arg boolean)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $finish$
DECLARE batch_row "TreasuryOpeningBatch"%ROWTYPE; entry_id uuid := gen_random_uuid();
BEGIN
  IF treasury_opening_allowed(tenant_arg,company_arg,CASE WHEN cancel_arg THEN 'update' ELSE 'post' END) IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Opening item approval unavailable';
  END IF;
  PERFORM ledger_lock(company_arg);
  SELECT * INTO batch_row FROM "TreasuryOpeningBatch" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND id = batch_arg FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF batch_row.status::text = (CASE WHEN cancel_arg THEN 'cancelled' ELSE 'posted' END) THEN RETURN batch_arg; END IF;
  IF batch_row.status <> 'draft' THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Only opening drafts can change status'; END IF;
  IF cancel_arg THEN
    UPDATE "TreasuryOpeningBatch" SET status = 'cancelled' WHERE id = batch_arg;
    RETURN batch_arg;
  END IF;
  IF NOT EXISTS (SELECT FROM "LedgerJournal" j WHERE j."tenantId" = tenant_arg AND j."companyId" = company_arg
      AND j.id = batch_row."journalId" AND j.type = 'opening')
    OR NOT master_eligible_account(tenant_arg,company_arg,batch_row."clearingAccountId",'equity')
    OR NOT EXISTS (SELECT FROM "TreasuryOpeningItem" i WHERE i."tenantId" = tenant_arg AND i."companyId" = company_arg AND i."batchId" = batch_arg)
    OR EXISTS (
      SELECT FROM "TreasuryOpeningItem" i
      JOIN "TradeContact" c ON (c."tenantId",c."companyId",c.id) = (i."tenantId",i."companyId",i."contactId")
      LEFT JOIN "LedgerPostingMap" m ON m."tenantId" = i."tenantId" AND m."companyId" = i."companyId"
        AND m.purpose::text = CASE i.kind WHEN 'receivable' THEN 'receivables' ELSE 'payables' END
      WHERE i."tenantId" = tenant_arg AND i."companyId" = company_arg AND i."batchId" = batch_arg
        AND (NOT c.active OR NOT (CASE i.kind WHEN 'receivable' THEN c.customer ELSE c.supplier END)
          OR i."controlAccountId" IS DISTINCT FROM coalesce(CASE i.kind WHEN 'receivable' THEN c."receivableAccountId" ELSE c."payableAccountId" END,m."accountId")
          OR NOT master_eligible_account(tenant_arg,company_arg,i."controlAccountId",
            (CASE i.kind WHEN 'receivable' THEN 'asset' ELSE 'liability' END)::"LedgerAccountType")
          OR EXISTS (
            SELECT FROM "TreasuryOpeningItem" p JOIN "TreasuryOpeningBatch" b
              ON (b."tenantId",b."companyId",b.id) = (p."tenantId",p."companyId",p."batchId")
            WHERE p."tenantId" = tenant_arg AND p."companyId" = company_arg AND p.kind = i.kind
              AND p."contactId" = i."contactId" AND lower(p."sourceNumber") = lower(i."sourceNumber") AND b.status = 'posted'
          ))
    ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Opening item accounts, contacts or source references changed'; END IF;

  INSERT INTO "LedgerEntry" (id,"tenantId","companyId","journalId",date,description,currency,"baseCurrency",
    rate,"rateDate","rateSource","idempotencyKey",fingerprint,"sourceType","sourceId","sourceEvent")
  VALUES (entry_id,tenant_arg,company_arg,batch_row."journalId",batch_row.date,batch_row.reference,batch_row.currency,batch_row.currency,
    1,batch_row.date,'base',entry_id,batch_row.fingerprint,'openingTrade',batch_arg,'posted');
  INSERT INTO "LedgerLine" (id,"tenantId","companyId","entryId","accountId",position,debit,credit,"baseDebit","baseCredit")
  SELECT gen_random_uuid(),tenant_arg,company_arg,entry_id,lines.account_id,(i.position - 1) * 2 + lines.side,
    greatest(lines.amount,0),greatest(-lines.amount,0),greatest(lines.amount,0),greatest(-lines.amount,0)
  FROM "TreasuryOpeningItem" i
  CROSS JOIN LATERAL (SELECT CASE i.kind WHEN 'receivable' THEN i.amount ELSE -i.amount END AS amount) signed
  CROSS JOIN LATERAL (VALUES (i."controlAccountId",1,signed.amount),(batch_row."clearingAccountId",2,-signed.amount)) lines(account_id,side,amount)
  WHERE i."tenantId" = tenant_arg AND i."companyId" = company_arg AND i."batchId" = batch_arg;
  UPDATE "LedgerEntry" SET status = 'posted', "postedById" = org_actor() WHERE id = entry_id;
  UPDATE "TreasuryOpeningBatch" SET status = 'posted',"ledgerEntryId" = entry_id,"postedById" = org_actor(),"postedAt" = clock_timestamp() WHERE id = batch_arg;
  RETURN batch_arg;
END
$finish$;

DO $path$
DECLARE ns text := current_schema();
BEGIN
  EXECUTE format('ALTER FUNCTION treasury_opening_allowed(uuid,uuid,text) SET search_path TO pg_catalog, %I, pg_temp',ns);
  EXECUTE format('ALTER FUNCTION treasury_opening_options(uuid,uuid) SET search_path TO pg_catalog, %I, pg_temp',ns);
  EXECUTE format('ALTER FUNCTION treasury_opening_plan(uuid,uuid,uuid,uuid,date,jsonb) SET search_path TO pg_catalog, %I, pg_temp',ns);
  EXECUTE format('ALTER FUNCTION treasury_stage_opening(uuid,uuid,uuid,uuid,date,text,uuid,text,jsonb) SET search_path TO pg_catalog, %I, pg_temp',ns);
  EXECUTE format('ALTER FUNCTION treasury_opening_gl_guard() SET search_path TO pg_catalog, %I, pg_temp',ns);
  EXECUTE format('ALTER FUNCTION treasury_finish_opening(uuid,uuid,uuid,boolean) SET search_path TO pg_catalog, %I, pg_temp',ns);
END
$path$;
REVOKE ALL ON FUNCTION treasury_opening_allowed(uuid,uuid,text),treasury_opening_options(uuid,uuid),
  treasury_opening_plan(uuid,uuid,uuid,uuid,date,jsonb),treasury_stage_opening(uuid,uuid,uuid,uuid,date,text,uuid,text,jsonb),
  treasury_opening_gl_guard(),treasury_finish_opening(uuid,uuid,uuid,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION treasury_opening_allowed(uuid,uuid,text),treasury_opening_options(uuid,uuid),
  treasury_opening_plan(uuid,uuid,uuid,uuid,date,jsonb),treasury_stage_opening(uuid,uuid,uuid,uuid,date,text,uuid,text,jsonb),
  treasury_finish_opening(uuid,uuid,uuid,boolean) TO erp_platform_organization;

COMMIT;
