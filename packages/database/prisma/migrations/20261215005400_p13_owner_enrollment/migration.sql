BEGIN;

CREATE FUNCTION billing_enrollment_organizations() RETURNS TABLE(id uuid,name text)
LANGUAGE sql STABLE SECURITY DEFINER AS $organizations$
  SELECT t.id,t.name::text FROM "OrgTenant" t
  WHERE t."platformStatus" = 'active' AND billing_is_owner(t.id)
    AND NOT EXISTS (SELECT 1 FROM "PlatformSubscription" s WHERE s."tenantId" = t.id)
  ORDER BY t.name,t.id
$organizations$;
DO $scope$ BEGIN
  EXECUTE format('ALTER FUNCTION billing_enrollment_organizations() SET search_path TO pg_catalog, %I',current_schema());
END $scope$;
REVOKE ALL ON FUNCTION billing_enrollment_organizations() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION billing_enrollment_organizations() TO erp_platform_organization;

COMMIT;
