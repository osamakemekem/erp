BEGIN;

-- CreateTable
CREATE TABLE "StockLowAlert" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "ruleId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "locationId" UUID NOT NULL,
    "minimum" DECIMAL(21,6) NOT NULL,
    "availableAtOpen" DECIMAL(21,6) NOT NULL,
    "openedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMPTZ(3),

    CONSTRAINT "StockLowAlert_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockLowAlertReceipt" (
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "alertId" UUID NOT NULL,
    "recipientId" UUID NOT NULL,
    "readAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockLowAlertReceipt_pkey" PRIMARY KEY ("tenantId","companyId","alertId","recipientId")
);

-- CreateIndex
CREATE INDEX "StockLowAlert_tenantId_companyId_resolvedAt_openedAt_idx" ON "StockLowAlert"("tenantId", "companyId", "resolvedAt", "openedAt");

-- CreateIndex
CREATE UNIQUE INDEX "StockLowAlert_tenantId_companyId_id_key" ON "StockLowAlert"("tenantId", "companyId", "id");

-- AddForeignKey
ALTER TABLE "StockLowAlert" ADD CONSTRAINT "StockLowAlert_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockLowAlert" ADD CONSTRAINT "StockLowAlert_tenantId_companyId_ruleId_fkey" FOREIGN KEY ("tenantId", "companyId", "ruleId") REFERENCES "StockReorderRule"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockLowAlert" ADD CONSTRAINT "StockLowAlert_tenantId_companyId_productId_fkey" FOREIGN KEY ("tenantId", "companyId", "productId") REFERENCES "CatalogProduct"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockLowAlert" ADD CONSTRAINT "StockLowAlert_tenantId_companyId_locationId_fkey" FOREIGN KEY ("tenantId", "companyId", "locationId") REFERENCES "StockLocation"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockLowAlertReceipt" ADD CONSTRAINT "StockLowAlertReceipt_tenantId_companyId_alertId_fkey" FOREIGN KEY ("tenantId", "companyId", "alertId") REFERENCES "StockLowAlert"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockLowAlertReceipt" ADD CONSTRAINT "StockLowAlertReceipt_recipientId_fkey" FOREIGN KEY ("recipientId") REFERENCES "AuthIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "StockLowAlert" ADD CONSTRAINT stock_low_alert_threshold CHECK ("availableAtOpen" >= 0 AND "availableAtOpen" < minimum);
CREATE UNIQUE INDEX stock_low_alert_active_rule ON "StockLowAlert"("tenantId","companyId","ruleId") WHERE "resolvedAt" IS NULL;
ALTER TABLE "StockLowAlert" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "StockLowAlert" FORCE ROW LEVEL SECURITY;
ALTER TABLE "StockLowAlertReceipt" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "StockLowAlertReceipt" FORCE ROW LEVEL SECURITY;
GRANT SELECT ON "StockLowAlert","StockLowAlertReceipt" TO erp_platform_organization;
GRANT INSERT ON "StockLowAlertReceipt" TO erp_platform_organization;
CREATE POLICY stock_low_alert_read ON "StockLowAlert" FOR SELECT TO erp_platform_organization
  USING (stock_scope("tenantId","companyId",'view'));
CREATE POLICY stock_low_alert_receipt_read ON "StockLowAlertReceipt" FOR SELECT TO erp_platform_organization
  USING ("recipientId" = org_actor() AND stock_scope("tenantId","companyId",'view'));
CREATE POLICY stock_low_alert_receipt_write ON "StockLowAlertReceipt" FOR INSERT TO erp_platform_organization
  WITH CHECK ("recipientId" = org_actor() AND stock_scope("tenantId","companyId",'view'));

