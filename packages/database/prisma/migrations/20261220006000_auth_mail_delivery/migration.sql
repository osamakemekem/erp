BEGIN;

CREATE TYPE "AuthMailDeliveryStatus" AS ENUM ('pending', 'accepted', 'failed', 'cancelled');
CREATE TABLE "AuthMailDelivery" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "challengeHash" TEXT NOT NULL REFERENCES "AuthMailCapture" ("challengeHash") ON DELETE RESTRICT ON UPDATE CASCADE,
  "status" "AuthMailDeliveryStatus" NOT NULL DEFAULT 'pending',
  "attempts" INTEGER NOT NULL DEFAULT 0 CHECK ("attempts" BETWEEN 0 AND 5),
  "nextAttemptAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "leaseToken" UUID,
  "leaseUntil" TIMESTAMPTZ(3),
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (("leaseToken" IS NULL) = ("leaseUntil" IS NULL)),
  CHECK ("status" = 'pending' OR "leaseToken" IS NULL)
);
CREATE UNIQUE INDEX "AuthMailDelivery_challengeHash_key" ON "AuthMailDelivery" ("challengeHash");
CREATE INDEX "AuthMailDelivery_status_nextAttemptAt_id_idx" ON "AuthMailDelivery" ("status", "nextAttemptAt", "id");

CREATE FUNCTION auth_mail_claim()
RETURNS TABLE (
  id uuid, "leaseToken" uuid, "leaseUntil" timestamptz, "challengeHash" text, envelope text,
  recipient text, realm text, kind text, "expiresAt" timestamptz
)
LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  claim_time timestamptz := clock_timestamp();
BEGIN
  -- Sweep abandoned and inactive work in bounded batches without interfering with live leases.
  WITH inactive AS (
    SELECT d."id", (c."usedAt" IS NOT NULL OR c."expiresAt" <= claim_time) AS stale
    FROM "AuthMailDelivery" d JOIN "AuthChallenge" c ON c."hash" = d."challengeHash"
    WHERE d."status" = 'pending' AND (d."leaseUntil" IS NULL OR d."leaseUntil" <= claim_time)
      AND (d."attempts" >= 5 OR c."usedAt" IS NOT NULL OR c."expiresAt" <= claim_time)
    ORDER BY d."nextAttemptAt", d."id" LIMIT 100 FOR UPDATE OF d SKIP LOCKED
  )
  UPDATE "AuthMailDelivery" d
  SET "status" = CASE WHEN inactive.stale THEN 'cancelled' ELSE 'failed' END::"AuthMailDeliveryStatus",
    "leaseToken" = NULL, "leaseUntil" = NULL, "updatedAt" = claim_time
  FROM inactive WHERE d."id" = inactive."id";

  RETURN QUERY
  WITH next AS (
    SELECT d."id"
    FROM "AuthMailDelivery" d JOIN "AuthChallenge" c ON c."hash" = d."challengeHash"
    WHERE d."status" = 'pending' AND d."attempts" < 5 AND d."nextAttemptAt" <= claim_time
      AND (d."leaseUntil" IS NULL OR d."leaseUntil" <= claim_time)
      AND c."usedAt" IS NULL AND c."expiresAt" > claim_time
    ORDER BY d."nextAttemptAt", d."id" LIMIT 1 FOR UPDATE OF d SKIP LOCKED
  ), leased AS (
    UPDATE "AuthMailDelivery" d
    SET "attempts" = d."attempts" + 1, "leaseToken" = gen_random_uuid(),
      "leaseUntil" = least(claim_time + interval '90 seconds', c."expiresAt"), "updatedAt" = claim_time
    FROM next, "AuthChallenge" c
    WHERE d."id" = next."id" AND c."hash" = d."challengeHash"
    RETURNING d."id", d."leaseToken", d."leaseUntil", d."challengeHash"
  )
  SELECT l."id", l."leaseToken", l."leaseUntil", l."challengeHash", m."envelope", a."email",
    a."realm"::text, c."kind"::text, c."expiresAt"
  FROM leased l JOIN "AuthMailCapture" m ON m."challengeHash" = l."challengeHash"
    JOIN "AuthChallenge" c ON c."hash" = l."challengeHash"
    JOIN "AuthIdentity" a ON a."id" = c."identityId";
END
$$;

CREATE FUNCTION auth_mail_settle(delivery_id uuid, lease_token uuid, outcome text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  settle_time timestamptz := clock_timestamp();
BEGIN
  IF outcome IS NULL OR outcome NOT IN ('accepted', 'retry', 'failed') THEN
    RAISE EXCEPTION 'Invalid mail delivery outcome' USING ERRCODE = '22023';
  END IF;

  UPDATE "AuthMailDelivery" d
  SET "status" = (CASE
      WHEN outcome = 'accepted' THEN 'accepted'
      WHEN c."usedAt" IS NOT NULL OR c."expiresAt" <= settle_time THEN 'cancelled'
      WHEN outcome = 'failed' OR d."attempts" >= 5 THEN 'failed'
      ELSE 'pending'
    END)::"AuthMailDeliveryStatus",
    "nextAttemptAt" = CASE WHEN outcome = 'retry'
      THEN settle_time + make_interval(secs => 15 * (1 << (d."attempts" - 1))) ELSE d."nextAttemptAt" END,
    "leaseToken" = NULL, "leaseUntil" = NULL, "updatedAt" = settle_time
  FROM "AuthChallenge" c
  WHERE d."id" = delivery_id AND d."status" = 'pending' AND d."leaseToken" = lease_token
    AND d."leaseUntil" > settle_time AND c."hash" = d."challengeHash";
  RETURN FOUND;
END
$$;

DO $permissions$
DECLARE ns text := current_schema();
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_platform_auth_mail') THEN
    CREATE ROLE erp_platform_auth_mail NOLOGIN;
  END IF;
  EXECUTE format('GRANT USAGE ON SCHEMA %I TO erp_platform_auth_mail', ns);
  EXECUTE format('ALTER FUNCTION auth_mail_claim() SET search_path TO pg_catalog, %I, pg_temp', ns);
  EXECUTE format('ALTER FUNCTION auth_mail_settle(uuid, uuid, text) SET search_path TO pg_catalog, %I, pg_temp', ns);
END
$permissions$;

REVOKE ALL ON "AuthMailDelivery" FROM PUBLIC, erp_platform_auth_mail;
REVOKE ALL ON FUNCTION auth_mail_claim(), auth_mail_settle(uuid, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth_mail_claim(), auth_mail_settle(uuid, uuid, text) TO erp_platform_auth_mail;

COMMIT;
