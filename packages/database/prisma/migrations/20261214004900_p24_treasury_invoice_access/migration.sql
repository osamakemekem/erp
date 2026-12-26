BEGIN;

ALTER TABLE "PaymentRequest" ADD COLUMN "invoiceNumber" varchar(40);
UPDATE "PaymentRequest" p SET "invoiceNumber" = i."number"
FROM "SalesInvoice" i WHERE (i."tenantId",i."companyId",i.id) = (p."tenantId",p."companyId",p."invoiceId");
ALTER TABLE "PaymentRequest" ALTER COLUMN "invoiceNumber" SET NOT NULL;

CREATE FUNCTION gateway_invoice_terms(tenant_arg uuid,company_arg uuid,invoice_arg uuid)
RETURNS TABLE(invoice_number text,currency_code text,balance numeric) LANGUAGE sql STABLE SECURITY DEFINER AS $terms$
  SELECT i."number"::text,i."currency"::text,gateway_invoice_balance(tenant_arg,company_arg,invoice_arg)
  FROM "SalesInvoice" i JOIN "OrgCompany" c ON (c."tenantId",c.id) = (i."tenantId",i."companyId")
  WHERE (i."tenantId",i."companyId",i.id) = (tenant_arg,company_arg,invoice_arg) AND i.kind = 'invoice'
    AND i."ledgerEntryId" IS NOT NULL AND i.currency = c."baseCurrency"
    AND treasury_scope(tenant_arg,company_arg,NULL,'post',false)
$terms$;

DO $scope$ BEGIN
  EXECUTE format('ALTER FUNCTION gateway_invoice_terms(uuid,uuid,uuid) SET search_path TO pg_catalog, %I',current_schema());
END $scope$;
REVOKE ALL ON FUNCTION gateway_invoice_terms(uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION gateway_invoice_terms(uuid,uuid,uuid) TO erp_platform_organization;

CREATE FUNCTION gateway_invoice_snapshot_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $guard$
DECLARE
  terms record;
BEGIN
  SELECT * INTO terms FROM gateway_invoice_terms(NEW."tenantId",NEW."companyId",NEW."invoiceId");
  IF NOT FOUND OR NEW."invoiceNumber" IS DISTINCT FROM terms.invoice_number OR NEW."currency" IS DISTINCT FROM terms.currency_code
    OR NEW."amountMinor" IS DISTINCT FROM terms.balance * power(10::numeric,NEW."fractionDigits") THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Payment request must match an eligible invoice balance';
  END IF;
  RETURN NEW;
END
$guard$;
DO $scope$ BEGIN
  EXECUTE format('ALTER FUNCTION gateway_invoice_snapshot_guard() SET search_path TO pg_catalog, %I',current_schema());
END $scope$;
REVOKE ALL ON FUNCTION gateway_invoice_snapshot_guard() FROM PUBLIC;
CREATE TRIGGER gateway_invoice_snapshot BEFORE INSERT ON "PaymentRequest"
  FOR EACH ROW EXECUTE FUNCTION gateway_invoice_snapshot_guard();

COMMIT;