CREATE FUNCTION stock_refresh_low_alert(rule_arg uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER AS $refresh$
DECLARE
  r "StockReorderRule"%ROWTYPE;
  available numeric;
  low boolean;
BEGIN
  SELECT * INTO r FROM "StockReorderRule" WHERE id = rule_arg;
  IF NOT FOUND THEN RETURN; END IF;
  PERFORM ledger_lock(r."companyId");

  SELECT coalesce((SELECT b."onHand" - b.reserved FROM "StockBalance" b
    WHERE b."tenantId" = r."tenantId" AND b."companyId" = r."companyId" AND b."productId" = r."productId"
      AND b."locationId" = r."locationId"), 0) INTO available;
  low := r.active AND available < r.minimum AND stock_location_active(r."tenantId",r."companyId",r."locationId")
    AND EXISTS (SELECT FROM "CatalogProduct" p WHERE p."tenantId" = r."tenantId" AND p."companyId" = r."companyId"
      AND p.id = r."productId" AND p.active);
  UPDATE "StockLowAlert" SET "resolvedAt" = clock_timestamp()
    WHERE "tenantId" = r."tenantId" AND "companyId" = r."companyId" AND "ruleId" = r.id AND "resolvedAt" IS NULL
      AND (NOT low OR "productId" <> r."productId" OR "locationId" <> r."locationId");
  IF low THEN
    INSERT INTO "StockLowAlert"(id,"tenantId","companyId","ruleId","productId","locationId",minimum,"availableAtOpen", "openedAt")
      VALUES(gen_random_uuid(),r."tenantId",r."companyId",r.id,r."productId",r."locationId",r.minimum,available,clock_timestamp())
    ON CONFLICT ("tenantId","companyId","ruleId") WHERE "resolvedAt" IS NULL DO NOTHING;
  END IF;
END
$refresh$;

CREATE FUNCTION stock_check_low_alert() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER AS $check$
BEGIN
  IF TG_TABLE_NAME = 'StockReorderRule' THEN
    PERFORM stock_refresh_low_alert(NEW.id);
  ELSIF TG_TABLE_NAME = 'StockBalance' THEN
    IF (NEW."onHand", NEW.reserved) IS DISTINCT FROM (OLD."onHand", OLD.reserved) THEN
      PERFORM stock_refresh_low_alert(r.id) FROM "StockReorderRule" r
        WHERE r."tenantId" = NEW."tenantId" AND r."companyId" = NEW."companyId"
          AND r."productId" = NEW."productId" AND r."locationId" = NEW."locationId";
    END IF;
  ELSIF NEW.active IS DISTINCT FROM OLD.active THEN
    IF TG_TABLE_NAME = 'CatalogProduct' THEN
      PERFORM stock_refresh_low_alert(r.id) FROM "StockReorderRule" r
        WHERE r."tenantId" = NEW."tenantId" AND r."companyId" = NEW."companyId" AND r."productId" = NEW.id;
    ELSIF TG_TABLE_NAME = 'StockLocation' THEN
      PERFORM stock_refresh_low_alert(r.id) FROM "StockReorderRule" r
        WHERE r."tenantId" = NEW."tenantId" AND r."companyId" = NEW."companyId" AND r."locationId" = NEW.id;
    ELSE
      PERFORM stock_refresh_low_alert(r.id) FROM "StockReorderRule" r
        JOIN "StockLocation" l ON l."tenantId" = r."tenantId" AND l."companyId" = r."companyId" AND l.id = r."locationId"
        WHERE r."tenantId" = NEW."tenantId" AND r."companyId" = NEW."companyId" AND l."warehouseId" = NEW.id;
    END IF;
  END IF;
  RETURN NEW;
END
$check$;

DO $scope$ DECLARE ns text := current_schema(); BEGIN
  EXECUTE format('ALTER FUNCTION stock_refresh_low_alert(uuid) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION stock_check_low_alert() SET search_path TO pg_catalog, %I',ns);
END $scope$;
REVOKE ALL ON FUNCTION stock_refresh_low_alert(uuid),stock_check_low_alert() FROM PUBLIC;

CREATE TRIGGER stock_balance_low_alert AFTER UPDATE OF "onHand",reserved ON "StockBalance"
  FOR EACH ROW EXECUTE FUNCTION stock_check_low_alert();
CREATE TRIGGER stock_rule_low_alert AFTER INSERT OR UPDATE ON "StockReorderRule"
  FOR EACH ROW EXECUTE FUNCTION stock_check_low_alert();
CREATE TRIGGER stock_product_low_alert AFTER UPDATE OF active ON "CatalogProduct"
  FOR EACH ROW EXECUTE FUNCTION stock_check_low_alert();
CREATE TRIGGER stock_location_low_alert AFTER UPDATE OF active ON "StockLocation"
  FOR EACH ROW EXECUTE FUNCTION stock_check_low_alert();
CREATE TRIGGER stock_warehouse_low_alert AFTER UPDATE OF active ON "StockWarehouse"
  FOR EACH ROW EXECUTE FUNCTION stock_check_low_alert();

DO $backfill$ BEGIN
  PERFORM stock_refresh_low_alert(r.id) FROM "StockReorderRule" r WHERE r.active ORDER BY r."companyId", r.id;
END $backfill$;

COMMIT;
