BEGIN;

CREATE FUNCTION org_feature_permitted(tenant_arg uuid, feature_arg text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
AS $$
  SELECT org_is_member(tenant_arg) AND (
    NOT EXISTS (SELECT 1 FROM "PlatformFeature" f WHERE f."code" = feature_arg)
    OR EXISTS (SELECT 1 FROM "PlatformFeature" f JOIN "PlatformTenantFeature" t ON t."featureCode" = f."code"
      WHERE f."code" = feature_arg AND f."active" AND t."tenantId" = tenant_arg AND t."enabled")
  )
$$;
DO $scope$
BEGIN
  EXECUTE format('ALTER FUNCTION org_feature_permitted(uuid, text) SET search_path TO pg_catalog, %I', current_schema());
END
$scope$;
REVOKE ALL ON FUNCTION org_feature_permitted(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION org_feature_permitted(uuid, text) TO erp_platform_organization;
CREATE OR REPLACE FUNCTION ledger_scope(tenant_arg uuid, company_arg uuid, permission_arg text)
RETURNS boolean LANGUAGE sql STABLE
AS $$ SELECT tenant_arg = org_tenant() AND company_arg = org_company()
  AND org_can(tenant_arg, permission_arg, company_arg, NULL, false)
  AND org_feature_permitted(tenant_arg, 'accounting') $$;

COMMIT;
