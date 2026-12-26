BEGIN;

-- CreateEnum
CREATE TYPE "PaymentProvider" AS ENUM ('stripe', 'paymob');

-- CreateEnum
CREATE TYPE "PaymentProviderMode" AS ENUM ('test', 'live');

-- CreateEnum
CREATE TYPE "PaymentRequestStatus" AS ENUM ('creating', 'review', 'open', 'paid', 'expired', 'rejected');

-- CreateEnum
CREATE TYPE "PaymentRefundStatus" AS ENUM ('submitting', 'review', 'pending', 'succeeded', 'failed');

-- CreateTable
CREATE TABLE "PaymentConnection" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "code" VARCHAR(24) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "provider" "PaymentProvider" NOT NULL,
    "mode" "PaymentProviderMode" NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "credential" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "accountId" UUID NOT NULL,
    "methodId" UUID NOT NULL,
    "journalId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentConnection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentRequest" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "connectionId" UUID NOT NULL,
    "invoiceId" UUID NOT NULL,
    "status" "PaymentRequestStatus" NOT NULL DEFAULT 'creating',
    "currency" CHAR(3) NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "fractionDigits" SMALLINT NOT NULL,
    "providerOrder" VARCHAR(256),
    "providerTransaction" VARCHAR(256),
    "checkoutLink" TEXT,
    "settlementId" UUID,
    "errorCode" VARCHAR(32),
    "idempotencyKey" UUID NOT NULL,
    "fingerprint" CHAR(64) NOT NULL,
    "actorId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentRefund" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "requestId" UUID NOT NULL,
    "status" "PaymentRefundStatus" NOT NULL DEFAULT 'submitting',
    "amountMinor" INTEGER NOT NULL,
    "providerRefund" VARCHAR(256),
    "settlementId" UUID,
    "errorCode" VARCHAR(32),
    "idempotencyKey" UUID NOT NULL,
    "fingerprint" CHAR(64) NOT NULL,
    "actorId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentRefund_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentEvent" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "connectionId" UUID NOT NULL,
    "requestId" UUID,
    "providerEvent" VARCHAR(256) NOT NULL,
    "providerOrder" VARCHAR(256) NOT NULL,
    "providerTransaction" VARCHAR(256),
    "amountMinor" INTEGER NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "providerState" VARCHAR(16) NOT NULL,
    "source" VARCHAR(16) NOT NULL,
    "decision" VARCHAR(24) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PaymentConnection_tenantId_companyId_id_key" ON "PaymentConnection"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentConnection_tenantId_companyId_code_key" ON "PaymentConnection"("tenantId", "companyId", "code");

