BEGIN;

-- AlterTable
ALTER TABLE "CatalogProduct" ADD COLUMN     "familyId" UUID,
ADD COLUMN     "variantAttributes" JSONB NOT NULL DEFAULT '{}';

-- CreateTable
CREATE TABLE "CatalogProductFamily" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "code" VARCHAR(32) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "CatalogProductFamily_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CatalogProductFamily_tenantId_companyId_code_key" ON "CatalogProductFamily"("tenantId", "companyId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "CatalogProductFamily_tenantId_companyId_id_key" ON "CatalogProductFamily"("tenantId", "companyId", "id");

-- CreateIndex
CREATE INDEX "CatalogProduct_tenantId_companyId_familyId_idx" ON "CatalogProduct"("tenantId", "companyId", "familyId");

-- AddForeignKey
ALTER TABLE "CatalogProduct" ADD CONSTRAINT "CatalogProduct_tenantId_companyId_familyId_fkey" FOREIGN KEY ("tenantId", "companyId", "familyId") REFERENCES "CatalogProductFamily"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CatalogProductFamily" ADD CONSTRAINT "CatalogProductFamily_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE UNIQUE INDEX catalog_variant_family_attributes_key
  ON "CatalogProduct"("tenantId","companyId","familyId","variantAttributes") WHERE "familyId" IS NOT NULL;

ALTER TABLE "CatalogProductFamily" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CatalogProductFamily" FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT,UPDATE ON "CatalogProductFamily" TO erp_platform_organization;
CREATE POLICY master_read ON "CatalogProductFamily" FOR SELECT TO erp_platform_organization
  USING (master_scope("tenantId","companyId",'catalog','view'));
CREATE POLICY master_insert ON "CatalogProductFamily" FOR INSERT TO erp_platform_organization
  WITH CHECK (master_scope("tenantId","companyId",'catalog','create'));
CREATE POLICY master_update ON "CatalogProductFamily" FOR UPDATE TO erp_platform_organization
  USING (master_scope("tenantId","companyId",'catalog','update'));
CREATE TRIGGER master_audit AFTER INSERT OR UPDATE ON "CatalogProductFamily" FOR EACH ROW EXECUTE FUNCTION master_record_audit('catalog');

CREATE FUNCTION catalog_variant_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $variant$
BEGIN
  PERFORM ledger_lock(NEW."companyId");
  IF jsonb_typeof(NEW."variantAttributes") <> 'object'
    OR (NEW."familyId" IS NULL) <> (NEW."variantAttributes" = '{}'::jsonb) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Use a family and attributes together';
  END IF;
  IF (SELECT count(*) FROM jsonb_object_keys(NEW."variantAttributes")) > 6
    OR EXISTS (
      SELECT FROM jsonb_each(NEW."variantAttributes") a
      WHERE a.key !~ '^[a-z][a-z0-9_-]{0,31}$' OR jsonb_typeof(a.value) <> 'string'
        OR char_length(btrim(a.value #>> '{}')) NOT BETWEEN 1 AND 64
        OR (a.value #>> '{}') IS DISTINCT FROM btrim(a.value #>> '{}')
    ) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Invalid variant attributes';
  END IF;
  IF NEW.active AND NEW."familyId" IS NOT NULL AND NOT EXISTS (
    SELECT FROM "CatalogProductFamily" f
    WHERE f."tenantId" = NEW."tenantId" AND f."companyId" = NEW."companyId" AND f.id = NEW."familyId" AND f.active
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Active variants require an active family';
  END IF;
  RETURN NEW;
END
$variant$;

CREATE FUNCTION catalog_family_archive_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $family$
BEGIN
  PERFORM ledger_lock(NEW."companyId");
  IF OLD.active AND NOT NEW.active AND EXISTS (
    SELECT FROM "CatalogProduct" p WHERE p."tenantId" = NEW."tenantId" AND p."companyId" = NEW."companyId"
      AND p."familyId" = NEW.id AND p.active
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Archive the active variants before archiving their family';
  END IF;
  RETURN NEW;
END
$family$;

CREATE TRIGGER catalog_variant_check BEFORE INSERT OR UPDATE OF "familyId","variantAttributes",active ON "CatalogProduct"
  FOR EACH ROW EXECUTE FUNCTION catalog_variant_guard();
CREATE TRIGGER catalog_family_archive_check BEFORE UPDATE OF active ON "CatalogProductFamily"
  FOR EACH ROW EXECUTE FUNCTION catalog_family_archive_guard();

CREATE FUNCTION stock_barcode_lookup(tenant_arg uuid,company_arg uuid,barcode_arg text)
RETURNS TABLE(id uuid, sku varchar(40), name varchar(160), "unitId" uuid, units jsonb)
LANGUAGE sql STABLE SECURITY DEFINER AS $lookup$
  SELECT lookup.* FROM "CatalogProduct" p
  JOIN LATERAL stock_product_lookup(tenant_arg,company_arg,'',ARRAY[p.id]) lookup ON true
  WHERE p."tenantId" = tenant_arg AND p."companyId" = company_arg AND p.active AND p.barcode = barcode_arg
    AND stock_scope(tenant_arg,company_arg,'view') IS TRUE
$lookup$;

DO $scope$ DECLARE ns text := current_schema(); BEGIN
  EXECUTE format('ALTER FUNCTION catalog_variant_guard() SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION catalog_family_archive_guard() SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION stock_barcode_lookup(uuid,uuid,text) SET search_path TO pg_catalog, %I',ns);
END $scope$;
REVOKE ALL ON FUNCTION catalog_variant_guard(),catalog_family_archive_guard(),stock_barcode_lookup(uuid,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION stock_barcode_lookup(uuid,uuid,text) TO erp_platform_organization;

COMMIT;
