BEGIN;

-- CreateTable
CREATE TABLE "SalesCustomerPrice" (
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "customerId" UUID NOT NULL,
    "priceListId" UUID,
    "updatedById" UUID NOT NULL,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SalesCustomerPrice_pkey" PRIMARY KEY ("tenantId","companyId","customerId")
);

-- CreateTable
CREATE TABLE "SalesCommissionRate" (
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "percent" DECIMAL(7,4) NOT NULL,
    "updatedById" UUID NOT NULL,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SalesCommissionRate_pkey" PRIMARY KEY ("tenantId","companyId","actorId")
);

-- CreateTable
CREATE TABLE "SalesCommission" (
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "invoiceId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "percent" DECIMAL(7,4) NOT NULL,
    "baseNet" DECIMAL(20,4) NOT NULL,
    "amount" DECIMAL(20,4) NOT NULL,

    CONSTRAINT "SalesCommission_pkey" PRIMARY KEY ("tenantId","companyId","invoiceId")
);

-- CreateIndex
CREATE INDEX "SalesCommission_tenantId_companyId_actorId_idx" ON "SalesCommission"("tenantId", "companyId", "actorId");

-- AddForeignKey
ALTER TABLE "SalesCustomerPrice" ADD CONSTRAINT "SalesCustomerPrice_tenantId_companyId_customerId_fkey" FOREIGN KEY ("tenantId", "companyId", "customerId") REFERENCES "TradeContact"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesCustomerPrice" ADD CONSTRAINT "SalesCustomerPrice_tenantId_companyId_priceListId_fkey" FOREIGN KEY ("tenantId", "companyId", "priceListId") REFERENCES "CatalogPriceList"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesCommissionRate" ADD CONSTRAINT "SalesCommissionRate_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesCommission" ADD CONSTRAINT "SalesCommission_tenantId_companyId_invoiceId_fkey" FOREIGN KEY ("tenantId", "companyId", "invoiceId") REFERENCES "SalesInvoice"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

DROP TRIGGER sales_guard_shipped_cancellation ON "SalesDocument";

CREATE FUNCTION sales_customer_exposure(tenant_arg uuid,company_arg uuid,customer_arg uuid)
RETURNS numeric LANGUAGE sql STABLE AS $exposure$
  SELECT coalesce(sum(
    CASE WHEN d."status" = 'approved' THEN d."approvedBaseTotal"
      ELSE greatest(invoiced.balance,coalesce(round(d."approvedBaseTotal" * fulfillment.gross / nullif(fulfillment.full_gross,0),4),0))
    END
  ),0)
  FROM "SalesDocument" d
  LEFT JOIN LATERAL (
    SELECT coalesce(sum(l."total"),0) AS full_gross,
      coalesce(sum(l."total" * coalesce(progress.quantity,0) / l."quantity"),0) AS gross
    FROM "SalesLine" l
    LEFT JOIN LATERAL (
      SELECT sum(CASE WHEN s."originalLineId" IS NULL THEN s."quantity" ELSE -s."quantity" END) AS quantity
      FROM "SalesShipmentLine" s WHERE s."tenantId" = tenant_arg AND s."companyId" = company_arg AND s."orderLineId" = l."id"
    ) progress ON true
    WHERE l."tenantId" = tenant_arg AND l."companyId" = company_arg AND l."documentId" = d."id"
  ) fulfillment ON d."status" = 'cancelled'
  LEFT JOIN LATERAL (
    SELECT coalesce(sum(CASE WHEN i."kind" = 'invoice' THEN i."baseTotal" ELSE -i."baseTotal" END),0) AS balance
    FROM "SalesInvoice" i WHERE i."tenantId" = tenant_arg AND i."companyId" = company_arg AND i."orderId" = d."id"
  ) invoiced ON d."status" = 'cancelled'
  WHERE d."tenantId" = tenant_arg AND d."companyId" = company_arg AND d."customerId" = customer_arg
    AND d."kind" = 'order' AND d."status" IN ('approved','cancelled') AND d."approvedDate" IS NOT NULL
$exposure$;

DO $scope$ BEGIN
  EXECUTE format('ALTER FUNCTION sales_customer_exposure(uuid,uuid,uuid) SET search_path TO pg_catalog, %I', current_schema());
END $scope$;
REVOKE ALL ON FUNCTION sales_customer_exposure(uuid,uuid,uuid) FROM PUBLIC;

