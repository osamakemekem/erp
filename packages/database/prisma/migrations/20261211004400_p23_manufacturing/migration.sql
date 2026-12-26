BEGIN;

-- CreateEnum
CREATE TYPE "ProductionBomStatus" AS ENUM ('draft', 'active', 'retired');

-- CreateEnum
CREATE TYPE "ProductionBomLineKind" AS ENUM ('material', 'byproduct');

-- CreateEnum
CREATE TYPE "ProductionOrderStatus" AS ENUM ('planned', 'released', 'completed', 'cancelled');

-- CreateEnum
CREATE TYPE "ProductionEventKind" AS ENUM ('reserve', 'consume', 'waste', 'work', 'output', 'close', 'cancel');

-- CreateTable
CREATE TABLE "ProductionProfile" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "code" VARCHAR(24) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "materialLocationId" UUID NOT NULL,
    "outputLocationId" UUID NOT NULL,
    "wipAccountId" UUID NOT NULL,
    "laborAccountId" UUID NOT NULL,
    "overheadAccountId" UUID NOT NULL,
    "scrapAccountId" UUID NOT NULL,
    "journalId" UUID NOT NULL,

    CONSTRAINT "ProductionProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductionWorkCenter" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "code" VARCHAR(24) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "parallelSlots" INTEGER NOT NULL DEFAULT 1,
    "hourlyLabor" DECIMAL(19,4) NOT NULL,
    "hourlyOverhead" DECIMAL(19,4) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "ProductionWorkCenter_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductionBom" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "code" VARCHAR(24) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "productId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "batchQuantity" DECIMAL(21,6) NOT NULL,
    "status" "ProductionBomStatus" NOT NULL DEFAULT 'draft',

    CONSTRAINT "ProductionBom_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductionBomLine" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "bomId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "kind" "ProductionBomLineKind" NOT NULL,
    "quantity" DECIMAL(21,6) NOT NULL,
    "allocationPercent" DECIMAL(7,4) NOT NULL DEFAULT 0,

    CONSTRAINT "ProductionBomLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductionRoutingStep" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "bomId" UUID NOT NULL,
    "centerId" UUID NOT NULL,
    "sequence" INTEGER NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "minutesPerBatch" INTEGER NOT NULL,
    "setupMinutes" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ProductionRoutingStep_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductionOrder" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "bomId" UUID NOT NULL,
    "profileId" UUID NOT NULL,
    "code" VARCHAR(24) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "status" "ProductionOrderStatus" NOT NULL DEFAULT 'planned',
    "target" DECIMAL(21,6) NOT NULL,
    "produced" DECIMAL(21,6) NOT NULL DEFAULT 0,
    "wip" DECIMAL(20,4) NOT NULL DEFAULT 0,
    "scheduledStart" TIMESTAMPTZ(3) NOT NULL,
    "scheduledEnd" TIMESTAMPTZ(3) NOT NULL,
    "releasedAt" TIMESTAMPTZ(3),
    "closedAt" TIMESTAMPTZ(3),
    "idempotencyKey" UUID NOT NULL,
    "fingerprint" CHAR(64) NOT NULL,

    CONSTRAINT "ProductionOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductionMaterial" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "required" DECIMAL(21,6) NOT NULL,
    "used" DECIMAL(21,6) NOT NULL DEFAULT 0,
    "wasted" DECIMAL(21,6) NOT NULL DEFAULT 0,

    CONSTRAINT "ProductionMaterial_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductionReservation" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "materialId" UUID NOT NULL,
    "inventoryReservationId" UUID NOT NULL,
    "eventId" UUID NOT NULL,

    CONSTRAINT "ProductionReservation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductionStep" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "centerId" UUID NOT NULL,
    "sequence" INTEGER NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "scheduledStart" TIMESTAMPTZ(3) NOT NULL,
    "scheduledEnd" TIMESTAMPTZ(3) NOT NULL,
    "hourlyLabor" DECIMAL(19,4) NOT NULL,
    "hourlyOverhead" DECIMAL(19,4) NOT NULL,
    "loggedMinutes" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ProductionStep_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductionInspection" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "reference" VARCHAR(80) NOT NULL,
    "checkName" VARCHAR(120) NOT NULL,
    "quantity" DECIMAL(21,6) NOT NULL,
    "passed" BOOLEAN NOT NULL,
    "notes" VARCHAR(500),
    "inspectorId" UUID NOT NULL,

    CONSTRAINT "ProductionInspection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductionEvent" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "kind" "ProductionEventKind" NOT NULL,
    "date" DATE NOT NULL,
    "reference" VARCHAR(80) NOT NULL,
    "actorId" UUID NOT NULL,
    "wipChange" DECIMAL(20,4) NOT NULL DEFAULT 0,
    "detail" JSONB NOT NULL,
    "stepId" UUID,
    "inspectionId" UUID,
    "stockDocumentId" UUID,
    "ledgerEntryId" UUID,
    "idempotencyKey" UUID NOT NULL,
    "fingerprint" CHAR(64) NOT NULL,
    "postingXid" TEXT,
    "postedAt" TIMESTAMPTZ(3),

    CONSTRAINT "ProductionEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ProductionProfile_tenantId_companyId_branchId_idx" ON "ProductionProfile"("tenantId", "companyId", "branchId");

-- CreateIndex
CREATE UNIQUE INDEX "ProductionProfile_tenantId_companyId_id_key" ON "ProductionProfile"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ProductionProfile_tenantId_companyId_code_key" ON "ProductionProfile"("tenantId", "companyId", "code");

