BEGIN;

-- CreateTable
CREATE TABLE "PosTenderChannel" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "terminalId" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "methodId" UUID NOT NULL,
    "journalId" UUID NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "PosTenderChannel_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PosReceipt" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "shiftId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "originalId" UUID,
    "orderId" UUID,
    "shipmentId" UUID,
    "invoiceId" UUID,
    "number" VARCHAR(40) NOT NULL,
    "date" DATE NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "amount" DECIMAL(20,4),
    "postedAt" TIMESTAMPTZ(3),
    "postingXid" VARCHAR(24),
    "idempotencyKey" UUID NOT NULL,
    "fingerprint" CHAR(64) NOT NULL,

    CONSTRAINT "PosReceipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PosReceiptPayment" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "receiptId" UUID NOT NULL,
    "channelId" UUID NOT NULL,
    "settlementId" UUID NOT NULL,
    "amount" DECIMAL(20,4) NOT NULL,
    "reference" VARCHAR(80),

    CONSTRAINT "PosReceiptPayment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PosTenderChannel_tenantId_companyId_id_key" ON "PosTenderChannel"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "PosTenderChannel_tenantId_companyId_terminalId_methodId_key" ON "PosTenderChannel"("tenantId", "companyId", "terminalId", "methodId");

-- CreateIndex
CREATE INDEX "PosReceipt_tenantId_companyId_orderId_idx" ON "PosReceipt"("tenantId", "companyId", "orderId");

