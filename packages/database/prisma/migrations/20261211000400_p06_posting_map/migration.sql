BEGIN;

-- CreateEnum
CREATE TYPE "LedgerPostingPurpose" AS ENUM ('receivables', 'payables', 'salesRevenue', 'stockAsset', 'goodsReceived', 'costOfSales', 'inputTax', 'outputTax', 'cash', 'roundingGain', 'roundingLoss');

-- AlterTable
ALTER TABLE "LedgerEntry" ADD COLUMN     "sourceEvent" VARCHAR(40),
ADD COLUMN     "sourceId" UUID,
ADD COLUMN     "sourceType" VARCHAR(40);

-- CreateTable
CREATE TABLE "LedgerPostingMap" (
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "purpose" "LedgerPostingPurpose" NOT NULL,
    "accountId" UUID NOT NULL,

    CONSTRAINT "LedgerPostingMap_pkey" PRIMARY KEY ("tenantId","companyId","purpose")
);

-- CreateIndex
CREATE UNIQUE INDEX "ledger_entry_source_event_key" ON "LedgerEntry"("tenantId", "companyId", "sourceType", "sourceId", "sourceEvent");

-- AddForeignKey
ALTER TABLE "LedgerPostingMap" ADD CONSTRAINT "LedgerPostingMap_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerPostingMap" ADD CONSTRAINT "LedgerPostingMap_tenantId_companyId_accountId_fkey" FOREIGN KEY ("tenantId", "companyId", "accountId") REFERENCES "LedgerAccount"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "LedgerEntry" ADD CHECK (
  ("sourceType" IS NULL AND "sourceId" IS NULL AND "sourceEvent" IS NULL)
  OR ("sourceType" IS NOT NULL AND "sourceId" IS NOT NULL AND "sourceEvent" IS NOT NULL)
);
ALTER TABLE "LedgerPostingMap" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "LedgerPostingMap" FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON "LedgerPostingMap" TO erp_platform_organization;
CREATE POLICY ledger_map_read ON "LedgerPostingMap" FOR SELECT TO erp_platform_organization
  USING (ledger_scope("tenantId", "companyId", 'accounting.view'));
CREATE POLICY ledger_map_write ON "LedgerPostingMap" TO erp_platform_organization
  USING (ledger_scope("tenantId", "companyId", 'accounting.admin'));

CREATE FUNCTION ledger_mapping_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $guard$
BEGIN
  PERFORM ledger_lock(NEW."companyId");
  IF NOT EXISTS (
    SELECT 1 FROM "LedgerAccount" a WHERE a."tenantId" = NEW."tenantId" AND a."companyId" = NEW."companyId"
    AND a."id" = NEW."accountId" AND a."active" AND a."postable"
    AND a."type"::text = CASE NEW."purpose"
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
    END
  ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Posting account does not match its configured purpose'; END IF;
  RETURN NEW;
END
$guard$;

CREATE FUNCTION ledger_mapped_account_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $guard$
BEGIN
  PERFORM ledger_lock(OLD."companyId");
  IF ((NOT NEW."active") OR (NOT NEW."postable") OR NEW."type" <> OLD."type")
    AND EXISTS (SELECT 1 FROM "LedgerPostingMap" m WHERE m."accountId" = OLD."id") THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Replace posting mappings before disabling the account';
  END IF;
  RETURN NEW;
END
$guard$;
DO $scope$
DECLARE ns text := current_schema();
BEGIN
  EXECUTE format('ALTER FUNCTION ledger_mapping_guard() SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION ledger_mapped_account_guard() SET search_path TO pg_catalog, %I', ns);
END
$scope$;
REVOKE ALL ON FUNCTION ledger_mapping_guard(), ledger_mapped_account_guard() FROM PUBLIC;
CREATE TRIGGER ledger_mapping_guard BEFORE INSERT OR UPDATE ON "LedgerPostingMap" FOR EACH ROW EXECUTE FUNCTION ledger_mapping_guard();
CREATE TRIGGER ledger_mapped_account_guard BEFORE UPDATE OF "active", "postable", "type" ON "LedgerAccount"
  FOR EACH ROW EXECUTE FUNCTION ledger_mapped_account_guard();

COMMIT;
