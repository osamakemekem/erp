BEGIN;

-- CreateEnum
CREATE TYPE "CrmLeadStatus" AS ENUM ('new', 'qualified', 'disqualified', 'converted');

-- CreateEnum
CREATE TYPE "CrmStageOutcome" AS ENUM ('open', 'won', 'lost');

-- CreateEnum
CREATE TYPE "CrmActivityKind" AS ENUM ('call', 'meeting', 'task', 'note');

-- CreateTable
CREATE TABLE "CrmSource" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "code" VARCHAR(32) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "CrmSource_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CrmSegment" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "code" VARCHAR(32) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "CrmSegment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CrmPipeline" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "code" VARCHAR(32) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "CrmPipeline_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CrmStage" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "pipelineId" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "position" INTEGER NOT NULL,
    "probability" DECIMAL(7,4) NOT NULL,
    "outcome" "CrmStageOutcome" NOT NULL,

    CONSTRAINT "CrmStage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CrmLead" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "assignedToId" UUID NOT NULL,
    "sourceId" UUID,
    "contactId" UUID,
    "name" VARCHAR(160) NOT NULL,
    "companyName" VARCHAR(160),
    "email" VARCHAR(254),
    "phone" VARCHAR(32),
    "taxNumber" VARCHAR(64),
    "status" "CrmLeadStatus" NOT NULL DEFAULT 'new',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "convertedAt" TIMESTAMPTZ(3),

    CONSTRAINT "CrmLead_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CrmLeadSegment" (
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "leadId" UUID NOT NULL,
    "segmentId" UUID NOT NULL,

    CONSTRAINT "CrmLeadSegment_pkey" PRIMARY KEY ("tenantId","companyId","leadId","segmentId")
);

