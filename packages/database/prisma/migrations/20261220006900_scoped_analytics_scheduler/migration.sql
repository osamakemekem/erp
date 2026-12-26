BEGIN;

DO $roles$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_analytics_scheduler') THEN
    CREATE ROLE erp_analytics_scheduler NOLOGIN NOBYPASSRLS;
  END IF;
  EXECUTE format('GRANT USAGE ON SCHEMA %I TO erp_analytics_scheduler', current_schema());
END
$roles$;

GRANT erp_platform_organization TO erp_analytics_scheduler WITH INHERIT FALSE, SET TRUE;

CREATE FUNCTION analytics_claim_due(scheduled_at timestamptz)
RETURNS TABLE (id uuid, "tenantId" uuid, "companyId" uuid, "actorId" uuid, definition jsonb)
LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  UPDATE "AnalyticsRun" s
    SET status = 'failed', "finishedAt" = statement_timestamp(), "errorCode" = 'interrupted'
    WHERE s.status = 'running' AND s."createdAt" < statement_timestamp() - interval '1 hour';

  RETURN QUERY
  WITH due AS MATERIALIZED (
    SELECT r.id, r."tenantId", r."companyId", r."actorId", r.definition
    FROM "AnalyticsReport" r
    WHERE r."scheduleHour" <= extract(hour FROM scheduled_at AT TIME ZONE 'UTC')
      AND NOT EXISTS (SELECT 1 FROM "AnalyticsRun" s
        WHERE s."reportId" = r.id AND s."scheduledDay" = (scheduled_at AT TIME ZONE 'UTC')::date)
    ORDER BY r."scheduleHour", r.id
    LIMIT 25
  ), claimed AS (
    INSERT INTO "AnalyticsRun" AS inserted (id, "tenantId", "companyId", "reportId", "scheduledDay", definition)
    SELECT gen_random_uuid(), d."tenantId", d."companyId", d.id, (scheduled_at AT TIME ZONE 'UTC')::date, d.definition
    FROM due d
    ON CONFLICT DO NOTHING
    RETURNING inserted.id, inserted."reportId"
  )
  SELECT c.id, d."tenantId", d."companyId", d."actorId", d.definition
    FROM claimed c JOIN due d ON d.id = c."reportId";
END
$$;

CREATE FUNCTION analytics_settle_run(run_id uuid, report_result jsonb, error_code text)
RETURNS boolean LANGUAGE sql SECURITY DEFINER AS $$
  WITH settled AS (
    UPDATE "AnalyticsRun"
    SET status = (CASE WHEN report_result IS NULL THEN 'failed' ELSE 'complete' END)::"AnalyticsRunStatus",
      result = report_result, "finishedAt" = statement_timestamp(), "errorCode" = error_code
    WHERE id = run_id AND status = 'running'
      AND ((report_result IS NOT NULL AND error_code IS NULL)
        OR (report_result IS NULL AND error_code IN ('permissionOrScope', 'reportFailed')))
    RETURNING id
  )
  SELECT EXISTS (SELECT 1 FROM settled)
$$;

DO $path$
BEGIN
  EXECUTE format('ALTER FUNCTION analytics_claim_due(timestamptz) SET search_path TO pg_catalog, %I, pg_temp', current_schema());
  EXECUTE format('ALTER FUNCTION analytics_settle_run(uuid, jsonb, text) SET search_path TO pg_catalog, %I, pg_temp', current_schema());
END
$path$;

REVOKE ALL ON FUNCTION analytics_claim_due(timestamptz), analytics_settle_run(uuid, jsonb, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION analytics_claim_due(timestamptz), analytics_settle_run(uuid, jsonb, text) TO erp_analytics_scheduler;

COMMIT;
