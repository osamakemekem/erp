BEGIN;

CREATE TABLE "PlatformBootstrapGrant" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "email" VARCHAR(254) NOT NULL,
  "caseReference" VARCHAR(64) NOT NULL,
  "tokenHash" CHAR(64) NOT NULL,
  "authorizedBy" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "consumedAt" TIMESTAMPTZ(3),
  "provisionedBy" TEXT,
  "identityId" UUID REFERENCES "AuthIdentity" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CHECK (("consumedAt" IS NULL) = ("identityId" IS NULL)),
  CHECK (("consumedAt" IS NULL) = ("provisionedBy" IS NULL))
);
CREATE UNIQUE INDEX "PlatformBootstrapGrant_tokenHash_key" ON "PlatformBootstrapGrant" ("tokenHash");
CREATE UNIQUE INDEX "PlatformBootstrapGrant_identityId_key" ON "PlatformBootstrapGrant" ("identityId");

CREATE FUNCTION platform_bootstrap_authorize(operator_email text, case_reference text, token_digest text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  approval_id uuid;
  approved_at timestamptz := clock_timestamp();
BEGIN
  IF operator_email IS NULL OR length(operator_email) > 254 OR operator_email <> lower(operator_email)
    OR operator_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    OR case_reference IS NULL OR case_reference !~ '^[A-Za-z0-9][A-Za-z0-9._-]{2,63}$'
    OR token_digest IS NULL OR token_digest !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Invalid platform bootstrap authorization' USING ERRCODE = '22023';
  END IF;

  INSERT INTO "PlatformBootstrapGrant" ("email", "caseReference", "tokenHash", "authorizedBy", "createdAt", "expiresAt")
    VALUES (operator_email, case_reference, token_digest, session_user, approved_at, approved_at + interval '1 hour')
    RETURNING "id" INTO approval_id;
  RETURN approval_id;
END
$$;

CREATE FUNCTION platform_bootstrap_consume(
  operator_email text, token_digest text, password_hash text, verification_digest text, mail_envelope text
)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  approval_id uuid;
  operator_id uuid;
  provisioned_at timestamptz;
BEGIN
  IF token_digest IS NULL OR token_digest !~ '^[0-9a-f]{64}$'
    OR password_hash IS NULL OR password_hash !~ '^scrypt-v1\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{86}$'
    OR verification_digest IS NULL OR verification_digest !~ '^[0-9a-f]{64}$'
    OR mail_envelope IS NULL OR mail_envelope !~ '^[A-Za-z0-9_-]{95}$' THEN
    RETURN false;
  END IF;

  SELECT g."id" INTO approval_id
  FROM "PlatformBootstrapGrant" g
  WHERE g."tokenHash" = token_digest AND g."email" = operator_email
    AND g."consumedAt" IS NULL AND g."expiresAt" > clock_timestamp() AND g."authorizedBy" <> session_user
  FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;

  provisioned_at := clock_timestamp();
  IF NOT EXISTS (SELECT 1 FROM "PlatformBootstrapGrant" g WHERE g."id" = approval_id AND g."expiresAt" > provisioned_at) THEN
    RETURN false;
  END IF;

  INSERT INTO "AuthIdentity" ("id", "realm", "email", "passwordHash")
    VALUES (gen_random_uuid(), 'platform', operator_email, password_hash)
    ON CONFLICT ("realm", "email") DO NOTHING
    RETURNING "id" INTO operator_id;
  IF NOT FOUND THEN RETURN false; END IF;

  INSERT INTO "AuthChallenge" ("hash", "identityId", "kind", "expiresAt")
    VALUES (verification_digest, operator_id, 'verify', provisioned_at + interval '1 hour');
  INSERT INTO "AuthMailCapture" ("challengeHash", "envelope") VALUES (verification_digest, mail_envelope);
  INSERT INTO "AuthMailDelivery" ("challengeHash") VALUES (verification_digest);
  UPDATE "PlatformBootstrapGrant"
    SET "identityId" = operator_id, "consumedAt" = provisioned_at, "provisionedBy" = session_user
    WHERE "id" = approval_id;
  RETURN true;
END
$$;

DO $permissions$
DECLARE ns text := current_schema();
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_platform_bootstrap_approver') THEN
    CREATE ROLE erp_platform_bootstrap_approver NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_platform_bootstrap_provisioner') THEN
    CREATE ROLE erp_platform_bootstrap_provisioner NOLOGIN;
  END IF;
  EXECUTE format('GRANT USAGE ON SCHEMA %I TO erp_platform_bootstrap_approver, erp_platform_bootstrap_provisioner', ns);
  EXECUTE format('ALTER FUNCTION platform_bootstrap_authorize(text, text, text) SET search_path TO pg_catalog, %I, pg_temp', ns);
  EXECUTE format('ALTER FUNCTION platform_bootstrap_consume(text, text, text, text, text) SET search_path TO pg_catalog, %I, pg_temp', ns);
END
$permissions$;

REVOKE ALL ON "PlatformBootstrapGrant" FROM PUBLIC, erp_platform_bootstrap_approver, erp_platform_bootstrap_provisioner;
REVOKE ALL ON FUNCTION platform_bootstrap_authorize(text, text, text), platform_bootstrap_consume(text, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform_bootstrap_authorize(text, text, text) TO erp_platform_bootstrap_approver;
GRANT EXECUTE ON FUNCTION platform_bootstrap_consume(text, text, text, text, text) TO erp_platform_bootstrap_provisioner;

COMMIT;
