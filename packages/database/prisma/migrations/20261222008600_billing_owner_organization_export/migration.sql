BEGIN;

CREATE FUNCTION billing_export_organizations() RETURNS TABLE(id uuid, name text)
LANGUAGE sql STABLE SECURITY DEFINER AS $organizations$
  SELECT t.id, t.name::text
  FROM "OrgMembership" m JOIN "OrgTenant" t ON t.id = m."tenantId"
  WHERE m."actorId" = org_actor() AND m."owner" AND m."revokedAt" IS NULL
  ORDER BY t.name, t.id
$organizations$;

CREATE FUNCTION billing_export_organization(tenant_arg uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER AS $export$
  SELECT jsonb_build_object('tenantId', t.id, 'tenantName', t.name, 'companies', COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'company', jsonb_build_object('id', c.id, 'tenantId', c."tenantId", 'name', c.name, 'code', c.code,
        'baseCurrency', c."baseCurrency", 'timeZone', c."timeZone", 'fiscalStartMonth', c."fiscalStartMonth"),
      'branches', COALESCE((
        SELECT jsonb_agg(jsonb_build_object('id', b.id, 'companyId', b."companyId", 'name', b.name, 'code', b.code)
          ORDER BY b.name, b.id)
        FROM "OrgBranch" b WHERE (b."tenantId", b."companyId") = (c."tenantId", c.id)
      ), '[]'::jsonb)
    ) ORDER BY c.name, c.id)
    FROM "OrgCompany" c WHERE c."tenantId" = t.id
  ), '[]'::jsonb))
  FROM "OrgTenant" t WHERE t.id = tenant_arg AND billing_is_owner(t.id)
$export$;

DO $path$
DECLARE ns text := current_schema();
BEGIN
  EXECUTE format('ALTER FUNCTION billing_export_organizations() SET search_path TO pg_catalog, %I, pg_temp', ns);
  EXECUTE format('ALTER FUNCTION billing_export_organization(uuid) SET search_path TO pg_catalog, %I, pg_temp', ns);
END
$path$;

REVOKE ALL ON FUNCTION billing_export_organizations(), billing_export_organization(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION billing_export_organizations(), billing_export_organization(uuid) TO erp_platform_organization;

COMMIT;