-- CreateIndex
CREATE INDEX "ProductionWorkCenter_tenantId_companyId_branchId_idx" ON "ProductionWorkCenter"("tenantId", "companyId", "branchId");

-- CreateIndex
CREATE UNIQUE INDEX "ProductionWorkCenter_tenantId_companyId_id_key" ON "ProductionWorkCenter"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ProductionWorkCenter_tenantId_companyId_code_key" ON "ProductionWorkCenter"("tenantId", "companyId", "code");

-- CreateIndex
CREATE INDEX "ProductionBom_tenantId_companyId_branchId_status_idx" ON "ProductionBom"("tenantId", "companyId", "branchId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ProductionBom_tenantId_companyId_id_key" ON "ProductionBom"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ProductionBom_tenantId_companyId_branchId_productId_version_key" ON "ProductionBom"("tenantId", "companyId", "branchId", "productId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "ProductionBom_tenantId_companyId_code_key" ON "ProductionBom"("tenantId", "companyId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "ProductionBomLine_tenantId_companyId_id_key" ON "ProductionBomLine"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ProductionBomLine_tenantId_companyId_bomId_productId_key" ON "ProductionBomLine"("tenantId", "companyId", "bomId", "productId");

-- CreateIndex
CREATE INDEX "ProductionRoutingStep_tenantId_companyId_centerId_idx" ON "ProductionRoutingStep"("tenantId", "companyId", "centerId");

-- CreateIndex
CREATE UNIQUE INDEX "ProductionRoutingStep_tenantId_companyId_id_key" ON "ProductionRoutingStep"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ProductionRoutingStep_tenantId_companyId_bomId_sequence_key" ON "ProductionRoutingStep"("tenantId", "companyId", "bomId", "sequence");

-- CreateIndex
CREATE INDEX "ProductionOrder_tenantId_companyId_profileId_status_idx" ON "ProductionOrder"("tenantId", "companyId", "profileId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ProductionOrder_tenantId_companyId_id_key" ON "ProductionOrder"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ProductionOrder_tenantId_companyId_code_key" ON "ProductionOrder"("tenantId", "companyId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "ProductionOrder_tenantId_companyId_idempotencyKey_key" ON "ProductionOrder"("tenantId", "companyId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "ProductionMaterial_tenantId_companyId_id_key" ON "ProductionMaterial"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ProductionMaterial_tenantId_companyId_orderId_productId_key" ON "ProductionMaterial"("tenantId", "companyId", "orderId", "productId");

-- CreateIndex
CREATE UNIQUE INDEX "ProductionMaterial_tenantId_companyId_orderId_id_key" ON "ProductionMaterial"("tenantId", "companyId", "orderId", "id");

-- CreateIndex
CREATE INDEX "ProductionReservation_tenantId_companyId_orderId_materialId_idx" ON "ProductionReservation"("tenantId", "companyId", "orderId", "materialId");

-- CreateIndex
CREATE UNIQUE INDEX "ProductionReservation_tenantId_companyId_id_key" ON "ProductionReservation"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ProductionReservation_tenantId_companyId_inventoryReservati_key" ON "ProductionReservation"("tenantId", "companyId", "inventoryReservationId");

-- CreateIndex
CREATE INDEX "ProductionStep_tenantId_companyId_centerId_scheduledStart_s_idx" ON "ProductionStep"("tenantId", "companyId", "centerId", "scheduledStart", "scheduledEnd");

-- CreateIndex
CREATE UNIQUE INDEX "ProductionStep_tenantId_companyId_id_key" ON "ProductionStep"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ProductionStep_tenantId_companyId_orderId_sequence_key" ON "ProductionStep"("tenantId", "companyId", "orderId", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "ProductionStep_tenantId_companyId_orderId_id_key" ON "ProductionStep"("tenantId", "companyId", "orderId", "id");

-- CreateIndex
CREATE INDEX "ProductionInspection_tenantId_companyId_orderId_date_idx" ON "ProductionInspection"("tenantId", "companyId", "orderId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "ProductionInspection_tenantId_companyId_id_key" ON "ProductionInspection"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ProductionInspection_tenantId_companyId_orderId_id_key" ON "ProductionInspection"("tenantId", "companyId", "orderId", "id");

-- CreateIndex
CREATE INDEX "ProductionEvent_tenantId_companyId_orderId_date_idx" ON "ProductionEvent"("tenantId", "companyId", "orderId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "ProductionEvent_tenantId_companyId_id_key" ON "ProductionEvent"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ProductionEvent_tenantId_companyId_orderId_id_key" ON "ProductionEvent"("tenantId", "companyId", "orderId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ProductionEvent_tenantId_companyId_idempotencyKey_key" ON "ProductionEvent"("tenantId", "companyId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "ProductionEvent_tenantId_companyId_stockDocumentId_key" ON "ProductionEvent"("tenantId", "companyId", "stockDocumentId");

-- CreateIndex
CREATE UNIQUE INDEX "ProductionEvent_tenantId_companyId_ledgerEntryId_key" ON "ProductionEvent"("tenantId", "companyId", "ledgerEntryId");

-- CreateIndex
CREATE UNIQUE INDEX "ProductionEvent_tenantId_companyId_orderId_inspectionId_key" ON "ProductionEvent"("tenantId", "companyId", "orderId", "inspectionId");

-- AddForeignKey
ALTER TABLE "ProductionProfile" ADD CONSTRAINT "ProductionProfile_tenantId_companyId_branchId_fkey" FOREIGN KEY ("tenantId", "companyId", "branchId") REFERENCES "OrgBranch"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionProfile" ADD CONSTRAINT "ProductionProfile_tenantId_companyId_materialLocationId_fkey" FOREIGN KEY ("tenantId", "companyId", "materialLocationId") REFERENCES "StockLocation"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionProfile" ADD CONSTRAINT "ProductionProfile_tenantId_companyId_outputLocationId_fkey" FOREIGN KEY ("tenantId", "companyId", "outputLocationId") REFERENCES "StockLocation"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionProfile" ADD CONSTRAINT "ProductionProfile_tenantId_companyId_wipAccountId_fkey" FOREIGN KEY ("tenantId", "companyId", "wipAccountId") REFERENCES "LedgerAccount"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionProfile" ADD CONSTRAINT "ProductionProfile_tenantId_companyId_laborAccountId_fkey" FOREIGN KEY ("tenantId", "companyId", "laborAccountId") REFERENCES "LedgerAccount"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionProfile" ADD CONSTRAINT "ProductionProfile_tenantId_companyId_overheadAccountId_fkey" FOREIGN KEY ("tenantId", "companyId", "overheadAccountId") REFERENCES "LedgerAccount"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionProfile" ADD CONSTRAINT "ProductionProfile_tenantId_companyId_scrapAccountId_fkey" FOREIGN KEY ("tenantId", "companyId", "scrapAccountId") REFERENCES "LedgerAccount"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionProfile" ADD CONSTRAINT "ProductionProfile_tenantId_companyId_journalId_fkey" FOREIGN KEY ("tenantId", "companyId", "journalId") REFERENCES "LedgerJournal"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionWorkCenter" ADD CONSTRAINT "ProductionWorkCenter_tenantId_companyId_branchId_fkey" FOREIGN KEY ("tenantId", "companyId", "branchId") REFERENCES "OrgBranch"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionBom" ADD CONSTRAINT "ProductionBom_tenantId_companyId_branchId_fkey" FOREIGN KEY ("tenantId", "companyId", "branchId") REFERENCES "OrgBranch"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionBom" ADD CONSTRAINT "ProductionBom_tenantId_companyId_productId_fkey" FOREIGN KEY ("tenantId", "companyId", "productId") REFERENCES "CatalogProduct"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionBomLine" ADD CONSTRAINT "ProductionBomLine_tenantId_companyId_bomId_fkey" FOREIGN KEY ("tenantId", "companyId", "bomId") REFERENCES "ProductionBom"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionBomLine" ADD CONSTRAINT "ProductionBomLine_tenantId_companyId_productId_fkey" FOREIGN KEY ("tenantId", "companyId", "productId") REFERENCES "CatalogProduct"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionRoutingStep" ADD CONSTRAINT "ProductionRoutingStep_tenantId_companyId_bomId_fkey" FOREIGN KEY ("tenantId", "companyId", "bomId") REFERENCES "ProductionBom"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionRoutingStep" ADD CONSTRAINT "ProductionRoutingStep_tenantId_companyId_centerId_fkey" FOREIGN KEY ("tenantId", "companyId", "centerId") REFERENCES "ProductionWorkCenter"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionOrder" ADD CONSTRAINT "ProductionOrder_tenantId_companyId_bomId_fkey" FOREIGN KEY ("tenantId", "companyId", "bomId") REFERENCES "ProductionBom"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionOrder" ADD CONSTRAINT "ProductionOrder_tenantId_companyId_profileId_fkey" FOREIGN KEY ("tenantId", "companyId", "profileId") REFERENCES "ProductionProfile"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionMaterial" ADD CONSTRAINT "ProductionMaterial_tenantId_companyId_orderId_fkey" FOREIGN KEY ("tenantId", "companyId", "orderId") REFERENCES "ProductionOrder"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionMaterial" ADD CONSTRAINT "ProductionMaterial_tenantId_companyId_productId_fkey" FOREIGN KEY ("tenantId", "companyId", "productId") REFERENCES "CatalogProduct"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionReservation" ADD CONSTRAINT "ProductionReservation_tenantId_companyId_orderId_fkey" FOREIGN KEY ("tenantId", "companyId", "orderId") REFERENCES "ProductionOrder"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionReservation" ADD CONSTRAINT "ProductionReservation_tenantId_companyId_orderId_materialI_fkey" FOREIGN KEY ("tenantId", "companyId", "orderId", "materialId") REFERENCES "ProductionMaterial"("tenantId", "companyId", "orderId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionReservation" ADD CONSTRAINT "ProductionReservation_tenantId_companyId_inventoryReservat_fkey" FOREIGN KEY ("tenantId", "companyId", "inventoryReservationId") REFERENCES "StockReservation"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionReservation" ADD CONSTRAINT "ProductionReservation_tenantId_companyId_orderId_eventId_fkey" FOREIGN KEY ("tenantId", "companyId", "orderId", "eventId") REFERENCES "ProductionEvent"("tenantId", "companyId", "orderId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionStep" ADD CONSTRAINT "ProductionStep_tenantId_companyId_orderId_fkey" FOREIGN KEY ("tenantId", "companyId", "orderId") REFERENCES "ProductionOrder"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionStep" ADD CONSTRAINT "ProductionStep_tenantId_companyId_centerId_fkey" FOREIGN KEY ("tenantId", "companyId", "centerId") REFERENCES "ProductionWorkCenter"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionInspection" ADD CONSTRAINT "ProductionInspection_tenantId_companyId_orderId_fkey" FOREIGN KEY ("tenantId", "companyId", "orderId") REFERENCES "ProductionOrder"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionInspection" ADD CONSTRAINT "ProductionInspection_inspectorId_fkey" FOREIGN KEY ("inspectorId") REFERENCES "AuthIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionEvent" ADD CONSTRAINT "ProductionEvent_tenantId_companyId_orderId_fkey" FOREIGN KEY ("tenantId", "companyId", "orderId") REFERENCES "ProductionOrder"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionEvent" ADD CONSTRAINT "ProductionEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "AuthIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionEvent" ADD CONSTRAINT "ProductionEvent_tenantId_companyId_orderId_stepId_fkey" FOREIGN KEY ("tenantId", "companyId", "orderId", "stepId") REFERENCES "ProductionStep"("tenantId", "companyId", "orderId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionEvent" ADD CONSTRAINT "ProductionEvent_tenantId_companyId_orderId_inspectionId_fkey" FOREIGN KEY ("tenantId", "companyId", "orderId", "inspectionId") REFERENCES "ProductionInspection"("tenantId", "companyId", "orderId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionEvent" ADD CONSTRAINT "ProductionEvent_tenantId_companyId_stockDocumentId_fkey" FOREIGN KEY ("tenantId", "companyId", "stockDocumentId") REFERENCES "StockDocument"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionEvent" ADD CONSTRAINT "ProductionEvent_tenantId_companyId_ledgerEntryId_fkey" FOREIGN KEY ("tenantId", "companyId", "ledgerEntryId") REFERENCES "LedgerEntry"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION production_scope(tenant_arg uuid,company_arg uuid,branch_arg uuid,action_arg text,discover_arg boolean DEFAULT false)
RETURNS boolean LANGUAGE sql STABLE AS $production$
  SELECT tenant_arg = org_tenant() AND company_arg = org_company()
    AND org_feature_permitted(tenant_arg,'manufacturing')
    AND org_can(tenant_arg,'manufacturing.view',company_arg,branch_arg,discover_arg)
    AND (action_arg = 'view' OR org_can(tenant_arg,'manufacturing.' || action_arg,company_arg,branch_arg,discover_arg))
$production$;

CREATE FUNCTION production_profile_scope(tenant_arg uuid,company_arg uuid,profile_arg uuid,action_arg text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $production$
  SELECT EXISTS (SELECT FROM "ProductionProfile" p WHERE p."tenantId" = tenant_arg AND p."companyId" = company_arg AND p.id = profile_arg
    AND production_scope(tenant_arg,company_arg,p."branchId",action_arg))
$production$;

CREATE FUNCTION production_bom_scope(tenant_arg uuid,company_arg uuid,bom_arg uuid,action_arg text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $production$
  SELECT EXISTS (SELECT FROM "ProductionBom" b WHERE b."tenantId" = tenant_arg AND b."companyId" = company_arg AND b.id = bom_arg
    AND production_scope(tenant_arg,company_arg,b."branchId",action_arg))
$production$;

CREATE FUNCTION production_order_scope(tenant_arg uuid,company_arg uuid,order_arg uuid,action_arg text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $production$
  SELECT EXISTS (SELECT FROM "ProductionOrder" o WHERE o."tenantId" = tenant_arg AND o."companyId" = company_arg AND o.id = order_arg
    AND production_profile_scope(tenant_arg,company_arg,o."profileId",action_arg))
$production$;

CREATE FUNCTION production_posting_context(tenant_arg uuid,company_arg uuid,order_arg uuid,stock_arg uuid DEFAULT NULL)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $production$
  SELECT pg_current_xact_id_if_assigned() IS NOT NULL AND EXISTS (
    SELECT FROM "ProductionEvent" e WHERE e."tenantId" = tenant_arg AND e."companyId" = company_arg AND e."orderId" = order_arg
      AND e."actorId" = org_actor() AND e."postingXid" = pg_current_xact_id_if_assigned()::text
      AND e."postedAt" IS NULL AND (stock_arg IS NULL OR e."stockDocumentId" = stock_arg)
  )
$production$;

CREATE UNIQUE INDEX production_active_bom ON "ProductionBom"("tenantId","companyId","branchId","productId") WHERE status = 'active';
CREATE UNIQUE INDEX production_in_progress ON "ProductionEvent"("postingXid") WHERE "postingXid" IS NOT NULL;
ALTER TABLE "ProductionWorkCenter" ADD CONSTRAINT production_center_capacity CHECK (
  "parallelSlots" BETWEEN 1 AND 50 AND "hourlyLabor" >= 0 AND "hourlyOverhead" >= 0
);
ALTER TABLE "ProductionBom" ADD CONSTRAINT production_bom_batch CHECK (version > 0 AND "batchQuantity" > 0);
ALTER TABLE "ProductionBomLine" ADD CONSTRAINT production_bom_line_values CHECK (
  quantity > 0 AND "allocationPercent" BETWEEN 0 AND 99.9999 AND (kind <> 'material' OR "allocationPercent" = 0)
);
ALTER TABLE "ProductionRoutingStep" ADD CONSTRAINT production_routing_time CHECK (sequence > 0 AND "minutesPerBatch" > 0 AND "setupMinutes" >= 0);
ALTER TABLE "ProductionOrder" ADD CONSTRAINT production_order_values CHECK (
  target > 0 AND produced BETWEEN 0 AND target AND wip >= 0 AND "scheduledStart" < "scheduledEnd"
  AND (status NOT IN ('released','completed') OR "releasedAt" IS NOT NULL)
  AND (status IN ('completed','cancelled')) = ("closedAt" IS NOT NULL)
  AND (status <> 'completed' OR (produced = target AND wip = 0))
);
ALTER TABLE "ProductionMaterial" ADD CONSTRAINT production_material_quantities CHECK (
  required > 0 AND used >= 0 AND wasted >= 0 AND used + wasted <= required
);
ALTER TABLE "ProductionStep" ADD CONSTRAINT production_step_values CHECK (
  "scheduledStart" < "scheduledEnd" AND sequence > 0 AND "loggedMinutes" >= 0 AND "hourlyLabor" >= 0 AND "hourlyOverhead" >= 0
);
ALTER TABLE "ProductionInspection" ADD CONSTRAINT production_inspection_quantity CHECK (quantity > 0);
ALTER TABLE "ProductionEvent" ADD CONSTRAINT production_event_post_state CHECK (
  ("postingXid" IS NULL) = ("postedAt" IS NOT NULL)
  AND ("postedAt" IS NULL OR ((kind IN ('consume','waste','output')) = ("stockDocumentId" IS NOT NULL)
    AND (kind = 'work') = ("stepId" IS NOT NULL) AND (kind = 'output') = ("inspectionId" IS NOT NULL)))
);

CREATE FUNCTION production_profile_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $production$
DECLARE
  setting record;
BEGIN
  PERFORM ledger_lock(NEW."companyId");
  IF NOT EXISTS (SELECT FROM "LedgerJournal" j WHERE j."tenantId" = NEW."tenantId" AND j."companyId" = NEW."companyId"
    AND j.id = NEW."journalId" AND j.type = 'general') THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Production needs a general journal';
  END IF;
  IF EXISTS (
    SELECT FROM unnest(ARRAY[NEW."materialLocationId",NEW."outputLocationId"]) AS target(id)
    WHERE NOT EXISTS (SELECT FROM "StockLocation" l JOIN "StockWarehouse" w ON w.id = l."warehouseId"
      WHERE l."tenantId" = NEW."tenantId" AND l."companyId" = NEW."companyId" AND l.id = target.id
        AND l.active AND w.active AND w."branchId" = NEW."branchId")
  ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Select active locations in the production branch'; END IF;
  FOR setting IN SELECT * FROM (VALUES (NEW."wipAccountId",'asset'),(NEW."laborAccountId",'expense'),
    (NEW."overheadAccountId",'expense'),(NEW."scrapAccountId",'expense')) x(id,kind) LOOP
    IF NOT EXISTS (SELECT FROM "LedgerAccount" a WHERE a."tenantId" = NEW."tenantId" AND a."companyId" = NEW."companyId"
      AND a.id = setting.id AND a.active AND a.postable AND a.type::text = setting.kind) THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Select eligible production accounts';
    END IF;
  END LOOP;
  RETURN NEW;
END
$production$;
CREATE TRIGGER production_profile_valid BEFORE INSERT ON "ProductionProfile" FOR EACH ROW EXECUTE FUNCTION production_profile_guard();

CREATE FUNCTION production_bom_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $production$
BEGIN
  PERFORM ledger_lock(NEW."companyId");
  IF NOT EXISTS (SELECT FROM "CatalogProduct" p JOIN "CatalogUnit" u ON u.id = p."unitId"
    WHERE p."tenantId" = NEW."tenantId" AND p."companyId" = NEW."companyId" AND p.id = NEW."productId"
      AND p.active AND u.active AND p.kind = 'stockable' AND round(NEW."batchQuantity",u.precision) = NEW."batchQuantity") THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Select an active production product and valid batch quantity';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF (to_jsonb(NEW) - 'status') IS DISTINCT FROM (to_jsonb(OLD) - 'status') OR OLD.status = 'retired'
      OR (OLD.status = 'active' AND NEW.status <> 'retired') THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'A published BOM version is immutable';
    END IF;
  ELSIF NEW.status <> 'draft' THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Create a draft BOM version'; END IF;
  IF NEW.status = 'active' AND (
    NOT EXISTS (SELECT FROM "ProductionBomLine" l WHERE l."bomId" = NEW.id AND l.kind = 'material')
    OR NOT EXISTS (SELECT FROM "ProductionRoutingStep" s WHERE s."bomId" = NEW.id)
    OR (SELECT coalesce(sum("allocationPercent"),0) FROM "ProductionBomLine" WHERE "bomId" = NEW.id) >= 100
    OR EXISTS (
      WITH RECURSIVE reached(id) AS (
        SELECT l."productId" FROM "ProductionBomLine" l WHERE l."bomId" = NEW.id AND l.kind = 'material'
        UNION
        SELECT l."productId" FROM reached e JOIN "ProductionBom" b ON b."productId" = e.id
        JOIN "ProductionBomLine" l ON l."bomId" = b.id AND l.kind = 'material'
        WHERE b."tenantId" = NEW."tenantId" AND b."companyId" = NEW."companyId" AND b."branchId" = NEW."branchId" AND b.status = 'active'
      ) SELECT FROM reached WHERE id = NEW."productId"
    )
  ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Activation needs materials, a routing, valid allocations and no cycle'; END IF;
  RETURN NEW;
END
$production$;
CREATE TRIGGER production_bom_valid BEFORE INSERT OR UPDATE ON "ProductionBom" FOR EACH ROW EXECUTE FUNCTION production_bom_guard();

CREATE FUNCTION production_bom_line_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $production$
DECLARE
  header "ProductionBom"%ROWTYPE;
BEGIN
  SELECT * INTO header FROM "ProductionBom" b WHERE b.id = CASE WHEN TG_OP = 'DELETE' THEN OLD."bomId" ELSE NEW."bomId" END;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'BOM is unavailable'; END IF;
  PERFORM ledger_lock(header."companyId");
  IF header.status <> 'draft' THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Edit a draft BOM only'; END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  IF TG_TABLE_NAME = 'ProductionBomLine' THEN
    IF NEW."productId" = header."productId" OR NOT EXISTS (
      SELECT FROM "CatalogProduct" p JOIN "CatalogUnit" u ON u.id = p."unitId"
      WHERE p."tenantId" = header."tenantId" AND p."companyId" = header."companyId" AND p.id = NEW."productId"
        AND p.active AND u.active AND p.kind = 'stockable' AND round(NEW.quantity,u.precision) = NEW.quantity
    ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Select an eligible stock item and base unit quantity'; END IF;
  ELSIF NOT EXISTS (
    SELECT FROM "ProductionWorkCenter" w WHERE w.id = NEW."centerId"
      AND w."tenantId" = header."tenantId" AND w."companyId" = header."companyId" AND w."branchId" = header."branchId" AND w.active
  ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Routing requires an active work center in the BOM branch'; END IF;
  RETURN NEW;
END
$production$;
CREATE TRIGGER production_bom_line_valid BEFORE INSERT OR DELETE ON "ProductionBomLine" FOR EACH ROW EXECUTE FUNCTION production_bom_line_guard();
CREATE TRIGGER production_routing_valid BEFORE INSERT OR DELETE ON "ProductionRoutingStep" FOR EACH ROW EXECUTE FUNCTION production_bom_line_guard();

CREATE FUNCTION production_order_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $production$
BEGIN
  PERFORM ledger_lock(NEW."companyId");
  IF NOT EXISTS (SELECT FROM "ProductionBom" b JOIN "ProductionProfile" p
    ON p."tenantId" = b."tenantId" AND p."companyId" = b."companyId" AND p."branchId" = b."branchId"
    JOIN "CatalogProduct" c ON c.id = b."productId" JOIN "CatalogUnit" u ON u.id = c."unitId"
    WHERE b.id = NEW."bomId" AND p.id = NEW."profileId" AND b."tenantId" = NEW."tenantId" AND b."companyId" = NEW."companyId"
      AND round(NEW.target,u.precision) = NEW.target AND (TG_OP <> 'INSERT' OR b.status = 'active')) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Order needs a branch BOM, production profile and valid target';
  END IF;
  IF TG_OP = 'UPDATE' AND (
    OLD.status IN ('completed','cancelled')
    OR (NEW.id,NEW."tenantId",NEW."companyId",NEW."bomId",NEW."profileId",NEW.target,NEW.code) IS DISTINCT FROM
      (OLD.id,OLD."tenantId",OLD."companyId",OLD."bomId",OLD."profileId",OLD.target,OLD.code)
    OR (OLD.status = 'released' AND NEW.status = 'planned')
    OR ((NEW.wip,NEW.produced) IS DISTINCT FROM (OLD.wip,OLD.produced)
      AND NOT production_posting_context(NEW."tenantId",NEW."companyId",NEW.id))
  ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Production costs require a scoped activity and closed orders are immutable'; END IF;
  RETURN NEW;
END
$production$;
CREATE TRIGGER production_order_valid BEFORE INSERT OR UPDATE ON "ProductionOrder" FOR EACH ROW EXECUTE FUNCTION production_order_guard();

CREATE FUNCTION production_event_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $production$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."actorId" IS DISTINCT FROM org_actor() OR NEW."postingXid" IS DISTINCT FROM pg_current_xact_id()::text
      OR NEW."postedAt" IS NOT NULL THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Production activity must stage in its posting transaction'; END IF;
  ELSIF OLD."postingXid" IS DISTINCT FROM pg_current_xact_id()::text OR OLD."postedAt" IS NOT NULL
    OR (to_jsonb(NEW) - ARRAY['wipChange','detail','stockDocumentId','ledgerEntryId','postingXid','postedAt'])
      IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['wipChange','detail','stockDocumentId','ledgerEntryId','postingXid','postedAt']) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Posted production activity is immutable';
  END IF;
  RETURN NEW;
END
$production$;
CREATE TRIGGER production_event_valid BEFORE INSERT OR UPDATE ON "ProductionEvent" FOR EACH ROW EXECUTE FUNCTION production_event_guard();

CREATE FUNCTION production_event_finalize() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $production$
BEGIN
  IF EXISTS (SELECT FROM "ProductionEvent" e WHERE e.id = NEW.id AND (e."postedAt" IS NULL
    OR (e."stockDocumentId" IS NOT NULL AND NOT EXISTS (SELECT FROM "StockDocument" d WHERE d.id = e."stockDocumentId" AND d.status = 'posted'))
    OR (e."ledgerEntryId" IS NOT NULL AND NOT EXISTS (SELECT FROM "LedgerEntry" j WHERE j.id = e."ledgerEntryId" AND j.status = 'posted'
      AND j."sourceType" = 'manufacturing' AND j."sourceId" = e.id)))) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Finish the production event and its linked postings together';
  END IF;
  RETURN NULL;
END
$production$;
CREATE CONSTRAINT TRIGGER production_event_complete AFTER INSERT OR UPDATE ON "ProductionEvent"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION production_event_finalize();

CREATE FUNCTION production_reservation_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $production$
DECLARE owner_id uuid;
BEGIN
  SELECT r."orderId" INTO owner_id FROM "ProductionReservation" r WHERE r."tenantId" = OLD."tenantId"
    AND r."companyId" = OLD."companyId" AND r."inventoryReservationId" = OLD.id;
  IF owner_id IS NOT NULL AND NOT production_posting_context(OLD."tenantId",OLD."companyId",owner_id) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Production reservations are handled by the work order';
  END IF;
  RETURN NEW;
END
$production$;
CREATE TRIGGER production_reservation_link BEFORE UPDATE ON "StockReservation" FOR EACH ROW EXECUTE FUNCTION production_reservation_guard();

CREATE FUNCTION production_stock_line_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $production$
DECLARE owner_id uuid;
BEGIN
  IF NEW."reservationId" IS NOT NULL THEN
    SELECT r."orderId" INTO owner_id FROM "ProductionReservation" r WHERE r."tenantId" = NEW."tenantId" AND r."companyId" = NEW."companyId"
      AND r."inventoryReservationId" = NEW."reservationId";
    IF owner_id IS NOT NULL AND NOT production_posting_context(NEW."tenantId",NEW."companyId",owner_id,NEW."documentId") THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Production stock requires its work order reservation';
    END IF;
  END IF;
  IF NEW."originalLineId" IS NOT NULL AND EXISTS (
    SELECT FROM "StockDocumentLine" l JOIN "ProductionEvent" e ON e."stockDocumentId" = l."documentId"
    WHERE l.id = NEW."originalLineId" AND e."tenantId" = NEW."tenantId" AND e."companyId" = NEW."companyId"
  ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Production stock corrections must preserve WIP'; END IF;
  RETURN NEW;
END
$production$;
CREATE TRIGGER production_stock_line_link BEFORE INSERT OR UPDATE ON "StockDocumentLine" FOR EACH ROW EXECUTE FUNCTION production_stock_line_guard();

CREATE FUNCTION production_ledger_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $production$
BEGIN
  IF NEW."reversesId" IS NOT NULL AND EXISTS (SELECT FROM "LedgerEntry" e WHERE e.id = NEW."reversesId" AND e."sourceType" = 'manufacturing')
  THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'WIP postings require a production correction'; END IF;
  IF NEW."sourceType" = 'manufacturing' AND NOT EXISTS (
    SELECT FROM "ProductionEvent" e WHERE e.id = NEW."sourceId" AND e."tenantId" = NEW."tenantId" AND e."companyId" = NEW."companyId"
      AND production_posting_context(e."tenantId",e."companyId",e."orderId")
  ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'WIP posting needs its active production event'; END IF;
  RETURN NEW;
END
$production$;
CREATE TRIGGER production_ledger_source BEFORE INSERT OR UPDATE ON "LedgerEntry" FOR EACH ROW EXECUTE FUNCTION production_ledger_guard();

ALTER TABLE "ProductionProfile" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ProductionProfile" FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT ON "ProductionProfile" TO erp_platform_organization;
CREATE POLICY production_read ON "ProductionProfile" FOR SELECT TO erp_platform_organization USING (production_scope("tenantId","companyId","branchId",'view'));
CREATE POLICY production_insert ON "ProductionProfile" FOR INSERT TO erp_platform_organization WITH CHECK (production_scope("tenantId","companyId","branchId",'admin'));

ALTER TABLE "ProductionWorkCenter" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ProductionWorkCenter" FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT,UPDATE ON "ProductionWorkCenter" TO erp_platform_organization;
CREATE POLICY production_read ON "ProductionWorkCenter" FOR SELECT TO erp_platform_organization USING (production_scope("tenantId","companyId","branchId",'view'));
CREATE POLICY production_insert ON "ProductionWorkCenter" FOR INSERT TO erp_platform_organization WITH CHECK (production_scope("tenantId","companyId","branchId",'admin'));
CREATE POLICY production_update ON "ProductionWorkCenter" FOR UPDATE TO erp_platform_organization USING (production_scope("tenantId","companyId","branchId",'admin'));

ALTER TABLE "ProductionBom" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ProductionBom" FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT,UPDATE ON "ProductionBom" TO erp_platform_organization;
CREATE POLICY production_read ON "ProductionBom" FOR SELECT TO erp_platform_organization USING (production_scope("tenantId","companyId","branchId",'view'));
CREATE POLICY production_insert ON "ProductionBom" FOR INSERT TO erp_platform_organization WITH CHECK (production_scope("tenantId","companyId","branchId",'admin'));
CREATE POLICY production_update ON "ProductionBom" FOR UPDATE TO erp_platform_organization USING (production_scope("tenantId","companyId","branchId",'admin'));

ALTER TABLE "ProductionBomLine" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ProductionBomLine" FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT,DELETE ON "ProductionBomLine" TO erp_platform_organization;
CREATE POLICY production_read ON "ProductionBomLine" FOR SELECT TO erp_platform_organization USING (production_bom_scope("tenantId","companyId","bomId",'view'));
CREATE POLICY production_insert ON "ProductionBomLine" FOR INSERT TO erp_platform_organization WITH CHECK (production_bom_scope("tenantId","companyId","bomId",'admin'));
CREATE POLICY production_delete ON "ProductionBomLine" FOR DELETE TO erp_platform_organization USING (production_bom_scope("tenantId","companyId","bomId",'admin'));

ALTER TABLE "ProductionRoutingStep" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ProductionRoutingStep" FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT,DELETE ON "ProductionRoutingStep" TO erp_platform_organization;
CREATE POLICY production_read ON "ProductionRoutingStep" FOR SELECT TO erp_platform_organization USING (production_bom_scope("tenantId","companyId","bomId",'view'));
CREATE POLICY production_insert ON "ProductionRoutingStep" FOR INSERT TO erp_platform_organization WITH CHECK (production_bom_scope("tenantId","companyId","bomId",'admin'));
CREATE POLICY production_delete ON "ProductionRoutingStep" FOR DELETE TO erp_platform_organization USING (production_bom_scope("tenantId","companyId","bomId",'admin'));

ALTER TABLE "ProductionOrder" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ProductionOrder" FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT,UPDATE ON "ProductionOrder" TO erp_platform_organization;
CREATE POLICY production_read ON "ProductionOrder" FOR SELECT TO erp_platform_organization USING (production_profile_scope("tenantId","companyId","profileId",'view'));
CREATE POLICY production_insert ON "ProductionOrder" FOR INSERT TO erp_platform_organization WITH CHECK (production_profile_scope("tenantId","companyId","profileId",'plan'));
CREATE POLICY production_update ON "ProductionOrder" FOR UPDATE TO erp_platform_organization USING (production_profile_scope("tenantId","companyId","profileId",'plan') OR production_profile_scope("tenantId","companyId","profileId",'operate'));

ALTER TABLE "ProductionMaterial" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ProductionMaterial" FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT,UPDATE ON "ProductionMaterial" TO erp_platform_organization;
CREATE POLICY production_read ON "ProductionMaterial" FOR SELECT TO erp_platform_organization USING (production_order_scope("tenantId","companyId","orderId",'view'));
CREATE POLICY production_insert ON "ProductionMaterial" FOR INSERT TO erp_platform_organization WITH CHECK (production_order_scope("tenantId","companyId","orderId",'plan'));
CREATE POLICY production_update ON "ProductionMaterial" FOR UPDATE TO erp_platform_organization USING (production_order_scope("tenantId","companyId","orderId",'operate'));

ALTER TABLE "ProductionReservation" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ProductionReservation" FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT ON "ProductionReservation" TO erp_platform_organization;
CREATE POLICY production_read ON "ProductionReservation" FOR SELECT TO erp_platform_organization USING (production_order_scope("tenantId","companyId","orderId",'view'));
CREATE POLICY production_insert ON "ProductionReservation" FOR INSERT TO erp_platform_organization WITH CHECK (production_order_scope("tenantId","companyId","orderId",'operate'));

ALTER TABLE "ProductionStep" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ProductionStep" FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT,UPDATE ON "ProductionStep" TO erp_platform_organization;
CREATE POLICY production_read ON "ProductionStep" FOR SELECT TO erp_platform_organization USING (production_order_scope("tenantId","companyId","orderId",'view'));
CREATE POLICY production_insert ON "ProductionStep" FOR INSERT TO erp_platform_organization WITH CHECK (production_order_scope("tenantId","companyId","orderId",'plan'));
CREATE POLICY production_update ON "ProductionStep" FOR UPDATE TO erp_platform_organization USING (production_order_scope("tenantId","companyId","orderId",'operate') OR production_order_scope("tenantId","companyId","orderId",'plan'));

ALTER TABLE "ProductionInspection" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ProductionInspection" FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT ON "ProductionInspection" TO erp_platform_organization;
CREATE POLICY production_read ON "ProductionInspection" FOR SELECT TO erp_platform_organization USING (production_order_scope("tenantId","companyId","orderId",'view'));
CREATE POLICY production_insert ON "ProductionInspection" FOR INSERT TO erp_platform_organization WITH CHECK (production_order_scope("tenantId","companyId","orderId",'operate'));

ALTER TABLE "ProductionEvent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ProductionEvent" FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT,UPDATE ON "ProductionEvent" TO erp_platform_organization;
CREATE POLICY production_read ON "ProductionEvent" FOR SELECT TO erp_platform_organization USING (production_order_scope("tenantId","companyId","orderId",'view'));
CREATE POLICY production_insert ON "ProductionEvent" FOR INSERT TO erp_platform_organization WITH CHECK (production_order_scope("tenantId","companyId","orderId",'operate'));
CREATE POLICY production_update ON "ProductionEvent" FOR UPDATE TO erp_platform_organization USING (production_order_scope("tenantId","companyId","orderId",'operate'));

DO $scope$ DECLARE ns text := current_schema(); BEGIN
  EXECUTE format('ALTER FUNCTION production_scope(uuid,uuid,uuid,text,boolean) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION production_profile_scope(uuid,uuid,uuid,text) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION production_bom_scope(uuid,uuid,uuid,text) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION production_order_scope(uuid,uuid,uuid,text) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION production_posting_context(uuid,uuid,uuid,uuid) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION production_profile_guard() SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION production_bom_guard() SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION production_bom_line_guard() SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION production_order_guard() SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION production_event_guard() SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION production_event_finalize() SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION production_reservation_guard() SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION production_stock_line_guard() SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION production_ledger_guard() SET search_path TO pg_catalog, %I',ns);
END $scope$;
REVOKE ALL ON FUNCTION production_scope(uuid,uuid,uuid,text,boolean),
  production_profile_scope(uuid,uuid,uuid,text),
  production_bom_scope(uuid,uuid,uuid,text),
  production_order_scope(uuid,uuid,uuid,text),
  production_posting_context(uuid,uuid,uuid,uuid),
  production_profile_guard(),
  production_bom_guard(),
  production_bom_line_guard(),
  production_order_guard(),
  production_event_guard(),
  production_event_finalize(),
  production_reservation_guard(),
  production_stock_line_guard(),
  production_ledger_guard() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION production_scope(uuid,uuid,uuid,text,boolean),
  production_profile_scope(uuid,uuid,uuid,text),
  production_bom_scope(uuid,uuid,uuid,text),
  production_order_scope(uuid,uuid,uuid,text) TO erp_platform_organization;

INSERT INTO "OrgRole"(id,"tenantId",code,name,"nameArabic",permissions)
SELECT gen_random_uuid(),id,'production-planner','Production Planner','مخطط الإنتاج',
  ARRAY['workspace.read','manufacturing.view','manufacturing.plan'] FROM "OrgTenant" ON CONFLICT ("tenantId",code) DO NOTHING;

COMMIT;
