BEGIN;

-- CreateEnum
CREATE TYPE "ProjectStatus" AS ENUM ('active', 'onHold', 'completed');

-- CreateEnum
CREATE TYPE "ProjectResourceKind" AS ENUM ('employee', 'contractor', 'equipment');

-- CreateEnum
CREATE TYPE "ProjectTimeStatus" AS ENUM ('submitted', 'approved', 'rejected');

-- CreateEnum
CREATE TYPE "ProjectFinanceKind" AS ENUM ('revenue', 'expense');

-- CreateTable
CREATE TABLE "Project" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "costCenterId" UUID NOT NULL,
    "customerId" UUID,
    "code" VARCHAR(24) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "description" VARCHAR(1000),
    "status" "ProjectStatus" NOT NULL DEFAULT 'active',
    "startsOn" DATE NOT NULL,
    "endsOn" DATE NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Project_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectResource" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "code" VARCHAR(24) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "kind" "ProjectResourceKind" NOT NULL,
    "role" VARCHAR(120) NOT NULL,
    "employeeId" UUID,
    "hourlyCost" DECIMAL(19,4) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "ProjectResource_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectTask" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "code" VARCHAR(24) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "resourceId" UUID,
    "startsOn" DATE NOT NULL,
    "endsOn" DATE NOT NULL,
    "estimateMinutes" INTEGER NOT NULL,
    "milestone" BOOLEAN NOT NULL DEFAULT false,
    "progress" INTEGER NOT NULL DEFAULT 0,
    "notes" VARCHAR(1000),

    CONSTRAINT "ProjectTask_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectDependency" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "fromId" UUID NOT NULL,
    "toId" UUID NOT NULL,

    CONSTRAINT "ProjectDependency_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectTimesheet" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "resourceId" UUID NOT NULL,
    "taskId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "minutes" INTEGER NOT NULL,
    "hourlyCost" DECIMAL(19,4) NOT NULL,
    "cost" DECIMAL(20,4) NOT NULL,
    "notes" VARCHAR(500) NOT NULL,
    "status" "ProjectTimeStatus" NOT NULL DEFAULT 'submitted',
    "actorId" UUID NOT NULL,
    "decidedById" UUID,
    "decidedAt" TIMESTAMPTZ(3),
    "idempotencyKey" UUID NOT NULL,
    "fingerprint" CHAR(64) NOT NULL,

    CONSTRAINT "ProjectTimesheet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectFinance" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "kind" "ProjectFinanceKind" NOT NULL,
    "date" DATE NOT NULL,
    "reference" VARCHAR(80) NOT NULL,
    "amount" DECIMAL(20,4) NOT NULL,
    "accountId" UUID NOT NULL,
    "ledgerEntryId" UUID NOT NULL,
    "settlementId" UUID,
    "idempotencyKey" UUID NOT NULL,
    "fingerprint" CHAR(64) NOT NULL,

    CONSTRAINT "ProjectFinance_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Project_tenantId_companyId_branchId_idx" ON "Project"("tenantId", "companyId", "branchId");

-- CreateIndex
CREATE INDEX "Project_tenantId_companyId_customerId_idx" ON "Project"("tenantId", "companyId", "customerId");

-- CreateIndex
CREATE UNIQUE INDEX "Project_tenantId_companyId_id_key" ON "Project"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Project_tenantId_companyId_code_key" ON "Project"("tenantId", "companyId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "Project_tenantId_companyId_costCenterId_key" ON "Project"("tenantId", "companyId", "costCenterId");

