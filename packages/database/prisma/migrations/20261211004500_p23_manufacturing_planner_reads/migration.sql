BEGIN;

CREATE FUNCTION production_products(tenant_arg uuid,company_arg uuid,product_arg uuid DEFAULT NULL)
RETURNS TABLE(id uuid,sku text,name text,"unitId" uuid,unit jsonb)
LANGUAGE sql STABLE SECURITY DEFINER AS $production$
  SELECT p.id,p.sku::text,p.name::text,p."unitId",jsonb_build_object('code',u.code,'precision',u.precision)
  FROM "CatalogProduct" p JOIN "CatalogUnit" u ON u.id = p."unitId"
  WHERE p."tenantId" = tenant_arg AND p."companyId" = company_arg AND p.active AND p.kind = 'stockable' AND u.active
    AND (product_arg IS NULL OR p.id = product_arg) AND production_scope(tenant_arg,company_arg,NULL,'view',true)
  ORDER BY p.sku,p.id
$production$;

CREATE FUNCTION production_requirements(tenant_arg uuid,company_arg uuid,bom_arg uuid,target_arg numeric)
RETURNS TABLE("productId" uuid,required text)
LANGUAGE sql STABLE SECURITY DEFINER AS $production$
  SELECT l."productId",(ceil(l.quantity * target_arg / b."batchQuantity" * power(10::numeric,u.precision))
    /power(10::numeric,u.precision))::numeric(21,6)::text
  FROM "ProductionBom" b JOIN "ProductionBomLine" l ON l."bomId" = b.id AND l.kind = 'material'
  JOIN "CatalogProduct" p ON p.id = l."productId" AND p.active
  JOIN "CatalogUnit" u ON u.id = p."unitId" AND u.active
  WHERE b."tenantId" = tenant_arg AND b."companyId" = company_arg AND b.id = bom_arg AND b.status = 'active'
    AND production_bom_scope(tenant_arg,company_arg,bom_arg,'plan')
$production$;

CREATE FUNCTION production_material_plan(tenant_arg uuid,company_arg uuid,bom_arg uuid,profile_arg uuid,target_arg numeric)
RETURNS TABLE("productId" uuid,sku text,name text,depth integer,required text,available text,shortage text)
LANGUAGE sql STABLE SECURITY DEFINER AS $production$
  WITH RECURSIVE source AS (
    SELECT b.id,b."productId",b."batchQuantity",b."branchId",p."materialLocationId"
    FROM "ProductionBom" b JOIN "ProductionProfile" p ON p."tenantId" = b."tenantId" AND p."companyId" = b."companyId" AND p."branchId" = b."branchId"
    WHERE b."tenantId" = tenant_arg AND b."companyId" = company_arg AND b.id = bom_arg AND p.id = profile_arg AND b.status = 'active'
      AND production_scope(tenant_arg,company_arg,b."branchId",'view') AND org_feature_permitted(tenant_arg,'inventory')
  ), demand AS (
    SELECT l."productId", l.quantity * target_arg / b."batchQuantity" AS needed, 1 AS depth,
      ARRAY[b."productId",l."productId"] AS path FROM source b JOIN "ProductionBomLine" l ON l."bomId" = b.id AND l.kind = 'material'
    UNION ALL
    SELECT l."productId",l.quantity * d.needed / b."batchQuantity",d.depth + 1,d.path || l."productId"
    FROM demand d JOIN "ProductionBom" b ON b."productId" = d."productId" AND b."tenantId" = tenant_arg AND b."companyId" = company_arg AND b.status = 'active'
    JOIN source root ON root."branchId" = b."branchId"
    JOIN "ProductionBomLine" l ON l."bomId" = b.id AND l.kind = 'material' WHERE l."productId" <> ALL(d.path)
  ), totals AS (
    SELECT d."productId",min(d.depth) AS depth,sum(d.needed) AS needed FROM demand d GROUP BY d."productId"
  )
  SELECT p.id,p.sku::text,p.name::text,a.depth,q.required::numeric(21,6)::text,
    coalesce(s."onHand"-s.reserved,0)::numeric(21,6)::text,
    greatest(q.required-coalesce(s."onHand"-s.reserved,0),0)::numeric(21,6)::text
  FROM totals a JOIN "CatalogProduct" p ON p.id = a."productId" JOIN "CatalogUnit" u ON u.id = p."unitId"
  CROSS JOIN source root
  CROSS JOIN LATERAL (SELECT ceil(a.needed * power(10::numeric,u.precision))/power(10::numeric,u.precision) AS required) q
  LEFT JOIN "StockBalance" s ON s."tenantId" = tenant_arg AND s."companyId" = company_arg
    AND s."productId" = p.id AND s."locationId" = root."materialLocationId"
  ORDER BY a.depth,p.sku
$production$;

CREATE FUNCTION production_reservation_info(tenant_arg uuid,company_arg uuid,order_arg uuid)
RETURNS TABLE(id uuid,"materialId" uuid,"inventoryReservationId" uuid,"eventId" uuid,inventory jsonb)
LANGUAGE sql STABLE SECURITY DEFINER AS $production$
  SELECT r.id,r."materialId",r."inventoryReservationId",r."eventId",
    jsonb_build_object('id',s.id,'quantity',s.quantity::text,'consumed',s.consumed::text,'releasedAt',s."releasedAt")
  FROM "ProductionReservation" r JOIN "StockReservation" s ON s.id = r."inventoryReservationId"
  WHERE r."tenantId" = tenant_arg AND r."companyId" = company_arg AND r."orderId" = order_arg AND production_order_scope(tenant_arg,company_arg,order_arg,'view')
  ORDER BY r.id
$production$;

DO $scope$ DECLARE ns text := current_schema(); BEGIN
  EXECUTE format('ALTER FUNCTION production_products(uuid,uuid,uuid) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION production_requirements(uuid,uuid,uuid,numeric) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION production_material_plan(uuid,uuid,uuid,uuid,numeric) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION production_reservation_info(uuid,uuid,uuid) SET search_path TO pg_catalog, %I',ns);
END $scope$;
REVOKE ALL ON FUNCTION production_products(uuid,uuid,uuid),production_requirements(uuid,uuid,uuid,numeric),
  production_material_plan(uuid,uuid,uuid,uuid,numeric),production_reservation_info(uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION production_products(uuid,uuid,uuid),production_requirements(uuid,uuid,uuid,numeric),
  production_material_plan(uuid,uuid,uuid,uuid,numeric),production_reservation_info(uuid,uuid,uuid) TO erp_platform_organization;

COMMIT;
