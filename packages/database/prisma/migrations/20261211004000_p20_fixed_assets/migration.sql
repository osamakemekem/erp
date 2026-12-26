BEGIN;

-- CreateEnum
CREATE TYPE "FixedAssetStatus" AS ENUM ('acquired', 'inService', 'disposed');

-- CreateEnum
CREATE TYPE "FixedAssetEventKind" AS ENUM ('acquisition', 'capitalization', 'depreciation', 'transfer', 'maintenance', 'disposal', 'sale', 'revaluation');

-- CreateTable
CREATE TABLE "FixedAssetCategory" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "code" VARCHAR(24) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "journalId" UUID NOT NULL,
    "assetAccountId" UUID NOT NULL,
    "accumulatedAccountId" UUID NOT NULL,
    "expenseAccountId" UUID NOT NULL,
    "resultAccountId" UUID NOT NULL,
    "reserveAccountId" UUID,
    "revaluationAccountId" UUID,

    CONSTRAINT "FixedAssetCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FixedAssetLocation" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "code" VARCHAR(24) NOT NULL,
    "name" VARCHAR(120) NOT NULL,

    CONSTRAINT "FixedAssetLocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FixedAsset" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "categoryId" UUID NOT NULL,
    "locationId" UUID NOT NULL,
    "code" VARCHAR(24) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "serial" VARCHAR(96),
    "status" "FixedAssetStatus" NOT NULL DEFAULT 'acquired',
    "acquisitionDate" DATE NOT NULL,
    "acquisitionCost" DECIMAL(20,4) NOT NULL,
    "residual" DECIMAL(20,4) NOT NULL,
    "usefulMonths" INTEGER NOT NULL,
    "inServiceOn" DATE,
    "serviceEndsOn" DATE,
    "depreciationStart" DATE,
    "depreciationBasis" DECIMAL(20,4) NOT NULL DEFAULT 0,
    "depreciatedThrough" DATE,
    "gross" DECIMAL(20,4) NOT NULL DEFAULT 0,
    "accumulated" DECIMAL(20,4) NOT NULL DEFAULT 0,
    "revaluationReserve" DECIMAL(20,4) NOT NULL DEFAULT 0,
    "revaluationLoss" DECIMAL(20,4) NOT NULL DEFAULT 0,
    "disposedOn" DATE,

    CONSTRAINT "FixedAsset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FixedAssetEvent" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "assetId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "batchId" UUID,
    "ledgerEntryId" UUID,
    "kind" "FixedAssetEventKind" NOT NULL,
    "date" DATE NOT NULL,
    "reference" VARCHAR(96) NOT NULL,
    "amount" DECIMAL(20,4) NOT NULL,
    "detail" JSONB NOT NULL,
    "idempotencyKey" UUID NOT NULL,
    "fingerprint" CHAR(64) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FixedAssetEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FixedAssetRevaluation" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "categoryId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "reference" VARCHAR(96) NOT NULL,
    "idempotencyKey" UUID NOT NULL,
    "fingerprint" CHAR(64) NOT NULL,

    CONSTRAINT "FixedAssetRevaluation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "FixedAssetCategory_tenantId_companyId_id_key" ON "FixedAssetCategory"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "FixedAssetCategory_tenantId_companyId_code_key" ON "FixedAssetCategory"("tenantId", "companyId", "code");

-- CreateIndex
CREATE INDEX "FixedAssetLocation_tenantId_companyId_branchId_idx" ON "FixedAssetLocation"("tenantId", "companyId", "branchId");

-- CreateIndex
CREATE UNIQUE INDEX "FixedAssetLocation_tenantId_companyId_id_key" ON "FixedAssetLocation"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "FixedAssetLocation_tenantId_companyId_code_key" ON "FixedAssetLocation"("tenantId", "companyId", "code");

-- CreateIndex
CREATE INDEX "FixedAsset_tenantId_companyId_categoryId_status_idx" ON "FixedAsset"("tenantId", "companyId", "categoryId", "status");

-- CreateIndex
CREATE INDEX "FixedAsset_tenantId_companyId_locationId_idx" ON "FixedAsset"("tenantId", "companyId", "locationId");

-- CreateIndex
CREATE UNIQUE INDEX "FixedAsset_tenantId_companyId_id_key" ON "FixedAsset"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "FixedAsset_tenantId_companyId_code_key" ON "FixedAsset"("tenantId", "companyId", "code");

-- CreateIndex
CREATE INDEX "FixedAssetEvent_tenantId_companyId_assetId_date_idx" ON "FixedAssetEvent"("tenantId", "companyId", "assetId", "date");

