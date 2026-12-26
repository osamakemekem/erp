ALTER TYPE "PlatformKeyPurpose" ADD VALUE 'recover';

CREATE TABLE "PlatformRecoveryCode" (
  "hash" TEXT NOT NULL PRIMARY KEY,
  "identityId" UUID NOT NULL REFERENCES "AuthIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "usedAt" TIMESTAMPTZ(3)
);
CREATE INDEX "PlatformRecoveryCode_identityId_idx" ON "PlatformRecoveryCode"("identityId");

CREATE TABLE "PlatformRecovery" (
  "id" UUID NOT NULL PRIMARY KEY,
  "identityId" UUID NOT NULL REFERENCES "AuthIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "ticketHash" TEXT NOT NULL,
  "passwordTag" TEXT NOT NULL,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "approvedAt" TIMESTAMPTZ(3),
  "completedAt" TIMESTAMPTZ(3),
  CHECK ("completedAt" IS NULL OR ("approvedAt" IS NOT NULL AND "completedAt" >= "approvedAt"))
);
CREATE UNIQUE INDEX "PlatformRecovery_ticketHash_key" ON "PlatformRecovery"("ticketHash");
CREATE INDEX "PlatformRecovery_identityId_expiresAt_idx" ON "PlatformRecovery"("identityId", "expiresAt");

CREATE TABLE "PlatformRecoveryApproval" (
  "recoveryId" UUID NOT NULL REFERENCES "PlatformRecovery"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "approverId" UUID NOT NULL REFERENCES "AuthIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "caseReference" VARCHAR(64) NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("recoveryId", "approverId")
);
CREATE INDEX "PlatformRecoveryApproval_approverId_idx" ON "PlatformRecoveryApproval"("approverId");

ALTER TABLE "PlatformKeyChallenge"
  ADD COLUMN "recoveryId" UUID REFERENCES "PlatformRecovery"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "PlatformKeyChallenge_recovery_scope" CHECK (("purpose"::text = 'recover') = ("recoveryId" IS NOT NULL));
CREATE INDEX "PlatformKeyChallenge_recoveryId_idx" ON "PlatformKeyChallenge"("recoveryId");

ALTER TABLE "PlatformSecurityKey"
  ADD COLUMN "recoveryId" UUID REFERENCES "PlatformRecovery"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD COLUMN "revokedAt" TIMESTAMPTZ(3);
CREATE INDEX "PlatformSecurityKey_recoveryId_idx" ON "PlatformSecurityKey"("recoveryId");
