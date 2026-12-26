BEGIN;

-- CreateEnum
CREATE TYPE "RepresentativeOperationKind" AS ENUM ('order', 'invoice', 'collection');

-- CreateEnum
CREATE TYPE "RepresentativeVisitStatus" AS ENUM ('scheduled', 'completed', 'cancelled');

-- CreateTable
CREATE TABLE "RepresentativeProfile" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "code" VARCHAR(24) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "locationId" UUID NOT NULL,
    "invoiceJournalId" UUID,
    "cashAccountId" UUID,
    "cashMethodId" UUID,
    "cashJournalId" UUID,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "RepresentativeProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RepresentativeCustomer" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "profileId" UUID NOT NULL,
    "contactId" UUID NOT NULL,
    "priceListId" UUID NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "assignedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RepresentativeCustomer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RepresentativeVisit" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "assignmentId" UUID NOT NULL,
    "scheduledAt" TIMESTAMPTZ(3) NOT NULL,
    "subject" VARCHAR(160) NOT NULL,
    "notes" VARCHAR(1000),
    "status" "RepresentativeVisitStatus" NOT NULL DEFAULT 'scheduled',
    "finishedAt" TIMESTAMPTZ(3),
    "latitude" DECIMAL(9,6),
    "longitude" DECIMAL(9,6),
    "accuracy" DECIMAL(12,2),

    CONSTRAINT "RepresentativeVisit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RepresentativeOperation" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "assignmentId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "kind" "RepresentativeOperationKind" NOT NULL,
    "number" VARCHAR(40),
    "date" DATE NOT NULL,
    "amount" DECIMAL(20,4),
    "currency" CHAR(3) NOT NULL,
    "orderId" UUID,
    "invoiceId" UUID,
    "settlementId" UUID,
    "postingXid" VARCHAR(24),
    "postedAt" TIMESTAMPTZ(3),
    "idempotencyKey" UUID NOT NULL,
    "fingerprint" CHAR(64) NOT NULL,

    CONSTRAINT "RepresentativeOperation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RepresentativeProfile_tenantId_companyId_id_key" ON "RepresentativeProfile"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "rep_profile_scoped_actor_key" ON "RepresentativeProfile"("tenantId", "companyId", "branchId", "actorId");

