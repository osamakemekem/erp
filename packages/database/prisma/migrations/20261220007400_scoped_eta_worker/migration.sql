BEGIN;

DO $roles$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_eta_worker') THEN
    CREATE ROLE erp_eta_worker NOLOGIN NOBYPASSRLS;
  END IF;
  EXECUTE format('GRANT USAGE ON SCHEMA %I TO erp_eta_worker', current_schema());
END
$roles$;

GRANT erp_platform_organization TO erp_eta_worker WITH INHERIT FALSE, SET TRUE;

CREATE TABLE "EtaWorkerScope" (
  login varchar(63) PRIMARY KEY,
  "tenantId" uuid NOT NULL,
  "companyId" uuid NOT NULL,
  mode text NOT NULL CHECK (mode IN ('preprod', 'production')),
  FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany" ("tenantId", id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "EtaWorkerScope_tenantId_companyId_idx" ON "EtaWorkerScope" ("tenantId", "companyId");

CREATE FUNCTION eta_worker_scope(tenant_arg uuid, company_arg uuid, mode_arg text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT EXISTS (SELECT 1 FROM "EtaWorkerScope" scope
    WHERE scope.login = session_user::text AND scope."tenantId" = tenant_arg AND scope."companyId" = company_arg
      AND (mode_arg IS NULL OR scope.mode = mode_arg))
$$;

DO $path$
BEGIN
  EXECUTE format('ALTER FUNCTION eta_worker_scope(uuid, uuid, text) SET search_path TO pg_catalog, %I, pg_temp', current_schema());
END
$path$;

REVOKE ALL ON FUNCTION eta_worker_scope(uuid, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION eta_worker_scope(uuid, uuid, text) TO erp_eta_worker;

GRANT SELECT (id, "tenantId", "companyId", "invoiceId", provider, mode, state, "signedDocument", "submittedById", "nextAttemptAt",
  attempts, "leaseToken", "leaseUntil", "submissionId", "documentId"),
  UPDATE (state, "updatedAt", "nextAttemptAt", attempts, "leaseToken", "leaseUntil", "submissionId", "documentId", reason)
  ON "SalesEInvoiceSubmission" TO erp_eta_worker;
GRANT SELECT (id, "tenantId", "companyId", number) ON "SalesInvoice" TO erp_eta_worker;

CREATE POLICY eta_worker_submission ON "SalesEInvoiceSubmission" TO erp_eta_worker
  USING (provider = 'eta' AND eta_worker_scope("tenantId", "companyId", mode))
  WITH CHECK (provider = 'eta' AND eta_worker_scope("tenantId", "companyId", mode));
CREATE POLICY eta_worker_invoice_number ON "SalesInvoice" FOR SELECT TO erp_eta_worker
  USING (eta_worker_scope("tenantId", "companyId", NULL));

COMMIT;
