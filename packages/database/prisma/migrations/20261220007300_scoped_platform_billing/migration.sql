BEGIN;

DO $roles$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_platform_billing_provider') THEN
    CREATE ROLE erp_platform_billing_provider NOLOGIN NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_platform_billing_worker') THEN
    CREATE ROLE erp_platform_billing_worker NOLOGIN NOBYPASSRLS;
  END IF;
  EXECUTE format('GRANT USAGE ON SCHEMA %I TO erp_platform_billing_provider, erp_platform_billing_worker', current_schema());
END
$roles$;

GRANT erp_platform_billing_provider TO erp_platform_api WITH INHERIT FALSE, SET TRUE;
GRANT EXECUTE ON FUNCTION org_tenant(), billing_plan_eligible(uuid, uuid) TO erp_platform_billing_provider;
GRANT SELECT (id, "tenantId", "invoiceId", status),
  UPDATE (status, "errorCode", "providerOrder", "checkoutLink", "providerTransaction", "updatedAt") ON "PlatformBillingCheckout" TO erp_platform_billing_provider;
GRANT SELECT (id, "tenantId", "priceId", "subscriptionId", "amountMinor", currency, status, "periodEnd"),
  UPDATE (status, "paidAt") ON "PlatformBillingInvoice" TO erp_platform_billing_provider;
GRANT SELECT (id, "planId", "graceDays") ON "PlatformPlanPrice" TO erp_platform_billing_provider;
GRANT SELECT (id, "tenantId"), UPDATE ("priceId", "nextPriceId", status, "serviceUntil", "graceUntil", "updatedAt")
  ON "PlatformSubscription" TO erp_platform_billing_provider;
GRANT SELECT (id), UPDATE ("planId") ON "OrgTenant" TO erp_platform_billing_provider;
GRANT SELECT, INSERT ON "PlatformBillingEvent" TO erp_platform_billing_provider;

CREATE POLICY billing_provider_checkout ON "PlatformBillingCheckout" TO erp_platform_billing_provider
  USING ("tenantId" = org_tenant()) WITH CHECK ("tenantId" = org_tenant());
CREATE POLICY billing_provider_invoice ON "PlatformBillingInvoice" TO erp_platform_billing_provider
  USING ("tenantId" = org_tenant()) WITH CHECK ("tenantId" = org_tenant());
CREATE POLICY billing_provider_price ON "PlatformPlanPrice" FOR SELECT TO erp_platform_billing_provider
  USING (EXISTS (SELECT 1 FROM "PlatformBillingInvoice" i WHERE i."priceId" = "PlatformPlanPrice".id AND i."tenantId" = org_tenant()));
CREATE POLICY billing_provider_subscription ON "PlatformSubscription" TO erp_platform_billing_provider
  USING ("tenantId" = org_tenant()) WITH CHECK ("tenantId" = org_tenant());
CREATE POLICY billing_provider_tenant ON "OrgTenant" TO erp_platform_billing_provider
  USING (id = org_tenant()) WITH CHECK (id = org_tenant());
CREATE POLICY billing_provider_event ON "PlatformBillingEvent" TO erp_platform_billing_provider
  USING ("tenantId" = org_tenant()) WITH CHECK ("tenantId" = org_tenant());

CREATE FUNCTION billing_provider_checkout_target(callback_provider "PaymentProvider", callback_mode "PaymentProviderMode", provider_order text)
RETURNS TABLE (id uuid, "tenantId" uuid) LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT c.id, c."tenantId" FROM "PlatformBillingCheckout" c
  WHERE c.provider = callback_provider AND c.mode = callback_mode AND c."providerOrder" = provider_order
$$;

CREATE FUNCTION billing_due_cycles(target_tenant uuid DEFAULT NULL)
RETURNS TABLE ("tenantId" uuid) LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT s."tenantId" FROM "PlatformSubscription" s
  WHERE (target_tenant IS NULL OR s."tenantId" = target_tenant)
    AND s.status <> 'canceled' AND s."serviceUntil" <= CURRENT_TIMESTAMP
    AND NOT billing_requires_payment_review(s."tenantId")
    AND (s."cancelAtEnd" OR s.status IN ('active', 'trialing') OR NOT EXISTS (
      SELECT 1 FROM "PlatformBillingInvoice" i WHERE i."subscriptionId" = s.id AND i.status = 'open'
    )) ORDER BY s."serviceUntil", s.id LIMIT 100
$$;

CREATE FUNCTION billing_advance_due_cycle(target_tenant uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(target_tenant::text, 9));
  IF EXISTS (SELECT 1 FROM billing_due_cycles(target_tenant)) THEN
    RETURN billing_advance_cycle(target_tenant, false);
  END IF;
  RETURN NULL;
END
$$;

DO $path$
BEGIN
  EXECUTE format('ALTER FUNCTION billing_provider_checkout_target("PaymentProvider", "PaymentProviderMode", text) SET search_path TO pg_catalog, %I, pg_temp', current_schema());
  EXECUTE format('ALTER FUNCTION billing_due_cycles(uuid) SET search_path TO pg_catalog, %I, pg_temp', current_schema());
  EXECUTE format('ALTER FUNCTION billing_advance_due_cycle(uuid) SET search_path TO pg_catalog, %I, pg_temp', current_schema());
END
$path$;

REVOKE ALL ON FUNCTION billing_provider_checkout_target("PaymentProvider", "PaymentProviderMode", text), billing_due_cycles(uuid), billing_advance_due_cycle(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION billing_provider_checkout_target("PaymentProvider", "PaymentProviderMode", text) TO erp_platform_api;
GRANT EXECUTE ON FUNCTION billing_due_cycles(uuid), billing_advance_due_cycle(uuid) TO erp_platform_billing_worker;

COMMIT;
