BEGIN;

DO $role$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_platform_api') THEN
    CREATE ROLE erp_platform_api NOLOGIN NOBYPASSRLS;
  END IF;
  EXECUTE format('GRANT USAGE ON SCHEMA %I TO erp_platform_api', current_schema());
END
$role$;

GRANT erp_platform_organization, erp_platform_operator TO erp_platform_api WITH INHERIT FALSE, SET TRUE;

GRANT SELECT, INSERT ON "AuthIdentity", "AuthSession", "AuthRefresh", "AuthChallenge",
  "PlatformSecurityKey", "PlatformKeyChallenge", "PlatformRecoveryCode", "PlatformRecovery",
  "PlatformRecoveryApproval" TO erp_platform_api;
GRANT UPDATE ("passwordHash", "verifiedAt", "platformKeysEnabledAt") ON "AuthIdentity" TO erp_platform_api;
GRANT UPDATE ("revokedAt") ON "AuthSession" TO erp_platform_api;
GRANT UPDATE ("usedAt") ON "AuthRefresh", "AuthChallenge", "PlatformKeyChallenge", "PlatformRecoveryCode" TO erp_platform_api;
GRANT UPDATE ("counter", "revokedAt", "recoveryId") ON "PlatformSecurityKey" TO erp_platform_api;
GRANT UPDATE ("approvedAt", "completedAt") ON "PlatformRecovery" TO erp_platform_api;
GRANT INSERT ("challengeHash", "envelope"), SELECT ("challengeHash") ON "AuthMailCapture" TO erp_platform_api;
GRANT INSERT ("challengeHash"), SELECT ("id", "challengeHash", "firstClaimedAt") ON "AuthMailDelivery" TO erp_platform_api;
GRANT SELECT ("id", "identityId", "consumedAt") ON "PlatformBootstrapGrant" TO erp_platform_api;

CREATE FUNCTION auth_public_signup_available()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT EXISTS (SELECT 1 FROM "PlatformConfig" WHERE id = 1 AND "onboardingEnabled")
    AND EXISTS (SELECT 1 FROM billing_price_catalog())
$$;

DO $path$
BEGIN
  EXECUTE format('ALTER FUNCTION auth_public_signup_available() SET search_path TO pg_catalog, %I, pg_temp', current_schema());
END
$path$;

REVOKE ALL ON FUNCTION auth_public_signup_available() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth_public_signup_available(), billing_price_catalog() TO erp_platform_api;

COMMIT;
