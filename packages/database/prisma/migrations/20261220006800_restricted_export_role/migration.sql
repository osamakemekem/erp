BEGIN;

DO $role$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_platform_export') THEN
    CREATE ROLE erp_platform_export NOLOGIN NOBYPASSRLS;
  END IF;
  EXECUTE format('GRANT USAGE ON SCHEMA %I TO erp_platform_export', current_schema());
END
$role$;

GRANT erp_platform_organization TO erp_platform_export WITH INHERIT FALSE, SET TRUE;
GRANT SELECT ("id", "identityId", "expiresAt", "revokedAt") ON "AuthSession" TO erp_platform_export;
GRANT SELECT ("id", "realm", "verifiedAt") ON "AuthIdentity" TO erp_platform_export;

COMMIT;