-- CreateIndex
CREATE INDEX "PosReceipt_tenantId_companyId_branchId_date_idx" ON "PosReceipt"("tenantId", "companyId", "branchId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "PosReceipt_tenantId_companyId_id_key" ON "PosReceipt"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "PosReceipt_tenantId_companyId_originalId_key" ON "PosReceipt"("tenantId", "companyId", "originalId");

-- CreateIndex
CREATE UNIQUE INDEX "PosReceipt_tenantId_companyId_invoiceId_key" ON "PosReceipt"("tenantId", "companyId", "invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "PosReceipt_tenantId_companyId_idempotencyKey_key" ON "PosReceipt"("tenantId", "companyId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "PosReceipt_tenantId_companyId_number_key" ON "PosReceipt"("tenantId", "companyId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "PosReceiptPayment_tenantId_companyId_settlementId_key" ON "PosReceiptPayment"("tenantId", "companyId", "settlementId");

-- CreateIndex
CREATE UNIQUE INDEX "PosReceiptPayment_tenantId_companyId_receiptId_channelId_key" ON "PosReceiptPayment"("tenantId", "companyId", "receiptId", "channelId");

-- CreateIndex
CREATE UNIQUE INDEX "pos_shift_scoped_branch_key" ON "PosShift"("tenantId", "companyId", "branchId", "id");

-- AddForeignKey
ALTER TABLE "PosTenderChannel" ADD CONSTRAINT "PosTenderChannel_tenantId_companyId_branchId_terminalId_fkey" FOREIGN KEY ("tenantId", "companyId", "branchId", "terminalId") REFERENCES "PosTerminal"("tenantId", "companyId", "branchId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PosTenderChannel" ADD CONSTRAINT "PosTenderChannel_tenantId_companyId_accountId_fkey" FOREIGN KEY ("tenantId", "companyId", "accountId") REFERENCES "TreasuryAccount"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PosTenderChannel" ADD CONSTRAINT "PosTenderChannel_tenantId_companyId_methodId_fkey" FOREIGN KEY ("tenantId", "companyId", "methodId") REFERENCES "TreasuryMethod"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PosTenderChannel" ADD CONSTRAINT "PosTenderChannel_tenantId_companyId_journalId_fkey" FOREIGN KEY ("tenantId", "companyId", "journalId") REFERENCES "LedgerJournal"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PosReceipt" ADD CONSTRAINT "PosReceipt_tenantId_companyId_branchId_shiftId_fkey" FOREIGN KEY ("tenantId", "companyId", "branchId", "shiftId") REFERENCES "PosShift"("tenantId", "companyId", "branchId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PosReceipt" ADD CONSTRAINT "PosReceipt_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "AuthIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PosReceipt" ADD CONSTRAINT "PosReceipt_tenantId_companyId_originalId_fkey" FOREIGN KEY ("tenantId", "companyId", "originalId") REFERENCES "PosReceipt"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PosReceipt" ADD CONSTRAINT "PosReceipt_tenantId_companyId_orderId_fkey" FOREIGN KEY ("tenantId", "companyId", "orderId") REFERENCES "SalesDocument"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PosReceipt" ADD CONSTRAINT "PosReceipt_tenantId_companyId_shipmentId_fkey" FOREIGN KEY ("tenantId", "companyId", "shipmentId") REFERENCES "SalesShipment"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PosReceipt" ADD CONSTRAINT "PosReceipt_tenantId_companyId_invoiceId_fkey" FOREIGN KEY ("tenantId", "companyId", "invoiceId") REFERENCES "SalesInvoice"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PosReceiptPayment" ADD CONSTRAINT "PosReceiptPayment_tenantId_companyId_receiptId_fkey" FOREIGN KEY ("tenantId", "companyId", "receiptId") REFERENCES "PosReceipt"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PosReceiptPayment" ADD CONSTRAINT "PosReceiptPayment_tenantId_companyId_channelId_fkey" FOREIGN KEY ("tenantId", "companyId", "channelId") REFERENCES "PosTenderChannel"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PosReceiptPayment" ADD CONSTRAINT "PosReceiptPayment_tenantId_companyId_settlementId_fkey" FOREIGN KEY ("tenantId", "companyId", "settlementId") REFERENCES "TreasurySettlement"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PosTenderChannel" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PosTenderChannel" FORCE ROW LEVEL SECURITY;
ALTER TABLE "PosReceipt" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PosReceipt" FORCE ROW LEVEL SECURITY;
ALTER TABLE "PosReceiptPayment" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PosReceiptPayment" FORCE ROW LEVEL SECURITY;

ALTER TABLE "PosReceipt" ADD CONSTRAINT pos_receipt_post_state CHECK (
  ("postedAt" IS NULL AND "postingXid" IS NOT NULL AND "amount" IS NULL AND "invoiceId" IS NULL)
  OR ("postedAt" IS NOT NULL AND "postingXid" IS NULL AND "amount" IS NOT NULL AND "amount" >= 0
    AND "invoiceId" IS NOT NULL AND "orderId" IS NOT NULL AND "shipmentId" IS NOT NULL)
);
ALTER TABLE "PosReceiptPayment" ADD CONSTRAINT pos_positive_payment CHECK (amount > 0);
CREATE UNIQUE INDEX pos_receipt_backend_context ON "PosReceipt"("postingXid") WHERE "postingXid" IS NOT NULL;
GRANT SELECT,INSERT,UPDATE ON "PosTenderChannel" TO erp_platform_organization;
GRANT SELECT ON "PosReceipt","PosReceiptPayment" TO erp_platform_organization;
CREATE POLICY pos_channel_read ON "PosTenderChannel" FOR SELECT TO erp_platform_organization
  USING (pos_scope("tenantId","companyId","branchId",'view'));
CREATE POLICY pos_channel_insert ON "PosTenderChannel" FOR INSERT TO erp_platform_organization
  WITH CHECK (pos_scope("tenantId","companyId","branchId",'admin'));
CREATE POLICY pos_channel_update ON "PosTenderChannel" FOR UPDATE TO erp_platform_organization
  USING (pos_scope("tenantId","companyId","branchId",'admin')) WITH CHECK (pos_scope("tenantId","companyId","branchId",'admin'));
CREATE POLICY pos_receipt_read ON "PosReceipt" FOR SELECT TO erp_platform_organization
  USING ("postedAt" IS NOT NULL AND pos_scope("tenantId","companyId","branchId",'view') AND (
    "actorId" = org_actor() OR pos_scope("tenantId","companyId","branchId",'admin') OR pos_scope("tenantId","companyId","branchId",'refund')
  ));
CREATE POLICY pos_receipt_payment_read ON "PosReceiptPayment" FOR SELECT TO erp_platform_organization
  USING (EXISTS (SELECT FROM "PosReceipt" r WHERE r."tenantId" = "PosReceiptPayment"."tenantId"
    AND r."companyId" = "PosReceiptPayment"."companyId" AND r.id = "PosReceiptPayment"."receiptId"));

CREATE FUNCTION pos_posting_context(tenant_arg uuid, company_arg uuid, branch_arg uuid, kind_arg text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $pos$
  SELECT pg_current_xact_id_if_assigned() IS NOT NULL AND EXISTS (
    SELECT FROM "PosReceipt" r WHERE r."tenantId" = tenant_arg AND r."companyId" = company_arg
      AND r."postingXid" = pg_current_xact_id_if_assigned()::text AND r."postedAt" IS NULL AND r."actorId" = org_actor()
      AND (branch_arg IS NULL OR r."branchId" = branch_arg) AND (kind_arg <> 'refund' OR r."originalId" IS NOT NULL)
  )
$pos$;

CREATE OR REPLACE FUNCTION sales_scope(tenant_arg uuid, company_arg uuid, action_arg text)
RETURNS boolean LANGUAGE sql STABLE AS $scope$
  SELECT tenant_arg = org_tenant() AND company_arg = org_company()
    AND org_feature_permitted(tenant_arg,'sales')
    AND (
      (org_can(tenant_arg,'sales.view',company_arg,NULL,false)
        AND (action_arg = 'view' OR org_can(tenant_arg,'sales.' || action_arg,company_arg,NULL,false)))
      OR (action_arg IN ('view','create','update','approve','post') AND pos_posting_context(tenant_arg,company_arg,NULL,'any'))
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
    )
$scope$;

CREATE FUNCTION pos_channel_ready(ch "PosTenderChannel") RETURNS boolean LANGUAGE sql STABLE AS $pos$
  SELECT EXISTS (
    SELECT FROM "PosTerminal" t JOIN "TreasuryAccount" a
      ON a."tenantId" = t."tenantId" AND a."companyId" = t."companyId" AND a."branchId" = t."branchId"
    JOIN "TreasuryMethod" m ON m."tenantId" = a."tenantId" AND m."companyId" = a."companyId"
    JOIN "LedgerJournal" j ON j."tenantId" = a."tenantId" AND j."companyId" = a."companyId"
    WHERE t."tenantId" = ch."tenantId" AND t."companyId" = ch."companyId" AND t.id = ch."terminalId"
      AND a.id = ch."accountId" AND a.active AND m.id = ch."methodId" AND m.active AND j.id = ch."journalId"
      AND j.type::text = a.kind::text AND treasury_ledger_eligible(ch."tenantId",ch."companyId",a."ledgerAccountId")
      AND ((m.kind = 'cash' AND a.id = t."cashAccountId") OR (m.kind <> 'cash' AND a.kind = 'bank'))
  )
$pos$;

CREATE FUNCTION pos_channel_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $pos$
BEGIN
  PERFORM ledger_lock(NEW."companyId");
  IF TG_OP = 'UPDATE' AND (NEW.id,NEW."tenantId",NEW."companyId",NEW."terminalId",NEW."branchId",NEW."accountId",NEW."methodId",NEW."journalId")
    IS DISTINCT FROM (OLD.id,OLD."tenantId",OLD."companyId",OLD."terminalId",OLD."branchId",OLD."accountId",OLD."methodId",OLD."journalId") THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Tender channel routing is immutable';
  END IF;
  IF NEW.active AND pos_channel_ready(NEW) IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Use the drawer for cash and a branch bank account for other tenders';
  END IF;
  RETURN NEW;
END
$pos$;
CREATE TRIGGER pos_channel_rules BEFORE INSERT OR UPDATE ON "PosTenderChannel" FOR EACH ROW EXECUTE FUNCTION pos_channel_guard();

CREATE FUNCTION pos_catalog(tenant_arg uuid, company_arg uuid, terminal_arg uuid, search_arg text, barcode_arg text)
RETURNS TABLE("id" uuid,"unitId" uuid,sku text,barcode text,name text,price text,"taxPercent" text,"taxInclusive" boolean)
LANGUAGE sql STABLE SECURITY DEFINER AS $pos$
  SELECT p.id,p."unitId",p.sku::text,p.barcode::text,p.name::text,c.amount::text,coalesce(v.percent,0)::text,coalesce(v.inclusive,false)
  FROM "PosTerminal" t JOIN "CatalogPrice" c ON c."tenantId" = t."tenantId" AND c."companyId" = t."companyId" AND c."listId" = t."priceListId"
  JOIN "CatalogProduct" p ON p."tenantId" = c."tenantId" AND p."companyId" = c."companyId" AND p.id = c."productId"
  JOIN "CatalogUnit" u ON u."tenantId" = p."tenantId" AND u."companyId" = p."companyId" AND u.id = p."unitId"
  LEFT JOIN "LedgerTax" v ON v."tenantId" = p."tenantId" AND v."companyId" = p."companyId" AND v.id = p."taxId" AND v.active
  WHERE t."tenantId" = tenant_arg AND t."companyId" = company_arg AND t.id = terminal_arg AND t.active
    AND pos_scope(t."tenantId",t."companyId",t."branchId",'view')
    AND c.active AND p.active AND u.active
    AND (barcode_arg IS NULL OR p.barcode = barcode_arg)
    AND (search_arg = '' OR strpos(lower(p.sku || ' ' || p.name),lower(search_arg)) > 0)
  ORDER BY p.sku,p.id LIMIT 100
$pos$;

CREATE FUNCTION pos_channels(tenant_arg uuid, company_arg uuid, terminal_arg uuid)
RETURNS TABLE(id uuid,kind text,name text,active boolean) LANGUAGE sql STABLE SECURITY DEFINER AS $pos$
  SELECT ch.id,m.kind::text,m.name::text,ch.active AND pos_channel_ready(ch)
  FROM "PosTenderChannel" ch JOIN "TreasuryMethod" m ON m."tenantId" = ch."tenantId" AND m."companyId" = ch."companyId" AND m.id = ch."methodId"
  WHERE ch."tenantId" = tenant_arg AND ch."companyId" = company_arg AND ch."terminalId" = terminal_arg
    AND pos_scope(ch."tenantId",ch."companyId",ch."branchId",'view')
  ORDER BY m.code,ch.id
$pos$;

CREATE OR REPLACE FUNCTION sales_approve(tenant_arg uuid, company_arg uuid, order_arg uuid, day_arg date, picks jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $approve$
DECLARE
  current_doc "SalesDocument"%ROWTYPE;
  contact "TradeContact"%ROWTYPE;
  line "SalesLine"%ROWTYPE;
  location_id uuid;
  reserved_id uuid;
  ready_stock_count int;
  base_quantity numeric;
  exchange numeric;
  order_total numeric;
  exposure numeric;
BEGIN
  IF sales_scope(tenant_arg,company_arg,'approve') IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Sales approval unavailable';
  END IF;
  PERFORM ledger_lock(company_arg);
  SELECT * INTO current_doc FROM "SalesDocument"
    WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "id" = order_arg AND "kind" = 'order';
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF current_doc."status" = 'approved' THEN
    IF current_doc."approvedDate" = day_arg AND picks = coalesce((
      SELECT jsonb_object_agg(l."id",r."locationId") FROM "SalesLine" l JOIN "StockReservation" r ON r."id" = l."reservationId"
        WHERE l."tenantId" = tenant_arg AND l."companyId" = company_arg AND l."documentId" = order_arg
    ),'{}'::jsonb) THEN RETURN order_arg; END IF;
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Sales approval retry differs';
  END IF;
  IF current_doc."status" <> 'submitted' OR day_arg < current_doc."date" THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Approve a submitted order on or after its business date';
  END IF;
  SELECT * INTO contact FROM "TradeContact" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg
    AND "id" = current_doc."customerId" AND "active" AND "customer";
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Sales approval requires an active customer'; END IF;
  SELECT exchange_rate INTO exchange FROM purchase_exchange(tenant_arg,company_arg,current_doc."currency",day_arg);
  SELECT round(sum("total") * exchange,4), count(*) FILTER (WHERE "snapshotKind" = 'stockable')
    INTO order_total, ready_stock_count FROM "SalesLine"
    WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "documentId" = order_arg;
  IF jsonb_typeof(picks) <> 'object' OR ready_stock_count <> (SELECT count(*) FROM jsonb_object_keys(picks)) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Choose a stock location for each stockable order line';
  END IF;
  IF contact."creditLimit" IS NOT NULL AND NOT pos_posting_context(tenant_arg,company_arg,NULL,'any') THEN
    exposure := sales_customer_exposure(tenant_arg,company_arg,contact."id");
    IF exposure + order_total > contact."creditLimit" THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Sales order exceeds the available customer credit limit';
    END IF;
  END IF;
  FOR line IN SELECT * FROM "SalesLine" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg
    AND "documentId" = order_arg AND "snapshotKind" = 'stockable' ORDER BY "position"
  LOOP
    location_id := (picks ->> line."id"::text)::uuid;
    IF NOT EXISTS (
      SELECT 1 FROM "StockLocation" l JOIN "StockWarehouse" w ON w."id" = l."warehouseId"
      WHERE l."tenantId" = tenant_arg AND l."companyId" = company_arg AND l."id" = location_id AND l."active" AND w."active"
        AND (org_can(tenant_arg,'sales.approve',company_arg,w."branchId",false)
          OR pos_posting_context(tenant_arg,company_arg,w."branchId",'any'))
        AND org_feature_permitted(tenant_arg,'inventory')
    ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Order line requires an eligible stock location'; END IF;
    base_quantity := line."quantity" * line."baseFactor";
    IF NOT EXISTS (
      SELECT 1 FROM "CatalogProduct" p JOIN "CatalogUnit" u ON u."id" = p."unitId"
      WHERE p."tenantId" = tenant_arg AND p."companyId" = company_arg AND p."id" = line."productId"
        AND p."active" AND p."kind" = 'stockable' AND u."active" AND round(base_quantity,u."precision") = base_quantity
    ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Stockable product or order quantity is unavailable'; END IF;
    PERFORM stock_apply_balance(tenant_arg,company_arg,line."productId",location_id,0,base_quantity);
    reserved_id := gen_random_uuid();
    INSERT INTO "StockReservation" ("id","tenantId","companyId","productId","locationId","quantity","idempotencyKey","fingerprint")
      VALUES (reserved_id,tenant_arg,company_arg,line."productId",location_id,base_quantity,reserved_id,
        encode(sha256(line."id"::text::bytea),'hex'));
    UPDATE "SalesLine" SET "reservationId" = reserved_id WHERE "id" = line."id";
  END LOOP;
  UPDATE "SalesDocument" SET "status" = 'approved', "approvedDate" = day_arg, "approvedBaseTotal" = order_total WHERE "id" = order_arg;
  RETURN order_arg;
END
$approve$;

CREATE OR REPLACE FUNCTION sales_post_shipment(tenant_arg uuid,company_arg uuid,order_arg uuid,kind_arg "SalesShipmentKind",key_arg uuid,
  fingerprint_arg text,day_arg date,reference_arg text,payload jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER AS $shipment$
DECLARE
  order_doc "SalesDocument"%ROWTYPE;
  existing "SalesShipment"%ROWTYPE;
  source_line "SalesShipmentLine"%ROWTYPE;
  order_line "SalesLine"%ROWTYPE;
  source_stock "StockDocumentLine"%ROWTYPE;
  item record;
  shipment_id uuid := gen_random_uuid();
  stock_document_id uuid;
  stock_line_id uuid;
  qty numeric;
  base_qty numeric;
  previously_posted numeric;
  base_unit_id uuid;
  location_id uuid;
  document_ref text;
  original_id uuid;
BEGIN
  IF sales_scope(tenant_arg,company_arg,'post') IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Sales posting unavailable';
  END IF;
  PERFORM ledger_lock(company_arg);
  SELECT * INTO existing FROM "SalesShipment" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "idempotencyKey" = key_arg;
  IF FOUND THEN
    IF existing."fingerprint" <> fingerprint_arg THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Sales shipment retry differs';
    END IF;
    RETURN existing."id";
  END IF;
  SELECT * INTO order_doc FROM "SalesDocument"
    WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "id" = order_arg AND "kind" = 'order';
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF (order_doc."status" <> 'approved' AND NOT (kind_arg = 'returnGoods' AND order_doc."status" = 'cancelled' AND order_doc."approvedDate" IS NOT NULL)) OR day_arg < order_doc."approvedDate" OR jsonb_array_length(payload) NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Shipment requires an approved order, date and lines';
  END IF;
  PERFORM purchase_exchange(tenant_arg,company_arg,(SELECT "baseCurrency" FROM "OrgCompany" WHERE "id" = company_arg),day_arg);
  document_ref := document_number(tenant_arg,company_arg,CASE WHEN kind_arg = 'delivery' THEN 'SD' ELSE 'SR' END,day_arg);
  INSERT INTO "SalesShipment" ("id","tenantId","companyId","orderId","kind","number","date","reference","idempotencyKey","fingerprint","actorId")
    VALUES (shipment_id,tenant_arg,company_arg,order_arg,kind_arg,document_ref,day_arg,reference_arg,key_arg,fingerprint_arg,org_actor());
  FOR item IN SELECT value,ordinality FROM jsonb_array_elements(payload) WITH ORDINALITY LOOP
    qty := (item.value->>'quantity')::numeric;
    original_id := (item.value->>'lineId')::uuid;
    IF kind_arg = 'returnGoods' THEN
      SELECT l.* INTO source_line FROM "SalesShipmentLine" l JOIN "SalesShipment" s ON s."id" = l."shipmentId"
        WHERE l."tenantId" = tenant_arg AND l."companyId" = company_arg AND l."id" = original_id
          AND s."orderId" = order_arg AND s."kind" = 'delivery' AND s."date" <= day_arg;
      IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Return must match an original delivery line'; END IF;
      SELECT coalesce(sum(l."quantity"),0) INTO previously_posted FROM "SalesShipmentLine" l
        WHERE l."tenantId" = tenant_arg AND l."companyId" = company_arg AND l."originalLineId" = original_id;
      IF qty + previously_posted > source_line."quantity" THEN
        RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Return exceeds the remaining delivery quantity';
      END IF;
      SELECT * INTO order_line FROM "SalesLine" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "id" = source_line."orderLineId";
    ELSE
      SELECT * INTO order_line FROM "SalesLine"
        WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "id" = original_id AND "documentId" = order_arg;
      IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Delivery line must belong to the sales order'; END IF;
      SELECT coalesce(sum(l."quantity"),0) INTO previously_posted FROM "SalesShipmentLine" l
        WHERE l."tenantId" = tenant_arg AND l."companyId" = company_arg AND l."orderLineId" = original_id AND l."originalLineId" IS NULL;
      IF qty + previously_posted > order_line."quantity" THEN
        RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Delivery exceeds the remaining order quantity';
      END IF;
    END IF;
    IF qty IS NULL OR qty <= 0 OR round(qty,(SELECT "precision" FROM "CatalogUnit" WHERE "id" = order_line."unitId")) <> qty THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Shipment has an unsupported quantity';
    END IF;
    stock_line_id := NULL;
    IF order_line."snapshotKind" = 'stockable' THEN
      IF org_feature_permitted(tenant_arg,'inventory') IS NOT TRUE THEN
        RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Inventory is unavailable';
      END IF;
      IF kind_arg = 'delivery' THEN
        SELECT r."locationId" INTO location_id FROM "StockReservation" r
          WHERE r."id" = order_line."reservationId" AND r."releasedAt" IS NULL;
        SELECT "unitId" INTO base_unit_id FROM "CatalogProduct" WHERE "id" = order_line."productId";
      ELSE
        SELECT * INTO source_stock FROM "StockDocumentLine" WHERE "id" = source_line."stockLineId";
        location_id := source_stock."sourceId";
        base_unit_id := source_stock."unitId";
      END IF;
      IF NOT EXISTS (
        SELECT 1 FROM "StockLocation" l JOIN "StockWarehouse" w ON w."id" = l."warehouseId"
          WHERE l."id" = location_id AND l."tenantId" = tenant_arg AND l."companyId" = company_arg
            AND (org_can(tenant_arg,'sales.post',company_arg,w."branchId",false)
              OR pos_posting_context(tenant_arg,company_arg,w."branchId",'any'))
      ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Shipment has no available stock location'; END IF;
      IF stock_document_id IS NULL THEN
        stock_document_id := gen_random_uuid();
        INSERT INTO "StockDocument" ("id","tenantId","companyId","kind","date","reference","idempotencyKey","fingerprint")
          VALUES (stock_document_id,tenant_arg,company_arg,
            CASE WHEN kind_arg = 'delivery' THEN 'delivery'::"StockDocumentKind" ELSE 'deliveryReturn'::"StockDocumentKind" END,
            day_arg,document_ref,stock_document_id,fingerprint_arg);
        UPDATE "SalesShipment" SET "stockDocumentId" = stock_document_id WHERE "id" = shipment_id;
      END IF;
      stock_line_id := gen_random_uuid();
      base_qty := qty * order_line."baseFactor";
      INSERT INTO "StockDocumentLine" ("id","tenantId","companyId","documentId","position","productId","quantity","unitId","baseQuantity",
        "sourceId","destinationId","reservationId","originalLineId")
        VALUES (stock_line_id,tenant_arg,company_arg,stock_document_id,item.ordinality,order_line."productId",base_qty,base_unit_id,base_qty,
          CASE WHEN kind_arg = 'delivery' THEN location_id END,CASE WHEN kind_arg = 'returnGoods' THEN location_id END,
          CASE WHEN kind_arg = 'delivery' THEN order_line."reservationId" END,
          CASE WHEN kind_arg = 'returnGoods' THEN source_line."stockLineId" END);
    END IF;
    INSERT INTO "SalesShipmentLine" ("id","tenantId","companyId","shipmentId","orderLineId","originalLineId","stockLineId","quantity")
      VALUES (gen_random_uuid(),tenant_arg,company_arg,shipment_id,order_line."id",
        CASE WHEN kind_arg = 'returnGoods' THEN original_id END,stock_line_id,qty);
  END LOOP;
  IF stock_document_id IS NOT NULL THEN PERFORM stock_post(tenant_arg,company_arg,stock_document_id); END IF;
  RETURN shipment_id;
END
$shipment$;

CREATE FUNCTION pos_post_receipt(tenant_arg uuid, company_arg uuid, shift_arg uuid, key_arg uuid, fingerprint_arg text,
  original_arg uuid, cart_arg jsonb, payments_arg jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $pos$
DECLARE
  shift_row "PosShift"%ROWTYPE;
  t "PosTerminal"%ROWTYPE;
  company "OrgCompany"%ROWTYPE;
  before_receipt "PosReceipt"%ROWTYPE;
  prior "PosReceipt"%ROWTYPE;
  receipt_id uuid := gen_random_uuid();
  receipt_number text;
  day date;
  order_id uuid;
  shipment_id uuid;
  invoice_id uuid;
  settlement_id uuid;
  sales_cart jsonb;
  picks jsonb;
  shipment_lines jsonb;
  invoice_lines jsonb;
  invoice_amount numeric;
  tender_sum numeric;
  tender_amount numeric;
  payment record;
  channel "PosTenderChannel"%ROWTYPE;
  method_kind "TreasuryMethodKind";
  reference_text text;
BEGIN
  PERFORM ledger_lock(company_arg);
  SELECT * INTO shift_row FROM "PosShift" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND id = shift_arg;
  IF NOT FOUND OR pos_scope(tenant_arg,company_arg,shift_row."branchId",CASE WHEN original_arg IS NULL THEN 'operate' ELSE 'refund' END) IS NOT TRUE
    OR (shift_row."openedById" <> org_actor() AND pos_scope(tenant_arg,company_arg,shift_row."branchId",'admin') IS NOT TRUE) THEN
    RETURN NULL;
  END IF;
  SELECT * INTO prior FROM "PosReceipt" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "idempotencyKey" = key_arg;
  IF FOUND THEN
    IF prior.fingerprint <> fingerprint_arg OR prior."actorId" <> org_actor() THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'POS replay differs from the original receipt';
    END IF;
    RETURN prior.id;
  END IF;
  IF shift_row."closedAt" IS NOT NULL THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Use an open cashier shift'; END IF;
  SELECT * INTO t FROM "PosTerminal" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND id = shift_row."terminalId";
  SELECT * INTO company FROM "OrgCompany" WHERE "tenantId" = tenant_arg AND id = company_arg;
  IF NOT t.active OR pos_terminal_ready(t) IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Terminal references are unavailable';
  END IF;
  IF original_arg IS NOT NULL THEN
    SELECT * INTO before_receipt FROM "PosReceipt"
      WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "branchId" = shift_row."branchId"
        AND id = original_arg AND "originalId" IS NULL AND "postedAt" IS NOT NULL;
    IF NOT FOUND THEN RETURN NULL; END IF;
    IF EXISTS (SELECT FROM "PosReceipt" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "originalId" = original_arg)
      OR NOT EXISTS (SELECT FROM "PosShift" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg
        AND id = before_receipt."shiftId" AND "terminalId" = t.id) THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Use the original terminal for an unreversed receipt';
    END IF;
  END IF;
  day := (clock_timestamp() AT TIME ZONE company."timeZone")::date;
  receipt_number := document_number(tenant_arg,company_arg,CASE WHEN original_arg IS NULL THEN 'POS' ELSE 'POSR' END,day);
  INSERT INTO "PosReceipt"(id,"tenantId","companyId","branchId","shiftId","actorId","originalId",number,date,currency,
      "postingXid","idempotencyKey",fingerprint)
    VALUES(receipt_id,tenant_arg,company_arg,t."branchId",shift_arg,org_actor(),original_arg,receipt_number,day,company."baseCurrency",
      pg_current_xact_id()::text,key_arg,fingerprint_arg);

  IF original_arg IS NULL THEN
    IF jsonb_array_length(cart_arg) NOT BETWEEN 1 AND 100 OR jsonb_array_length(payments_arg) > 20 OR
      (SELECT count(DISTINCT p->>'channelId') FROM jsonb_array_elements(payments_arg) p) <> jsonb_array_length(payments_arg)
      OR EXISTS (
        SELECT FROM jsonb_array_elements(cart_arg) p
        WHERE NOT EXISTS (SELECT FROM "CatalogProduct" c WHERE c."tenantId" = tenant_arg AND c."companyId" = company_arg
          AND c.id = (p->>'productId')::uuid AND c."unitId" = (p->>'unitId')::uuid AND c.active)
      ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Use active register items and distinct tender channels'; END IF;
    SELECT jsonb_agg(jsonb_build_object('productId',p.value->'productId','unitId',p.value->'unitId',
      'quantity',p.value->'quantity','discountPercent',coalesce(p.value->'discountPercent','"0"'::jsonb)) ORDER BY p.ordinality)
      INTO sales_cart FROM jsonb_array_elements(cart_arg) WITH ORDINALITY p(value,ordinality);
    order_id := sales_create_document(tenant_arg,company_arg,'order',gen_random_uuid(),fingerprint_arg,t."customerId",NULL,t."priceListId",
      day,NULL,company."baseCurrency",receipt_number,sales_cart);
    IF EXISTS (
      SELECT FROM jsonb_array_elements(cart_arg) WITH ORDINALITY AS p(value,ordinality) JOIN "SalesLine" l
        ON l."documentId" = order_id AND l.position = p.ordinality
      WHERE l."unitPrice" IS DISTINCT FROM (p.value->>'expectedPrice')::numeric
    ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Register catalog price changed'; END IF;
    PERFORM sales_change_status(tenant_arg,company_arg,order_id,'submitted');
    SELECT coalesce(jsonb_object_agg(l.id::text,t."locationId") FILTER (WHERE l."snapshotKind" = 'stockable'),'{}'::jsonb),
      jsonb_agg(jsonb_build_object('lineId',l.id,'quantity',l.quantity,'traceInputs',coalesce(p.value->'traceInputs','[]'::jsonb)) ORDER BY l.position)
    INTO picks,shipment_lines FROM "SalesLine" l
      JOIN jsonb_array_elements(cart_arg) WITH ORDINALITY AS p(value,ordinality) ON p.ordinality = l.position
      WHERE l."documentId" = order_id;
    PERFORM sales_approve(tenant_arg,company_arg,order_id,day,picks);
    shipment_id := sales_post_shipment(tenant_arg,company_arg,order_id,'delivery',gen_random_uuid(),fingerprint_arg,day,receipt_number,shipment_lines);
    SELECT jsonb_agg(jsonb_build_object('lineId',l.id,'quantity',l.quantity) ORDER BY l.id) INTO invoice_lines
      FROM "SalesShipmentLine" l WHERE l."shipmentId" = shipment_id;
    invoice_id := sales_post_invoice(tenant_arg,company_arg,order_id,NULL,gen_random_uuid(),fingerprint_arg,day,receipt_number,t."salesJournalId",invoice_lines);
    SELECT "baseTotal" INTO invoice_amount FROM "SalesInvoice" WHERE id = invoice_id;
    SELECT coalesce(sum((p->>'amount')::numeric),0) INTO tender_sum FROM jsonb_array_elements(payments_arg) p;
    IF invoice_amount IS DISTINCT FROM tender_sum THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Tender amounts must equal the register invoice total';
    END IF;
    FOR payment IN SELECT value FROM jsonb_array_elements(payments_arg) LOOP
      SELECT * INTO channel FROM "PosTenderChannel" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg
        AND "terminalId" = t.id AND id = (payment.value->>'channelId')::uuid AND active;
      IF NOT FOUND OR pos_channel_ready(channel) IS NOT TRUE THEN
        RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Tender channel is unavailable for the terminal';
      END IF;
      tender_amount := (payment.value->>'amount')::numeric;
      reference_text := nullif(btrim(payment.value->>'reference'),'');
      SELECT kind INTO method_kind FROM "TreasuryMethod" WHERE id = channel."methodId";
      IF method_kind <> 'cash' AND reference_text IS NULL THEN
        RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'A noncash tender requires its payment reference';
      END IF;
      settlement_id := treasury_post_settlement(tenant_arg,company_arg,'collection',channel."accountId",channel."methodId",channel."journalId",
        NULL,NULL,day,receipt_number,tender_amount,gen_random_uuid(),fingerprint_arg,
        jsonb_build_array(jsonb_build_object('documentId',invoice_id,'amount',tender_amount)));
      INSERT INTO "PosReceiptPayment"(id,"tenantId","companyId","receiptId","channelId","settlementId",amount,reference)
        VALUES(gen_random_uuid(),tenant_arg,company_arg,receipt_id,channel.id,settlement_id,tender_amount,reference_text);
    END LOOP;
  ELSE
    order_id := before_receipt."orderId";
    SELECT jsonb_agg(jsonb_build_object('lineId',l.id,'quantity',l.quantity) ORDER BY l.id) INTO shipment_lines
      FROM "SalesShipmentLine" l WHERE l."shipmentId" = before_receipt."shipmentId";
    shipment_id := sales_post_shipment(tenant_arg,company_arg,order_id,'returnGoods',gen_random_uuid(),fingerprint_arg,day,receipt_number,shipment_lines);
    SELECT jsonb_agg(jsonb_build_object('lineId',l.id,'quantity',l.quantity) ORDER BY l.id) INTO invoice_lines
      FROM "SalesShipmentLine" l WHERE l."shipmentId" = shipment_id;
    invoice_id := sales_post_invoice(tenant_arg,company_arg,NULL,before_receipt."invoiceId",gen_random_uuid(),fingerprint_arg,day,receipt_number,
      t."salesJournalId",invoice_lines);
    SELECT abs("baseTotal") INTO invoice_amount FROM "SalesInvoice" WHERE id = invoice_id;
    IF invoice_amount IS DISTINCT FROM before_receipt.amount THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'The POS credit must match the original receipt';
    END IF;
    FOR payment IN SELECT * FROM "PosReceiptPayment" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg
      AND "receiptId" = original_arg ORDER BY id
    LOOP
      settlement_id := treasury_post_settlement(tenant_arg,company_arg,NULL,NULL,NULL,NULL,NULL,payment."settlementId",day,receipt_number,
        NULL,gen_random_uuid(),fingerprint_arg,'[]'::jsonb);
      INSERT INTO "PosReceiptPayment"(id,"tenantId","companyId","receiptId","channelId","settlementId",amount,reference)
        VALUES(gen_random_uuid(),tenant_arg,company_arg,receipt_id,payment."channelId",settlement_id,payment.amount,payment.reference);
    END LOOP;
  END IF;
  UPDATE "PosReceipt" SET "postedAt" = clock_timestamp(),"postingXid" = NULL,"orderId" = order_id,
    "shipmentId" = shipment_id,"invoiceId" = invoice_id,amount = invoice_amount WHERE id = receipt_id;
  RETURN receipt_id;
END
$pos$;

CREATE FUNCTION pos_tender_options(tenant_arg uuid, company_arg uuid, terminal_arg uuid, resource_arg text, search_arg text)
RETURNS TABLE(id uuid,code text,name text) LANGUAGE sql STABLE SECURITY DEFINER AS $pos$
  WITH terminal AS (
    SELECT * FROM "PosTerminal" t WHERE t."tenantId" = tenant_arg AND t."companyId" = company_arg AND t.id = terminal_arg
      AND pos_scope(t."tenantId",t."companyId",t."branchId",'admin')
  ), options AS (
    SELECT a.id,a.code,a.name FROM terminal t JOIN "TreasuryAccount" a
      ON a."tenantId" = t."tenantId" AND a."companyId" = t."companyId" AND a."branchId" = t."branchId"
    WHERE resource_arg = 'accounts' AND a.active AND (a.kind = 'bank' OR a.id = t."cashAccountId")
    UNION ALL
    SELECT m.id,m.code,m.name FROM terminal t JOIN "TreasuryMethod" m
      ON m."tenantId" = t."tenantId" AND m."companyId" = t."companyId"
    WHERE resource_arg = 'methods' AND m.active
    UNION ALL
    SELECT j.id,j.code,j.name FROM terminal t JOIN "LedgerJournal" j
      ON j."tenantId" = t."tenantId" AND j."companyId" = t."companyId"
    WHERE resource_arg = 'journals' AND j.type IN ('cash','bank')
  )
  SELECT o.id,o.code::text,o.name::text FROM options o
  WHERE search_arg = '' OR strpos(lower(o.code || ' ' || o.name),lower(search_arg)) > 0
  ORDER BY o.code,o.id LIMIT 100
$pos$;

CREATE FUNCTION pos_receipt_detail(tenant_arg uuid, company_arg uuid, receipt_arg uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER AS $pos$
  SELECT jsonb_build_object('id',r.id,'number',r.number,'date',r.date,'currency',r.currency,'amount',r.amount::text,
    'originalId',r."originalId",'shiftId',r."shiftId",'orderId',r."orderId",'shipmentId',r."shipmentId",'invoiceId',r."invoiceId",
    'invoiceNumber',i.number,'ledgerEntryId',i."ledgerEntryId",'terminalName',t.name,'net',i.net::text,'tax',i.tax::text,
    'refunded',EXISTS(SELECT FROM "PosReceipt" h WHERE h."tenantId" = r."tenantId" AND h."companyId" = r."companyId"
      AND h."originalId" = r.id AND h."postedAt" IS NOT NULL),
    'lines',coalesce((
      SELECT jsonb_agg(jsonb_build_object('sku',l."snapshotSku",'name',l."snapshotName",'quantity',b.quantity::text,
        'unitPrice',l."unitPrice"::text,'discountPercent',l."discountPercent"::text,'net',b.net::text,
        'tax',b.tax::text,'total',(b.net+b.tax)::text) ORDER BY l.position)
      FROM "SalesInvoiceLine" b JOIN "SalesShipmentLine" d ON d.id = b."deliveryLineId"
      JOIN "SalesLine" l ON l.id = d."orderLineId" WHERE b."invoiceId" = r."invoiceId"
    ),'[]'::jsonb),
    'payments',coalesce((
      SELECT jsonb_agg(jsonb_build_object('amount',p.amount::text,'reference',p.reference,'settlementId',p."settlementId",
        'method',m.name) ORDER BY m.code,p.id)
      FROM "PosReceiptPayment" p JOIN "PosTenderChannel" c ON c.id = p."channelId" JOIN "TreasuryMethod" m ON m.id = c."methodId"
      WHERE p."receiptId" = r.id
    ),'[]'::jsonb))
  FROM "PosReceipt" r JOIN "PosShift" s ON s.id = r."shiftId" JOIN "PosTerminal" t ON t.id = s."terminalId"
  JOIN "SalesInvoice" i ON i.id = r."invoiceId"
  WHERE r."tenantId" = tenant_arg AND r."companyId" = company_arg AND r.id = receipt_arg AND r."postedAt" IS NOT NULL
    AND pos_scope(r."tenantId",r."companyId",r."branchId",'view')
    AND (r."actorId" = org_actor() OR pos_scope(r."tenantId",r."companyId",r."branchId",'admin')
      OR pos_scope(r."tenantId",r."companyId",r."branchId",'refund'))
$pos$;

CREATE FUNCTION pos_linked_sale_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $pos$
BEGIN
  IF EXISTS (SELECT FROM "PosReceipt" r WHERE r."tenantId" = NEW."tenantId" AND r."companyId" = NEW."companyId"
      AND r."orderId" = NEW."orderId" AND r."originalId" IS NULL AND r."postedAt" IS NOT NULL)
    AND NOT pos_posting_context(NEW."tenantId",NEW."companyId",NULL,'refund') THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Use the POS receipt to correct its fulfillment or invoice';
  END IF;
  RETURN NEW;
END
$pos$;
CREATE TRIGGER pos_sale_shipment_event BEFORE INSERT ON "SalesShipment" FOR EACH ROW EXECUTE FUNCTION pos_linked_sale_guard();
CREATE TRIGGER pos_sale_invoice_event BEFORE INSERT ON "SalesInvoice" FOR EACH ROW EXECUTE FUNCTION pos_linked_sale_guard();

CREATE FUNCTION pos_linked_tender_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $pos$
BEGIN
  IF NEW."reversesId" IS NOT NULL AND EXISTS (
    SELECT FROM "PosReceiptPayment" p WHERE p."tenantId" = NEW."tenantId" AND p."companyId" = NEW."companyId"
      AND p."settlementId" = NEW."reversesId"
  ) AND NOT pos_posting_context(NEW."tenantId",NEW."companyId",NULL,'refund') THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Use the POS refund to reverse its tender';
  END IF;
  RETURN NEW;
END
$pos$;
CREATE TRIGGER pos_tender_origin_event BEFORE INSERT ON "TreasurySettlement" FOR EACH ROW EXECUTE FUNCTION pos_linked_tender_guard();

CREATE FUNCTION pos_posted_receipt_guard() RETURNS trigger LANGUAGE plpgsql AS $pos$
BEGIN
  IF TG_TABLE_NAME = 'PosReceiptPayment' THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Posted POS payments are immutable';
  END IF;
  IF OLD."postedAt" IS NOT NULL OR TG_OP = 'DELETE' THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Posted POS receipts and payments are immutable';
  END IF;
  RETURN NEW;
END
$pos$;
CREATE TRIGGER pos_receipt_immutable BEFORE UPDATE OR DELETE ON "PosReceipt" FOR EACH ROW EXECUTE FUNCTION pos_posted_receipt_guard();
CREATE TRIGGER pos_payment_immutable BEFORE UPDATE OR DELETE ON "PosReceiptPayment" FOR EACH ROW EXECUTE FUNCTION pos_posted_receipt_guard();

DO $scope$ DECLARE ns text := current_schema(); BEGIN
  EXECUTE format('ALTER FUNCTION pos_posting_context(uuid,uuid,uuid,text) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION pos_catalog(uuid,uuid,uuid,text,text) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION pos_channels(uuid,uuid,uuid) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION pos_post_receipt(uuid,uuid,uuid,uuid,text,uuid,jsonb,jsonb) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION pos_receipt_detail(uuid,uuid,uuid) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION pos_tender_options(uuid,uuid,uuid,text,text) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION pos_channel_ready("PosTenderChannel") SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION pos_channel_guard() SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION pos_linked_sale_guard() SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION pos_linked_tender_guard() SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION pos_posted_receipt_guard() SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION sales_scope(uuid,uuid,text) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION treasury_scope(uuid,uuid,uuid,text,boolean) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION sales_approve(uuid,uuid,uuid,date,jsonb) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION sales_post_shipment(uuid,uuid,uuid,"SalesShipmentKind",uuid,text,date,text,jsonb) SET search_path TO pg_catalog, %I',ns);
END $scope$;
REVOKE ALL ON FUNCTION pos_posting_context(uuid,uuid,uuid,text),
  pos_catalog(uuid,uuid,uuid,text,text),
  pos_channels(uuid,uuid,uuid),
  pos_post_receipt(uuid,uuid,uuid,uuid,text,uuid,jsonb,jsonb),
  pos_receipt_detail(uuid,uuid,uuid),
  pos_tender_options(uuid,uuid,uuid,text,text),
  pos_channel_ready("PosTenderChannel"),
  pos_channel_guard(),
  pos_linked_sale_guard(),
  pos_linked_tender_guard(),
  pos_posted_receipt_guard() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION pos_posting_context(uuid,uuid,uuid,text),
  pos_catalog(uuid,uuid,uuid,text,text),
  pos_channels(uuid,uuid,uuid),
  pos_post_receipt(uuid,uuid,uuid,uuid,text,uuid,jsonb,jsonb),
  pos_receipt_detail(uuid,uuid,uuid),
  pos_tender_options(uuid,uuid,uuid,text,text) TO erp_platform_organization;

COMMIT;
