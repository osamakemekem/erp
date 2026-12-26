BEGIN;

-- CreateEnum
CREATE TYPE "SalesInvoiceKind" AS ENUM ('invoice', 'creditNote');

-- CreateTable
CREATE TABLE "SalesInvoice" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "originalInvoiceId" UUID,
    "ledgerEntryId" UUID,
    "kind" "SalesInvoiceKind" NOT NULL,
    "number" VARCHAR(40) NOT NULL,
    "date" DATE NOT NULL,
    "dueDate" DATE NOT NULL,
    "reference" VARCHAR(80) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "rate" DECIMAL(20,10) NOT NULL,
    "rateDate" DATE NOT NULL,
    "rateSource" VARCHAR(80) NOT NULL,
    "net" DECIMAL(20,4) NOT NULL,
    "tax" DECIMAL(20,4) NOT NULL,
    "total" DECIMAL(20,4) NOT NULL,
    "baseTotal" DECIMAL(20,4) NOT NULL,
    "receivableAccountId" UUID,
    "idempotencyKey" UUID NOT NULL,
    "fingerprint" CHAR(64) NOT NULL,
    "actorId" UUID NOT NULL,

    CONSTRAINT "SalesInvoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SalesInvoiceLine" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "invoiceId" UUID NOT NULL,
    "deliveryLineId" UUID NOT NULL,
    "returnLineId" UUID,
    "originalLineId" UUID,
    "quantity" DECIMAL(21,6) NOT NULL,
    "net" DECIMAL(20,4) NOT NULL,
    "tax" DECIMAL(20,4) NOT NULL,
    "baseNet" DECIMAL(20,4) NOT NULL,
    "baseTax" DECIMAL(20,4) NOT NULL,
    "revenueAccountId" UUID,
    "taxAccountId" UUID,

    CONSTRAINT "SalesInvoiceLine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SalesInvoice_tenantId_companyId_orderId_idx" ON "SalesInvoice"("tenantId", "companyId", "orderId");

