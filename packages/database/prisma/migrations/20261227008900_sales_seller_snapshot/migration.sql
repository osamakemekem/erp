BEGIN;

ALTER TABLE "SalesInvoice" ADD COLUMN "sellerSnapshot" JSONB;

CREATE FUNCTION sales_capture_seller() RETURNS trigger
LANGUAGE plpgsql AS $snapshot$
BEGIN
  SELECT jsonb_strip_nulls(jsonb_build_object(
    'name', c.name,
    'commercialRegistration', c."commercialRegistration",
    'taxRegistration', c."taxRegistration",
    'addressStreet', c."addressStreet",
    'addressDistrict', c."addressDistrict",
    'addressCity', c."addressCity",
    'addressBuilding', c."addressBuilding",
    'addressPostalCode', c."addressPostalCode",
    'addressAdditionalNumber', c."addressAdditionalNumber"
  )) INTO STRICT NEW."sellerSnapshot"
  FROM "OrgCompany" c
  WHERE (c."tenantId", c.id) = (NEW."tenantId", NEW."companyId");
  RETURN NEW;
END
$snapshot$;

DO $scope$
BEGIN
  EXECUTE format('ALTER FUNCTION sales_capture_seller() SET search_path TO pg_catalog, %I, pg_temp', current_schema());
END
$scope$;

CREATE TRIGGER sales_invoice_capture_seller
BEFORE INSERT ON "SalesInvoice"
FOR EACH ROW EXECUTE FUNCTION sales_capture_seller();

COMMIT;
