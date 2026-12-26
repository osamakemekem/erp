BEGIN;

-- CreateEnum
CREATE TYPE "CommerceDirection" AS ENUM ('inbound', 'outbound');

-- CreateEnum
CREATE TYPE "CommerceEventState" AS ENUM ('queued', 'processed', 'review');

-- CreateTable
CREATE TABLE "CommerceConnection" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "locationId" UUID NOT NULL,
    "priceListId" UUID NOT NULL,
    "code" VARCHAR(24) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "provider" VARCHAR(32) NOT NULL,
    "credential" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CommerceConnection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CommerceEvent" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "connectionId" UUID NOT NULL,
    "direction" "CommerceDirection" NOT NULL,
    "externalId" VARCHAR(120) NOT NULL,
    "topic" VARCHAR(32) NOT NULL,
    "state" "CommerceEventState" NOT NULL DEFAULT 'queued',
    "fingerprint" CHAR(64) NOT NULL,
    "payload" JSONB NOT NULL,
    "result" JSONB,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "reason" VARCHAR(64),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CommerceEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CommerceCustomer" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "connectionId" UUID NOT NULL,
    "externalId" VARCHAR(120) NOT NULL,
    "contactId" UUID NOT NULL,

    CONSTRAINT "CommerceCustomer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CommerceOrder" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "connectionId" UUID NOT NULL,
    "externalId" VARCHAR(120) NOT NULL,
    "fingerprint" CHAR(64) NOT NULL,
    "orderId" UUID NOT NULL,

    CONSTRAINT "CommerceOrder_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CommerceConnection_tenantId_companyId_branchId_idx" ON "CommerceConnection"("tenantId", "companyId", "branchId");

-- CreateIndex
CREATE UNIQUE INDEX "CommerceConnection_tenantId_companyId_id_key" ON "CommerceConnection"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "CommerceConnection_tenantId_companyId_code_key" ON "CommerceConnection"("tenantId", "companyId", "code");

-- CreateIndex
CREATE INDEX "CommerceEvent_tenantId_companyId_connectionId_createdAt_idx" ON "CommerceEvent"("tenantId", "companyId", "connectionId", "createdAt");