-- CreateIndex
CREATE UNIQUE INDEX "RepresentativeProfile_tenantId_companyId_code_key" ON "RepresentativeProfile"("tenantId", "companyId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "RepresentativeCustomer_tenantId_companyId_id_key" ON "RepresentativeCustomer"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "rep_assignment_unique_customer" ON "RepresentativeCustomer"("tenantId", "companyId", "profileId", "contactId");

-- CreateIndex
CREATE INDEX "rep_visit_schedule_idx" ON "RepresentativeVisit"("tenantId", "companyId", "assignmentId", "scheduledAt");

-- CreateIndex
CREATE UNIQUE INDEX "RepresentativeVisit_tenantId_companyId_id_key" ON "RepresentativeVisit"("tenantId", "companyId", "id");

-- CreateIndex
CREATE INDEX "rep_operation_history_idx" ON "RepresentativeOperation"("tenantId", "companyId", "assignmentId", "date");

-- CreateIndex
CREATE INDEX "rep_operation_order_idx" ON "RepresentativeOperation"("tenantId", "companyId", "orderId");

-- CreateIndex
CREATE UNIQUE INDEX "RepresentativeOperation_tenantId_companyId_id_key" ON "RepresentativeOperation"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "RepresentativeOperation_tenantId_companyId_idempotencyKey_key" ON "RepresentativeOperation"("tenantId", "companyId", "idempotencyKey");

-- AddForeignKey
ALTER TABLE "RepresentativeProfile" ADD CONSTRAINT "RepresentativeProfile_tenantId_companyId_branchId_fkey" FOREIGN KEY ("tenantId", "companyId", "branchId") REFERENCES "OrgBranch"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RepresentativeProfile" ADD CONSTRAINT "RepresentativeProfile_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "AuthIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RepresentativeProfile" ADD CONSTRAINT "RepresentativeProfile_tenantId_companyId_locationId_fkey" FOREIGN KEY ("tenantId", "companyId", "locationId") REFERENCES "StockLocation"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RepresentativeProfile" ADD CONSTRAINT "RepresentativeProfile_tenantId_companyId_invoiceJournalId_fkey" FOREIGN KEY ("tenantId", "companyId", "invoiceJournalId") REFERENCES "LedgerJournal"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RepresentativeProfile" ADD CONSTRAINT "RepresentativeProfile_tenantId_companyId_cashAccountId_fkey" FOREIGN KEY ("tenantId", "companyId", "cashAccountId") REFERENCES "TreasuryAccount"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RepresentativeProfile" ADD CONSTRAINT "RepresentativeProfile_tenantId_companyId_cashMethodId_fkey" FOREIGN KEY ("tenantId", "companyId", "cashMethodId") REFERENCES "TreasuryMethod"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RepresentativeProfile" ADD CONSTRAINT "RepresentativeProfile_tenantId_companyId_cashJournalId_fkey" FOREIGN KEY ("tenantId", "companyId", "cashJournalId") REFERENCES "LedgerJournal"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RepresentativeCustomer" ADD CONSTRAINT "RepresentativeCustomer_tenantId_companyId_profileId_fkey" FOREIGN KEY ("tenantId", "companyId", "profileId") REFERENCES "RepresentativeProfile"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RepresentativeCustomer" ADD CONSTRAINT "RepresentativeCustomer_tenantId_companyId_contactId_fkey" FOREIGN KEY ("tenantId", "companyId", "contactId") REFERENCES "TradeContact"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RepresentativeCustomer" ADD CONSTRAINT "RepresentativeCustomer_tenantId_companyId_priceListId_fkey" FOREIGN KEY ("tenantId", "companyId", "priceListId") REFERENCES "CatalogPriceList"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RepresentativeVisit" ADD CONSTRAINT "RepresentativeVisit_tenantId_companyId_assignmentId_fkey" FOREIGN KEY ("tenantId", "companyId", "assignmentId") REFERENCES "RepresentativeCustomer"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RepresentativeOperation" ADD CONSTRAINT "RepresentativeOperation_tenantId_companyId_assignmentId_fkey" FOREIGN KEY ("tenantId", "companyId", "assignmentId") REFERENCES "RepresentativeCustomer"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RepresentativeOperation" ADD CONSTRAINT "RepresentativeOperation_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "AuthIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RepresentativeOperation" ADD CONSTRAINT "RepresentativeOperation_tenantId_companyId_orderId_fkey" FOREIGN KEY ("tenantId", "companyId", "orderId") REFERENCES "SalesDocument"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RepresentativeOperation" ADD CONSTRAINT "RepresentativeOperation_tenantId_companyId_invoiceId_fkey" FOREIGN KEY ("tenantId", "companyId", "invoiceId") REFERENCES "SalesInvoice"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RepresentativeOperation" ADD CONSTRAINT "RepresentativeOperation_tenantId_companyId_settlementId_fkey" FOREIGN KEY ("tenantId", "companyId", "settlementId") REFERENCES "TreasurySettlement"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION rep_scope(tenant_arg uuid,company_arg uuid,branch_arg uuid,action_arg text,discover_arg boolean DEFAULT false)
RETURNS boolean LANGUAGE sql STABLE AS $rep$
  SELECT tenant_arg = org_tenant() AND company_arg = org_company()
    AND org_feature_permitted(tenant_arg,'representatives')
    AND org_can(tenant_arg,'representatives.view',company_arg,branch_arg,discover_arg)
    AND (action_arg = 'view' OR org_can(tenant_arg,'representatives.' || action_arg,company_arg,branch_arg,discover_arg))
$rep$;

CREATE FUNCTION rep_actor_eligible(tenant_arg uuid,company_arg uuid,branch_arg uuid,actor_arg uuid)
RETURNS boolean LANGUAGE sql STABLE AS $rep$
  SELECT EXISTS (SELECT FROM "OrgMembership" m WHERE m."tenantId" = tenant_arg AND m."actorId" = actor_arg AND m."revokedAt" IS NULL
    AND (m.owner OR EXISTS (
      SELECT FROM "OrgGrant" g JOIN "OrgRole" r ON r."tenantId" = g."tenantId" AND r.id = g."roleId"
      WHERE g."tenantId" = m."tenantId" AND g."actorId" = m."actorId" AND g."revokedAt" IS NULL
        AND (g."companyId" IS NULL OR g."companyId" = company_arg) AND (g."branchId" IS NULL OR g."branchId" = branch_arg)
        AND 'representatives.view' = ANY(r.permissions)
    )))
$rep$;

CREATE FUNCTION rep_profile_access(tenant_arg uuid,company_arg uuid,profile_arg uuid,action_arg text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $rep$
  SELECT EXISTS (SELECT FROM "RepresentativeProfile" p WHERE p."tenantId" = tenant_arg AND p."companyId" = company_arg AND p.id = profile_arg
    AND rep_scope(tenant_arg,company_arg,p."branchId",action_arg)
    AND (rep_scope(tenant_arg,company_arg,p."branchId",'admin') OR (p.active AND p."actorId" = org_actor())))
$rep$;

CREATE FUNCTION rep_assignment_access(tenant_arg uuid,company_arg uuid,assignment_arg uuid,action_arg text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $rep$
  SELECT EXISTS (
    SELECT FROM "RepresentativeCustomer" a WHERE a."tenantId" = tenant_arg AND a."companyId" = company_arg AND a.id = assignment_arg
      AND rep_profile_access(tenant_arg,company_arg,a."profileId",action_arg) AND (action_arg IN ('view','admin') OR a.active)
  )
$rep$;

ALTER TABLE "RepresentativeProfile" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RepresentativeProfile" FORCE ROW LEVEL SECURITY;
ALTER TABLE "RepresentativeCustomer" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RepresentativeCustomer" FORCE ROW LEVEL SECURITY;
ALTER TABLE "RepresentativeVisit" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RepresentativeVisit" FORCE ROW LEVEL SECURITY;
ALTER TABLE "RepresentativeOperation" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RepresentativeOperation" FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT,UPDATE ON "RepresentativeProfile","RepresentativeCustomer","RepresentativeVisit" TO erp_platform_organization;
GRANT SELECT ON "RepresentativeOperation" TO erp_platform_organization;
CREATE POLICY rep_profile_read ON "RepresentativeProfile" FOR SELECT TO erp_platform_organization USING (rep_profile_access("tenantId","companyId",id,'view'));
CREATE POLICY rep_profile_add ON "RepresentativeProfile" FOR INSERT TO erp_platform_organization WITH CHECK (rep_scope("tenantId","companyId","branchId",'admin'));
CREATE POLICY rep_profile_edit ON "RepresentativeProfile" FOR UPDATE TO erp_platform_organization USING (rep_scope("tenantId","companyId","branchId",'admin'));
CREATE POLICY rep_customer_read ON "RepresentativeCustomer" FOR SELECT TO erp_platform_organization USING (rep_profile_access("tenantId","companyId","profileId",'view'));
CREATE POLICY rep_customer_add ON "RepresentativeCustomer" FOR INSERT TO erp_platform_organization WITH CHECK (rep_profile_access("tenantId","companyId","profileId",'admin'));
CREATE POLICY rep_customer_edit ON "RepresentativeCustomer" FOR UPDATE TO erp_platform_organization USING (rep_profile_access("tenantId","companyId","profileId",'admin'));
CREATE POLICY rep_visit_read ON "RepresentativeVisit" FOR SELECT TO erp_platform_organization USING (rep_assignment_access("tenantId","companyId","assignmentId",'view'));
CREATE POLICY rep_visit_add ON "RepresentativeVisit" FOR INSERT TO erp_platform_organization WITH CHECK (rep_assignment_access("tenantId","companyId","assignmentId",'visit'));
CREATE POLICY rep_visit_edit ON "RepresentativeVisit" FOR UPDATE TO erp_platform_organization USING (rep_assignment_access("tenantId","companyId","assignmentId",'visit'));
CREATE POLICY rep_operation_read ON "RepresentativeOperation" FOR SELECT TO erp_platform_organization
  USING ("postedAt" IS NOT NULL AND rep_assignment_access("tenantId","companyId","assignmentId",'view'));

ALTER TABLE "RepresentativeProfile" ADD CONSTRAINT rep_cash_setup_all_or_none CHECK (
  ("cashAccountId" IS NULL AND "cashMethodId" IS NULL AND "cashJournalId" IS NULL)
  OR ("cashAccountId" IS NOT NULL AND "cashMethodId" IS NOT NULL AND "cashJournalId" IS NOT NULL)
);
ALTER TABLE "RepresentativeVisit" ADD CONSTRAINT rep_visit_state CHECK (
  ("finishedAt" IS NULL) = (status = 'scheduled') AND
  (("latitude" IS NULL AND "longitude" IS NULL AND "accuracy" IS NULL)
    OR (status = 'completed' AND "latitude" IS NOT NULL AND "longitude" IS NOT NULL AND "accuracy" IS NOT NULL
      AND "latitude" BETWEEN -90 AND 90 AND "longitude" BETWEEN -180 AND 180 AND "accuracy" >= 0))
);
ALTER TABLE "RepresentativeOperation" ADD CONSTRAINT rep_operation_state CHECK (
  ("postedAt" IS NULL AND "postingXid" IS NOT NULL)
  OR ("postedAt" IS NOT NULL AND "postingXid" IS NULL AND number IS NOT NULL AND amount IS NOT NULL AND amount >= 0
    AND ((kind = 'order' AND "orderId" IS NOT NULL AND "invoiceId" IS NULL AND "settlementId" IS NULL) OR
      (kind = 'invoice' AND "orderId" IS NOT NULL AND "invoiceId" IS NOT NULL AND "settlementId" IS NULL) OR
      (kind = 'collection' AND "invoiceId" IS NOT NULL AND "settlementId" IS NOT NULL)))
);
CREATE UNIQUE INDEX rep_operation_in_progress ON "RepresentativeOperation"("postingXid") WHERE "postingXid" IS NOT NULL;

CREATE FUNCTION rep_profile_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $rep$
BEGIN
  PERFORM ledger_lock(NEW."companyId");
  IF TG_OP = 'UPDATE' AND (NEW.id,NEW."tenantId",NEW."companyId",NEW."branchId",NEW."actorId",NEW.code)
    IS DISTINCT FROM (OLD.id,OLD."tenantId",OLD."companyId",OLD."branchId",OLD."actorId",OLD.code) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Representative identity and branch are immutable';
  END IF;
  IF NEW.active AND (NOT rep_actor_eligible(NEW."tenantId",NEW."companyId",NEW."branchId",NEW."actorId") OR NOT EXISTS (
    SELECT FROM "StockLocation" l JOIN "StockWarehouse" w ON w."tenantId" = l."tenantId" AND w."companyId" = l."companyId" AND w.id = l."warehouseId"
    WHERE l."tenantId" = NEW."tenantId" AND l."companyId" = NEW."companyId" AND l.id = NEW."locationId" AND l.active AND w.active AND w."branchId" = NEW."branchId"
  )) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Select an eligible representative and branch stock location'; END IF;
  IF NEW.active AND NEW."invoiceJournalId" IS NOT NULL AND NOT EXISTS (
    SELECT FROM "LedgerJournal" j WHERE j."tenantId" = NEW."tenantId" AND j."companyId" = NEW."companyId" AND j.id = NEW."invoiceJournalId" AND j.type = 'sales'
  ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Select a sales journal for invoices'; END IF;
  IF NEW.active AND NEW."cashAccountId" IS NOT NULL AND NOT EXISTS (
    SELECT FROM "TreasuryAccount" a JOIN "TreasuryMethod" m ON m."tenantId" = a."tenantId" AND m."companyId" = a."companyId"
    JOIN "LedgerJournal" j ON j."tenantId" = a."tenantId" AND j."companyId" = a."companyId"
    WHERE a."tenantId" = NEW."tenantId" AND a."companyId" = NEW."companyId" AND a."branchId" = NEW."branchId"
      AND a.id = NEW."cashAccountId" AND a.kind = 'cash' AND a.active AND m.id = NEW."cashMethodId" AND m.kind = 'cash' AND m.active
      AND j.id = NEW."cashJournalId" AND j.type = 'cash'
  ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Select eligible branch cash collection settings'; END IF;
  RETURN NEW;
END
$rep$;
CREATE TRIGGER rep_profile_valid BEFORE INSERT OR UPDATE ON "RepresentativeProfile" FOR EACH ROW EXECUTE FUNCTION rep_profile_guard();

CREATE FUNCTION rep_assignment_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $rep$
BEGIN
  PERFORM ledger_lock(NEW."companyId");
  IF TG_OP = 'UPDATE' AND (NEW.id,NEW."tenantId",NEW."companyId",NEW."profileId",NEW."contactId",NEW."assignedAt")
    IS DISTINCT FROM (OLD.id,OLD."tenantId",OLD."companyId",OLD."profileId",OLD."contactId",OLD."assignedAt") THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Customer assignment identity is immutable';
  END IF;
  IF NEW.active AND NOT EXISTS (
    SELECT FROM "TradeContact" c JOIN "CatalogPriceList" pl ON pl."tenantId" = c."tenantId" AND pl."companyId" = c."companyId"
    JOIN "OrgCompany" co ON co."tenantId" = c."tenantId" AND co.id = c."companyId"
    WHERE c."tenantId" = NEW."tenantId" AND c."companyId" = NEW."companyId" AND c.id = NEW."contactId" AND c.active AND c.customer
      AND pl.id = NEW."priceListId" AND pl.active AND pl.currency = co."baseCurrency"
  ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Use an active customer and base-currency price list'; END IF;
  RETURN NEW;
END
$rep$;
CREATE TRIGGER rep_assignment_valid BEFORE INSERT OR UPDATE ON "RepresentativeCustomer" FOR EACH ROW EXECUTE FUNCTION rep_assignment_guard();

CREATE FUNCTION rep_visit_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $rep$
DECLARE
  branch_arg uuid;
BEGIN
  PERFORM ledger_lock(NEW."companyId");
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'scheduled' THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Visits start as scheduled'; END IF;
  ELSIF OLD.status <> 'scheduled' OR (NEW.id,NEW."tenantId",NEW."companyId",NEW."assignmentId",NEW."scheduledAt",NEW.subject)
    IS DISTINCT FROM (OLD.id,OLD."tenantId",OLD."companyId",OLD."assignmentId",OLD."scheduledAt",OLD.subject) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Visit schedule identity and finished visits are immutable';
  END IF;
  IF NEW.latitude IS NOT NULL THEN
    SELECT p."branchId" INTO branch_arg FROM "RepresentativeCustomer" a JOIN "RepresentativeProfile" p
      ON p."tenantId" = a."tenantId" AND p."companyId" = a."companyId" AND p.id = a."profileId"
    WHERE a."tenantId" = NEW."tenantId" AND a."companyId" = NEW."companyId" AND a.id = NEW."assignmentId";
    IF rep_scope(NEW."tenantId",NEW."companyId",branch_arg,'location') IS NOT TRUE THEN
      RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Visit location is unavailable';
    END IF;
  END IF;
  RETURN NEW;
END
$rep$;
CREATE TRIGGER rep_visit_valid BEFORE INSERT OR UPDATE ON "RepresentativeVisit" FOR EACH ROW EXECUTE FUNCTION rep_visit_guard();

CREATE FUNCTION rep_admin_options(tenant_arg uuid,company_arg uuid,branch_arg uuid,resource_arg text,search_arg text)
RETURNS TABLE(id uuid,code text,name text) LANGUAGE sql STABLE SECURITY DEFINER AS $rep$
  WITH options AS (
    SELECT m."actorId" AS id, ''::text AS code,m.email AS name FROM "OrgMembership" m
      WHERE resource_arg = 'members' AND m."tenantId" = tenant_arg AND rep_actor_eligible(tenant_arg,company_arg,branch_arg,m."actorId")
    UNION ALL SELECT l.id,l.code,l.name FROM "StockLocation" l JOIN "StockWarehouse" w USING ("tenantId","companyId")
      WHERE resource_arg = 'locations' AND l."tenantId" = tenant_arg AND l."companyId" = company_arg AND l."warehouseId" = w.id
        AND w."branchId" = branch_arg AND w.active AND l.active
    UNION ALL SELECT c.id,c.code,c.name FROM "TradeContact" c
      WHERE resource_arg = 'customers' AND c."tenantId" = tenant_arg AND c."companyId" = company_arg AND c.active AND c.customer
    UNION ALL SELECT p.id,p.code,p.name FROM "CatalogPriceList" p JOIN "OrgCompany" c ON c."tenantId" = p."tenantId" AND c.id = p."companyId"
      WHERE resource_arg = 'price-lists' AND p."tenantId" = tenant_arg AND p."companyId" = company_arg AND p.active AND p.currency = c."baseCurrency"
    UNION ALL SELECT j.id,j.code,j.name FROM "LedgerJournal" j
      WHERE j."tenantId" = tenant_arg AND j."companyId" = company_arg
        AND ((resource_arg = 'sales-journals' AND j.type = 'sales') OR (resource_arg = 'cash-journals' AND j.type = 'cash'))
    UNION ALL SELECT a.id,a.code,a.name FROM "TreasuryAccount" a
      WHERE resource_arg = 'cash-accounts' AND a."tenantId" = tenant_arg AND a."companyId" = company_arg AND a.active AND a.kind = 'cash' AND a."branchId" = branch_arg
    UNION ALL SELECT m.id,m.code,m.name FROM "TreasuryMethod" m
      WHERE resource_arg = 'cash-methods' AND m."tenantId" = tenant_arg AND m."companyId" = company_arg AND m.active AND m.kind = 'cash'
  )
  SELECT o.id,o.code::text,o.name::text FROM options o
  WHERE rep_scope(tenant_arg,company_arg,branch_arg,'admin')
    AND (search_arg = '' OR strpos(lower(o.code || ' ' || o.name),lower(search_arg)) > 0)
  ORDER BY o.name,o.id LIMIT 100
$rep$;

CREATE FUNCTION rep_customer_cards(tenant_arg uuid,company_arg uuid,profile_arg uuid)
RETURNS TABLE(id uuid,"contactId" uuid,code text,name text,email text,phone text,active boolean,"priceListId" uuid)
LANGUAGE sql STABLE SECURITY DEFINER AS $rep$
  SELECT a.id,c.id,c.code::text,c.name::text,c.email::text,c.phone::text,a.active AND c.active,a."priceListId"
  FROM "RepresentativeCustomer" a JOIN "TradeContact" c ON c."tenantId" = a."tenantId" AND c."companyId" = a."companyId" AND c.id = a."contactId"
  WHERE a."tenantId" = tenant_arg AND a."companyId" = company_arg AND a."profileId" = profile_arg AND (a.active OR rep_profile_access(tenant_arg,company_arg,profile_arg,'admin')) AND rep_profile_access(tenant_arg,company_arg,profile_arg,'view')
  ORDER BY c.name,a.id
$rep$;

CREATE FUNCTION rep_catalog(tenant_arg uuid,company_arg uuid,assignment_arg uuid,search_arg text)
RETURNS TABLE(id uuid,"unitId" uuid,sku text,name text,unit text,price text,available text)
LANGUAGE sql STABLE SECURITY DEFINER AS $rep$
  SELECT p.id,p."unitId",p.sku::text,p.name::text,u.code::text,c.amount::text,
    CASE WHEN p.kind = 'service' OR NOT org_feature_permitted(tenant_arg,'inventory') THEN NULL ELSE coalesce(b."onHand"-b.reserved,0)::text END
  FROM "RepresentativeCustomer" a JOIN "RepresentativeProfile" r ON r."tenantId" = a."tenantId" AND r."companyId" = a."companyId" AND r.id = a."profileId"
  JOIN "CatalogPrice" c ON c."tenantId" = a."tenantId" AND c."companyId" = a."companyId" AND c."listId" = a."priceListId"
  JOIN "CatalogPriceList" pl ON pl."tenantId" = c."tenantId" AND pl."companyId" = c."companyId" AND pl.id = c."listId" AND pl.active
  JOIN "CatalogProduct" p ON p."tenantId" = c."tenantId" AND p."companyId" = c."companyId" AND p.id = c."productId"
  JOIN "CatalogUnit" u ON u."tenantId" = p."tenantId" AND u."companyId" = p."companyId" AND u.id = p."unitId"
  LEFT JOIN "StockBalance" b ON b."tenantId" = p."tenantId" AND b."companyId" = p."companyId" AND b."productId" = p.id AND b."locationId" = r."locationId"
  WHERE a."tenantId" = tenant_arg AND a."companyId" = company_arg AND a.id = assignment_arg AND a.active AND r.active
    AND rep_assignment_access(tenant_arg,company_arg,assignment_arg,'view') AND p.active AND c.active AND u.active
    AND (search_arg = '' OR strpos(lower(p.sku || ' ' || p.name),lower(search_arg)) > 0)
  ORDER BY p.sku,p.id LIMIT 100
$rep$;

CREATE FUNCTION rep_billable(tenant_arg uuid,company_arg uuid,assignment_arg uuid,order_arg uuid)
RETURNS TABLE(id uuid,number text,product text,quantity text)
LANGUAGE sql STABLE SECURITY DEFINER AS $rep$
  SELECT l.id,s.number::text,o."snapshotName"::text,remaining.qty::text
  FROM "RepresentativeOperation" r JOIN "SalesShipment" s ON s."tenantId" = r."tenantId" AND s."companyId" = r."companyId" AND s."orderId" = r."orderId"
  JOIN "SalesShipmentLine" l ON l."tenantId" = s."tenantId" AND l."companyId" = s."companyId" AND l."shipmentId" = s.id
  JOIN "SalesLine" o ON o."tenantId" = l."tenantId" AND o."companyId" = l."companyId" AND o.id = l."orderLineId"
  CROSS JOIN LATERAL (
    SELECT l.quantity - coalesce((SELECT sum(outbound.quantity) FROM "SalesInvoiceLine" outbound
      WHERE outbound."tenantId" = r."tenantId" AND outbound."companyId" = r."companyId"
        AND outbound."deliveryLineId" = l.id AND outbound."originalLineId" IS NULL),0)
      - coalesce((SELECT sum(back.quantity) FROM "SalesShipmentLine" back WHERE back."tenantId" = r."tenantId" AND back."companyId" = r."companyId"
        AND back."originalLineId" = l.id),0) AS qty
  ) remaining
  WHERE r."tenantId" = tenant_arg AND r."companyId" = company_arg AND r."assignmentId" = assignment_arg AND r."orderId" = order_arg
    AND r.kind = 'order' AND r."postedAt" IS NOT NULL AND s.kind = 'delivery' AND remaining.qty > 0
    AND rep_assignment_access(tenant_arg,company_arg,assignment_arg,'invoice')
  ORDER BY s.number,l.id
$rep$;

CREATE FUNCTION rep_open_invoices(tenant_arg uuid,company_arg uuid,assignment_arg uuid)
RETURNS TABLE(id uuid,number text,date date,balance text)
LANGUAGE sql STABLE SECURITY DEFINER AS $rep$
  SELECT i.id,i.doc_number,i.doc_date,i.open_amount::text
  FROM "RepresentativeCustomer" a JOIN LATERAL treasury_open_documents(tenant_arg,company_arg,'collection',CURRENT_DATE,NULL) i
    ON i.contact_id = a."contactId"
  WHERE a."tenantId" = tenant_arg AND a."companyId" = company_arg AND a.id = assignment_arg AND a.active
    AND rep_assignment_access(tenant_arg,company_arg,assignment_arg,'collect') AND i.open_amount > 0 AND i.ledger_id IS NOT NULL
  ORDER BY i.due_date,i.id LIMIT 100
$rep$;

CREATE FUNCTION rep_operation_info(tenant_arg uuid,company_arg uuid,operation_arg uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER AS $rep$
  SELECT jsonb_build_object('id',r.id,'assignmentId',r."assignmentId",'name',c.name,'kind',r.kind,'number',r.number,'date',r.date,
    'amount',r.amount::text,'currency',r.currency,'orderId',r."orderId",'invoiceId',r."invoiceId",'settlementId',r."settlementId",
    'orderStatus',s.status,'postedAt',r."postedAt",'receiptReference',settlement.reference)
  FROM "RepresentativeOperation" r JOIN "RepresentativeCustomer" a
    ON a."tenantId" = r."tenantId" AND a."companyId" = r."companyId" AND a.id = r."assignmentId"
  JOIN "TradeContact" c ON c."tenantId" = a."tenantId" AND c."companyId" = a."companyId" AND c.id = a."contactId"
  LEFT JOIN "SalesDocument" s ON s.id = r."orderId"
  LEFT JOIN "TreasurySettlement" settlement ON settlement.id = r."settlementId"
  WHERE r."tenantId" = tenant_arg AND r."companyId" = company_arg AND r.id = operation_arg AND r."postedAt" IS NOT NULL
    AND rep_assignment_access(tenant_arg,company_arg,r."assignmentId",'view')
$rep$;

CREATE FUNCTION rep_operation_context(tenant_arg uuid,company_arg uuid,branch_arg uuid,kind_arg text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $rep$
  SELECT pg_current_xact_id_if_assigned() IS NOT NULL AND EXISTS (
    SELECT FROM "RepresentativeOperation" r JOIN "RepresentativeCustomer" a
      ON a."tenantId" = r."tenantId" AND a."companyId" = r."companyId" AND a.id = r."assignmentId"
    JOIN "RepresentativeProfile" p ON p."tenantId" = a."tenantId" AND p."companyId" = a."companyId" AND p.id = a."profileId"
    WHERE r."tenantId" = tenant_arg AND r."companyId" = company_arg AND r."actorId" = org_actor() AND r.kind::text = kind_arg
      AND r."postedAt" IS NULL AND r."postingXid" = pg_current_xact_id_if_assigned()::text
      AND (branch_arg IS NULL OR p."branchId" = branch_arg)
  )
$rep$;

CREATE OR REPLACE FUNCTION sales_scope(tenant_arg uuid, company_arg uuid, action_arg text)
RETURNS boolean LANGUAGE sql STABLE AS $scope$
  SELECT tenant_arg = org_tenant() AND company_arg = org_company()
    AND org_feature_permitted(tenant_arg,'sales')
    AND (
      (org_can(tenant_arg,'sales.view',company_arg,NULL,false)
        AND (action_arg = 'view' OR org_can(tenant_arg,'sales.' || action_arg,company_arg,NULL,false)))
      OR (action_arg IN ('view','create','update','approve','post') AND pos_posting_context(tenant_arg,company_arg,NULL,'any'))
      OR (action_arg IN ('view','create') AND crm_quote_context(tenant_arg,company_arg))
      OR (action_arg IN ('view','create','update') AND rep_operation_context(tenant_arg,company_arg,NULL,'order'))
      OR (action_arg IN ('view','post') AND rep_operation_context(tenant_arg,company_arg,NULL,'invoice'))
    )
$scope$;

CREATE OR REPLACE FUNCTION treasury_scope(tenant_arg uuid,company_arg uuid,branch_arg uuid,action_arg text,discover_arg boolean)
RETURNS boolean LANGUAGE sql STABLE AS $scope$
  SELECT tenant_arg = org_tenant() AND company_arg = org_company()
    AND org_feature_permitted(tenant_arg,'payments') AND org_feature_permitted(tenant_arg,'accounting')
    AND (
      (org_can(tenant_arg,'payments.view',company_arg,branch_arg,discover_arg)
        AND (action_arg = 'view' OR org_can(tenant_arg,'payments.' || action_arg,company_arg,branch_arg,discover_arg)))
      OR (action_arg IN ('view','post','reverse') AND pos_posting_context(tenant_arg,company_arg,branch_arg,
        CASE WHEN action_arg = 'reverse' THEN 'refund' ELSE 'any' END))
      OR (action_arg IN ('view','post') AND rep_operation_context(tenant_arg,company_arg,branch_arg,'collection'))
    )
$scope$;

CREATE FUNCTION rep_post_operation(tenant_arg uuid,company_arg uuid,assignment_arg uuid,kind_arg "RepresentativeOperationKind",
  day_arg date,key_arg uuid,fingerprint_arg text,target_arg uuid,amount_arg numeric,reference_arg text,payload jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $rep$
DECLARE
  a "RepresentativeCustomer"%ROWTYPE;
  p "RepresentativeProfile"%ROWTYPE;
  co "OrgCompany"%ROWTYPE;
  prior "RepresentativeOperation"%ROWTYPE;
  operation_id uuid := gen_random_uuid();
  order_id uuid;
  invoice_id uuid;
  settlement_id uuid;
  operation_number text;
  operation_amount numeric;
  items jsonb;
  permission text := CASE WHEN kind_arg = 'collection' THEN 'collect' ELSE kind_arg::text END;
BEGIN
  PERFORM ledger_lock(company_arg);
  SELECT * INTO a FROM "RepresentativeCustomer" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND id = assignment_arg;
  IF NOT FOUND OR NOT a.active THEN RETURN NULL; END IF;
  SELECT * INTO p FROM "RepresentativeProfile" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND id = a."profileId";
  IF NOT FOUND OR p."actorId" <> org_actor() OR NOT p.active OR rep_scope(tenant_arg,company_arg,p."branchId",permission) IS NOT TRUE THEN RETURN NULL; END IF;
  SELECT * INTO prior FROM "RepresentativeOperation" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "idempotencyKey" = key_arg;
  IF FOUND THEN
    IF prior.fingerprint <> fingerprint_arg OR prior."actorId" <> org_actor() THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Representative replay differs from the original';
    END IF;
    RETURN prior.id;
  END IF;
  SELECT * INTO co FROM "OrgCompany" WHERE "tenantId" = tenant_arg AND id = company_arg;
  IF day_arg > (clock_timestamp() AT TIME ZONE co."timeZone")::date OR NOT EXISTS (
    SELECT FROM "TradeContact" c WHERE c."tenantId" = tenant_arg AND c."companyId" = company_arg AND c.id = a."contactId" AND c.active AND c.customer
  ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Use an active customer and current or past business date'; END IF;
  INSERT INTO "RepresentativeOperation"(id,"tenantId","companyId","assignmentId","actorId",kind,date,currency,"postingXid","idempotencyKey",fingerprint)
    VALUES(operation_id,tenant_arg,company_arg,assignment_arg,org_actor(),kind_arg,day_arg,co."baseCurrency",pg_current_xact_id()::text,key_arg,fingerprint_arg);

  IF kind_arg = 'order' THEN
    IF jsonb_array_length(payload) NOT BETWEEN 1 AND 100 OR EXISTS (
      SELECT FROM jsonb_array_elements(payload) line
      WHERE NOT EXISTS (SELECT FROM "CatalogProduct" p WHERE p."tenantId" = tenant_arg AND p."companyId" = company_arg
        AND p.id = (line->>'productId')::uuid AND p."unitId" = (line->>'unitId')::uuid AND p.active)
    ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Use active catalog products and base units'; END IF;
    SELECT jsonb_agg(jsonb_build_object('productId',line.item->'productId','unitId',line.item->'unitId','quantity',line.item->'quantity')
      ORDER BY line.ordinal) INTO items FROM jsonb_array_elements(payload) WITH ORDINALITY line(item,ordinal);
    order_id := sales_create_document(tenant_arg,company_arg,'order',gen_random_uuid(),fingerprint_arg,a."contactId",NULL,a."priceListId",
      day_arg,NULL,co."baseCurrency",reference_arg,items);
    IF EXISTS (
      SELECT FROM jsonb_array_elements(payload) WITH ORDINALITY line(item,ordinal) JOIN "SalesLine" s ON s."documentId" = order_id AND s.position = line.ordinal
      WHERE s."unitPrice" IS DISTINCT FROM (line.item->>'expectedPrice')::numeric
    ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Refresh the assigned customer prices before replaying the order'; END IF;
    PERFORM sales_change_status(tenant_arg,company_arg,order_id,'submitted');
    SELECT s.number,(SELECT sum(l.total) FROM "SalesLine" l WHERE l."documentId" = s.id)
      INTO operation_number,operation_amount FROM "SalesDocument" s WHERE s.id = order_id;
  ELSIF kind_arg = 'invoice' THEN
    IF p."invoiceJournalId" IS NULL OR NOT EXISTS (
      SELECT FROM "RepresentativeOperation" r WHERE r."tenantId" = tenant_arg AND r."companyId" = company_arg AND r."assignmentId" = a.id
        AND r.kind = 'order' AND r."orderId" = target_arg AND r."postedAt" IS NOT NULL
    ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Use a configured journal and an order from this assignment'; END IF;
    order_id := target_arg;
    invoice_id := sales_post_invoice(tenant_arg,company_arg,order_id,NULL,gen_random_uuid(),fingerprint_arg,
      day_arg,reference_arg,p."invoiceJournalId",payload);
    SELECT i.number,i."baseTotal" INTO operation_number,operation_amount FROM "SalesInvoice" i WHERE i.id = invoice_id;
  ELSE
    IF p."cashAccountId" IS NULL OR NOT EXISTS (
      SELECT FROM treasury_open_documents(tenant_arg,company_arg,'collection',day_arg,target_arg) i
      WHERE i.contact_id = a."contactId" AND i.open_amount > 0 AND i.open_amount >= amount_arg
    ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Use a configured deposit account and eligible customer invoice'; END IF;
    invoice_id := target_arg;
    SELECT i."orderId" INTO order_id FROM "SalesInvoice" i WHERE i.id = invoice_id;
    settlement_id := treasury_post_settlement(tenant_arg,company_arg,'collection',p."cashAccountId",p."cashMethodId",p."cashJournalId",
      NULL,NULL,day_arg,reference_arg,amount_arg,gen_random_uuid(),fingerprint_arg,
      jsonb_build_array(jsonb_build_object('documentId',target_arg,'amount',amount_arg)));
    SELECT s.number,s.amount INTO operation_number,operation_amount FROM "TreasurySettlement" s WHERE s.id = settlement_id;
  END IF;
  IF operation_number IS NULL THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'The representative operation could not post'; END IF;
  UPDATE "RepresentativeOperation" SET number = operation_number,amount = operation_amount,"orderId" = order_id,
    "invoiceId" = invoice_id,"settlementId" = settlement_id,"postingXid" = NULL,"postedAt" = clock_timestamp() WHERE id = operation_id;
  RETURN operation_id;
END
$rep$;

DO $scope$ DECLARE ns text := current_schema(); BEGIN
  EXECUTE format('ALTER FUNCTION rep_scope(uuid,uuid,uuid,text,boolean) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION rep_profile_access(uuid,uuid,uuid,text) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION rep_assignment_access(uuid,uuid,uuid,text) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION rep_admin_options(uuid,uuid,uuid,text,text) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION rep_customer_cards(uuid,uuid,uuid) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION rep_catalog(uuid,uuid,uuid,text) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION rep_billable(uuid,uuid,uuid,uuid) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION rep_open_invoices(uuid,uuid,uuid) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION rep_operation_info(uuid,uuid,uuid) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION rep_operation_context(uuid,uuid,uuid,text) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION rep_post_operation(uuid,uuid,uuid,"RepresentativeOperationKind",date,uuid,text,uuid,numeric,text,jsonb) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION rep_actor_eligible(uuid,uuid,uuid,uuid) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION rep_profile_guard() SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION rep_assignment_guard() SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION rep_visit_guard() SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION sales_scope(uuid,uuid,text) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION treasury_scope(uuid,uuid,uuid,text,boolean) SET search_path TO pg_catalog, %I',ns);
END $scope$;
REVOKE ALL ON FUNCTION rep_scope(uuid,uuid,uuid,text,boolean),
  rep_profile_access(uuid,uuid,uuid,text),
  rep_assignment_access(uuid,uuid,uuid,text),
  rep_admin_options(uuid,uuid,uuid,text,text),
  rep_customer_cards(uuid,uuid,uuid),
  rep_catalog(uuid,uuid,uuid,text),
  rep_billable(uuid,uuid,uuid,uuid),
  rep_open_invoices(uuid,uuid,uuid),
  rep_operation_info(uuid,uuid,uuid),
  rep_operation_context(uuid,uuid,uuid,text),
  rep_post_operation(uuid,uuid,uuid,"RepresentativeOperationKind",date,uuid,text,uuid,numeric,text,jsonb),
  rep_actor_eligible(uuid,uuid,uuid,uuid),
  rep_profile_guard(),
  rep_assignment_guard(),
  rep_visit_guard() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION rep_scope(uuid,uuid,uuid,text,boolean),
  rep_profile_access(uuid,uuid,uuid,text),
  rep_assignment_access(uuid,uuid,uuid,text),
  rep_admin_options(uuid,uuid,uuid,text,text),
  rep_customer_cards(uuid,uuid,uuid),
  rep_catalog(uuid,uuid,uuid,text),
  rep_billable(uuid,uuid,uuid,uuid),
  rep_open_invoices(uuid,uuid,uuid),
  rep_operation_info(uuid,uuid,uuid),
  rep_operation_context(uuid,uuid,uuid,text),
  rep_post_operation(uuid,uuid,uuid,"RepresentativeOperationKind",date,uuid,text,uuid,numeric,text,jsonb) TO erp_platform_organization;

INSERT INTO "OrgRole"(id,"tenantId",code,name,"nameArabic",permissions)
SELECT gen_random_uuid(),t.id,r.code,r.name,r.translated,r.permissions FROM "OrgTenant" t
CROSS JOIN (VALUES
  ('field-sales','Sales Representative','مندوب المبيعات',ARRAY['workspace.read','representatives.view','representatives.order','representatives.visit','representatives.location']),
  ('field-sales-post','Sales Representative Posting','مندوب مبيعات مع صلاحية الترحيل',ARRAY['workspace.read','representatives.view','representatives.order','representatives.visit','representatives.location','representatives.invoice','representatives.collect']),
  ('field-sales-manager','Field Sales Manager','مدير المبيعات الميدانية',ARRAY['workspace.read','representatives.view','representatives.admin','representatives.visit'])
) r(code,name,translated,permissions) ON CONFLICT ("tenantId",code) DO NOTHING;

COMMIT;
