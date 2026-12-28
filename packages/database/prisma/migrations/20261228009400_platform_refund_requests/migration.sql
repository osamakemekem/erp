BEGIN;

CREATE TABLE "PlatformBillingRefundRequest" (
  id uuid PRIMARY KEY,
  "paymentEventId" uuid NOT NULL REFERENCES "PlatformBillingEvent"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "amountMinor" integer NOT NULL CHECK ("amountMinor" > 0),
  status "PaymentRefundStatus" NOT NULL,
  "providerRefund" varchar(256),
  "createdAt" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX "PlatformBillingRefundRequest_paymentEventId_status_idx"
  ON "PlatformBillingRefundRequest" ("paymentEventId", status);
ALTER TABLE "PlatformBillingRefundRequest" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PlatformBillingRefundRequest" FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE (status, "providerRefund") ON "PlatformBillingRefundRequest" TO erp_platform_operator;
CREATE POLICY platform_operator_refund_request ON "PlatformBillingRefundRequest" TO erp_platform_operator USING (true) WITH CHECK (true);

COMMIT;