ALTER TABLE "SalesCommissionRate" ADD CONSTRAINT sales_commission_rate_percent CHECK ("percent" BETWEEN 0 AND 100);
ALTER TABLE "SalesCommission" ADD CONSTRAINT sales_commission_percent CHECK ("percent" > 0 AND "percent" <= 100);
ALTER TABLE "SalesCustomerPrice" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SalesCustomerPrice" FORCE ROW LEVEL SECURITY;
ALTER TABLE "SalesCommissionRate" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SalesCommissionRate" FORCE ROW LEVEL SECURITY;
ALTER TABLE "SalesCommission" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SalesCommission" FORCE ROW LEVEL SECURITY;
CREATE POLICY sales_customer_price_read ON "SalesCustomerPrice" FOR SELECT TO erp_platform_organization
  USING (sales_scope("tenantId","companyId",'admin'));
CREATE POLICY sales_commission_rate_read ON "SalesCommissionRate" FOR SELECT TO erp_platform_organization
  USING (sales_scope("tenantId","companyId",'admin'));
CREATE POLICY sales_commission_read ON "SalesCommission" FOR SELECT TO erp_platform_organization
  USING (sales_scope("tenantId","companyId",'view') AND ("actorId" = org_actor() OR sales_scope("tenantId","companyId",'admin')));
GRANT SELECT ON "SalesCustomerPrice","SalesCommissionRate","SalesCommission" TO erp_platform_organization;
CREATE TRIGGER sales_commission_immutable BEFORE UPDATE OR DELETE ON "SalesCommission"
  FOR EACH ROW EXECUTE FUNCTION sales_invoice_immutable();

CREATE FUNCTION sales_set_price_list(tenant_arg uuid,company_arg uuid,customer_arg uuid,list_arg uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $pricing$
BEGIN
  IF sales_scope(tenant_arg,company_arg,'admin') IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Sales pricing administration is unavailable';
  END IF;
  PERFORM ledger_lock(company_arg);
  IF NOT EXISTS (SELECT 1 FROM "TradeContact" c WHERE c."tenantId" = tenant_arg AND c."companyId" = company_arg AND
    c."id" = customer_arg AND c."customer" AND c."active") OR (list_arg IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM "CatalogPriceList" l WHERE l."tenantId" = tenant_arg AND l."companyId" = company_arg AND l."id" = list_arg AND l."active"
    )) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Select an active customer and price list'; END IF;
  INSERT INTO "SalesCustomerPrice" ("tenantId","companyId","customerId","priceListId","updatedById")
    VALUES (tenant_arg,company_arg,customer_arg,list_arg,org_actor())
    ON CONFLICT ("tenantId","companyId","customerId") DO UPDATE
    SET "priceListId" = excluded."priceListId","updatedById" = excluded."updatedById","updatedAt" = clock_timestamp();
  RETURN customer_arg;
END
$pricing$;

CREATE FUNCTION sales_set_commission_rate(tenant_arg uuid,company_arg uuid,actor_arg uuid,percent_arg numeric)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $commission$
BEGIN
  IF sales_scope(tenant_arg,company_arg,'admin') IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Sales commission administration is unavailable';
  END IF;
  PERFORM ledger_lock(company_arg);
  IF NOT EXISTS (SELECT 1 FROM "OrgMembership" m WHERE m."tenantId" = tenant_arg AND m."actorId" = actor_arg AND m."revokedAt" IS NULL) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Select an active organization member';
  END IF;
  INSERT INTO "SalesCommissionRate" ("tenantId","companyId","actorId","percent","updatedById")
    VALUES (tenant_arg,company_arg,actor_arg,percent_arg,org_actor())
    ON CONFLICT ("tenantId","companyId","actorId") DO UPDATE
    SET "percent" = excluded."percent","updatedById" = excluded."updatedById","updatedAt" = clock_timestamp();
  RETURN actor_arg;
END
$commission$;

CREATE FUNCTION sales_commission_members(tenant_arg uuid,company_arg uuid,term_arg text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER AS $members$
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',m."actorId",'name',m."email",'percent',r."percent"::text)
    ORDER BY m."email"),'[]'::jsonb)
  FROM (SELECT "actorId","email" FROM "OrgMembership" WHERE "tenantId" = tenant_arg AND "revokedAt" IS NULL
    AND strpos(lower("email"),lower(term_arg)) > 0 AND sales_scope(tenant_arg,company_arg,'admin') IS TRUE
    ORDER BY "email" LIMIT 100) m
  LEFT JOIN "SalesCommissionRate" r ON r."tenantId" = tenant_arg AND r."companyId" = company_arg AND r."actorId" = m."actorId"
$members$;

CREATE FUNCTION sales_record_commission(tenant_arg uuid,company_arg uuid,invoice_arg uuid)
RETURNS void LANGUAGE plpgsql AS $record$
DECLARE
  invoice_doc "SalesInvoice"%ROWTYPE;
  original_commission "SalesCommission"%ROWTYPE;
  recipient uuid;
  rate_value numeric;
  net_basis numeric;
  commission_amount numeric;
  previous_credit record;
