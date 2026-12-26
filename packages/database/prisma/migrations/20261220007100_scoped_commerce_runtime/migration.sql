BEGIN;

DO $roles$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_commerce_worker') THEN
    CREATE ROLE erp_commerce_worker NOLOGIN NOBYPASSRLS;
  END IF;
  EXECUTE format('GRANT USAGE ON SCHEMA %I TO erp_commerce_worker', current_schema());
END
$roles$;

GRANT erp_platform_organization TO erp_commerce_worker WITH INHERIT FALSE, SET TRUE;

CREATE FUNCTION commerce_webhook_connection(connection_id uuid)
RETURNS TABLE (id uuid, "tenantId" uuid, "companyId" uuid, "actorId" uuid, version integer, credential text)
LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT c.id, c."tenantId", c."companyId", c."actorId", c.version, c.credential::text
  FROM "CommerceConnection" c WHERE c.id = connection_id AND c.active
$$;

CREATE FUNCTION commerce_queued_events()
RETURNS TABLE (id uuid) LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT e.id FROM "CommerceEvent" e
  WHERE e.direction = 'inbound' AND e.state = 'queued' ORDER BY e."createdAt", e.id LIMIT 10
$$;

CREATE FUNCTION commerce_queued_connection(event_id uuid)
RETURNS TABLE (id uuid, "tenantId" uuid, "companyId" uuid, "actorId" uuid, version integer)
LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT c.id, c."tenantId", c."companyId", c."actorId", c.version
  FROM "CommerceEvent" e JOIN "CommerceConnection" c
    ON (c."tenantId", c."companyId", c.id) = (e."tenantId", e."companyId", e."connectionId")
  WHERE e.id = event_id AND e.direction = 'inbound' AND e.state = 'queued'
$$;

CREATE FUNCTION commerce_review_queued(event_id uuid, review_reason text)
RETURNS boolean LANGUAGE sql SECURITY DEFINER AS $$
  WITH reviewed AS (
    UPDATE "CommerceEvent" SET state = 'review', reason = review_reason,
      attempts = attempts + 1, "updatedAt" = statement_timestamp()
    WHERE id = event_id AND direction = 'inbound' AND state = 'queued'
    RETURNING id
  )
  SELECT EXISTS (SELECT 1 FROM reviewed)
$$;

DO $path$
BEGIN
  EXECUTE format('ALTER FUNCTION commerce_webhook_connection(uuid) SET search_path TO pg_catalog, %I, pg_temp', current_schema());
  EXECUTE format('ALTER FUNCTION commerce_queued_events() SET search_path TO pg_catalog, %I, pg_temp', current_schema());
  EXECUTE format('ALTER FUNCTION commerce_queued_connection(uuid) SET search_path TO pg_catalog, %I, pg_temp', current_schema());
  EXECUTE format('ALTER FUNCTION commerce_review_queued(uuid, text) SET search_path TO pg_catalog, %I, pg_temp', current_schema());
END
$path$;

REVOKE ALL ON FUNCTION commerce_webhook_connection(uuid), commerce_queued_events(), commerce_queued_connection(uuid), commerce_review_queued(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION commerce_webhook_connection(uuid) TO erp_platform_api;
GRANT EXECUTE ON FUNCTION commerce_queued_events(), commerce_queued_connection(uuid), commerce_review_queued(uuid, text) TO erp_commerce_worker;

COMMIT;
