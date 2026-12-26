BEGIN;

-- CreateEnum
CREATE TYPE "LedgerCashFlowClass" AS ENUM ('operating', 'investing', 'financing');

-- AlterTable
ALTER TABLE "LedgerAccount" ADD COLUMN     "cashFlowClass" "LedgerCashFlowClass",
ADD COLUMN     "groupId" UUID;

-- AlterTable
ALTER TABLE "LedgerLine" ADD COLUMN     "costCenterId" UUID;

-- CreateTable
CREATE TABLE "LedgerAccountGroup" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "type" "LedgerAccountType" NOT NULL,

    CONSTRAINT "LedgerAccountGroup_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LedgerCostCenter" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "name" VARCHAR(120) NOT NULL,

    CONSTRAINT "LedgerCostCenter_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LedgerBudget" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "ledgerAccountId" UUID NOT NULL,
    "costCenterId" UUID,
    "periodId" UUID NOT NULL,
    "amount" DECIMAL(20,4) NOT NULL,
    "updatedById" UUID NOT NULL,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LedgerBudget_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LedgerAccountGroup_tenantId_companyId_id_key" ON "LedgerAccountGroup"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "LedgerAccountGroup_tenantId_companyId_code_key" ON "LedgerAccountGroup"("tenantId", "companyId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "LedgerCostCenter_tenantId_companyId_id_key" ON "LedgerCostCenter"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "LedgerCostCenter_tenantId_companyId_code_key" ON "LedgerCostCenter"("tenantId", "companyId", "code");

-- CreateIndex
CREATE INDEX "LedgerBudget_tenantId_companyId_periodId_idx" ON "LedgerBudget"("tenantId", "companyId", "periodId");

-- CreateIndex
CREATE UNIQUE INDEX "LedgerBudget_scoped_period_account_center_key" ON "LedgerBudget"("tenantId", "companyId", "periodId", "ledgerAccountId", "costCenterId");

-- AddForeignKey
ALTER TABLE "LedgerAccount" ADD CONSTRAINT "LedgerAccount_tenantId_companyId_groupId_fkey" FOREIGN KEY ("tenantId", "companyId", "groupId") REFERENCES "LedgerAccountGroup"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerLine" ADD CONSTRAINT "LedgerLine_tenantId_companyId_costCenterId_fkey" FOREIGN KEY ("tenantId", "companyId", "costCenterId") REFERENCES "LedgerCostCenter"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerAccountGroup" ADD CONSTRAINT "LedgerAccountGroup_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerCostCenter" ADD CONSTRAINT "LedgerCostCenter_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerBudget" ADD CONSTRAINT "LedgerBudget_tenantId_companyId_ledgerAccountId_fkey" FOREIGN KEY ("tenantId", "companyId", "ledgerAccountId") REFERENCES "LedgerAccount"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerBudget" ADD CONSTRAINT "LedgerBudget_tenantId_companyId_costCenterId_fkey" FOREIGN KEY ("tenantId", "companyId", "costCenterId") REFERENCES "LedgerCostCenter"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerBudget" ADD CONSTRAINT "LedgerBudget_tenantId_companyId_periodId_fkey" FOREIGN KEY ("tenantId", "companyId", "periodId") REFERENCES "LedgerPeriod"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "LedgerBudget" ADD CONSTRAINT ledger_budget_positive CHECK ("amount" >= 0);
CREATE UNIQUE INDEX ledger_budget_companywide_key ON "LedgerBudget"("tenantId","companyId","periodId","ledgerAccountId") WHERE "costCenterId" IS NULL;

ALTER TABLE "LedgerAccountGroup" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "LedgerAccountGroup" FORCE ROW LEVEL SECURITY;
ALTER TABLE "LedgerCostCenter" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "LedgerCostCenter" FORCE ROW LEVEL SECURITY;
ALTER TABLE "LedgerBudget" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "LedgerBudget" FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT ON "LedgerAccountGroup","LedgerCostCenter" TO erp_platform_organization;
GRANT SELECT,INSERT,UPDATE ON "LedgerBudget" TO erp_platform_organization;
CREATE POLICY ledger_group_read ON "LedgerAccountGroup" FOR SELECT TO erp_platform_organization
  USING (ledger_scope("tenantId","companyId",'accounting.view'));
CREATE POLICY ledger_group_create ON "LedgerAccountGroup" FOR INSERT TO erp_platform_organization
  WITH CHECK (ledger_scope("tenantId","companyId",'accounting.admin'));
CREATE POLICY ledger_center_read ON "LedgerCostCenter" FOR SELECT TO erp_platform_organization
  USING (ledger_scope("tenantId","companyId",'accounting.view'));
CREATE POLICY ledger_center_create ON "LedgerCostCenter" FOR INSERT TO erp_platform_organization
  WITH CHECK (ledger_scope("tenantId","companyId",'accounting.admin'));
CREATE POLICY ledger_budget_read ON "LedgerBudget" FOR SELECT TO erp_platform_organization
  USING (ledger_scope("tenantId","companyId",'accounting.view'));
CREATE POLICY ledger_budget_insert ON "LedgerBudget" FOR INSERT TO erp_platform_organization
  WITH CHECK (ledger_scope("tenantId","companyId",'accounting.admin'));
CREATE POLICY ledger_budget_update ON "LedgerBudget" FOR UPDATE TO erp_platform_organization
  USING (ledger_scope("tenantId","companyId",'accounting.admin'))
  WITH CHECK (ledger_scope("tenantId","companyId",'accounting.admin'));

