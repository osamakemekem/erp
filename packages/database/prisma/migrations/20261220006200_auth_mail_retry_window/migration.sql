BEGIN;

ALTER TABLE "AuthMailDelivery" ADD COLUMN "firstClaimedAt" TIMESTAMPTZ(3);

CREATE OR REPLACE FUNCTION auth_mail_claim()
RETURNS TABLE (
  id uuid, "leaseToken" uuid, "leaseUntil" timestamptz, "challengeHash" text, envelope text,
  recipient text, realm text, kind text, "expiresAt" timestamptz
)
LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  claim_time timestamptz := clock_timestamp();
  -- The transport's minimum deduplication window is 24 hours.
  retry_window interval := interval '23 hours';
BEGIN
  WITH inactive AS (
    SELECT d."id", (s."id" IS NULL OR NOT s.eligible OR s."expiresAt" <= claim_time) AS stale
    FROM "AuthMailDelivery" d LEFT JOIN auth_mail_delivery_source s ON s."id" = d."id"
    WHERE d."status" = 'pending' AND (d."leaseUntil" IS NULL OR d."leaseUntil" <= claim_time)
      AND (d."attempts" >= 5 OR s."id" IS NULL OR NOT s.eligible OR s."expiresAt" <= claim_time
        OR (d."attempts" > 0 AND (d."firstClaimedAt" IS NULL OR d."firstClaimedAt" + retry_window <= claim_time)))
    ORDER BY d."nextAttemptAt", d."id" LIMIT 100 FOR UPDATE OF d SKIP LOCKED
  )
  UPDATE "AuthMailDelivery" d
  SET "status" = CASE WHEN inactive.stale THEN 'cancelled' ELSE 'failed' END::"AuthMailDeliveryStatus",
    "leaseToken" = NULL, "leaseUntil" = NULL, "updatedAt" = claim_time
  FROM inactive WHERE d."id" = inactive."id";

  RETURN QUERY
  WITH next AS (
    SELECT s.*
    FROM "AuthMailDelivery" d JOIN auth_mail_delivery_source s ON s."id" = d."id"
    WHERE d."status" = 'pending' AND d."attempts" < 5 AND d."nextAttemptAt" <= claim_time
      AND (d."leaseUntil" IS NULL OR d."leaseUntil" <= claim_time)
      AND (d."attempts" = 0 OR d."firstClaimedAt" + retry_window > claim_time)
      AND s.eligible AND s."expiresAt" > claim_time
    ORDER BY d."nextAttemptAt", d."id" LIMIT 1 FOR UPDATE OF d SKIP LOCKED
  ), leased AS (
    UPDATE "AuthMailDelivery" d
    SET "attempts" = d."attempts" + 1, "leaseToken" = gen_random_uuid(),
      "firstClaimedAt" = coalesce(d."firstClaimedAt", claim_time),
      "leaseUntil" = least(claim_time + interval '90 seconds', next."expiresAt",
        coalesce(d."firstClaimedAt", claim_time) + retry_window), "updatedAt" = claim_time
    FROM next WHERE d."id" = next."id"
    RETURNING d."id", d."leaseToken", d."leaseUntil"
  )
  SELECT l."id", l."leaseToken", l."leaseUntil", next."tokenHash", next."envelope",
    next.recipient, next.realm, next.kind, next."expiresAt"
  FROM leased l JOIN next ON next."id" = l."id";
END
$$;

DO $path$
BEGIN
  EXECUTE format('ALTER FUNCTION auth_mail_claim() SET search_path TO pg_catalog, %I, pg_temp', current_schema());
END
$path$;

COMMIT;
