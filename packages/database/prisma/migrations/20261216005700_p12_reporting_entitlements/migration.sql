BEGIN;

CREATE FUNCTION org_analytics_permitted(tenant_arg uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $access$
  SELECT org_is_member(tenant_arg)
    AND EXISTS (SELECT 1 FROM "PlatformFeature" WHERE code='analytics' AND active)
    AND coalesce((SELECT enabled FROM "PlatformTenantFeature" WHERE "tenantId"=tenant_arg AND "featureCode"='analytics'),true)
$access$;
DO $scope$ BEGIN
  EXECUTE format('ALTER FUNCTION org_analytics_permitted(uuid) SET search_path TO pg_catalog, %I',current_schema());
END $scope$;
REVOKE ALL ON FUNCTION org_analytics_permitted(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION org_analytics_permitted(uuid) TO erp_platform_organization;

ALTER POLICY analytics_owned_report ON "AnalyticsReport"
  USING ("actorId" = org_actor() AND "tenantId" = org_tenant() AND "companyId" = org_company()
    AND org_can("tenantId",'analytics.view',"companyId",NULL,true) AND org_analytics_permitted("tenantId"))
  WITH CHECK ("actorId" = org_actor() AND "tenantId" = org_tenant() AND "companyId" = org_company()
    AND org_can("tenantId",'analytics.view',"companyId",NULL,true) AND org_analytics_permitted("tenantId"));

COMMIT;
