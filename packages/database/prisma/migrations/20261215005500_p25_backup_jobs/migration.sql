BEGIN;

-- CreateEnum
CREATE TYPE "PlatformBackupKind" AS ENUM ('backup', 'restore');

-- CreateEnum
CREATE TYPE "PlatformBackupStatus" AS ENUM ('queued', 'running', 'complete', 'failed');

-- CreateTable
CREATE TABLE "PlatformBackupJob" (
    "id" UUID NOT NULL,
    "kind" "PlatformBackupKind" NOT NULL,
    "status" "PlatformBackupStatus" NOT NULL DEFAULT 'queued',
    "scheduledDay" DATE,
    "requestedById" UUID,
    "sourceId" UUID,
    "objectKey" VARCHAR(512),
    "sha256" CHAR(64),
    "bytes" BIGINT,
    "manifest" JSONB,
    "errorCode" VARCHAR(32),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMPTZ(3),
    "capturedAt" TIMESTAMPTZ(3),
    "finishedAt" TIMESTAMPTZ(3),
    "expiresAt" TIMESTAMPTZ(3),
    "purgedAt" TIMESTAMPTZ(3),
    "durationMs" INTEGER,
    "recoveryAgeMs" BIGINT,

    CONSTRAINT "PlatformBackupJob_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PlatformBackupJob_scheduledDay_key" ON "PlatformBackupJob"("scheduledDay");

-- CreateIndex
CREATE INDEX "PlatformBackupJob_status_createdAt_idx" ON "PlatformBackupJob"("status", "createdAt");

-- CreateIndex
CREATE INDEX "PlatformBackupJob_kind_finishedAt_idx" ON "PlatformBackupJob"("kind", "finishedAt");

-- CreateIndex
CREATE INDEX "PlatformBackupJob_sourceId_idx" ON "PlatformBackupJob"("sourceId");

-- AddForeignKey
ALTER TABLE "PlatformBackupJob" ADD CONSTRAINT "PlatformBackupJob_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "PlatformBackupJob"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PlatformBackupJob" ADD CONSTRAINT backup_job_source CHECK (
  ("kind" = 'restore') = ("sourceId" IS NOT NULL)
  AND ("scheduledDay" IS NULL OR ("kind" = 'backup' AND "requestedById" IS NULL))
  AND ("kind" <> 'restore' OR "requestedById" IS NOT NULL)
);
ALTER TABLE "PlatformBackupJob" ADD CONSTRAINT backup_job_values CHECK (
  ("bytes" IS NULL OR "bytes" > 0) AND ("durationMs" IS NULL OR "durationMs" >= 0)
  AND ("recoveryAgeMs" IS NULL OR "recoveryAgeMs" >= 0)
  AND ("sha256" IS NULL OR "sha256" ~ '^[0-9a-f]{64}$')
  AND ("purgedAt" IS NULL OR ("kind" = 'backup' AND status = 'complete'))
  AND (status <> 'complete' OR (
    "startedAt" IS NOT NULL AND "finishedAt" IS NOT NULL AND "durationMs" IS NOT NULL AND "manifest" IS NOT NULL
    AND CASE WHEN "kind" = 'backup' THEN "objectKey" IS NOT NULL AND "sha256" IS NOT NULL
      AND "capturedAt" IS NOT NULL AND "expiresAt" IS NOT NULL AND "bytes" IS NOT NULL ELSE "recoveryAgeMs" IS NOT NULL END
  ))
);
CREATE UNIQUE INDEX backup_job_single_active ON "PlatformBackupJob" (kind) WHERE status IN ('queued','running');

ALTER TABLE "PlatformBackupJob" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PlatformBackupJob" FORCE ROW LEVEL SECURITY;
GRANT SELECT ON "PlatformBackupJob" TO erp_platform_operator;
GRANT INSERT ("id","kind","requestedById","sourceId") ON "PlatformBackupJob" TO erp_platform_operator;
CREATE POLICY backup_operator_read ON "PlatformBackupJob" FOR SELECT TO erp_platform_operator USING (true);
CREATE POLICY backup_operator_request ON "PlatformBackupJob" FOR INSERT TO erp_platform_operator
  WITH CHECK ("requestedById" IS NOT NULL AND status = 'queued' AND "scheduledDay" IS NULL);

COMMIT;