-- CreateTable
CREATE TABLE "CrmOpportunity" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "assignedToId" UUID NOT NULL,
    "leadId" UUID,
    "contactId" UUID,
    "pipelineId" UUID NOT NULL,
    "stageId" UUID NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "expectedAmount" DECIMAL(20,4) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "expectedClose" DATE NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CrmOpportunity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CrmActivity" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "leadId" UUID,
    "opportunityId" UUID,
    "assignedToId" UUID NOT NULL,
    "createdById" UUID NOT NULL,
    "completedById" UUID,
    "kind" "CrmActivityKind" NOT NULL,
    "subject" VARCHAR(160) NOT NULL,
    "body" VARCHAR(2000),
    "dueAt" TIMESTAMPTZ(3),
    "remindAt" TIMESTAMPTZ(3),
    "completedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CrmActivity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CrmEvent" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "leadId" UUID,
    "opportunityId" UUID,
    "actorId" UUID NOT NULL,
    "event" VARCHAR(40) NOT NULL,
    "detail" VARCHAR(160),
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CrmEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CrmQuoteConversion" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "opportunityId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "quoteId" UUID,
    "postingXid" VARCHAR(24),
    "idempotencyKey" UUID NOT NULL,
    "fingerprint" CHAR(64) NOT NULL,

    CONSTRAINT "CrmQuoteConversion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CrmSource_tenantId_companyId_id_key" ON "CrmSource"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "CrmSource_tenantId_companyId_code_key" ON "CrmSource"("tenantId", "companyId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "CrmSegment_tenantId_companyId_id_key" ON "CrmSegment"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "CrmSegment_tenantId_companyId_code_key" ON "CrmSegment"("tenantId", "companyId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "CrmPipeline_tenantId_companyId_id_key" ON "CrmPipeline"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "CrmPipeline_tenantId_companyId_code_key" ON "CrmPipeline"("tenantId", "companyId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "CrmStage_tenantId_companyId_pipelineId_id_key" ON "CrmStage"("tenantId", "companyId", "pipelineId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "CrmStage_tenantId_companyId_pipelineId_position_key" ON "CrmStage"("tenantId", "companyId", "pipelineId", "position");

-- CreateIndex
CREATE INDEX "CrmLead_tenantId_companyId_branchId_status_createdAt_idx" ON "CrmLead"("tenantId", "companyId", "branchId", "status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "CrmLead_tenantId_companyId_id_key" ON "CrmLead"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "crm_lead_scoped_branch_key" ON "CrmLead"("tenantId", "companyId", "branchId", "id");

-- CreateIndex
CREATE INDEX "CrmLeadSegment_tenantId_companyId_segmentId_idx" ON "CrmLeadSegment"("tenantId", "companyId", "segmentId");

-- CreateIndex
CREATE INDEX "CrmOpportunity_tenantId_companyId_branchId_expectedClose_idx" ON "CrmOpportunity"("tenantId", "companyId", "branchId", "expectedClose");

-- CreateIndex
CREATE UNIQUE INDEX "CrmOpportunity_tenantId_companyId_id_key" ON "CrmOpportunity"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "crm_opportunity_scoped_branch_key" ON "CrmOpportunity"("tenantId", "companyId", "branchId", "id");

-- CreateIndex
CREATE INDEX "CrmActivity_tenantId_companyId_assignedToId_completedAt_rem_idx" ON "CrmActivity"("tenantId", "companyId", "assignedToId", "completedAt", "remindAt");

-- CreateIndex
CREATE UNIQUE INDEX "CrmActivity_tenantId_companyId_id_key" ON "CrmActivity"("tenantId", "companyId", "id");

-- CreateIndex
CREATE INDEX "CrmEvent_tenantId_companyId_leadId_at_idx" ON "CrmEvent"("tenantId", "companyId", "leadId", "at");

-- CreateIndex
CREATE INDEX "CrmEvent_tenantId_companyId_opportunityId_at_idx" ON "CrmEvent"("tenantId", "companyId", "opportunityId", "at");

-- CreateIndex
CREATE UNIQUE INDEX "crm_one_opportunity_quote_key" ON "CrmQuoteConversion"("tenantId", "companyId", "branchId", "opportunityId");

-- CreateIndex
CREATE UNIQUE INDEX "CrmQuoteConversion_tenantId_companyId_idempotencyKey_key" ON "CrmQuoteConversion"("tenantId", "companyId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "CrmQuoteConversion_tenantId_companyId_quoteId_key" ON "CrmQuoteConversion"("tenantId", "companyId", "quoteId");

-- AddForeignKey
ALTER TABLE "CrmSource" ADD CONSTRAINT "CrmSource_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmSegment" ADD CONSTRAINT "CrmSegment_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmPipeline" ADD CONSTRAINT "CrmPipeline_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmStage" ADD CONSTRAINT "CrmStage_tenantId_companyId_pipelineId_fkey" FOREIGN KEY ("tenantId", "companyId", "pipelineId") REFERENCES "CrmPipeline"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmLead" ADD CONSTRAINT "CrmLead_tenantId_companyId_branchId_fkey" FOREIGN KEY ("tenantId", "companyId", "branchId") REFERENCES "OrgBranch"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmLead" ADD CONSTRAINT "CrmLead_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES "AuthIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmLead" ADD CONSTRAINT "CrmLead_tenantId_companyId_sourceId_fkey" FOREIGN KEY ("tenantId", "companyId", "sourceId") REFERENCES "CrmSource"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmLead" ADD CONSTRAINT "CrmLead_tenantId_companyId_contactId_fkey" FOREIGN KEY ("tenantId", "companyId", "contactId") REFERENCES "TradeContact"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmLeadSegment" ADD CONSTRAINT "CrmLeadSegment_tenantId_companyId_leadId_fkey" FOREIGN KEY ("tenantId", "companyId", "leadId") REFERENCES "CrmLead"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmLeadSegment" ADD CONSTRAINT "CrmLeadSegment_tenantId_companyId_segmentId_fkey" FOREIGN KEY ("tenantId", "companyId", "segmentId") REFERENCES "CrmSegment"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmOpportunity" ADD CONSTRAINT "CrmOpportunity_tenantId_companyId_branchId_fkey" FOREIGN KEY ("tenantId", "companyId", "branchId") REFERENCES "OrgBranch"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmOpportunity" ADD CONSTRAINT "CrmOpportunity_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES "AuthIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmOpportunity" ADD CONSTRAINT "CrmOpportunity_tenantId_companyId_branchId_leadId_fkey" FOREIGN KEY ("tenantId", "companyId", "branchId", "leadId") REFERENCES "CrmLead"("tenantId", "companyId", "branchId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmOpportunity" ADD CONSTRAINT "CrmOpportunity_tenantId_companyId_contactId_fkey" FOREIGN KEY ("tenantId", "companyId", "contactId") REFERENCES "TradeContact"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmOpportunity" ADD CONSTRAINT "CrmOpportunity_tenantId_companyId_pipelineId_fkey" FOREIGN KEY ("tenantId", "companyId", "pipelineId") REFERENCES "CrmPipeline"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmOpportunity" ADD CONSTRAINT "CrmOpportunity_tenantId_companyId_pipelineId_stageId_fkey" FOREIGN KEY ("tenantId", "companyId", "pipelineId", "stageId") REFERENCES "CrmStage"("tenantId", "companyId", "pipelineId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmActivity" ADD CONSTRAINT "CrmActivity_tenantId_companyId_branchId_leadId_fkey" FOREIGN KEY ("tenantId", "companyId", "branchId", "leadId") REFERENCES "CrmLead"("tenantId", "companyId", "branchId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmActivity" ADD CONSTRAINT "CrmActivity_tenantId_companyId_branchId_opportunityId_fkey" FOREIGN KEY ("tenantId", "companyId", "branchId", "opportunityId") REFERENCES "CrmOpportunity"("tenantId", "companyId", "branchId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmActivity" ADD CONSTRAINT "CrmActivity_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES "AuthIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmActivity" ADD CONSTRAINT "CrmActivity_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "AuthIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmActivity" ADD CONSTRAINT "CrmActivity_completedById_fkey" FOREIGN KEY ("completedById") REFERENCES "AuthIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmEvent" ADD CONSTRAINT "CrmEvent_tenantId_companyId_branchId_leadId_fkey" FOREIGN KEY ("tenantId", "companyId", "branchId", "leadId") REFERENCES "CrmLead"("tenantId", "companyId", "branchId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmEvent" ADD CONSTRAINT "CrmEvent_tenantId_companyId_branchId_opportunityId_fkey" FOREIGN KEY ("tenantId", "companyId", "branchId", "opportunityId") REFERENCES "CrmOpportunity"("tenantId", "companyId", "branchId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmEvent" ADD CONSTRAINT "CrmEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "AuthIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmQuoteConversion" ADD CONSTRAINT "CrmQuoteConversion_tenantId_companyId_branchId_opportunity_fkey" FOREIGN KEY ("tenantId", "companyId", "branchId", "opportunityId") REFERENCES "CrmOpportunity"("tenantId", "companyId", "branchId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmQuoteConversion" ADD CONSTRAINT "CrmQuoteConversion_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "AuthIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmQuoteConversion" ADD CONSTRAINT "CrmQuoteConversion_tenantId_companyId_quoteId_fkey" FOREIGN KEY ("tenantId", "companyId", "quoteId") REFERENCES "SalesDocument"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION crm_scope(tenant_arg uuid,company_arg uuid,branch_arg uuid,action_arg text,discover_arg boolean DEFAULT false)
RETURNS boolean LANGUAGE sql STABLE AS $crm$
  SELECT tenant_arg = org_tenant() AND company_arg = org_company()
    AND org_feature_permitted(tenant_arg,'crm')
    AND org_can(tenant_arg,'crm.view',company_arg,branch_arg,discover_arg)
    AND (action_arg = 'view' OR org_can(tenant_arg,'crm.' || action_arg,company_arg,branch_arg,discover_arg))
$crm$;

CREATE FUNCTION crm_record_scope(tenant_arg uuid,company_arg uuid,branch_arg uuid,assignee_arg uuid,action_arg text)
RETURNS boolean LANGUAGE sql STABLE AS $crm$
  SELECT crm_scope(tenant_arg,company_arg,branch_arg,action_arg)
    AND (assignee_arg = org_actor() OR crm_scope(tenant_arg,company_arg,branch_arg,'admin'))
$crm$;

CREATE FUNCTION crm_assignable(tenant_arg uuid,company_arg uuid,branch_arg uuid,actor_arg uuid)
RETURNS boolean LANGUAGE sql STABLE AS $crm$
  SELECT EXISTS (
    SELECT FROM "OrgMembership" m WHERE m."tenantId" = tenant_arg AND m."actorId" = actor_arg AND m."revokedAt" IS NULL
      AND (m.owner OR EXISTS (
        SELECT FROM "OrgGrant" g JOIN "OrgRole" r ON r."tenantId" = g."tenantId" AND r.id = g."roleId"
        WHERE g."tenantId" = m."tenantId" AND g."actorId" = m."actorId" AND g."revokedAt" IS NULL
          AND (g."companyId" IS NULL OR g."companyId" = company_arg) AND (g."branchId" IS NULL OR g."branchId" = branch_arg)
          AND 'crm.view' = ANY(r.permissions)
      ))
  )
$crm$;

ALTER TABLE "CrmLead" ADD CONSTRAINT crm_lead_conversion_shape CHECK (
  (status = 'converted') = ("contactId" IS NOT NULL AND "convertedAt" IS NOT NULL)
  AND ("contactId" IS NULL) = ("convertedAt" IS NULL)
);
ALTER TABLE "CrmStage" ADD CONSTRAINT crm_stage_rules CHECK (
  position > 0 AND probability BETWEEN 0 AND 100
  AND (outcome <> 'won' OR probability = 100) AND (outcome <> 'lost' OR probability = 0)
);
ALTER TABLE "CrmOpportunity" ADD CONSTRAINT crm_opportunity_subject CHECK (
  ("leadId" IS NULL) <> ("contactId" IS NULL) AND "expectedAmount" >= 0
);
ALTER TABLE "CrmActivity" ADD CONSTRAINT crm_activity_subject CHECK (
  ("leadId" IS NULL) <> ("opportunityId" IS NULL)
  AND (kind NOT IN ('meeting','task') OR "dueAt" IS NOT NULL)
  AND ("remindAt" IS NULL OR ("dueAt" IS NOT NULL AND "remindAt" <= "dueAt"))
  AND ("completedAt" IS NULL) = ("completedById" IS NULL)
);
ALTER TABLE "CrmEvent" ADD CONSTRAINT crm_event_subject CHECK (("leadId" IS NULL) <> ("opportunityId" IS NULL));
ALTER TABLE "CrmQuoteConversion" ADD CONSTRAINT crm_quote_post_state CHECK (("postingXid" IS NULL) = ("quoteId" IS NOT NULL));
CREATE UNIQUE INDEX crm_quote_context_active ON "CrmQuoteConversion"("postingXid") WHERE "postingXid" IS NOT NULL;

ALTER TABLE "CrmSource" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CrmSource" FORCE ROW LEVEL SECURITY;
ALTER TABLE "CrmSegment" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CrmSegment" FORCE ROW LEVEL SECURITY;
ALTER TABLE "CrmPipeline" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CrmPipeline" FORCE ROW LEVEL SECURITY;
ALTER TABLE "CrmStage" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CrmStage" FORCE ROW LEVEL SECURITY;
ALTER TABLE "CrmLead" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CrmLead" FORCE ROW LEVEL SECURITY;
ALTER TABLE "CrmLeadSegment" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CrmLeadSegment" FORCE ROW LEVEL SECURITY;
ALTER TABLE "CrmOpportunity" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CrmOpportunity" FORCE ROW LEVEL SECURITY;
ALTER TABLE "CrmActivity" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CrmActivity" FORCE ROW LEVEL SECURITY;
ALTER TABLE "CrmEvent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CrmEvent" FORCE ROW LEVEL SECURITY;
ALTER TABLE "CrmQuoteConversion" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CrmQuoteConversion" FORCE ROW LEVEL SECURITY;

GRANT SELECT,INSERT,UPDATE ON "CrmSource","CrmSegment","CrmPipeline","CrmStage","CrmOpportunity","CrmActivity" TO erp_platform_organization;
GRANT SELECT,INSERT ON "CrmLead" TO erp_platform_organization;
GRANT UPDATE ("assignedToId","sourceId",name,"companyName",email,phone,"taxNumber",status) ON "CrmLead" TO erp_platform_organization;
GRANT SELECT,INSERT,DELETE ON "CrmLeadSegment" TO erp_platform_organization;
GRANT SELECT ON "CrmEvent","CrmQuoteConversion" TO erp_platform_organization;


CREATE POLICY crm_configuration_read ON "CrmSource" FOR SELECT TO erp_platform_organization
  USING (crm_scope("tenantId","companyId",NULL,'view',true));
CREATE POLICY crm_configuration_insert ON "CrmSource" FOR INSERT TO erp_platform_organization
  WITH CHECK (crm_scope("tenantId","companyId",NULL,'admin'));
CREATE POLICY crm_configuration_edit ON "CrmSource" FOR UPDATE TO erp_platform_organization
  USING (crm_scope("tenantId","companyId",NULL,'admin')) WITH CHECK (crm_scope("tenantId","companyId",NULL,'admin'));

CREATE POLICY crm_configuration_read ON "CrmSegment" FOR SELECT TO erp_platform_organization
  USING (crm_scope("tenantId","companyId",NULL,'view',true));
CREATE POLICY crm_configuration_insert ON "CrmSegment" FOR INSERT TO erp_platform_organization
  WITH CHECK (crm_scope("tenantId","companyId",NULL,'admin'));
CREATE POLICY crm_configuration_edit ON "CrmSegment" FOR UPDATE TO erp_platform_organization
  USING (crm_scope("tenantId","companyId",NULL,'admin')) WITH CHECK (crm_scope("tenantId","companyId",NULL,'admin'));

CREATE POLICY crm_configuration_read ON "CrmPipeline" FOR SELECT TO erp_platform_organization
  USING (crm_scope("tenantId","companyId",NULL,'view',true));
CREATE POLICY crm_configuration_insert ON "CrmPipeline" FOR INSERT TO erp_platform_organization
  WITH CHECK (crm_scope("tenantId","companyId",NULL,'admin'));
CREATE POLICY crm_configuration_edit ON "CrmPipeline" FOR UPDATE TO erp_platform_organization
  USING (crm_scope("tenantId","companyId",NULL,'admin')) WITH CHECK (crm_scope("tenantId","companyId",NULL,'admin'));

CREATE POLICY crm_configuration_read ON "CrmStage" FOR SELECT TO erp_platform_organization
  USING (crm_scope("tenantId","companyId",NULL,'view',true));
CREATE POLICY crm_configuration_insert ON "CrmStage" FOR INSERT TO erp_platform_organization
  WITH CHECK (crm_scope("tenantId","companyId",NULL,'admin'));
CREATE POLICY crm_configuration_edit ON "CrmStage" FOR UPDATE TO erp_platform_organization
  USING (crm_scope("tenantId","companyId",NULL,'admin')) WITH CHECK (crm_scope("tenantId","companyId",NULL,'admin'));

CREATE POLICY crm_record_read ON "CrmLead" FOR SELECT TO erp_platform_organization
  USING (crm_record_scope("tenantId","companyId","branchId","assignedToId",'view'));
CREATE POLICY crm_record_create ON "CrmLead" FOR INSERT TO erp_platform_organization
  WITH CHECK (crm_record_scope("tenantId","companyId","branchId","assignedToId",'create'));
CREATE POLICY crm_record_edit ON "CrmLead" FOR UPDATE TO erp_platform_organization
  USING (crm_record_scope("tenantId","companyId","branchId","assignedToId",'update'))
  WITH CHECK (crm_record_scope("tenantId","companyId","branchId","assignedToId",'update'));

CREATE POLICY crm_record_read ON "CrmOpportunity" FOR SELECT TO erp_platform_organization
  USING (crm_record_scope("tenantId","companyId","branchId","assignedToId",'view'));
CREATE POLICY crm_record_create ON "CrmOpportunity" FOR INSERT TO erp_platform_organization
  WITH CHECK (crm_record_scope("tenantId","companyId","branchId","assignedToId",'create'));
CREATE POLICY crm_record_edit ON "CrmOpportunity" FOR UPDATE TO erp_platform_organization
  USING (crm_record_scope("tenantId","companyId","branchId","assignedToId",'update'))
  WITH CHECK (crm_record_scope("tenantId","companyId","branchId","assignedToId",'update'));

CREATE POLICY crm_record_read ON "CrmActivity" FOR SELECT TO erp_platform_organization
  USING (crm_record_scope("tenantId","companyId","branchId","assignedToId",'view'));
CREATE POLICY crm_record_create ON "CrmActivity" FOR INSERT TO erp_platform_organization
  WITH CHECK (crm_record_scope("tenantId","companyId","branchId","assignedToId",'create'));
CREATE POLICY crm_record_edit ON "CrmActivity" FOR UPDATE TO erp_platform_organization
  USING (crm_record_scope("tenantId","companyId","branchId","assignedToId",'update'))
  WITH CHECK (crm_record_scope("tenantId","companyId","branchId","assignedToId",'update'));

CREATE POLICY crm_lead_segment_read ON "CrmLeadSegment" FOR SELECT TO erp_platform_organization USING (EXISTS (
  SELECT FROM "CrmLead" l WHERE l."tenantId" = "CrmLeadSegment"."tenantId" AND l."companyId" = "CrmLeadSegment"."companyId"
    AND l.id = "CrmLeadSegment"."leadId"
));
CREATE POLICY crm_lead_segment_add ON "CrmLeadSegment" FOR INSERT TO erp_platform_organization WITH CHECK (EXISTS (
  SELECT FROM "CrmLead" l JOIN "CrmSegment" s ON s."tenantId" = l."tenantId" AND s."companyId" = l."companyId"
  WHERE l."tenantId" = "CrmLeadSegment"."tenantId" AND l."companyId" = "CrmLeadSegment"."companyId"
    AND l.id = "CrmLeadSegment"."leadId" AND s.id = "CrmLeadSegment"."segmentId" AND s.active
    AND crm_record_scope(l."tenantId",l."companyId",l."branchId",l."assignedToId",'update')
));
CREATE POLICY crm_lead_segment_remove ON "CrmLeadSegment" FOR DELETE TO erp_platform_organization USING (EXISTS (
  SELECT FROM "CrmLead" l WHERE l."tenantId" = "CrmLeadSegment"."tenantId" AND l."companyId" = "CrmLeadSegment"."companyId"
    AND l.id = "CrmLeadSegment"."leadId" AND crm_record_scope(l."tenantId",l."companyId",l."branchId",l."assignedToId",'update')
));

CREATE POLICY crm_event_read ON "CrmEvent" FOR SELECT TO erp_platform_organization USING (
  EXISTS (SELECT FROM "CrmLead" l WHERE l."tenantId" = "CrmEvent"."tenantId" AND l."companyId" = "CrmEvent"."companyId"
    AND l.id = "CrmEvent"."leadId") OR EXISTS (SELECT FROM "CrmOpportunity" o WHERE o."tenantId" = "CrmEvent"."tenantId"
    AND o."companyId" = "CrmEvent"."companyId" AND o.id = "CrmEvent"."opportunityId")
);
CREATE POLICY crm_quote_read ON "CrmQuoteConversion" FOR SELECT TO erp_platform_organization USING ("quoteId" IS NOT NULL AND EXISTS (
  SELECT FROM "CrmOpportunity" o WHERE o."tenantId" = "CrmQuoteConversion"."tenantId" AND o."companyId" = "CrmQuoteConversion"."companyId"
    AND o.id = "CrmQuoteConversion"."opportunityId"
));

CREATE FUNCTION crm_members(tenant_arg uuid,company_arg uuid,branch_arg uuid)
RETURNS TABLE(id uuid,email text) LANGUAGE sql STABLE SECURITY DEFINER AS $crm$
  SELECT m."actorId",m.email::text FROM "OrgMembership" m
  WHERE m."tenantId" = tenant_arg AND crm_scope(tenant_arg,company_arg,branch_arg,'admin')
    AND crm_assignable(tenant_arg,company_arg,branch_arg,m."actorId")
  ORDER BY m.email,m."actorId"
$crm$;

CREATE FUNCTION crm_record_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $crm$
BEGIN
  PERFORM ledger_lock(NEW."companyId");
  IF TG_OP = 'UPDATE' AND (NEW.id,NEW."tenantId",NEW."companyId",NEW."branchId",NEW."createdAt")
    IS DISTINCT FROM (OLD.id,OLD."tenantId",OLD."companyId",OLD."branchId",OLD."createdAt") THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'CRM record scope is immutable';
  END IF;
  IF (TG_OP = 'INSERT' OR NEW."assignedToId" IS DISTINCT FROM OLD."assignedToId")
    AND NOT crm_assignable(NEW."tenantId",NEW."companyId",NEW."branchId",NEW."assignedToId") THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Assign to a user with CRM access in the branch';
  END IF;
  IF TG_TABLE_NAME = 'CrmLead' THEN
    IF TG_OP = 'INSERT' AND NEW.status <> 'new' THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'New leads must start as new';
    END IF;
    IF TG_OP = 'UPDATE' AND OLD.status <> NEW.status AND NOT (
      (OLD.status = 'new' AND NEW.status IN ('qualified','disqualified')) OR
      (OLD.status = 'qualified' AND NEW.status IN ('new','disqualified','converted')) OR
      (OLD.status = 'disqualified' AND NEW.status = 'new')
    ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'CRM lead transition is not available'; END IF;
    IF NEW."sourceId" IS NOT NULL AND (TG_OP = 'INSERT' OR NEW."sourceId" IS DISTINCT FROM OLD."sourceId") AND NOT EXISTS (
      SELECT FROM "CrmSource" s WHERE s."tenantId" = NEW."tenantId" AND s."companyId" = NEW."companyId" AND s.id = NEW."sourceId" AND s.active
    ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Use an active lead source'; END IF;
  ELSIF TG_TABLE_NAME = 'CrmOpportunity' THEN
    IF TG_OP = 'UPDATE' AND (NEW."leadId",NEW."contactId",NEW."pipelineId") IS DISTINCT FROM (OLD."leadId",OLD."contactId",OLD."pipelineId") THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Opportunity origin and pipeline are immutable';
    END IF;
    IF (TG_OP = 'INSERT' OR NEW."stageId" IS DISTINCT FROM OLD."stageId") AND NOT EXISTS (
      SELECT FROM "CrmPipeline" p JOIN "CrmStage" s ON s."tenantId" = p."tenantId" AND s."companyId" = p."companyId" AND s."pipelineId" = p.id
      WHERE p."tenantId" = NEW."tenantId" AND p."companyId" = NEW."companyId" AND p.id = NEW."pipelineId" AND p.active AND s.id = NEW."stageId"
        AND (TG_OP <> 'INSERT' OR s.outcome = 'open')
    ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Use an available stage in the opportunity pipeline'; END IF;
    IF TG_OP = 'INSERT' AND NOT (
      EXISTS (SELECT FROM "CrmLead" l WHERE l."tenantId" = NEW."tenantId" AND l."companyId" = NEW."companyId"
        AND l."branchId" = NEW."branchId" AND l.id = NEW."leadId" AND l.status IN ('qualified','converted')
        AND crm_record_scope(l."tenantId",l."companyId",l."branchId",l."assignedToId",'view'))
      OR EXISTS (SELECT FROM "TradeContact" c WHERE c."tenantId" = NEW."tenantId" AND c."companyId" = NEW."companyId"
        AND c.id = NEW."contactId" AND c.active AND c.customer)
    ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Use an accessible prospect or active customer'; END IF;
  ELSE
    IF TG_OP = 'INSERT' AND (NEW."createdById" <> org_actor() OR NOT (
      EXISTS (SELECT FROM "CrmLead" l WHERE l."tenantId" = NEW."tenantId" AND l."companyId" = NEW."companyId"
        AND l."branchId" = NEW."branchId" AND l.id = NEW."leadId" AND crm_record_scope(l."tenantId",l."companyId",l."branchId",l."assignedToId",'view'))
      OR EXISTS (SELECT FROM "CrmOpportunity" o WHERE o."tenantId" = NEW."tenantId" AND o."companyId" = NEW."companyId"
        AND o."branchId" = NEW."branchId" AND o.id = NEW."opportunityId" AND crm_record_scope(o."tenantId",o."companyId",o."branchId",o."assignedToId",'view'))
    )) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Activity subject is unavailable'; END IF;
    IF TG_OP = 'UPDATE' AND (OLD."completedAt" IS NOT NULL OR NEW."completedById" IS DISTINCT FROM org_actor()
      OR (NEW."leadId",NEW."opportunityId",NEW."assignedToId",NEW."createdById",NEW.kind,NEW.subject,NEW.body,NEW."dueAt",NEW."remindAt")
        IS DISTINCT FROM (OLD."leadId",OLD."opportunityId",OLD."assignedToId",OLD."createdById",OLD.kind,OLD.subject,OLD.body,OLD."dueAt",OLD."remindAt")) THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Complete the activity without changing the original history';
    END IF;
  END IF;
  RETURN NEW;
END
$crm$;

CREATE TRIGGER crm_lead_integrity BEFORE INSERT OR UPDATE ON "CrmLead" FOR EACH ROW EXECUTE FUNCTION crm_record_guard();
CREATE TRIGGER crm_opportunity_integrity BEFORE INSERT OR UPDATE ON "CrmOpportunity" FOR EACH ROW EXECUTE FUNCTION crm_record_guard();
CREATE TRIGGER crm_activity_integrity BEFORE INSERT OR UPDATE ON "CrmActivity" FOR EACH ROW EXECUTE FUNCTION crm_record_guard();

CREATE FUNCTION crm_event_append() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $crm$
DECLARE
  lead_arg uuid;
  opportunity_arg uuid;
  event_arg text;
  detail_arg text;
BEGIN
  IF TG_TABLE_NAME = 'CrmLead' THEN
    lead_arg := NEW.id;
    event_arg := CASE WHEN TG_OP = 'INSERT' THEN 'leadCreated' WHEN NEW.status IS DISTINCT FROM OLD.status THEN 'leadStatus'
      WHEN NEW."assignedToId" IS DISTINCT FROM OLD."assignedToId" THEN 'leadAssigned' ELSE 'leadUpdated' END;
    detail_arg := NEW.status::text;
  ELSIF TG_TABLE_NAME = 'CrmOpportunity' THEN
    opportunity_arg := NEW.id;
    event_arg := CASE WHEN TG_OP = 'INSERT' THEN 'opportunityCreated' WHEN NEW."stageId" IS DISTINCT FROM OLD."stageId" THEN 'stageChanged'
      WHEN NEW."assignedToId" IS DISTINCT FROM OLD."assignedToId" THEN 'opportunityAssigned' ELSE 'opportunityUpdated' END;
    SELECT name INTO detail_arg FROM "CrmStage" s WHERE s."tenantId" = NEW."tenantId" AND s."companyId" = NEW."companyId" AND s.id = NEW."stageId";
  ELSE
    lead_arg := NEW."leadId";
    opportunity_arg := NEW."opportunityId";
    event_arg := CASE WHEN TG_OP = 'INSERT' THEN NEW.kind::text ELSE 'activityCompleted' END;
    detail_arg := NEW.subject;
  END IF;
  INSERT INTO "CrmEvent"(id,"tenantId","companyId","branchId","leadId","opportunityId","actorId",event,detail)
    VALUES(gen_random_uuid(),NEW."tenantId",NEW."companyId",NEW."branchId",lead_arg,opportunity_arg,org_actor(),event_arg,detail_arg);
  RETURN NEW;
END
$crm$;
CREATE TRIGGER crm_lead_events AFTER INSERT OR UPDATE ON "CrmLead" FOR EACH ROW EXECUTE FUNCTION crm_event_append();
CREATE TRIGGER crm_opportunity_events AFTER INSERT OR UPDATE ON "CrmOpportunity" FOR EACH ROW EXECUTE FUNCTION crm_event_append();
CREATE TRIGGER crm_activity_events AFTER INSERT OR UPDATE ON "CrmActivity" FOR EACH ROW EXECUTE FUNCTION crm_event_append();

CREATE FUNCTION crm_customers(tenant_arg uuid,company_arg uuid,branch_arg uuid,search_arg text)
RETURNS TABLE(id uuid,code text,name text) LANGUAGE sql STABLE SECURITY DEFINER AS $crm$
  SELECT c.id,c.code::text,c.name::text FROM "TradeContact" c
  WHERE c."tenantId" = tenant_arg AND c."companyId" = company_arg AND c.active AND c.customer
    AND crm_scope(tenant_arg,company_arg,branch_arg,'view')
    AND (search_arg = '' OR strpos(lower(c.code || ' ' || c.name),lower(search_arg)) > 0)
  ORDER BY c.name,c.id LIMIT 100
$crm$;

CREATE FUNCTION crm_products(tenant_arg uuid,company_arg uuid,branch_arg uuid,search_arg text)
RETURNS TABLE(id uuid,sku text,name text,"unitId" uuid,unit text) LANGUAGE sql STABLE SECURITY DEFINER AS $crm$
  SELECT p.id,p.sku::text,p.name::text,p."unitId",u.code::text
  FROM "CatalogProduct" p JOIN "CatalogUnit" u ON u."tenantId" = p."tenantId" AND u."companyId" = p."companyId" AND u.id = p."unitId"
  WHERE p."tenantId" = tenant_arg AND p."companyId" = company_arg AND p.active AND u.active
    AND crm_scope(tenant_arg,company_arg,branch_arg,'convert') AND org_feature_permitted(tenant_arg,'sales')
    AND (search_arg = '' OR strpos(lower(p.sku || ' ' || p.name),lower(search_arg)) > 0)
  ORDER BY p.sku,p.id LIMIT 100
$crm$;

CREATE FUNCTION crm_convert_lead(tenant_arg uuid,company_arg uuid,lead_arg uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $crm$
DECLARE
  lead_row "CrmLead"%ROWTYPE;
  customer_row "TradeContact"%ROWTYPE;
  matches uuid[];
  contact_id uuid;
  display_name text;
BEGIN
  PERFORM ledger_lock(company_arg);
  SELECT * INTO lead_row FROM "CrmLead" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND id = lead_arg;
  IF NOT FOUND OR crm_record_scope(tenant_arg,company_arg,lead_row."branchId",lead_row."assignedToId",'convert') IS NOT TRUE
    OR org_feature_permitted(tenant_arg,'contacts') IS NOT TRUE THEN RETURN NULL; END IF;
  IF lead_row.status = 'converted' THEN RETURN lead_row."contactId"; END IF;
  IF lead_row.status <> 'qualified' THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Qualify the lead before conversion'; END IF;

  display_name := coalesce(lead_row."companyName",lead_row.name);
  SELECT array_agg(c.id ORDER BY c.id) INTO matches FROM "TradeContact" c
    WHERE c."tenantId" = tenant_arg AND c."companyId" = company_arg AND
    ((lead_row."taxNumber" IS NOT NULL AND c."taxNumber" = lead_row."taxNumber")
      OR (lead_row.email IS NOT NULL AND lower(c.email) = lower(lead_row.email))
      OR (lead_row.phone IS NOT NULL AND c.phone = lead_row.phone)
      OR (lead_row."taxNumber" IS NULL AND lead_row.email IS NULL AND lead_row.phone IS NULL AND lower(c.name) = lower(display_name)));
  IF cardinality(matches) > 1 THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Matching customer identities must be reconciled before conversion';
  END IF;
  contact_id := matches[1];
  IF contact_id IS NULL THEN
    contact_id := gen_random_uuid();
    INSERT INTO "TradeContact"(id,"tenantId","companyId",code,name,email,phone,"taxNumber",customer,supplier)
      VALUES(contact_id,tenant_arg,company_arg,document_number(tenant_arg,company_arg,'CRM',CURRENT_DATE),display_name,
        lead_row.email,lead_row.phone,lead_row."taxNumber",true,false);
  ELSE
    SELECT * INTO customer_row FROM "TradeContact" c WHERE c."tenantId" = tenant_arg AND c."companyId" = company_arg AND c.id = contact_id;
    IF NOT customer_row.active OR (lead_row."taxNumber" IS NOT NULL AND customer_row."taxNumber" IS NOT NULL
      AND lead_row."taxNumber" <> customer_row."taxNumber") THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'A matching contact needs review before conversion';
    END IF;
    IF NOT customer_row.customer THEN UPDATE "TradeContact" SET customer = true WHERE id = contact_id; END IF;
  END IF;
  UPDATE "CrmLead" SET status = 'converted',"contactId" = contact_id,"convertedAt" = clock_timestamp() WHERE id = lead_arg;
  RETURN contact_id;
END
$crm$;

CREATE FUNCTION crm_quote_context(tenant_arg uuid,company_arg uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER AS $crm$
  SELECT pg_current_xact_id_if_assigned() IS NOT NULL AND EXISTS (
    SELECT FROM "CrmQuoteConversion" q WHERE q."tenantId" = tenant_arg AND q."companyId" = company_arg
      AND q."actorId" = org_actor() AND q."postingXid" = pg_current_xact_id_if_assigned()::text AND q."quoteId" IS NULL
  )
$crm$;

CREATE OR REPLACE FUNCTION sales_scope(tenant_arg uuid, company_arg uuid, action_arg text)
RETURNS boolean LANGUAGE sql STABLE AS $scope$
  SELECT tenant_arg = org_tenant() AND company_arg = org_company()
    AND org_feature_permitted(tenant_arg,'sales')
    AND (
      (org_can(tenant_arg,'sales.view',company_arg,NULL,false)
        AND (action_arg = 'view' OR org_can(tenant_arg,'sales.' || action_arg,company_arg,NULL,false)))
      OR (action_arg IN ('view','create','update','approve','post') AND pos_posting_context(tenant_arg,company_arg,NULL,'any'))
      OR (action_arg IN ('view','create') AND crm_quote_context(tenant_arg,company_arg))
    )
$scope$;

CREATE FUNCTION crm_convert_quote(tenant_arg uuid,company_arg uuid,opportunity_arg uuid,key_arg uuid,fingerprint_arg text,
  day_arg date,valid_arg date,list_arg uuid,notes_arg text,payload jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $crm$
DECLARE
  opportunity "CrmOpportunity"%ROWTYPE;
  prior "CrmQuoteConversion"%ROWTYPE;
  contact_id uuid;
  quote_id uuid;
  link_id uuid := gen_random_uuid();
  quote_number text;
BEGIN
  PERFORM ledger_lock(company_arg);
  SELECT * INTO opportunity FROM "CrmOpportunity" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND id = opportunity_arg;
  IF NOT FOUND OR crm_record_scope(tenant_arg,company_arg,opportunity."branchId",opportunity."assignedToId",'convert') IS NOT TRUE
    OR org_feature_permitted(tenant_arg,'sales') IS NOT TRUE THEN RETURN NULL; END IF;
  SELECT * INTO prior FROM "CrmQuoteConversion" q WHERE q."tenantId" = tenant_arg AND q."companyId" = company_arg
    AND (q."idempotencyKey" = key_arg OR q."opportunityId" = opportunity_arg);
  IF FOUND THEN
    IF prior."idempotencyKey" <> key_arg OR prior.fingerprint <> fingerprint_arg THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'This opportunity already has a quotation or the replay differs';
    END IF;
    RETURN prior."quoteId";
  END IF;
  IF EXISTS (SELECT FROM "CrmStage" st WHERE st."tenantId" = tenant_arg AND st."companyId" = company_arg
    AND st."pipelineId" = opportunity."pipelineId" AND st.id = opportunity."stageId" AND st.outcome = 'lost') THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Lost opportunities cannot generate quotations';
  END IF;
  contact_id := opportunity."contactId";
  IF contact_id IS NULL THEN
    SELECT l."contactId" INTO contact_id FROM "CrmLead" l WHERE l."tenantId" = tenant_arg AND l."companyId" = company_arg AND l.id = opportunity."leadId";
  END IF;
  IF contact_id IS NULL OR day_arg > valid_arg THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'A quotation requires a converted lead or active customer and a valid period';
  END IF;
  INSERT INTO "CrmQuoteConversion"(id,"tenantId","companyId","branchId","opportunityId","actorId","postingXid","idempotencyKey",fingerprint)
    VALUES (link_id,tenant_arg,company_arg,opportunity."branchId",opportunity_arg,org_actor(),pg_current_xact_id()::text,key_arg,fingerprint_arg);
  quote_id := sales_create_document(tenant_arg,company_arg,'quote',gen_random_uuid(),fingerprint_arg,contact_id,NULL,list_arg,day_arg,valid_arg,
    opportunity.currency,notes_arg,payload);
  SELECT number INTO quote_number FROM "SalesDocument" WHERE "tenantId" = tenant_arg AND "companyId" = company_arg AND id = quote_id;
  UPDATE "CrmQuoteConversion" SET "quoteId" = quote_id,"postingXid" = NULL WHERE id = link_id;
  INSERT INTO "CrmEvent"(id,"tenantId","companyId","branchId","opportunityId","actorId",event,detail)
    VALUES (gen_random_uuid(),tenant_arg,company_arg,opportunity."branchId",opportunity_arg,org_actor(),'quotationCreated',quote_number);
  RETURN quote_id;
END
$crm$;

CREATE FUNCTION crm_quote_summary(tenant_arg uuid,company_arg uuid,quote_arg uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER AS $crm$
  SELECT jsonb_build_object('id',s.id,'number',s.number,'date',s.date,'currency',s.currency,'status',s.status)
  FROM "CrmQuoteConversion" q JOIN "CrmOpportunity" o ON o."tenantId" = q."tenantId" AND o."companyId" = q."companyId" AND o.id = q."opportunityId"
  JOIN "SalesDocument" s ON s."tenantId" = q."tenantId" AND s."companyId" = q."companyId" AND s.id = q."quoteId"
  WHERE q."tenantId" = tenant_arg AND q."companyId" = company_arg AND q."quoteId" = quote_arg
    AND crm_record_scope(o."tenantId",o."companyId",o."branchId",o."assignedToId",'view')
$crm$;

INSERT INTO "OrgRole"(id,"tenantId",code,name,"nameArabic",permissions)
SELECT gen_random_uuid(),t.id,r.code,r.name,r.translated,r.permissions FROM "OrgTenant" t
CROSS JOIN (VALUES
  ('crm-representative','CRM Representative','ممثل إدارة العملاء',ARRAY['workspace.read','crm.view','crm.create','crm.update','crm.convert']),
  ('crm-manager','CRM Manager','مدير إدارة العملاء',ARRAY['workspace.read','crm.view','crm.create','crm.update','crm.convert','crm.admin'])
) r(code,name,translated,permissions) ON CONFLICT ("tenantId",code) DO NOTHING;

DO $scope$ DECLARE ns text := current_schema(); BEGIN
  EXECUTE format('ALTER FUNCTION crm_scope(uuid,uuid,uuid,text,boolean) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION crm_record_scope(uuid,uuid,uuid,uuid,text) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION crm_members(uuid,uuid,uuid) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION crm_customers(uuid,uuid,uuid,text) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION crm_products(uuid,uuid,uuid,text) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION crm_convert_lead(uuid,uuid,uuid) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION crm_quote_context(uuid,uuid) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION crm_convert_quote(uuid,uuid,uuid,uuid,text,date,date,uuid,text,jsonb) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION crm_quote_summary(uuid,uuid,uuid) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION crm_assignable(uuid,uuid,uuid,uuid) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION crm_record_guard() SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION crm_event_append() SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION sales_scope(uuid,uuid,text) SET search_path TO pg_catalog, %I',ns);
END $scope$;
REVOKE ALL ON FUNCTION crm_scope(uuid,uuid,uuid,text,boolean),
  crm_record_scope(uuid,uuid,uuid,uuid,text),
  crm_members(uuid,uuid,uuid),
  crm_customers(uuid,uuid,uuid,text),
  crm_products(uuid,uuid,uuid,text),
  crm_convert_lead(uuid,uuid,uuid),
  crm_quote_context(uuid,uuid),
  crm_convert_quote(uuid,uuid,uuid,uuid,text,date,date,uuid,text,jsonb),
  crm_quote_summary(uuid,uuid,uuid),
  crm_assignable(uuid,uuid,uuid,uuid),
  crm_record_guard(),
  crm_event_append() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION crm_scope(uuid,uuid,uuid,text,boolean),
  crm_record_scope(uuid,uuid,uuid,uuid,text),
  crm_members(uuid,uuid,uuid),
  crm_customers(uuid,uuid,uuid,text),
  crm_products(uuid,uuid,uuid,text),
  crm_convert_lead(uuid,uuid,uuid),
  crm_quote_context(uuid,uuid),
  crm_convert_quote(uuid,uuid,uuid,uuid,text,date,date,uuid,text,jsonb),
  crm_quote_summary(uuid,uuid,uuid) TO erp_platform_organization;

COMMIT;
