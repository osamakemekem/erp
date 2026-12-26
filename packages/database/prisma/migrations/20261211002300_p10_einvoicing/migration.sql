BEGIN;

-- CreateEnum
CREATE TYPE "SalesEInvoiceState" AS ENUM ('queued', 'sending', 'submitted', 'valid', 'rejected', 'review');

-- CreateTable
CREATE TABLE "SalesEInvoiceSubmission" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "invoiceId" UUID NOT NULL,
    "provider" VARCHAR(12) NOT NULL,
    "mode" VARCHAR(12) NOT NULL,
    "state" "SalesEInvoiceState" NOT NULL DEFAULT 'queued',
    "signedDocument" TEXT NOT NULL,
    "submittedById" UUID NOT NULL,
    "submittedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "nextAttemptAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "leaseToken" UUID,
    "leaseUntil" TIMESTAMPTZ(3),
    "submissionId" VARCHAR(64),
    "documentId" VARCHAR(64),
    "reason" VARCHAR(64),

    CONSTRAINT "SalesEInvoiceSubmission_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SalesEInvoiceSubmission_tenantId_companyId_provider_mode_st_idx" ON "SalesEInvoiceSubmission"("tenantId", "companyId", "provider", "mode", "state", "nextAttemptAt");

-- CreateIndex
CREATE UNIQUE INDEX "SalesEInvoiceSubmission_tenantId_companyId_invoiceId_mode_key" ON "SalesEInvoiceSubmission"("tenantId", "companyId", "invoiceId", "mode");

-- CreateIndex
CREATE UNIQUE INDEX "SalesEInvoiceSubmission_tenantId_companyId_provider_mode_do_key" ON "SalesEInvoiceSubmission"("tenantId", "companyId", "provider", "mode", "documentId");

-- AddForeignKey
ALTER TABLE "SalesEInvoiceSubmission" ADD CONSTRAINT "SalesEInvoiceSubmission_tenantId_companyId_invoiceId_fkey" FOREIGN KEY ("tenantId", "companyId", "invoiceId") REFERENCES "SalesInvoice"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "SalesEInvoiceSubmission" ADD CONSTRAINT sales_einvoice_scope CHECK (
  "provider" = 'eta' AND "mode" IN ('preprod','production') AND length("signedDocument") BETWEEN 2 AND 48000 AND "attempts" >= 0
  AND ("leaseToken" IS NULL) = ("leaseUntil" IS NULL) AND ("submissionId" IS NULL) = ("documentId" IS NULL)
  AND ("state" NOT IN ('submitted','valid') OR "submissionId" IS NOT NULL)
);
ALTER TABLE "SalesEInvoiceSubmission" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SalesEInvoiceSubmission" FORCE ROW LEVEL SECURITY;
CREATE POLICY sales_einvoice_read ON "SalesEInvoiceSubmission" FOR SELECT TO erp_platform_organization
  USING (sales_scope("tenantId","companyId",'view'));
GRANT SELECT ("id","tenantId","companyId","invoiceId","provider","mode","state","submittedAt","updatedAt","submissionId","documentId","reason")
  ON "SalesEInvoiceSubmission" TO erp_platform_organization;

CREATE FUNCTION sales_queue_eta(tenant_arg uuid,company_arg uuid,invoice_arg uuid,mode_arg text,signed_arg text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $queue$
DECLARE
  invoice_doc "SalesInvoice"%ROWTYPE;
  prior "SalesEInvoiceSubmission"%ROWTYPE;
  payload jsonb;
  outcome uuid;
BEGIN
  IF sales_scope(tenant_arg,company_arg,'admin') IS NOT TRUE OR sales_scope(tenant_arg,company_arg,'post') IS NOT TRUE
    OR org_feature_permitted(tenant_arg,'accounting') IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'E-invoice submission unavailable';
  END IF;
  PERFORM ledger_lock(company_arg);
  SELECT * INTO invoice_doc FROM "SalesInvoice" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND "id" = invoice_arg;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF mode_arg NOT IN ('preprod','production') OR signed_arg IS NULL OR length(signed_arg) NOT BETWEEN 2 AND 48000 THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Invalid e-invoice mode or document size';
  END IF;
  BEGIN
    payload := signed_arg::jsonb;
  EXCEPTION WHEN invalid_text_representation THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Signed e-invoice must be JSON';
  END;
  IF jsonb_typeof(payload) IS DISTINCT FROM 'object' OR payload->>'internalID' IS DISTINCT FROM invoice_doc."number"
    OR lower(payload->>'documentType') IS DISTINCT FROM (CASE WHEN invoice_doc."kind" = 'invoice' THEN 'i' ELSE 'c' END)
    OR (payload->'issuer'->>'id') IS NULL OR (payload->'issuer'->>'id') !~ '^[0-9]{9}$'
    OR coalesce(payload->>'totalAmount','') !~ '^[0-9]{1,16}([.][0-9]{1,5})?$'
    OR NOT jsonb_path_exists(payload, '$.signatures[*] ? (@.signatureType == "I" && @.value.type() == "string" && @.value != "")') THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Signed document does not match the sales invoice';
  END IF;
  IF round((payload->>'totalAmount')::numeric,4) <> invoice_doc."baseTotal" THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Signed document total does not match the posted sales invoice';
  END IF;
  IF invoice_doc."kind" = 'creditNote' AND NOT EXISTS (
    SELECT 1 FROM "SalesEInvoiceSubmission" s WHERE s."tenantId" = tenant_arg AND s."companyId" = company_arg
      AND s."invoiceId" = invoice_doc."originalInvoiceId" AND s."mode" = mode_arg AND s."state" = 'valid'
      AND (payload->'references') ? s."documentId"
  ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Signed credit note must reference the original registered invoice'; END IF;
  SELECT * INTO prior FROM "SalesEInvoiceSubmission" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg
    AND "invoiceId" = invoice_arg AND "mode" = mode_arg;
  IF FOUND THEN
    IF prior."signedDocument" <> signed_arg THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Signed document differs from the original submission';
    END IF;
    RETURN prior."id";
  END IF;
  INSERT INTO "SalesEInvoiceSubmission" ("id","tenantId","companyId","invoiceId","provider","mode","signedDocument","submittedById")
    VALUES (gen_random_uuid(),tenant_arg,company_arg,invoice_arg,'eta',mode_arg,signed_arg,org_actor()) RETURNING "id" INTO outcome;
  RETURN outcome;
END
$queue$;

DO $scope$ BEGIN
  EXECUTE format('ALTER FUNCTION sales_queue_eta(uuid,uuid,uuid,text,text) SET search_path TO pg_catalog, %I', current_schema());
END $scope$;
REVOKE ALL ON FUNCTION sales_queue_eta(uuid,uuid,uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION sales_queue_eta(uuid,uuid,uuid,text,text) TO erp_platform_organization;

COMMIT;
