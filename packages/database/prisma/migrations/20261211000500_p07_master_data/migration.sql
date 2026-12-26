BEGIN;

-- CreateEnum
CREATE TYPE "CatalogProductKind" AS ENUM ('stockable', 'service');

-- CreateTable
CREATE TABLE "TradeContact" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "code" VARCHAR(32) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "email" VARCHAR(254),
    "phone" VARCHAR(32),
    "taxNumber" VARCHAR(64),
    "customer" BOOLEAN NOT NULL DEFAULT false,
    "supplier" BOOLEAN NOT NULL DEFAULT false,
    "paymentDays" INTEGER NOT NULL DEFAULT 0,
    "creditLimit" DECIMAL(19,4),
    "receivableAccountId" UUID,
    "payableAccountId" UUID,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "TradeContact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TradeAddress" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "contactId" UUID NOT NULL,
    "label" VARCHAR(80) NOT NULL,
    "line1" VARCHAR(160) NOT NULL,
    "line2" VARCHAR(160),
    "city" VARCHAR(100) NOT NULL,
    "region" VARCHAR(100),
    "postalCode" VARCHAR(20),
    "country" CHAR(2) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "TradeAddress_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TradeContactPerson" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "contactId" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "position" VARCHAR(100),
    "email" VARCHAR(254),
    "phone" VARCHAR(32),
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "TradeContactPerson_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CatalogCategory" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "code" VARCHAR(32) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "CatalogCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CatalogUnit" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "precision" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "CatalogUnit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CatalogProduct" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "sku" VARCHAR(40) NOT NULL,
    "barcode" VARCHAR(64),
    "name" VARCHAR(160) NOT NULL,
    "kind" "CatalogProductKind" NOT NULL,
    "categoryId" UUID NOT NULL,
    "unitId" UUID NOT NULL,
    "taxId" UUID,
    "revenueAccountId" UUID,
    "inventoryAccountId" UUID,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "CatalogProduct_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CatalogConversion" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "unitId" UUID NOT NULL,
    "baseQuantity" DECIMAL(19,6) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "CatalogConversion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CatalogPriceList" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "code" VARCHAR(32) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "CatalogPriceList_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CatalogPrice" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "listId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "amount" DECIMAL(19,4) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "CatalogPrice_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TradeContact_tenantId_companyId_active_name_idx" ON "TradeContact"("tenantId", "companyId", "active", "name");

