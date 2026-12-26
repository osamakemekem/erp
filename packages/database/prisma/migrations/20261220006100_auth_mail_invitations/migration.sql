BEGIN;

ALTER TABLE "AuthMailDelivery"
  ALTER COLUMN "challengeHash" DROP NOT NULL,
  ADD COLUMN "invitationId" UUID REFERENCES "OrgInvitation" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "AuthMailDelivery_one_source_check" CHECK (num_nonnulls("challengeHash", "invitationId") = 1);
CREATE UNIQUE INDEX "AuthMailDelivery_invitationId_key" ON "AuthMailDelivery" ("invitationId");

-- Insert after the tenant's invitation write passes its existing RLS policy.
CREATE FUNCTION auth_mail_queue_invitation()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  INSERT INTO "AuthMailDelivery" ("invitationId") VALUES (NEW."id");
  RETURN NEW;
END
$$;

-- Only the claim and settlement functions read this view. Keep eligibility in one place.
CREATE VIEW auth_mail_delivery_source AS
SELECT d."id", c."hash" AS "tokenHash", m."envelope", a."email"::text AS recipient,
  a."realm"::text AS realm, c."kind"::text AS kind, c."expiresAt", c."usedAt" IS NULL AS eligible
FROM "AuthMailDelivery" d
JOIN "AuthMailCapture" m ON m."challengeHash" = d."challengeHash"
JOIN "AuthChallenge" c ON c."hash" = m."challengeHash"
JOIN "AuthIdentity" a ON a."id" = c."identityId"
UNION ALL
SELECT d."id", i."hash"::text, i."capture", i."email"::text, 'company', 'invitation', i."expiresAt",
  i."acceptedAt" IS NULL AND i."revokedAt" IS NULL AND i."capture" <> ''
    AND EXISTS (
      SELECT 1
      FROM "OrgTenant" t
      JOIN "OrgMembership" issuer ON issuer."tenantId" = t."id" AND issuer."actorId" = i."inviterId"
      WHERE t."id" = i."tenantId" AND t."platformStatus" = 'active'
        AND issuer."owner" AND issuer."revokedAt" IS NULL
    )
FROM "AuthMailDelivery" d
JOIN "OrgInvitation" i ON i."id" = d."invitationId";

CREATE OR REPLACE FUNCTION auth_mail_claim()
RETURNS TABLE (
  id uuid, "leaseToken" uuid, "leaseUntil" timestamptz, "challengeHash" text, envelope text,
  recipient text, realm text, kind text, "expiresAt" timestamptz
)
LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  claim_time timestamptz := clock_timestamp();
BEGIN
  WITH inactive AS (
    SELECT d."id", (s."id" IS NULL OR NOT s.eligible OR s."expiresAt" <= claim_time) AS stale
    FROM "AuthMailDelivery" d LEFT JOIN auth_mail_delivery_source s ON s."id" = d."id"
    WHERE d."status" = 'pending' AND (d."leaseUntil" IS NULL OR d."leaseUntil" <= claim_time)
      AND (d."attempts" >= 5 OR s."id" IS NULL OR NOT s.eligible OR s."expiresAt" <= claim_time)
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
      AND s.eligible AND s."expiresAt" > claim_time
    ORDER BY d."nextAttemptAt", d."id" LIMIT 1 FOR UPDATE OF d SKIP LOCKED
  ), leased AS (
    UPDATE "AuthMailDelivery" d
    SET "attempts" = d."attempts" + 1, "leaseToken" = gen_random_uuid(),
      "leaseUntil" = least(claim_time + interval '90 seconds', next."expiresAt"), "updatedAt" = claim_time
    FROM next WHERE d."id" = next."id"
    RETURNING d."id", d."leaseToken", d."leaseUntil"
  )
  SELECT l."id", l."leaseToken", l."leaseUntil", next."tokenHash", next."envelope",
    next.recipient, next.realm, next.kind, next."expiresAt"
  FROM leased l JOIN next ON next."id" = l."id";
END
$$;

CREATE OR REPLACE FUNCTION auth_mail_settle(delivery_id uuid, lease_token uuid, outcome text)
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
      WHEN NOT EXISTS (
        SELECT 1 FROM auth_mail_delivery_source s
        WHERE s."id" = d."id" AND s.eligible AND s."expiresAt" > settle_time
      ) THEN 'cancelled'
      WHEN outcome = 'failed' OR d."attempts" >= 5 THEN 'failed'
      ELSE 'pending'
    END)::"AuthMailDeliveryStatus",
    "nextAttemptAt" = CASE WHEN outcome = 'retry'
      THEN settle_time + make_interval(secs => 15 * (1 << (d."attempts" - 1))) ELSE d."nextAttemptAt" END,
    "leaseToken" = NULL, "leaseUntil" = NULL, "updatedAt" = settle_time
  WHERE d."id" = delivery_id AND d."status" = 'pending' AND d."leaseToken" = lease_token
    AND d."leaseUntil" > settle_time;
  RETURN FOUND;
END
$$;

DO $permissions$
DECLARE ns text := current_schema();
BEGIN
  EXECUTE format('ALTER FUNCTION auth_mail_queue_invitation() SET search_path TO pg_catalog, %I, pg_temp', ns);
  EXECUTE format('ALTER FUNCTION auth_mail_claim() SET search_path TO pg_catalog, %I, pg_temp', ns);
  EXECUTE format('ALTER FUNCTION auth_mail_settle(uuid, uuid, text) SET search_path TO pg_catalog, %I, pg_temp', ns);
END
$permissions$;

REVOKE ALL ON auth_mail_delivery_source FROM PUBLIC, erp_platform_auth_mail, erp_platform_organization;
REVOKE ALL ON FUNCTION auth_mail_queue_invitation() FROM PUBLIC, erp_platform_auth_mail, erp_platform_organization;
CREATE TRIGGER auth_mail_invitation_insert
AFTER INSERT ON "OrgInvitation"
FOR EACH ROW EXECUTE FUNCTION auth_mail_queue_invitation();

COMMIT;