CREATE FUNCTION ledger_account_group_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $group$
BEGIN
  IF NEW."groupId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "LedgerAccountGroup" g
      WHERE g."tenantId" = NEW."tenantId" AND g."companyId" = NEW."companyId" AND g."id" = NEW."groupId" AND g."type" = NEW."type"
  ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Account group must match the account type'; END IF;
  RETURN NEW;
END
$group$;
CREATE TRIGGER ledger_account_group_check BEFORE INSERT OR UPDATE OF "groupId","type" ON "LedgerAccount"
  FOR EACH ROW EXECUTE FUNCTION ledger_account_group_guard();

CREATE FUNCTION ledger_budget_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $budget$
BEGIN
  PERFORM ledger_lock(NEW."companyId");
  IF TG_OP = 'UPDATE' AND (NEW."id",NEW."tenantId",NEW."companyId",NEW."periodId",NEW."ledgerAccountId",NEW."costCenterId") IS DISTINCT FROM
    (OLD."id",OLD."tenantId",OLD."companyId",OLD."periodId",OLD."ledgerAccountId",OLD."costCenterId") THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Budget dimensions are immutable';
  END IF;
  IF NEW."updatedById" IS DISTINCT FROM org_actor()
    OR NOT EXISTS (SELECT 1 FROM "LedgerPeriod" p JOIN "LedgerYear" y ON y."id" = p."yearId"
      WHERE p."tenantId" = NEW."tenantId" AND p."companyId" = NEW."companyId" AND p."id" = NEW."periodId"
        AND p."closedAt" IS NULL AND y."closedAt" IS NULL)
    OR NOT EXISTS (SELECT 1 FROM "LedgerAccount" a WHERE a."tenantId" = NEW."tenantId" AND a."companyId" = NEW."companyId"
        AND a."id" = NEW."ledgerAccountId" AND a."postable" AND a."active" AND a."type" IN ('expense','revenue')) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Use an active income or expense account and an open fiscal period';
  END IF;
  RETURN NEW;
END
$budget$;
CREATE TRIGGER ledger_budget_check BEFORE INSERT OR UPDATE ON "LedgerBudget" FOR EACH ROW EXECUTE FUNCTION ledger_budget_guard();

CREATE FUNCTION ledger_cash_flow(tenant_arg uuid,company_arg uuid,from_arg date,to_arg date) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER AS $cashflow$
  WITH cash_accounts AS (
    SELECT "ledgerAccountId" AS id FROM "TreasuryAccount" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg
    UNION SELECT "accountId" FROM "LedgerPostingMap" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "purpose" = 'cash'
  ), cash_entries AS (
    SELECT e."id",e."date",sum(l."baseDebit" - l."baseCredit") AS net
      FROM "LedgerEntry" e JOIN "LedgerLine" l ON l."entryId" = e."id" JOIN cash_accounts c ON c.id = l."accountId"
      WHERE e."tenantId" = tenant_arg AND e."companyId" = company_arg AND e."status" = 'posted' AND e."date" <= to_arg
      GROUP BY e."id",e."date"
  ), categories AS (
    SELECT coalesce(a."cashFlowClass"::text,'unclassified') AS category,sum(l."baseCredit" - l."baseDebit") AS value
    FROM cash_entries e JOIN "LedgerLine" l ON l."entryId" = e."id" JOIN "LedgerAccount" a ON a."id" = l."accountId"
    WHERE e."date" >= from_arg AND e.net <> 0 AND NOT EXISTS (SELECT 1 FROM cash_accounts c WHERE c.id = a."id")
    GROUP BY coalesce(a."cashFlowClass"::text,'unclassified')
  )
  SELECT jsonb_build_object(
    'opening',coalesce((SELECT sum(net) FROM cash_entries WHERE "date" < from_arg),0)::text,
    'closing',coalesce((SELECT sum(net) FROM cash_entries),0)::text,
    'net',coalesce((SELECT sum(net) FROM cash_entries WHERE "date" >= from_arg),0)::text,
    'operating',coalesce((SELECT value FROM categories WHERE category = 'operating'),0)::text,
    'investing',coalesce((SELECT value FROM categories WHERE category = 'investing'),0)::text,
    'financing',coalesce((SELECT value FROM categories WHERE category = 'financing'),0)::text,
    'unclassified',coalesce((SELECT value FROM categories WHERE category = 'unclassified'),0)::text
  ) WHERE ledger_scope(tenant_arg,company_arg,'accounting.view') IS TRUE
$cashflow$;

DO $scope$ DECLARE ns text := current_schema(); BEGIN
  EXECUTE format('ALTER FUNCTION ledger_account_group_guard() SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION ledger_budget_guard() SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION ledger_cash_flow(uuid,uuid,date,date) SET search_path TO pg_catalog, %I',ns);
END $scope$;
REVOKE ALL ON FUNCTION ledger_account_group_guard(),ledger_budget_guard(),ledger_cash_flow(uuid,uuid,date,date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ledger_cash_flow(uuid,uuid,date,date) TO erp_platform_organization;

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
      SELECT 1 FROM (SELECT "position", "accountId", "debit", "credit", "costCenterId" FROM "LedgerLine" WHERE "entryId" = NEW."reversesId") old_line
      FULL JOIN (SELECT "position", "accountId", "debit", "credit", "costCenterId" FROM "LedgerLine" WHERE "entryId" = NEW."id") new_line USING ("position")
      WHERE old_line."accountId" IS DISTINCT FROM new_line."accountId"
        OR old_line."costCenterId" IS DISTINCT FROM new_line."costCenterId"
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
DO $scope$ BEGIN EXECUTE format('ALTER FUNCTION ledger_post_guard() SET search_path TO pg_catalog, %I',current_schema()); END $scope$;

COMMIT;
