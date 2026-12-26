import { createHash, randomUUID } from 'node:crypto';
import { Prisma, type Project, type ProjectResourceKind, type ProjectStatus, type PrismaClient } from '@prisma/client';
import { writeLedgerLines } from './ledger.js';
import { OrganizationError, organizationTransaction, type CompanyScope } from './organizations.js';

type Action = 'view' | 'manage' | 'work' | 'approve' | 'post';
type Named = { code: string; name: string };
type Settings = { name: string; customerId: string | null; description: string | null; startsOn: string; endsOn: string };
type ResourceSettings = { name: string; role: string; hourlyCost: string; active: boolean };
type Plan = { name: string; resourceId: string | null; startsOn: string; endsOn: string; estimateMinutes: number;
  progress: number; notes: string | null };
type Time = { taskId: string; resourceId: string; date: string; minutes: number; notes: string; idempotencyKey: string };
type Posting = { kind: 'expense' | 'revenue'; date: string; reference: string; amount: string; accountId: string;
  journalId: string; idempotencyKey: string } & ({ mode: 'ledger'; offsetAccountId: string } |
  { mode: 'treasury'; treasuryAccountId: string; methodId: string });
type Profit = { revenue: string; expense: string; profit: string; plannedRevenue: string; plannedExpense: string;
  approvedMinutes: number; approvedTimeCost: string };

const conflict = () => new OrganizationError('conflict');
const unavailable = () => new OrganizationError('unavailable');
const date = (value: string) => new Date(value + 'T00:00:00Z');
const iso = (value: Date) => value.toISOString().slice(0,10);
const digest = (value: object) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const options = { id: true, code: true, name: true } as const;
const journalReference = { id: true, number: true } as const;
const projectInclude = { customer: { select: options }, branch: { select: options } } as const;

function projectDates<T extends { startsOn: string; endsOn: string }>(data: T) {
  return { ...data, startsOn: date(data.startsOn), endsOn: date(data.endsOn) };
}

function businessDate(project: Project, day: string, timeZone: string) {
  const value = date(day);
  const today = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  if (project.status !== 'active' || value < project.startsOn || value > project.endsOn || day > today) throw conflict();
  return value;
}

