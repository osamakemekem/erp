BEGIN;

ALTER TABLE "PlatformBillingInvoice"
  ADD COLUMN "discountMinor" integer NOT NULL DEFAULT 0,
  ADD COLUMN "couponCode" varchar(32),
  ADD CONSTRAINT platform_invoice_discount CHECK ("discountMinor" >= 0 AND ("discountMinor" = 0) = ("couponCode" IS NULL));

CREATE TABLE "PlatformBillingCoupon" (
  id uuid PRIMARY KEY,
  "tenantId" uuid NOT NULL REFERENCES "OrgTenant"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "priceId" uuid NOT NULL REFERENCES "PlatformPlanPrice"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  code varchar(32) NOT NULL CHECK (code ~ '^[A-Z0-9][A-Z0-9_-]{0,31}$'),
  "amountMinor" integer NOT NULL CHECK ("amountMinor" > 0),
  "expiresAt" timestamptz(3) NOT NULL,
  "redeemedInvoiceId" uuid UNIQUE REFERENCES "PlatformBillingInvoice"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  UNIQUE ("tenantId", code)
);
ALTER TABLE "PlatformBillingCoupon" ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON "PlatformBillingCoupon" TO erp_platform_operator;
CREATE POLICY platform_coupon_operator ON "PlatformBillingCoupon" TO erp_platform_operator USING (true) WITH CHECK (true);

CREATE FUNCTION billing_prepare_coupon_invoice(tenant_arg uuid, coupon_arg text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER AS $coupon$
DECLARE
  item uuid;
  saved_code text;
  coupon "PlatformBillingCoupon"%ROWTYPE;
BEGIN
  IF billing_is_owner(tenant_arg) IS NOT TRUE OR billing_requires_payment_review(tenant_arg) THEN RETURN NULL; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(tenant_arg::text,9));
  IF NOT EXISTS (SELECT 1 FROM "OrgTenant" WHERE id = tenant_arg AND "platformStatus" = 'active') THEN RETURN NULL; END IF;
  SELECT id, "couponCode" INTO item, saved_code
  FROM "PlatformBillingInvoice" WHERE "tenantId" = tenant_arg AND status = 'open';
  IF FOUND THEN
    IF saved_code = coupon_arg THEN RETURN item; END IF;
    RETURN NULL;
  END IF;
  SELECT * INTO coupon FROM "PlatformBillingCoupon"
  WHERE "tenantId" = tenant_arg AND code = coupon_arg AND "expiresAt" > clock_timestamp() AND "redeemedInvoiceId" IS NULL;
  IF NOT FOUND THEN RETURN NULL; END IF;
  item := billing_prepare_invoice(tenant_arg);
  IF item IS NULL THEN RETURN NULL; END IF;
  UPDATE "PlatformBillingInvoice" SET "amountMinor" = "amountMinor" - coupon."amountMinor",
    "discountMinor" = coupon."amountMinor", "couponCode" = coupon.code
  WHERE id = item AND "priceId" = coupon."priceId" AND "amountMinor" > coupon."amountMinor";
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Coupon does not apply to this invoice'; END IF;
  UPDATE "PlatformBillingCoupon" SET "redeemedInvoiceId" = item WHERE id = coupon.id;
  RETURN item;
END
$coupon$;
DO $scope$ DECLARE ns text := current_schema(); BEGIN
  EXECUTE format('ALTER FUNCTION billing_prepare_coupon_invoice(uuid,text) SET search_path TO pg_catalog, %I',ns);
END $scope$;
REVOKE ALL ON FUNCTION billing_prepare_coupon_invoice(uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION billing_prepare_coupon_invoice(uuid,text) TO erp_platform_organization;

COMMIT;
