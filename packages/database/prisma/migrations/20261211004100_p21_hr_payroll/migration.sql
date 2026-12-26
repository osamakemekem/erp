BEGIN;

ALTER TYPE "TreasurySettlementKind" ADD VALUE 'payroll';
ALTER TYPE "TreasurySettlementKind" ADD VALUE 'employeeLoan';

-- CreateEnum
CREATE TYPE "HrAttendanceStatus" AS ENUM ('present', 'absent', 'excused');

-- CreateEnum
CREATE TYPE "HrLeaveStatus" AS ENUM ('requested', 'approved', 'rejected', 'cancelled');

-- CreateEnum
CREATE TYPE "HrPayComponentKind" AS ENUM ('earning', 'deduction');

-- CreateEnum
CREATE TYPE "HrPayComponentFormula" AS ENUM ('fixed', 'percentage');

-- CreateEnum
CREATE TYPE "HrLoanKind" AS ENUM ('loan', 'advance');

-- CreateEnum
CREATE TYPE "HrPayrollStatus" AS ENUM ('draft', 'calculated', 'approved', 'posted', 'paid');

-- CreateTable
CREATE TABLE "HrDepartment" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "code" VARCHAR(24) NOT NULL,
    "name" VARCHAR(120) NOT NULL,

    CONSTRAINT "HrDepartment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HrPosition" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "departmentId" UUID NOT NULL,
    "code" VARCHAR(24) NOT NULL,
    "name" VARCHAR(120) NOT NULL,

    CONSTRAINT "HrPosition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HrShift" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "code" VARCHAR(24) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "startMinute" INTEGER NOT NULL,
    "durationMinutes" INTEGER NOT NULL,
    "unpaidBreakMinutes" INTEGER NOT NULL DEFAULT 0,
    "weekdays" INTEGER[],

    CONSTRAINT "HrShift_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HrEmployee" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "positionId" UUID NOT NULL,
    "code" VARCHAR(24) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "email" VARCHAR(254),
    "phone" VARCHAR(32),
    "hiredOn" DATE NOT NULL,
    "endedOn" DATE,

    CONSTRAINT "HrEmployee_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HrEmployeeDocument" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "category" VARCHAR(40) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "mimeType" VARCHAR(40) NOT NULL,
    "content" TEXT NOT NULL,
    "expiresOn" DATE,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HrEmployeeDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HrPayStructure" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "code" VARCHAR(24) NOT NULL,
    "name" VARCHAR(120) NOT NULL,

    CONSTRAINT "HrPayStructure_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HrPayComponent" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "structureId" UUID NOT NULL,
    "code" VARCHAR(24) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "kind" "HrPayComponentKind" NOT NULL,
    "formula" "HrPayComponentFormula" NOT NULL,
    "value" DECIMAL(19,4) NOT NULL,
    "accountId" UUID,

    CONSTRAINT "HrPayComponent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HrContract" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "structureId" UUID NOT NULL,
    "shiftId" UUID NOT NULL,
    "reference" VARCHAR(96) NOT NULL,
    "startsOn" DATE NOT NULL,
    "endsOn" DATE,
    "monthlySalary" DECIMAL(19,4) NOT NULL,
    "overtimeHourly" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "deductAbsence" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "HrContract_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HrAttendanceDevice" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "code" VARCHAR(24) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "provider" VARCHAR(32) NOT NULL,
    "credential" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "HrAttendanceDevice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HrAttendanceDelivery" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "deviceId" UUID NOT NULL,
    "deliveryId" VARCHAR(96) NOT NULL,
    "fingerprint" CHAR(64) NOT NULL,
    "accepted" INTEGER NOT NULL,
    "receivedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HrAttendanceDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HrAttendanceDay" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "deviceId" UUID,
    "date" DATE NOT NULL,
    "clockIn" TIMESTAMPTZ(3),
    "clockOut" TIMESTAMPTZ(3),
    "workedMinutes" INTEGER NOT NULL,
    "status" "HrAttendanceStatus" NOT NULL,
    "overtimeApprovedMinutes" INTEGER NOT NULL DEFAULT 0,
    "reference" VARCHAR(120) NOT NULL,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HrAttendanceDay_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HrLeave" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "startsOn" DATE NOT NULL,
    "endsOn" DATE NOT NULL,
    "kind" VARCHAR(40) NOT NULL,
    "paid" BOOLEAN NOT NULL,
    "reference" VARCHAR(120) NOT NULL,
    "status" "HrLeaveStatus" NOT NULL DEFAULT 'requested',
    "decidedAt" TIMESTAMPTZ(3),
    "decidedById" UUID,

    CONSTRAINT "HrLeave_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HrLoan" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "kind" "HrLoanKind" NOT NULL,
    "date" DATE NOT NULL,
    "reference" VARCHAR(80) NOT NULL,
    "amount" DECIMAL(19,4) NOT NULL,
    "remaining" DECIMAL(19,4) NOT NULL,
    "installment" DECIMAL(19,4) NOT NULL,
    "receivableAccountId" UUID NOT NULL,
    "settlementId" UUID NOT NULL,
    "idempotencyKey" UUID NOT NULL,
    "fingerprint" CHAR(64) NOT NULL,

    CONSTRAINT "HrLoan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HrPayrollRun" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "startsOn" DATE NOT NULL,
    "endsOn" DATE NOT NULL,
    "reference" VARCHAR(80) NOT NULL,
    "status" "HrPayrollStatus" NOT NULL DEFAULT 'draft',
    "journalId" UUID NOT NULL,
    "expenseAccountId" UUID NOT NULL,
    "payableAccountId" UUID NOT NULL,
    "payrollEntryId" UUID,
    "settlementId" UUID,
    "createdById" UUID NOT NULL,
    "approvedById" UUID,
    "approvedAt" TIMESTAMPTZ(3),
    "postedOn" DATE,
    "paidOn" DATE,
    "idempotencyKey" UUID NOT NULL,
    "fingerprint" CHAR(64) NOT NULL,
    "calculationDigest" CHAR(64),
    "postingFingerprint" CHAR(64),
    "paymentFingerprint" CHAR(64),

    CONSTRAINT "HrPayrollRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HrPayslip" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "runId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "employeeName" VARCHAR(160) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "base" DECIMAL(19,4) NOT NULL,
    "gross" DECIMAL(19,4) NOT NULL,
    "deductions" DECIMAL(19,4) NOT NULL,
    "net" DECIMAL(19,4) NOT NULL,
    "snapshot" JSONB NOT NULL,

    CONSTRAINT "HrPayslip_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "HrDepartment_tenantId_companyId_id_key" ON "HrDepartment"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "HrDepartment_tenantId_companyId_code_key" ON "HrDepartment"("tenantId", "companyId", "code");

