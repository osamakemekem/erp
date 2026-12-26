BEGIN;

-- AlterTable
ALTER TABLE "OrgMembership" ADD COLUMN     "email" VARCHAR(254),
ADD COLUMN     "revokedAt" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "OrgRole" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "nameArabic" VARCHAR(120),
    "permissions" TEXT[] DEFAULT ARRAY[]::TEXT[],

    CONSTRAINT "OrgRole_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrgGrant" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "roleId" UUID NOT NULL,
    "companyId" UUID,
    "branchId" UUID,
    "scopeKey" VARCHAR(36) NOT NULL,
    "revokedAt" TIMESTAMPTZ(3),

    CONSTRAINT "OrgGrant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrgInvitation" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "roleId" UUID NOT NULL,
    "companyId" UUID,
    "branchId" UUID,
    "inviterId" UUID NOT NULL,
    "hash" CHAR(64) NOT NULL,
    "capture" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "acceptedAt" TIMESTAMPTZ(3),
    "revokedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrgInvitation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrgAccessAudit" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "action" VARCHAR(64) NOT NULL,
    "subjectId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrgAccessAudit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OrgRole_tenantId_id_key" ON "OrgRole"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "OrgRole_tenantId_code_key" ON "OrgRole"("tenantId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "OrgGrant_tenantId_actorId_roleId_scopeKey_key" ON "OrgGrant"("tenantId", "actorId", "roleId", "scopeKey");

-- CreateIndex
CREATE UNIQUE INDEX "OrgInvitation_hash_key" ON "OrgInvitation"("hash");

-- CreateIndex
CREATE INDEX "OrgInvitation_tenantId_email_idx" ON "OrgInvitation"("tenantId", "email");

-- CreateIndex
CREATE INDEX "OrgAccessAudit_tenantId_createdAt_idx" ON "OrgAccessAudit"("tenantId", "createdAt");

-- AddForeignKey
ALTER TABLE "OrgRole" ADD CONSTRAINT "OrgRole_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "OrgTenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrgGrant" ADD CONSTRAINT "OrgGrant_tenantId_actorId_fkey" FOREIGN KEY ("tenantId", "actorId") REFERENCES "OrgMembership"("tenantId", "actorId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrgGrant" ADD CONSTRAINT "OrgGrant_tenantId_roleId_fkey" FOREIGN KEY ("tenantId", "roleId") REFERENCES "OrgRole"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrgGrant" ADD CONSTRAINT "OrgGrant_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrgGrant" ADD CONSTRAINT "OrgGrant_tenantId_companyId_branchId_fkey" FOREIGN KEY ("tenantId", "companyId", "branchId") REFERENCES "OrgBranch"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrgInvitation" ADD CONSTRAINT "OrgInvitation_tenantId_roleId_fkey" FOREIGN KEY ("tenantId", "roleId") REFERENCES "OrgRole"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrgInvitation" ADD CONSTRAINT "OrgInvitation_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrgInvitation" ADD CONSTRAINT "OrgInvitation_tenantId_companyId_branchId_fkey" FOREIGN KEY ("tenantId", "companyId", "branchId") REFERENCES "OrgBranch"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrgAccessAudit" ADD CONSTRAINT "OrgAccessAudit_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "OrgTenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrgAccessAudit" ADD CONSTRAINT "OrgAccessAudit_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "AuthIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

UPDATE "OrgMembership" AS m SET "email" = a."email" FROM "AuthIdentity" AS a WHERE a."id" = m."actorId";
ALTER TABLE "OrgMembership" ALTER COLUMN "email" SET NOT NULL;

ALTER TABLE "OrgGrant" ADD CHECK ("branchId" IS NULL OR "companyId" IS NOT NULL),
  ADD CHECK ("scopeKey" = coalesce("branchId"::text, "companyId"::text, 'tenant'));
ALTER TABLE "OrgInvitation" ADD CHECK ("branchId" IS NULL OR "companyId" IS NOT NULL);

CREATE FUNCTION org_is_owner(tenant_arg uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
AS $$ SELECT EXISTS (SELECT 1 FROM "OrgMembership" m WHERE m."tenantId" = tenant_arg
  AND m."actorId" = org_actor() AND m."owner" AND m."revokedAt" IS NULL) $$;
CREATE FUNCTION org_is_member(tenant_arg uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
AS $$ SELECT EXISTS (SELECT 1 FROM "OrgMembership" m WHERE m."tenantId" = tenant_arg
  AND m."actorId" = org_actor() AND m."revokedAt" IS NULL) $$;
CREATE FUNCTION org_can(tenant_arg uuid, permission_arg text, company_arg uuid, branch_arg uuid, discover_arg boolean)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
AS $$
 SELECT org_is_owner(tenant_arg) OR (org_is_member(tenant_arg) AND EXISTS (
   SELECT 1 FROM "OrgGrant" g JOIN "OrgRole" r ON (r."tenantId", r."id") = (g."tenantId", g."roleId")
   WHERE g."tenantId" = tenant_arg AND g."actorId" = org_actor() AND g."revokedAt" IS NULL
     AND permission_arg = ANY(r."permissions")
     AND (g."companyId" IS NULL OR g."companyId" = company_arg)
     AND (g."branchId" IS NULL OR g."branchId" = branch_arg OR (discover_arg AND branch_arg IS NULL))
 ))
$$;
CREATE FUNCTION org_invite() RETURNS uuid LANGUAGE sql STABLE
AS $$ SELECT nullif(current_setting('erp.invite_id', true), '')::uuid $$;

CREATE FUNCTION org_invite_authorizes(tenant_arg uuid, email_arg text, role_arg uuid, company_arg uuid, branch_arg uuid)
RETURNS boolean LANGUAGE sql VOLATILE SECURITY DEFINER
AS $$
 SELECT EXISTS (
   SELECT 1 FROM "OrgInvitation" i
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

CREATE FUNCTION org_keep_owner() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
AS $$
BEGIN
  IF OLD."owner" AND OLD."revokedAt" IS NULL AND (NOT NEW."owner" OR NEW."revokedAt" IS NOT NULL) THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(OLD."tenantId"::text, 4));
    IF NOT EXISTS (SELECT 1 FROM "OrgMembership" m WHERE m."tenantId" = OLD."tenantId"
      AND m."actorId" <> OLD."actorId" AND m."owner" AND m."revokedAt" IS NULL) THEN
      RAISE EXCEPTION 'An organization must retain an active owner' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END
$$;

DO $path$
DECLARE ns text := current_schema();
BEGIN
  EXECUTE format('ALTER FUNCTION org_is_owner(uuid) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION org_is_member(uuid) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION org_can(uuid, text, uuid, uuid, boolean) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION org_invite_authorizes(uuid, text, uuid, uuid, uuid) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION org_keep_owner() SET search_path TO pg_catalog, %I', ns);
END
$path$;

REVOKE ALL ON FUNCTION org_is_owner(uuid), org_is_member(uuid), org_can(uuid, text, uuid, uuid, boolean),
  org_invite_authorizes(uuid, text, uuid, uuid, uuid), org_keep_owner() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION org_is_owner(uuid), org_is_member(uuid), org_can(uuid, text, uuid, uuid, boolean),
  org_invite_authorizes(uuid, text, uuid, uuid, uuid) TO erp_platform_organization;
CREATE TRIGGER org_keep_active_owner BEFORE UPDATE OF "owner", "revokedAt" ON "OrgMembership"
FOR EACH ROW EXECUTE FUNCTION org_keep_owner();

ALTER TABLE "OrgRole" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "OrgRole" FORCE ROW LEVEL SECURITY;
ALTER TABLE "OrgGrant" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "OrgGrant" FORCE ROW LEVEL SECURITY;
ALTER TABLE "OrgInvitation" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "OrgInvitation" FORCE ROW LEVEL SECURITY;
ALTER TABLE "OrgAccessAudit" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "OrgAccessAudit" FORCE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE ON "OrgRole", "OrgGrant", "OrgInvitation" TO erp_platform_organization;
GRANT SELECT, INSERT ON "OrgAccessAudit" TO erp_platform_organization;
GRANT UPDATE ("owner", "revokedAt") ON "OrgMembership" TO erp_platform_organization;

DROP POLICY org_membership_read ON "OrgMembership";
CREATE POLICY org_membership_read ON "OrgMembership" FOR SELECT TO erp_platform_organization
 USING ("actorId" = org_actor() OR ("tenantId" = org_tenant() AND org_is_owner("tenantId")));
CREATE POLICY org_membership_manage ON "OrgMembership" FOR UPDATE TO erp_platform_organization
 USING ("tenantId" = org_tenant() AND org_is_owner("tenantId"));
CREATE POLICY org_membership_accept_insert ON "OrgMembership" FOR INSERT TO erp_platform_organization
 WITH CHECK ("actorId" = org_actor() AND NOT "owner" AND "revokedAt" IS NULL
   AND org_invite_authorizes("tenantId", "email", NULL, NULL, NULL));
CREATE POLICY org_membership_accept_update ON "OrgMembership" FOR UPDATE TO erp_platform_organization
 USING ("actorId" = org_actor() AND NOT "owner" AND org_invite_authorizes("tenantId", "email", NULL, NULL, NULL))
 WITH CHECK ("actorId" = org_actor() AND NOT "owner" AND "revokedAt" IS NULL
   AND org_invite_authorizes("tenantId", "email", NULL, NULL, NULL));
DROP POLICY org_tenant_read ON "OrgTenant";
CREATE POLICY org_tenant_read ON "OrgTenant" FOR SELECT TO erp_platform_organization
 USING (("id" = org_bootstrap() AND "founderId" = org_actor()) OR org_is_member("id"));

DROP POLICY org_company_read ON "OrgCompany";
CREATE POLICY org_company_read ON "OrgCompany" FOR SELECT TO erp_platform_organization
 USING (org_can("tenantId", 'workspace.read', "id", NULL, true));
DROP POLICY org_company_create ON "OrgCompany";
CREATE POLICY org_company_create ON "OrgCompany" FOR INSERT TO erp_platform_organization
 WITH CHECK ("tenantId" = org_tenant() AND org_can("tenantId", 'company.manage', NULL, NULL, false));
DROP POLICY org_company_update ON "OrgCompany";
CREATE POLICY org_company_update ON "OrgCompany" FOR UPDATE TO erp_platform_organization
 USING ("tenantId" = org_tenant() AND "id" = org_company() AND org_can("tenantId", 'company.manage', "id", NULL, false));

DROP POLICY org_branch_scope ON "OrgBranch";
CREATE POLICY org_branch_read ON "OrgBranch" FOR SELECT TO erp_platform_organization
 USING ("tenantId" = org_tenant() AND "companyId" = org_company()
  AND org_can("tenantId", 'workspace.read', "companyId", "id", false));
CREATE POLICY org_branch_create ON "OrgBranch" FOR INSERT TO erp_platform_organization
 WITH CHECK ("tenantId" = org_tenant() AND "companyId" = org_company()
  AND org_can("tenantId", 'branch.manage', "companyId", NULL, false));
CREATE POLICY org_branch_update ON "OrgBranch" FOR UPDATE TO erp_platform_organization
 USING ("tenantId" = org_tenant() AND "companyId" = org_company()
  AND org_can("tenantId", 'branch.manage', "companyId", "id", false));

CREATE POLICY org_role_read ON "OrgRole" FOR SELECT TO erp_platform_organization
 USING (org_is_member("tenantId"));
CREATE POLICY org_role_manage ON "OrgRole" TO erp_platform_organization
 USING ("tenantId" = org_tenant() AND org_is_owner("tenantId"));
CREATE POLICY org_grant_read ON "OrgGrant" FOR SELECT TO erp_platform_organization
 USING ("actorId" = org_actor() OR ("tenantId" = org_tenant() AND org_is_owner("tenantId")));
CREATE POLICY org_grant_manage ON "OrgGrant" TO erp_platform_organization
 USING ("tenantId" = org_tenant() AND org_is_owner("tenantId"));
CREATE POLICY org_grant_accept ON "OrgGrant" FOR INSERT TO erp_platform_organization
 WITH CHECK ("actorId" = org_actor() AND "revokedAt" IS NULL
   AND org_invite_authorizes("tenantId", NULL, "roleId", "companyId", "branchId"));
CREATE POLICY org_grant_accept_update ON "OrgGrant" FOR UPDATE TO erp_platform_organization
 USING ("actorId" = org_actor() AND org_invite_authorizes("tenantId", NULL, "roleId", "companyId", "branchId"))
 WITH CHECK ("actorId" = org_actor() AND "revokedAt" IS NULL
   AND org_invite_authorizes("tenantId", NULL, "roleId", "companyId", "branchId"));
CREATE POLICY org_invite_manage ON "OrgInvitation" TO erp_platform_organization
 USING ("tenantId" = org_tenant() AND org_is_owner("tenantId"));
CREATE POLICY org_audit_read ON "OrgAccessAudit" FOR SELECT TO erp_platform_organization
 USING ("tenantId" = org_tenant() AND org_is_owner("tenantId"));
CREATE POLICY org_audit_write ON "OrgAccessAudit" FOR INSERT TO erp_platform_organization
 WITH CHECK ("tenantId" = org_tenant() AND "actorId" = org_actor() AND org_is_member("tenantId"));

INSERT INTO "OrgRole" ("id", "tenantId", "code", "name", "nameArabic", "permissions")
SELECT gen_random_uuid(), t."id", r.code, r.name, r.arabic, r.permissions
FROM "OrgTenant" t CROSS JOIN (VALUES
  ('company-admin', 'Company Admin', 'مدير الشركة', ARRAY['workspace.read', 'company.manage', 'branch.manage', 'organization.export', 'contacts.view', 'contacts.create', 'contacts.update', 'catalog.view', 'catalog.create', 'catalog.update', 'accounting.view', 'accounting.create', 'accounting.update', 'accounting.export', 'accounting.admin', 'inventory.view', 'inventory.create', 'inventory.update', 'inventory.approve', 'inventory.post', 'inventory.reverse', 'inventory.export', 'inventory.admin', 'purchases.view', 'purchases.create', 'purchases.update', 'purchases.approve', 'purchases.post', 'purchases.reverse', 'purchases.export', 'purchases.admin', 'sales.view', 'sales.create', 'sales.update', 'sales.approve', 'sales.post', 'sales.reverse', 'sales.export', 'sales.admin', 'payments.view', 'payments.create', 'payments.update', 'payments.export', 'payments.admin', 'analytics.view', 'analytics.export']::text[]),
  ('accountant', 'Accountant', 'محاسب', ARRAY['workspace.read', 'accounting.view', 'accounting.create', 'accounting.update', 'accounting.approve', 'accounting.post', 'accounting.reverse', 'accounting.export', 'payments.view', 'payments.create', 'payments.update', 'payments.approve', 'payments.post', 'payments.reverse', 'payments.export']::text[]),
  ('sales', 'Sales', 'المبيعات', ARRAY['workspace.read', 'contacts.view', 'catalog.view', 'inventory.view', 'sales.view', 'sales.create', 'sales.update']::text[]),
  ('purchases', 'Purchases', 'المشتريات', ARRAY['workspace.read', 'contacts.view', 'catalog.view', 'inventory.view', 'purchases.view', 'purchases.create', 'purchases.update']::text[]),
  ('warehouse', 'Warehouse', 'المستودعات', ARRAY['workspace.read', 'catalog.view', 'inventory.view', 'inventory.create', 'inventory.update']::text[]),
  ('read-only', 'Read-only', 'للقراءة فقط', ARRAY['workspace.read']::text[])
) AS r(code, name, arabic, permissions)
ON CONFLICT ("tenantId", "code") DO NOTHING;

COMMIT;