BEGIN
  SELECT * INTO invoice_doc FROM "SalesInvoice" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "id" = invoice_arg;
  SELECT coalesce(sum("baseNet"),0) INTO net_basis FROM "SalesInvoiceLine"
    WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "invoiceId" = invoice_arg;
  IF invoice_doc."kind" = 'invoice' THEN
    SELECT e."actorId",r."percent" INTO recipient,rate_value FROM "SalesDocumentEvent" e
      JOIN "SalesCommissionRate" r ON r."tenantId" = e."tenantId" AND r."companyId" = e."companyId" AND r."actorId" = e."actorId"
      WHERE e."tenantId" = tenant_arg AND e."companyId" = company_arg AND e."documentId" = invoice_doc."orderId" AND e."status" = 'draft'
      ORDER BY e."id" LIMIT 1;
    IF NOT FOUND OR rate_value = 0 THEN RETURN; END IF;
    commission_amount := round(net_basis * rate_value / 100,4);
  ELSE
    SELECT * INTO original_commission FROM "SalesCommission"
      WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "invoiceId" = invoice_doc."originalInvoiceId";
    IF NOT FOUND THEN RETURN; END IF;
    recipient := original_commission."actorId";
    rate_value := original_commission."percent";
    SELECT coalesce(sum(c."baseNet"),0) AS net,coalesce(sum(c."amount"),0) AS amount INTO previous_credit
      FROM "SalesCommission" c JOIN "SalesInvoice" i ON i."id" = c."invoiceId"
      WHERE c."tenantId" = tenant_arg AND c."companyId" = company_arg AND i."originalInvoiceId" = invoice_doc."originalInvoiceId";
    commission_amount := -least(original_commission."amount" + previous_credit.amount,
      greatest(0,round((net_basis - previous_credit.net) * rate_value / 100,4) + previous_credit.amount));
    net_basis := -net_basis;
  END IF;
  INSERT INTO "SalesCommission" ("tenantId","companyId","invoiceId","actorId","percent","baseNet","amount")
    VALUES (tenant_arg,company_arg,invoice_arg,recipient,rate_value,net_basis,commission_amount);
END
$record$;

DO $scope$ DECLARE ns text := current_schema(); BEGIN
  EXECUTE format('ALTER FUNCTION sales_set_price_list(uuid,uuid,uuid,uuid) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION sales_set_commission_rate(uuid,uuid,uuid,numeric) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION sales_commission_members(uuid,uuid,text) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION sales_record_commission(uuid,uuid,uuid) SET search_path TO pg_catalog, %I', ns);
