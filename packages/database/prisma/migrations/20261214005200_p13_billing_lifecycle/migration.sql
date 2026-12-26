BEGIN;

CREATE FUNCTION billing_plan_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $guard$
DECLARE
  subscribed_plan uuid;
BEGIN
  SELECT p."planId" INTO subscribed_plan FROM "PlatformSubscription" s
  JOIN "PlatformPlanPrice" p ON p.id = s."priceId" WHERE s."tenantId" = NEW.id;
  IF FOUND AND NEW."planId" IS DISTINCT FROM subscribed_plan THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Use billing to change a subscribed organization plan';
  END IF;
  RETURN NEW;
END
$guard$;
CREATE TRIGGER platform_subscription_plan BEFORE UPDATE OF "planId" ON "OrgTenant"
  FOR EACH ROW EXECUTE FUNCTION billing_plan_guard();

CREATE FUNCTION billing_manage_subscription(tenant_arg uuid,action_arg text,price_arg uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $manage$
DECLARE
  current_row "PlatformSubscription"%ROWTYPE;
  chosen "PlatformPlanPrice"%ROWTYPE;
  moment timestamptz := clock_timestamp();
BEGIN
  IF billing_is_owner(tenant_arg) IS NOT TRUE THEN RETURN NULL; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(tenant_arg::text,9));
  SELECT * INTO current_row FROM "PlatformSubscription" WHERE "tenantId" = tenant_arg;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF action_arg = 'cancel' THEN
    IF EXISTS (SELECT 1 FROM "PlatformBillingInvoice" i JOIN "PlatformBillingCheckout" c ON c."invoiceId" = i.id
      WHERE i."subscriptionId" = current_row.id AND i.status = 'open' AND c.status IN ('creating','open','review')) THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Resolve the open checkout before canceling';
    END IF;
    UPDATE "PlatformBillingInvoice" SET status = 'voided' WHERE "subscriptionId" = current_row.id AND status = 'open';
    UPDATE "PlatformSubscription" SET "cancelAtEnd" = true,"nextPriceId" = NULL,"updatedAt" = moment WHERE id = current_row.id;
  ELSIF action_arg = 'resume' THEN
    IF NOT EXISTS (SELECT 1 FROM "OrgTenant" WHERE id = tenant_arg AND "platformStatus" = 'active') THEN RETURN NULL; END IF;
    IF current_row."cancelAtEnd" OR current_row.status = 'canceled' THEN
      UPDATE "PlatformSubscription" SET "cancelAtEnd" = false,"updatedAt" = moment,
        status = CASE WHEN "serviceUntil" <= moment THEN 'pending'::"PlatformSubscriptionStatus" ELSE status END,
        "serviceUntil" = greatest("serviceUntil",moment),"graceUntil" = greatest("graceUntil",moment)
      WHERE id = current_row.id;
    END IF;
  ELSIF action_arg = 'schedule' AND NOT current_row."cancelAtEnd" AND current_row.status <> 'canceled' THEN
    SELECT * INTO chosen FROM "PlatformPlanPrice" WHERE id = price_arg AND active;
    IF chosen.id IS NULL OR billing_plan_eligible(tenant_arg,chosen."planId") IS NOT TRUE
      OR EXISTS (SELECT 1 FROM "PlatformBillingInvoice" WHERE "subscriptionId" = current_row.id AND status = 'open') THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Plan changes require an eligible plan and no open invoice';
    END IF;
    UPDATE "PlatformSubscription" SET "nextPriceId" = CASE WHEN "priceId" = price_arg THEN NULL ELSE price_arg END,"updatedAt" = moment
    WHERE id = current_row.id;
  ELSE
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Invalid subscription transition';
  END IF;
  RETURN current_row.id;
END
$manage$;

CREATE FUNCTION billing_advance_cycle(tenant_arg uuid,request_arg boolean)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $advance$
DECLARE
  current_row "PlatformSubscription"%ROWTYPE;
  chosen "PlatformPlanPrice"%ROWTYPE;
  item uuid;
  moment timestamptz := clock_timestamp();
  first_day timestamptz;
  last_day timestamptz;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(tenant_arg::text,9));
  SELECT * INTO current_row FROM "PlatformSubscription" WHERE "tenantId" = tenant_arg;
  IF NOT FOUND OR current_row.status = 'canceled' THEN RETURN NULL; END IF;
  IF current_row."cancelAtEnd" THEN
    IF current_row."serviceUntil" <= moment THEN
      UPDATE "PlatformSubscription" SET status = 'canceled',"updatedAt" = moment WHERE id = current_row.id;
    END IF;
    RETURN NULL;
  END IF;
  IF NOT request_arg AND current_row."serviceUntil" > moment THEN RETURN NULL; END IF;
  IF NOT EXISTS (SELECT 1 FROM "OrgTenant" WHERE id = tenant_arg AND "platformStatus" = 'active') THEN RETURN NULL; END IF;
  IF current_row.status IN ('trialing','active') AND current_row."serviceUntil" <= moment THEN
    UPDATE "PlatformSubscription" SET status = 'pastDue',"updatedAt" = moment WHERE id = current_row.id;
  END IF;
  SELECT id INTO item FROM "PlatformBillingInvoice" WHERE "subscriptionId" = current_row.id AND status = 'open';
  IF FOUND THEN RETURN item; END IF;
  SELECT * INTO chosen FROM "PlatformPlanPrice" WHERE id = coalesce(current_row."nextPriceId",current_row."priceId");
  IF NOT FOUND OR (chosen.id <> current_row."priceId" AND NOT chosen.active)
    OR billing_plan_eligible(tenant_arg,chosen."planId") IS NOT TRUE THEN RETURN NULL; END IF;
  first_day := greatest(current_row."serviceUntil",moment);
  last_day := ((first_day AT TIME ZONE 'UTC') + (CASE chosen.interval WHEN 'monthly' THEN interval '1 month' ELSE interval '1 year' END)) AT TIME ZONE 'UTC';
  item := gen_random_uuid();
  INSERT INTO "PlatformBillingInvoice" (id,"tenantId","subscriptionId","priceId","periodStart","periodEnd",number,"amountMinor",currency)
  VALUES (item,tenant_arg,current_row.id,chosen.id,first_day,last_day,'ERP-' || replace(item::text,'-',''),chosen."amountMinor",chosen.currency);
  RETURN item;
