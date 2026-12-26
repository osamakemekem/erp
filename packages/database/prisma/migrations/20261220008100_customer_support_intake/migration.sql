BEGIN;

ALTER TABLE "PlatformSupportCase"
  ADD COLUMN "customerCompanyId" uuid,
  ADD COLUMN "customerMessage" varchar(2000),
  ADD COLUMN "customerRequestKey" uuid,
  ADD CONSTRAINT "PlatformSupportCase_tenantId_customerCompanyId_fkey"
    FOREIGN KEY ("tenantId","customerCompanyId") REFERENCES "OrgCompany"("tenantId",id) ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT platform_support_customer_origin
    CHECK (num_nonnulls("customerCompanyId","customerMessage","customerRequestKey") IN (0,3));
CREATE UNIQUE INDEX platform_support_customer_request_key
  ON "PlatformSupportCase"("tenantId","customerCompanyId","openedById","customerRequestKey");

CREATE FUNCTION customer_support_cases(tenant_arg uuid, company_arg uuid, page_arg integer)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER AS $cases$
  SELECT jsonb_build_object(
    'rows',coalesce((SELECT jsonb_agg(to_jsonb(visible) ORDER BY visible."createdAt" DESC,visible.id DESC)
      FROM (
        SELECT id,title,"customerMessage" AS message,status,"createdAt","updatedAt"
        FROM "PlatformSupportCase"
        WHERE "tenantId" = tenant_arg AND "customerCompanyId" = company_arg AND "openedById" = org_actor()
        ORDER BY "createdAt" DESC,id DESC LIMIT 30 OFFSET (greatest(1,least(page_arg,10000)) - 1) * 30
      ) visible),'[]'::jsonb),
    'total',(SELECT count(*) FROM "PlatformSupportCase"
      WHERE "tenantId" = tenant_arg AND "customerCompanyId" = company_arg AND "openedById" = org_actor())
  )
  WHERE EXISTS (SELECT FROM "OrgCompany" c WHERE c."tenantId" = tenant_arg AND c.id = company_arg)
    AND org_can(tenant_arg,'workspace.read',company_arg,NULL,true) IS TRUE
$cases$;

CREATE FUNCTION customer_support_open(tenant_arg uuid, company_arg uuid, key_arg uuid, title_arg text, message_arg text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER AS $open$
DECLARE current_case "PlatformSupportCase"%ROWTYPE; actor uuid := org_actor();
BEGIN
  IF org_can(tenant_arg,'workspace.read',company_arg,NULL,true) IS NOT TRUE
    OR NOT EXISTS (SELECT FROM "OrgCompany" c WHERE c."tenantId" = tenant_arg AND c.id = company_arg) THEN
    RETURN NULL;
  END IF;
  IF key_arg IS NULL OR title_arg IS NULL OR message_arg IS NULL OR char_length(btrim(title_arg)) NOT BETWEEN 1 AND 160
    OR char_length(btrim(message_arg)) NOT BETWEEN 1 AND 2000 THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Provide a subject and a support message';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(tenant_arg::text || company_arg::text || actor::text || key_arg::text, 81));
  SELECT * INTO current_case FROM "PlatformSupportCase" s WHERE s."tenantId" = tenant_arg
    AND s."customerCompanyId" = company_arg AND s."openedById" = actor AND s."customerRequestKey" = key_arg;
  IF FOUND THEN
    IF current_case.title <> btrim(title_arg) OR current_case."customerMessage" <> btrim(message_arg) THEN
      RETURN jsonb_build_object('conflict',true);
    END IF;
  ELSE
    INSERT INTO "PlatformSupportCase" (id,"tenantId","openedById",title,notes,"customerCompanyId","customerMessage","customerRequestKey","updatedAt")
    VALUES (gen_random_uuid(),tenant_arg,actor,btrim(title_arg),'',company_arg,btrim(message_arg),key_arg,clock_timestamp())
    RETURNING * INTO current_case;
    INSERT INTO "PlatformAudit" (id,"actorId",action,subject,metadata)
    VALUES (gen_random_uuid(),actor,'support.opened',current_case.id::text,jsonb_build_object('tenantId',tenant_arg,'companyId',company_arg,'origin','customer'));
  END IF;
  RETURN jsonb_build_object('id',current_case.id,'title',current_case.title,'message',current_case."customerMessage",
    'status',current_case.status,'createdAt',current_case."createdAt",'updatedAt',current_case."updatedAt");
END
$open$;

DO $path$
DECLARE ns text := current_schema();
BEGIN
  EXECUTE format('ALTER FUNCTION customer_support_cases(uuid,uuid,integer) SET search_path TO pg_catalog, %I, pg_temp',ns);
  EXECUTE format('ALTER FUNCTION customer_support_open(uuid,uuid,uuid,text,text) SET search_path TO pg_catalog, %I, pg_temp',ns);
END
$path$;
REVOKE ALL ON FUNCTION customer_support_cases(uuid,uuid,integer),customer_support_open(uuid,uuid,uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION customer_support_cases(uuid,uuid,integer),customer_support_open(uuid,uuid,uuid,text,text) TO erp_platform_organization;

COMMIT;
