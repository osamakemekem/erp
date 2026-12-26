BEGIN;

CREATE INDEX "PlatformBillingInvoice_subscriptionId_periodStart_idx"
  ON "PlatformBillingInvoice"("subscriptionId","periodStart");
CREATE UNIQUE INDEX platform_billing_issued_period ON "PlatformBillingInvoice"("subscriptionId","periodStart")
  WHERE status <> 'voided';
DROP INDEX "PlatformBillingInvoice_subscriptionId_periodStart_key";

CREATE FUNCTION billing_requires_payment_review(tenant_arg uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $review$
  SELECT EXISTS (SELECT 1 FROM "PlatformBillingEvent" WHERE "tenantId" = tenant_arg AND decision IN ('outsidePeriod','planIneligible'))
$review$;
CREATE OR REPLACE FUNCTION billing_prepare_invoice(tenant_arg uuid) RETURNS uuid LANGUAGE sql SECURITY DEFINER AS $owner$
  SELECT billing_advance_cycle(tenant_arg,true)
  WHERE billing_is_owner(tenant_arg) AND NOT billing_requires_payment_review(tenant_arg)
$owner$;
DO $scope$ DECLARE ns text := current_schema(); BEGIN
  EXECUTE format('ALTER FUNCTION billing_requires_payment_review(uuid) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION billing_prepare_invoice(uuid) SET search_path TO pg_catalog, %I',ns);
END $scope$;
REVOKE ALL ON FUNCTION billing_requires_payment_review(uuid) FROM PUBLIC;

COMMIT;