-- CreateIndex
CREATE INDEX "SalesInvoice_tenantId_companyId_originalInvoiceId_idx" ON "SalesInvoice"("tenantId", "companyId", "originalInvoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "SalesInvoice_tenantId_companyId_id_key" ON "SalesInvoice"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "SalesInvoice_tenantId_companyId_ledgerEntryId_key" ON "SalesInvoice"("tenantId", "companyId", "ledgerEntryId");

-- CreateIndex
CREATE UNIQUE INDEX "SalesInvoice_tenantId_companyId_number_key" ON "SalesInvoice"("tenantId", "companyId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "SalesInvoice_tenantId_companyId_idempotencyKey_key" ON "SalesInvoice"("tenantId", "companyId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "SalesInvoiceLine_tenantId_companyId_deliveryLineId_idx" ON "SalesInvoiceLine"("tenantId", "companyId", "deliveryLineId");

-- CreateIndex
CREATE INDEX "SalesInvoiceLine_tenantId_companyId_originalLineId_idx" ON "SalesInvoiceLine"("tenantId", "companyId", "originalLineId");

-- CreateIndex
CREATE INDEX "SalesInvoiceLine_tenantId_companyId_returnLineId_idx" ON "SalesInvoiceLine"("tenantId", "companyId", "returnLineId");

-- CreateIndex
CREATE UNIQUE INDEX "SalesInvoiceLine_tenantId_companyId_id_key" ON "SalesInvoiceLine"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "SalesInvoiceLine_tenantId_companyId_invoiceId_deliveryLineI_key" ON "SalesInvoiceLine"("tenantId", "companyId", "invoiceId", "deliveryLineId");

-- AddForeignKey
ALTER TABLE "SalesInvoice" ADD CONSTRAINT "SalesInvoice_tenantId_companyId_orderId_fkey" FOREIGN KEY ("tenantId", "companyId", "orderId") REFERENCES "SalesDocument"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesInvoice" ADD CONSTRAINT "SalesInvoice_tenantId_companyId_originalInvoiceId_fkey" FOREIGN KEY ("tenantId", "companyId", "originalInvoiceId") REFERENCES "SalesInvoice"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesInvoice" ADD CONSTRAINT "SalesInvoice_tenantId_companyId_ledgerEntryId_fkey" FOREIGN KEY ("tenantId", "companyId", "ledgerEntryId") REFERENCES "LedgerEntry"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesInvoice" ADD CONSTRAINT "SalesInvoice_tenantId_companyId_receivableAccountId_fkey" FOREIGN KEY ("tenantId", "companyId", "receivableAccountId") REFERENCES "LedgerAccount"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesInvoiceLine" ADD CONSTRAINT "SalesInvoiceLine_tenantId_companyId_invoiceId_fkey" FOREIGN KEY ("tenantId", "companyId", "invoiceId") REFERENCES "SalesInvoice"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesInvoiceLine" ADD CONSTRAINT "SalesInvoiceLine_tenantId_companyId_deliveryLineId_fkey" FOREIGN KEY ("tenantId", "companyId", "deliveryLineId") REFERENCES "SalesShipmentLine"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesInvoiceLine" ADD CONSTRAINT "SalesInvoiceLine_tenantId_companyId_returnLineId_fkey" FOREIGN KEY ("tenantId", "companyId", "returnLineId") REFERENCES "SalesShipmentLine"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesInvoiceLine" ADD CONSTRAINT "SalesInvoiceLine_tenantId_companyId_originalLineId_fkey" FOREIGN KEY ("tenantId", "companyId", "originalLineId") REFERENCES "SalesInvoiceLine"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesInvoiceLine" ADD CONSTRAINT "SalesInvoiceLine_tenantId_companyId_revenueAccountId_fkey" FOREIGN KEY ("tenantId", "companyId", "revenueAccountId") REFERENCES "LedgerAccount"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesInvoiceLine" ADD CONSTRAINT "SalesInvoiceLine_tenantId_companyId_taxAccountId_fkey" FOREIGN KEY ("tenantId", "companyId", "taxAccountId") REFERENCES "LedgerAccount"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "SalesInvoice" ADD CONSTRAINT sales_invoice_totals CHECK (
  "date" <= "dueDate" AND "rateDate" <= "date" AND "rate" > 0 AND "net" >= 0 AND "tax" >= 0
  AND "net" + "tax" = "total" AND "baseTotal" >= 0
  AND ("kind" = 'creditNote') = ("originalInvoiceId" IS NOT NULL)
);
ALTER TABLE "SalesInvoiceLine" ADD CONSTRAINT sales_invoice_line_totals CHECK (
  "quantity" > 0 AND "net" >= 0 AND "tax" >= 0 AND "baseNet" >= 0 AND "baseTax" >= 0
  AND ("originalLineId" IS NULL) = ("returnLineId" IS NULL)
);
ALTER TABLE "SalesInvoice" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SalesInvoice" FORCE ROW LEVEL SECURITY;
ALTER TABLE "SalesInvoiceLine" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SalesInvoiceLine" FORCE ROW LEVEL SECURITY;
CREATE POLICY sales_invoice_read ON "SalesInvoice" FOR SELECT TO erp_platform_organization
  USING (sales_scope("tenantId","companyId",'view'));
CREATE POLICY sales_invoice_line_read ON "SalesInvoiceLine" FOR SELECT TO erp_platform_organization
  USING (sales_scope("tenantId","companyId",'view'));
GRANT SELECT ON "SalesInvoice", "SalesInvoiceLine" TO erp_platform_organization;

CREATE FUNCTION sales_invoice_immutable() RETURNS trigger LANGUAGE plpgsql AS $guard$
BEGIN
  RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Posted sales invoices and credits are immutable';
END
$guard$;
CREATE TRIGGER sales_invoice_immutable BEFORE UPDATE OR DELETE ON "SalesInvoice" FOR EACH ROW EXECUTE FUNCTION sales_invoice_immutable();
CREATE TRIGGER sales_invoice_line_immutable BEFORE UPDATE OR DELETE ON "SalesInvoiceLine" FOR EACH ROW EXECUTE FUNCTION sales_invoice_immutable();

CREATE FUNCTION sales_trusted_writer() RETURNS boolean LANGUAGE sql STABLE AS $trusted$
  SELECT current_user = (SELECT pg_get_userbyid(relowner) FROM pg_class WHERE oid = '"SalesInvoice"'::regclass)
$trusted$;

CREATE FUNCTION sales_ledger_authorized(tenant_arg uuid,company_arg uuid,source_arg uuid,entry_arg uuid)
RETURNS boolean LANGUAGE sql STABLE AS $permit$
  SELECT sales_trusted_writer() AND sales_scope(tenant_arg,company_arg,'post') AND org_feature_permitted(tenant_arg,'accounting')
    AND EXISTS (SELECT 1 FROM "SalesInvoice" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg
      AND "id" = source_arg AND "ledgerEntryId" = entry_arg)
$permit$;

CREATE FUNCTION sales_ledger_source_guard() RETURNS trigger LANGUAGE plpgsql AS $guard$
BEGIN
  IF (NEW."sourceType" = 'salesInvoice' OR (TG_OP = 'UPDATE' AND OLD."sourceType" = 'salesInvoice')) AND NOT sales_trusted_writer() THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Post this entry from its sales document';
  END IF;
  IF NEW."reversesId" IS NOT NULL AND EXISTS (SELECT 1 FROM "LedgerEntry" WHERE "id" = NEW."reversesId" AND "sourceType" = 'salesInvoice') THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Credit the source invoice from Sales';
  END IF;
  RETURN NEW;
END
$guard$;
CREATE TRIGGER ledger_sales_source BEFORE INSERT OR UPDATE ON "LedgerEntry" FOR EACH ROW EXECUTE FUNCTION sales_ledger_source_guard();

CREATE FUNCTION sales_invoice_journals(tenant_arg uuid,company_arg uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER AS $journals$
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',j."id",'code',j."code",'name',j."name") ORDER BY j."code"),'[]'::jsonb)
    FROM "LedgerJournal" j WHERE j."tenantId" = tenant_arg AND j."companyId" = company_arg AND j."type" = 'sales'
      AND sales_scope(tenant_arg,company_arg,'post') IS TRUE AND org_feature_permitted(tenant_arg,'accounting')
$journals$;

CREATE FUNCTION sales_post_invoice(tenant_arg uuid,company_arg uuid,order_arg uuid,credit_arg uuid,key_arg uuid,fingerprint_arg text,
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
  IF order_doc."status" <> 'approved' OR day_arg < order_doc."approvedDate" OR jsonb_array_length(payload) NOT BETWEEN 1 AND 100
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
  RETURN document_id;
END
$invoice$;

DO $scope$
DECLARE ns text := current_schema();
BEGIN
  EXECUTE format('ALTER FUNCTION sales_trusted_writer() SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION sales_ledger_authorized(uuid,uuid,uuid,uuid) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION sales_ledger_source_guard() SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION sales_invoice_journals(uuid,uuid) SET search_path TO pg_catalog, %I', ns);
  EXECUTE format('ALTER FUNCTION sales_post_invoice(uuid,uuid,uuid,uuid,uuid,text,date,text,uuid,jsonb) SET search_path TO pg_catalog, %I', ns);
END
$scope$;
REVOKE ALL ON FUNCTION sales_trusted_writer(), sales_ledger_authorized(uuid,uuid,uuid,uuid), sales_ledger_source_guard(),
  sales_invoice_immutable(),sales_invoice_journals(uuid,uuid),sales_post_invoice(uuid,uuid,uuid,uuid,uuid,text,date,text,uuid,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION sales_trusted_writer(),sales_ledger_authorized(uuid,uuid,uuid,uuid),
  sales_invoice_journals(uuid,uuid),sales_post_invoice(uuid,uuid,uuid,uuid,uuid,text,date,text,uuid,jsonb)
  TO erp_platform_organization;

CREATE OR REPLACE FUNCTION ledger_post_guard() RETURNS trigger LANGUAGE plpgsql AS $guard$
DECLARE
  valid_lines int;
  total_lines int;
  debit_total numeric;
  credit_total numeric;
  base_debit_total numeric;
  base_credit_total numeric;
  open_period uuid;
  journal_code text;
  allocated int;
  journal_kind "LedgerJournalType";
BEGIN
  PERFORM ledger_lock(CASE WHEN TG_OP = 'DELETE' THEN OLD."companyId" ELSE NEW."companyId" END);
  IF TG_OP <> 'INSERT' AND OLD."status" = 'posted' THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Posted ledger entries are immutable';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  IF TG_OP = 'UPDATE' AND (NEW."tenantId", NEW."companyId", NEW."id", NEW."idempotencyKey") IS DISTINCT FROM
     (OLD."tenantId", OLD."companyId", OLD."id", OLD."idempotencyKey") THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Ledger entry identity is immutable';
  END IF;
  IF NEW."status" = 'draft' THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' OR NEW."postedById" IS DISTINCT FROM org_actor()
    OR (ledger_scope(NEW."tenantId", NEW."companyId", CASE WHEN NEW."reversesId" IS NULL THEN 'accounting.post' ELSE 'accounting.reverse' END)
      OR (NEW."sourceType" = 'inventory' AND NEW."sourceEvent" = 'posted' AND stock_trusted_writer()
        AND stock_document_post_permitted(NEW."tenantId", NEW."companyId", NEW."sourceId"))
      OR (NEW."sourceType" = 'salesInvoice' AND NEW."sourceEvent" = 'posted'
        AND sales_ledger_authorized(NEW."tenantId",NEW."companyId",NEW."sourceId",NEW."id"))
      OR (NEW."sourceType" IN ('vendorBill','purchaseReturn') AND NEW."sourceEvent" = 'posted'
        AND purchase_ledger_authorized(NEW."tenantId",NEW."companyId",NEW."sourceType",NEW."sourceId"))) IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Use authorized ledger posting';
  END IF;
  SELECT p."id" INTO open_period FROM "LedgerPeriod" p JOIN "LedgerYear" y ON y."id" = p."yearId"
    WHERE p."tenantId" = NEW."tenantId" AND p."companyId" = NEW."companyId"
    AND p."closedAt" IS NULL AND y."closedAt" IS NULL AND NEW."date" BETWEEN p."start" AND p."end";
  IF open_period IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'No open fiscal period for entry date';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "OrgCompany" c WHERE c."tenantId" = NEW."tenantId"
    AND c."id" = NEW."companyId" AND c."baseCurrency" = NEW."baseCurrency") THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Ledger base currency does not match the company';
  END IF;
  IF (NEW."currency" = NEW."baseCurrency" AND NEW."rate" <> 1)
    OR (NEW."currency" <> NEW."baseCurrency" AND NEW."reversesId" IS NULL AND NOT EXISTS (
      SELECT 1 FROM "LedgerRate" r WHERE r."tenantId" = NEW."tenantId" AND r."companyId" = NEW."companyId"
      AND r."from" = NEW."currency" AND r."to" = NEW."baseCurrency" AND r."date" = NEW."rateDate"
      AND r."rate" = NEW."rate" AND r."source" = NEW."rateSource"
    )) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Ledger exchange-rate snapshot is invalid';
  END IF;
  SELECT j."type" INTO journal_kind FROM "LedgerJournal" j WHERE j."tenantId" = NEW."tenantId"
    AND j."companyId" = NEW."companyId" AND j."id" = NEW."journalId";
  SELECT count(*), sum(l."debit"), sum(l."credit"), sum(l."baseDebit"), sum(l."baseCredit")
    INTO total_lines, debit_total, credit_total, base_debit_total, base_credit_total FROM "LedgerLine" l WHERE l."tenantId" = NEW."tenantId" AND l."companyId" = NEW."companyId" AND l."entryId" = NEW."id";
  SELECT count(*) INTO valid_lines FROM "LedgerLine" l JOIN "LedgerAccount" a ON a."id" = l."accountId"
    WHERE l."tenantId" = NEW."tenantId" AND l."companyId" = NEW."companyId" AND l."entryId" = NEW."id"
    AND (a."active" OR NEW."reversesId" IS NOT NULL) AND a."postable"
    AND l."baseDebit" = round(l."debit" * NEW."rate", 4) AND l."baseCredit" = round(l."credit" * NEW."rate", 4)
    AND (journal_kind <> 'opening' OR a."type" IN ('asset', 'liability', 'equity'));
  IF total_lines < 2 OR valid_lines <> total_lines THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Invalid ledger lines';
  END IF;
  IF debit_total <> credit_total OR base_debit_total <> base_credit_total THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Ledger entry is unbalanced';
  END IF;
  IF NEW."reversesId" IS NOT NULL AND (
    NOT EXISTS (SELECT 1 FROM "LedgerEntry" e WHERE e."id" = NEW."reversesId" AND e."status" = 'posted'
      AND e."journalId" = NEW."journalId" AND e."date" <= NEW."date" AND e."currency" = NEW."currency" AND e."rate" = NEW."rate"
      AND e."rateDate" = NEW."rateDate" AND e."rateSource" = NEW."rateSource" AND e."baseCurrency" = NEW."baseCurrency"
      AND e."reversesId" IS NULL)
    OR EXISTS (
      SELECT 1 FROM (SELECT "position", "accountId", "debit", "credit" FROM "LedgerLine" WHERE "entryId" = NEW."reversesId") old_line
      FULL JOIN (SELECT "position", "accountId", "debit", "credit" FROM "LedgerLine" WHERE "entryId" = NEW."id") new_line USING ("position")
      WHERE old_line."accountId" IS DISTINCT FROM new_line."accountId"
        OR old_line."debit" IS DISTINCT FROM new_line."credit" OR old_line."credit" IS DISTINCT FROM new_line."debit"
    )
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Reversal does not match its original entry';
  END IF;
  UPDATE "LedgerJournal" SET "nextNumber" = "nextNumber" + 1
    WHERE "tenantId" = NEW."tenantId" AND "companyId" = NEW."companyId" AND "id" = NEW."journalId"
    RETURNING "code", "nextNumber" - 1 INTO journal_code, allocated;
  IF allocated IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Journal numbering is unavailable';
  END IF;
  NEW."periodId" = open_period;
  NEW."number" = journal_code || '-' || lpad(allocated::text, greatest(6, length(allocated::text)), '0');
  NEW."postedAt" = clock_timestamp();
  RETURN NEW;
END
$guard$;
DO $scope$ BEGIN EXECUTE format('ALTER FUNCTION ledger_post_guard() SET search_path TO pg_catalog, %I', current_schema()); END $scope$;

COMMIT;
