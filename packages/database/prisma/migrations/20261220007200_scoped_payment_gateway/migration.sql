BEGIN;

DO $roles$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_payment_provider') THEN
    CREATE ROLE erp_payment_provider NOLOGIN NOBYPASSRLS;
  END IF;
  EXECUTE format('GRANT USAGE ON SCHEMA %I TO erp_payment_provider', current_schema());
END
$roles$;

GRANT erp_payment_provider TO erp_platform_api WITH INHERIT FALSE, SET TRUE;
GRANT SELECT (id, "tenantId", "companyId", version, provider) ON "PaymentConnection" TO erp_payment_provider;
GRANT SELECT (id, "tenantId", "companyId", "connectionId", "providerOrder", "amountMinor", currency, status, "providerTransaction"),
  UPDATE (status, "providerTransaction", "checkoutLink", "errorCode", "updatedAt", "providerOrder") ON "PaymentRequest" TO erp_payment_provider;
GRANT SELECT (id, "tenantId", "companyId", "requestId", "amountMinor", status, "providerRefund", "settlementId", "errorCode", "createdAt"),
  UPDATE (status, "providerRefund", "errorCode", "updatedAt") ON "PaymentRefund" TO erp_payment_provider;
GRANT SELECT, INSERT ON "PaymentEvent" TO erp_payment_provider;
GRANT EXECUTE ON FUNCTION org_tenant(), org_company(), ledger_lock(uuid) TO erp_payment_provider;

CREATE POLICY payment_provider_connection ON "PaymentConnection" FOR SELECT TO erp_payment_provider
  USING ("tenantId" = org_tenant() AND "companyId" = org_company());
CREATE POLICY payment_provider_request ON "PaymentRequest" TO erp_payment_provider
  USING ("tenantId" = org_tenant() AND "companyId" = org_company())
  WITH CHECK ("tenantId" = org_tenant() AND "companyId" = org_company());
CREATE POLICY payment_provider_refund ON "PaymentRefund" TO erp_payment_provider
  USING ("tenantId" = org_tenant() AND "companyId" = org_company())
  WITH CHECK ("tenantId" = org_tenant() AND "companyId" = org_company());
CREATE POLICY payment_provider_event ON "PaymentEvent" TO erp_payment_provider
  USING ("tenantId" = org_tenant() AND "companyId" = org_company())
  WITH CHECK ("tenantId" = org_tenant() AND "companyId" = org_company());

CREATE FUNCTION payment_callback_connection(connection_id uuid)
RETURNS TABLE (id uuid, "tenantId" uuid, "companyId" uuid, provider "PaymentProvider", mode "PaymentProviderMode", version integer, credential text)
LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT c.id, c."tenantId", c."companyId", c.provider, c.mode, c.version, c.credential::text
  FROM "PaymentConnection" c WHERE c.id = connection_id
$$;

DO $path$
BEGIN
  EXECUTE format('ALTER FUNCTION payment_callback_connection(uuid) SET search_path TO pg_catalog, %I, pg_temp', current_schema());
END
$path$;

REVOKE ALL ON FUNCTION payment_callback_connection(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION payment_callback_connection(uuid) TO erp_platform_api;

COMMIT;
