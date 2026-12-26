BEGIN;

-- CreateEnum
CREATE TYPE "SalesDocumentKind" AS ENUM ('quote', 'order');

-- CreateEnum
CREATE TYPE "SalesDocumentStatus" AS ENUM ('draft', 'sent', 'accepted', 'converted', 'submitted', 'cancelled');

-- CreateTable
CREATE TABLE "SalesDocument" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "kind" "SalesDocumentKind" NOT NULL,
    "status" "SalesDocumentStatus" NOT NULL DEFAULT 'draft',
    "customerId" UUID NOT NULL,
    "quoteId" UUID,
    "priceListId" UUID,
    "number" VARCHAR(40) NOT NULL,
    "date" DATE NOT NULL,
    "validThrough" DATE,
    "currency" CHAR(3) NOT NULL,
    "customerName" VARCHAR(160) NOT NULL,
    "customerTaxNumber" VARCHAR(64),
    "paymentDays" INTEGER NOT NULL,
    "notes" VARCHAR(500),
    "idempotencyKey" UUID NOT NULL,
    "fingerprint" CHAR(64) NOT NULL,

    CONSTRAINT "SalesDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SalesLine" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "unitId" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "quantity" DECIMAL(21,6) NOT NULL,
    "baseFactor" DECIMAL(19,8) NOT NULL,
    "unitPrice" DECIMAL(19,4) NOT NULL,
    "discountPercent" DECIMAL(7,4) NOT NULL,
    "taxPercent" DECIMAL(7,4) NOT NULL,
    "taxInclusive" BOOLEAN NOT NULL,
    "snapshotName" VARCHAR(160) NOT NULL,
    "snapshotSku" VARCHAR(40) NOT NULL,
    "snapshotUnit" VARCHAR(20) NOT NULL,
    "snapshotKind" "CatalogProductKind" NOT NULL,
    "net" DECIMAL(20,4) NOT NULL,
    "tax" DECIMAL(20,4) NOT NULL,
    "total" DECIMAL(20,4) NOT NULL,

    CONSTRAINT "SalesLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SalesDocumentEvent" (
    "id" BIGSERIAL NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "previousStatus" "SalesDocumentStatus",
    "status" "SalesDocumentStatus" NOT NULL,
    "occurredAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SalesDocumentEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SalesDocument_tenantId_companyId_kind_date_idx" ON "SalesDocument"("tenantId", "companyId", "kind", "date");

-- CreateIndex
CREATE UNIQUE INDEX "SalesDocument_tenantId_companyId_id_key" ON "SalesDocument"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "SalesDocument_tenantId_companyId_number_key" ON "SalesDocument"("tenantId", "companyId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "SalesDocument_tenantId_companyId_idempotencyKey_key" ON "SalesDocument"("tenantId", "companyId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "SalesDocument_tenantId_companyId_quoteId_key" ON "SalesDocument"("tenantId", "companyId", "quoteId");

-- CreateIndex
CREATE UNIQUE INDEX "SalesLine_tenantId_companyId_id_key" ON "SalesLine"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "SalesLine_tenantId_companyId_documentId_position_key" ON "SalesLine"("tenantId", "companyId", "documentId", "position");

-- CreateIndex
CREATE INDEX "SalesDocumentEvent_tenantId_companyId_documentId_id_idx" ON "SalesDocumentEvent"("tenantId", "companyId", "documentId", "id");

-- AddForeignKey
ALTER TABLE "SalesDocument" ADD CONSTRAINT "SalesDocument_tenantId_companyId_customerId_fkey" FOREIGN KEY ("tenantId", "companyId", "customerId") REFERENCES "TradeContact"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesDocument" ADD CONSTRAINT "SalesDocument_tenantId_companyId_quoteId_fkey" FOREIGN KEY ("tenantId", "companyId", "quoteId") REFERENCES "SalesDocument"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesDocument" ADD CONSTRAINT "SalesDocument_tenantId_companyId_priceListId_fkey" FOREIGN KEY ("tenantId", "companyId", "priceListId") REFERENCES "CatalogPriceList"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesLine" ADD CONSTRAINT "SalesLine_tenantId_companyId_documentId_fkey" FOREIGN KEY ("tenantId", "companyId", "documentId") REFERENCES "SalesDocument"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesLine" ADD CONSTRAINT "SalesLine_tenantId_companyId_productId_fkey" FOREIGN KEY ("tenantId", "companyId", "productId") REFERENCES "CatalogProduct"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesLine" ADD CONSTRAINT "SalesLine_tenantId_companyId_unitId_fkey" FOREIGN KEY ("tenantId", "companyId", "unitId") REFERENCES "CatalogUnit"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesDocumentEvent" ADD CONSTRAINT "SalesDocumentEvent_tenantId_companyId_documentId_fkey" FOREIGN KEY ("tenantId", "companyId", "documentId") REFERENCES "SalesDocument"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "SalesDocument" ADD CHECK (
  ("kind" = 'quote' AND "quoteId" IS NULL AND "status" IN ('draft','sent','accepted','converted','cancelled')
    AND ("validThrough" IS NULL OR "validThrough" >= "date"))
  OR ("kind" = 'order' AND "validThrough" IS NULL AND "status" IN ('draft','submitted','cancelled'))
);
ALTER TABLE "SalesLine" ADD CHECK (
  "position" > 0 AND "quantity" > 0 AND "baseFactor" > 0 AND "unitPrice" >= 0
  AND "discountPercent" BETWEEN 0 AND 100 AND "taxPercent" BETWEEN 0 AND 100
  AND "net" >= 0 AND "tax" >= 0 AND "total" = "net" + "tax"
);

CREATE FUNCTION sales_scope(tenant_arg uuid, company_arg uuid, action_arg text)
RETURNS boolean LANGUAGE sql STABLE AS $scope$
  SELECT tenant_arg = org_tenant() AND company_arg = org_company()
    AND org_can(tenant_arg,'sales.view',company_arg,NULL,false)
    AND (action_arg = 'view' OR org_can(tenant_arg,'sales.' || action_arg,company_arg,NULL,false))
    AND org_feature_permitted(tenant_arg,'sales')
$scope$;

ALTER TABLE "SalesDocument" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SalesDocument" FORCE ROW LEVEL SECURITY;
ALTER TABLE "SalesLine" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SalesLine" FORCE ROW LEVEL SECURITY;
ALTER TABLE "SalesDocumentEvent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SalesDocumentEvent" FORCE ROW LEVEL SECURITY;
CREATE POLICY sales_document_read ON "SalesDocument" FOR SELECT TO erp_platform_organization
  USING (sales_scope("tenantId","companyId",'view'));
CREATE POLICY sales_line_read ON "SalesLine" FOR SELECT TO erp_platform_organization
  USING (sales_scope("tenantId","companyId",'view'));
CREATE POLICY sales_event_read ON "SalesDocumentEvent" FOR SELECT TO erp_platform_organization
  USING (sales_scope("tenantId","companyId",'view'));
GRANT SELECT ON "SalesDocument", "SalesLine", "SalesDocumentEvent" TO erp_platform_organization;

CREATE FUNCTION sales_audit_status() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $audit$
BEGIN
  IF TG_OP = 'INSERT' OR OLD."status" IS DISTINCT FROM NEW."status" THEN
    INSERT INTO "SalesDocumentEvent" ("tenantId","companyId","documentId","actorId","previousStatus","status")
      VALUES (NEW."tenantId",NEW."companyId",NEW."id",org_actor(),
        CASE WHEN TG_OP = 'UPDATE' THEN OLD."status" END,NEW."status");
  END IF;
  RETURN NEW;
END
$audit$;

CREATE TRIGGER sales_audit_status AFTER INSERT OR UPDATE OF "status" ON "SalesDocument"
  FOR EACH ROW EXECUTE FUNCTION sales_audit_status();

CREATE FUNCTION sales_create_document(tenant_arg uuid, company_arg uuid, kind_arg "SalesDocumentKind", key_arg uuid, fingerprint_arg text,
  customer_arg uuid, quote_arg uuid, list_arg uuid, date_arg date, valid_arg date, currency_arg text, notes_arg text, payload jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $document$
DECLARE
  prior "SalesDocument"%ROWTYPE;
  quote "SalesDocument"%ROWTYPE;
  customer "TradeContact"%ROWTYPE;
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
  SELECT * INTO customer FROM "TradeContact" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg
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
    date_arg,valid_arg,currency_arg,coalesce(quote."customerName",customer."name"),
    CASE WHEN quote_arg IS NOT NULL THEN quote."customerTaxNumber" ELSE customer."taxNumber" END,
    coalesce(quote."paymentDays",customer."paymentDays"),notes_arg,key_arg,fingerprint_arg);
  IF quote_arg IS NOT NULL THEN
    INSERT INTO "SalesLine" ("id","tenantId","companyId","documentId","productId","unitId","position","quantity","baseFactor",
      "unitPrice","discountPercent","taxPercent","taxInclusive","snapshotName","snapshotSku","snapshotUnit","snapshotKind","net","tax","total")
    SELECT gen_random_uuid(),tenant_arg,company_arg,record_id,"productId","unitId","position","quantity","baseFactor",
      "unitPrice","discountPercent","taxPercent","taxInclusive","snapshotName","snapshotSku","snapshotUnit","snapshotKind","net","tax","total"
      FROM "SalesLine" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "documentId" = quote_arg;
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

CREATE FUNCTION sales_change_status(tenant_arg uuid, company_arg uuid, document_arg uuid, status_arg "SalesDocumentStatus")
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $decision$
DECLARE current_doc "SalesDocument"%ROWTYPE;
BEGIN
  IF sales_scope(tenant_arg,company_arg,'update') IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Sales document unavailable';
  END IF;
  PERFORM ledger_lock(company_arg);
  SELECT * INTO current_doc FROM "SalesDocument" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "id" = document_arg;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF current_doc."status" = status_arg THEN RETURN document_arg; END IF;
  IF NOT (
    (current_doc."kind" = 'quote' AND current_doc."status" = 'draft' AND status_arg = 'sent')
    OR (current_doc."kind" = 'quote' AND current_doc."status" = 'sent' AND status_arg = 'accepted')
    OR (current_doc."kind" = 'order' AND current_doc."status" = 'draft' AND status_arg = 'submitted')
    OR (current_doc."status" IN ('draft','sent','accepted','submitted') AND status_arg = 'cancelled')
  ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Sales document state does not allow this transition'; END IF;
  UPDATE "SalesDocument" SET "status" = status_arg WHERE "id" = document_arg;
  RETURN document_arg;
END
$decision$;

CREATE FUNCTION sales_options(tenant_arg uuid, company_arg uuid, resource_arg text, term_arg text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER AS $options$
DECLARE options jsonb;
BEGIN
  IF sales_scope(tenant_arg,company_arg,'view') IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Sales options unavailable';
  END IF;
  IF resource_arg = 'customers' THEN
    SELECT jsonb_agg(to_jsonb(x) ORDER BY x.code) INTO options FROM (
      SELECT "id","code","name" FROM "TradeContact"
       WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "customer" AND "active"
         AND strpos(lower("code" || ' ' || "name"),lower(term_arg)) > 0 ORDER BY "code" LIMIT 100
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

DO $scope$
DECLARE ns text := current_schema();
BEGIN
  EXECUTE format('ALTER FUNCTION sales_scope(uuid,uuid,text) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION sales_audit_status() SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION sales_create_document(uuid,uuid,"SalesDocumentKind",uuid,text,uuid,uuid,uuid,date,date,text,text,jsonb) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION sales_change_status(uuid,uuid,uuid,"SalesDocumentStatus") SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION sales_options(uuid,uuid,text,text) SET search_path TO pg_catalog, %I', ns);
END
$scope$;
REVOKE ALL ON FUNCTION sales_scope(uuid,uuid,text), sales_audit_status(),
  sales_create_document(uuid,uuid,"SalesDocumentKind",uuid,text,uuid,uuid,uuid,date,date,text,text,jsonb),
  sales_change_status(uuid,uuid,uuid,"SalesDocumentStatus"), sales_options(uuid,uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION sales_scope(uuid,uuid,text),
  sales_create_document(uuid,uuid,"SalesDocumentKind",uuid,text,uuid,uuid,uuid,date,date,text,text,jsonb),
  sales_change_status(uuid,uuid,uuid,"SalesDocumentStatus"), sales_options(uuid,uuid,text,text) TO erp_platform_organization;

COMMIT;
