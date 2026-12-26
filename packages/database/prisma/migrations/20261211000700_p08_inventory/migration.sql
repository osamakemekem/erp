BEGIN;

ALTER TYPE "LedgerJournalType" ADD VALUE 'inventory';
ALTER TYPE "LedgerPostingPurpose" ADD VALUE 'stockAdjustmentGain';
ALTER TYPE "LedgerPostingPurpose" ADD VALUE 'stockAdjustmentLoss';

-- CreateEnum
CREATE TYPE "StockDocumentStatus" AS ENUM ('draft', 'posted', 'cancelled');

-- CreateEnum
CREATE TYPE "StockDocumentKind" AS ENUM ('receipt', 'delivery', 'transfer', 'adjustment', 'receiptReturn', 'deliveryReturn');

-- CreateTable
CREATE TABLE "StockWarehouse" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "code" VARCHAR(32) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "branchId" UUID,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "StockWarehouse_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockLocation" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "warehouseId" UUID NOT NULL,
    "code" VARCHAR(32) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "StockLocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockBalance" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "locationId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "onHand" DECIMAL(21,6) NOT NULL DEFAULT 0,
    "reserved" DECIMAL(21,6) NOT NULL DEFAULT 0,

    CONSTRAINT "StockBalance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockValuation" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "quantity" DECIMAL(21,6) NOT NULL DEFAULT 0,
    "value" DECIMAL(20,4) NOT NULL DEFAULT 0,
    "lastDate" DATE,

    CONSTRAINT "StockValuation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockReservation" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "locationId" UUID NOT NULL,
    "quantity" DECIMAL(21,6) NOT NULL,
    "consumed" DECIMAL(21,6) NOT NULL DEFAULT 0,
    "releasedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "idempotencyKey" UUID NOT NULL,
    "fingerprint" CHAR(64) NOT NULL,

    CONSTRAINT "StockReservation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockDocument" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "kind" "StockDocumentKind" NOT NULL,
    "status" "StockDocumentStatus" NOT NULL DEFAULT 'draft',
    "date" DATE NOT NULL,
    "reference" VARCHAR(80) NOT NULL,
    "notes" VARCHAR(500),
    "idempotencyKey" UUID NOT NULL,
    "fingerprint" CHAR(64) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "postedAt" TIMESTAMPTZ(3),
    "postedById" UUID,
    "ledgerEntryId" UUID,

    CONSTRAINT "StockDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockDocumentLine" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "productId" UUID NOT NULL,
    "sourceId" UUID,
    "destinationId" UUID,
    "reservationId" UUID,
    "originalLineId" UUID,
    "quantity" DECIMAL(21,6) NOT NULL,
    "unitId" UUID NOT NULL,
    "baseQuantity" DECIMAL(21,6) NOT NULL,
    "inboundValue" DECIMAL(20,4),

    CONSTRAINT "StockDocumentLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockMovement" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "lineId" UUID NOT NULL,
    "baseQuantity" DECIMAL(21,6) NOT NULL,
    "value" DECIMAL(20,4) NOT NULL,
    "date" DATE NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockMovement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "StockWarehouse_tenantId_companyId_code_key" ON "StockWarehouse"("tenantId", "companyId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "StockWarehouse_tenantId_companyId_id_key" ON "StockWarehouse"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "StockLocation_tenantId_companyId_warehouseId_code_key" ON "StockLocation"("tenantId", "companyId", "warehouseId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "StockLocation_tenantId_companyId_id_key" ON "StockLocation"("tenantId", "companyId", "id");

-- CreateIndex
CREATE INDEX "StockBalance_tenantId_companyId_productId_idx" ON "StockBalance"("tenantId", "companyId", "productId");

-- CreateIndex
CREATE UNIQUE INDEX "StockBalance_tenantId_companyId_locationId_productId_key" ON "StockBalance"("tenantId", "companyId", "locationId", "productId");

-- CreateIndex
CREATE UNIQUE INDEX "StockBalance_tenantId_companyId_id_key" ON "StockBalance"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "StockValuation_tenantId_companyId_productId_key" ON "StockValuation"("tenantId", "companyId", "productId");

-- CreateIndex
CREATE UNIQUE INDEX "StockValuation_tenantId_companyId_id_key" ON "StockValuation"("tenantId", "companyId", "id");

-- CreateIndex
CREATE INDEX "StockReservation_tenantId_companyId_productId_locationId_re_idx" ON "StockReservation"("tenantId", "companyId", "productId", "locationId", "releasedAt");

-- CreateIndex
CREATE UNIQUE INDEX "StockReservation_tenantId_companyId_idempotencyKey_key" ON "StockReservation"("tenantId", "companyId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "StockReservation_tenantId_companyId_id_key" ON "StockReservation"("tenantId", "companyId", "id");

-- CreateIndex
CREATE INDEX "StockDocument_tenantId_companyId_status_date_idx" ON "StockDocument"("tenantId", "companyId", "status", "date");

-- CreateIndex
CREATE UNIQUE INDEX "StockDocument_tenantId_companyId_ledgerEntryId_key" ON "StockDocument"("tenantId", "companyId", "ledgerEntryId");

-- CreateIndex
CREATE UNIQUE INDEX "StockDocument_tenantId_companyId_idempotencyKey_key" ON "StockDocument"("tenantId", "companyId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "StockDocument_tenantId_companyId_id_key" ON "StockDocument"("tenantId", "companyId", "id");

-- CreateIndex
CREATE INDEX "StockDocumentLine_tenantId_companyId_originalLineId_idx" ON "StockDocumentLine"("tenantId", "companyId", "originalLineId");

-- CreateIndex
CREATE INDEX "StockDocumentLine_tenantId_companyId_productId_idx" ON "StockDocumentLine"("tenantId", "companyId", "productId");

-- CreateIndex
CREATE UNIQUE INDEX "StockDocumentLine_tenantId_companyId_documentId_position_key" ON "StockDocumentLine"("tenantId", "companyId", "documentId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "StockDocumentLine_tenantId_companyId_id_key" ON "StockDocumentLine"("tenantId", "companyId", "id");

-- CreateIndex
CREATE INDEX "StockMovement_tenantId_companyId_date_id_idx" ON "StockMovement"("tenantId", "companyId", "date", "id");

-- CreateIndex
CREATE UNIQUE INDEX "StockMovement_tenantId_companyId_lineId_key" ON "StockMovement"("tenantId", "companyId", "lineId");

-- CreateIndex
CREATE UNIQUE INDEX "StockMovement_tenantId_companyId_id_key" ON "StockMovement"("tenantId", "companyId", "id");

-- AddForeignKey
ALTER TABLE "StockWarehouse" ADD CONSTRAINT "StockWarehouse_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockWarehouse" ADD CONSTRAINT "StockWarehouse_tenantId_companyId_branchId_fkey" FOREIGN KEY ("tenantId", "companyId", "branchId") REFERENCES "OrgBranch"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockLocation" ADD CONSTRAINT "StockLocation_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockLocation" ADD CONSTRAINT "StockLocation_tenantId_companyId_warehouseId_fkey" FOREIGN KEY ("tenantId", "companyId", "warehouseId") REFERENCES "StockWarehouse"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockBalance" ADD CONSTRAINT "StockBalance_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockBalance" ADD CONSTRAINT "StockBalance_tenantId_companyId_locationId_fkey" FOREIGN KEY ("tenantId", "companyId", "locationId") REFERENCES "StockLocation"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockBalance" ADD CONSTRAINT "StockBalance_tenantId_companyId_productId_fkey" FOREIGN KEY ("tenantId", "companyId", "productId") REFERENCES "CatalogProduct"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockValuation" ADD CONSTRAINT "StockValuation_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockValuation" ADD CONSTRAINT "StockValuation_tenantId_companyId_productId_fkey" FOREIGN KEY ("tenantId", "companyId", "productId") REFERENCES "CatalogProduct"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockReservation" ADD CONSTRAINT "StockReservation_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockReservation" ADD CONSTRAINT "StockReservation_tenantId_companyId_productId_fkey" FOREIGN KEY ("tenantId", "companyId", "productId") REFERENCES "CatalogProduct"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockReservation" ADD CONSTRAINT "StockReservation_tenantId_companyId_locationId_fkey" FOREIGN KEY ("tenantId", "companyId", "locationId") REFERENCES "StockLocation"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockDocument" ADD CONSTRAINT "StockDocument_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockDocument" ADD CONSTRAINT "StockDocument_postedById_fkey" FOREIGN KEY ("postedById") REFERENCES "AuthIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockDocument" ADD CONSTRAINT "StockDocument_tenantId_companyId_ledgerEntryId_fkey" FOREIGN KEY ("tenantId", "companyId", "ledgerEntryId") REFERENCES "LedgerEntry"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockDocumentLine" ADD CONSTRAINT "StockDocumentLine_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockDocumentLine" ADD CONSTRAINT "StockDocumentLine_tenantId_companyId_documentId_fkey" FOREIGN KEY ("tenantId", "companyId", "documentId") REFERENCES "StockDocument"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockDocumentLine" ADD CONSTRAINT "StockDocumentLine_tenantId_companyId_productId_fkey" FOREIGN KEY ("tenantId", "companyId", "productId") REFERENCES "CatalogProduct"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockDocumentLine" ADD CONSTRAINT "StockDocumentLine_tenantId_companyId_sourceId_fkey" FOREIGN KEY ("tenantId", "companyId", "sourceId") REFERENCES "StockLocation"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockDocumentLine" ADD CONSTRAINT "StockDocumentLine_tenantId_companyId_destinationId_fkey" FOREIGN KEY ("tenantId", "companyId", "destinationId") REFERENCES "StockLocation"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockDocumentLine" ADD CONSTRAINT "StockDocumentLine_tenantId_companyId_reservationId_fkey" FOREIGN KEY ("tenantId", "companyId", "reservationId") REFERENCES "StockReservation"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockDocumentLine" ADD CONSTRAINT "StockDocumentLine_tenantId_companyId_originalLineId_fkey" FOREIGN KEY ("tenantId", "companyId", "originalLineId") REFERENCES "StockDocumentLine"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockDocumentLine" ADD CONSTRAINT "StockDocumentLine_tenantId_companyId_unitId_fkey" FOREIGN KEY ("tenantId", "companyId", "unitId") REFERENCES "CatalogUnit"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_tenantId_companyId_lineId_fkey" FOREIGN KEY ("tenantId", "companyId", "lineId") REFERENCES "StockDocumentLine"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "StockBalance" ADD CHECK ("onHand" >= 0 AND "reserved" >= 0 AND "reserved" <= "onHand");
ALTER TABLE "StockValuation" ADD CHECK ("quantity" >= 0 AND "value" >= 0 AND ("quantity" > 0 OR "value" = 0));
ALTER TABLE "StockReservation" ADD CHECK ("quantity" > 0 AND "consumed" BETWEEN 0 AND "quantity");
ALTER TABLE "StockDocument" ADD CHECK (
  ("status" = 'posted' AND "postedById" IS NOT NULL AND "postedAt" IS NOT NULL)
  OR ("status" <> 'posted' AND "postedById" IS NULL AND "postedAt" IS NULL AND "ledgerEntryId" IS NULL)
);
ALTER TABLE "StockDocumentLine" ADD CHECK ("quantity" > 0 AND "baseQuantity" > 0 AND "position" > 0),
  ADD CHECK ("inboundValue" IS NULL OR "inboundValue" >= 0),
  ADD CHECK ("sourceId" IS NOT NULL OR "destinationId" IS NOT NULL),
  ADD CHECK ("sourceId" IS NULL OR "destinationId" IS NULL OR "sourceId" <> "destinationId");
ALTER TABLE "StockMovement" ADD CHECK ("baseQuantity" > 0 AND "value" >= 0);

CREATE FUNCTION stock_scope(tenant_arg uuid, company_arg uuid, action_arg text)
RETURNS boolean LANGUAGE sql STABLE AS $scope$
  SELECT tenant_arg = org_tenant() AND company_arg = org_company()
    AND org_can(tenant_arg, 'inventory.view', company_arg, NULL, false)
    AND (action_arg = 'view' OR org_can(tenant_arg, 'inventory.' || action_arg, company_arg, NULL, false))
    AND org_feature_permitted(tenant_arg, 'inventory')
$scope$;

CREATE FUNCTION stock_line_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $guard$
DECLARE
  scope_tenant uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD."tenantId" ELSE NEW."tenantId" END;
  scope_company uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD."companyId" ELSE NEW."companyId" END;
  document_id uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD."documentId" ELSE NEW."documentId" END;
  doc_kind "StockDocumentKind";
  doc_state "StockDocumentStatus";
  quantity_factor numeric;
  quantity_scale integer;
BEGIN
  PERFORM ledger_lock(scope_company);
  SELECT d."kind", d."status" INTO doc_kind, doc_state FROM "StockDocument" d
    WHERE d."tenantId" = scope_tenant AND d."companyId" = scope_company AND d."id" = document_id;
  IF doc_state IS DISTINCT FROM 'draft' THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Only a draft stock document can change lines';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  IF TG_OP = 'UPDATE' AND (OLD."id", OLD."tenantId", OLD."companyId", OLD."documentId") IS DISTINCT FROM
    (NEW."id", NEW."tenantId", NEW."companyId", NEW."documentId") THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Stock line identity is immutable';
  END IF;
  SELECT CASE WHEN p."unitId" = u."id" THEN 1 ELSE c."baseQuantity" END, u."precision"
    INTO quantity_factor, quantity_scale
    FROM "CatalogProduct" p JOIN "CatalogUnit" u ON u."id" = NEW."unitId" AND u."tenantId" = scope_tenant AND u."companyId" = scope_company AND u."active"
    LEFT JOIN "CatalogConversion" c ON c."productId" = p."id" AND c."unitId" = u."id" AND c."active"
    WHERE p."tenantId" = scope_tenant AND p."companyId" = scope_company AND p."id" = NEW."productId"
      AND p."kind" = 'stockable' AND p."active";
  IF quantity_factor IS NULL OR round(NEW."quantity", quantity_scale) <> NEW."quantity" OR
    round(NEW."quantity" * quantity_factor, 6) <> NEW."quantity" * quantity_factor THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Use an active stockable product and a supported unit quantity';
  END IF;
  NEW."baseQuantity" := NEW."quantity" * quantity_factor;
  IF NOT (
    CASE doc_kind
      WHEN 'receipt' THEN NEW."sourceId" IS NULL AND NEW."destinationId" IS NOT NULL
      WHEN 'delivery' THEN NEW."sourceId" IS NOT NULL AND NEW."destinationId" IS NULL
      WHEN 'transfer' THEN NEW."sourceId" IS NOT NULL AND NEW."destinationId" IS NOT NULL
      WHEN 'adjustment' THEN (NEW."sourceId" IS NOT NULL) <> (NEW."destinationId" IS NOT NULL)
      WHEN 'receiptReturn' THEN NEW."sourceId" IS NOT NULL AND NEW."destinationId" IS NULL
      WHEN 'deliveryReturn' THEN NEW."sourceId" IS NULL AND NEW."destinationId" IS NOT NULL
    END
  ) OR (NEW."originalLineId" IS NOT NULL) <> (doc_kind IN ('receiptReturn','deliveryReturn'))
    OR (NEW."id" = NEW."originalLineId")
    OR (NEW."reservationId" IS NOT NULL AND doc_kind <> 'delivery')
    OR (NEW."inboundValue" IS NOT NULL) <> (doc_kind = 'receipt' OR (doc_kind = 'adjustment' AND NEW."destinationId" IS NOT NULL)) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Stock line does not match its document kind';
  END IF;
  RETURN NEW;
END
$guard$;

CREATE FUNCTION stock_document_guard() RETURNS trigger LANGUAGE plpgsql AS $guard$
BEGIN
  IF TG_OP = 'DELETE' OR OLD."status" <> 'draft' THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Completed stock documents are immutable';
  END IF;
  IF (NEW."tenantId", NEW."companyId", NEW."id", NEW."idempotencyKey", NEW."kind") IS DISTINCT FROM
    (OLD."tenantId", OLD."companyId", OLD."id", OLD."idempotencyKey", OLD."kind") THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Stock document identity is immutable';
  END IF;
  RETURN NEW;
END
$guard$;

CREATE FUNCTION stock_movement_immutable() RETURNS trigger LANGUAGE plpgsql AS $guard$
BEGIN
  RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Posted stock movement is immutable';
END
$guard$;

DO $scope$
DECLARE ns text := current_schema();
BEGIN
  EXECUTE format('ALTER FUNCTION stock_scope(uuid, uuid, text) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION stock_line_guard() SET search_path TO pg_catalog, %I', ns);
END
$scope$;
REVOKE ALL ON FUNCTION stock_scope(uuid, uuid, text), stock_line_guard(), stock_document_guard(), stock_movement_immutable() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION stock_scope(uuid, uuid, text) TO erp_platform_organization;
CREATE TRIGGER stock_guard BEFORE UPDATE OR DELETE ON "StockDocument" FOR EACH ROW EXECUTE FUNCTION stock_document_guard();
CREATE TRIGGER stock_guard BEFORE INSERT OR UPDATE OR DELETE ON "StockDocumentLine" FOR EACH ROW EXECUTE FUNCTION stock_line_guard();
CREATE TRIGGER stock_guard BEFORE UPDATE OR DELETE ON "StockMovement" FOR EACH ROW EXECUTE FUNCTION stock_movement_immutable();

ALTER TABLE "StockWarehouse" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "StockWarehouse" FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON "StockWarehouse" TO erp_platform_organization;
CREATE POLICY stock_read ON "StockWarehouse" FOR SELECT TO erp_platform_organization
  USING (stock_scope("tenantId", "companyId", 'view'));
CREATE POLICY stock_admin ON "StockWarehouse" FOR ALL TO erp_platform_organization
  USING (stock_scope("tenantId", "companyId", 'admin'));

ALTER TABLE "StockLocation" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "StockLocation" FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON "StockLocation" TO erp_platform_organization;
CREATE POLICY stock_read ON "StockLocation" FOR SELECT TO erp_platform_organization
  USING (stock_scope("tenantId", "companyId", 'view'));
CREATE POLICY stock_admin ON "StockLocation" FOR ALL TO erp_platform_organization
  USING (stock_scope("tenantId", "companyId", 'admin'));

ALTER TABLE "StockBalance" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "StockBalance" FORCE ROW LEVEL SECURITY;
GRANT SELECT ON "StockBalance" TO erp_platform_organization;
CREATE POLICY stock_read ON "StockBalance" FOR SELECT TO erp_platform_organization
  USING (stock_scope("tenantId", "companyId", 'view'));

ALTER TABLE "StockValuation" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "StockValuation" FORCE ROW LEVEL SECURITY;
GRANT SELECT ON "StockValuation" TO erp_platform_organization;
CREATE POLICY stock_read ON "StockValuation" FOR SELECT TO erp_platform_organization
  USING (stock_scope("tenantId", "companyId", 'view'));

ALTER TABLE "StockReservation" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "StockReservation" FORCE ROW LEVEL SECURITY;
GRANT SELECT ON "StockReservation" TO erp_platform_organization;
CREATE POLICY stock_read ON "StockReservation" FOR SELECT TO erp_platform_organization
  USING (stock_scope("tenantId", "companyId", 'view'));

ALTER TABLE "StockDocument" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "StockDocument" FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON "StockDocument" TO erp_platform_organization;
CREATE POLICY stock_read ON "StockDocument" FOR SELECT TO erp_platform_organization
  USING (stock_scope("tenantId", "companyId", 'view'));
CREATE POLICY stock_draft_insert ON "StockDocument" FOR INSERT TO erp_platform_organization
  WITH CHECK (stock_scope("tenantId", "companyId", 'create') AND "status" = 'draft');
CREATE POLICY stock_draft_update ON "StockDocument" FOR UPDATE TO erp_platform_organization
  USING (stock_scope("tenantId", "companyId", 'update') AND "status" = 'draft')
  WITH CHECK (stock_scope("tenantId", "companyId", 'update') AND "status" IN ('draft','cancelled'));

ALTER TABLE "StockDocumentLine" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "StockDocumentLine" FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON "StockDocumentLine" TO erp_platform_organization;
CREATE POLICY stock_read ON "StockDocumentLine" FOR SELECT TO erp_platform_organization
  USING (stock_scope("tenantId", "companyId", 'view'));
CREATE POLICY stock_line_insert ON "StockDocumentLine" FOR INSERT TO erp_platform_organization
  WITH CHECK (stock_scope("tenantId", "companyId", 'create') AND EXISTS (SELECT 1 FROM "StockDocument" d WHERE d."id" = "StockDocumentLine"."documentId" AND d."status" = 'draft'));
CREATE POLICY stock_line_update ON "StockDocumentLine" FOR UPDATE TO erp_platform_organization
  USING (stock_scope("tenantId", "companyId", 'update') AND EXISTS (SELECT 1 FROM "StockDocument" d WHERE d."id" = "StockDocumentLine"."documentId" AND d."status" = 'draft'));
CREATE POLICY stock_line_delete ON "StockDocumentLine" FOR DELETE TO erp_platform_organization
  USING (stock_scope("tenantId", "companyId", 'update') AND EXISTS (SELECT 1 FROM "StockDocument" d WHERE d."id" = "StockDocumentLine"."documentId" AND d."status" = 'draft'));

ALTER TABLE "StockMovement" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "StockMovement" FORCE ROW LEVEL SECURITY;
GRANT SELECT ON "StockMovement" TO erp_platform_organization;
CREATE POLICY stock_read ON "StockMovement" FOR SELECT TO erp_platform_organization
  USING (stock_scope("tenantId", "companyId", 'view'));

COMMIT;
