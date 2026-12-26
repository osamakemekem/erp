BEGIN;

-- CreateTable
CREATE TABLE "PosTerminal" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "locationId" UUID NOT NULL,
    "cashAccountId" UUID NOT NULL,
    "customerId" UUID NOT NULL,
    "priceListId" UUID NOT NULL,
    "salesJournalId" UUID NOT NULL,
    "code" VARCHAR(24) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "PosTerminal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PosShift" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "terminalId" UUID NOT NULL,
    "openedById" UUID NOT NULL,
    "openedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "openingCash" DECIMAL(20,4) NOT NULL,
    "openingBookCash" DECIMAL(20,4) NOT NULL,
    "closedById" UUID,
    "closedAt" TIMESTAMPTZ(3),
    "countedCash" DECIMAL(20,4),
    "expectedCash" DECIMAL(20,4),
    "discrepancyNote" VARCHAR(250),
    "idempotencyKey" UUID NOT NULL,
    "fingerprint" CHAR(64) NOT NULL,

    CONSTRAINT "PosShift_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PosTerminal_tenantId_companyId_id_key" ON "PosTerminal"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "pos_terminal_scoped_branch_key" ON "PosTerminal"("tenantId", "companyId", "branchId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "PosTerminal_tenantId_companyId_code_key" ON "PosTerminal"("tenantId", "companyId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "PosTerminal_tenantId_companyId_cashAccountId_key" ON "PosTerminal"("tenantId", "companyId", "cashAccountId");

-- CreateIndex
CREATE INDEX "PosShift_tenantId_companyId_terminalId_openedAt_idx" ON "PosShift"("tenantId", "companyId", "terminalId", "openedAt");

-- CreateIndex
CREATE UNIQUE INDEX "PosShift_tenantId_companyId_id_key" ON "PosShift"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "PosShift_tenantId_companyId_idempotencyKey_key" ON "PosShift"("tenantId", "companyId", "idempotencyKey");

-- AddForeignKey
ALTER TABLE "PosTerminal" ADD CONSTRAINT "PosTerminal_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PosTerminal" ADD CONSTRAINT "PosTerminal_tenantId_companyId_branchId_fkey" FOREIGN KEY ("tenantId", "companyId", "branchId") REFERENCES "OrgBranch"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PosTerminal" ADD CONSTRAINT "PosTerminal_tenantId_companyId_locationId_fkey" FOREIGN KEY ("tenantId", "companyId", "locationId") REFERENCES "StockLocation"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PosTerminal" ADD CONSTRAINT "PosTerminal_tenantId_companyId_cashAccountId_fkey" FOREIGN KEY ("tenantId", "companyId", "cashAccountId") REFERENCES "TreasuryAccount"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PosTerminal" ADD CONSTRAINT "PosTerminal_tenantId_companyId_customerId_fkey" FOREIGN KEY ("tenantId", "companyId", "customerId") REFERENCES "TradeContact"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PosTerminal" ADD CONSTRAINT "PosTerminal_tenantId_companyId_priceListId_fkey" FOREIGN KEY ("tenantId", "companyId", "priceListId") REFERENCES "CatalogPriceList"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PosTerminal" ADD CONSTRAINT "PosTerminal_tenantId_companyId_salesJournalId_fkey" FOREIGN KEY ("tenantId", "companyId", "salesJournalId") REFERENCES "LedgerJournal"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PosShift" ADD CONSTRAINT "PosShift_tenantId_companyId_branchId_terminalId_fkey" FOREIGN KEY ("tenantId", "companyId", "branchId", "terminalId") REFERENCES "PosTerminal"("tenantId", "companyId", "branchId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PosShift" ADD CONSTRAINT "PosShift_openedById_fkey" FOREIGN KEY ("openedById") REFERENCES "AuthIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PosShift" ADD CONSTRAINT "PosShift_closedById_fkey" FOREIGN KEY ("closedById") REFERENCES "AuthIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PosTerminal" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PosTerminal" FORCE ROW LEVEL SECURITY;
ALTER TABLE "PosShift" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PosShift" FORCE ROW LEVEL SECURITY;
ALTER TABLE "PosShift" ADD CONSTRAINT pos_shift_values CHECK (
  "openingCash" >= 0 AND (("closedAt" IS NULL AND "closedById" IS NULL AND "expectedCash" IS NULL AND "countedCash" IS NULL AND "discrepancyNote" IS NULL)
    OR ("closedAt" IS NOT NULL AND "closedById" IS NOT NULL AND "expectedCash" IS NOT NULL AND "countedCash" IS NOT NULL AND "countedCash" >= 0
      AND ("expectedCash" = "countedCash" OR nullif(btrim("discrepancyNote"),'') IS NOT NULL)))
);
CREATE UNIQUE INDEX pos_one_open_shift ON "PosShift"("tenantId","companyId","terminalId") WHERE "closedAt" IS NULL;

CREATE FUNCTION pos_scope(tenant_arg uuid,company_arg uuid,branch_arg uuid,action_arg text,discover_arg boolean DEFAULT false)
RETURNS boolean LANGUAGE sql STABLE AS $pos$
  SELECT tenant_arg = org_tenant() AND company_arg = org_company()
    AND org_feature_permitted(tenant_arg,'pos')
    AND org_can(tenant_arg,'pos.view',company_arg,branch_arg,discover_arg)
    AND (action_arg = 'view' OR org_can(tenant_arg,'pos.' || action_arg,company_arg,branch_arg,discover_arg))
$pos$;

GRANT SELECT,INSERT,UPDATE ON "PosTerminal" TO erp_platform_organization;
GRANT SELECT ON "PosShift" TO erp_platform_organization;
CREATE POLICY pos_terminal_read ON "PosTerminal" FOR SELECT TO erp_platform_organization
  USING (pos_scope("tenantId","companyId","branchId",'view'));
CREATE POLICY pos_terminal_insert ON "PosTerminal" FOR INSERT TO erp_platform_organization
  WITH CHECK (pos_scope("tenantId","companyId","branchId",'admin'));
CREATE POLICY pos_terminal_update ON "PosTerminal" FOR UPDATE TO erp_platform_organization
  USING (pos_scope("tenantId","companyId","branchId",'admin')) WITH CHECK (pos_scope("tenantId","companyId","branchId",'admin'));
CREATE POLICY pos_shift_read ON "PosShift" FOR SELECT TO erp_platform_organization
  USING (pos_scope("tenantId","companyId","branchId",'view') AND (
    "openedById" = org_actor() OR pos_scope("tenantId","companyId","branchId",'admin')
  ));

CREATE FUNCTION pos_terminal_ready(t "PosTerminal") RETURNS boolean
LANGUAGE sql STABLE AS $pos$
  SELECT EXISTS (
    SELECT FROM "StockLocation" l JOIN "StockWarehouse" w ON w."tenantId" = l."tenantId"
      AND w."companyId" = l."companyId" AND w.id = l."warehouseId"
    WHERE l."tenantId" = t."tenantId" AND l."companyId" = t."companyId" AND l.id = t."locationId"
      AND l.active AND w.active AND w."branchId" = t."branchId"
  ) AND EXISTS (
    SELECT FROM "TreasuryAccount" a JOIN "LedgerAccount" l ON l."tenantId" = a."tenantId"
      AND l."companyId" = a."companyId" AND l.id = a."ledgerAccountId"
    WHERE a."tenantId" = t."tenantId" AND a."companyId" = t."companyId" AND a.id = t."cashAccountId"
      AND a."branchId" = t."branchId" AND a.kind = 'cash' AND a.active AND l.active
  ) AND EXISTS (
    SELECT FROM "TradeContact" c WHERE c."tenantId" = t."tenantId" AND c."companyId" = t."companyId"
      AND c.id = t."customerId" AND c.active AND c.customer
  ) AND EXISTS (
    SELECT FROM "CatalogPriceList" l JOIN "OrgCompany" c ON c."tenantId" = l."tenantId" AND c.id = l."companyId"
    WHERE l."tenantId" = t."tenantId" AND l."companyId" = t."companyId" AND l.id = t."priceListId"
      AND l.active AND l.currency = c."baseCurrency"
  ) AND EXISTS (
    SELECT FROM "LedgerJournal" j WHERE j."tenantId" = t."tenantId" AND j."companyId" = t."companyId"
      AND j.id = t."salesJournalId" AND j.type = 'sales'
  )
$pos$;

CREATE FUNCTION pos_terminal_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $pos$
BEGIN
  PERFORM ledger_lock(NEW."companyId");
  IF TG_OP = 'UPDATE' THEN
    IF (NEW.id,NEW."tenantId",NEW."companyId",NEW."branchId",NEW."locationId",NEW."cashAccountId",NEW."customerId",NEW."priceListId",NEW."salesJournalId",NEW.code)
      IS DISTINCT FROM (OLD.id,OLD."tenantId",OLD."companyId",OLD."branchId",OLD."locationId",OLD."cashAccountId",OLD."customerId",OLD."priceListId",OLD."salesJournalId",OLD.code) THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Terminal identity and posting references are immutable';
    END IF;
    IF NOT NEW.active AND OLD.active AND EXISTS (
      SELECT FROM "PosShift" s WHERE s."tenantId" = NEW."tenantId" AND s."companyId" = NEW."companyId"
        AND s."terminalId" = NEW.id AND s."closedAt" IS NULL
    ) THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Close the terminal shift before archiving';
    END IF;
  END IF;
  IF NEW.active AND pos_terminal_ready(NEW) IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Configure eligible POS inventory, cash, customer, pricing and sales journal references';
  END IF;
  RETURN NEW;
END
$pos$;
CREATE TRIGGER pos_terminal_rules BEFORE INSERT OR UPDATE ON "PosTerminal" FOR EACH ROW EXECUTE FUNCTION pos_terminal_guard();

CREATE FUNCTION pos_cash_book(terminal_arg "PosTerminal") RETURNS numeric LANGUAGE sql STABLE AS $pos$
  SELECT coalesce(sum(l."baseDebit" - l."baseCredit"),0)
  FROM "TreasuryAccount" a JOIN "LedgerLine" l
    ON l."tenantId" = a."tenantId" AND l."companyId" = a."companyId" AND l."accountId" = a."ledgerAccountId"
  JOIN "LedgerEntry" e ON e."tenantId" = l."tenantId" AND e."companyId" = l."companyId" AND e.id = l."entryId"
  WHERE a."tenantId" = terminal_arg."tenantId" AND a."companyId" = terminal_arg."companyId"
    AND a.id = terminal_arg."cashAccountId" AND e.status = 'posted'
$pos$;

CREATE FUNCTION pos_open_shift(tenant_arg uuid,company_arg uuid,terminal_arg uuid,opening_arg numeric,key_arg uuid,fingerprint_arg text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $pos$
DECLARE
  t "PosTerminal"%ROWTYPE;
  prior "PosShift"%ROWTYPE;
  shift_id uuid := gen_random_uuid();
BEGIN
  PERFORM ledger_lock(company_arg);
  SELECT * INTO t FROM "PosTerminal" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND id = terminal_arg;
  IF NOT FOUND OR pos_scope(tenant_arg,company_arg,t."branchId",'operate') IS NOT TRUE THEN RETURN NULL; END IF;
  SELECT * INTO prior FROM "PosShift" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "idempotencyKey" = key_arg;
  IF FOUND THEN
    IF prior."fingerprint" <> fingerprint_arg OR prior."openedById" <> org_actor() THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Shift retry differs from the original';
    END IF;
    RETURN prior.id;
  END IF;
  IF NOT t.active OR pos_terminal_ready(t) IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Terminal is unavailable for opening';
  END IF;
  INSERT INTO "PosShift"(id,"tenantId","companyId","branchId","terminalId","openedById","openedAt","openingCash","openingBookCash","idempotencyKey",fingerprint)
    VALUES(shift_id,tenant_arg,company_arg,t."branchId",t.id,org_actor(),clock_timestamp(),opening_arg,pos_cash_book(t),key_arg,fingerprint_arg);
  RETURN shift_id;
END
$pos$;

CREATE FUNCTION pos_close_shift(tenant_arg uuid,company_arg uuid,shift_arg uuid,counted_arg numeric,note_arg text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $pos$
DECLARE
  shift_row "PosShift"%ROWTYPE;
  terminal_row "PosTerminal"%ROWTYPE;
  expected_amount numeric;
BEGIN
  PERFORM ledger_lock(company_arg);
  SELECT * INTO shift_row FROM "PosShift" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND id = shift_arg;
  IF NOT FOUND OR (pos_scope(tenant_arg,company_arg,shift_row."branchId",'admin') OR
    (shift_row."openedById" = org_actor() AND pos_scope(tenant_arg,company_arg,shift_row."branchId",'operate'))) IS NOT TRUE THEN RETURN NULL; END IF;
  IF shift_row."closedAt" IS NOT NULL THEN
    IF (shift_row."countedCash",shift_row."discrepancyNote") IS DISTINCT FROM (counted_arg,note_arg) THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Shift was closed with a different cash count';
    END IF;
    RETURN shift_arg;
  END IF;
  SELECT * INTO terminal_row FROM "PosTerminal" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND id = shift_row."terminalId";
  expected_amount := shift_row."openingCash" + pos_cash_book(terminal_row) - shift_row."openingBookCash";
  IF counted_arg <> expected_amount AND nullif(btrim(note_arg),'') IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Explain the difference from the expected drawer cash';
  END IF;
  UPDATE "PosShift" SET "closedAt" = clock_timestamp(),"closedById" = org_actor(),"countedCash" = counted_arg,
    "expectedCash" = expected_amount,"discrepancyNote" = note_arg WHERE id = shift_arg;
  RETURN shift_arg;
END
$pos$;

CREATE FUNCTION pos_shift_cash(tenant_arg uuid,company_arg uuid,shift_arg uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER AS $pos$
  SELECT coalesce(s."expectedCash",s."openingCash" + pos_cash_book(t) - s."openingBookCash")::text
  FROM "PosShift" s JOIN "PosTerminal" t ON t."tenantId" = s."tenantId" AND t."companyId" = s."companyId" AND t.id = s."terminalId"
  WHERE s."tenantId" = tenant_arg AND s."companyId" = company_arg AND s.id = shift_arg
    AND pos_scope(s."tenantId",s."companyId",s."branchId",'view')
    AND (s."openedById" = org_actor() OR pos_scope(s."tenantId",s."companyId",s."branchId",'admin'))
$pos$;

CREATE FUNCTION pos_setup_options(tenant_arg uuid,company_arg uuid,resource_arg text,search_arg text,branch_arg uuid)
RETURNS TABLE(id uuid,code text,name text) LANGUAGE sql STABLE SECURITY DEFINER AS $pos$
  WITH options AS (
    SELECT b.id,b.code,b.name FROM "OrgBranch" b
    WHERE resource_arg = 'branches' AND b."tenantId" = tenant_arg AND b."companyId" = company_arg
      AND pos_scope(tenant_arg,company_arg,b.id,'admin')
    UNION ALL
    SELECT l.id,l.code,l.name FROM "StockLocation" l JOIN "StockWarehouse" w ON w."tenantId" = l."tenantId"
      AND w."companyId" = l."companyId" AND w.id = l."warehouseId"
    WHERE resource_arg = 'locations' AND l."tenantId" = tenant_arg AND l."companyId" = company_arg
      AND l.active AND w.active AND w."branchId" = branch_arg
    UNION ALL
    SELECT a.id,a.code,a.name FROM "TreasuryAccount" a
    WHERE resource_arg = 'cash-accounts' AND a."tenantId" = tenant_arg AND a."companyId" = company_arg
      AND a.active AND a.kind = 'cash' AND a."branchId" = branch_arg
    UNION ALL
    SELECT c.id,c.code,c.name FROM "TradeContact" c
    WHERE resource_arg = 'customers' AND c."tenantId" = tenant_arg AND c."companyId" = company_arg AND c.active AND c.customer
    UNION ALL
    SELECT l.id,l.code,l.name FROM "CatalogPriceList" l JOIN "OrgCompany" c ON c."tenantId" = l."tenantId" AND c.id = l."companyId"
    WHERE resource_arg = 'price-lists' AND l."tenantId" = tenant_arg AND l."companyId" = company_arg AND l.active AND l.currency = c."baseCurrency"
    UNION ALL
    SELECT j.id,j.code,j.name FROM "LedgerJournal" j
    WHERE resource_arg = 'journals' AND j."tenantId" = tenant_arg AND j."companyId" = company_arg AND j.type = 'sales'
  )
  SELECT o.id,o.code::text,o.name::text FROM options o
  WHERE pos_scope(tenant_arg,company_arg,branch_arg,'admin',branch_arg IS NULL)
    AND (search_arg = '' OR strpos(lower(o.code || ' ' || o.name),lower(search_arg)) > 0)
  ORDER BY o.code,o.id LIMIT 100
$pos$;

DO $scope$ DECLARE ns text := current_schema(); BEGIN
  EXECUTE format('ALTER FUNCTION pos_scope(uuid,uuid,uuid,text,boolean) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION pos_terminal_ready("PosTerminal") SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION pos_terminal_guard() SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION pos_cash_book("PosTerminal") SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION pos_open_shift(uuid,uuid,uuid,numeric,uuid,text) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION pos_close_shift(uuid,uuid,uuid,numeric,text) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION pos_shift_cash(uuid,uuid,uuid) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION pos_setup_options(uuid,uuid,text,text,uuid) SET search_path TO pg_catalog, %I',ns);
END $scope$;
REVOKE ALL ON FUNCTION pos_scope(uuid,uuid,uuid,text,boolean),pos_terminal_ready("PosTerminal"),pos_terminal_guard(),pos_cash_book("PosTerminal"),
  pos_open_shift(uuid,uuid,uuid,numeric,uuid,text),pos_close_shift(uuid,uuid,uuid,numeric,text),pos_shift_cash(uuid,uuid,uuid),
  pos_setup_options(uuid,uuid,text,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION pos_scope(uuid,uuid,uuid,text,boolean),pos_open_shift(uuid,uuid,uuid,numeric,uuid,text),
  pos_close_shift(uuid,uuid,uuid,numeric,text),pos_shift_cash(uuid,uuid,uuid),pos_setup_options(uuid,uuid,text,text,uuid) TO erp_platform_organization;

INSERT INTO "OrgRole"(id,"tenantId",code,name,"nameArabic",permissions)
SELECT gen_random_uuid(),t.id,r.code,r.name,r.translated,r.permissions FROM "OrgTenant" t
CROSS JOIN (VALUES
  ('pos-cashier','POS Cashier','أمين صندوق نقطة البيع',ARRAY['workspace.read','pos.view','pos.operate']),
  ('pos-supervisor','POS Supervisor','مشرف نقطة البيع',ARRAY['workspace.read','pos.view','pos.operate','pos.refund','pos.admin'])
) r(code,name,translated,permissions)
ON CONFLICT ("tenantId",code) DO NOTHING;

COMMIT;
