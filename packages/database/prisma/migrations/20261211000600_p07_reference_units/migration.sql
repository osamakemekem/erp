BEGIN;

CREATE FUNCTION master_reference_basis_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $basis$
BEGIN
  IF TG_TABLE_NAME = 'CatalogProduct' THEN
    IF NEW."unitId" <> OLD."unitId" AND (
      EXISTS (SELECT 1 FROM "CatalogConversion" WHERE "productId" = OLD."id")
      OR EXISTS (SELECT 1 FROM "CatalogPrice" WHERE "productId" = OLD."id")
    ) THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'A priced product or product with conversions keeps its base unit';
    END IF;
  ELSIF NEW."currency" <> OLD."currency" AND EXISTS (SELECT 1 FROM "CatalogPrice" WHERE "listId" = OLD."id") THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'A price list with prices keeps its currency';
  END IF;
  RETURN NEW;
END
$basis$;

DO $scope$
BEGIN
  EXECUTE format('ALTER FUNCTION master_reference_basis_guard() SET search_path TO pg_catalog, %I', current_schema());
END
$scope$;
REVOKE ALL ON FUNCTION master_reference_basis_guard() FROM PUBLIC;
CREATE TRIGGER master_basis BEFORE UPDATE OF "unitId" ON "CatalogProduct"
  FOR EACH ROW EXECUTE FUNCTION master_reference_basis_guard();
CREATE TRIGGER master_basis BEFORE UPDATE OF "currency" ON "CatalogPriceList"
  FOR EACH ROW EXECUTE FUNCTION master_reference_basis_guard();

COMMIT;
