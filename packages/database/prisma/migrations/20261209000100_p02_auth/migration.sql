BEGIN;

-- CreateEnum
CREATE TYPE "AuthRealm" AS ENUM ('company', 'platform');
CREATE TYPE "AuthChallengeKind" AS ENUM ('verify', 'reset');

CREATE TABLE "AuthIdentity" (
    "id" UUID NOT NULL,
    "realm" "AuthRealm" NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "verifiedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AuthIdentity_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AuthSession" (
    "id" UUID NOT NULL,
    "identityId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "revokedAt" TIMESTAMPTZ(3),
    CONSTRAINT "AuthSession_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "AuthSession_identityId_fkey" FOREIGN KEY ("identityId") REFERENCES "AuthIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "AuthRefresh" (
    "hash" TEXT NOT NULL,
    "sessionId" UUID NOT NULL,
    "usedAt" TIMESTAMPTZ(3),
    CONSTRAINT "AuthRefresh_pkey" PRIMARY KEY ("hash"),
    CONSTRAINT "AuthRefresh_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "AuthSession"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "AuthChallenge" (
    "hash" TEXT NOT NULL,
    "identityId" UUID NOT NULL,
    "kind" "AuthChallengeKind" NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "usedAt" TIMESTAMPTZ(3),
    CONSTRAINT "AuthChallenge_pkey" PRIMARY KEY ("hash"),
    CONSTRAINT "AuthChallenge_identityId_fkey" FOREIGN KEY ("identityId") REFERENCES "AuthIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "AuthMailCapture" (
    "challengeHash" TEXT NOT NULL,
    "envelope" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AuthMailCapture_pkey" PRIMARY KEY ("challengeHash"),
    CONSTRAINT "AuthMailCapture_challengeHash_fkey" FOREIGN KEY ("challengeHash") REFERENCES "AuthChallenge"("hash") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "AuthIdentity_realm_email_key" ON "AuthIdentity"("realm", "email");
CREATE INDEX "AuthSession_identityId_revokedAt_idx" ON "AuthSession"("identityId", "revokedAt");
CREATE INDEX "AuthSession_expiresAt_idx" ON "AuthSession"("expiresAt");
CREATE INDEX "AuthRefresh_sessionId_idx" ON "AuthRefresh"("sessionId");
CREATE INDEX "AuthChallenge_identityId_kind_usedAt_idx" ON "AuthChallenge"("identityId", "kind", "usedAt");
CREATE INDEX "AuthChallenge_expiresAt_idx" ON "AuthChallenge"("expiresAt");

COMMIT;
