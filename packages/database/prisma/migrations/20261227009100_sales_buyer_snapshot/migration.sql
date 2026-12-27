BEGIN;

ALTER TABLE "SalesInvoice" ADD COLUMN "buyerSnapshot" JSONB;

CREATE FUNCTION sales_capture_buyer() RETURNS trigger
LANGUAGE plpgsql AS $snapshot$
BEGIN
  SELECT jsonb_strip_nulls(jsonb_build_object(
    'name', d."customerName", 'taxNumber', d."customerTaxNumber"
  )) INTO STRICT NEW."buyerSnapshot"
  FROM "SalesDocument" d
  WHERE (d."tenantId", d."companyId", d.id) = (NEW."tenantId", NEW."companyId", NEW."orderId");
  RETURN NEW;
END
$snapshot$;

DO $scope$
BEGIN
  EXECUTE format('ALTER FUNCTION sales_capture_buyer() SET search_path TO pg_catalog, %I, pg_temp', current_schema());
END
$scope$;

CREATE TRIGGER sales_invoice_capture_buyer
BEFORE INSERT ON "SalesInvoice"
FOR EACH ROW EXECUTE FUNCTION sales_capture_buyer();

COMMIT;