-- CreateIndex
CREATE INDEX "CommerceEvent_direction_state_createdAt_idx" ON "CommerceEvent"("direction", "state", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "CommerceEvent_tenantId_companyId_id_key" ON "CommerceEvent"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "CommerceEvent_connectionId_direction_externalId_key" ON "CommerceEvent"("connectionId", "direction", "externalId");

-- CreateIndex
CREATE INDEX "CommerceCustomer_tenantId_companyId_contactId_idx" ON "CommerceCustomer"("tenantId", "companyId", "contactId");

-- CreateIndex
CREATE UNIQUE INDEX "CommerceCustomer_connectionId_externalId_key" ON "CommerceCustomer"("connectionId", "externalId");

-- CreateIndex
CREATE UNIQUE INDEX "CommerceOrder_connectionId_externalId_key" ON "CommerceOrder"("connectionId", "externalId");

-- CreateIndex
CREATE UNIQUE INDEX "CommerceOrder_tenantId_companyId_orderId_key" ON "CommerceOrder"("tenantId", "companyId", "orderId");

-- AddForeignKey
ALTER TABLE "CommerceConnection" ADD CONSTRAINT "CommerceConnection_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommerceConnection" ADD CONSTRAINT "CommerceConnection_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "AuthIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommerceConnection" ADD CONSTRAINT "CommerceConnection_tenantId_companyId_branchId_fkey" FOREIGN KEY ("tenantId", "companyId", "branchId") REFERENCES "OrgBranch"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommerceConnection" ADD CONSTRAINT "CommerceConnection_tenantId_companyId_locationId_fkey" FOREIGN KEY ("tenantId", "companyId", "locationId") REFERENCES "StockLocation"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommerceConnection" ADD CONSTRAINT "CommerceConnection_tenantId_companyId_priceListId_fkey" FOREIGN KEY ("tenantId", "companyId", "priceListId") REFERENCES "CatalogPriceList"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommerceEvent" ADD CONSTRAINT "CommerceEvent_tenantId_companyId_connectionId_fkey" FOREIGN KEY ("tenantId", "companyId", "connectionId") REFERENCES "CommerceConnection"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommerceCustomer" ADD CONSTRAINT "CommerceCustomer_tenantId_companyId_connectionId_fkey" FOREIGN KEY ("tenantId", "companyId", "connectionId") REFERENCES "CommerceConnection"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommerceCustomer" ADD CONSTRAINT "CommerceCustomer_tenantId_companyId_contactId_fkey" FOREIGN KEY ("tenantId", "companyId", "contactId") REFERENCES "TradeContact"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommerceOrder" ADD CONSTRAINT "CommerceOrder_tenantId_companyId_connectionId_fkey" FOREIGN KEY ("tenantId", "companyId", "connectionId") REFERENCES "CommerceConnection"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommerceOrder" ADD CONSTRAINT "CommerceOrder_tenantId_companyId_orderId_fkey" FOREIGN KEY ("tenantId", "companyId", "orderId") REFERENCES "SalesDocument"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION commerce_scope(tenant_arg uuid, company_arg uuid, branch_arg uuid, action_arg text, discover_arg boolean DEFAULT false)
RETURNS boolean LANGUAGE sql STABLE AS $commerce$
  SELECT tenant_arg = org_tenant() AND company_arg = org_company()
    AND org_feature_permitted(tenant_arg,'commerce')
    AND org_can(tenant_arg,'commerce.view',company_arg,branch_arg,discover_arg)
    AND (action_arg = 'view' OR org_can(tenant_arg,'commerce.' || action_arg,company_arg,branch_arg,discover_arg))
$commerce$;

CREATE FUNCTION commerce_connection_access(tenant_arg uuid, company_arg uuid, connection_arg uuid, action_arg text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $commerce$
  SELECT EXISTS(SELECT FROM "CommerceConnection" c
    WHERE c."tenantId" = tenant_arg AND c."companyId" = company_arg AND c.id = connection_arg
      AND commerce_scope(tenant_arg,company_arg,c."branchId",action_arg))
$commerce$;

CREATE FUNCTION commerce_connection_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $commerce$
BEGIN
  PERFORM ledger_lock(NEW."companyId");
  IF TG_OP = 'UPDATE' AND (NEW.id,NEW."tenantId",NEW."companyId",NEW."branchId",NEW.code,NEW.provider)
    IS DISTINCT FROM (OLD.id,OLD."tenantId",OLD."companyId",OLD."branchId",OLD.code,OLD.provider) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Connection identity is immutable';
  END IF;
  IF NEW."actorId" <> org_actor() OR (TG_OP = 'UPDATE' AND NEW.version <> OLD.version + 1) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Connection changes must use the current managing identity';
  END IF;
  IF NEW.active AND NOT EXISTS (
    SELECT FROM "OrgCompany" co JOIN "CatalogPriceList" p ON p."tenantId" = co."tenantId" AND p."companyId" = co.id
    JOIN "StockLocation" l ON l."tenantId" = co."tenantId" AND l."companyId" = co.id
    JOIN "StockWarehouse" w ON w."tenantId" = l."tenantId" AND w."companyId" = l."companyId" AND w.id = l."warehouseId"
    WHERE co."tenantId" = NEW."tenantId" AND co.id = NEW."companyId" AND l.id = NEW."locationId"
      AND p.id = NEW."priceListId" AND p.active AND p.currency = co."baseCurrency"
      AND l.active AND w.active AND w."branchId" = NEW."branchId"
  ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Use an active branch stock location and company price list'; END IF;
  RETURN NEW;
END
$commerce$;
CREATE TRIGGER commerce_connection_valid BEFORE INSERT OR UPDATE ON "CommerceConnection"
  FOR EACH ROW EXECUTE FUNCTION commerce_connection_guard();
ALTER TABLE "CommerceConnection" ADD CONSTRAINT commerce_connection_version CHECK (version >= 1);
ALTER TABLE "CommerceEvent" ADD CONSTRAINT commerce_event_attempts CHECK (attempts >= 0);

ALTER TABLE "CommerceConnection" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CommerceConnection" FORCE ROW LEVEL SECURITY;
ALTER TABLE "CommerceEvent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CommerceEvent" FORCE ROW LEVEL SECURITY;
ALTER TABLE "CommerceCustomer" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CommerceCustomer" FORCE ROW LEVEL SECURITY;
ALTER TABLE "CommerceOrder" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CommerceOrder" FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT,UPDATE ON "CommerceConnection","CommerceEvent" TO erp_platform_organization;
GRANT SELECT,INSERT ON "CommerceCustomer","CommerceOrder" TO erp_platform_organization;

CREATE POLICY commerce_connection_read ON "CommerceConnection" FOR SELECT TO erp_platform_organization
  USING (commerce_scope("tenantId","companyId","branchId",'view'));
CREATE POLICY commerce_connection_add ON "CommerceConnection" FOR INSERT TO erp_platform_organization
  WITH CHECK (commerce_scope("tenantId","companyId","branchId",'manage'));
CREATE POLICY commerce_connection_edit ON "CommerceConnection" FOR UPDATE TO erp_platform_organization
  USING (commerce_scope("tenantId","companyId","branchId",'manage'));
CREATE POLICY commerce_event_read ON "CommerceEvent" FOR SELECT TO erp_platform_organization
  USING (commerce_connection_access("tenantId","companyId","connectionId",'view'));
CREATE POLICY commerce_event_add ON "CommerceEvent" FOR INSERT TO erp_platform_organization
  WITH CHECK (commerce_connection_access("tenantId","companyId","connectionId",'manage'));
CREATE POLICY commerce_event_edit ON "CommerceEvent" FOR UPDATE TO erp_platform_organization
  USING (commerce_connection_access("tenantId","companyId","connectionId",'manage'));
CREATE POLICY commerce_contact_read ON "CommerceCustomer" FOR SELECT TO erp_platform_organization
  USING (commerce_connection_access("tenantId","companyId","connectionId",'view'));
CREATE POLICY commerce_contact_add ON "CommerceCustomer" FOR INSERT TO erp_platform_organization
  WITH CHECK (commerce_connection_access("tenantId","companyId","connectionId",'manage'));
CREATE POLICY commerce_order_read ON "CommerceOrder" FOR SELECT TO erp_platform_organization
  USING (commerce_connection_access("tenantId","companyId","connectionId",'view'));
CREATE POLICY commerce_order_add ON "CommerceOrder" FOR INSERT TO erp_platform_organization
  WITH CHECK (commerce_connection_access("tenantId","companyId","connectionId",'manage'));

DO $scope$ DECLARE ns text := current_schema(); BEGIN
  EXECUTE format('ALTER FUNCTION commerce_scope(uuid,uuid,uuid,text,boolean) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION commerce_connection_access(uuid,uuid,uuid,text) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION commerce_connection_guard() SET search_path TO pg_catalog, %I',ns);
END $scope$;
REVOKE ALL ON FUNCTION commerce_scope(uuid,uuid,uuid,text,boolean), commerce_connection_access(uuid,uuid,uuid,text),
  commerce_connection_guard() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION commerce_scope(uuid,uuid,uuid,text,boolean), commerce_connection_access(uuid,uuid,uuid,text) TO erp_platform_organization;

INSERT INTO "OrgRole"(id,"tenantId",code,name,"nameArabic",permissions)
SELECT gen_random_uuid(),id,'commerce-monitor','Commerce Monitor','مراقب التجارة الإلكترونية',ARRAY['workspace.read','commerce.view']
FROM "OrgTenant" ON CONFLICT ("tenantId",code) DO NOTHING;

COMMIT;
