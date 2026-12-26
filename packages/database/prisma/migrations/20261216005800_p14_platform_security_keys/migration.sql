CREATE TYPE "PlatformKeyPurpose" AS ENUM ('enroll', 'sign_in');

ALTER TABLE "AuthIdentity" ADD COLUMN "platformKeysEnabledAt" TIMESTAMPTZ(3),
  ADD CONSTRAINT "AuthIdentity_platform_keys_realm" CHECK ("platformKeysEnabledAt" IS NULL OR "realm" = 'platform');

CREATE TABLE "PlatformSecurityKey" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "identityId" UUID NOT NULL REFERENCES "AuthIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "publicKey" BYTEA NOT NULL,
  "counter" BIGINT NOT NULL CHECK ("counter" BETWEEN 0 AND 4294967295),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "PlatformSecurityKey_identityId_idx" ON "PlatformSecurityKey"("identityId");

CREATE TABLE "PlatformKeyChallenge" (
  "hash" TEXT NOT NULL PRIMARY KEY,
  "identityId" UUID NOT NULL REFERENCES "AuthIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "sessionId" UUID REFERENCES "AuthSession"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "purpose" "PlatformKeyPurpose" NOT NULL,
  "challenge" TEXT NOT NULL,
  "passwordTag" TEXT NOT NULL,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "usedAt" TIMESTAMPTZ(3),
  CHECK (("purpose" = 'enroll') = ("sessionId" IS NOT NULL))
);
CREATE INDEX "PlatformKeyChallenge_identityId_idx" ON "PlatformKeyChallenge"("identityId");
CREATE INDEX "PlatformKeyChallenge_sessionId_idx" ON "PlatformKeyChallenge"("sessionId");
CREATE INDEX "PlatformKeyChallenge_expiresAt_idx" ON "PlatformKeyChallenge"("expiresAt");
