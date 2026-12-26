BEGIN;

CREATE FUNCTION org_invite_candidate(invitation_digest text)
RETURNS TABLE (id uuid, "tenantId" uuid, email text, "roleId" uuid, "companyId" uuid, "branchId" uuid)
LANGUAGE sql SECURITY DEFINER AS $$
  SELECT i."id", i."tenantId", i."email"::text, i."roleId", i."companyId", i."branchId"
  FROM "OrgInvitation" i
  JOIN "OrgTenant" t ON t."id" = i."tenantId" AND t."platformStatus" = 'active'
  JOIN "OrgMembership" issuer ON issuer."tenantId" = i."tenantId" AND issuer."actorId" = i."inviterId"
  WHERE i."hash" = invitation_digest AND invitation_digest ~ '^[0-9a-f]{64}$'
    AND i."acceptedAt" IS NULL AND i."revokedAt" IS NULL AND i."expiresAt" > clock_timestamp()
    AND issuer."owner" AND issuer."revokedAt" IS NULL
  FOR UPDATE OF i
$$;

CREATE FUNCTION org_invite_finish()
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  UPDATE "OrgInvitation" i
  SET "acceptedAt" = clock_timestamp(), "capture" = ''
  WHERE i."id" = org_invite()
    AND org_invite_authorizes(i."tenantId", i."email", i."roleId", i."companyId", i."branchId")
    AND EXISTS (SELECT 1 FROM "OrgMembership" m
      WHERE m."tenantId" = i."tenantId" AND m."actorId" = org_actor() AND m."revokedAt" IS NULL)
    AND EXISTS (SELECT 1 FROM "OrgGrant" g
      WHERE g."tenantId" = i."tenantId" AND g."actorId" = org_actor() AND g."roleId" = i."roleId"
        AND g."companyId" IS NOT DISTINCT FROM i."companyId" AND g."branchId" IS NOT DISTINCT FROM i."branchId"
        AND g."revokedAt" IS NULL);
  RETURN FOUND;
END
$$;

DO $path$
DECLARE ns text := current_schema();
BEGIN
  EXECUTE format('ALTER FUNCTION org_invite_candidate(text) SET search_path TO pg_catalog, %I, pg_temp', ns);
  EXECUTE format('ALTER FUNCTION org_invite_finish() SET search_path TO pg_catalog, %I, pg_temp', ns);
END
$path$;

REVOKE ALL ON FUNCTION org_invite_candidate(text), org_invite_finish() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION org_invite_candidate(text), org_invite_finish() TO erp_platform_organization;

COMMIT;
