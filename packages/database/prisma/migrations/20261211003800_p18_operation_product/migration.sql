BEGIN;

CREATE OR REPLACE FUNCTION rep_post_operation(tenant_arg uuid,company_arg uuid,assignment_arg uuid,kind_arg "RepresentativeOperationKind",
  day_arg date,key_arg uuid,fingerprint_arg text,target_arg uuid,amount_arg numeric,reference_arg text,payload jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $rep$
DECLARE
  a "RepresentativeCustomer"%ROWTYPE;
  p "RepresentativeProfile"%ROWTYPE;
  co "OrgCompany"%ROWTYPE;
  prior "RepresentativeOperation"%ROWTYPE;
  operation_id uuid := gen_random_uuid();
  order_id uuid;
  invoice_id uuid;
  settlement_id uuid;
  operation_number text;
  operation_amount numeric;
  items jsonb;
  permission text := CASE WHEN kind_arg = 'collection' THEN 'collect' ELSE kind_arg::text END;
BEGIN
  PERFORM ledger_lock(company_arg);
  SELECT * INTO a FROM "RepresentativeCustomer" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND id = assignment_arg;
  IF NOT FOUND OR NOT a.active THEN RETURN NULL; END IF;
  SELECT * INTO p FROM "RepresentativeProfile" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND id = a."profileId";
  IF NOT FOUND OR p."actorId" <> org_actor() OR NOT p.active OR rep_scope(tenant_arg,company_arg,p."branchId",permission) IS NOT TRUE THEN RETURN NULL; END IF;
  SELECT * INTO prior FROM "RepresentativeOperation" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "idempotencyKey" = key_arg;
  IF FOUND THEN
    IF prior.fingerprint <> fingerprint_arg OR prior."actorId" <> org_actor() THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Representative replay differs from the original';
    END IF;
    RETURN prior.id;
  END IF;
  SELECT * INTO co FROM "OrgCompany" WHERE "tenantId" = tenant_arg AND id = company_arg;
  IF day_arg > (clock_timestamp() AT TIME ZONE co."timeZone")::date OR NOT EXISTS (
    SELECT FROM "TradeContact" c WHERE c."tenantId" = tenant_arg AND c."companyId" = company_arg AND c.id = a."contactId" AND c.active AND c.customer
  ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Use an active customer and current or past business date'; END IF;
  INSERT INTO "RepresentativeOperation"(id,"tenantId","companyId","assignmentId","actorId",kind,date,currency,"postingXid","idempotencyKey",fingerprint)
    VALUES(operation_id,tenant_arg,company_arg,assignment_arg,org_actor(),kind_arg,day_arg,co."baseCurrency",pg_current_xact_id()::text,key_arg,fingerprint_arg);

  IF kind_arg = 'order' THEN
    IF jsonb_array_length(payload) NOT BETWEEN 1 AND 100 OR EXISTS (
      SELECT FROM jsonb_array_elements(payload) line
      WHERE NOT EXISTS (SELECT FROM "CatalogProduct" product WHERE product."tenantId"  = tenant_arg AND product."companyId" = company_arg
        AND product.id = (line->>'productId')::uuid AND product."unitId" = (line->>'unitId')::uuid AND product.active)
    ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Use active catalog products and base units'; END IF;
    SELECT jsonb_agg(jsonb_build_object('productId',line.item->'productId','unitId',line.item->'unitId','quantity',line.item->'quantity')
      ORDER BY line.ordinal) INTO items FROM jsonb_array_elements(payload) WITH ORDINALITY line(item,ordinal);
    order_id := sales_create_document(tenant_arg,company_arg,'order',gen_random_uuid(),fingerprint_arg,a."contactId",NULL,a."priceListId",
      day_arg,NULL,co."baseCurrency",reference_arg,items);
    IF EXISTS (
      SELECT FROM jsonb_array_elements(payload) WITH ORDINALITY line(item,ordinal) JOIN "SalesLine" s ON s."documentId" = order_id AND s.position = line.ordinal
      WHERE s."unitPrice" IS DISTINCT FROM (line.item->>'expectedPrice')::numeric
    ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Refresh the assigned customer prices before replaying the order'; END IF;
    PERFORM sales_change_status(tenant_arg,company_arg,order_id,'submitted');
    SELECT s.number,(SELECT sum(l.total) FROM "SalesLine" l WHERE l."documentId" = s.id)
      INTO operation_number,operation_amount FROM "SalesDocument" s WHERE s.id = order_id;
  ELSIF kind_arg = 'invoice' THEN
    IF p."invoiceJournalId" IS NULL OR NOT EXISTS (
      SELECT FROM "RepresentativeOperation" r WHERE r."tenantId" = tenant_arg AND r."companyId" = company_arg AND r."assignmentId" = a.id
        AND r.kind = 'order' AND r."orderId" = target_arg AND r."postedAt" IS NOT NULL
    ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Use a configured journal and an order from this assignment'; END IF;
    order_id := target_arg;
    invoice_id := sales_post_invoice(tenant_arg,company_arg,order_id,NULL,gen_random_uuid(),fingerprint_arg,
      day_arg,reference_arg,p."invoiceJournalId",payload);
    SELECT i.number,i."baseTotal" INTO operation_number,operation_amount FROM "SalesInvoice" i WHERE i.id = invoice_id;
  ELSE
    IF p."cashAccountId" IS NULL OR NOT EXISTS (
      SELECT FROM treasury_open_documents(tenant_arg,company_arg,'collection',day_arg,target_arg) i
      WHERE i.contact_id = a."contactId" AND i.open_amount > 0 AND i.open_amount >= amount_arg
    ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Use a configured deposit account and eligible customer invoice'; END IF;
    invoice_id := target_arg;
    SELECT i."orderId" INTO order_id FROM "SalesInvoice" i WHERE i.id = invoice_id;
    settlement_id := treasury_post_settlement(tenant_arg,company_arg,'collection',p."cashAccountId",p."cashMethodId",p."cashJournalId",
      NULL,NULL,day_arg,reference_arg,amount_arg,gen_random_uuid(),fingerprint_arg,
      jsonb_build_array(jsonb_build_object('documentId',target_arg,'amount',amount_arg)));
    SELECT s.number,s.amount INTO operation_number,operation_amount FROM "TreasurySettlement" s WHERE s.id = settlement_id;
  END IF;
  IF operation_number IS NULL THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'The representative operation could not post'; END IF;
  UPDATE "RepresentativeOperation" SET number = operation_number,amount = operation_amount,"orderId" = order_id,
    "invoiceId" = invoice_id,"settlementId" = settlement_id,"postingXid" = NULL,"postedAt" = clock_timestamp() WHERE id = operation_id;
  RETURN operation_id;
END
$rep$;

DO $scope$ BEGIN
  EXECUTE format('ALTER FUNCTION rep_post_operation(uuid,uuid,uuid,"RepresentativeOperationKind",date,uuid,text,uuid,numeric,text,jsonb) SET search_path TO pg_catalog, %I',current_schema());
END $scope$;

COMMIT;