END $scope$;
REVOKE ALL ON FUNCTION sales_set_price_list(uuid,uuid,uuid,uuid), sales_set_commission_rate(uuid,uuid,uuid,numeric),
  sales_commission_members(uuid,uuid,text), sales_record_commission(uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION sales_set_price_list(uuid,uuid,uuid,uuid), sales_set_commission_rate(uuid,uuid,uuid,numeric),
  sales_commission_members(uuid,uuid,text) TO erp_platform_organization;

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
  IF contact."creditLimit" IS NOT NULL THEN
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
        AND org_can(tenant_arg,'sales.approve',company_arg,w."branchId",false)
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
DO $scope$ BEGIN EXECUTE format('ALTER FUNCTION sales_approve(uuid,uuid,uuid,date,jsonb) SET search_path TO pg_catalog, %I', current_schema()); END $scope$;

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
            AND org_can(tenant_arg,'sales.post',company_arg,w."branchId",false)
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
DO $scope$ BEGIN EXECUTE format('ALTER FUNCTION sales_post_shipment(uuid,uuid,uuid,"SalesShipmentKind",uuid,text,date,text,jsonb) SET search_path TO pg_catalog, %I', current_schema()); END $scope$;

CREATE OR REPLACE FUNCTION sales_post_invoice(tenant_arg uuid,company_arg uuid,order_arg uuid,credit_arg uuid,key_arg uuid,fingerprint_arg text,
  day_arg date,reference_arg text,journal_arg uuid,payload jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $invoice$
DECLARE
  order_doc "SalesDocument"%ROWTYPE;
  prior_doc "SalesInvoice"%ROWTYPE;
  original_doc "SalesInvoice"%ROWTYPE;
  delivery "SalesShipmentLine"%ROWTYPE;
  returned "SalesShipmentLine"%ROWTYPE;
  prior_line "SalesInvoiceLine"%ROWTYPE;
  order_line "SalesLine"%ROWTYPE;
  rate_snapshot record;
  existing_credit record;
  invoice_progress record;
  additional_progress record;
  item jsonb;
  qty numeric;
  used_qty numeric;
  returned_qty numeric;
  credit_qty numeric;
  net_amount numeric;
  tax_amount numeric;
  base_net numeric;
  base_tax numeric;
  total_net numeric := 0;
  total_tax numeric := 0;
  base_gross numeric := 0;
  direction numeric := 1;
  entry_id uuid;
  document_id uuid := gen_random_uuid();
  document_number_value text;
  receivable_account uuid;
  revenue_account uuid;
  tax_account uuid;
  invoice_lines jsonb := '[]'::jsonb;
  ledger_lines jsonb := '[]'::jsonb;
BEGIN
  IF sales_scope(tenant_arg,company_arg,'post') IS NOT TRUE OR org_feature_permitted(tenant_arg,'accounting') IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Sales invoicing unavailable';
  END IF;
  PERFORM ledger_lock(company_arg);
  SELECT * INTO prior_doc FROM "SalesInvoice" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "idempotencyKey" = key_arg;
  IF FOUND THEN
    IF prior_doc."fingerprint" <> fingerprint_arg THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Sales invoice retry differs';
    END IF;
    RETURN prior_doc."id";
  END IF;
  IF credit_arg IS NOT NULL THEN
    SELECT * INTO original_doc FROM "SalesInvoice" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg
      AND "id" = credit_arg AND "kind" = 'invoice';
    IF NOT FOUND THEN RETURN NULL; END IF;
    IF day_arg < original_doc."date" THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Credit date precedes the original invoice';
    END IF;
    order_arg := original_doc."orderId";
    direction := -1;
  END IF;
  SELECT * INTO order_doc FROM "SalesDocument"
    WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "id" = order_arg AND "kind" = 'order';
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF (order_doc."status" NOT IN ('approved','cancelled') OR order_doc."approvedDate" IS NULL) OR day_arg < order_doc."approvedDate" OR jsonb_array_length(payload) NOT BETWEEN 1 AND 100
    OR NOT EXISTS (SELECT 1 FROM "LedgerJournal" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "id" = journal_arg AND "type" = 'sales') THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Sales posting needs an approved order, a sales journal and at least one line';
  END IF;
  SELECT * INTO rate_snapshot FROM purchase_exchange(tenant_arg,company_arg,
    CASE WHEN credit_arg IS NULL THEN order_doc."currency" ELSE (SELECT "baseCurrency" FROM "OrgCompany" WHERE "id" = company_arg) END,day_arg);

  FOR item IN SELECT value FROM jsonb_array_elements(payload) LOOP
    qty := (item->>'quantity')::numeric;
    IF qty IS NULL OR qty <= 0 THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Invoice quantity must be positive'; END IF;
    IF credit_arg IS NULL THEN
      SELECT l.* INTO delivery FROM "SalesShipmentLine" l JOIN "SalesShipment" s ON s."id" = l."shipmentId"
        WHERE l."tenantId" = tenant_arg AND l."companyId" = company_arg AND l."id" = (item->>'lineId')::uuid
          AND s."orderId" = order_arg AND s."kind" = 'delivery' AND s."date" <= day_arg;
      IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Invoicing requires a posted delivery line'; END IF;
      SELECT * INTO order_line FROM "SalesLine" WHERE "id" = delivery."orderLineId";
      SELECT coalesce(sum("quantity"),0) INTO returned_qty FROM "SalesShipmentLine"
        WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "originalLineId" = delivery."id";
      SELECT coalesce(sum(CASE WHEN "originalLineId" IS NULL THEN "quantity" ELSE -"quantity" END),0) INTO used_qty FROM "SalesInvoiceLine"
        WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "deliveryLineId" = delivery."id";
      IF qty + used_qty + returned_qty > delivery."quantity" THEN
        RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Invoice exceeds the delivered and unbilled quantity';
      END IF;
      SELECT coalesce(sum(CASE WHEN i."originalLineId" IS NULL THEN i."quantity" ELSE -i."quantity" END),0) AS quantity,
        coalesce(sum(CASE WHEN i."originalLineId" IS NULL THEN i."net" ELSE -i."net" END),0) AS net,
        coalesce(sum(CASE WHEN i."originalLineId" IS NULL THEN i."tax" ELSE -i."tax" END),0) AS tax
        INTO invoice_progress FROM "SalesInvoiceLine" i JOIN "SalesShipmentLine" l ON l."id" = i."deliveryLineId"
        WHERE i."tenantId" = tenant_arg AND i."companyId" = company_arg AND l."orderLineId" = order_line."id";
      SELECT coalesce(sum((i->>'quantity')::numeric),0) AS quantity,coalesce(sum((i->>'net')::numeric),0) AS net,
        coalesce(sum((i->>'tax')::numeric),0) AS tax INTO additional_progress
        FROM jsonb_array_elements(invoice_lines) i WHERE i->>'orderLineId' = order_line."id"::text;
      net_amount := greatest(0,round(order_line."net" * (invoice_progress.quantity + additional_progress.quantity + qty) / order_line."quantity",4)
        - invoice_progress.net - additional_progress.net);
      tax_amount := greatest(0,round(order_line."tax" * (invoice_progress.quantity + additional_progress.quantity + qty) / order_line."quantity",4)
        - invoice_progress.tax - additional_progress.tax);
      base_net := round(net_amount * rate_snapshot.exchange_rate,4);
      base_tax := round(tax_amount * rate_snapshot.exchange_rate,4);
      revenue_account := NULL; tax_account := NULL;
      IF base_net > 0 THEN
        SELECT "revenueAccountId" INTO revenue_account FROM "CatalogProduct" WHERE "id" = order_line."productId";
        revenue_account := coalesce(revenue_account,purchase_control_account(tenant_arg,company_arg,'salesRevenue'));
      END IF;
      IF base_tax > 0 THEN tax_account := purchase_control_account(tenant_arg,company_arg,'outputTax'); END IF;
    ELSE
      SELECT l.* INTO returned FROM "SalesShipmentLine" l JOIN "SalesShipment" s ON s."id" = l."shipmentId"
        WHERE l."tenantId" = tenant_arg AND l."companyId" = company_arg AND l."id" = (item->>'lineId')::uuid
          AND s."orderId" = order_arg AND s."kind" = 'returnGoods' AND s."date" <= day_arg;
      IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Credit requires a posted sales return'; END IF;
      SELECT * INTO prior_line FROM "SalesInvoiceLine"
        WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "invoiceId" = credit_arg AND "deliveryLineId" = returned."originalLineId";
      IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Return does not match the original invoice'; END IF;
      SELECT * INTO delivery FROM "SalesShipmentLine" WHERE "id" = prior_line."deliveryLineId";
      SELECT * INTO order_line FROM "SalesLine" WHERE "id" = delivery."orderLineId";
      SELECT coalesce(sum("quantity"),0) INTO credit_qty FROM "SalesInvoiceLine"
        WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "returnLineId" = returned."id";
      SELECT coalesce(sum("quantity"),0) AS qty,coalesce(sum("net"),0) AS net,coalesce(sum("tax"),0) AS tax,
        coalesce(sum("baseNet"),0) AS base_net,coalesce(sum("baseTax"),0) AS base_tax INTO existing_credit
        FROM "SalesInvoiceLine" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "originalLineId" = prior_line."id";
      IF qty + credit_qty > returned."quantity" OR qty + existing_credit.qty > prior_line."quantity" THEN
        RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Credit exceeds returned or available invoiced quantity';
      END IF;
      net_amount := round(prior_line."net" * (existing_credit.qty + qty) / prior_line."quantity",4) - existing_credit.net;
      tax_amount := round(prior_line."tax" * (existing_credit.qty + qty) / prior_line."quantity",4) - existing_credit.tax;
      base_net := round(prior_line."baseNet" * (existing_credit.qty + qty) / prior_line."quantity",4) - existing_credit.base_net;
      base_tax := round(prior_line."baseTax" * (existing_credit.qty + qty) / prior_line."quantity",4) - existing_credit.base_tax;
      revenue_account := prior_line."revenueAccountId";
      tax_account := prior_line."taxAccountId";
    END IF;
    IF round(qty,(SELECT "precision" FROM "CatalogUnit" WHERE "id" = order_line."unitId")) <> qty THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Invoice has an unsupported unit quantity';
    END IF;
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(invoice_lines) i WHERE i->>'deliveryLineId' = delivery."id"::text) THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Include each delivery line once per document';
    END IF;
    invoice_lines := invoice_lines || jsonb_build_array(jsonb_build_object(
      'orderLineId',order_line."id",'deliveryLineId',delivery."id",'returnLineId',returned."id",'originalLineId',prior_line."id",'quantity',qty,
      'net',net_amount,'tax',tax_amount,'baseNet',base_net,'baseTax',base_tax,'revenueAccountId',revenue_account,'taxAccountId',tax_account));
    IF base_net > 0 THEN ledger_lines := ledger_lines || purchase_finance_line(revenue_account,-direction * base_net); END IF;
    IF base_tax > 0 THEN ledger_lines := ledger_lines || purchase_finance_line(tax_account,-direction * base_tax); END IF;
    total_net := total_net + net_amount;
    total_tax := total_tax + tax_amount;
    base_gross := base_gross + base_net + base_tax;
  END LOOP;

  document_number_value := document_number(tenant_arg,company_arg,CASE WHEN credit_arg IS NULL THEN 'SI' ELSE 'CN' END,day_arg);
  IF base_gross > 0 THEN
    IF credit_arg IS NULL THEN
      SELECT "receivableAccountId" INTO receivable_account FROM "TradeContact" WHERE "id" = order_doc."customerId";
      receivable_account := coalesce(receivable_account,purchase_control_account(tenant_arg,company_arg,'receivables'));
    ELSE
      receivable_account := original_doc."receivableAccountId";
    END IF;
    ledger_lines := ledger_lines || purchase_finance_line(receivable_account,direction * base_gross);
    entry_id := gen_random_uuid();
    INSERT INTO "LedgerEntry" ("id","tenantId","companyId","journalId","date","description","currency","baseCurrency",
      "rate","rateDate","rateSource","idempotencyKey","fingerprint","sourceType","sourceId","sourceEvent")
    VALUES (entry_id,tenant_arg,company_arg,journal_arg,day_arg,document_number_value || ' / ' || reference_arg,
      rate_snapshot.base_currency,rate_snapshot.base_currency,1,day_arg,'base',entry_id,fingerprint_arg,'salesInvoice',document_id,'posted');
    INSERT INTO "LedgerLine" ("id","tenantId","companyId","entryId","accountId","position","debit","credit","baseDebit","baseCredit")
    SELECT gen_random_uuid(),tenant_arg,company_arg,entry_id,(entries.element->>'account')::uuid,entries.ordinality,
      (entries.element->>'debit')::numeric,(entries.element->>'credit')::numeric,
      (entries.element->>'debit')::numeric,(entries.element->>'credit')::numeric
      FROM jsonb_array_elements(ledger_lines) WITH ORDINALITY AS entries(element,ordinality);
  END IF;

  INSERT INTO "SalesInvoice" ("id","tenantId","companyId","orderId","originalInvoiceId","ledgerEntryId","kind","number","date","dueDate",
    "reference","currency","rate","rateDate","rateSource","net","tax","total","baseTotal","receivableAccountId","idempotencyKey","fingerprint","actorId")
  VALUES (document_id,tenant_arg,company_arg,order_arg,credit_arg,entry_id,
    CASE WHEN credit_arg IS NULL THEN 'invoice'::"SalesInvoiceKind" ELSE 'creditNote'::"SalesInvoiceKind" END,
    document_number_value,day_arg,day_arg + CASE WHEN credit_arg IS NULL THEN order_doc."paymentDays" ELSE 0 END,
    reference_arg,order_doc."currency",coalesce(original_doc."rate",rate_snapshot.exchange_rate),
    coalesce(original_doc."rateDate",rate_snapshot.exchange_date),coalesce(original_doc."rateSource",rate_snapshot.exchange_source),
    total_net,total_tax,total_net + total_tax,base_gross,receivable_account,key_arg,fingerprint_arg,org_actor());
  INSERT INTO "SalesInvoiceLine" ("id","tenantId","companyId","invoiceId","deliveryLineId","returnLineId","originalLineId",
    "quantity","net","tax","baseNet","baseTax","revenueAccountId","taxAccountId")
  SELECT gen_random_uuid(),tenant_arg,company_arg,document_id,(l->>'deliveryLineId')::uuid,(l->>'returnLineId')::uuid,
    (l->>'originalLineId')::uuid,(l->>'quantity')::numeric,(l->>'net')::numeric,(l->>'tax')::numeric,
    (l->>'baseNet')::numeric,(l->>'baseTax')::numeric,(l->>'revenueAccountId')::uuid,(l->>'taxAccountId')::uuid
    FROM jsonb_array_elements(invoice_lines) l;
  IF entry_id IS NOT NULL THEN UPDATE "LedgerEntry" SET "status" = 'posted',"postedById" = org_actor() WHERE "id" = entry_id; END IF;
  PERFORM sales_record_commission(tenant_arg,company_arg,document_id);
  RETURN document_id;
END
$invoice$;
DO $scope$ BEGIN EXECUTE format('ALTER FUNCTION sales_post_invoice(uuid,uuid,uuid,uuid,uuid,text,date,text,uuid,jsonb) SET search_path TO pg_catalog, %I', current_schema()); END $scope$;

CREATE OR REPLACE FUNCTION sales_create_document(tenant_arg uuid, company_arg uuid, kind_arg "SalesDocumentKind", key_arg uuid, fingerprint_arg text,
  customer_arg uuid, quote_arg uuid, list_arg uuid, date_arg date, valid_arg date, currency_arg text, notes_arg text, payload jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $document$
DECLARE
  prior "SalesDocument"%ROWTYPE;
  quote "SalesDocument"%ROWTYPE;
  contact "TradeContact"%ROWTYPE;
  record_id uuid := gen_random_uuid();
  item record;
  snapshot record;
  item_product uuid;
  item_unit uuid;
  qty numeric;
  price numeric;
  discount numeric;
  subtotal numeric;
  tax numeric;
  net numeric;
BEGIN
  IF sales_scope(tenant_arg,company_arg,'create') IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Sales document unavailable';
  END IF;
  PERFORM ledger_lock(company_arg);
  SELECT * INTO prior FROM "SalesDocument" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "idempotencyKey" = key_arg;
  IF FOUND THEN
    IF prior."fingerprint" <> fingerprint_arg THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Sales document retry differs';
    END IF;
    RETURN prior."id";
  END IF;
  IF quote_arg IS NOT NULL THEN
    SELECT * INTO quote FROM "SalesDocument" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg
      AND "id" = quote_arg AND "kind" = 'quote' AND "status" = 'accepted';
    IF NOT FOUND OR kind_arg <> 'order' OR jsonb_array_length(payload) <> 0 OR list_arg IS NOT NULL
      OR date_arg < quote."date" OR date_arg > quote."validThrough"
      OR (customer_arg IS NOT NULL AND customer_arg <> quote."customerId")
      OR (currency_arg IS NOT NULL AND currency_arg <> quote."currency") THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'An order needs an accepted and valid quotation';
    END IF;
    customer_arg := quote."customerId";
    currency_arg := quote."currency";
    list_arg := quote."priceListId";
  ELSIF jsonb_array_length(payload) NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Add at least one sales line';
  END IF;
  SELECT * INTO contact FROM "TradeContact" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg
    AND "id" = customer_arg AND "customer" AND "active";
  IF NOT FOUND OR currency_arg IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Select an active customer and currency';
  END IF;
  IF quote_arg IS NULL AND list_arg IS NULL AND EXISTS (SELECT 1 FROM jsonb_array_elements(payload) x WHERE x->>'unitPrice' IS NULL) THEN
    SELECT l."id" INTO list_arg FROM "SalesCustomerPrice" a JOIN "CatalogPriceList" l ON l."id" = a."priceListId"
      WHERE a."tenantId" = tenant_arg AND a."companyId" = company_arg AND a."customerId" = customer_arg
        AND l."active" AND l."currency" = currency_arg;
  END IF;
  IF quote_arg IS NULL AND list_arg IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "CatalogPriceList" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg
      AND "id" = list_arg AND "currency" = currency_arg AND "active"
  ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Select an active price list in the document currency'; END IF;
  INSERT INTO "SalesDocument" ("id","tenantId","companyId","kind","customerId","quoteId","priceListId","number",
    "date","validThrough","currency","customerName","customerTaxNumber","paymentDays","notes","idempotencyKey","fingerprint")
  VALUES (record_id,tenant_arg,company_arg,kind_arg,customer_arg,quote_arg,list_arg,
    document_number(tenant_arg,company_arg,CASE WHEN kind_arg = 'quote' THEN 'SQ' ELSE 'SO' END,date_arg),
    date_arg,valid_arg,currency_arg,coalesce(quote."customerName",contact."name"),
    CASE WHEN quote_arg IS NOT NULL THEN quote."customerTaxNumber" ELSE contact."taxNumber" END,
    coalesce(quote."paymentDays",contact."paymentDays"),notes_arg,key_arg,fingerprint_arg);
  IF quote_arg IS NOT NULL THEN
    INSERT INTO "SalesLine" ("id","tenantId","companyId","documentId","productId","unitId","position","quantity","baseFactor",
      "unitPrice","discountPercent","taxPercent","taxInclusive","snapshotName","snapshotSku","snapshotUnit","snapshotKind","net","tax","total")
    SELECT gen_random_uuid(),tenant_arg,company_arg,record_id,source."productId",source."unitId",source."position",source."quantity",source."baseFactor",
      source."unitPrice",source."discountPercent",source."taxPercent",source."taxInclusive",
      source."snapshotName",source."snapshotSku",source."snapshotUnit",source."snapshotKind",source."net",source."tax",source."total"
      FROM "SalesLine" source WHERE source."tenantId" = tenant_arg AND source."companyId" = company_arg AND source."documentId" = quote_arg;
    UPDATE "SalesDocument" SET "status" = 'converted' WHERE "id" = quote_arg;
    RETURN record_id;
  END IF;
  FOR item IN SELECT value, ordinality FROM jsonb_array_elements(payload) WITH ORDINALITY LOOP
    item_product := (item.value->>'productId')::uuid;
    item_unit := (item.value->>'unitId')::uuid;
    qty := (item.value->>'quantity')::numeric;
    price := (item.value->>'unitPrice')::numeric;
    discount := coalesce((item.value->>'discountPercent')::numeric,0);
    SELECT * INTO snapshot FROM purchase_product_line(tenant_arg,company_arg,item_product,item_unit,qty);
    IF price IS NULL THEN
      SELECT round(p."amount" * snapshot.factor,4) INTO price FROM "CatalogPrice" p
        WHERE p."tenantId" = tenant_arg AND p."companyId" = company_arg AND p."listId" = list_arg
          AND p."productId" = item_product AND p."active";
      IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'No list price for the sales line'; END IF;
    END IF;
    subtotal := round(qty * price * (1 - discount / 100),4);
    IF snapshot.inclusive THEN
      net := round(subtotal / (1 + snapshot.percent / 100),4);
      tax := subtotal - net;
    ELSE
      net := subtotal;
      tax := round(net * snapshot.percent / 100,4);
    END IF;
    INSERT INTO "SalesLine" ("id","tenantId","companyId","documentId","productId","unitId","position","quantity","baseFactor",
      "unitPrice","discountPercent","taxPercent","taxInclusive","snapshotName","snapshotSku","snapshotUnit","snapshotKind","net","tax","total")
    VALUES (gen_random_uuid(),tenant_arg,company_arg,record_id,item_product,item_unit,item.ordinality,qty,snapshot.factor,
      price,discount,snapshot.percent,snapshot.inclusive,snapshot.name,snapshot.sku,snapshot.unit,snapshot.kind,net,tax,net + tax);
  END LOOP;
  RETURN record_id;
END
$document$;
DO $scope$ BEGIN EXECUTE format('ALTER FUNCTION sales_create_document(uuid,uuid,"SalesDocumentKind",uuid,text,uuid,uuid,uuid,date,date,text,text,jsonb) SET search_path TO pg_catalog, %I', current_schema()); END $scope$;

CREATE OR REPLACE FUNCTION sales_options(tenant_arg uuid, company_arg uuid, resource_arg text, term_arg text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER AS $options$
DECLARE options jsonb;
BEGIN
  IF sales_scope(tenant_arg,company_arg,'view') IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Sales options unavailable';
  END IF;
  IF resource_arg = 'customers' THEN
    SELECT jsonb_agg(to_jsonb(x) ORDER BY x.code) INTO options FROM (
      SELECT c."id",c."code",c."name",
        CASE WHEN l."id" IS NOT NULL THEN jsonb_build_object('id',l."id",'code',l."code",'name',l."name",'currency',l."currency") END AS "defaultPriceList"
        FROM "TradeContact" c
        LEFT JOIN "SalesCustomerPrice" a ON a."tenantId" = c."tenantId" AND a."companyId" = c."companyId" AND a."customerId" = c."id"
        LEFT JOIN "CatalogPriceList" l ON l."id" = a."priceListId" AND l."active"
        WHERE c."tenantId" = tenant_arg AND c."companyId" = company_arg AND c."customer" AND c."active"
          AND strpos(lower(c."code" || ' ' || c."name"),lower(term_arg)) > 0 ORDER BY c."code" LIMIT 100
    ) x;
  ELSIF resource_arg = 'price-lists' THEN
    SELECT jsonb_agg(to_jsonb(x) ORDER BY x.code) INTO options FROM (
      SELECT "id","code","name","currency" FROM "CatalogPriceList"
       WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "active"
         AND strpos(lower("code" || ' ' || "name"),lower(term_arg)) > 0 ORDER BY "code" LIMIT 100
    ) x;
  ELSIF resource_arg = 'products' THEN
    SELECT jsonb_agg(to_jsonb(x) ORDER BY x.sku) INTO options FROM (
      SELECT p."id",p."sku",p."name",coalesce((
        SELECT jsonb_agg(jsonb_build_object('id',u."id",'code',u."code",'name',u."name")
          ORDER BY (u."id" = p."unitId") DESC,u."code")
        FROM "CatalogUnit" u WHERE u."tenantId" = tenant_arg AND u."companyId" = company_arg AND u."active"
          AND (u."id" = p."unitId" OR EXISTS (SELECT 1 FROM "CatalogConversion" c
            WHERE c."productId" = p."id" AND c."unitId" = u."id" AND c."active"))
      ),'[]'::jsonb) AS units
        FROM "CatalogProduct" p WHERE p."tenantId" = tenant_arg AND p."companyId" = company_arg AND p."active"
          AND strpos(lower(p."sku" || ' ' || p."name"),lower(term_arg)) > 0 ORDER BY p."sku" LIMIT 100
    ) x;
  END IF;
  RETURN coalesce(options,'[]'::jsonb);
END
$options$;
DO $scope$ BEGIN EXECUTE format('ALTER FUNCTION sales_options(uuid,uuid,text,text) SET search_path TO pg_catalog, %I', current_schema()); END $scope$;

COMMIT;
