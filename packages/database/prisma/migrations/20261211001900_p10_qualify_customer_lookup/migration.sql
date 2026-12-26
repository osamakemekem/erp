BEGIN;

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
    SELECT coalesce(sum("approvedBaseTotal"),0) INTO exposure FROM "SalesDocument"
      WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "customerId" = contact."id" AND "status" = 'approved';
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

COMMIT;
