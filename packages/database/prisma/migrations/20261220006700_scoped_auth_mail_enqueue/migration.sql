BEGIN;

GRANT INSERT ("createdAt") ON "AuthMailCapture" TO erp_platform_api;
REVOKE INSERT ("challengeHash") ON "AuthMailDelivery" FROM erp_platform_api;

CREATE FUNCTION auth_mail_enqueue_challenge(challenge_digest text)
RETURNS boolean LANGUAGE sql SECURITY DEFINER AS $$
  WITH queued AS (
    INSERT INTO "AuthMailDelivery" ("challengeHash")
    SELECT m."challengeHash"
    FROM "AuthMailCapture" m JOIN "AuthChallenge" c ON c."hash" = m."challengeHash"
    WHERE m."challengeHash" = challenge_digest AND c."usedAt" IS NULL AND c."expiresAt" > clock_timestamp()
    ON CONFLICT ("challengeHash") DO NOTHING
    RETURNING "id"
  )
  SELECT EXISTS (SELECT 1 FROM queued)
$$;

DO $path$
BEGIN
  EXECUTE format('ALTER FUNCTION auth_mail_enqueue_challenge(text) SET search_path TO pg_catalog, %I, pg_temp', current_schema());
END
$path$;

REVOKE ALL ON FUNCTION auth_mail_enqueue_challenge(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth_mail_enqueue_challenge(text) TO erp_platform_api;

COMMIT;
