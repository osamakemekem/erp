BEGIN;

CREATE FUNCTION stock_product_lookup(tenant_arg uuid, company_arg uuid, query_arg text, identifiers uuid[])
RETURNS TABLE(id uuid, sku varchar(40), name varchar(160), "unitId" uuid, units jsonb)
LANGUAGE sql STABLE SECURITY DEFINER AS $lookup$
  SELECT p."id", p."sku", p."name", p."unitId", coalesce((
    SELECT jsonb_agg(jsonb_build_object('id', u."id", 'code', u."code", 'name', u."name", 'precision', u."precision")
      ORDER BY (u."id" = p."unitId") DESC, u."code")
    FROM "CatalogUnit" u WHERE u."tenantId" = tenant_arg AND u."companyId" = company_arg AND u."active"
      AND (u."id" = p."unitId" OR EXISTS (SELECT 1 FROM "CatalogConversion" c WHERE c."productId" = p."id"
        AND c."unitId" = u."id" AND c."active"))
  ), '[]'::jsonb)
  FROM "CatalogProduct" p
  WHERE stock_scope(tenant_arg, company_arg, 'view') IS TRUE AND p."tenantId" = tenant_arg AND p."companyId" = company_arg
    AND p."kind" = 'stockable' AND ((cardinality(identifiers) > 0 AND p."id" = ANY(identifiers))
      OR (cardinality(identifiers) = 0 AND p."active" AND strpos(lower(p."sku" || ' ' || p."name"), lower(query_arg)) > 0)
      OR (cardinality(identifiers) = 0 AND p."active" AND query_arg = ''))
  ORDER BY p."sku", p."id" LIMIT 100
$lookup$;
DO $scope$
BEGIN
  EXECUTE format('ALTER FUNCTION stock_product_lookup(uuid,uuid,text,uuid[]) SET search_path TO pg_catalog, %I', current_schema());
END
$scope$;
REVOKE ALL ON FUNCTION stock_product_lookup(uuid,uuid,text,uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION stock_product_lookup(uuid,uuid,text,uuid[]) TO erp_platform_organization;

COMMIT;
