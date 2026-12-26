BEGIN;

-- CreateEnum
CREATE TYPE "PlatformTenantStatus" AS ENUM ('active', 'suspended');

-- CreateEnum
CREATE TYPE "PlatformSupportStatus" AS ENUM ('open', 'in_progress', 'resolved', 'closed');

-- AlterTable
ALTER TABLE "OrgTenant" ADD COLUMN     "planId" UUID,
ADD COLUMN     "platformStatus" "PlatformTenantStatus" NOT NULL DEFAULT 'active';

-- CreateTable
CREATE TABLE "PlatformPlan" (
    "id" UUID NOT NULL,
    "code" VARCHAR(32) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "nameArabic" VARCHAR(120),
    "companyLimit" INTEGER NOT NULL,
    "branchLimit" INTEGER NOT NULL,
    "memberLimit" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "PlatformPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlatformFeature" (
    "code" VARCHAR(32) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "nameArabic" VARCHAR(120),
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "PlatformFeature_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "PlatformTenantFeature" (
    "tenantId" UUID NOT NULL,
    "featureCode" VARCHAR(32) NOT NULL,
    "enabled" BOOLEAN NOT NULL,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "PlatformTenantFeature_pkey" PRIMARY KEY ("tenantId","featureCode")
);

-- CreateTable
CREATE TABLE "PlatformSupportCase" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "openedById" UUID NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "notes" VARCHAR(2000) NOT NULL,
    "status" "PlatformSupportStatus" NOT NULL DEFAULT 'open',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "PlatformSupportCase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlatformConfig" (
    "id" INTEGER NOT NULL,
    "onboardingEnabled" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "PlatformConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlatformAudit" (
    "id" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "action" VARCHAR(64) NOT NULL,
    "subject" VARCHAR(64) NOT NULL,
    "metadata" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlatformAudit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PlatformPlan_code_key" ON "PlatformPlan"("code");

-- CreateIndex
CREATE INDEX "PlatformSupportCase_tenantId_status_idx" ON "PlatformSupportCase"("tenantId", "status");

-- CreateIndex
CREATE INDEX "PlatformAudit_createdAt_idx" ON "PlatformAudit"("createdAt");

-- AddForeignKey
ALTER TABLE "OrgTenant" ADD CONSTRAINT "OrgTenant_planId_fkey" FOREIGN KEY ("planId") REFERENCES "PlatformPlan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformTenantFeature" ADD CONSTRAINT "PlatformTenantFeature_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "OrgTenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformTenantFeature" ADD CONSTRAINT "PlatformTenantFeature_featureCode_fkey" FOREIGN KEY ("featureCode") REFERENCES "PlatformFeature"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformSupportCase" ADD CONSTRAINT "PlatformSupportCase_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "OrgTenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformSupportCase" ADD CONSTRAINT "PlatformSupportCase_openedById_fkey" FOREIGN KEY ("openedById") REFERENCES "AuthIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformAudit" ADD CONSTRAINT "PlatformAudit_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "AuthIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

INSERT INTO "PlatformConfig" ("id", "onboardingEnabled") VALUES (1, true);
ALTER TABLE "PlatformConfig" ADD CHECK ("id" = 1);
ALTER TABLE "PlatformPlan" ADD CHECK ("companyLimit" > 0 AND "branchLimit" > 0 AND "memberLimit" > 0);

DO $role$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_platform_operator') THEN
    CREATE ROLE erp_platform_operator NOLOGIN NOINHERIT NOBYPASSRLS;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_platform_operator'
    AND (rolsuper OR rolbypassrls OR rolcanlogin OR rolcreaterole OR rolcreatedb)) THEN
    RAISE EXCEPTION 'Unsafe ERP platform role';
  END IF;
  EXECUTE format('GRANT USAGE ON SCHEMA %I TO erp_platform_operator', current_schema());
END
$role$;

GRANT USAGE ON TYPE "PlatformTenantStatus", "PlatformSupportStatus" TO erp_platform_operator;
GRANT SELECT ("id", "name", "platformStatus", "planId", "createdAt") ON "OrgTenant" TO erp_platform_operator;
GRANT UPDATE ("platformStatus", "planId") ON "OrgTenant" TO erp_platform_operator;
GRANT SELECT ("id", "tenantId") ON "OrgCompany", "OrgBranch" TO erp_platform_operator;
GRANT SELECT ("actorId", "tenantId", "revokedAt") ON "OrgMembership" TO erp_platform_operator;
GRANT SELECT, INSERT, UPDATE ON "PlatformPlan", "PlatformFeature", "PlatformTenantFeature", "PlatformSupportCase" TO erp_platform_operator;
GRANT SELECT, UPDATE ON "PlatformConfig" TO erp_platform_operator;
GRANT SELECT, INSERT ON "PlatformAudit" TO erp_platform_operator;

CREATE POLICY platform_tenant_metadata ON "OrgTenant" FOR SELECT TO erp_platform_operator USING (true);
CREATE POLICY platform_tenant_lifecycle ON "OrgTenant" FOR UPDATE TO erp_platform_operator USING (true) WITH CHECK (true);
CREATE POLICY platform_company_counts ON "OrgCompany" FOR SELECT TO erp_platform_operator USING (true);
CREATE POLICY platform_branch_counts ON "OrgBranch" FOR SELECT TO erp_platform_operator USING (true);
CREATE POLICY platform_membership_counts ON "OrgMembership" FOR SELECT TO erp_platform_operator USING (true);

ALTER TABLE "PlatformPlan" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PlatformPlan" FORCE ROW LEVEL SECURITY;
CREATE POLICY platform_operator_access ON "PlatformPlan" TO erp_platform_operator USING (true) WITH CHECK (true);
ALTER TABLE "PlatformFeature" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PlatformFeature" FORCE ROW LEVEL SECURITY;
CREATE POLICY platform_operator_access ON "PlatformFeature" TO erp_platform_operator USING (true) WITH CHECK (true);
ALTER TABLE "PlatformTenantFeature" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PlatformTenantFeature" FORCE ROW LEVEL SECURITY;
CREATE POLICY platform_operator_access ON "PlatformTenantFeature" TO erp_platform_operator USING (true) WITH CHECK (true);
ALTER TABLE "PlatformSupportCase" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PlatformSupportCase" FORCE ROW LEVEL SECURITY;
CREATE POLICY platform_operator_access ON "PlatformSupportCase" TO erp_platform_operator USING (true) WITH CHECK (true);
ALTER TABLE "PlatformConfig" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PlatformConfig" FORCE ROW LEVEL SECURITY;
CREATE POLICY platform_operator_access ON "PlatformConfig" TO erp_platform_operator USING (true) WITH CHECK (true);
ALTER TABLE "PlatformAudit" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PlatformAudit" FORCE ROW LEVEL SECURITY;
CREATE POLICY platform_operator_access ON "PlatformAudit" TO erp_platform_operator USING (true) WITH CHECK (true);

CREATE OR REPLACE FUNCTION org_is_owner(tenant_arg uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
AS $$ SELECT EXISTS (SELECT 1 FROM "OrgMembership" m JOIN "OrgTenant" t ON t."id" = m."tenantId"
  WHERE m."tenantId" = tenant_arg AND t."platformStatus" = 'active'
  AND m."actorId" = org_actor() AND m."owner" AND m."revokedAt" IS NULL) $$;
CREATE OR REPLACE FUNCTION org_is_member(tenant_arg uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
AS $$ SELECT EXISTS (SELECT 1 FROM "OrgMembership" m JOIN "OrgTenant" t ON t."id" = m."tenantId"
  WHERE m."tenantId" = tenant_arg AND t."platformStatus" = 'active'
  AND m."actorId" = org_actor() AND m."revokedAt" IS NULL) $$;
CREATE OR REPLACE FUNCTION org_invite_authorizes(tenant_arg uuid, email_arg text, role_arg uuid, company_arg uuid, branch_arg uuid)
RETURNS boolean LANGUAGE sql VOLATILE SECURITY DEFINER
AS $$
 SELECT EXISTS (
   SELECT 1 FROM "OrgInvitation" i
   JOIN "OrgTenant" t ON t."id" = i."tenantId" AND t."platformStatus" = 'active'
   JOIN "AuthIdentity" a ON a."id" = org_actor()
   JOIN "OrgMembership" issuer ON issuer."tenantId" = i."tenantId" AND issuer."actorId" = i."inviterId"
   WHERE i."id" = org_invite() AND i."tenantId" = tenant_arg AND i."tenantId" = org_tenant()
   AND a."email" = i."email" AND a."realm" = 'company' AND a."verifiedAt" IS NOT NULL
   AND (email_arg IS NULL OR email_arg = i."email")
   AND (role_arg IS NULL OR (i."roleId" = role_arg AND i."companyId" IS NOT DISTINCT FROM company_arg AND i."branchId" IS NOT DISTINCT FROM branch_arg))
   AND i."acceptedAt" IS NULL AND i."revokedAt" IS NULL AND i."expiresAt" > clock_timestamp()
   AND issuer."owner" AND issuer."revokedAt" IS NULL
 )
$$;

CREATE FUNCTION platform_onboarding_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "PlatformConfig" WHERE "id" = 1 AND "onboardingEnabled") THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Organization onboarding is unavailable';
  END IF;
  RETURN NEW;
END
$$;

CREATE FUNCTION platform_usage_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
AS $$
DECLARE max_resource int; used_resource bigint;
BEGIN
  IF TG_TABLE_NAME = 'OrgMembership' THEN
    IF NEW."revokedAt" IS NOT NULL THEN RETURN NEW; END IF;
    IF TG_OP = 'UPDATE' AND OLD."revokedAt" IS NULL THEN RETURN NEW; END IF;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW."tenantId"::text, 9));
  IF TG_TABLE_NAME = 'OrgCompany' THEN
    SELECT p."companyLimit" INTO max_resource FROM "OrgTenant" t JOIN "PlatformPlan" p ON t."planId" = p."id" WHERE t."id" = NEW."tenantId";
    IF max_resource IS NULL THEN RETURN NEW; END IF;
    SELECT count(*) INTO used_resource FROM "OrgCompany" WHERE "tenantId" = NEW."tenantId";
  ELSIF TG_TABLE_NAME = 'OrgBranch' THEN
    SELECT p."branchLimit" INTO max_resource FROM "OrgTenant" t JOIN "PlatformPlan" p ON t."planId" = p."id" WHERE t."id" = NEW."tenantId";
    IF max_resource IS NULL THEN RETURN NEW; END IF;
    SELECT count(*) INTO used_resource FROM "OrgBranch" WHERE "tenantId" = NEW."tenantId";
  ELSE
    SELECT p."memberLimit" INTO max_resource FROM "OrgTenant" t JOIN "PlatformPlan" p ON t."planId" = p."id" WHERE t."id" = NEW."tenantId";
    IF max_resource IS NULL THEN RETURN NEW; END IF;
    IF TG_OP = 'INSERT' AND EXISTS (SELECT 1 FROM "OrgMembership"
      WHERE "tenantId" = NEW."tenantId" AND "actorId" = NEW."actorId" AND "revokedAt" IS NULL) THEN RETURN NEW; END IF;
    SELECT count(*) INTO used_resource FROM "OrgMembership" WHERE "tenantId" = NEW."tenantId" AND "revokedAt" IS NULL;
  END IF;
  IF used_resource >= max_resource THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Organization plan usage limit reached';
  END IF;
  RETURN NEW;
END
$$;

DO $path$
DECLARE ns text := current_schema();
BEGIN
  EXECUTE format('ALTER FUNCTION org_is_owner(uuid) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION org_is_member(uuid) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION org_invite_authorizes(uuid, text, uuid, uuid, uuid) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION platform_onboarding_guard() SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION platform_usage_guard() SET search_path TO pg_catalog, %I', ns);
END
$path$;

REVOKE ALL ON FUNCTION platform_onboarding_guard(), platform_usage_guard() FROM PUBLIC;
CREATE TRIGGER enforce_platform_onboarding BEFORE INSERT ON "OrgTenant" FOR EACH ROW EXECUTE FUNCTION platform_onboarding_guard();
CREATE TRIGGER enforce_company_usage BEFORE INSERT ON "OrgCompany" FOR EACH ROW EXECUTE FUNCTION platform_usage_guard();
CREATE TRIGGER enforce_branch_usage BEFORE INSERT ON "OrgBranch" FOR EACH ROW EXECUTE FUNCTION platform_usage_guard();
CREATE TRIGGER enforce_member_usage BEFORE INSERT OR UPDATE OF "revokedAt" ON "OrgMembership"
  FOR EACH ROW EXECUTE FUNCTION platform_usage_guard();

CREATE FUNCTION org_effective_features(tenant_arg uuid) RETURNS TABLE(feature_code text)
LANGUAGE sql STABLE SECURITY DEFINER
AS $$ SELECT f."code"::text FROM "PlatformTenantFeature" t
JOIN "PlatformFeature" f ON f."code" = t."featureCode" AND f."active"
WHERE t."tenantId" = tenant_arg AND t."enabled" AND org_is_member(tenant_arg)
ORDER BY f."code" $$;
DO $path$
BEGIN
  EXECUTE format('ALTER FUNCTION org_effective_features(uuid) SET search_path TO pg_catalog, %I', current_schema());
END
$path$;
REVOKE ALL ON FUNCTION org_effective_features(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION org_effective_features(uuid) TO erp_platform_organization;

COMMIT;
