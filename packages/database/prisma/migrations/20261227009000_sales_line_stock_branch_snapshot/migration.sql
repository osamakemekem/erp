BEGIN;

ALTER TABLE "SalesInvoiceLine" ADD COLUMN "stockBranchSnapshot" JSONB;

CREATE FUNCTION sales_capture_stock_branch() RETURNS trigger
LANGUAGE plpgsql AS $snapshot$
BEGIN
  SELECT jsonb_strip_nulls(jsonb_build_object(
    'id', b.id, 'code', b.code, 'name', b.name,
    'addressStreet', b."addressStreet", 'addressDistrict', b."addressDistrict",
    'addressCity', b."addressCity", 'addressBuilding', b."addressBuilding",
    'addressPostalCode', b."addressPostalCode", 'addressAdditionalNumber', b."addressAdditionalNumber"
  )) INTO NEW."stockBranchSnapshot"
  FROM "SalesShipmentLine" s
  JOIN "StockDocumentLine" sl ON (sl."tenantId", sl."companyId", sl.id) = (s."tenantId", s."companyId", s."stockLineId")
  JOIN "StockLocation" l ON (l."tenantId", l."companyId", l.id) = (sl."tenantId", sl."companyId",
    CASE WHEN NEW."returnLineId" IS NULL THEN sl."sourceId" ELSE sl."destinationId" END)
  JOIN "StockWarehouse" w ON (w."tenantId", w."companyId", w.id) = (l."tenantId", l."companyId", l."warehouseId")
  JOIN "OrgBranch" b ON (b."tenantId", b."companyId", b.id) = (w."tenantId", w."companyId", w."branchId")
  WHERE (s."tenantId", s."companyId", s.id) =
    (NEW."tenantId", NEW."companyId", COALESCE(NEW."returnLineId", NEW."deliveryLineId"));
  RETURN NEW;
END
$snapshot$;

DO $scope$
BEGIN
  EXECUTE format('ALTER FUNCTION sales_capture_stock_branch() SET search_path TO pg_catalog, %I, pg_temp', current_schema());
END
$scope$;

CREATE TRIGGER sales_invoice_line_capture_stock_branch
BEFORE INSERT ON "SalesInvoiceLine"
FOR EACH ROW EXECUTE FUNCTION sales_capture_stock_branch();

COMMIT;
