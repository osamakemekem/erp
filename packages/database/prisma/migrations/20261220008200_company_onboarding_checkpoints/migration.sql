BEGIN;

CREATE TABLE "OrgOnboardingCheckpoint" (
  id uuid PRIMARY KEY,
  "tenantId" uuid NOT NULL,
  "companyId" uuid NOT NULL,
  code varchar(24) NOT NULL,
  reviewed boolean NOT NULL,
  reference varchar(160),
  "updatedById" uuid NOT NULL REFERENCES "AuthIdentity"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "updatedAt" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE ("tenantId","companyId",code),
  FOREIGN KEY ("tenantId","companyId") REFERENCES "OrgCompany"("tenantId",id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT onboarding_checkpoint_code CHECK (code IN ('company','access','masterData','ledger','stock','trade','reconciliation')),
  CONSTRAINT onboarding_checkpoint_reference CHECK (reviewed OR reference IS NULL)
);
ALTER TABLE "OrgOnboardingCheckpoint" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "OrgOnboardingCheckpoint" FORCE ROW LEVEL SECURITY;

CREATE FUNCTION company_onboarding_checkpoints(tenant_arg uuid, company_arg uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER AS $read$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'code',p.code,'reviewed',p.reviewed,'reference',p.reference,'updatedAt',p."updatedAt"
  ) ORDER BY p.code),'[]'::jsonb)
  FROM "OrgOnboardingCheckpoint" p
  WHERE p."tenantId" = tenant_arg AND p."companyId" = company_arg
  HAVING org_can(tenant_arg,'company.manage',company_arg,NULL,false) IS TRUE
    AND EXISTS (SELECT FROM "OrgCompany" c WHERE c."tenantId" = tenant_arg AND c.id = company_arg)
$read$;

CREATE FUNCTION company_onboarding_review(tenant_arg uuid, company_arg uuid, code_arg text, reviewed_arg boolean, reference_arg text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER AS $write$
DECLARE changed uuid; evidence text := CASE WHEN reviewed_arg THEN nullif(btrim(reference_arg),'') END;
BEGIN
  IF org_can(tenant_arg,'company.manage',company_arg,NULL,false) IS NOT TRUE
    OR NOT EXISTS (SELECT FROM "OrgCompany" c WHERE c."tenantId" = tenant_arg AND c.id = company_arg) THEN
    RETURN NULL;
  END IF;
  INSERT INTO "OrgOnboardingCheckpoint" (id,"tenantId","companyId",code,reviewed,reference,"updatedById")
  VALUES (gen_random_uuid(),tenant_arg,company_arg,code_arg,reviewed_arg,evidence,org_actor())
  ON CONFLICT ("tenantId","companyId",code) DO UPDATE
    SET reviewed = EXCLUDED.reviewed,reference = EXCLUDED.reference,"updatedById" = EXCLUDED."updatedById","updatedAt" = CURRENT_TIMESTAMP
    WHERE ("OrgOnboardingCheckpoint".reviewed,"OrgOnboardingCheckpoint".reference) IS DISTINCT FROM (EXCLUDED.reviewed,EXCLUDED.reference)
  RETURNING id INTO changed;
  IF FOUND THEN
    INSERT INTO "OrgAccessAudit" (id,"tenantId","actorId",action,"subjectId")
    VALUES (gen_random_uuid(),tenant_arg,org_actor(),CASE WHEN reviewed_arg THEN 'onboarding.reviewed' ELSE 'onboarding.reopened' END,changed);
  END IF;
  RETURN company_onboarding_checkpoints(tenant_arg,company_arg);
END
$write$;

DO $path$
DECLARE ns text := current_schema();
BEGIN
  EXECUTE format('ALTER FUNCTION company_onboarding_checkpoints(uuid,uuid) SET search_path TO pg_catalog, %I, pg_temp',ns);
  EXECUTE format('ALTER FUNCTION company_onboarding_review(uuid,uuid,text,boolean,text) SET search_path TO pg_catalog, %I, pg_temp',ns);
END
$path$;
REVOKE ALL ON FUNCTION company_onboarding_checkpoints(uuid,uuid),company_onboarding_review(uuid,uuid,text,boolean,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION company_onboarding_checkpoints(uuid,uuid),company_onboarding_review(uuid,uuid,text,boolean,text) TO erp_platform_organization;

COMMIT;
