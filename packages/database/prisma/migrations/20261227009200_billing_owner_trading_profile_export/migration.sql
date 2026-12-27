BEGIN;

CREATE OR REPLACE FUNCTION billing_export_organization(tenant_arg uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER AS $export$
  SELECT jsonb_build_object('tenantId', t.id, 'tenantName', t.name, 'companies', COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'company', jsonb_build_object('id', c.id, 'tenantId', c."tenantId", 'name', c.name, 'code', c.code,
        'baseCurrency', c."baseCurrency", 'timeZone', c."timeZone", 'fiscalStartMonth', c."fiscalStartMonth",
        'commercialRegistration', c."commercialRegistration", 'taxRegistration', c."taxRegistration",
        'addressStreet', c."addressStreet", 'addressDistrict', c."addressDistrict", 'addressCity', c."addressCity",
        'addressBuilding', c."addressBuilding", 'addressPostalCode', c."addressPostalCode",
        'addressAdditionalNumber', c."addressAdditionalNumber"),
      'branches', COALESCE((
        SELECT jsonb_agg(jsonb_build_object('id', b.id, 'companyId', b."companyId", 'name', b.name, 'code', b.code,
          'addressStreet', b."addressStreet", 'addressDistrict', b."addressDistrict", 'addressCity', b."addressCity",
          'addressBuilding', b."addressBuilding", 'addressPostalCode', b."addressPostalCode",
          'addressAdditionalNumber', b."addressAdditionalNumber") ORDER BY b.name, b.id)
        FROM "OrgBranch" b WHERE (b."tenantId", b."companyId") = (c."tenantId", c.id)
      ), '[]'::jsonb)
    ) ORDER BY c.name, c.id)
    FROM "OrgCompany" c WHERE c."tenantId" = t.id
  ), '[]'::jsonb))
  FROM "OrgTenant" t WHERE t.id = tenant_arg AND billing_is_owner(t.id)
$export$;

DO $scope$
BEGIN
  EXECUTE format('ALTER FUNCTION billing_export_organization(uuid) SET search_path TO pg_catalog, %I, pg_temp', current_schema());
END
$scope$;

COMMIT;
