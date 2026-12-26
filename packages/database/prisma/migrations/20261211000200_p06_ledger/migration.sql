BEGIN;

-- CreateEnum
CREATE TYPE "LedgerAccountType" AS ENUM ('asset', 'liability', 'equity', 'revenue', 'expense');

-- CreateEnum
CREATE TYPE "LedgerJournalType" AS ENUM ('general', 'opening', 'sales', 'purchases', 'bank', 'cash');

-- CreateEnum
CREATE TYPE "LedgerEntryStatus" AS ENUM ('draft', 'posted');

-- CreateTable
CREATE TABLE "LedgerAccount" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "code" VARCHAR(24) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "type" "LedgerAccountType" NOT NULL,
    "postable" BOOLEAN NOT NULL DEFAULT true,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "parentId" UUID,

    CONSTRAINT "LedgerAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LedgerJournal" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "type" "LedgerJournalType" NOT NULL,
    "nextNumber" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "LedgerJournal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LedgerYear" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "start" DATE NOT NULL,
    "end" DATE NOT NULL,
    "closedAt" TIMESTAMPTZ(3),

    CONSTRAINT "LedgerYear_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LedgerPeriod" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "yearId" UUID NOT NULL,
    "start" DATE NOT NULL,
    "end" DATE NOT NULL,
    "closedAt" TIMESTAMPTZ(3),

    CONSTRAINT "LedgerPeriod_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LedgerRate" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "from" CHAR(3) NOT NULL,
    "to" CHAR(3) NOT NULL,
    "date" DATE NOT NULL,
    "rate" DECIMAL(20,10) NOT NULL,
    "source" VARCHAR(80) NOT NULL,

    CONSTRAINT "LedgerRate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LedgerTax" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "percent" DECIMAL(9,6) NOT NULL,
    "inclusive" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "LedgerTax_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LedgerEntry" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "journalId" UUID NOT NULL,
    "periodId" UUID,
    "date" DATE NOT NULL,
    "description" VARCHAR(250) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "baseCurrency" CHAR(3) NOT NULL,
    "rate" DECIMAL(20,10) NOT NULL,
    "rateDate" DATE NOT NULL,
    "rateSource" VARCHAR(80) NOT NULL,
    "status" "LedgerEntryStatus" NOT NULL DEFAULT 'draft',
    "number" VARCHAR(40),
    "idempotencyKey" UUID NOT NULL,
    "fingerprint" CHAR(64) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "postedAt" TIMESTAMPTZ(3),
    "postedById" UUID,
    "reversesId" UUID,

    CONSTRAINT "LedgerEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LedgerLine" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "entryId" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "debit" DECIMAL(20,4) NOT NULL,
    "credit" DECIMAL(20,4) NOT NULL,
    "baseDebit" DECIMAL(20,4) NOT NULL,
    "baseCredit" DECIMAL(20,4) NOT NULL,

    CONSTRAINT "LedgerLine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LedgerAccount_tenantId_companyId_id_key" ON "LedgerAccount"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "LedgerAccount_tenantId_companyId_code_key" ON "LedgerAccount"("tenantId", "companyId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "LedgerJournal_tenantId_companyId_id_key" ON "LedgerJournal"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "LedgerJournal_tenantId_companyId_code_key" ON "LedgerJournal"("tenantId", "companyId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "LedgerYear_tenantId_companyId_id_key" ON "LedgerYear"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "LedgerYear_tenantId_companyId_start_key" ON "LedgerYear"("tenantId", "companyId", "start");

-- CreateIndex
CREATE UNIQUE INDEX "LedgerPeriod_tenantId_companyId_id_key" ON "LedgerPeriod"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "LedgerPeriod_tenantId_companyId_start_key" ON "LedgerPeriod"("tenantId", "companyId", "start");

-- CreateIndex
CREATE UNIQUE INDEX "LedgerRate_tenantId_companyId_from_to_date_key" ON "LedgerRate"("tenantId", "companyId", "from", "to", "date");

-- CreateIndex
CREATE UNIQUE INDEX "LedgerTax_tenantId_companyId_code_key" ON "LedgerTax"("tenantId", "companyId", "code");

-- CreateIndex
CREATE INDEX "LedgerEntry_tenantId_companyId_status_date_idx" ON "LedgerEntry"("tenantId", "companyId", "status", "date");

-- CreateIndex
CREATE UNIQUE INDEX "LedgerEntry_tenantId_companyId_id_key" ON "LedgerEntry"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "LedgerEntry_tenantId_companyId_journalId_number_key" ON "LedgerEntry"("tenantId", "companyId", "journalId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "LedgerEntry_tenantId_companyId_idempotencyKey_key" ON "LedgerEntry"("tenantId", "companyId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "LedgerEntry_tenantId_companyId_reversesId_key" ON "LedgerEntry"("tenantId", "companyId", "reversesId");

-- CreateIndex
CREATE INDEX "LedgerLine_tenantId_companyId_accountId_idx" ON "LedgerLine"("tenantId", "companyId", "accountId");

-- CreateIndex
CREATE UNIQUE INDEX "LedgerLine_tenantId_companyId_entryId_position_key" ON "LedgerLine"("tenantId", "companyId", "entryId", "position");

-- AddForeignKey
ALTER TABLE "LedgerAccount" ADD CONSTRAINT "LedgerAccount_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerAccount" ADD CONSTRAINT "LedgerAccount_tenantId_companyId_parentId_fkey" FOREIGN KEY ("tenantId", "companyId", "parentId") REFERENCES "LedgerAccount"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerJournal" ADD CONSTRAINT "LedgerJournal_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerYear" ADD CONSTRAINT "LedgerYear_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerPeriod" ADD CONSTRAINT "LedgerPeriod_tenantId_companyId_yearId_fkey" FOREIGN KEY ("tenantId", "companyId", "yearId") REFERENCES "LedgerYear"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerRate" ADD CONSTRAINT "LedgerRate_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerTax" ADD CONSTRAINT "LedgerTax_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerEntry" ADD CONSTRAINT "LedgerEntry_tenantId_companyId_journalId_fkey" FOREIGN KEY ("tenantId", "companyId", "journalId") REFERENCES "LedgerJournal"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerEntry" ADD CONSTRAINT "LedgerEntry_tenantId_companyId_periodId_fkey" FOREIGN KEY ("tenantId", "companyId", "periodId") REFERENCES "LedgerPeriod"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerEntry" ADD CONSTRAINT "LedgerEntry_tenantId_companyId_reversesId_fkey" FOREIGN KEY ("tenantId", "companyId", "reversesId") REFERENCES "LedgerEntry"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerLine" ADD CONSTRAINT "LedgerLine_tenantId_companyId_entryId_fkey" FOREIGN KEY ("tenantId", "companyId", "entryId") REFERENCES "LedgerEntry"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerLine" ADD CONSTRAINT "LedgerLine_tenantId_companyId_accountId_fkey" FOREIGN KEY ("tenantId", "companyId", "accountId") REFERENCES "LedgerAccount"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "LedgerJournal" ADD CHECK ("nextNumber" > 0);
ALTER TABLE "LedgerYear" ADD CHECK ("start" <= "end");
ALTER TABLE "LedgerPeriod" ADD CHECK ("start" <= "end");
ALTER TABLE "LedgerRate" ADD CHECK ("rate" > 0 AND "from" <> "to");
ALTER TABLE "LedgerTax" ADD CHECK ("percent" BETWEEN 0 AND 100);
ALTER TABLE "LedgerEntry" ADD CHECK ("rate" > 0 AND "rateDate" <= "date"),
  ADD CHECK (("status" = 'posted' AND "number" IS NOT NULL AND "postedAt" IS NOT NULL AND "postedById" IS NOT NULL AND "periodId" IS NOT NULL)
    OR ("status" = 'draft' AND "number" IS NULL AND "postedAt" IS NULL AND "postedById" IS NULL AND "periodId" IS NULL));
ALTER TABLE "LedgerEntry" ADD FOREIGN KEY ("postedById") REFERENCES "AuthIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "LedgerLine" ADD CHECK ("position" BETWEEN 1 AND 500),
  ADD CHECK (("debit" > 0 AND "credit" = 0 AND "baseDebit" > 0 AND "baseCredit" = 0)
    OR ("credit" > 0 AND "debit" = 0 AND "baseCredit" > 0 AND "baseDebit" = 0));

CREATE FUNCTION ledger_scope(tenant_arg uuid, company_arg uuid, permission_arg text)
RETURNS boolean LANGUAGE sql STABLE
AS $$ SELECT tenant_arg = org_tenant() AND company_arg = org_company()
  AND org_can(tenant_arg, permission_arg, company_arg, NULL, false) $$;

ALTER TABLE "LedgerAccount" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "LedgerAccount" FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON "LedgerAccount" TO erp_platform_organization;
CREATE POLICY ledger_read ON "LedgerAccount" FOR SELECT TO erp_platform_organization
  USING (ledger_scope("tenantId", "companyId", 'accounting.view'));
CREATE POLICY ledger_insert ON "LedgerAccount" FOR INSERT TO erp_platform_organization
  WITH CHECK (ledger_scope("tenantId", "companyId", 'accounting.admin'));
CREATE POLICY ledger_update ON "LedgerAccount" FOR UPDATE TO erp_platform_organization
  USING (ledger_scope("tenantId", "companyId", 'accounting.admin'));

ALTER TABLE "LedgerJournal" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "LedgerJournal" FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON "LedgerJournal" TO erp_platform_organization;
CREATE POLICY ledger_read ON "LedgerJournal" FOR SELECT TO erp_platform_organization
  USING (ledger_scope("tenantId", "companyId", 'accounting.view'));
CREATE POLICY ledger_insert ON "LedgerJournal" FOR INSERT TO erp_platform_organization
  WITH CHECK (ledger_scope("tenantId", "companyId", 'accounting.admin'));
CREATE POLICY ledger_update ON "LedgerJournal" FOR UPDATE TO erp_platform_organization
  USING (ledger_scope("tenantId", "companyId", 'accounting.admin') OR ledger_scope("tenantId", "companyId", 'accounting.post') OR ledger_scope("tenantId", "companyId", 'accounting.reverse'));

ALTER TABLE "LedgerYear" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "LedgerYear" FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON "LedgerYear" TO erp_platform_organization;
CREATE POLICY ledger_read ON "LedgerYear" FOR SELECT TO erp_platform_organization
  USING (ledger_scope("tenantId", "companyId", 'accounting.view'));
CREATE POLICY ledger_insert ON "LedgerYear" FOR INSERT TO erp_platform_organization
  WITH CHECK (ledger_scope("tenantId", "companyId", 'accounting.admin'));
CREATE POLICY ledger_update ON "LedgerYear" FOR UPDATE TO erp_platform_organization
  USING (ledger_scope("tenantId", "companyId", 'accounting.admin'));

ALTER TABLE "LedgerPeriod" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "LedgerPeriod" FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON "LedgerPeriod" TO erp_platform_organization;
CREATE POLICY ledger_read ON "LedgerPeriod" FOR SELECT TO erp_platform_organization
  USING (ledger_scope("tenantId", "companyId", 'accounting.view'));
CREATE POLICY ledger_insert ON "LedgerPeriod" FOR INSERT TO erp_platform_organization
  WITH CHECK (ledger_scope("tenantId", "companyId", 'accounting.admin'));
CREATE POLICY ledger_update ON "LedgerPeriod" FOR UPDATE TO erp_platform_organization
  USING (ledger_scope("tenantId", "companyId", 'accounting.admin'));

ALTER TABLE "LedgerRate" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "LedgerRate" FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON "LedgerRate" TO erp_platform_organization;
CREATE POLICY ledger_read ON "LedgerRate" FOR SELECT TO erp_platform_organization
  USING (ledger_scope("tenantId", "companyId", 'accounting.view'));
CREATE POLICY ledger_insert ON "LedgerRate" FOR INSERT TO erp_platform_organization
  WITH CHECK (ledger_scope("tenantId", "companyId", 'accounting.admin'));
CREATE POLICY ledger_update ON "LedgerRate" FOR UPDATE TO erp_platform_organization
  USING (ledger_scope("tenantId", "companyId", 'accounting.admin'));

ALTER TABLE "LedgerTax" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "LedgerTax" FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON "LedgerTax" TO erp_platform_organization;
CREATE POLICY ledger_read ON "LedgerTax" FOR SELECT TO erp_platform_organization
  USING (ledger_scope("tenantId", "companyId", 'accounting.view'));
CREATE POLICY ledger_insert ON "LedgerTax" FOR INSERT TO erp_platform_organization
  WITH CHECK (ledger_scope("tenantId", "companyId", 'accounting.admin'));
CREATE POLICY ledger_update ON "LedgerTax" FOR UPDATE TO erp_platform_organization
  USING (ledger_scope("tenantId", "companyId", 'accounting.admin'));

ALTER TABLE "LedgerEntry" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "LedgerEntry" FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON "LedgerEntry" TO erp_platform_organization;
CREATE POLICY ledger_read ON "LedgerEntry" FOR SELECT TO erp_platform_organization
  USING (ledger_scope("tenantId", "companyId", 'accounting.view'));
CREATE POLICY ledger_insert ON "LedgerEntry" FOR INSERT TO erp_platform_organization
  WITH CHECK (ledger_scope("tenantId", "companyId", 'accounting.create') OR ledger_scope("tenantId", "companyId", 'accounting.reverse'));
CREATE POLICY ledger_update ON "LedgerEntry" FOR UPDATE TO erp_platform_organization
  USING (ledger_scope("tenantId", "companyId", 'accounting.update') OR ledger_scope("tenantId", "companyId", 'accounting.post') OR ledger_scope("tenantId", "companyId", 'accounting.reverse'));

ALTER TABLE "LedgerLine" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "LedgerLine" FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON "LedgerLine" TO erp_platform_organization;
CREATE POLICY ledger_read ON "LedgerLine" FOR SELECT TO erp_platform_organization
  USING (ledger_scope("tenantId", "companyId", 'accounting.view'));
CREATE POLICY ledger_insert ON "LedgerLine" FOR INSERT TO erp_platform_organization
  WITH CHECK (ledger_scope("tenantId", "companyId", 'accounting.create') OR ledger_scope("tenantId", "companyId", 'accounting.reverse') OR ledger_scope("tenantId", "companyId", 'accounting.update'));
CREATE POLICY ledger_update ON "LedgerLine" FOR UPDATE TO erp_platform_organization
  USING (ledger_scope("tenantId", "companyId", 'accounting.update'));

GRANT DELETE ON "LedgerLine" TO erp_platform_organization;
CREATE POLICY ledger_line_delete ON "LedgerLine" FOR DELETE TO erp_platform_organization
  USING (ledger_scope("tenantId", "companyId", 'accounting.update'));

CREATE FUNCTION ledger_lock(company_arg uuid) RETURNS void LANGUAGE sql
AS $$ SELECT pg_advisory_xact_lock(hashtextextended(company_arg::text, 27)) $$;

CREATE FUNCTION ledger_fiscal_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $guard$
BEGIN
  PERFORM ledger_lock(NEW."companyId");
  IF TG_OP = 'UPDATE' THEN
    IF (NEW."tenantId", NEW."companyId", NEW."id", NEW."start", NEW."end") IS DISTINCT FROM
       (OLD."tenantId", OLD."companyId", OLD."id", OLD."start", OLD."end") THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Fiscal dates are immutable';
    END IF;
    IF OLD."closedAt" IS NOT NULL AND NEW."closedAt" IS DISTINCT FROM OLD."closedAt" THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Fiscal closing is immutable';
    END IF;
  END IF;
  IF TG_TABLE_NAME = 'LedgerYear' THEN
    IF EXISTS (SELECT 1 FROM "LedgerYear" y WHERE y."tenantId" = NEW."tenantId"
      AND y."companyId" = NEW."companyId" AND y."id" <> NEW."id"
      AND y."start" <= NEW."end" AND y."end" >= NEW."start") THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Fiscal years overlap';
    END IF;
    IF NEW."closedAt" IS NOT NULL AND EXISTS (SELECT 1 FROM "LedgerPeriod" p
      WHERE p."tenantId" = NEW."tenantId" AND p."companyId" = NEW."companyId"
      AND p."yearId" = NEW."id" AND p."closedAt" IS NULL) THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Close all fiscal periods first';
    END IF;
  ELSE
    IF TG_OP = 'UPDATE' AND NEW."yearId" <> OLD."yearId" THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Fiscal year is immutable';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM "LedgerYear" y WHERE y."tenantId" = NEW."tenantId"
      AND y."companyId" = NEW."companyId" AND y."id" = NEW."yearId"
      AND y."start" <= NEW."start" AND y."end" >= NEW."end" AND y."closedAt" IS NULL)
      OR EXISTS (SELECT 1 FROM "LedgerPeriod" p WHERE p."tenantId" = NEW."tenantId"
      AND p."companyId" = NEW."companyId" AND p."id" <> NEW."id"
      AND p."start" <= NEW."end" AND p."end" >= NEW."start") THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Fiscal period is out of bounds or overlaps';
    END IF;
    IF NEW."closedAt" IS NOT NULL AND EXISTS (SELECT 1 FROM "LedgerEntry" e WHERE e."tenantId" = NEW."tenantId"
      AND e."companyId" = NEW."companyId" AND e."status" = 'draft' AND e."date" BETWEEN NEW."start" AND NEW."end") THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Period contains draft entries';
    END IF;
  END IF;
  RETURN NEW;
END
$guard$;

CREATE FUNCTION ledger_line_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $guard$
BEGIN
  PERFORM ledger_lock(CASE WHEN TG_OP = 'DELETE' THEN OLD."companyId" ELSE NEW."companyId" END);
  IF TG_OP = 'UPDATE' AND (OLD."tenantId", OLD."companyId", OLD."entryId") IS DISTINCT FROM
     (NEW."tenantId", NEW."companyId", NEW."entryId") THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Ledger line scope is immutable';
  END IF;
  IF EXISTS (SELECT 1 FROM "LedgerEntry" e
    WHERE e."id" = CASE WHEN TG_OP = 'DELETE' THEN OLD."entryId" ELSE NEW."entryId" END AND e."status" = 'posted') THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Posted ledger lines are immutable';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END
$guard$;

CREATE FUNCTION ledger_post_guard() RETURNS trigger LANGUAGE plpgsql AS $guard$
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
    OR NOT ledger_scope(NEW."tenantId", NEW."companyId", CASE WHEN NEW."reversesId" IS NULL THEN 'accounting.post' ELSE 'accounting.reverse' END) THEN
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

CREATE FUNCTION ledger_currency_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $guard$
BEGIN
  IF NEW."baseCurrency" IS DISTINCT FROM OLD."baseCurrency" THEN
    PERFORM ledger_lock(OLD."id");
    IF EXISTS (SELECT 1 FROM "LedgerEntry" e WHERE e."tenantId" = OLD."tenantId" AND e."companyId" = OLD."id") THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Base currency is fixed after ledger activity';
    END IF;
  END IF;
  RETURN NEW;
END
$guard$;

CREATE FUNCTION ledger_account_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $guard$
BEGIN
  PERFORM ledger_lock(OLD."companyId");
  IF (NEW."tenantId", NEW."companyId", NEW."id", NEW."parentId") IS DISTINCT FROM
     (OLD."tenantId", OLD."companyId", OLD."id", OLD."parentId") THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Ledger account identity and hierarchy are immutable';
  END IF;
  IF (NEW."type", NEW."postable", NEW."code") IS DISTINCT FROM (OLD."type", OLD."postable", OLD."code")
    AND EXISTS (SELECT 1 FROM "LedgerLine" l JOIN "LedgerEntry" e ON e."id" = l."entryId"
      WHERE l."accountId" = OLD."id" AND e."status" = 'posted') THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Posted account classification is immutable';
  END IF;
  RETURN NEW;
END
$guard$;

DO $scope$
DECLARE ns text := current_schema();
BEGIN
  EXECUTE format('ALTER FUNCTION ledger_fiscal_guard() SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION ledger_line_guard() SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION ledger_currency_guard() SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION ledger_account_guard() SET search_path TO pg_catalog, %I', ns);
END
$scope$;
REVOKE ALL ON FUNCTION ledger_fiscal_guard(), ledger_line_guard(), ledger_currency_guard(), ledger_account_guard() FROM PUBLIC;
CREATE TRIGGER ledger_year_guard BEFORE INSERT OR UPDATE ON "LedgerYear" FOR EACH ROW EXECUTE FUNCTION ledger_fiscal_guard();
CREATE TRIGGER ledger_period_guard BEFORE INSERT OR UPDATE ON "LedgerPeriod" FOR EACH ROW EXECUTE FUNCTION ledger_fiscal_guard();
CREATE TRIGGER ledger_line_guard BEFORE INSERT OR UPDATE OR DELETE ON "LedgerLine" FOR EACH ROW EXECUTE FUNCTION ledger_line_guard();
CREATE TRIGGER ledger_post_guard BEFORE INSERT OR UPDATE OR DELETE ON "LedgerEntry" FOR EACH ROW EXECUTE FUNCTION ledger_post_guard();
CREATE TRIGGER ledger_currency_guard BEFORE UPDATE OF "baseCurrency" ON "OrgCompany" FOR EACH ROW EXECUTE FUNCTION ledger_currency_guard();
CREATE TRIGGER ledger_account_guard BEFORE UPDATE ON "LedgerAccount" FOR EACH ROW EXECUTE FUNCTION ledger_account_guard();

COMMIT;
