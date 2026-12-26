BEGIN;

ALTER TABLE "PosReceipt" ADD COLUMN "gatewayConnectionId" uuid;
ALTER TABLE "PosReceipt" ADD CONSTRAINT "PosReceipt_tenantId_companyId_gatewayConnectionId_fkey"
  FOREIGN KEY ("tenantId","companyId","gatewayConnectionId") REFERENCES "PaymentConnection"("tenantId","companyId","id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION gateway_pos_request_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $guard$
BEGIN
  IF EXISTS (SELECT 1 FROM "PosReceipt" r WHERE (r."tenantId",r."companyId",r."invoiceId") = (NEW."tenantId",NEW."companyId",NEW."invoiceId")
    AND r."gatewayConnectionId" IS DISTINCT FROM NEW."connectionId") THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Use the gateway selected at the register';
  END IF;
  RETURN NEW;
END
$guard$;
CREATE TRIGGER gateway_pos_request_link BEFORE INSERT ON "PaymentRequest"
  FOR EACH ROW EXECUTE FUNCTION gateway_pos_request_guard();

CREATE FUNCTION pos_post_gateway_receipt(tenant_arg uuid, company_arg uuid, shift_arg uuid, key_arg uuid, fingerprint_arg text,
  original_arg uuid, cart_arg jsonb, payments_arg jsonb, gateway_arg uuid)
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
  IF gateway_arg IS NOT NULL AND (original_arg IS NOT NULL OR jsonb_array_length(payments_arg) <> 0
    OR treasury_scope(tenant_arg,company_arg,NULL,'post',false) IS NOT TRUE
    OR NOT EXISTS (SELECT 1 FROM "PaymentConnection" c WHERE ("tenantId","companyId","id") = (tenant_arg,company_arg,gateway_arg)
      AND c.active AND c.mode = 'live')) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Select one active live gateway for an unpaid invoice';
  END IF;
  IF original_arg IS NOT NULL THEN
    SELECT * INTO before_receipt FROM "PosReceipt"
      WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "branchId" = shift_row."branchId"
        AND id = original_arg AND "originalId" IS NULL AND "postedAt" IS NOT NULL;
    IF NOT FOUND THEN RETURN NULL; END IF;
    IF before_receipt."gatewayConnectionId" IS NOT NULL AND EXISTS (
      SELECT 1 FROM "PaymentRequest" p WHERE ("tenantId","companyId","invoiceId") = (tenant_arg,company_arg,before_receipt."invoiceId") AND (
        p.status IN ('creating','review','open') OR (p.status = 'paid' AND (
          p."settlementId" IS NULL OR p."amountMinor" > coalesce((SELECT sum(r."amountMinor") FROM "PaymentRefund" r
            WHERE r."requestId" = p.id AND r."settlementId" IS NOT NULL),0)
        ))
      )
    ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Resolve the hosted payment before crediting the receipt'; END IF;
    IF EXISTS (SELECT FROM "PosReceipt" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "originalId" = original_arg)
      OR NOT EXISTS (SELECT FROM "PosShift" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg
        AND id = before_receipt."shiftId" AND "terminalId" = t.id) THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Use the original terminal for an unreversed receipt';
    END IF;
  END IF;
  day := (clock_timestamp() AT TIME ZONE company."timeZone")::date;
  receipt_number := document_number(tenant_arg,company_arg,CASE WHEN original_arg IS NULL THEN 'POS' ELSE 'POSR' END,day);
  INSERT INTO "PosReceipt"(id,"tenantId","companyId","branchId","shiftId","actorId","originalId",number,date,currency,
      "postingXid","idempotencyKey",fingerprint,"gatewayConnectionId")
    VALUES(receipt_id,tenant_arg,company_arg,t."branchId",shift_arg,org_actor(),original_arg,receipt_number,day,company."baseCurrency",
      pg_current_xact_id()::text,key_arg,fingerprint_arg,gateway_arg);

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
    IF gateway_arg IS NOT NULL AND invoice_amount <= 0 THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Hosted payment requires a positive invoice balance';
    END IF;
    IF gateway_arg IS NULL AND invoice_amount IS DISTINCT FROM tender_sum THEN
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

CREATE OR REPLACE FUNCTION pos_post_receipt(tenant_arg uuid, company_arg uuid, shift_arg uuid, key_arg uuid, fingerprint_arg text,
  original_arg uuid, cart_arg jsonb, payments_arg jsonb)
RETURNS uuid LANGUAGE sql SECURITY DEFINER AS $post$
  SELECT pos_post_gateway_receipt(tenant_arg,company_arg,shift_arg,key_arg,fingerprint_arg,original_arg,cart_arg,payments_arg,NULL)
$post$;

CREATE OR REPLACE FUNCTION pos_receipt_detail(tenant_arg uuid, company_arg uuid, receipt_arg uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER AS $pos$
  SELECT jsonb_build_object('id',r.id,'number',r.number,'date',r.date,'currency',r.currency,'amount',r.amount::text,
    'originalId',r."originalId",'shiftId',r."shiftId",'orderId',r."orderId",'shipmentId',r."shipmentId",'invoiceId',r."invoiceId",
    'gatewayConnectionId',r."gatewayConnectionId",
    'gatewayState',(CASE WHEN r."gatewayConnectionId" IS NOT NULL THEN coalesce((
      SELECT CASE WHEN p."settlementId" IS NOT NULL THEN 'posted' ELSE p."status"::text END
      FROM "PaymentRequest" p WHERE ("tenantId","companyId","invoiceId") = (r."tenantId",r."companyId",r."invoiceId")
        AND p."connectionId" = r."gatewayConnectionId" ORDER BY p."createdAt" DESC,p.id DESC LIMIT 1
    ),'unpaid') END),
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

DO $scope$ DECLARE ns text := current_schema(); BEGIN
  EXECUTE format('ALTER FUNCTION pos_post_gateway_receipt(uuid,uuid,uuid,uuid,text,uuid,jsonb,jsonb,uuid) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION pos_post_receipt(uuid,uuid,uuid,uuid,text,uuid,jsonb,jsonb) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION pos_receipt_detail(uuid,uuid,uuid) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION gateway_pos_request_guard() SET search_path TO pg_catalog, %I',ns);
END $scope$;
REVOKE ALL ON FUNCTION pos_post_gateway_receipt(uuid,uuid,uuid,uuid,text,uuid,jsonb,jsonb,uuid),gateway_pos_request_guard() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION pos_post_gateway_receipt(uuid,uuid,uuid,uuid,text,uuid,jsonb,jsonb,uuid) TO erp_platform_organization;

COMMIT;
