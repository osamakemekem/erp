BEGIN;

-- CreateEnum
CREATE TYPE "AnalyticsRunStatus" AS ENUM ('running', 'complete', 'failed');

-- CreateTable
CREATE TABLE "AnalyticsReport" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "definition" JSONB NOT NULL,
    "pinned" BOOLEAN NOT NULL DEFAULT false,
    "scheduleHour" SMALLINT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AnalyticsReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AnalyticsRun" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "reportId" UUID NOT NULL,
    "scheduledDay" DATE NOT NULL,
    "status" "AnalyticsRunStatus" NOT NULL DEFAULT 'running',
    "definition" JSONB NOT NULL,
    "result" JSONB,
    "errorCode" VARCHAR(32),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMPTZ(3),

    CONSTRAINT "AnalyticsRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AnalyticsReport_scheduleHour_id_idx" ON "AnalyticsReport"("scheduleHour", "id");

-- CreateIndex
CREATE UNIQUE INDEX "AnalyticsReport_tenantId_companyId_id_key" ON "AnalyticsReport"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "AnalyticsReport_tenantId_companyId_actorId_name_key" ON "AnalyticsReport"("tenantId", "companyId", "actorId", "name");

-- CreateIndex
CREATE INDEX "AnalyticsRun_tenantId_companyId_reportId_createdAt_idx" ON "AnalyticsRun"("tenantId", "companyId", "reportId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "AnalyticsRun_reportId_scheduledDay_key" ON "AnalyticsRun"("reportId", "scheduledDay");

-- AddForeignKey
ALTER TABLE "AnalyticsReport" ADD CONSTRAINT "AnalyticsReport_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnalyticsRun" ADD CONSTRAINT "AnalyticsRun_tenantId_companyId_reportId_fkey" FOREIGN KEY ("tenantId", "companyId", "reportId") REFERENCES "AnalyticsReport"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "AnalyticsReport" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AnalyticsReport" FORCE ROW LEVEL SECURITY;
ALTER TABLE "AnalyticsRun" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AnalyticsRun" FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT,UPDATE ON "AnalyticsReport" TO erp_platform_organization;
GRANT SELECT ON "AnalyticsRun" TO erp_platform_organization;
CREATE POLICY analytics_owned_report ON "AnalyticsReport" TO erp_platform_organization
  USING ("actorId" = org_actor() AND "tenantId" = org_tenant() AND "companyId" = org_company()
    AND org_can("tenantId",'analytics.view',"companyId",NULL,true) AND org_feature_permitted("tenantId",'analytics'))
  WITH CHECK ("actorId" = org_actor() AND "tenantId" = org_tenant() AND "companyId" = org_company()
    AND org_can("tenantId",'analytics.view',"companyId",NULL,true) AND org_feature_permitted("tenantId",'analytics'));
CREATE POLICY analytics_owned_run ON "AnalyticsRun" FOR SELECT TO erp_platform_organization
  USING (EXISTS (SELECT 1 FROM "AnalyticsReport" a
    WHERE (a."tenantId",a."companyId",a.id) = ("AnalyticsRun"."tenantId","AnalyticsRun"."companyId","AnalyticsRun"."reportId")));
ALTER TABLE "AnalyticsReport" ADD CONSTRAINT analytics_schedule_range CHECK ("scheduleHour" BETWEEN 0 AND 23);
ALTER TABLE "AnalyticsRun" ADD CONSTRAINT analytics_run_result CHECK (
  (status = 'complete') = (result IS NOT NULL) AND (status = 'running') = ("finishedAt" IS NULL));

INSERT INTO "PlatformFeature" (code,name,"nameArabic",active)
VALUES ('analytics','Advanced reporting','التقارير المتقدمة',true) ON CONFLICT (code) DO NOTHING;

COMMIT;