END
$advance$;

CREATE FUNCTION billing_prepare_invoice(tenant_arg uuid) RETURNS uuid LANGUAGE sql SECURITY DEFINER AS $owner$
  SELECT billing_advance_cycle(tenant_arg,true) WHERE billing_is_owner(tenant_arg)
$owner$;

CREATE FUNCTION billing_claim_checkout(tenant_arg uuid,invoice_arg uuid,key_arg uuid,provider_arg "PaymentProvider",mode_arg "PaymentProviderMode")
RETURNS TABLE(id uuid, fresh boolean, number text, amount_minor integer,currency_code text)
LANGUAGE plpgsql SECURITY DEFINER AS $claim$
DECLARE
  target "PlatformBillingInvoice"%ROWTYPE;
  previous "PlatformBillingCheckout"%ROWTYPE;
  plan_arg uuid;
  checkout_id uuid := gen_random_uuid();
BEGIN
  IF billing_is_owner(tenant_arg) IS NOT TRUE THEN RETURN; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(tenant_arg::text,9));
  SELECT * INTO target FROM "PlatformBillingInvoice" i WHERE (i."tenantId",i.id) = (tenant_arg,invoice_arg);
  IF NOT FOUND THEN RETURN; END IF;
  SELECT * INTO previous FROM "PlatformBillingCheckout" c WHERE (c."tenantId",c."idempotencyKey") = (tenant_arg,key_arg);
  IF FOUND THEN
    IF previous."invoiceId" <> invoice_arg OR previous.provider <> provider_arg OR previous.mode <> mode_arg THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Checkout retry does not match';
    END IF;
    RETURN QUERY SELECT previous.id,false,target.number::text,target."amountMinor",target.currency::text;
    RETURN;
  END IF;
  SELECT p."planId" INTO plan_arg FROM "PlatformPlanPrice" p WHERE p.id = target."priceId";
  IF target.status <> 'open' OR target."periodEnd" <= clock_timestamp() OR plan_arg IS NULL
    OR billing_plan_eligible(tenant_arg,plan_arg) IS NOT TRUE
    OR NOT EXISTS (SELECT 1 FROM "OrgTenant" WHERE "OrgTenant".id = tenant_arg AND "platformStatus" = 'active') THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'This billing invoice is no longer payable';
  END IF;
  INSERT INTO "PlatformBillingCheckout" (id,"tenantId","invoiceId",provider,mode,"idempotencyKey")
  VALUES (checkout_id,tenant_arg,invoice_arg,provider_arg,mode_arg,key_arg);
  RETURN QUERY SELECT checkout_id,true,target.number::text,target."amountMinor",target.currency::text;
END
$claim$;

DO $scope$ DECLARE ns text := current_schema(); BEGIN
  EXECUTE format('ALTER FUNCTION billing_plan_guard() SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION billing_manage_subscription(uuid,text,uuid) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION billing_advance_cycle(uuid,boolean) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION billing_prepare_invoice(uuid) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION billing_claim_checkout(uuid,uuid,uuid,"PaymentProvider","PaymentProviderMode") SET search_path TO pg_catalog, %I',ns);
END $scope$;
REVOKE ALL ON FUNCTION billing_plan_guard(),billing_manage_subscription(uuid,text,uuid),billing_advance_cycle(uuid,boolean),
  billing_prepare_invoice(uuid),billing_claim_checkout(uuid,uuid,uuid,"PaymentProvider","PaymentProviderMode") FROM PUBLIC;
GRANT EXECUTE ON FUNCTION billing_manage_subscription(uuid,text,uuid),billing_prepare_invoice(uuid),
  billing_claim_checkout(uuid,uuid,uuid,"PaymentProvider","PaymentProviderMode") TO erp_platform_organization;

COMMIT;