export function projectStore(database: PrismaClient, actorId: string, scope: CompanyScope) {
  const { tenantId, companyId } = scope;
  const key = (id: string) => ({ tenantId_companyId_id: { ...scope, id } });
  const replay = (idempotencyKey: string) => ({ tenantId_companyId_idempotencyKey: { ...scope, idempotencyKey } });
  const project = (tx: Prisma.TransactionClient, id: string) => tx.project.findUniqueOrThrow({ where: key(id) });
  const company = (tx: Prisma.TransactionClient) => tx.orgCompany.findUniqueOrThrow({ where: { tenantId_id: { tenantId, id: companyId } },
    select: { baseCurrency: true, timeZone: true } });

  async function allowed(tx: Prisma.TransactionClient, branchId: string | null, action: Action, discover = false) {
    const [result] = await tx.$queryRaw<{ allowed: boolean }[]>`SELECT project_scope(
      ${tenantId}::uuid,${companyId}::uuid,${branchId}::uuid,${action},${discover}) AS allowed`;
    return result?.allowed === true;
  }
  async function requireGrant(tx: Prisma.TransactionClient, branchId: string | null, action: Action, discover = false) {
    if (!await allowed(tx, branchId, action, discover)) throw unavailable();
  }
  function run<T>(task: (tx: Prisma.TransactionClient) => Promise<T>, mutate = false) {
    return organizationTransaction(database, actorId, async (tx) => {
      await tx.$queryRaw`SELECT set_config('erp.tenant_id',${tenantId},true),set_config('erp.company_id',${companyId},true)`;
      await requireGrant(tx, null, 'view', true);
      if (mutate) await tx.$queryRaw`SELECT ledger_lock(${companyId}::uuid)::text`;
      return task(tx);
    });
  }
  function change<T>(id: string, action: Action, task: (tx: Prisma.TransactionClient, current: Project) => Promise<T>) {
    return run(async (tx) => {
      const current = await project(tx, id);
      await requireGrant(tx, current.branchId, action);
      return task(tx, current);
    }, true);
  }
  async function profitability(tx: Prisma.TransactionClient, projectId: string, from: string, to: string) {
    const [row] = await tx.$queryRaw<Profit[]>`SELECT * FROM project_profitability(
      ${tenantId}::uuid,${companyId}::uuid,${projectId}::uuid,${from}::date,${to}::date)`;
    if (!row) throw unavailable();
    return row;
  }

  return {
    setup() {
      return run(async (tx) => {
        const [current, branches, costCenters, customers, accounts, journals, periods, treasuryAccounts, methods] = await Promise.all([
          company(tx),
          tx.$queryRaw<{ id: string; name: string; manage: boolean; work: boolean; approve: boolean; post: boolean }[]>`
            SELECT id,name,project_scope("tenantId","companyId",id,'manage') AS manage,project_scope("tenantId","companyId",id,'work') AS work,
              project_scope("tenantId","companyId",id,'approve') AS approve,project_scope("tenantId","companyId",id,'post') AS post
            FROM "OrgBranch" WHERE "tenantId" = ${tenantId}::uuid AND "companyId" = ${companyId}::uuid
              AND project_scope("tenantId","companyId",id,'view') ORDER BY name,id
          `,
          tx.ledgerCostCenter.findMany({ where: scope, select: options, orderBy: { code: 'asc' } }),
          tx.tradeContact.findMany({ where: { ...scope, active: true, customer: true }, select: options, orderBy: { code: 'asc' } }),
          tx.ledgerAccount.findMany({ where: { ...scope, active: true, postable: true }, select: { ...options, type: true }, orderBy: { code: 'asc' } }),
          tx.ledgerJournal.findMany({ where: scope, select: { ...options, type: true }, orderBy: { code: 'asc' } }),
          tx.ledgerPeriod.findMany({ where: scope, select: { id: true, start: true, end: true }, orderBy: { start: 'desc' } }),
          tx.treasuryAccount.findMany({ where: { ...scope, active: true }, select: { ...options, branchId: true }, orderBy: { code: 'asc' } }),
          tx.treasuryMethod.findMany({ where: { ...scope, active: true }, select: options, orderBy: { code: 'asc' } }),
        ]);
        return { ...current, branches, costCenters, customers, accounts, journals, periods, treasuryAccounts, methods };
      });
    },
    list(page: number, branchId?: string) {
      return run(async (tx) => {
        const where = { ...scope, branchId };
        const [rows, total] = await Promise.all([tx.project.findMany({ where, orderBy: [{ code: 'asc' }, { id: 'asc' }],
          skip: (page - 1) * 30, take: 30, include: projectInclude }), tx.project.count({ where })]);
        return { rows, total, page, pageSize: 30 };
      });
    },
    detail(id: string) {
      return run(async (tx) => {
        const row = await tx.project.findUniqueOrThrow({ where: key(id), include: projectInclude });
        const where = { ...scope, projectId: id };
        const [resources, tasks, dependencies, timesheets, postings, budgets, totals, costCenter] = await Promise.all([
          tx.projectResource.findMany({ where, orderBy: { code: 'asc' } }),
          tx.projectTask.findMany({ where, orderBy: [{ startsOn: 'asc' }, { code: 'asc' }] }),
          tx.projectDependency.findMany({ where, orderBy: [{ fromId: 'asc' }, { toId: 'asc' }] }),
          tx.projectTimesheet.findMany({ where, orderBy: [{ date: 'desc' }, { id: 'asc' }], take: 100 }),
          tx.projectFinance.findMany({ where, orderBy: [{ date: 'desc' }, { id: 'asc' }], take: 100 }),
          tx.ledgerBudget.findMany({ where: { ...scope, costCenterId: row.costCenterId },
            include: { ledgerAccount: { select: options }, period: { select: { start: true, end: true } } },
            orderBy: [{ period: { start: 'asc' } }, { ledgerAccount: { code: 'asc' } }] }),
          profitability(tx, id, iso(row.startsOn), iso(row.endsOn)),
          tx.ledgerCostCenter.findUnique({ where: key(row.costCenterId), select: options }),
        ]);
        const [entries, settlements] = await Promise.all([
          tx.ledgerEntry.findMany({ where: { ...scope, id: { in: postings.map((entry) => entry.ledgerEntryId) } }, select: journalReference }),
          tx.treasurySettlement.findMany({ where: { ...scope, id: { in: postings.flatMap((entry) => entry.settlementId ? [entry.settlementId] : []) } },
            select: journalReference }),
        ]);
        const byEntry = new Map(entries.map((entry) => [entry.id, entry]));
        const bySettlement = new Map(settlements.map((entry) => [entry.id, entry]));
        const financial = postings.map((entry) => ({ ...entry, ledgerEntry: byEntry.get(entry.ledgerEntryId) ?? null,
          settlement: entry.settlementId ? bySettlement.get(entry.settlementId) ?? null : null }));
        const effort = tasks.reduce((sum,item) => sum + item.estimateMinutes,0);
        const complete = tasks.filter((item) => item.progress === 100).length;
        const progress = effort ? Math.round(tasks.reduce((sum,item) => sum + item.estimateMinutes * item.progress,0) / effort)
          : tasks.length ? Math.round(100 * complete / tasks.length) : 0;
        return { row: { ...row, costCenter }, resources, tasks, dependencies, timesheets, financial, budgets, totals, progress };
      });
    },
    employees(id: string) {
      return run(async (tx) => {
        const current = await project(tx, id);
        await requireGrant(tx, current.branchId, 'manage');
        return tx.$queryRaw<{ id: string; code: string; name: string }[]>`
          SELECT * FROM project_employees(${tenantId}::uuid,${companyId}::uuid,${current.branchId}::uuid)`;
      });
    },
    create(data: Settings & Named & { branchId: string; costCenterId: string }) {
      return run(async (tx) => {
        await requireGrant(tx, data.branchId, 'manage');
        return tx.project.create({ data: { ...scope, ...projectDates(data) }, include: projectInclude });
      }, true);
    },
    update(id: string, data: Settings & { status: ProjectStatus }) {
      return change(id, 'manage', (tx) => tx.project.update({ where: key(id), data: projectDates(data), include: projectInclude }));
    },
    addResource(id: string, data: ResourceSettings & Named & { kind: ProjectResourceKind; employeeId: string | null }) {
      return change(id, 'manage', (tx) => tx.projectResource.create({ data: { ...scope, ...data, projectId: id } }));
    },
    updateResource(id: string, resourceId: string, data: ResourceSettings) {
      return change(id, 'manage', async (tx) => {
        const item = await tx.projectResource.findFirstOrThrow({ where: { ...scope, projectId: id, id: resourceId } });
        return tx.projectResource.update({ where: key(item.id), data });
      });
    },
    addTask(id: string, data: Plan & Named & { milestone: boolean }) {
      return change(id, 'work', (tx) => tx.projectTask.create({ data: { ...scope, ...projectDates(data), projectId: id } }));
    },
    updateTask(id: string, taskId: string, data: Plan) {
      return change(id, 'work', async (tx) => {
        const item = await tx.projectTask.findFirstOrThrow({ where: { ...scope, projectId: id, id: taskId } });
        return tx.projectTask.update({ where: key(item.id), data: projectDates(data) });
      });
    },
    addDependency(id: string, data: { fromId: string; toId: string }) {
      return change(id, 'work', async (tx) => {
        const where = { ...scope, projectId: id, ...data };
        const prior = await tx.projectDependency.findFirst({ where });
        return prior ?? tx.projectDependency.create({ data: where });
      });
    },
    removeDependency(id: string, dependencyId: string) {
      return change(id, 'work', async (tx, row) => {
        if (row.status !== 'active') throw conflict();
        const { count } = await tx.projectDependency.deleteMany({ where: { ...scope, projectId: id, id: dependencyId } });
        return { removed: count === 1 };
      });
    },
    submitTime(id: string, data: Time) {
      return change(id, 'work', async (tx, row) => {
        const fingerprint = digest({ id, data });
        const prior = await tx.projectTimesheet.findUnique({ where: replay(data.idempotencyKey) });
        if (prior) {
          if (prior.fingerprint !== fingerprint) throw conflict();
          return prior;
        }
        const day = businessDate(row, data.date, (await company(tx)).timeZone);
        const resource = await tx.projectResource.findFirstOrThrow({ where: { ...scope, projectId: id, id: data.resourceId, active: true } });
        const [cost] = await tx.$queryRaw<{ value: string }[]>`SELECT round(${resource.hourlyCost.toFixed(4)}::numeric * ${data.minutes}::int / 60,4)::text AS value`;
        return tx.projectTimesheet.create({ data: { ...scope, ...data, actorId, fingerprint, projectId: id, date: day,
          hourlyCost: resource.hourlyCost, cost: cost!.value } });
      });
    },
    decideTime(id: string, entryId: string, status: 'approved' | 'rejected') {
      return change(id, 'approve', async (tx) => {
        const item = await tx.projectTimesheet.findFirstOrThrow({ where: { ...scope, projectId: id, id: entryId } });
        if (item.status === status) return item;
        return tx.projectTimesheet.update({ where: key(item.id), data: { status, decidedById: actorId, decidedAt: new Date() } });
      });
    },
    budget(id: string, data: { periodId: string; ledgerAccountId: string; amount: string }) {
      return change(id, 'manage', async (tx, row) => {
        if (row.status === 'completed') throw conflict();
        const period = await tx.ledgerPeriod.findFirstOrThrow({ where: { ...scope, id: data.periodId,
          start: { lte: row.endsOn }, end: { gte: row.startsOn } } });
        await tx.ledgerAccount.findFirstOrThrow({ where: { ...scope, id: data.ledgerAccountId,
          type: { in: ['expense','revenue'] }, active: true, postable: true }, select: { id: true } });
        const where = { ...scope, costCenterId: row.costCenterId, periodId: period.id, ledgerAccountId: data.ledgerAccountId };
        const prior = await tx.ledgerBudget.findFirst({ where, select: { id: true } });
        const values = { amount: data.amount, updatedById: actorId };
        return prior ? tx.ledgerBudget.update({ where: { ...scope, id: prior.id }, data: { ...values, updatedAt: new Date() } })
          : tx.ledgerBudget.create({ data: { ...where, ...values } });
      });
    },
    finance(id: string, data: Posting) {
      return change(id, 'post', async (tx, row) => {
        const fingerprint = digest({ id, data });
        const prior = await tx.projectFinance.findUnique({ where: replay(data.idempotencyKey) });
        if (prior) {
          if (prior.fingerprint !== fingerprint) throw conflict();
          return prior;
        }
        const current = await company(tx);
        const day = businessDate(row, data.date, current.timeZone);
        const amount = new Prisma.Decimal(data.amount).toFixed(4);
        const financeId = randomUUID();
        const account = await tx.ledgerAccount.findFirstOrThrow({ where: { ...scope, id: data.accountId, type: data.kind,
          active: true, postable: true }, select: { id: true } });
        let ledgerEntryId: string;
        let settlementId: string | null = null;
        if (data.mode === 'treasury') {
          await tx.treasuryAccount.findFirstOrThrow({ where: { ...scope, id: data.treasuryAccountId,
            active: true, OR: [{ branchId: row.branchId }, { branchId: null }] }, select: { id: true } });
          const kind = data.kind === 'expense' ? 'expense' : 'receipt';
          const [posted] = await tx.$queryRaw<{ id: string | null }[]>`SELECT treasury_post_settlement(
            ${tenantId}::uuid,${companyId}::uuid,${kind}::"TreasurySettlementKind",${data.treasuryAccountId}::uuid,${data.methodId}::uuid,
            ${data.journalId}::uuid,${account.id}::uuid,NULL,${data.date}::date,${data.reference},${amount}::numeric,
            ${data.idempotencyKey}::uuid,${fingerprint},'[]'::jsonb) AS id`;
          if (!posted?.id) throw unavailable();
          const result = await tx.treasurySettlement.findUniqueOrThrow({ where: key(posted.id), select: { id: true, ledgerEntryId: true } });
          settlementId = result.id;
          ledgerEntryId = result.ledgerEntryId;
        } else {
          const journal = await tx.ledgerJournal.findFirstOrThrow({ where: { ...scope, id: data.journalId,
            type: 'general' }, select: { id: true } });
          const offset = await tx.ledgerAccount.findFirstOrThrow({ where: { ...scope, id: data.offsetAccountId,
            active: true, postable: true, type: { in: data.kind === 'expense' ? ['asset','liability'] : ['asset'] } }, select: { id: true } });
          const entry = await tx.ledgerEntry.create({ data: { ...scope, date: day, journalId: journal.id, description: data.reference,
            currency: current.baseCurrency, baseCurrency: current.baseCurrency, rate: '1', rateDate: day, rateSource: 'base',
            idempotencyKey: data.idempotencyKey, fingerprint, sourceType: 'project', sourceId: financeId, sourceEvent: 'posted' }, select: { id: true } });
          const expense = data.kind === 'expense';
          await writeLedgerLines(tx, scope, entry.id, [
            { accountId: account.id, costCenterId: row.costCenterId, debit: expense ? amount : '0', credit: expense ? '0' : amount },
            { accountId: offset.id, debit: expense ? '0' : amount, credit: expense ? amount : '0' },
          ], '1');
          await tx.ledgerEntry.update({ where: key(entry.id), data: { status: 'posted', postedById: actorId }, select: { id: true } });
          ledgerEntryId = entry.id;
        }
        return tx.projectFinance.create({ data: { ...scope, id: financeId, projectId: id, kind: data.kind, date: day,
          reference: data.reference, amount, accountId: account.id, ledgerEntryId, settlementId,
          idempotencyKey: data.idempotencyKey, fingerprint } });
      });
    },
    profitability(id: string, from: string, to: string) {
      return run(async (tx) => {
        await project(tx, id);
        return profitability(tx, id, from, to);
      });
    },
  };
}