-- CreateIndex
CREATE INDEX "PaymentRequest_tenantId_companyId_invoiceId_idx" ON "PaymentRequest"("tenantId", "companyId", "invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentRequest_tenantId_companyId_id_key" ON "PaymentRequest"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentRequest_tenantId_companyId_idempotencyKey_key" ON "PaymentRequest"("tenantId", "companyId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentRequest_tenantId_companyId_settlementId_key" ON "PaymentRequest"("tenantId", "companyId", "settlementId");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentRequest_connectionId_providerOrder_key" ON "PaymentRequest"("connectionId", "providerOrder");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentRequest_connectionId_providerTransaction_key" ON "PaymentRequest"("connectionId", "providerTransaction");

-- CreateIndex
CREATE INDEX "PaymentRefund_tenantId_companyId_requestId_idx" ON "PaymentRefund"("tenantId", "companyId", "requestId");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentRefund_tenantId_companyId_id_key" ON "PaymentRefund"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentRefund_tenantId_companyId_idempotencyKey_key" ON "PaymentRefund"("tenantId", "companyId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentRefund_tenantId_companyId_settlementId_key" ON "PaymentRefund"("tenantId", "companyId", "settlementId");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentRefund_requestId_providerRefund_key" ON "PaymentRefund"("requestId", "providerRefund");

-- CreateIndex
CREATE INDEX "PaymentEvent_tenantId_companyId_connectionId_createdAt_idx" ON "PaymentEvent"("tenantId", "companyId", "connectionId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentEvent_connectionId_providerEvent_source_key" ON "PaymentEvent"("connectionId", "providerEvent", "source");

-- AddForeignKey
ALTER TABLE "PaymentConnection" ADD CONSTRAINT "PaymentConnection_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentConnection" ADD CONSTRAINT "PaymentConnection_tenantId_companyId_accountId_fkey" FOREIGN KEY ("tenantId", "companyId", "accountId") REFERENCES "TreasuryAccount"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentConnection" ADD CONSTRAINT "PaymentConnection_tenantId_companyId_methodId_fkey" FOREIGN KEY ("tenantId", "companyId", "methodId") REFERENCES "TreasuryMethod"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentConnection" ADD CONSTRAINT "PaymentConnection_tenantId_companyId_journalId_fkey" FOREIGN KEY ("tenantId", "companyId", "journalId") REFERENCES "LedgerJournal"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentRequest" ADD CONSTRAINT "PaymentRequest_tenantId_companyId_connectionId_fkey" FOREIGN KEY ("tenantId", "companyId", "connectionId") REFERENCES "PaymentConnection"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentRequest" ADD CONSTRAINT "PaymentRequest_tenantId_companyId_invoiceId_fkey" FOREIGN KEY ("tenantId", "companyId", "invoiceId") REFERENCES "SalesInvoice"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentRequest" ADD CONSTRAINT "PaymentRequest_tenantId_companyId_settlementId_fkey" FOREIGN KEY ("tenantId", "companyId", "settlementId") REFERENCES "TreasurySettlement"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentRefund" ADD CONSTRAINT "PaymentRefund_tenantId_companyId_requestId_fkey" FOREIGN KEY ("tenantId", "companyId", "requestId") REFERENCES "PaymentRequest"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentRefund" ADD CONSTRAINT "PaymentRefund_tenantId_companyId_settlementId_fkey" FOREIGN KEY ("tenantId", "companyId", "settlementId") REFERENCES "TreasurySettlement"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentEvent" ADD CONSTRAINT "PaymentEvent_tenantId_companyId_connectionId_fkey" FOREIGN KEY ("tenantId", "companyId", "connectionId") REFERENCES "PaymentConnection"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentEvent" ADD CONSTRAINT "PaymentEvent_tenantId_companyId_requestId_fkey" FOREIGN KEY ("tenantId", "companyId", "requestId") REFERENCES "PaymentRequest"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Treasury allocations require company-wide access. Branch users cannot read provider credentials or payment requests.
ALTER TABLE "PaymentConnection" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PaymentConnection" FORCE ROW LEVEL SECURITY;
ALTER TABLE "PaymentRequest" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PaymentRequest" FORCE ROW LEVEL SECURITY;
ALTER TABLE "PaymentRefund" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PaymentRefund" FORCE ROW LEVEL SECURITY;
ALTER TABLE "PaymentEvent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PaymentEvent" FORCE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE ON "PaymentConnection" TO erp_platform_organization;
GRANT SELECT, INSERT ON "PaymentRequest", "PaymentRefund" TO erp_platform_organization;
GRANT SELECT ON "PaymentEvent" TO erp_platform_organization;

CREATE POLICY gateway_connection_read ON "PaymentConnection" FOR SELECT TO erp_platform_organization
  USING (treasury_scope("tenantId","companyId",NULL,'view',false));
CREATE POLICY gateway_connection_new ON "PaymentConnection" FOR INSERT TO erp_platform_organization
  WITH CHECK (treasury_scope("tenantId","companyId",NULL,'admin',false) AND "actorId" = org_actor());
CREATE POLICY gateway_connection_manage ON "PaymentConnection" FOR UPDATE TO erp_platform_organization
  USING (treasury_scope("tenantId","companyId",NULL,'admin',false))
  WITH CHECK (treasury_scope("tenantId","companyId",NULL,'admin',false) AND "actorId" = org_actor());

CREATE POLICY gateway_request_read ON "PaymentRequest" FOR SELECT TO erp_platform_organization
  USING (treasury_scope("tenantId","companyId",NULL,'view',false));
CREATE POLICY gateway_request_new ON "PaymentRequest" FOR INSERT TO erp_platform_organization
  WITH CHECK (treasury_scope("tenantId","companyId",NULL,'post',false) AND "actorId" = org_actor()
    AND "status" = 'creating' AND num_nonnulls("providerOrder","providerTransaction","checkoutLink","settlementId","errorCode") = 0);

CREATE POLICY gateway_refund_read ON "PaymentRefund" FOR SELECT TO erp_platform_organization
  USING (treasury_scope("tenantId","companyId",NULL,'view',false));
CREATE POLICY gateway_refund_new ON "PaymentRefund" FOR INSERT TO erp_platform_organization
  WITH CHECK (treasury_scope("tenantId","companyId",NULL,'reverse',false) AND "actorId" = org_actor()
    AND "status" = 'submitting' AND num_nonnulls("providerRefund","settlementId","errorCode") = 0);

CREATE POLICY gateway_event_read ON "PaymentEvent" FOR SELECT TO erp_platform_organization
  USING (treasury_scope("tenantId","companyId",NULL,'view',false));

ALTER TABLE "PaymentConnection" ADD CONSTRAINT gateway_connection_version CHECK ("version" > 0);
ALTER TABLE "PaymentRequest" ADD CONSTRAINT gateway_request_amount
  CHECK ("amountMinor" BETWEEN 1 AND 99999999 AND "fractionDigits" BETWEEN 0 AND 3 AND "currency" ~ '^[A-Z]{3}$');
ALTER TABLE "PaymentRequest" ADD CONSTRAINT gateway_request_state
  CHECK (("settlementId" IS NULL OR "status" = 'paid') AND ("status" <> 'paid' OR "providerTransaction" IS NOT NULL)
    AND ("status" NOT IN ('open','paid','expired') OR "providerOrder" IS NOT NULL));
ALTER TABLE "PaymentRefund" ADD CONSTRAINT gateway_refund_amount CHECK ("amountMinor" BETWEEN 1 AND 99999999);
ALTER TABLE "PaymentRefund" ADD CONSTRAINT gateway_refund_state
  CHECK (("settlementId" IS NULL OR "status" = 'succeeded') AND ("status" NOT IN ('pending','succeeded') OR "providerRefund" IS NOT NULL));
ALTER TABLE "PaymentEvent" ADD CONSTRAINT gateway_event_shape CHECK (
  "amountMinor" BETWEEN 1 AND 99999999 AND "currency" ~ '^[A-Z]{3}$'
  AND "providerState" IN ('paid','pending','failed','expired')
  AND "source" IN ('callback','inquiry','retry-callback','retry-inquiry')
  AND "decision" IN ('matched','unmatched','amountMismatch','duplicatePayment','ignored'));
CREATE UNIQUE INDEX gateway_request_invoice_unsettled ON "PaymentRequest" ("tenantId","companyId","invoiceId")
  WHERE "status" IN ('creating','review','open');

CREATE FUNCTION gateway_invoice_balance(tenant_arg uuid,company_arg uuid,invoice_arg uuid)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER AS $balance$
  SELECT open_amount FROM treasury_open_documents(tenant_arg,company_arg,'collection',NULL,invoice_arg)
  WHERE treasury_scope(tenant_arg,company_arg,NULL,'post',false)
$balance$;
DO $scope$ BEGIN
  EXECUTE format('ALTER FUNCTION gateway_invoice_balance(uuid,uuid,uuid) SET search_path TO pg_catalog, %I',current_schema());
END $scope$;
REVOKE ALL ON FUNCTION gateway_invoice_balance(uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION gateway_invoice_balance(uuid,uuid,uuid) TO erp_platform_organization;

CREATE TRIGGER gateway_event_immutable BEFORE UPDATE OR DELETE ON "PaymentEvent"
  FOR EACH ROW EXECUTE FUNCTION treasury_transfer_immutable();

COMMIT;