-- CreateIndex
CREATE INDEX "FixedAssetEvent_tenantId_companyId_batchId_idx" ON "FixedAssetEvent"("tenantId", "companyId", "batchId");

-- CreateIndex
CREATE UNIQUE INDEX "FixedAssetEvent_tenantId_companyId_id_key" ON "FixedAssetEvent"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "FixedAssetEvent_tenantId_companyId_idempotencyKey_key" ON "FixedAssetEvent"("tenantId", "companyId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "FixedAssetEvent_tenantId_companyId_ledgerEntryId_key" ON "FixedAssetEvent"("tenantId", "companyId", "ledgerEntryId");

-- CreateIndex
CREATE UNIQUE INDEX "FixedAssetRevaluation_tenantId_companyId_id_key" ON "FixedAssetRevaluation"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "FixedAssetRevaluation_tenantId_companyId_idempotencyKey_key" ON "FixedAssetRevaluation"("tenantId", "companyId", "idempotencyKey");

-- AddForeignKey
ALTER TABLE "FixedAssetCategory" ADD CONSTRAINT "FixedAssetCategory_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FixedAssetCategory" ADD CONSTRAINT "FixedAssetCategory_tenantId_companyId_journalId_fkey" FOREIGN KEY ("tenantId", "companyId", "journalId") REFERENCES "LedgerJournal"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FixedAssetCategory" ADD CONSTRAINT "FixedAssetCategory_tenantId_companyId_assetAccountId_fkey" FOREIGN KEY ("tenantId", "companyId", "assetAccountId") REFERENCES "LedgerAccount"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FixedAssetCategory" ADD CONSTRAINT "FixedAssetCategory_tenantId_companyId_accumulatedAccountId_fkey" FOREIGN KEY ("tenantId", "companyId", "accumulatedAccountId") REFERENCES "LedgerAccount"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FixedAssetCategory" ADD CONSTRAINT "FixedAssetCategory_tenantId_companyId_expenseAccountId_fkey" FOREIGN KEY ("tenantId", "companyId", "expenseAccountId") REFERENCES "LedgerAccount"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FixedAssetCategory" ADD CONSTRAINT "FixedAssetCategory_tenantId_companyId_resultAccountId_fkey" FOREIGN KEY ("tenantId", "companyId", "resultAccountId") REFERENCES "LedgerAccount"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FixedAssetCategory" ADD CONSTRAINT "FixedAssetCategory_tenantId_companyId_reserveAccountId_fkey" FOREIGN KEY ("tenantId", "companyId", "reserveAccountId") REFERENCES "LedgerAccount"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FixedAssetCategory" ADD CONSTRAINT "FixedAssetCategory_tenantId_companyId_revaluationAccountId_fkey" FOREIGN KEY ("tenantId", "companyId", "revaluationAccountId") REFERENCES "LedgerAccount"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FixedAssetLocation" ADD CONSTRAINT "FixedAssetLocation_tenantId_companyId_branchId_fkey" FOREIGN KEY ("tenantId", "companyId", "branchId") REFERENCES "OrgBranch"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FixedAsset" ADD CONSTRAINT "FixedAsset_tenantId_companyId_categoryId_fkey" FOREIGN KEY ("tenantId", "companyId", "categoryId") REFERENCES "FixedAssetCategory"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FixedAsset" ADD CONSTRAINT "FixedAsset_tenantId_companyId_locationId_fkey" FOREIGN KEY ("tenantId", "companyId", "locationId") REFERENCES "FixedAssetLocation"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FixedAssetEvent" ADD CONSTRAINT "FixedAssetEvent_tenantId_companyId_assetId_fkey" FOREIGN KEY ("tenantId", "companyId", "assetId") REFERENCES "FixedAsset"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FixedAssetEvent" ADD CONSTRAINT "FixedAssetEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "AuthIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FixedAssetEvent" ADD CONSTRAINT "FixedAssetEvent_tenantId_companyId_batchId_fkey" FOREIGN KEY ("tenantId", "companyId", "batchId") REFERENCES "FixedAssetRevaluation"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FixedAssetEvent" ADD CONSTRAINT "FixedAssetEvent_tenantId_companyId_ledgerEntryId_fkey" FOREIGN KEY ("tenantId", "companyId", "ledgerEntryId") REFERENCES "LedgerEntry"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FixedAssetRevaluation" ADD CONSTRAINT "FixedAssetRevaluation_tenantId_companyId_categoryId_fkey" FOREIGN KEY ("tenantId", "companyId", "categoryId") REFERENCES "FixedAssetCategory"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION fixed_asset_scope(tenant_arg uuid,company_arg uuid,branch_arg uuid,action_arg text,discover_arg boolean DEFAULT false)
RETURNS boolean LANGUAGE sql STABLE AS $asset$
  SELECT tenant_arg = org_tenant() AND company_arg = org_company()
    AND org_feature_permitted(tenant_arg,'fixed-assets')
    AND org_can(tenant_arg,'fixed-assets.view',company_arg,branch_arg,discover_arg)
    AND (action_arg = 'view' OR org_can(tenant_arg,'fixed-assets.' || action_arg,company_arg,branch_arg,discover_arg))
$asset$;

CREATE FUNCTION fixed_asset_location_scope(tenant_arg uuid,company_arg uuid,location_arg uuid,action_arg text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $asset$
  SELECT EXISTS (SELECT FROM "FixedAssetLocation" l WHERE l."tenantId" = tenant_arg AND l."companyId" = company_arg AND l.id = location_arg
    AND fixed_asset_scope(tenant_arg,company_arg,l."branchId",action_arg))
$asset$;

CREATE FUNCTION fixed_asset_record_scope(tenant_arg uuid,company_arg uuid,asset_arg uuid,action_arg text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $asset$
  SELECT EXISTS (SELECT FROM "FixedAsset" a WHERE a."tenantId" = tenant_arg AND a."companyId" = company_arg AND a.id = asset_arg
    AND fixed_asset_location_scope(tenant_arg,company_arg,a."locationId",action_arg))
$asset$;

ALTER TABLE "FixedAssetCategory" ADD CONSTRAINT fixed_asset_category_accounts CHECK (
  ("reserveAccountId" IS NULL) = ("revaluationAccountId" IS NULL)
);

ALTER TABLE "FixedAsset" ADD CONSTRAINT fixed_asset_value CHECK (
  "acquisitionCost" > 0 AND residual >= 0 AND "usefulMonths" BETWEEN 1 AND 600
  AND gross >= 0 AND accumulated BETWEEN 0 AND gross AND "depreciationBasis" >= 0
  AND "revaluationReserve" >= 0 AND "revaluationLoss" >= 0
);
ALTER TABLE "FixedAsset" ADD CONSTRAINT fixed_asset_lifecycle CHECK (
  (status = 'acquired' AND "inServiceOn" IS NULL AND "serviceEndsOn" IS NULL AND "depreciationStart" IS NULL
    AND "depreciatedThrough" IS NULL AND "disposedOn" IS NULL AND gross = 0 AND accumulated = 0 AND residual <= "acquisitionCost")
  OR (status IN ('inService','disposed') AND "inServiceOn" IS NOT NULL AND "serviceEndsOn" IS NOT NULL
    AND "depreciationStart" IS NOT NULL AND "depreciatedThrough" IS NOT NULL
    AND "inServiceOn" >= "acquisitionDate" AND "serviceEndsOn" > "inServiceOn"
    AND "depreciationStart" BETWEEN "inServiceOn" AND "serviceEndsOn"
    AND "depreciatedThrough" BETWEEN "depreciationStart" - 1 AND "serviceEndsOn" - 1
    AND ((status = 'inService' AND "disposedOn" IS NULL AND gross - accumulated >= residual)
      OR (status = 'disposed' AND "disposedOn" IS NOT NULL AND "disposedOn" >= "inServiceOn" AND gross = 0 AND accumulated = 0)))
);

CREATE FUNCTION fixed_asset_category_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $asset$
DECLARE
  a "LedgerAccount"%ROWTYPE;
  setting record;
BEGIN
  IF NOT EXISTS (SELECT FROM "LedgerJournal" j WHERE j."tenantId" = NEW."tenantId" AND j."companyId" = NEW."companyId"
    AND j.id = NEW."journalId" AND j.type = 'general') THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Asset categories need a general ledger journal';
  END IF;
  FOR setting IN SELECT * FROM (VALUES
    (NEW."assetAccountId",'asset'),(NEW."accumulatedAccountId",'asset'),(NEW."expenseAccountId",'expense'),
    (NEW."resultAccountId",'expense'),(NEW."reserveAccountId",'equity'),(NEW."revaluationAccountId",'expense')
  ) x(id,kind) WHERE x.id IS NOT NULL LOOP
    SELECT * INTO a FROM "LedgerAccount" WHERE "tenantId" = NEW."tenantId" AND "companyId" = NEW."companyId" AND id = setting.id;
    IF NOT FOUND OR NOT a.active OR NOT a.postable OR a.type::text <> setting.kind THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Select active posting accounts of the appropriate types';
    END IF;
  END LOOP;
  IF (SELECT count(DISTINCT account) FROM unnest(ARRAY[
    NEW."assetAccountId",NEW."accumulatedAccountId",NEW."expenseAccountId",NEW."resultAccountId",NEW."reserveAccountId",NEW."revaluationAccountId"
  ]) account) <> (CASE WHEN NEW."reserveAccountId" IS NULL THEN 4 ELSE 6 END) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Asset category accounts must be distinct';
  END IF;
  RETURN NEW;
END
$asset$;
CREATE TRIGGER fixed_asset_category_valid BEFORE INSERT ON "FixedAssetCategory" FOR EACH ROW EXECUTE FUNCTION fixed_asset_category_guard();

CREATE FUNCTION fixed_asset_event_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $asset$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."actorId" IS DISTINCT FROM org_actor() OR NEW."ledgerEntryId" IS NOT NULL THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Asset events must record the acting user and link entries after posting';
    END IF;
  ELSIF OLD."ledgerEntryId" IS NOT NULL OR NEW."ledgerEntryId" IS NULL OR
    to_jsonb(NEW) - 'ledgerEntryId' IS DISTINCT FROM to_jsonb(OLD) - 'ledgerEntryId' THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Asset activity is immutable';
  END IF;
  RETURN NEW;
END
$asset$;
CREATE TRIGGER fixed_asset_event_immutable BEFORE INSERT OR UPDATE ON "FixedAssetEvent" FOR EACH ROW EXECUTE FUNCTION fixed_asset_event_guard();

CREATE FUNCTION fixed_asset_ledger_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $asset$
BEGIN
  IF NEW."reversesId" IS NOT NULL AND EXISTS (SELECT FROM "LedgerEntry" e WHERE e.id = NEW."reversesId" AND e."sourceType" = 'fixedAsset') THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Fixed asset postings must be corrected through the asset register';
  END IF;
  IF NEW."sourceType" = 'fixedAsset' AND NOT EXISTS (
    SELECT FROM "FixedAssetEvent" e WHERE e."tenantId" = NEW."tenantId" AND e."companyId" = NEW."companyId"
      AND e.id = NEW."sourceId" AND e.date = NEW.date AND e."actorId" = org_actor() AND e."ledgerEntryId" IS NULL
      AND e.kind IN ('capitalization','depreciation','revaluation','disposal','sale')
      AND fixed_asset_record_scope(e."tenantId",e."companyId",e."assetId",'post')
  ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Fixed asset postings require their original event'; END IF;
  RETURN NEW;
END
$asset$;
CREATE TRIGGER fixed_asset_ledger_link BEFORE INSERT OR UPDATE ON "LedgerEntry" FOR EACH ROW EXECUTE FUNCTION fixed_asset_ledger_guard();

CREATE FUNCTION fixed_asset_event_link_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $asset$
BEGIN
  IF EXISTS (SELECT FROM "LedgerEntry" l LEFT JOIN "FixedAssetEvent" e
    ON e.id = NEW.id AND l.id = e."ledgerEntryId"
    WHERE l."tenantId" = NEW."tenantId" AND l."companyId" = NEW."companyId" AND l."sourceType" = 'fixedAsset'
      AND l."sourceId" = NEW.id AND (l.status <> 'posted' OR e.id IS NULL)) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'The fixed asset event and posted entry are linked in one transaction';
  END IF;
  RETURN NULL;
END
$asset$;
CREATE CONSTRAINT TRIGGER fixed_asset_event_ledger_required AFTER INSERT OR UPDATE ON "FixedAssetEvent"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION fixed_asset_event_link_guard();

ALTER TABLE "FixedAssetCategory" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "FixedAssetCategory" FORCE ROW LEVEL SECURITY;
ALTER TABLE "FixedAssetLocation" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "FixedAssetLocation" FORCE ROW LEVEL SECURITY;
ALTER TABLE "FixedAsset" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "FixedAsset" FORCE ROW LEVEL SECURITY;
ALTER TABLE "FixedAssetEvent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "FixedAssetEvent" FORCE ROW LEVEL SECURITY;
ALTER TABLE "FixedAssetRevaluation" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "FixedAssetRevaluation" FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT ON "FixedAssetCategory","FixedAssetLocation","FixedAssetRevaluation" TO erp_platform_organization;
GRANT SELECT,INSERT,UPDATE ON "FixedAsset","FixedAssetEvent" TO erp_platform_organization;
CREATE POLICY fixed_asset_category_read ON "FixedAssetCategory" FOR SELECT TO erp_platform_organization
  USING (fixed_asset_scope("tenantId","companyId",NULL,'view',true));
CREATE POLICY fixed_asset_category_add ON "FixedAssetCategory" FOR INSERT TO erp_platform_organization
  WITH CHECK (fixed_asset_scope("tenantId","companyId",NULL,'admin'));
CREATE POLICY fixed_asset_location_read ON "FixedAssetLocation" FOR SELECT TO erp_platform_organization
  USING (fixed_asset_scope("tenantId","companyId","branchId",'view'));
CREATE POLICY fixed_asset_location_add ON "FixedAssetLocation" FOR INSERT TO erp_platform_organization
  WITH CHECK (fixed_asset_scope("tenantId","companyId","branchId",'admin'));
CREATE POLICY fixed_asset_read ON "FixedAsset" FOR SELECT TO erp_platform_organization
  USING (fixed_asset_location_scope("tenantId","companyId","locationId",'view'));
CREATE POLICY fixed_asset_add ON "FixedAsset" FOR INSERT TO erp_platform_organization
  WITH CHECK (fixed_asset_location_scope("tenantId","companyId","locationId",'write'));
CREATE POLICY fixed_asset_edit ON "FixedAsset" FOR UPDATE TO erp_platform_organization
  USING (fixed_asset_location_scope("tenantId","companyId","locationId",'write') OR fixed_asset_location_scope("tenantId","companyId","locationId",'post'));
CREATE POLICY fixed_asset_event_read ON "FixedAssetEvent" FOR SELECT TO erp_platform_organization
  USING (fixed_asset_record_scope("tenantId","companyId","assetId",'view'));
CREATE POLICY fixed_asset_event_add ON "FixedAssetEvent" FOR INSERT TO erp_platform_organization
  WITH CHECK (fixed_asset_record_scope("tenantId","companyId","assetId",
    CASE WHEN kind IN ('acquisition','transfer','maintenance') THEN 'write' ELSE 'post' END));
CREATE POLICY fixed_asset_event_link ON "FixedAssetEvent" FOR UPDATE TO erp_platform_organization
  USING (fixed_asset_record_scope("tenantId","companyId","assetId",'post'));
CREATE POLICY fixed_asset_revaluation_read ON "FixedAssetRevaluation" FOR SELECT TO erp_platform_organization
  USING (fixed_asset_scope("tenantId","companyId",NULL,'post'));
CREATE POLICY fixed_asset_revaluation_add ON "FixedAssetRevaluation" FOR INSERT TO erp_platform_organization
  WITH CHECK (fixed_asset_scope("tenantId","companyId",NULL,'post'));

DO $scope$ DECLARE ns text := current_schema(); BEGIN
  EXECUTE format('ALTER FUNCTION fixed_asset_scope(uuid,uuid,uuid,text,boolean) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION fixed_asset_location_scope(uuid,uuid,uuid,text) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION fixed_asset_record_scope(uuid,uuid,uuid,text) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION fixed_asset_category_guard() SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION fixed_asset_event_guard() SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION fixed_asset_ledger_guard() SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION fixed_asset_event_link_guard() SET search_path TO pg_catalog, %I',ns);
END $scope$;
REVOKE ALL ON FUNCTION fixed_asset_scope(uuid,uuid,uuid,text,boolean),fixed_asset_location_scope(uuid,uuid,uuid,text),
  fixed_asset_record_scope(uuid,uuid,uuid,text),fixed_asset_category_guard(),fixed_asset_event_guard(),
  fixed_asset_ledger_guard(),fixed_asset_event_link_guard() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION fixed_asset_scope(uuid,uuid,uuid,text,boolean),fixed_asset_location_scope(uuid,uuid,uuid,text),
  fixed_asset_record_scope(uuid,uuid,uuid,text) TO erp_platform_organization;

INSERT INTO "OrgRole"(id,"tenantId",code,name,"nameArabic",permissions)
SELECT gen_random_uuid(),id,'fixed-asset-operator','Fixed Asset Operator','مسؤول سجل الأصول',
  ARRAY['workspace.read','fixed-assets.view','fixed-assets.write'] FROM "OrgTenant" ON CONFLICT ("tenantId",code) DO NOTHING;

COMMIT;