-- CreateIndex
CREATE INDEX "HrPosition_tenantId_companyId_departmentId_idx" ON "HrPosition"("tenantId", "companyId", "departmentId");

-- CreateIndex
CREATE UNIQUE INDEX "HrPosition_tenantId_companyId_id_key" ON "HrPosition"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "HrPosition_tenantId_companyId_code_key" ON "HrPosition"("tenantId", "companyId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "HrShift_tenantId_companyId_id_key" ON "HrShift"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "HrShift_tenantId_companyId_code_key" ON "HrShift"("tenantId", "companyId", "code");

-- CreateIndex
CREATE INDEX "HrEmployee_tenantId_companyId_branchId_idx" ON "HrEmployee"("tenantId", "companyId", "branchId");

-- CreateIndex
CREATE INDEX "HrEmployee_tenantId_companyId_positionId_idx" ON "HrEmployee"("tenantId", "companyId", "positionId");

-- CreateIndex
CREATE UNIQUE INDEX "HrEmployee_tenantId_companyId_id_key" ON "HrEmployee"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "HrEmployee_tenantId_companyId_code_key" ON "HrEmployee"("tenantId", "companyId", "code");

-- CreateIndex
CREATE INDEX "HrEmployeeDocument_tenantId_companyId_employeeId_idx" ON "HrEmployeeDocument"("tenantId", "companyId", "employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "HrEmployeeDocument_tenantId_companyId_id_key" ON "HrEmployeeDocument"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "HrPayStructure_tenantId_companyId_id_key" ON "HrPayStructure"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "HrPayStructure_tenantId_companyId_code_key" ON "HrPayStructure"("tenantId", "companyId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "HrPayComponent_tenantId_companyId_id_key" ON "HrPayComponent"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "HrPayComponent_tenantId_companyId_structureId_code_key" ON "HrPayComponent"("tenantId", "companyId", "structureId", "code");

-- CreateIndex
CREATE INDEX "HrContract_tenantId_companyId_shiftId_idx" ON "HrContract"("tenantId", "companyId", "shiftId");

-- CreateIndex
CREATE INDEX "HrContract_tenantId_companyId_structureId_idx" ON "HrContract"("tenantId", "companyId", "structureId");

-- CreateIndex
CREATE UNIQUE INDEX "HrContract_tenantId_companyId_id_key" ON "HrContract"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "HrContract_tenantId_companyId_employeeId_startsOn_key" ON "HrContract"("tenantId", "companyId", "employeeId", "startsOn");

-- CreateIndex
CREATE INDEX "HrAttendanceDevice_tenantId_companyId_branchId_idx" ON "HrAttendanceDevice"("tenantId", "companyId", "branchId");

-- CreateIndex
CREATE UNIQUE INDEX "HrAttendanceDevice_tenantId_companyId_id_key" ON "HrAttendanceDevice"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "HrAttendanceDevice_tenantId_companyId_code_key" ON "HrAttendanceDevice"("tenantId", "companyId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "HrAttendanceDelivery_tenantId_companyId_id_key" ON "HrAttendanceDelivery"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "HrAttendanceDelivery_deviceId_deliveryId_key" ON "HrAttendanceDelivery"("deviceId", "deliveryId");

-- CreateIndex
CREATE INDEX "HrAttendanceDay_tenantId_companyId_deviceId_idx" ON "HrAttendanceDay"("tenantId", "companyId", "deviceId");

-- CreateIndex
CREATE UNIQUE INDEX "HrAttendanceDay_tenantId_companyId_id_key" ON "HrAttendanceDay"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "HrAttendanceDay_tenantId_companyId_employeeId_date_key" ON "HrAttendanceDay"("tenantId", "companyId", "employeeId", "date");

-- CreateIndex
CREATE INDEX "HrLeave_tenantId_companyId_employeeId_startsOn_idx" ON "HrLeave"("tenantId", "companyId", "employeeId", "startsOn");

-- CreateIndex
CREATE UNIQUE INDEX "HrLeave_tenantId_companyId_id_key" ON "HrLeave"("tenantId", "companyId", "id");

-- CreateIndex
CREATE INDEX "HrLoan_tenantId_companyId_employeeId_date_idx" ON "HrLoan"("tenantId", "companyId", "employeeId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "HrLoan_tenantId_companyId_id_key" ON "HrLoan"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "HrLoan_tenantId_companyId_idempotencyKey_key" ON "HrLoan"("tenantId", "companyId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "HrLoan_tenantId_companyId_settlementId_key" ON "HrLoan"("tenantId", "companyId", "settlementId");

-- CreateIndex
CREATE UNIQUE INDEX "HrPayrollRun_tenantId_companyId_id_key" ON "HrPayrollRun"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "HrPayrollRun_tenantId_companyId_idempotencyKey_key" ON "HrPayrollRun"("tenantId", "companyId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "HrPayrollRun_tenantId_companyId_branchId_startsOn_key" ON "HrPayrollRun"("tenantId", "companyId", "branchId", "startsOn");

-- CreateIndex
CREATE UNIQUE INDEX "HrPayrollRun_tenantId_companyId_payrollEntryId_key" ON "HrPayrollRun"("tenantId", "companyId", "payrollEntryId");

-- CreateIndex
CREATE UNIQUE INDEX "HrPayrollRun_tenantId_companyId_settlementId_key" ON "HrPayrollRun"("tenantId", "companyId", "settlementId");

-- CreateIndex
CREATE INDEX "HrPayslip_tenantId_companyId_employeeId_idx" ON "HrPayslip"("tenantId", "companyId", "employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "HrPayslip_tenantId_companyId_id_key" ON "HrPayslip"("tenantId", "companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "HrPayslip_tenantId_companyId_runId_employeeId_key" ON "HrPayslip"("tenantId", "companyId", "runId", "employeeId");

-- AddForeignKey
ALTER TABLE "HrDepartment" ADD CONSTRAINT "HrDepartment_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HrPosition" ADD CONSTRAINT "HrPosition_tenantId_companyId_departmentId_fkey" FOREIGN KEY ("tenantId", "companyId", "departmentId") REFERENCES "HrDepartment"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HrShift" ADD CONSTRAINT "HrShift_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HrEmployee" ADD CONSTRAINT "HrEmployee_tenantId_companyId_branchId_fkey" FOREIGN KEY ("tenantId", "companyId", "branchId") REFERENCES "OrgBranch"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HrEmployee" ADD CONSTRAINT "HrEmployee_tenantId_companyId_positionId_fkey" FOREIGN KEY ("tenantId", "companyId", "positionId") REFERENCES "HrPosition"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HrEmployeeDocument" ADD CONSTRAINT "HrEmployeeDocument_tenantId_companyId_employeeId_fkey" FOREIGN KEY ("tenantId", "companyId", "employeeId") REFERENCES "HrEmployee"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HrPayStructure" ADD CONSTRAINT "HrPayStructure_tenantId_companyId_fkey" FOREIGN KEY ("tenantId", "companyId") REFERENCES "OrgCompany"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HrPayComponent" ADD CONSTRAINT "HrPayComponent_tenantId_companyId_structureId_fkey" FOREIGN KEY ("tenantId", "companyId", "structureId") REFERENCES "HrPayStructure"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HrPayComponent" ADD CONSTRAINT "HrPayComponent_tenantId_companyId_accountId_fkey" FOREIGN KEY ("tenantId", "companyId", "accountId") REFERENCES "LedgerAccount"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HrContract" ADD CONSTRAINT "HrContract_tenantId_companyId_employeeId_fkey" FOREIGN KEY ("tenantId", "companyId", "employeeId") REFERENCES "HrEmployee"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HrContract" ADD CONSTRAINT "HrContract_tenantId_companyId_structureId_fkey" FOREIGN KEY ("tenantId", "companyId", "structureId") REFERENCES "HrPayStructure"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HrContract" ADD CONSTRAINT "HrContract_tenantId_companyId_shiftId_fkey" FOREIGN KEY ("tenantId", "companyId", "shiftId") REFERENCES "HrShift"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HrAttendanceDevice" ADD CONSTRAINT "HrAttendanceDevice_tenantId_companyId_branchId_fkey" FOREIGN KEY ("tenantId", "companyId", "branchId") REFERENCES "OrgBranch"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HrAttendanceDevice" ADD CONSTRAINT "HrAttendanceDevice_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "AuthIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HrAttendanceDelivery" ADD CONSTRAINT "HrAttendanceDelivery_tenantId_companyId_deviceId_fkey" FOREIGN KEY ("tenantId", "companyId", "deviceId") REFERENCES "HrAttendanceDevice"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HrAttendanceDay" ADD CONSTRAINT "HrAttendanceDay_tenantId_companyId_employeeId_fkey" FOREIGN KEY ("tenantId", "companyId", "employeeId") REFERENCES "HrEmployee"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HrAttendanceDay" ADD CONSTRAINT "HrAttendanceDay_tenantId_companyId_deviceId_fkey" FOREIGN KEY ("tenantId", "companyId", "deviceId") REFERENCES "HrAttendanceDevice"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HrLeave" ADD CONSTRAINT "HrLeave_tenantId_companyId_employeeId_fkey" FOREIGN KEY ("tenantId", "companyId", "employeeId") REFERENCES "HrEmployee"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HrLeave" ADD CONSTRAINT "HrLeave_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "AuthIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HrLoan" ADD CONSTRAINT "HrLoan_tenantId_companyId_employeeId_fkey" FOREIGN KEY ("tenantId", "companyId", "employeeId") REFERENCES "HrEmployee"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HrLoan" ADD CONSTRAINT "HrLoan_tenantId_companyId_receivableAccountId_fkey" FOREIGN KEY ("tenantId", "companyId", "receivableAccountId") REFERENCES "LedgerAccount"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HrLoan" ADD CONSTRAINT "HrLoan_tenantId_companyId_settlementId_fkey" FOREIGN KEY ("tenantId", "companyId", "settlementId") REFERENCES "TreasurySettlement"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HrPayrollRun" ADD CONSTRAINT "HrPayrollRun_tenantId_companyId_branchId_fkey" FOREIGN KEY ("tenantId", "companyId", "branchId") REFERENCES "OrgBranch"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HrPayrollRun" ADD CONSTRAINT "HrPayrollRun_tenantId_companyId_journalId_fkey" FOREIGN KEY ("tenantId", "companyId", "journalId") REFERENCES "LedgerJournal"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HrPayrollRun" ADD CONSTRAINT "HrPayrollRun_tenantId_companyId_expenseAccountId_fkey" FOREIGN KEY ("tenantId", "companyId", "expenseAccountId") REFERENCES "LedgerAccount"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HrPayrollRun" ADD CONSTRAINT "HrPayrollRun_tenantId_companyId_payableAccountId_fkey" FOREIGN KEY ("tenantId", "companyId", "payableAccountId") REFERENCES "LedgerAccount"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HrPayrollRun" ADD CONSTRAINT "HrPayrollRun_tenantId_companyId_payrollEntryId_fkey" FOREIGN KEY ("tenantId", "companyId", "payrollEntryId") REFERENCES "LedgerEntry"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HrPayrollRun" ADD CONSTRAINT "HrPayrollRun_tenantId_companyId_settlementId_fkey" FOREIGN KEY ("tenantId", "companyId", "settlementId") REFERENCES "TreasurySettlement"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HrPayrollRun" ADD CONSTRAINT "HrPayrollRun_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "AuthIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HrPayrollRun" ADD CONSTRAINT "HrPayrollRun_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "AuthIdentity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HrPayslip" ADD CONSTRAINT "HrPayslip_tenantId_companyId_runId_fkey" FOREIGN KEY ("tenantId", "companyId", "runId") REFERENCES "HrPayrollRun"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HrPayslip" ADD CONSTRAINT "HrPayslip_tenantId_companyId_employeeId_fkey" FOREIGN KEY ("tenantId", "companyId", "employeeId") REFERENCES "HrEmployee"("tenantId", "companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION hr_scope(tenant_arg uuid, company_arg uuid, branch_arg uuid, action_arg text, discover_arg boolean DEFAULT false)
RETURNS boolean LANGUAGE sql STABLE AS $hr$
  SELECT tenant_arg = org_tenant() AND company_arg = org_company()
    AND org_feature_permitted(tenant_arg,'hr')
    AND org_can(tenant_arg,'hr.view',company_arg,branch_arg,discover_arg)
    AND (action_arg = 'view' OR org_can(tenant_arg,'hr.' || action_arg,company_arg,branch_arg,discover_arg))
$hr$;

CREATE FUNCTION hr_employee_scope(tenant_arg uuid, company_arg uuid, employee_arg uuid, action_arg text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $hr$
  SELECT EXISTS(SELECT FROM "HrEmployee" e WHERE e."tenantId" = tenant_arg AND e."companyId" = company_arg AND e.id = employee_arg
    AND hr_scope(tenant_arg,company_arg,e."branchId",action_arg))
$hr$;

CREATE FUNCTION hr_device_scope(tenant_arg uuid, company_arg uuid, device_arg uuid, action_arg text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $hr$
  SELECT EXISTS(SELECT FROM "HrAttendanceDevice" d WHERE d."tenantId" = tenant_arg AND d."companyId" = company_arg AND d.id = device_arg
    AND hr_scope(tenant_arg,company_arg,d."branchId",action_arg))
$hr$;

CREATE FUNCTION hr_run_scope(tenant_arg uuid, company_arg uuid, run_arg uuid, editable boolean DEFAULT false)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $hr$
  SELECT EXISTS(SELECT FROM "HrPayrollRun" r WHERE r."tenantId" = tenant_arg AND r."companyId" = company_arg AND r.id = run_arg
    AND hr_scope(tenant_arg,company_arg,r."branchId",'payroll') AND (NOT editable OR r.status IN ('draft','calculated')))
$hr$;

CREATE FUNCTION hr_scheduled_minutes(tenant_arg uuid, company_arg uuid, employee_arg uuid, day_arg date)
RETURNS TABLE(scheduled integer,break_minutes integer) LANGUAGE sql STABLE SECURITY DEFINER AS $hr$
  SELECT CASE WHEN extract(dow FROM day_arg)::integer = ANY(s.weekdays) THEN s."durationMinutes" - s."unpaidBreakMinutes" ELSE 0 END,
    s."unpaidBreakMinutes" FROM "HrContract" c
  JOIN "HrShift" s ON s."tenantId" = c."tenantId" AND s."companyId" = c."companyId" AND s.id = c."shiftId"
  WHERE c."tenantId" = tenant_arg AND c."companyId" = company_arg AND c."employeeId" = employee_arg
    AND c."startsOn" <= day_arg AND (c."endsOn" IS NULL OR c."endsOn" >= day_arg)
    AND (hr_employee_scope(tenant_arg,company_arg,employee_arg,'attendance')
      OR hr_employee_scope(tenant_arg,company_arg,employee_arg,'approve'))
  ORDER BY c."startsOn" DESC LIMIT 1
$hr$;

ALTER TABLE "HrShift" ADD CONSTRAINT hr_shift_times CHECK (
  "startMinute" BETWEEN 0 AND 1439 AND "durationMinutes" BETWEEN 1 AND 1440 AND "unpaidBreakMinutes" BETWEEN 0 AND "durationMinutes" - 1
  AND cardinality(weekdays) BETWEEN 1 AND 7 AND weekdays <@ ARRAY[0,1,2,3,4,5,6]
);
ALTER TABLE "HrEmployee" ADD CONSTRAINT hr_employee_dates CHECK ("endedOn" IS NULL OR "endedOn" >= "hiredOn");
ALTER TABLE "HrContract" ADD CONSTRAINT hr_contract_values CHECK (
  "monthlySalary" > 0 AND "overtimeHourly" >= 0 AND ("endsOn" IS NULL OR "endsOn" >= "startsOn")
);
ALTER TABLE "HrPayComponent" ADD CONSTRAINT hr_component_value CHECK (
  value > 0 AND (formula <> 'percentage' OR value <= 100) AND (kind = 'deduction') = ("accountId" IS NOT NULL)
);
ALTER TABLE "HrAttendanceDay" ADD CONSTRAINT hr_attendance_work CHECK (
  "workedMinutes" BETWEEN 0 AND 1440 AND "overtimeApprovedMinutes" BETWEEN 0 AND "workedMinutes"
  AND ((status = 'present' AND "clockIn" IS NOT NULL AND "clockOut" IS NOT NULL AND "clockIn" < "clockOut")
    OR (status <> 'present' AND "clockIn" IS NULL AND "clockOut" IS NULL AND "workedMinutes" = 0))
);
ALTER TABLE "HrLeave" ADD CONSTRAINT hr_leave_dates CHECK (
  "startsOn" <= "endsOn" AND ((status = 'requested' AND "decidedAt" IS NULL AND "decidedById" IS NULL)
    OR (status <> 'requested' AND "decidedAt" IS NOT NULL AND "decidedById" IS NOT NULL))
);
ALTER TABLE "HrLoan" ADD CONSTRAINT hr_loan_balance CHECK (
  amount > 0 AND installment BETWEEN 0.0001 AND amount AND remaining BETWEEN 0 AND amount
);
ALTER TABLE "HrPayrollRun" ADD CONSTRAINT hr_payroll_month CHECK (
  "startsOn" = date_trunc('month',"startsOn")::date AND "endsOn" = ("startsOn" + INTERVAL '1 month - 1 day')::date
  AND "expenseAccountId" <> "payableAccountId"
);
ALTER TABLE "HrPayrollRun" ADD CONSTRAINT hr_payroll_status CHECK (
  (status IN ('approved','posted','paid')) = ("approvedAt" IS NOT NULL AND "approvedById" IS NOT NULL)
  AND (status IN ('posted','paid')) = ("payrollEntryId" IS NOT NULL AND "postedOn" IS NOT NULL)
  AND (status = 'paid') = ("paidOn" IS NOT NULL)
);
ALTER TABLE "HrPayslip" ADD CONSTRAINT hr_payslip_totals CHECK (base >= 0 AND gross >= base AND deductions >= 0 AND net >= 0 AND gross = deductions + net);

CREATE FUNCTION hr_period_unlocked(tenant_arg uuid,company_arg uuid,employee_arg uuid,first_day date,last_day date)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $hr$
  SELECT NOT EXISTS(SELECT FROM "HrEmployee" e JOIN "HrPayrollRun" r
    ON r."tenantId" = e."tenantId" AND r."companyId" = e."companyId" AND r."branchId" = e."branchId"
    WHERE e."tenantId" = tenant_arg AND e."companyId" = company_arg AND e.id = employee_arg
      AND r."startsOn" <= last_day AND r."endsOn" >= first_day AND r.status IN ('approved','posted','paid'))
$hr$;

CREATE FUNCTION hr_attendance_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $hr$
BEGIN
  PERFORM ledger_lock(NEW."companyId");
  IF NOT hr_period_unlocked(NEW."tenantId",NEW."companyId",NEW."employeeId",NEW.date,NEW.date) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Approved payroll has locked this attendance date';
  END IF;
  RETURN NEW;
END
$hr$;
CREATE TRIGGER hr_attendance_valid BEFORE INSERT OR UPDATE ON "HrAttendanceDay" FOR EACH ROW EXECUTE FUNCTION hr_attendance_guard();

CREATE FUNCTION hr_contract_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $hr$
BEGIN
  PERFORM ledger_lock(NEW."companyId");
  IF TG_OP = 'UPDATE' THEN
    IF (to_jsonb(NEW) - 'endsOn') IS DISTINCT FROM (to_jsonb(OLD) - 'endsOn') OR NEW."endsOn" IS NULL
      OR (OLD."endsOn" IS NOT NULL AND NEW."endsOn" >= OLD."endsOn")
      OR NOT hr_period_unlocked(NEW."tenantId",NEW."companyId",NEW."employeeId",NEW."endsOn" + 1,coalesce(OLD."endsOn",'infinity'::date)) THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Contract amendments cannot change approved payroll or extend an existing term';
    END IF;
    RETURN NEW;
  END IF;
  IF NOT hr_period_unlocked(NEW."tenantId",NEW."companyId",NEW."employeeId",NEW."startsOn",coalesce(NEW."endsOn",'infinity'::date))
    OR EXISTS (SELECT FROM "HrContract" c WHERE c."tenantId" = NEW."tenantId" AND c."companyId" = NEW."companyId"
    AND c."employeeId" = NEW."employeeId" AND c."startsOn" <= coalesce(NEW."endsOn",'infinity'::date)
    AND coalesce(c."endsOn",'infinity'::date) >= NEW."startsOn") THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Contracts cannot overlap each other or approved payroll';
  END IF;
  RETURN NEW;
END
$hr$;
CREATE TRIGGER hr_contract_valid BEFORE INSERT OR UPDATE ON "HrContract" FOR EACH ROW EXECUTE FUNCTION hr_contract_guard();

CREATE FUNCTION hr_leave_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $hr$
BEGIN
  PERFORM ledger_lock(NEW."companyId");
  IF (NEW.status = 'approved' OR (TG_OP = 'UPDATE' AND OLD.status = 'approved'))
    AND (NOT hr_period_unlocked(NEW."tenantId",NEW."companyId",NEW."employeeId",NEW."startsOn",NEW."endsOn")
    OR EXISTS (SELECT FROM "HrLeave" l WHERE l."tenantId" = NEW."tenantId" AND l."companyId" = NEW."companyId"
    AND l."employeeId" = NEW."employeeId" AND l.id <> NEW.id AND l.status = 'approved'
    AND l."startsOn" <= NEW."endsOn" AND l."endsOn" >= NEW."startsOn")) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Leave overlaps approved leave or approved payroll';
  END IF;
  RETURN NEW;
END
$hr$;
CREATE TRIGGER hr_leave_valid BEFORE INSERT OR UPDATE ON "HrLeave" FOR EACH ROW EXECUTE FUNCTION hr_leave_guard();

CREATE FUNCTION hr_ledger_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $hr$
BEGIN
  IF NEW."reversesId" IS NOT NULL AND EXISTS (SELECT FROM "LedgerEntry" e
    WHERE e.id = NEW."reversesId" AND (e."sourceType" = 'payroll' OR EXISTS (
      SELECT FROM "TreasurySettlement" s WHERE s."ledgerEntryId" = e.id AND
        (EXISTS (SELECT FROM "HrPayrollRun" r WHERE r."settlementId" = s.id) OR EXISTS (SELECT FROM "HrLoan" l WHERE l."settlementId" = s.id))
    ))) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Payroll entries are protected by the payroll subledger'; END IF;
  IF NEW."sourceType" = 'payroll' AND NOT EXISTS (
    SELECT FROM "HrPayrollRun" r WHERE r."tenantId" = NEW."tenantId" AND r."companyId" = NEW."companyId"
      AND r.id = NEW."sourceId" AND r.status = 'approved' AND hr_scope(r."tenantId",r."companyId",r."branchId",'post')
  ) THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Payroll entries require an approved payroll run'; END IF;
  RETURN NEW;
END
$hr$;
CREATE TRIGGER hr_ledger_link BEFORE INSERT OR UPDATE ON "LedgerEntry" FOR EACH ROW EXECUTE FUNCTION hr_ledger_guard();

CREATE FUNCTION hr_treasury_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $hr$
BEGIN
  IF NEW."reversesId" IS NOT NULL AND (EXISTS (SELECT FROM "HrPayrollRun" r WHERE r."settlementId" = NEW."reversesId")
    OR EXISTS (SELECT FROM "HrLoan" l WHERE l."settlementId" = NEW."reversesId")) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Payroll and loan disbursements are protected by the payroll subledger';
  END IF;
  RETURN NEW;
END
$hr$;
CREATE TRIGGER hr_treasury_link BEFORE INSERT ON "TreasurySettlement" FOR EACH ROW EXECUTE FUNCTION hr_treasury_guard();

ALTER TABLE "HrDepartment" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "HrDepartment" FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON "HrDepartment" TO erp_platform_organization;
CREATE POLICY hr_read ON "HrDepartment" FOR SELECT TO erp_platform_organization USING (hr_scope("tenantId","companyId",NULL,'view',true));
CREATE POLICY hr_insert ON "HrDepartment" FOR INSERT TO erp_platform_organization WITH CHECK (hr_scope("tenantId","companyId",NULL,'manage'));

ALTER TABLE "HrPosition" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "HrPosition" FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON "HrPosition" TO erp_platform_organization;
CREATE POLICY hr_read ON "HrPosition" FOR SELECT TO erp_platform_organization USING (hr_scope("tenantId","companyId",NULL,'view',true));
CREATE POLICY hr_insert ON "HrPosition" FOR INSERT TO erp_platform_organization WITH CHECK (hr_scope("tenantId","companyId",NULL,'manage'));

ALTER TABLE "HrShift" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "HrShift" FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON "HrShift" TO erp_platform_organization;
CREATE POLICY hr_read ON "HrShift" FOR SELECT TO erp_platform_organization USING (hr_scope("tenantId","companyId",NULL,'view',true));
CREATE POLICY hr_insert ON "HrShift" FOR INSERT TO erp_platform_organization WITH CHECK (hr_scope("tenantId","companyId",NULL,'manage'));

ALTER TABLE "HrEmployee" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "HrEmployee" FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON "HrEmployee" TO erp_platform_organization;
CREATE POLICY hr_read ON "HrEmployee" FOR SELECT TO erp_platform_organization USING (hr_scope("tenantId","companyId","branchId",'view'));
CREATE POLICY hr_insert ON "HrEmployee" FOR INSERT TO erp_platform_organization WITH CHECK (hr_scope("tenantId","companyId","branchId",'manage'));
CREATE POLICY hr_update ON "HrEmployee" FOR UPDATE TO erp_platform_organization USING (hr_scope("tenantId","companyId","branchId",'manage'));

ALTER TABLE "HrEmployeeDocument" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "HrEmployeeDocument" FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON "HrEmployeeDocument" TO erp_platform_organization;
CREATE POLICY hr_read ON "HrEmployeeDocument" FOR SELECT TO erp_platform_organization USING (hr_employee_scope("tenantId","companyId","employeeId",'manage'));
CREATE POLICY hr_insert ON "HrEmployeeDocument" FOR INSERT TO erp_platform_organization WITH CHECK (hr_employee_scope("tenantId","companyId","employeeId",'manage'));

ALTER TABLE "HrPayStructure" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "HrPayStructure" FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON "HrPayStructure" TO erp_platform_organization;
CREATE POLICY hr_read ON "HrPayStructure" FOR SELECT TO erp_platform_organization USING (hr_scope("tenantId","companyId",NULL,'payroll',true));
CREATE POLICY hr_insert ON "HrPayStructure" FOR INSERT TO erp_platform_organization WITH CHECK (hr_scope("tenantId","companyId",NULL,'payroll'));

ALTER TABLE "HrPayComponent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "HrPayComponent" FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON "HrPayComponent" TO erp_platform_organization;
CREATE POLICY hr_read ON "HrPayComponent" FOR SELECT TO erp_platform_organization USING (hr_scope("tenantId","companyId",NULL,'payroll',true));
CREATE POLICY hr_insert ON "HrPayComponent" FOR INSERT TO erp_platform_organization WITH CHECK (hr_scope("tenantId","companyId",NULL,'payroll'));

ALTER TABLE "HrContract" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "HrContract" FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON "HrContract" TO erp_platform_organization;
CREATE POLICY hr_read ON "HrContract" FOR SELECT TO erp_platform_organization USING (hr_employee_scope("tenantId","companyId","employeeId",'payroll'));
CREATE POLICY hr_insert ON "HrContract" FOR INSERT TO erp_platform_organization WITH CHECK (hr_employee_scope("tenantId","companyId","employeeId",'payroll'));
CREATE POLICY hr_update ON "HrContract" FOR UPDATE TO erp_platform_organization USING (hr_employee_scope("tenantId","companyId","employeeId",'payroll'));

ALTER TABLE "HrAttendanceDevice" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "HrAttendanceDevice" FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON "HrAttendanceDevice" TO erp_platform_organization;
CREATE POLICY hr_read ON "HrAttendanceDevice" FOR SELECT TO erp_platform_organization USING (hr_scope("tenantId","companyId","branchId",'attendance'));
CREATE POLICY hr_insert ON "HrAttendanceDevice" FOR INSERT TO erp_platform_organization WITH CHECK (hr_scope("tenantId","companyId","branchId",'manage'));
CREATE POLICY hr_update ON "HrAttendanceDevice" FOR UPDATE TO erp_platform_organization USING (hr_scope("tenantId","companyId","branchId",'manage'));

ALTER TABLE "HrAttendanceDelivery" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "HrAttendanceDelivery" FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON "HrAttendanceDelivery" TO erp_platform_organization;
CREATE POLICY hr_read ON "HrAttendanceDelivery" FOR SELECT TO erp_platform_organization USING (hr_device_scope("tenantId","companyId","deviceId",'attendance'));
CREATE POLICY hr_insert ON "HrAttendanceDelivery" FOR INSERT TO erp_platform_organization WITH CHECK (hr_device_scope("tenantId","companyId","deviceId",'attendance'));

ALTER TABLE "HrAttendanceDay" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "HrAttendanceDay" FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON "HrAttendanceDay" TO erp_platform_organization;
CREATE POLICY hr_read ON "HrAttendanceDay" FOR SELECT TO erp_platform_organization USING (hr_employee_scope("tenantId","companyId","employeeId",'view'));
CREATE POLICY hr_insert ON "HrAttendanceDay" FOR INSERT TO erp_platform_organization WITH CHECK (hr_employee_scope("tenantId","companyId","employeeId",'attendance'));
CREATE POLICY hr_update ON "HrAttendanceDay" FOR UPDATE TO erp_platform_organization
  USING (hr_employee_scope("tenantId","companyId","employeeId",'attendance') OR hr_employee_scope("tenantId","companyId","employeeId",'approve'));

ALTER TABLE "HrLeave" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "HrLeave" FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON "HrLeave" TO erp_platform_organization;
CREATE POLICY hr_read ON "HrLeave" FOR SELECT TO erp_platform_organization USING (hr_employee_scope("tenantId","companyId","employeeId",'view'));
CREATE POLICY hr_insert ON "HrLeave" FOR INSERT TO erp_platform_organization WITH CHECK (hr_employee_scope("tenantId","companyId","employeeId",'attendance'));
CREATE POLICY hr_update ON "HrLeave" FOR UPDATE TO erp_platform_organization USING (hr_employee_scope("tenantId","companyId","employeeId",'approve'));

ALTER TABLE "HrLoan" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "HrLoan" FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON "HrLoan" TO erp_platform_organization;
CREATE POLICY hr_read ON "HrLoan" FOR SELECT TO erp_platform_organization USING (hr_employee_scope("tenantId","companyId","employeeId",'payroll'));
CREATE POLICY hr_insert ON "HrLoan" FOR INSERT TO erp_platform_organization WITH CHECK (hr_employee_scope("tenantId","companyId","employeeId",'pay'));
CREATE POLICY hr_update ON "HrLoan" FOR UPDATE TO erp_platform_organization USING (hr_employee_scope("tenantId","companyId","employeeId",'post'));

ALTER TABLE "HrPayrollRun" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "HrPayrollRun" FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON "HrPayrollRun" TO erp_platform_organization;
CREATE POLICY hr_read ON "HrPayrollRun" FOR SELECT TO erp_platform_organization USING (hr_scope("tenantId","companyId","branchId",'payroll'));
CREATE POLICY hr_insert ON "HrPayrollRun" FOR INSERT TO erp_platform_organization WITH CHECK (hr_scope("tenantId","companyId","branchId",'payroll'));
CREATE POLICY hr_update ON "HrPayrollRun" FOR UPDATE TO erp_platform_organization USING (hr_scope("tenantId","companyId","branchId",'payroll') OR hr_scope("tenantId","companyId","branchId",'approve') OR hr_scope("tenantId","companyId","branchId",'post') OR hr_scope("tenantId","companyId","branchId",'pay'));

ALTER TABLE "HrPayslip" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "HrPayslip" FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, DELETE ON "HrPayslip" TO erp_platform_organization;
CREATE POLICY hr_read ON "HrPayslip" FOR SELECT TO erp_platform_organization USING (hr_run_scope("tenantId","companyId","runId"));
CREATE POLICY hr_insert ON "HrPayslip" FOR INSERT TO erp_platform_organization WITH CHECK (hr_run_scope("tenantId","companyId","runId",true));
CREATE POLICY hr_delete ON "HrPayslip" FOR DELETE TO erp_platform_organization USING (hr_run_scope("tenantId","companyId","runId",true));

DO $scope$ DECLARE ns text := current_schema(); BEGIN
  EXECUTE format('ALTER FUNCTION hr_scope(uuid,uuid,uuid,text,boolean) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION hr_employee_scope(uuid,uuid,uuid,text) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION hr_device_scope(uuid,uuid,uuid,text) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION hr_run_scope(uuid,uuid,uuid,boolean) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION hr_scheduled_minutes(uuid,uuid,uuid,date) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION hr_period_unlocked(uuid,uuid,uuid,date,date) SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION hr_attendance_guard() SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION hr_contract_guard() SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION hr_leave_guard() SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION hr_ledger_guard() SET search_path TO pg_catalog, %I',ns);
  EXECUTE format('ALTER FUNCTION hr_treasury_guard() SET search_path TO pg_catalog, %I',ns);
END $scope$;
REVOKE ALL ON FUNCTION hr_scope(uuid,uuid,uuid,text,boolean),
  hr_employee_scope(uuid,uuid,uuid,text),
  hr_device_scope(uuid,uuid,uuid,text),
  hr_run_scope(uuid,uuid,uuid,boolean),
  hr_scheduled_minutes(uuid,uuid,uuid,date),
  hr_period_unlocked(uuid,uuid,uuid,date,date),
  hr_attendance_guard(),
  hr_contract_guard(),
  hr_leave_guard(),
  hr_ledger_guard(),
  hr_treasury_guard() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION hr_scope(uuid,uuid,uuid,text,boolean),
  hr_employee_scope(uuid,uuid,uuid,text),
  hr_device_scope(uuid,uuid,uuid,text),
  hr_run_scope(uuid,uuid,uuid,boolean),
  hr_scheduled_minutes(uuid,uuid,uuid,date) TO erp_platform_organization;

INSERT INTO "OrgRole"(id,"tenantId",code,name,"nameArabic",permissions)
SELECT gen_random_uuid(),id,'hr-coordinator','HR Coordinator','منسق الموارد البشرية',
  ARRAY['workspace.read','hr.view','hr.attendance'] FROM "OrgTenant" ON CONFLICT ("tenantId",code) DO NOTHING;

COMMIT;
