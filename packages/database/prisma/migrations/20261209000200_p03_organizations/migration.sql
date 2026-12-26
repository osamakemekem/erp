BEGIN;

-- CreateTable
CREATE TABLE "OrgTenant" (
    "id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "founderId" UUID NOT NULL,
    "onboardingKey" UUID NOT NULL,
    "fingerprint" CHAR(64) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrgTenant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrgMembership" (
    "tenantId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "owner" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrgMembership_pkey" PRIMARY KEY ("tenantId","actorId")
);

-- CreateTable
CREATE TABLE "OrgCompany" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "baseCurrency" CHAR(3) NOT NULL,
    "timeZone" VARCHAR(64) NOT NULL,
    "fiscalStartMonth" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrgCompany_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrgBranch" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrgBranch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrgSelection" (
    "actorId" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "branchId" UUID,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "OrgSelection_pkey" PRIMARY KEY ("actorId")
);

-- CreateIndex
CREATE UNIQUE INDEX "OrgTenant_founderId_onboardingKey_key" ON "OrgTenant"("founderId", "onboardingKey");

-- CreateIndex
CREATE INDEX "OrgMembership_actorId_idx" ON "OrgMembership"("actorId");

-- CreateIndex
CREATE UNIQUE INDEX "OrgCompany_tenantId_id_key" ON "OrgCompany"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "OrgCompany_tenantId_code_key" ON "OrgCompany"("tenantId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "OrgBranch_tenantId_companyId_id_key" ON "OrgBranch"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "OrgBranch_tenantId_companyId_code_key" ON "OrgBranch"("tenantId", "companyId", "code");

-- CreateIndex
CREATE INDEX "OrgSelection_tenantId_companyId_idx" ON "OrgSelection"("tenantId", "companyId");

-- AddForeignKey
ALTER TABLE "OrgTenant" ADD CONSTRAINT "OrgTenant_founderId_fkey" FOREIGN KEY ("founderId") REFERENCES "AuthIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrgMembership" ADD CONSTRAINT "OrgMembership_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "OrgTenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrgMembership" ADD CONSTRAINT "OrgMembership_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "AuthIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrgCompany" ADD CONSTRAINT "OrgCompany_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "OrgTenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrgBranch" ADD CONSTRAINT "OrgBranch_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrgSelection" ADD CONSTRAINT "OrgSelection_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "AuthIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrgSelection" ADD CONSTRAINT "OrgSelection_tenantId_actorId_fkey" FOREIGN KEY ("tenantId", "actorId") REFERENCES "OrgMembership"("tenantId", "actorId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrgSelection" ADD CONSTRAINT "OrgSelection_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrgSelection" ADD CONSTRAINT "OrgSelection_tenantId_companyId_branchId_fkey" FOREIGN KEY ("tenantId", "companyId", "branchId") REFERENCES "OrgBranch"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "OrgTenant" ADD CHECK (length(btrim("name")) BETWEEN 1 AND 120);
ALTER TABLE "OrgCompany" ADD CHECK (length(btrim("name")) BETWEEN 1 AND 120),
    ADD CHECK ("code" ~ '^[A-Z0-9][A-Z0-9_-]{0,19}$'),
    ADD CHECK ("baseCurrency" ~ '^[A-Z]{3}$'),
    ADD CHECK ("fiscalStartMonth" BETWEEN 1 AND 12);
ALTER TABLE "OrgBranch" ADD CHECK (length(btrim("name")) BETWEEN 1 AND 120),
    ADD CHECK ("code" ~ '^[A-Z0-9][A-Z0-9_-]{0,19}$');

DO $role$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_platform_organization') THEN
    CREATE ROLE erp_platform_organization NOLOGIN NOINHERIT NOBYPASSRLS;
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_roles WHERE rolname = 'erp_platform_organization'
    AND (rolsuper OR rolbypassrls OR rolcanlogin OR rolcreaterole OR rolcreatedb)
  ) THEN
    RAISE EXCEPTION 'Unsafe ERP organization role';
  END IF;
  EXECUTE format('GRANT USAGE ON SCHEMA %I TO erp_platform_organization', current_schema());
END
$role$;

CREATE FUNCTION org_actor() RETURNS uuid LANGUAGE sql STABLE
  AS $$ SELECT nullif(current_setting('erp.actor_id', true), '')::uuid $$;
CREATE FUNCTION org_tenant() RETURNS uuid LANGUAGE sql STABLE
  AS $$ SELECT nullif(current_setting('erp.tenant_id', true), '')::uuid $$;
CREATE FUNCTION org_company() RETURNS uuid LANGUAGE sql STABLE
  AS $$ SELECT nullif(current_setting('erp.company_id', true), '')::uuid $$;
CREATE FUNCTION org_bootstrap() RETURNS uuid LANGUAGE sql STABLE
  AS $$ SELECT nullif(current_setting('erp.bootstrap_id', true), '')::uuid $$;

ALTER TABLE "OrgTenant" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "OrgTenant" FORCE ROW LEVEL SECURITY;
ALTER TABLE "OrgMembership" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "OrgMembership" FORCE ROW LEVEL SECURITY;
ALTER TABLE "OrgCompany" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "OrgCompany" FORCE ROW LEVEL SECURITY;
ALTER TABLE "OrgBranch" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "OrgBranch" FORCE ROW LEVEL SECURITY;
ALTER TABLE "OrgSelection" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "OrgSelection" FORCE ROW LEVEL SECURITY;

GRANT SELECT, INSERT ON "OrgTenant", "OrgMembership" TO erp_platform_organization;
GRANT SELECT, INSERT, UPDATE ON "OrgCompany", "OrgBranch", "OrgSelection" TO erp_platform_organization;

CREATE POLICY org_membership_read ON "OrgMembership" FOR SELECT TO erp_platform_organization
  USING ("actorId" = org_actor());
CREATE POLICY org_tenant_read ON "OrgTenant" FOR SELECT TO erp_platform_organization
  USING (
    ("id" = org_bootstrap() AND "founderId" = org_actor())
    OR EXISTS (SELECT 1 FROM "OrgMembership" AS m WHERE m."tenantId" = "OrgTenant"."id" AND m."actorId" = org_actor())
  );
CREATE POLICY org_tenant_create ON "OrgTenant" FOR INSERT TO erp_platform_organization
  WITH CHECK ("id" = org_bootstrap() AND "founderId" = org_actor());
CREATE POLICY org_membership_create ON "OrgMembership" FOR INSERT TO erp_platform_organization
  WITH CHECK (
    "actorId" = org_actor() AND "tenantId" = org_bootstrap() AND "owner"
    AND EXISTS (SELECT 1 FROM "OrgTenant" AS t WHERE t."id" = "OrgMembership"."tenantId" AND t."founderId" = org_actor())
  );

CREATE POLICY org_company_read ON "OrgCompany" FOR SELECT TO erp_platform_organization
  USING (EXISTS (SELECT 1 FROM "OrgMembership" AS m WHERE m."tenantId" = "OrgCompany"."tenantId" AND m."actorId" = org_actor() AND m."owner"));
CREATE POLICY org_company_create ON "OrgCompany" FOR INSERT TO erp_platform_organization
  WITH CHECK (
    "tenantId" = org_tenant()
    AND EXISTS (SELECT 1 FROM "OrgMembership" AS m WHERE m."tenantId" = "OrgCompany"."tenantId" AND m."actorId" = org_actor() AND m."owner")
  );
CREATE POLICY org_company_update ON "OrgCompany" FOR UPDATE TO erp_platform_organization
  USING (
    "tenantId" = org_tenant() AND "id" = org_company()
    AND EXISTS (SELECT 1 FROM "OrgMembership" AS m WHERE m."tenantId" = "OrgCompany"."tenantId" AND m."actorId" = org_actor() AND m."owner")
  );
CREATE POLICY org_branch_scope ON "OrgBranch" TO erp_platform_organization
  USING (
    "tenantId" = org_tenant() AND "companyId" = org_company()
    AND EXISTS (SELECT 1 FROM "OrgMembership" AS m WHERE m."tenantId" = "OrgBranch"."tenantId" AND m."actorId" = org_actor() AND m."owner")
  );
CREATE POLICY org_selection_actor ON "OrgSelection" TO erp_platform_organization
  USING ("actorId" = org_actor());

COMMIT;