-- CreateIndex
CREATE UNIQUE INDEX "TradeContact_tenantId_companyId_code_key" ON "TradeContact"("tenantId", "companyId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "TradeContact_tenantId_companyId_id_key" ON "TradeContact"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "TradeAddress_tenantId_companyId_contactId_label_key" ON "TradeAddress"("tenantId", "companyId", "contactId", "label");

-- CreateIndex
CREATE UNIQUE INDEX "TradeAddress_tenantId_companyId_id_key" ON "TradeAddress"("tenantId", "companyId", "id");

-- CreateIndex
CREATE INDEX "TradeContactPerson_tenantId_companyId_contactId_idx" ON "TradeContactPerson"("tenantId", "companyId", "contactId");

-- CreateIndex
CREATE UNIQUE INDEX "TradeContactPerson_tenantId_companyId_id_key" ON "TradeContactPerson"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "CatalogCategory_tenantId_companyId_code_key" ON "CatalogCategory"("tenantId", "companyId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "CatalogCategory_tenantId_companyId_id_key" ON "CatalogCategory"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "CatalogUnit_tenantId_companyId_code_key" ON "CatalogUnit"("tenantId", "companyId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "CatalogUnit_tenantId_companyId_id_key" ON "CatalogUnit"("tenantId", "companyId", "id");

-- CreateIndex
CREATE INDEX "CatalogProduct_tenantId_companyId_active_name_idx" ON "CatalogProduct"("tenantId", "companyId", "active", "name");

-- CreateIndex
CREATE UNIQUE INDEX "CatalogProduct_tenantId_companyId_sku_key" ON "CatalogProduct"("tenantId", "companyId", "sku");

-- CreateIndex
CREATE UNIQUE INDEX "CatalogProduct_tenantId_companyId_barcode_key" ON "CatalogProduct"("tenantId", "companyId", "barcode");

-- CreateIndex
CREATE UNIQUE INDEX "CatalogProduct_tenantId_companyId_id_key" ON "CatalogProduct"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "CatalogConversion_tenantId_companyId_productId_unitId_key" ON "CatalogConversion"("tenantId", "companyId", "productId", "unitId");

-- CreateIndex
CREATE UNIQUE INDEX "CatalogConversion_tenantId_companyId_id_key" ON "CatalogConversion"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "CatalogPriceList_tenantId_companyId_code_key" ON "CatalogPriceList"("tenantId", "companyId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "CatalogPriceList_tenantId_companyId_id_key" ON "CatalogPriceList"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "CatalogPrice_tenantId_companyId_listId_productId_key" ON "CatalogPrice"("tenantId", "companyId", "listId", "productId");

-- CreateIndex
CREATE UNIQUE INDEX "CatalogPrice_tenantId_companyId_id_key" ON "CatalogPrice"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "LedgerTax_tenantId_companyId_id_key" ON "LedgerTax"("tenantId", "companyId", "id");

-- AddForeignKey
ALTER TABLE "TradeContact" ADD CONSTRAINT "TradeContact_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TradeContact" ADD CONSTRAINT "TradeContact_tenantId_companyId_receivableAccountId_fkey" FOREIGN KEY ("tenantId", "companyId", "receivableAccountId") REFERENCES "LedgerAccount"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TradeContact" ADD CONSTRAINT "TradeContact_tenantId_companyId_payableAccountId_fkey" FOREIGN KEY ("tenantId", "companyId", "payableAccountId") REFERENCES "LedgerAccount"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TradeAddress" ADD CONSTRAINT "TradeAddress_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TradeAddress" ADD CONSTRAINT "TradeAddress_tenantId_companyId_contactId_fkey" FOREIGN KEY ("tenantId", "companyId", "contactId") REFERENCES "TradeContact"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TradeContactPerson" ADD CONSTRAINT "TradeContactPerson_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TradeContactPerson" ADD CONSTRAINT "TradeContactPerson_tenantId_companyId_contactId_fkey" FOREIGN KEY ("tenantId", "companyId", "contactId") REFERENCES "TradeContact"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CatalogCategory" ADD CONSTRAINT "CatalogCategory_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CatalogUnit" ADD CONSTRAINT "CatalogUnit_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CatalogProduct" ADD CONSTRAINT "CatalogProduct_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CatalogProduct" ADD CONSTRAINT "CatalogProduct_tenantId_companyId_categoryId_fkey" FOREIGN KEY ("tenantId", "companyId", "categoryId") REFERENCES "CatalogCategory"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CatalogProduct" ADD CONSTRAINT "CatalogProduct_tenantId_companyId_unitId_fkey" FOREIGN KEY ("tenantId", "companyId", "unitId") REFERENCES "CatalogUnit"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CatalogProduct" ADD CONSTRAINT "CatalogProduct_tenantId_companyId_taxId_fkey" FOREIGN KEY ("tenantId", "companyId", "taxId") REFERENCES "LedgerTax"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CatalogProduct" ADD CONSTRAINT "CatalogProduct_tenantId_companyId_revenueAccountId_fkey" FOREIGN KEY ("tenantId", "companyId", "revenueAccountId") REFERENCES "LedgerAccount"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CatalogProduct" ADD CONSTRAINT "CatalogProduct_tenantId_companyId_inventoryAccountId_fkey" FOREIGN KEY ("tenantId", "companyId", "inventoryAccountId") REFERENCES "LedgerAccount"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CatalogConversion" ADD CONSTRAINT "CatalogConversion_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CatalogConversion" ADD CONSTRAINT "CatalogConversion_tenantId_companyId_productId_fkey" FOREIGN KEY ("tenantId", "companyId", "productId") REFERENCES "CatalogProduct"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CatalogConversion" ADD CONSTRAINT "CatalogConversion_tenantId_companyId_unitId_fkey" FOREIGN KEY ("tenantId", "companyId", "unitId") REFERENCES "CatalogUnit"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CatalogPriceList" ADD CONSTRAINT "CatalogPriceList_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CatalogPrice" ADD CONSTRAINT "CatalogPrice_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CatalogPrice" ADD CONSTRAINT "CatalogPrice_tenantId_companyId_listId_fkey" FOREIGN KEY ("tenantId", "companyId", "listId") REFERENCES "CatalogPriceList"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CatalogPrice" ADD CONSTRAINT "CatalogPrice_tenantId_companyId_productId_fkey" FOREIGN KEY ("tenantId", "companyId", "productId") REFERENCES "CatalogProduct"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "TradeContact" ADD CHECK ("customer" OR "supplier"),
  ADD CHECK ("paymentDays" BETWEEN 0 AND 365),
  ADD CHECK ("creditLimit" IS NULL OR ("customer" AND "creditLimit" >= 0)),
  ADD CHECK ("customer" OR "receivableAccountId" IS NULL),
  ADD CHECK ("supplier" OR "payableAccountId" IS NULL);
ALTER TABLE "TradeAddress" ADD CHECK ("country" ~ '^[A-Z]{2}$');
ALTER TABLE "CatalogUnit" ADD CHECK ("precision" BETWEEN 0 AND 6);
ALTER TABLE "CatalogProduct" ADD CHECK ("kind" = 'stockable' OR "inventoryAccountId" IS NULL);
ALTER TABLE "CatalogConversion" ADD CHECK ("baseQuantity" > 0);
ALTER TABLE "CatalogPriceList" ADD CHECK ("currency" ~ '^[A-Z]{3}$');
ALTER TABLE "CatalogPrice" ADD CHECK ("amount" >= 0);

CREATE FUNCTION master_scope(tenant_arg uuid, company_arg uuid, module_arg text, action_arg text)
RETURNS boolean LANGUAGE sql STABLE AS $scope$
  SELECT tenant_arg = org_tenant() AND company_arg = org_company()
    AND org_can(tenant_arg, module_arg || '.view', company_arg, NULL, false)
    AND (action_arg = 'view' OR org_can(tenant_arg, module_arg || '.' || action_arg, company_arg, NULL, false))
    AND org_feature_permitted(tenant_arg, module_arg)
$scope$;

CREATE FUNCTION master_eligible_account(tenant_arg uuid, company_arg uuid, account_arg uuid, type_arg "LedgerAccountType")
RETURNS boolean LANGUAGE sql STABLE AS $scope$
  SELECT account_arg IS NULL OR EXISTS (
    SELECT 1 FROM "LedgerAccount" a WHERE a."tenantId" = tenant_arg AND a."companyId" = company_arg
      AND a."id" = account_arg AND a."type" = type_arg AND a."active" AND a."postable"
  )
$scope$;

CREATE FUNCTION master_reference_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $guard$
BEGIN
  IF NOT NEW."active" THEN RETURN NEW; END IF;
  IF TG_TABLE_NAME = 'TradeContact' THEN
    IF NOT master_eligible_account(NEW."tenantId", NEW."companyId", NEW."receivableAccountId", 'asset')
      OR NOT master_eligible_account(NEW."tenantId", NEW."companyId", NEW."payableAccountId", 'liability') THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Contact requires eligible control accounts';
    END IF;
  ELSIF TG_TABLE_NAME IN ('TradeAddress', 'TradeContactPerson') THEN
    IF NOT EXISTS (SELECT 1 FROM "TradeContact" c WHERE c."tenantId" = NEW."tenantId"
      AND c."companyId" = NEW."companyId" AND c."id" = NEW."contactId" AND c."active") THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Contact must be active';
    END IF;
  ELSIF TG_TABLE_NAME = 'CatalogProduct' THEN
    IF NOT master_eligible_account(NEW."tenantId", NEW."companyId", NEW."revenueAccountId", 'revenue')
      OR NOT master_eligible_account(NEW."tenantId", NEW."companyId", NEW."inventoryAccountId", 'asset')
      OR NOT EXISTS (SELECT 1 FROM "CatalogUnit" u WHERE u."tenantId" = NEW."tenantId"
        AND u."companyId" = NEW."companyId" AND u."id" = NEW."unitId" AND u."active")
      OR NOT EXISTS (SELECT 1 FROM "CatalogCategory" c WHERE c."tenantId" = NEW."tenantId"
        AND c."companyId" = NEW."companyId" AND c."id" = NEW."categoryId" AND c."active")
      OR (NEW."taxId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "LedgerTax" t WHERE t."tenantId" = NEW."tenantId"
        AND t."companyId" = NEW."companyId" AND t."id" = NEW."taxId" AND t."active")) THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Product references must be active and eligible';
    END IF;
    IF TG_OP = 'UPDATE' AND NEW."unitId" <> OLD."unitId" AND (
      EXISTS (SELECT 1 FROM "CatalogConversion" WHERE "productId" = OLD."id")
      OR EXISTS (SELECT 1 FROM "CatalogPrice" WHERE "productId" = OLD."id")
    ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'A priced product or product with conversions keeps its base unit'; END IF;
  ELSIF TG_TABLE_NAME = 'CatalogConversion' THEN
    IF NOT EXISTS (SELECT 1 FROM "CatalogProduct" p WHERE p."tenantId" = NEW."tenantId"
        AND p."companyId" = NEW."companyId" AND p."id" = NEW."productId" AND p."active" AND p."unitId" <> NEW."unitId")
      OR NOT EXISTS (SELECT 1 FROM "CatalogUnit" u WHERE u."tenantId" = NEW."tenantId"
        AND u."companyId" = NEW."companyId" AND u."id" = NEW."unitId" AND u."active") THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Conversion requires active distinct units';
    END IF;
  ELSIF TG_TABLE_NAME = 'CatalogPrice' THEN
    IF NOT EXISTS (SELECT 1 FROM "CatalogProduct" p WHERE p."tenantId" = NEW."tenantId"
        AND p."companyId" = NEW."companyId" AND p."id" = NEW."productId" AND p."active")
      OR NOT EXISTS (SELECT 1 FROM "CatalogPriceList" l WHERE l."tenantId" = NEW."tenantId"
        AND l."companyId" = NEW."companyId" AND l."id" = NEW."listId" AND l."active") THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Price requires an active list and product';
    END IF;
  END IF;
  RETURN NEW;
END
$guard$;
DO $scope$
DECLARE ns text := current_schema();
BEGIN
  EXECUTE format('ALTER FUNCTION master_scope(uuid, uuid, text, text) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION master_eligible_account(uuid, uuid, uuid, %I."LedgerAccountType") SET search_path TO pg_catalog, %I', ns, ns);
  EXECUTE format('ALTER FUNCTION master_reference_guard() SET search_path TO pg_catalog, %I', ns);
END
$scope$;
REVOKE ALL ON FUNCTION master_scope(uuid, uuid, text, text), master_eligible_account(uuid, uuid, uuid, "LedgerAccountType"), master_reference_guard() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION master_scope(uuid, uuid, text, text) TO erp_platform_organization;

ALTER TABLE "TradeContact" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "TradeContact" FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON "TradeContact" TO erp_platform_organization;
CREATE POLICY master_read ON "TradeContact" FOR SELECT TO erp_platform_organization
  USING (master_scope("tenantId", "companyId", 'contacts', 'view'));
CREATE POLICY master_insert ON "TradeContact" FOR INSERT TO erp_platform_organization
  WITH CHECK (master_scope("tenantId", "companyId", 'contacts', 'create'));
CREATE POLICY master_update ON "TradeContact" FOR UPDATE TO erp_platform_organization
  USING (master_scope("tenantId", "companyId", 'contacts', 'update'));
CREATE TRIGGER master_references BEFORE INSERT OR UPDATE ON "TradeContact"
  FOR EACH ROW EXECUTE FUNCTION master_reference_guard();

ALTER TABLE "TradeAddress" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "TradeAddress" FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON "TradeAddress" TO erp_platform_organization;
CREATE POLICY master_read ON "TradeAddress" FOR SELECT TO erp_platform_organization
  USING (master_scope("tenantId", "companyId", 'contacts', 'view'));
CREATE POLICY master_insert ON "TradeAddress" FOR INSERT TO erp_platform_organization
  WITH CHECK (master_scope("tenantId", "companyId", 'contacts', 'create'));
CREATE POLICY master_update ON "TradeAddress" FOR UPDATE TO erp_platform_organization
  USING (master_scope("tenantId", "companyId", 'contacts', 'update'));
CREATE TRIGGER master_references BEFORE INSERT OR UPDATE ON "TradeAddress"
  FOR EACH ROW EXECUTE FUNCTION master_reference_guard();

ALTER TABLE "TradeContactPerson" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "TradeContactPerson" FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON "TradeContactPerson" TO erp_platform_organization;
CREATE POLICY master_read ON "TradeContactPerson" FOR SELECT TO erp_platform_organization
  USING (master_scope("tenantId", "companyId", 'contacts', 'view'));
CREATE POLICY master_insert ON "TradeContactPerson" FOR INSERT TO erp_platform_organization
  WITH CHECK (master_scope("tenantId", "companyId", 'contacts', 'create'));
CREATE POLICY master_update ON "TradeContactPerson" FOR UPDATE TO erp_platform_organization
  USING (master_scope("tenantId", "companyId", 'contacts', 'update'));
CREATE TRIGGER master_references BEFORE INSERT OR UPDATE ON "TradeContactPerson"
  FOR EACH ROW EXECUTE FUNCTION master_reference_guard();

ALTER TABLE "CatalogCategory" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CatalogCategory" FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON "CatalogCategory" TO erp_platform_organization;
CREATE POLICY master_read ON "CatalogCategory" FOR SELECT TO erp_platform_organization
  USING (master_scope("tenantId", "companyId", 'catalog', 'view'));
CREATE POLICY master_insert ON "CatalogCategory" FOR INSERT TO erp_platform_organization
  WITH CHECK (master_scope("tenantId", "companyId", 'catalog', 'create'));
CREATE POLICY master_update ON "CatalogCategory" FOR UPDATE TO erp_platform_organization
  USING (master_scope("tenantId", "companyId", 'catalog', 'update'));

ALTER TABLE "CatalogUnit" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CatalogUnit" FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON "CatalogUnit" TO erp_platform_organization;
CREATE POLICY master_read ON "CatalogUnit" FOR SELECT TO erp_platform_organization
  USING (master_scope("tenantId", "companyId", 'catalog', 'view'));
CREATE POLICY master_insert ON "CatalogUnit" FOR INSERT TO erp_platform_organization
  WITH CHECK (master_scope("tenantId", "companyId", 'catalog', 'create'));
CREATE POLICY master_update ON "CatalogUnit" FOR UPDATE TO erp_platform_organization
  USING (master_scope("tenantId", "companyId", 'catalog', 'update'));

ALTER TABLE "CatalogProduct" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CatalogProduct" FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON "CatalogProduct" TO erp_platform_organization;
CREATE POLICY master_read ON "CatalogProduct" FOR SELECT TO erp_platform_organization
  USING (master_scope("tenantId", "companyId", 'catalog', 'view'));
CREATE POLICY master_insert ON "CatalogProduct" FOR INSERT TO erp_platform_organization
  WITH CHECK (master_scope("tenantId", "companyId", 'catalog', 'create'));
CREATE POLICY master_update ON "CatalogProduct" FOR UPDATE TO erp_platform_organization
  USING (master_scope("tenantId", "companyId", 'catalog', 'update'));
CREATE TRIGGER master_references BEFORE INSERT OR UPDATE ON "CatalogProduct"
  FOR EACH ROW EXECUTE FUNCTION master_reference_guard();

ALTER TABLE "CatalogConversion" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CatalogConversion" FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON "CatalogConversion" TO erp_platform_organization;
CREATE POLICY master_read ON "CatalogConversion" FOR SELECT TO erp_platform_organization
  USING (master_scope("tenantId", "companyId", 'catalog', 'view'));
CREATE POLICY master_insert ON "CatalogConversion" FOR INSERT TO erp_platform_organization
  WITH CHECK (master_scope("tenantId", "companyId", 'catalog', 'create'));
CREATE POLICY master_update ON "CatalogConversion" FOR UPDATE TO erp_platform_organization
  USING (master_scope("tenantId", "companyId", 'catalog', 'update'));
CREATE TRIGGER master_references BEFORE INSERT OR UPDATE ON "CatalogConversion"
  FOR EACH ROW EXECUTE FUNCTION master_reference_guard();

ALTER TABLE "CatalogPriceList" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CatalogPriceList" FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON "CatalogPriceList" TO erp_platform_organization;
CREATE POLICY master_read ON "CatalogPriceList" FOR SELECT TO erp_platform_organization
  USING (master_scope("tenantId", "companyId", 'catalog', 'view'));
CREATE POLICY master_insert ON "CatalogPriceList" FOR INSERT TO erp_platform_organization
  WITH CHECK (master_scope("tenantId", "companyId", 'catalog', 'create'));
CREATE POLICY master_update ON "CatalogPriceList" FOR UPDATE TO erp_platform_organization
  USING (master_scope("tenantId", "companyId", 'catalog', 'update'));

ALTER TABLE "CatalogPrice" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CatalogPrice" FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON "CatalogPrice" TO erp_platform_organization;
CREATE POLICY master_read ON "CatalogPrice" FOR SELECT TO erp_platform_organization
  USING (master_scope("tenantId", "companyId", 'catalog', 'view'));
CREATE POLICY master_insert ON "CatalogPrice" FOR INSERT TO erp_platform_organization
  WITH CHECK (master_scope("tenantId", "companyId", 'catalog', 'create'));
CREATE POLICY master_update ON "CatalogPrice" FOR UPDATE TO erp_platform_organization
  USING (master_scope("tenantId", "companyId", 'catalog', 'update'));
CREATE TRIGGER master_references BEFORE INSERT OR UPDATE ON "CatalogPrice"
  FOR EACH ROW EXECUTE FUNCTION master_reference_guard();

CREATE TABLE "MasterDataAudit" (
  "id" BIGSERIAL PRIMARY KEY,
  "tenantId" UUID NOT NULL,
  "companyId" UUID NOT NULL,
  "actorId" UUID,
  "module" VARCHAR(10) NOT NULL CHECK ("module" IN ('contacts','catalog')),
  "collection" VARCHAR(30) NOT NULL,
  "recordId" UUID NOT NULL,
  "action" VARCHAR(10) NOT NULL CHECK ("action" IN ('created','updated','archived','restored')),
  "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY ("tenantId","companyId") REFERENCES "OrgCompany"("tenantId","id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "MasterDataAudit_tenantId_companyId_collection_recordId_id_idx"
  ON "MasterDataAudit"("tenantId","companyId","collection","recordId","id");
ALTER TABLE "MasterDataAudit" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "MasterDataAudit" FORCE ROW LEVEL SECURITY;
GRANT SELECT ON "MasterDataAudit" TO erp_platform_organization;
CREATE POLICY master_audit_read ON "MasterDataAudit" FOR SELECT TO erp_platform_organization
  USING (master_scope("tenantId", "companyId", "module", 'view'));

CREATE FUNCTION master_record_audit() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $audit$
DECLARE event_name text;
BEGIN
  IF TG_OP = 'INSERT' THEN event_name := 'created';
  ELSIF NEW."active" AND NOT OLD."active" THEN event_name := 'restored';
  ELSIF NOT NEW."active" AND OLD."active" THEN event_name := 'archived';
  ELSE event_name := 'updated';
  END IF;
  INSERT INTO "MasterDataAudit" ("tenantId","companyId","actorId","module","collection","recordId","action")
    VALUES (NEW."tenantId", NEW."companyId", org_actor(), TG_ARGV[0], TG_TABLE_NAME, NEW."id", event_name);
  RETURN NEW;
END
$audit$;
DO $scope$
BEGIN
  EXECUTE format('ALTER FUNCTION master_record_audit() SET search_path TO pg_catalog, %I', current_schema());
END
$scope$;
REVOKE ALL ON FUNCTION master_record_audit() FROM PUBLIC;
CREATE TRIGGER master_audit AFTER INSERT OR UPDATE ON "TradeContact" FOR EACH ROW
  EXECUTE FUNCTION master_record_audit('contacts');
CREATE TRIGGER master_audit AFTER INSERT OR UPDATE ON "TradeAddress" FOR EACH ROW
  EXECUTE FUNCTION master_record_audit('contacts');
CREATE TRIGGER master_audit AFTER INSERT OR UPDATE ON "TradeContactPerson" FOR EACH ROW
  EXECUTE FUNCTION master_record_audit('contacts');
CREATE TRIGGER master_audit AFTER INSERT OR UPDATE ON "CatalogCategory" FOR EACH ROW
  EXECUTE FUNCTION master_record_audit('catalog');
CREATE TRIGGER master_audit AFTER INSERT OR UPDATE ON "CatalogUnit" FOR EACH ROW
  EXECUTE FUNCTION master_record_audit('catalog');
CREATE TRIGGER master_audit AFTER INSERT OR UPDATE ON "CatalogProduct" FOR EACH ROW
  EXECUTE FUNCTION master_record_audit('catalog');
CREATE TRIGGER master_audit AFTER INSERT OR UPDATE ON "CatalogConversion" FOR EACH ROW
  EXECUTE FUNCTION master_record_audit('catalog');
CREATE TRIGGER master_audit AFTER INSERT OR UPDATE ON "CatalogPriceList" FOR EACH ROW
  EXECUTE FUNCTION master_record_audit('catalog');
CREATE TRIGGER master_audit AFTER INSERT OR UPDATE ON "CatalogPrice" FOR EACH ROW
  EXECUTE FUNCTION master_record_audit('catalog');

COMMIT;
