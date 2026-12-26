BEGIN;

CREATE FUNCTION ledger_opening_control_accounts(tenant_arg uuid, company_arg uuid)
RETURNS TABLE ("accountId" uuid) LANGUAGE sql STABLE SECURITY DEFINER AS $control$
  SELECT candidates."accountId"
  FROM (
    SELECT m."accountId" FROM "LedgerPostingMap" m
    WHERE m."tenantId" = tenant_arg AND m."companyId" = company_arg
      AND m.purpose IN ('receivables','payables','stockAsset','goodsReceived')
    UNION
    SELECT a.id FROM "TradeContact" c
    CROSS JOIN LATERAL (VALUES (c."receivableAccountId"), (c."payableAccountId")) AS a(id)
    WHERE c."tenantId" = tenant_arg AND c."companyId" = company_arg AND a.id IS NOT NULL
    UNION
    SELECT p."inventoryAccountId" FROM "CatalogProduct" p
    WHERE p."tenantId" = tenant_arg AND p."companyId" = company_arg AND p.kind = 'stockable' AND p."inventoryAccountId" IS NOT NULL
  ) candidates
  WHERE ledger_scope(tenant_arg,company_arg,'accounting.view') IS TRUE
    AND ledger_scope(tenant_arg,company_arg,'accounting.create') IS TRUE
    AND org_feature_permitted(tenant_arg,'accounting')
$control$;

DO $path$
BEGIN
  EXECUTE format('ALTER FUNCTION ledger_opening_control_accounts(uuid,uuid) SET search_path TO pg_catalog, %I, pg_temp', current_schema());
END
$path$;
REVOKE ALL ON FUNCTION ledger_opening_control_accounts(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ledger_opening_control_accounts(uuid,uuid) TO erp_platform_organization;

COMMIT;