-- CreateIndex
CREATE INDEX "ProjectResource_tenantId_companyId_employeeId_idx" ON "ProjectResource"("tenantId", "companyId", "employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectResource_tenantId_companyId_id_key" ON "ProjectResource"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectResource_tenantId_companyId_projectId_id_key" ON "ProjectResource"("tenantId", "companyId", "projectId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectResource_tenantId_companyId_projectId_code_key" ON "ProjectResource"("tenantId", "companyId", "projectId", "code");

-- CreateIndex
CREATE INDEX "ProjectTask_tenantId_companyId_projectId_resourceId_idx" ON "ProjectTask"("tenantId", "companyId", "projectId", "resourceId");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectTask_tenantId_companyId_id_key" ON "ProjectTask"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectTask_tenantId_companyId_projectId_id_key" ON "ProjectTask"("tenantId", "companyId", "projectId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectTask_tenantId_companyId_projectId_code_key" ON "ProjectTask"("tenantId", "companyId", "projectId", "code");

-- CreateIndex
CREATE INDEX "ProjectDependency_tenantId_companyId_projectId_toId_idx" ON "ProjectDependency"("tenantId", "companyId", "projectId", "toId");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectDependency_tenantId_companyId_id_key" ON "ProjectDependency"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectDependency_tenantId_companyId_projectId_fromId_toId_key" ON "ProjectDependency"("tenantId", "companyId", "projectId", "fromId", "toId");

-- CreateIndex
CREATE INDEX "ProjectTimesheet_tenantId_companyId_projectId_date_idx" ON "ProjectTimesheet"("tenantId", "companyId", "projectId", "date");

-- CreateIndex
CREATE INDEX "ProjectTimesheet_tenantId_companyId_projectId_resourceId_da_idx" ON "ProjectTimesheet"("tenantId", "companyId", "projectId", "resourceId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectTimesheet_tenantId_companyId_id_key" ON "ProjectTimesheet"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectTimesheet_tenantId_companyId_idempotencyKey_key" ON "ProjectTimesheet"("tenantId", "companyId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "ProjectFinance_tenantId_companyId_projectId_date_idx" ON "ProjectFinance"("tenantId", "companyId", "projectId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectFinance_tenantId_companyId_id_key" ON "ProjectFinance"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectFinance_tenantId_companyId_idempotencyKey_key" ON "ProjectFinance"("tenantId", "companyId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectFinance_tenantId_companyId_ledgerEntryId_key" ON "ProjectFinance"("tenantId", "companyId", "ledgerEntryId");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectFinance_tenantId_companyId_settlementId_key" ON "ProjectFinance"("tenantId", "companyId", "settlementId");

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_tenantId_companyId_branchId_fkey" FOREIGN KEY ("tenantId", "companyId", "branchId") REFERENCES "OrgBranch"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_tenantId_companyId_costCenterId_fkey" FOREIGN KEY ("tenantId", "companyId", "costCenterId") REFERENCES "LedgerCostCenter"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_tenantId_companyId_customerId_fkey" FOREIGN KEY ("tenantId", "companyId", "customerId") REFERENCES "TradeContact"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectResource" ADD CONSTRAINT "ProjectResource_tenantId_companyId_projectId_fkey" FOREIGN KEY ("tenantId", "companyId", "projectId") REFERENCES "Project"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectResource" ADD CONSTRAINT "ProjectResource_tenantId_companyId_employeeId_fkey" FOREIGN KEY ("tenantId", "companyId", "employeeId") REFERENCES "HrEmployee"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectTask" ADD CONSTRAINT "ProjectTask_tenantId_companyId_projectId_fkey" FOREIGN KEY ("tenantId", "companyId", "projectId") REFERENCES "Project"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectTask" ADD CONSTRAINT "ProjectTask_tenantId_companyId_projectId_resourceId_fkey" FOREIGN KEY ("tenantId", "companyId", "projectId", "resourceId") REFERENCES "ProjectResource"("tenantId", "companyId", "projectId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectDependency" ADD CONSTRAINT "ProjectDependency_tenantId_companyId_projectId_fkey" FOREIGN KEY ("tenantId", "companyId", "projectId") REFERENCES "Project"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectDependency" ADD CONSTRAINT "ProjectDependency_tenantId_companyId_projectId_fromId_fkey" FOREIGN KEY ("tenantId", "companyId", "projectId", "fromId") REFERENCES "ProjectTask"("tenantId", "companyId", "projectId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectDependency" ADD CONSTRAINT "ProjectDependency_tenantId_companyId_projectId_toId_fkey" FOREIGN KEY ("tenantId", "companyId", "projectId", "toId") REFERENCES "ProjectTask"("tenantId", "companyId", "projectId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectTimesheet" ADD CONSTRAINT "ProjectTimesheet_tenantId_companyId_projectId_fkey" FOREIGN KEY ("tenantId", "companyId", "projectId") REFERENCES "Project"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectTimesheet" ADD CONSTRAINT "ProjectTimesheet_tenantId_companyId_projectId_resourceId_fkey" FOREIGN KEY ("tenantId", "companyId", "projectId", "resourceId") REFERENCES "ProjectResource"("tenantId", "companyId", "projectId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectTimesheet" ADD CONSTRAINT "ProjectTimesheet_tenantId_companyId_projectId_taskId_fkey" FOREIGN KEY ("tenantId", "companyId", "projectId", "taskId") REFERENCES "ProjectTask"("tenantId", "companyId", "projectId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectTimesheet" ADD CONSTRAINT "ProjectTimesheet_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "AuthIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectTimesheet" ADD CONSTRAINT "ProjectTimesheet_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "AuthIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectFinance" ADD CONSTRAINT "ProjectFinance_tenantId_companyId_projectId_fkey" FOREIGN KEY ("tenantId", "companyId", "projectId") REFERENCES "Project"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectFinance" ADD CONSTRAINT "ProjectFinance_tenantId_companyId_accountId_fkey" FOREIGN KEY ("tenantId", "companyId", "accountId") REFERENCES "LedgerAccount"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectFinance" ADD CONSTRAINT "ProjectFinance_tenantId_companyId_ledgerEntryId_fkey" FOREIGN KEY ("tenantId", "companyId", "ledgerEntryId") REFERENCES "LedgerEntry"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectFinance" ADD CONSTRAINT "ProjectFinance_tenantId_companyId_settlementId_fkey" FOREIGN KEY ("tenantId", "companyId", "settlementId") REFERENCES "TreasurySettlement"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION project_scope(tenant_arg uuid,company_arg uuid,branch_arg uuid,action_arg text,discover_arg boolean DEFAULT false)
RETURNS boolean LANGUAGE sql STABLE AS $project$
  SELECT tenant_arg = org_tenant() AND company_arg = org_company()
    AND org_feature_permitted(tenant_arg,'projects')
    AND org_can(tenant_arg,'projects.view',company_arg,branch_arg,discover_arg)
    AND (action_arg = 'view' OR org_can(tenant_arg,'projects.' || action_arg,company_arg,branch_arg,discover_arg))
$project$;

CREATE FUNCTION project_record_scope(tenant_arg uuid,company_arg uuid,project_arg uuid,action_arg text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $project$
  SELECT EXISTS (SELECT FROM "Project" p WHERE p."tenantId" = tenant_arg AND p."companyId" = company_arg AND p.id = project_arg
    AND project_scope(tenant_arg,company_arg,p."branchId",action_arg))
$project$;

CREATE FUNCTION project_employees(tenant_arg uuid,company_arg uuid,branch_arg uuid)
RETURNS TABLE(id uuid,code text,name text) LANGUAGE sql STABLE SECURITY DEFINER AS $project$
  SELECT e.id,e.code::text,e.name::text
  FROM "HrEmployee" e
  WHERE e."tenantId" = tenant_arg AND e."companyId" = company_arg AND e."branchId" = branch_arg AND e."endedOn" IS NULL
    AND org_feature_permitted(tenant_arg,'hr') AND project_scope(tenant_arg,company_arg,branch_arg,'manage')
  ORDER BY e.name,e.id
$project$;

ALTER TABLE "Project" ADD CONSTRAINT project_dates CHECK ("startsOn" <= "endsOn");
ALTER TABLE "ProjectResource" ADD CONSTRAINT project_resource_values CHECK (
  "hourlyCost" >= 0 AND (kind = 'employee') = ("employeeId" IS NOT NULL)
);
ALTER TABLE "ProjectTask" ADD CONSTRAINT project_task_plan CHECK (
  "startsOn" <= "endsOn" AND progress BETWEEN 0 AND 100
  AND ((milestone AND "startsOn" = "endsOn" AND "estimateMinutes" = 0 AND progress IN (0,100))
    OR (NOT milestone AND "estimateMinutes" > 0))
);
ALTER TABLE "ProjectDependency" ADD CONSTRAINT project_dependency_distinct CHECK ("fromId" <> "toId");
ALTER TABLE "ProjectTimesheet" ADD CONSTRAINT project_timesheet_values CHECK (
  minutes BETWEEN 1 AND 1440 AND "hourlyCost" >= 0 AND cost = round("hourlyCost" * minutes / 60,4)
  AND ((status = 'submitted' AND "decidedAt" IS NULL AND "decidedById" IS NULL)
    OR (status <> 'submitted' AND "decidedAt" IS NOT NULL AND "decidedById" IS NOT NULL))
);
ALTER TABLE "ProjectFinance" ADD CONSTRAINT project_finance_amount CHECK (amount > 0);

CREATE FUNCTION project_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $project$
BEGIN
  PERFORM ledger_lock(NEW."companyId");
  IF TG_OP = 'UPDATE' AND (OLD.status = 'completed' OR
    (NEW.id,NEW."tenantId",NEW."companyId",NEW."branchId",NEW."costCenterId",NEW.code) IS DISTINCT FROM
    (OLD.id,OLD."tenantId",OLD."companyId",OLD."branchId",OLD."costCenterId",OLD.code)) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Project identity and completed projects are immutable';
  END IF;
  IF NEW."customerId" IS NOT NULL AND (TG_OP = 'INSERT' OR NEW."customerId" IS DISTINCT FROM OLD."customerId")
    AND NOT EXISTS (SELECT FROM "TradeContact" c WHERE c.id = NEW."customerId" AND c."tenantId" = NEW."tenantId"
      AND c."companyId" = NEW."companyId" AND c.customer AND c.active) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Project requires an active customer';
  END IF;
  IF NOT EXISTS (SELECT FROM "LedgerCostCenter" c WHERE c.id = NEW."costCenterId" AND c."tenantId" = NEW."tenantId"
    AND c."companyId" = NEW."companyId") THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Project requires a company cost center';
  END IF;
  IF EXISTS (SELECT FROM "ProjectTask" t WHERE t."projectId" = NEW.id
    AND (t."startsOn" < NEW."startsOn" OR t."endsOn" > NEW."endsOn" OR (NEW.status = 'completed' AND t.progress < 100)))
    OR EXISTS (SELECT FROM "ProjectTimesheet" t WHERE t."projectId" = NEW.id
      AND (t.date NOT BETWEEN NEW."startsOn" AND NEW."endsOn" OR (NEW.status = 'completed' AND t.status = 'submitted')))
    OR EXISTS (SELECT FROM "ProjectFinance" f WHERE f."projectId" = NEW.id AND f.date NOT BETWEEN NEW."startsOn" AND NEW."endsOn") THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Finish tasks and time review and preserve the dates of existing project records';
  END IF;
  RETURN NEW;
END
$project$;
CREATE TRIGGER project_valid BEFORE INSERT OR UPDATE ON "Project" FOR EACH ROW EXECUTE FUNCTION project_guard();

CREATE FUNCTION project_resource_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $project$
DECLARE record_branch uuid;
BEGIN
  PERFORM ledger_lock(NEW."companyId");
  SELECT p."branchId" INTO record_branch FROM "Project" p WHERE p.id = NEW."projectId" AND p.status <> 'completed';
  IF NOT FOUND OR (TG_OP = 'UPDATE' AND
    (NEW.id,NEW."tenantId",NEW."companyId",NEW."projectId",NEW.code,NEW.kind,NEW."employeeId") IS DISTINCT FROM
    (OLD.id,OLD."tenantId",OLD."companyId",OLD."projectId",OLD.code,OLD.kind,OLD."employeeId")) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Resource identity is immutable';
  END IF;
  IF NEW."employeeId" IS NOT NULL AND NEW.active AND NOT EXISTS (
    SELECT FROM "HrEmployee" e WHERE e.id = NEW."employeeId" AND e."tenantId" = NEW."tenantId" AND e."companyId" = NEW."companyId"
      AND e."branchId" = record_branch AND e."endedOn" IS NULL
  ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Select an active employee in the project branch'; END IF;
  RETURN NEW;
END
$project$;
CREATE TRIGGER project_resource_valid BEFORE INSERT OR UPDATE ON "ProjectResource" FOR EACH ROW EXECUTE FUNCTION project_resource_guard();

CREATE FUNCTION project_task_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $project$
BEGIN
  PERFORM ledger_lock(NEW."companyId");
  IF NOT EXISTS (SELECT FROM "Project" p WHERE p.id = NEW."projectId" AND p.status = 'active'
    AND NEW."startsOn" >= p."startsOn" AND NEW."endsOn" <= p."endsOn")
    OR (NEW."resourceId" IS NOT NULL AND NOT EXISTS (SELECT FROM "ProjectResource" m WHERE m.id = NEW."resourceId"
      AND m."projectId" = NEW."projectId" AND (m.active OR (TG_OP = 'UPDATE' AND m.id = OLD."resourceId")))) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Task dates and resource must fit the active project';
  END IF;
  IF TG_OP = 'UPDATE' AND (
    (NEW.id,NEW."tenantId",NEW."companyId",NEW."projectId",NEW.code,NEW.milestone) IS DISTINCT FROM
      (OLD.id,OLD."tenantId",OLD."companyId",OLD."projectId",OLD.code,OLD.milestone)
    OR EXISTS (SELECT FROM "ProjectTimesheet" e WHERE e."taskId" = NEW.id AND e.status <> 'rejected'
      AND e.date NOT BETWEEN NEW."startsOn" AND NEW."endsOn")
  ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Task changes must preserve its identity and registered time'; END IF;
  IF EXISTS (SELECT FROM "ProjectDependency" d JOIN "ProjectTask" p ON p.id = d."fromId"
    WHERE d."toId" = NEW.id AND (p."endsOn" > NEW."startsOn" OR (NEW.progress > 0 AND p.progress < 100)))
    OR EXISTS (SELECT FROM "ProjectDependency" d JOIN "ProjectTask" s ON s.id = d."toId"
      WHERE d."fromId" = NEW.id AND (NEW."endsOn" > s."startsOn" OR (s.progress > 0 AND NEW.progress < 100))) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Finish predecessors and preserve dependency dates';
  END IF;
  RETURN NEW;
END
$project$;
CREATE TRIGGER project_task_valid BEFORE INSERT OR UPDATE ON "ProjectTask" FOR EACH ROW EXECUTE FUNCTION project_task_guard();

CREATE FUNCTION project_dependency_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $project$
BEGIN
  PERFORM ledger_lock(NEW."companyId");
  IF NOT EXISTS (SELECT FROM "ProjectTask" p JOIN "ProjectTask" s ON s."projectId" = p."projectId"
    JOIN "Project" chart ON chart.id = p."projectId" AND chart.status = 'active'
    WHERE p.id = NEW."fromId" AND s.id = NEW."toId" AND chart.id = NEW."projectId"
      AND p."endsOn" <= s."startsOn" AND (s.progress = 0 OR p.progress = 100))
    OR EXISTS (
      WITH RECURSIVE reached(id) AS (
        SELECT NEW."toId" UNION SELECT d."toId" FROM "ProjectDependency" d JOIN reached ON reached.id = d."fromId"
        WHERE d."projectId" = NEW."projectId"
      ) SELECT FROM reached WHERE id = NEW."fromId"
    ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Dependency requires valid date order and no cycles'; END IF;
  RETURN NEW;
END
$project$;
CREATE TRIGGER project_dependency_valid BEFORE INSERT ON "ProjectDependency" FOR EACH ROW EXECUTE FUNCTION project_dependency_guard();

CREATE FUNCTION project_time_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $project$
DECLARE
  member "ProjectResource"%ROWTYPE;
  minutes_booked int;
BEGIN
  PERFORM ledger_lock(NEW."companyId");
  IF TG_OP = 'UPDATE' THEN
    IF OLD.status <> 'submitted' OR NEW.status NOT IN ('approved','rejected') OR NEW."decidedById" IS DISTINCT FROM org_actor()
      OR (to_jsonb(NEW) - ARRAY['status','decidedById','decidedAt']) IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['status','decidedById','decidedAt']) THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Only a submitted timesheet can be decided';
    END IF;
    RETURN NEW;
  END IF;
  SELECT * INTO member FROM "ProjectResource" m WHERE m."projectId" = NEW."projectId" AND m.id = NEW."resourceId" AND m.active;
  IF NOT FOUND OR member."hourlyCost" <> NEW."hourlyCost" OR NEW."actorId" IS DISTINCT FROM org_actor() OR NEW.status <> 'submitted'
    OR NOT EXISTS (SELECT FROM "ProjectTask" t JOIN "Project" p ON p.id = t."projectId"
      WHERE t.id = NEW."taskId" AND p.id = NEW."projectId" AND p.status = 'active' AND NOT t.milestone
      AND NEW.date BETWEEN t."startsOn" AND t."endsOn" AND (t."resourceId" IS NULL OR t."resourceId" = NEW."resourceId")
      AND NOT EXISTS (SELECT FROM "ProjectDependency" d JOIN "ProjectTask" parent ON parent.id = d."fromId"
        WHERE d."toId" = t.id AND parent.progress < 100)) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Time requires an eligible task and resource';
  END IF;
  SELECT coalesce(sum(e.minutes),0) INTO minutes_booked FROM "ProjectTimesheet" e
  JOIN "ProjectResource" m ON m.id = e."resourceId"
  WHERE e."tenantId" = NEW."tenantId" AND e."companyId" = NEW."companyId" AND e.date = NEW.date AND e.status <> 'rejected'
    AND (m.id = member.id OR (member."employeeId" IS NOT NULL AND m."employeeId" = member."employeeId"));
  IF minutes_booked + NEW.minutes > 1440 THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Registered time exceeds a day for the resource';
  END IF;
  RETURN NEW;
END
$project$;
CREATE TRIGGER project_time_valid BEFORE INSERT OR UPDATE ON "ProjectTimesheet" FOR EACH ROW EXECUTE FUNCTION project_time_guard();

CREATE FUNCTION project_profitability(tenant_arg uuid,company_arg uuid,project_arg uuid,first_day date,last_day date)
RETURNS TABLE(revenue text,expense text,profit text,"plannedRevenue" text,"plannedExpense" text,"approvedMinutes" integer,"approvedTimeCost" text)
LANGUAGE sql STABLE SECURITY DEFINER AS $project$
  WITH record AS (
    SELECT p.id,p."costCenterId" FROM "Project" p WHERE p."tenantId" = tenant_arg AND p."companyId" = company_arg
      AND p.id = project_arg AND project_record_scope(tenant_arg,company_arg,project_arg,'view')
  ), actual AS (
    SELECT a.type::text AS kind,CASE WHEN a.type = 'revenue' THEN l."baseCredit" - l."baseDebit"
      ELSE l."baseDebit" - l."baseCredit" END AS amount
    FROM record p JOIN "LedgerLine" l ON l."costCenterId" = p."costCenterId"
    JOIN "LedgerEntry" j ON j.id = l."entryId" AND j.status = 'posted'
    JOIN "LedgerAccount" a ON a.id = l."accountId" AND a.type IN ('revenue','expense')
    WHERE j."tenantId" = tenant_arg AND j."companyId" = company_arg AND j.date BETWEEN first_day AND last_day
      AND org_feature_permitted(tenant_arg,'accounting')
    UNION ALL
    SELECT e.kind::text,e.amount FROM record p JOIN "ProjectFinance" e ON e."projectId" = p.id
    WHERE e."settlementId" IS NOT NULL AND e.date BETWEEN first_day AND last_day AND org_feature_permitted(tenant_arg,'payments')
    UNION ALL
    SELECT e.kind::text,-e.amount FROM record p JOIN "ProjectFinance" e ON e."projectId" = p.id
    JOIN "TreasurySettlement" r ON r."reversesId" = e."settlementId"
    WHERE r.date BETWEEN first_day AND last_day AND org_feature_permitted(tenant_arg,'payments')
  ), totals AS (
    SELECT coalesce(sum(amount) FILTER (WHERE kind = 'revenue'),0)::numeric(24,4) AS income,
      coalesce(sum(amount) FILTER (WHERE kind = 'expense'),0)::numeric(24,4) AS outlay FROM actual
  ), planned AS (
    SELECT coalesce(sum(b.amount) FILTER (WHERE a.type = 'revenue'),0)::numeric(24,4) AS income,
      coalesce(sum(b.amount) FILTER (WHERE a.type = 'expense'),0)::numeric(24,4) AS outlay
    FROM record p JOIN "LedgerBudget" b ON b."costCenterId" = p."costCenterId"
    JOIN "LedgerAccount" a ON a.id = b."ledgerAccountId"
    JOIN "LedgerPeriod" f ON f.id = b."periodId" AND f.start <= last_day AND f.end >= first_day
    WHERE org_feature_permitted(tenant_arg,'accounting')
  ), worked AS (
    SELECT coalesce(sum(e.minutes),0)::integer AS minutes,coalesce(sum(e.cost),0)::numeric(24,4) AS cost
    FROM record p JOIN "ProjectTimesheet" e ON e."projectId" = p.id WHERE e.status = 'approved' AND e.date BETWEEN first_day AND last_day
  )
  SELECT t.income::text,t.outlay::text,(t.income - t.outlay)::text,b.income::text,b.outlay::text,w.minutes,w.cost::text
  FROM record CROSS JOIN totals t CROSS JOIN planned b CROSS JOIN worked w
$project$;

ALTER TABLE "Project" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Project" FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT,UPDATE ON "Project" TO erp_platform_organization;
CREATE POLICY project_read ON "Project" FOR SELECT TO erp_platform_organization USING (project_scope("tenantId","companyId","branchId",'view'));
CREATE POLICY project_insert ON "Project" FOR INSERT TO erp_platform_organization WITH CHECK (project_scope("tenantId","companyId","branchId",'manage'));
CREATE POLICY project_update ON "Project" FOR UPDATE TO erp_platform_organization USING (project_scope("tenantId","companyId","branchId",'manage'));

ALTER TABLE "ProjectResource" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ProjectResource" FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT,UPDATE ON "ProjectResource" TO erp_platform_organization;
CREATE POLICY project_read ON "ProjectResource" FOR SELECT TO erp_platform_organization USING (project_record_scope("tenantId","companyId","projectId",'view'));
CREATE POLICY project_insert ON "ProjectResource" FOR INSERT TO erp_platform_organization WITH CHECK (project_record_scope("tenantId","companyId","projectId",'manage'));
CREATE POLICY project_update ON "ProjectResource" FOR UPDATE TO erp_platform_organization USING (project_record_scope("tenantId","companyId","projectId",'manage'));

ALTER TABLE "ProjectTask" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ProjectTask" FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT,UPDATE ON "ProjectTask" TO erp_platform_organization;
CREATE POLICY project_read ON "ProjectTask" FOR SELECT TO erp_platform_organization USING (project_record_scope("tenantId","companyId","projectId",'view'));
CREATE POLICY project_insert ON "ProjectTask" FOR INSERT TO erp_platform_organization WITH CHECK (project_record_scope("tenantId","companyId","projectId",'work'));
CREATE POLICY project_update ON "ProjectTask" FOR UPDATE TO erp_platform_organization USING (project_record_scope("tenantId","companyId","projectId",'work'));

ALTER TABLE "ProjectDependency" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ProjectDependency" FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT,DELETE ON "ProjectDependency" TO erp_platform_organization;
CREATE POLICY project_read ON "ProjectDependency" FOR SELECT TO erp_platform_organization USING (project_record_scope("tenantId","companyId","projectId",'view'));
CREATE POLICY project_insert ON "ProjectDependency" FOR INSERT TO erp_platform_organization WITH CHECK (project_record_scope("tenantId","companyId","projectId",'work'));
CREATE POLICY project_delete ON "ProjectDependency" FOR DELETE TO erp_platform_organization USING (project_record_scope("tenantId","companyId","projectId",'work'));

ALTER TABLE "ProjectTimesheet" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ProjectTimesheet" FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT,UPDATE ON "ProjectTimesheet" TO erp_platform_organization;
CREATE POLICY project_read ON "ProjectTimesheet" FOR SELECT TO erp_platform_organization USING (project_record_scope("tenantId","companyId","projectId",'view'));
CREATE POLICY project_insert ON "ProjectTimesheet" FOR INSERT TO erp_platform_organization WITH CHECK (project_record_scope("tenantId","companyId","projectId",'work'));
CREATE POLICY project_update ON "ProjectTimesheet" FOR UPDATE TO erp_platform_organization USING (project_record_scope("tenantId","companyId","projectId",'approve'));

ALTER TABLE "ProjectFinance" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ProjectFinance" FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT ON "ProjectFinance" TO erp_platform_organization;
CREATE POLICY project_read ON "ProjectFinance" FOR SELECT TO erp_platform_organization USING (project_record_scope("tenantId","companyId","projectId",'view'));
CREATE POLICY project_insert ON "ProjectFinance" FOR INSERT TO erp_platform_organization WITH CHECK (project_record_scope("tenantId","companyId","projectId",'post'));

DO $scope$ DECLARE ns text := current_schema(); BEGIN
  EXECUTE format('ALTER FUNCTION project_scope(uuid,uuid,uuid,text,boolean) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION project_record_scope(uuid,uuid,uuid,text) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION project_employees(uuid,uuid,uuid) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION project_profitability(uuid,uuid,uuid,date,date) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION project_guard() SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION project_resource_guard() SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION project_task_guard() SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION project_dependency_guard() SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION project_time_guard() SET search_path TO pg_catalog, %I',ns);
END $scope$;
REVOKE ALL ON FUNCTION project_scope(uuid,uuid,uuid,text,boolean),
  project_record_scope(uuid,uuid,uuid,text),
  project_employees(uuid,uuid,uuid),
  project_profitability(uuid,uuid,uuid,date,date),
  project_guard(),
  project_resource_guard(),
  project_task_guard(),
  project_dependency_guard(),
  project_time_guard() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION project_scope(uuid,uuid,uuid,text,boolean),
  project_record_scope(uuid,uuid,uuid,text),
  project_employees(uuid,uuid,uuid),
  project_profitability(uuid,uuid,uuid,date,date) TO erp_platform_organization;

INSERT INTO "OrgRole"(id,"tenantId",code,name,"nameArabic",permissions)
SELECT gen_random_uuid(),id,'project-operator','Project Operator','منسق المشروع',
  ARRAY['workspace.read','projects.view','projects.work'] FROM "OrgTenant" ON CONFLICT ("tenantId",code) DO NOTHING;

COMMIT;
