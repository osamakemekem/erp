BEGIN;

CREATE FUNCTION inventory_control_post_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $guard$
BEGIN
  IF NEW."status" = 'posted' AND NEW."sourceType" IS DISTINCT FROM 'inventory' AND EXISTS (
    SELECT 1 FROM "LedgerLine" l WHERE l."tenantId" = NEW."tenantId" AND l."companyId" = NEW."companyId" AND l."entryId" = NEW."id"
      AND (EXISTS (SELECT 1 FROM "LedgerPostingMap" m WHERE m."tenantId" = l."tenantId" AND m."companyId" = l."companyId"
          AND m."purpose" = 'stockAsset' AND m."accountId" = l."accountId")
        OR EXISTS (SELECT 1 FROM "CatalogProduct" p WHERE p."tenantId" = l."tenantId" AND p."companyId" = l."companyId"
          AND p."inventoryAccountId" = l."accountId"))
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Inventory control accounts require inventory movements';
  END IF;
  RETURN NEW;
END
$guard$;
DO $scope$
BEGIN
  EXECUTE format('ALTER FUNCTION inventory_control_post_guard() SET search_path TO pg_catalog, %I', current_schema());
END
$scope$;
REVOKE ALL ON FUNCTION inventory_control_post_guard() FROM PUBLIC;
CREATE TRIGGER inventory_control_post_guard AFTER UPDATE OF "status" ON "LedgerEntry"
  FOR EACH ROW EXECUTE FUNCTION inventory_control_post_guard();

COMMIT;
