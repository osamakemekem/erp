BEGIN;

GRANT INSERT ON "PlatformBillingEvent" TO erp_platform_operator;
CREATE POLICY platform_refund_operator ON "PlatformBillingEvent" FOR INSERT TO erp_platform_operator
  WITH CHECK (decision = 'refundRecorded' AND "providerState" = 'succeeded'
    AND "tenantId" IS NOT NULL AND "providerTransaction" IS NOT NULL
    AND "amountMinor" > 0 AND "providerEvent" LIKE 'refund:%');

COMMIT;
