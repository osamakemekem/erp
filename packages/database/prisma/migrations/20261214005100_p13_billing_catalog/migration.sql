BEGIN;

ALTER TABLE "AuthIdentity" ADD COLUMN "publicRegistration" boolean NOT NULL DEFAULT false;

-- CreateEnum
CREATE TYPE "PlatformBillingInterval" AS ENUM ('monthly', 'yearly');

-- CreateEnum
CREATE TYPE "PlatformSubscriptionStatus" AS ENUM ('pending', 'trialing', 'active', 'pastDue', 'canceled');

-- CreateEnum
CREATE TYPE "PlatformBillingInvoiceStatus" AS ENUM ('open', 'paid', 'voided');

-- CreateEnum
CREATE TYPE "PlatformBillingCheckoutStatus" AS ENUM ('creating', 'review', 'open', 'failed', 'expired', 'paid');

-- CreateTable
CREATE TABLE "PlatformPlanPrice" (
    "id" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "code" VARCHAR(32) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "interval" "PlatformBillingInterval" NOT NULL,
    "trialDays" INTEGER NOT NULL,
    "graceDays" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlatformPlanPrice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlatformSubscription" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "tenantName" VARCHAR(120) NOT NULL,
    "priceId" UUID NOT NULL,
    "nextPriceId" UUID,
    "status" "PlatformSubscriptionStatus" NOT NULL,
    "serviceUntil" TIMESTAMPTZ(3) NOT NULL,
    "graceUntil" TIMESTAMPTZ(3) NOT NULL,
    "cancelAtEnd" BOOLEAN NOT NULL DEFAULT false,
    "actorId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlatformSubscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlatformBillingInvoice" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "subscriptionId" UUID NOT NULL,
    "priceId" UUID NOT NULL,
    "periodStart" TIMESTAMPTZ(3) NOT NULL,
    "periodEnd" TIMESTAMPTZ(3) NOT NULL,
    "number" VARCHAR(40) NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "status" "PlatformBillingInvoiceStatus" NOT NULL DEFAULT 'open',
    "paidAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlatformBillingInvoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlatformBillingCheckout" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "invoiceId" UUID NOT NULL,
    "provider" "PaymentProvider" NOT NULL,
    "mode" "PaymentProviderMode" NOT NULL,
    "status" "PlatformBillingCheckoutStatus" NOT NULL DEFAULT 'creating',
    "providerOrder" VARCHAR(256),
    "providerTransaction" VARCHAR(256),
    "checkoutLink" TEXT,
    "idempotencyKey" UUID NOT NULL,
    "errorCode" VARCHAR(32),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlatformBillingCheckout_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlatformBillingEvent" (
    "id" UUID NOT NULL,
    "tenantId" UUID,
    "provider" "PaymentProvider" NOT NULL,
    "mode" "PaymentProviderMode" NOT NULL,
    "providerEvent" VARCHAR(256) NOT NULL,
    "providerOrder" VARCHAR(256) NOT NULL,
    "providerTransaction" VARCHAR(256),
    "amountMinor" INTEGER NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "providerState" VARCHAR(16) NOT NULL,
    "decision" VARCHAR(24) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlatformBillingEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PlatformPlanPrice_code_key" ON "PlatformPlanPrice"("code");

-- CreateIndex
CREATE UNIQUE INDEX "PlatformSubscription_tenantId_key" ON "PlatformSubscription"("tenantId");

-- CreateIndex
CREATE INDEX "PlatformSubscription_status_serviceUntil_idx" ON "PlatformSubscription"("status", "serviceUntil");

-- CreateIndex
CREATE UNIQUE INDEX "PlatformSubscription_tenantId_id_key" ON "PlatformSubscription"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "PlatformBillingInvoice_number_key" ON "PlatformBillingInvoice"("number");

-- CreateIndex
CREATE INDEX "PlatformBillingInvoice_tenantId_status_idx" ON "PlatformBillingInvoice"("tenantId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "PlatformBillingInvoice_tenantId_id_key" ON "PlatformBillingInvoice"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "PlatformBillingInvoice_subscriptionId_periodStart_key" ON "PlatformBillingInvoice"("subscriptionId", "periodStart");

-- CreateIndex
CREATE INDEX "PlatformBillingCheckout_tenantId_invoiceId_idx" ON "PlatformBillingCheckout"("tenantId", "invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "PlatformBillingCheckout_tenantId_idempotencyKey_key" ON "PlatformBillingCheckout"("tenantId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "PlatformBillingCheckout_provider_mode_providerOrder_key" ON "PlatformBillingCheckout"("provider", "mode", "providerOrder");

-- CreateIndex
CREATE UNIQUE INDEX "PlatformBillingCheckout_provider_mode_providerTransaction_key" ON "PlatformBillingCheckout"("provider", "mode", "providerTransaction");

-- CreateIndex
CREATE INDEX "PlatformBillingEvent_tenantId_createdAt_idx" ON "PlatformBillingEvent"("tenantId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "PlatformBillingEvent_provider_mode_providerEvent_key" ON "PlatformBillingEvent"("provider", "mode", "providerEvent");

-- AddForeignKey
ALTER TABLE "PlatformPlanPrice" ADD CONSTRAINT "PlatformPlanPrice_planId_fkey" FOREIGN KEY ("planId") REFERENCES "PlatformPlan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformSubscription" ADD CONSTRAINT "PlatformSubscription_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "OrgTenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformSubscription" ADD CONSTRAINT "PlatformSubscription_priceId_fkey" FOREIGN KEY ("priceId") REFERENCES "PlatformPlanPrice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformSubscription" ADD CONSTRAINT "PlatformSubscription_nextPriceId_fkey" FOREIGN KEY ("nextPriceId") REFERENCES "PlatformPlanPrice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformBillingInvoice" ADD CONSTRAINT "PlatformBillingInvoice_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "OrgTenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformBillingInvoice" ADD CONSTRAINT "PlatformBillingInvoice_tenantId_subscriptionId_fkey" FOREIGN KEY ("tenantId", "subscriptionId") REFERENCES "PlatformSubscription"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformBillingInvoice" ADD CONSTRAINT "PlatformBillingInvoice_priceId_fkey" FOREIGN KEY ("priceId") REFERENCES "PlatformPlanPrice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformBillingCheckout" ADD CONSTRAINT "PlatformBillingCheckout_tenantId_invoiceId_fkey" FOREIGN KEY ("tenantId", "invoiceId") REFERENCES "PlatformBillingInvoice"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PlatformPlanPrice" ADD CONSTRAINT platform_price_amount CHECK (
  "amountMinor" BETWEEN 1 AND 99999999 AND currency IN ('EGP','USD','EUR','GBP','AED','SAR')
  AND "trialDays" BETWEEN 0 AND 90 AND "graceDays" BETWEEN 0 AND 30);
ALTER TABLE "PlatformSubscription" ADD CONSTRAINT platform_subscription_deadline CHECK ("graceUntil" >= "serviceUntil");
ALTER TABLE "PlatformBillingInvoice" ADD CONSTRAINT platform_invoice_values CHECK (
  "periodEnd" > "periodStart" AND "amountMinor" BETWEEN 1 AND 99999999
  AND currency IN ('EGP','USD','EUR','GBP','AED','SAR') AND ("paidAt" IS NOT NULL) = (status = 'paid'));
ALTER TABLE "PlatformBillingCheckout" ADD CONSTRAINT platform_billing_checkout_values CHECK (
  (status NOT IN ('open','expired','paid') OR "providerOrder" IS NOT NULL)
  AND (status <> 'paid' OR "providerTransaction" IS NOT NULL));
CREATE UNIQUE INDEX platform_invoice_open_subscription ON "PlatformBillingInvoice" ("subscriptionId") WHERE status = 'open';
CREATE UNIQUE INDEX platform_checkout_open_invoice ON "PlatformBillingCheckout" ("invoiceId")
  WHERE status IN ('creating','review','open');

CREATE FUNCTION billing_is_owner(tenant_arg uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $owner$
  SELECT EXISTS (SELECT 1 FROM "OrgMembership" m
    WHERE m."tenantId" = tenant_arg AND m."actorId" = org_actor() AND m."owner" AND m."revokedAt" IS NULL)
$owner$;

CREATE FUNCTION billing_access_allowed(tenant_arg uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $access$
  SELECT NOT EXISTS (
    SELECT 1 FROM "PlatformSubscription" s WHERE s."tenantId" = tenant_arg AND
      (s.status IN ('pending','canceled') OR
        s."serviceUntil" <= CURRENT_TIMESTAMP AND (s."cancelAtEnd" OR s."graceUntil" <= CURRENT_TIMESTAMP))
  )
$access$;

CREATE OR REPLACE FUNCTION org_is_owner(tenant_arg uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
AS $$ SELECT billing_access_allowed(tenant_arg) AND EXISTS (
  SELECT 1 FROM "OrgMembership" m JOIN "OrgTenant" t ON t.id = m."tenantId"
  WHERE m."tenantId" = tenant_arg AND t."platformStatus" = 'active'
  AND m."actorId" = org_actor() AND m."owner" AND m."revokedAt" IS NULL) $$;
CREATE OR REPLACE FUNCTION org_is_member(tenant_arg uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
AS $$ SELECT billing_access_allowed(tenant_arg) AND EXISTS (
  SELECT 1 FROM "OrgMembership" m JOIN "OrgTenant" t ON t.id = m."tenantId"
  WHERE m."tenantId" = tenant_arg AND t."platformStatus" = 'active'
  AND m."actorId" = org_actor() AND m."revokedAt" IS NULL) $$;

CREATE FUNCTION billing_price_catalog()
RETURNS TABLE(id uuid,code text,plan_name text,plan_name_arabic text,money text,minor integer,
  cadence text,trial_days integer,grace_days integer,company_limit integer,branch_limit integer,member_limit integer)
LANGUAGE sql STABLE SECURITY DEFINER AS $catalog$
  SELECT p.id,p.code::text,b.name::text,b."nameArabic"::text,p.currency::text,p."amountMinor",p.interval::text,
    p."trialDays",p."graceDays",b."companyLimit",b."branchLimit",b."memberLimit"
  FROM "PlatformPlanPrice" p JOIN "PlatformPlan" b ON p."planId" = b.id
  WHERE p.active AND b.active ORDER BY b.name,p.interval,p."amountMinor",p.code
$catalog$;

CREATE FUNCTION billing_plan_eligible(tenant_arg uuid,plan_arg uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $eligible$
  SELECT EXISTS (SELECT 1 FROM "PlatformPlan" p WHERE p.id = plan_arg AND p.active
    AND p."companyLimit" >= (SELECT count(*) FROM "OrgCompany" c WHERE c."tenantId" = tenant_arg)
    AND p."branchLimit" >= (SELECT count(*) FROM "OrgBranch" b WHERE b."tenantId" = tenant_arg)
    AND p."memberLimit" >= (SELECT count(*) FROM "OrgMembership" m WHERE m."tenantId" = tenant_arg AND m."revokedAt" IS NULL))
$eligible$;

CREATE FUNCTION billing_find_registration(key_arg uuid) RETURNS TABLE(id uuid,fingerprint text)
LANGUAGE sql STABLE SECURITY DEFINER AS $registration$
  SELECT t.id,t.fingerprint::text FROM "OrgTenant" t WHERE t."founderId" = org_actor() AND t."onboardingKey" = key_arg
$registration$;

CREATE FUNCTION billing_registration_requires_plan() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $requires$
  SELECT EXISTS (SELECT 1 FROM "AuthIdentity" a WHERE a.id = org_actor() AND a."publicRegistration")
$requires$;

CREATE FUNCTION billing_signup_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $signup$
BEGIN
  IF EXISTS (SELECT 1 FROM "AuthIdentity" a WHERE a.id = NEW."founderId" AND a."publicRegistration")
    AND NOT EXISTS (SELECT 1 FROM "PlatformSubscription" s WHERE s."tenantId" = NEW.id) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Public registrations must select a published subscription price';
  END IF;
  RETURN NEW;
END
$signup$;
CREATE CONSTRAINT TRIGGER platform_signup_plan AFTER INSERT ON "OrgTenant" DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION billing_signup_guard();

CREATE FUNCTION billing_start_subscription(tenant_arg uuid,price_arg uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $start$
DECLARE
  chosen "PlatformPlanPrice"%ROWTYPE;
  previous "PlatformSubscription"%ROWTYPE;
  tenant_name text;
  began timestamptz := clock_timestamp();
  deadline timestamptz;
  subscription_id uuid := gen_random_uuid();
BEGIN
  IF billing_is_owner(tenant_arg) IS NOT TRUE THEN RETURN NULL; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(tenant_arg::text,9));
  SELECT * INTO previous FROM "PlatformSubscription" WHERE "tenantId" = tenant_arg;
  IF FOUND THEN
    IF previous."priceId" = price_arg THEN RETURN previous.id; END IF;
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Use a scheduled plan change for the existing subscription';
  END IF;
  SELECT * INTO chosen FROM "PlatformPlanPrice" WHERE id = price_arg AND active;
  SELECT name INTO tenant_name FROM "OrgTenant" WHERE id = tenant_arg AND "platformStatus" = 'active';
  IF chosen.id IS NULL OR tenant_name IS NULL OR billing_plan_eligible(tenant_arg,chosen."planId") IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'The selected plan is unavailable for this organization';
  END IF;
  deadline := began + (chosen."trialDays" * interval '24 hours');
  INSERT INTO "PlatformSubscription" (id,"tenantId","tenantName","priceId",status,"serviceUntil","graceUntil","actorId")
  VALUES (subscription_id,tenant_arg,tenant_name,price_arg,
    (CASE WHEN chosen."trialDays" > 0 THEN 'trialing' ELSE 'pending' END)::"PlatformSubscriptionStatus",
    deadline,deadline + (chosen."graceDays" * interval '24 hours'),org_actor());
  UPDATE "OrgTenant" SET "planId" = chosen."planId" WHERE id = tenant_arg;
  RETURN subscription_id;
END
$start$;

ALTER TABLE "PlatformPlanPrice" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PlatformPlanPrice" FORCE ROW LEVEL SECURITY;
ALTER TABLE "PlatformSubscription" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PlatformSubscription" FORCE ROW LEVEL SECURITY;
ALTER TABLE "PlatformBillingInvoice" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PlatformBillingInvoice" FORCE ROW LEVEL SECURITY;
ALTER TABLE "PlatformBillingCheckout" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PlatformBillingCheckout" FORCE ROW LEVEL SECURITY;
ALTER TABLE "PlatformBillingEvent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PlatformBillingEvent" FORCE ROW LEVEL SECURITY;

GRANT SELECT ON "PlatformPlanPrice","PlatformSubscription","PlatformBillingInvoice","PlatformBillingCheckout" TO erp_platform_organization;
GRANT SELECT,INSERT ON "PlatformPlanPrice" TO erp_platform_operator;
GRANT UPDATE (active) ON "PlatformPlanPrice" TO erp_platform_operator;
GRANT SELECT ON "PlatformSubscription","PlatformBillingInvoice","PlatformBillingEvent" TO erp_platform_operator;

CREATE POLICY platform_price_operator ON "PlatformPlanPrice" TO erp_platform_operator USING (true) WITH CHECK (true);
CREATE POLICY platform_price_owner ON "PlatformPlanPrice" FOR SELECT TO erp_platform_organization USING (
  active OR EXISTS (SELECT 1 FROM "PlatformSubscription" s WHERE "PlatformPlanPrice".id IN (s."priceId",s."nextPriceId"))
  OR EXISTS (SELECT 1 FROM "PlatformBillingInvoice" i WHERE "PlatformPlanPrice".id = i."priceId"));
CREATE POLICY platform_subscription_owner ON "PlatformSubscription" FOR SELECT TO erp_platform_organization
  USING (billing_is_owner("tenantId"));
CREATE POLICY platform_invoice_owner ON "PlatformBillingInvoice" FOR SELECT TO erp_platform_organization
  USING (billing_is_owner("tenantId"));
CREATE POLICY platform_checkout_owner ON "PlatformBillingCheckout" FOR SELECT TO erp_platform_organization
  USING (billing_is_owner("tenantId"));
CREATE POLICY platform_subscription_operator ON "PlatformSubscription" FOR SELECT TO erp_platform_operator USING (true);
CREATE POLICY platform_invoice_operator ON "PlatformBillingInvoice" FOR SELECT TO erp_platform_operator USING (true);
CREATE POLICY platform_event_operator ON "PlatformBillingEvent" FOR SELECT TO erp_platform_operator USING (true);

CREATE TRIGGER platform_billing_event_history BEFORE UPDATE OR DELETE ON "PlatformBillingEvent"
  FOR EACH ROW EXECUTE FUNCTION treasury_transfer_immutable();

DO $scope$ DECLARE ns text := current_schema(); BEGIN
  EXECUTE format('ALTER FUNCTION billing_is_owner(uuid) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION billing_access_allowed(uuid) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION org_is_owner(uuid) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION org_is_member(uuid) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION billing_price_catalog() SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION billing_plan_eligible(uuid,uuid) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION billing_find_registration(uuid) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION billing_registration_requires_plan() SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION billing_signup_guard() SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION billing_start_subscription(uuid,uuid) SET search_path TO pg_catalog, %I',ns);
END $scope$;
REVOKE ALL ON FUNCTION billing_is_owner(uuid),billing_access_allowed(uuid),billing_price_catalog(),
  billing_plan_eligible(uuid,uuid),billing_start_subscription(uuid,uuid),billing_find_registration(uuid),
  billing_registration_requires_plan(),billing_signup_guard() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION billing_is_owner(uuid),billing_start_subscription(uuid,uuid),billing_find_registration(uuid),
  billing_registration_requires_plan() TO erp_platform_organization;

COMMIT;
