import { createHash, randomUUID } from 'node:crypto';
import type { LedgerAccountType, LedgerCashFlowClass, LedgerJournalType, LedgerPostingPurpose, Prisma, PrismaClient } from '@prisma/client';
import { organizationPermission, type OrganizationPermission } from './organization-permissions.js';
import { OrganizationError, organizationTransaction, type CompanyScope } from './organizations.js';

const unit = 10_000n;
const rateUnit = 10_000_000_000n;
type EntryLine = { accountId: string; debit: string; credit: string; costCenterId?: string | null };
type Classification = { groupId: string | null; cashFlowClass: LedgerCashFlowClass | null };
type Budget = { periodId: string; ledgerAccountId: string; costCenterId: string | null; amount: string };
type Draft = { idempotencyKey: string; journalId: string; date: string; description: string; currency: string; lines: EntryLine[] };
type OpeningHeader = Pick<Draft, 'idempotencyKey' | 'journalId' | 'date' | 'description'>;
type OpeningRow = { row: number; accountCode: string; debit: string; credit: string; costCenterCode: string | null };
type Account = { code: string; name: string; type: LedgerAccountType; parentId: string | null; postable: boolean };
type Tax = { code: string; name: string; percent: string; inclusive: boolean; active: boolean };
type Rate = { currency: string; date: string; rate: string; source: string };
const date = (input: string) => new Date(input + 'T00:00:00Z');
const digest = (payload: object) => createHash('sha256').update(JSON.stringify(payload)).digest('hex');
const dayBefore = (value: Date) => new Date(value.getTime() - 86_400_000);

function units(value: string, scale: bigint, digits: number) {
  const normalized = value.trim();
  if (!/^-?\d+(?:\.\d+)?$/.test(normalized)) throw new OrganizationError('conflict');
  const negative = normalized.startsWith('-');
  const [whole = '0', fraction = ''] = normalized.replace(/^-/, '').split('.');
  if (fraction.length > digits) throw new OrganizationError('conflict');
  const quantity = BigInt(whole) * scale + BigInt(fraction.padEnd(digits, '0'));
  return negative ? -quantity : quantity;
}

const money = (value: string) => units(value, unit, 4);
function decimal(value: bigint) {
  const absolute = value < 0n ? -value : value;
  return (value < 0n ? '-' : '') + (absolute / unit) + '.' + (absolute % unit).toString().padStart(4, '0');
}

function convert(value: string, rate: string) {
  return decimal((money(value) * units(rate, rateUnit, 10) + rateUnit / 2n) / rateUnit);
}

const entryInclude = {
  reversal: { select: { id: true } },
  lines: { select: { position: true, accountId: true, debit: true, credit: true, baseDebit: true, baseCredit: true, costCenterId: true },
    orderBy: { position: 'asc' as const } },
} satisfies Prisma.LedgerEntryInclude;

export async function writeLedgerLines(tx: Prisma.TransactionClient, scope: CompanyScope, entryId: string, lines: EntryLine[], rate: string) {
  const accountIds = [...new Set(lines.map(({ accountId }) => accountId))];
  const count = await tx.ledgerAccount.count({ where: { ...scope, id: { in: accountIds }, postable: true, active: true } });
  if (count !== accountIds.length) throw new OrganizationError('unavailable');
  await tx.ledgerLine.createMany({ data: lines.map((line, index) => ({
    ...scope, ...line, entryId, position: index + 1,
    baseDebit: convert(line.debit, rate), baseCredit: convert(line.credit, rate),
  })) });
}

export function ledgerStore(database: PrismaClient, actorId: string, scope: CompanyScope) {
  const { tenantId, companyId } = scope;
  const key = (id: string) => ({ tenantId_companyId_id: { ...scope, id } });

  const run = <T>(permission: OrganizationPermission, mutate: boolean, task: (tx: Prisma.TransactionClient, baseCurrency: string) => Promise<T>,
    options?: { timeout: number }) =>
    organizationTransaction(database, actorId, async (tx) => {
      if (!await organizationPermission(tx, tenantId, 'accounting.view', companyId) ||
        (permission !== 'accounting.view' && !await organizationPermission(tx, tenantId, permission, companyId))) {
        throw new OrganizationError('unavailable');
      }
      if (mutate) await tx.$queryRaw`SELECT ledger_lock(${companyId}::uuid)::text`;
      const company = await tx.orgCompany.findUnique({ where: { tenantId_id: { tenantId, id: companyId } },
        select: { baseCurrency: true } });
      if (!company) throw new OrganizationError('unavailable');
      await tx.$queryRaw`SELECT set_config('erp.tenant_id', ${tenantId}, true), set_config('erp.company_id', ${companyId}, true)`;
      const [entitlement] = await tx.$queryRaw<{ allowed: boolean }[]>`SELECT org_feature_permitted(${tenantId}::uuid, 'accounting') AS allowed`;
      if (!entitlement?.allowed) throw new OrganizationError('unavailable');
      return task(tx, company.baseCurrency);
    }, options);

  async function fx(tx: Prisma.TransactionClient, currency: string, base: string, when: Date) {
    if (currency === base) return { rate: '1', rateDate: when, rateSource: 'base' };
    const quotation = await tx.ledgerRate.findFirst({ where: { ...scope, from: currency, to: base, date: { lte: when } },
      orderBy: { date: 'desc' } });
    if (!quotation) throw new OrganizationError('conflict');
    return { rate: quotation.rate.toFixed(10), rateDate: quotation.date, rateSource: quotation.source };
  }

  async function draftRetry(tx: Prisma.TransactionClient, idempotencyKey: string, fingerprint: string) {
    const previous = await tx.ledgerEntry.findUnique({
      where: { tenantId_companyId_idempotencyKey: { ...scope, idempotencyKey } }, include: entryInclude,
    });
    if (previous && previous.fingerprint !== fingerprint) throw new OrganizationError('conflict');
    return previous;
  }

  async function createDraft(tx: Prisma.TransactionClient, data: Draft, baseCurrency: string, fingerprint: string) {
    const { lines, ...fields } = data;
    if (!await tx.ledgerJournal.findUnique({ where: key(fields.journalId) })) throw new OrganizationError('unavailable');
    const when = date(fields.date);
    const exchange = await fx(tx, fields.currency, baseCurrency, when);
    const entry = await tx.ledgerEntry.create({ data: { ...scope, ...fields, ...exchange, date: when, baseCurrency, fingerprint } });
    await writeLedgerLines(tx, scope, entry.id, lines, exchange.rate);
    return tx.ledgerEntry.findUniqueOrThrow({ where: key(entry.id), include: entryInclude });
  }

  async function inspectOpening(tx: Prisma.TransactionClient, header: OpeningHeader, records: OpeningRow[]) {
    const when = date(header.date);
    const [journal, period, accounts, centers, mappings] = await Promise.all([
      tx.ledgerJournal.findUnique({ where: key(header.journalId), select: { type: true } }),
      tx.ledgerPeriod.findFirst({ where: { ...scope, start: { lte: when }, end: { gte: when }, closedAt: null }, select: { id: true } }),
      tx.ledgerAccount.findMany({
        where: { ...scope, code: { in: records.map(({ accountCode }) => accountCode) }, active: true, postable: true,
          type: { in: ['asset', 'liability', 'equity'] } },
        select: { id: true, code: true },
      }),
      tx.ledgerCostCenter.findMany({ where: { ...scope, code: { in: records.flatMap(({ costCenterCode }) => costCenterCode ? [costCenterCode] : []) } },
        select: { id: true, code: true } }),
      tx.$queryRaw<{ accountId: string }[]>`SELECT * FROM ledger_opening_control_accounts(${tenantId}::uuid,${companyId}::uuid)`,
    ]);
    const controlAccounts = new Set(mappings.map(({ accountId }) => accountId));
    const accountIds = new Map(accounts.filter(({ id }) => !controlAccounts.has(id)).map(({ code, id }) => [code, id]));
    const centerIds = new Map(centers.map(({ code, id }) => [code, id]));
    let totalDebit = 0n;
    let totalCredit = 0n;
    const rows = records.map(({ row, accountCode, costCenterCode, debit, credit }) => {
      totalDebit += money(debit);
      totalCredit += money(credit);
      const accountId = accountIds.get(accountCode);
      const costCenterId = costCenterCode ? centerIds.get(costCenterCode) : null;
      const problems = [...(!accountId ? ['accountCode'] : []), ...(costCenterId === undefined ? ['costCenterCode'] : [])];
      const data = accountId && costCenterId !== undefined
        ? { accountId, costCenterId, debit: decimal(money(debit)), credit: decimal(money(credit)) } : undefined;
      return { row, code: accountCode, debit, credit, status: data ? 'ready' : 'missingReference', problems, data };
    });
    const problems = [
      ...(journal?.type !== 'opening' ? ['journal'] : []), ...(!period ? ['period'] : []),
      ...(records.length < 2 || totalDebit !== totalCredit ? ['balance'] : []),
    ];
    return { rows, problems, totalDebit: decimal(totalDebit), totalCredit: decimal(totalCredit) };
  }

  function yearBalances(tx: Prisma.TransactionClient, yearId: string) {
    return tx.$queryRaw<{ accountId: string; costCenterId: string | null; balance: string }[]>`
      SELECT "accountId", "costCenterId", balance::text FROM ledger_year_balances(${tenantId}::uuid, ${companyId}::uuid, ${yearId}::uuid)
      ORDER BY "accountId", "costCenterId" NULLS FIRST
    `;
  }

  return {
    openingImportTemplate() {
      return run('accounting.create', false, async () => undefined);
    },
    previewOpeningImport(header: OpeningHeader, records: OpeningRow[]) {
      return run('accounting.create', false, async (tx, currency) => {
        const plan = await inspectOpening(tx, header, records);
        return { ...plan, currency, rows: plan.rows.map(({ row, code, debit, credit, status, problems }) => ({ row, code, debit, credit, status, problems })),
          canImport: plan.problems.length === 0 && plan.rows.every(({ data }) => data) };
      });
    },
    commitOpeningImport(header: OpeningHeader, records: OpeningRow[]) {
      return run('accounting.create', true, async (tx, currency) => {
        const fingerprint = digest({ method: 'openingImport', header, records });
        const previous = await draftRetry(tx, header.idempotencyKey, fingerprint);
        if (previous) return previous;
        const plan = await inspectOpening(tx, header, records);
        if (plan.problems.length || plan.rows.some(({ data }) => !data)) throw new OrganizationError('conflict');
        const lines = plan.rows.flatMap(({ data }) => data ? [data] : []);
        return createDraft(tx, { ...header, currency, lines }, currency, fingerprint);
      });
    },
    setup() {
      return run('accounting.view', false, async (tx, baseCurrency) => {
        const [accounts, journals, years, rates, taxes, mappings, groups, centers, admin, create, update, post, reverse] = await Promise.all([
          tx.ledgerAccount.findMany({ where: scope, orderBy: { code: 'asc' } }),
          tx.ledgerJournal.findMany({ where: scope, orderBy: { code: 'asc' } }),
          tx.ledgerYear.findMany({ where: scope, orderBy: { start: 'desc' }, include: { periods: { orderBy: { start: 'asc' } } } }),
          tx.ledgerRate.findMany({ where: scope, orderBy: [{ date: 'desc' }, { id: 'asc' }], take: 100 }),
          tx.ledgerTax.findMany({ where: scope, orderBy: { code: 'asc' } }),
          tx.ledgerPostingMap.findMany({ where: scope, select: { purpose: true, accountId: true }, orderBy: { purpose: 'asc' } }),
          tx.ledgerAccountGroup.findMany({ where: scope, orderBy: { code: 'asc' } }),
          tx.ledgerCostCenter.findMany({ where: scope, orderBy: { code: 'asc' } }),
          organizationPermission(tx, tenantId, 'accounting.admin', companyId),
          organizationPermission(tx, tenantId, 'accounting.create', companyId),
          organizationPermission(tx, tenantId, 'accounting.update', companyId),
          organizationPermission(tx, tenantId, 'accounting.post', companyId),
          organizationPermission(tx, tenantId, 'accounting.reverse', companyId),
        ] as const);
        return { baseCurrency, accounts, journals, years, rates, taxes, mappings, groups, centers, capabilities: { admin, create, update, post, reverse } };
      });
    },

    addGroup(group: { code: string; name: string; type: LedgerAccountType }) {
      return run('accounting.admin', true, (tx) => tx.ledgerAccountGroup.create({ data: { ...scope, ...group } }));
    },

    addCenter(center: { code: string; name: string }) {
      return run('accounting.admin', true, (tx) => tx.ledgerCostCenter.create({ data: { ...scope, ...center } }));
    },

    classifyAccount(id: string, data: Classification) {
      return run('accounting.admin', true, (tx) => tx.ledgerAccount.update({ where: key(id), data }));
    },

    saveBudget({ amount, ...dimensions }: Budget) {
      return run('accounting.admin', true, async (tx) => {
        const where = { ...scope, ...dimensions };
        const saved = await tx.ledgerBudget.findFirst({ where, select: { id: true } });
        const data = { amount, updatedById: actorId };
        return saved
          ? tx.ledgerBudget.update({ where: { id: saved.id }, data: { ...data, updatedAt: new Date() } })
          : tx.ledgerBudget.create({ data: { ...where, ...data } });
      });
    },

    budgetReport(periodId: string) {
      return run('accounting.view', false, async (tx, currency) => {
        const period = await tx.ledgerPeriod.findUniqueOrThrow({ where: key(periodId) });
        type Row = { id: string; code: string; name: string; center: string | null; budget: string; actual: string };
        const rows = await tx.$queryRaw<Row[]>`
          SELECT b."id", a."code", a."name", c."code" AS center, b.amount::text AS budget, coalesce(activity.actual, 0)::text AS actual
          FROM "LedgerBudget" b
          JOIN "LedgerAccount" a ON a."tenantId" = b."tenantId" AND a."companyId" = b."companyId" AND a.id = b."ledgerAccountId"
          LEFT JOIN "LedgerCostCenter" c ON c."tenantId" = b."tenantId" AND c."companyId" = b."companyId" AND c.id = b."costCenterId"
          LEFT JOIN LATERAL (
            SELECT sum(CASE WHEN a.type = 'revenue' THEN l."baseCredit" - l."baseDebit" ELSE l."baseDebit" - l."baseCredit" END) AS actual
            FROM "LedgerLine" l JOIN "LedgerEntry" e ON e."tenantId" = l."tenantId" AND e."companyId" = l."companyId" AND e.id = l."entryId"
            WHERE l."tenantId" = b."tenantId" AND l."companyId" = b."companyId" AND l."accountId" = a.id
              AND e.status = 'posted' AND e."sourceType" IS DISTINCT FROM 'fiscalClose' AND e.date BETWEEN ${period.start}::date AND ${period.end}::date
              AND (b."costCenterId" IS NULL OR l."costCenterId" = b."costCenterId")
          ) activity ON true
          WHERE b."tenantId" = ${tenantId}::uuid AND b."companyId" = ${companyId}::uuid AND b."periodId" = ${periodId}::uuid
          ORDER BY a.code, c.code NULLS FIRST
        `;
        return { currency, rows: rows.map((row) => ({ ...row, variance: decimal(money(row.actual) - money(row.budget)) })) };
      });
    },

    cashFlow(from: string, to: string) {
      return run('accounting.view', false, async (tx, currency) => {
        type CashFlow = Record<'opening' | 'closing' | 'net' | 'operating' | 'investing' | 'financing' | 'unclassified', string>;
        const [result] = await tx.$queryRaw<{ amounts: CashFlow | null }[]>`
          SELECT ledger_cash_flow(${tenantId}::uuid, ${companyId}::uuid, ${from}::date, ${to}::date) AS amounts
        `;
        if (!result?.amounts) throw new OrganizationError('unavailable');
        return { currency, ...result.amounts };
      });
    },

    addAccount(account: Account) {
      return run('accounting.admin', true, async (tx) => {
        if (account.parentId && !await tx.ledgerAccount.findFirst({
          where: { ...scope, id: account.parentId, postable: false, type: account.type },
        })) throw new OrganizationError('conflict');
        return tx.ledgerAccount.create({ data: { ...scope, ...account } });
      });
    },

    changeAccount(id: string, data: { name: string; active: boolean }) {
      return run('accounting.admin', true, (tx) => tx.ledgerAccount.update({ where: key(id), data }));
    },

    addJournal(journal: { code: string; name: string; type: LedgerJournalType }) {
      return run('accounting.admin', true, (tx) => tx.ledgerJournal.create({ data: { ...scope, ...journal } }));
    },

    addYear(data: { name: string; start: string }) {
      return run('accounting.admin', true, (tx) => {
        const first = date(data.start);
        if (first.getUTCDate() !== 1) throw new OrganizationError('conflict');
        const boundary = (month: number) => {
          const result = new Date(first);
          result.setUTCMonth(first.getUTCMonth() + month, 1);
          return result;
        };
        const periods = Array.from({ length: 12 }, (_, month) => ({
          start: boundary(month), end: dayBefore(boundary(month + 1)),
        }));
        return tx.ledgerYear.create({
          data: { ...scope, name: data.name, start: first, end: dayBefore(boundary(12)), periods: { createMany: { data: periods } } },
          include: { periods: true },
        });
      });
    },

    closePeriod(id: string) {
      return run('accounting.admin', true, async (tx) => {
        const period = await tx.ledgerPeriod.findUniqueOrThrow({ where: key(id) });
        return period.closedAt ? period : tx.ledgerPeriod.update({ where: key(id), data: { closedAt: new Date() } });
      });
    },

    yearClosePreview(id: string) {
      return run('accounting.view', false, async (tx, currency) => {
        const year = await tx.ledgerYear.findUniqueOrThrow({ where: key(id), include: { periods: true } });
        const rows = await yearBalances(tx, id);
        const entry = await tx.ledgerEntry.findFirst({ where: { ...scope, sourceType: 'fiscalClose', sourceId: id, status: 'posted' },
          select: { id: true, number: true } });
        const final = year.periods.find((period) => period.end.getTime() === year.end.getTime());
        return { currency, yearId: id, closedAt: year.closedAt, rows, entry,
          netIncome: decimal(-rows.reduce((total, item) => total + money(item.balance), 0n)),
          priorPeriodsOpen: year.periods.filter((period) => period.id !== final?.id && !period.closedAt).length,
          finalPeriodOpen: Boolean(final && !final.closedAt) };
      });
    },

    closeYear(id: string, configuration?: { journalId: string; retainedEarningsId: string }) {
      return run('accounting.admin', true, async (tx, currency) => {
        const year = await tx.ledgerYear.findUniqueOrThrow({ where: key(id), include: { periods: true } });
        if (year.closedAt) return year;
        if (configuration) {
          const final = year.periods.find((period) => period.end.getTime() === year.end.getTime());
          if (!final || year.periods.some((period) => period.id !== final.id && !period.closedAt)) throw new OrganizationError('conflict');
          const rows = await yearBalances(tx, id);
          if (rows.length > 0) {
            if (final.closedAt || !await organizationPermission(tx, tenantId, 'accounting.create', companyId) ||
              !await organizationPermission(tx, tenantId, 'accounting.post', companyId)) throw new OrganizationError('conflict');
            const [journal, equity] = await Promise.all([
              tx.ledgerJournal.findFirst({ where: { ...scope, id: configuration.journalId, type: 'general' } }),
              tx.ledgerAccount.findFirst({ where: { ...scope, id: configuration.retainedEarningsId, type: 'equity', active: true, postable: true } }),
            ]);
            if (!journal || !equity) throw new OrganizationError('conflict');
            const line = (accountId: string, costCenterId: string | null, debitBalance: bigint) => {
              const debit = decimal(debitBalance > 0n ? debitBalance : 0n);
              const credit = decimal(debitBalance < 0n ? -debitBalance : 0n);
              return { accountId, costCenterId, debit, credit, baseDebit: debit, baseCredit: credit };
            };
            const lines = rows.map((row) => line(row.accountId, row.costCenterId, -money(row.balance)));
            const retained = rows.reduce((total, row) => total + money(row.balance), 0n);
            if (retained !== 0n) lines.push(line(equity.id, null, retained));
            const entry = await tx.ledgerEntry.create({ data: { ...scope, journalId: journal.id, date: year.end,
              currency, baseCurrency: currency, rate: 1, rateDate: year.end, rateSource: 'base',
              description: ('Fiscal close · ' + year.name).slice(0, 250), sourceType: 'fiscalClose', sourceId: id,
              sourceEvent: 'posted', idempotencyKey: randomUUID(), fingerprint: digest({ yearId: id }) } });
            await tx.ledgerLine.createMany({ data: lines.map((fields, index) => ({
              ...scope, ...fields, entryId: entry.id, position: index + 1,
            })) });
            await tx.ledgerEntry.update({ where: key(entry.id), data: { status: 'posted', postedById: actorId } });
          }
          if (!final.closedAt) await tx.ledgerPeriod.update({ where: key(final.id), data: { closedAt: new Date() } });
        }
        return tx.ledgerYear.update({ where: key(id), data: { closedAt: new Date() }, include: { periods: true } });
      }, { timeout: 20_000 });
    },

    rate(data: Rate) {
      return run('accounting.admin', true, (tx, base) => {
        const rate = { ...scope, from: data.currency, to: base, date: date(data.date), rate: data.rate, source: data.source };
        return tx.ledgerRate.upsert({
          where: { tenantId_companyId_from_to_date: { ...scope, from: rate.from, to: rate.to, date: rate.date } },
          create: rate, update: { rate: data.rate, source: data.source },
        });
      });
    },

    tax(tax: Tax) {
      return run('accounting.admin', true, (tx) => tx.ledgerTax.upsert({
        where: { tenantId_companyId_code: { ...scope, code: tax.code } },
        create: { ...scope, ...tax }, update: tax,
      }));
    },

    setPostingAccount(purpose: LedgerPostingPurpose, accountId: string) {
      return run('accounting.admin', true, async (tx) => {
        if (!await tx.ledgerAccount.findUnique({ where: key(accountId), select: { id: true } })) throw new OrganizationError('unavailable');
        return tx.ledgerPostingMap.upsert({ where: { tenantId_companyId_purpose: { ...scope, purpose } },
          create: { ...scope, purpose, accountId }, update: { accountId } });
      });
    },

    entries(page: number) {
      return run('accounting.view', false, async (tx) => {
        const [rows, total] = await Promise.all([
          tx.ledgerEntry.findMany({ where: scope, orderBy: [{ date: 'desc' }, { createdAt: 'desc' }, { id: 'asc' }],
            skip: (page - 1) * 30, take: 30, include: entryInclude }),
          tx.ledgerEntry.count({ where: scope }),
        ]);
        return { rows, total, page, pageSize: 30 };
      });
    },

    draft(data: Draft) {
      return run('accounting.create', true, async (tx, baseCurrency) => {
        const fingerprint = digest(data);
        return await draftRetry(tx, data.idempotencyKey, fingerprint) ?? createDraft(tx, data, baseCurrency, fingerprint);
      });
    },

    editDraft(id: string, data: Omit<Draft, 'idempotencyKey'>) {
      return run('accounting.update', true, async (tx, baseCurrency) => {
        const existing = await tx.ledgerEntry.findUniqueOrThrow({ where: key(id) });
        if (existing.status !== 'draft' || existing.reversesId) throw new OrganizationError('conflict');
        const { lines, ...fields } = data;
        if (!await tx.ledgerJournal.findUnique({ where: key(fields.journalId) })) throw new OrganizationError('unavailable');
        const when = date(fields.date);
        const exchange = await fx(tx, fields.currency, baseCurrency, when);
        await tx.ledgerEntry.update({ where: key(id), data: { ...fields, date: when, ...exchange, baseCurrency } });
        await tx.ledgerLine.deleteMany({ where: { ...scope, entryId: id } });
        await writeLedgerLines(tx, scope, id, lines, exchange.rate);
        return tx.ledgerEntry.findUniqueOrThrow({ where: key(id), include: entryInclude });
      });
    },

    post(id: string) {
      return run('accounting.post', true, async (tx) => {
        const existing = await tx.ledgerEntry.findUniqueOrThrow({ where: key(id), include: entryInclude });
        if (existing.status === 'posted') return existing;
        if (existing.reversesId) throw new OrganizationError('conflict');
        return tx.ledgerEntry.update({ where: key(id), data: { status: 'posted', postedById: actorId }, include: entryInclude });
      });
    },

    reverse(id: string, data: { date: string; idempotencyKey: string }) {
      return run('accounting.reverse', true, async (tx) => {
        const original = await tx.ledgerEntry.findUniqueOrThrow({ where: key(id), include: entryInclude });
        if (original.status !== 'posted' || original.reversesId || original.sourceType === 'fiscalClose') throw new OrganizationError('conflict');
        const fingerprint = digest({ original: id, date: data.date });
        const previous = await tx.ledgerEntry.findUnique({
          where: { tenantId_companyId_reversesId: { ...scope, reversesId: id } }, include: entryInclude,
        });
        if (previous) {
          if (previous.idempotencyKey !== data.idempotencyKey || previous.fingerprint !== fingerprint) throw new OrganizationError('conflict');
          return previous;
        }
        const entry = await tx.ledgerEntry.create({ data: {
          ...scope, journalId: original.journalId, date: date(data.date), description: original.description,
          currency: original.currency, baseCurrency: original.baseCurrency, rate: original.rate, rateDate: original.rateDate,
          rateSource: original.rateSource, reversesId: original.id, idempotencyKey: data.idempotencyKey, fingerprint,
        } });
        await tx.ledgerLine.createMany({ data: original.lines.map((line) => ({
          ...scope, entryId: entry.id, position: line.position, accountId: line.accountId, costCenterId: line.costCenterId,
          debit: line.credit, credit: line.debit, baseDebit: line.baseCredit, baseCredit: line.baseDebit,
        })) });
        return tx.ledgerEntry.update({ where: key(entry.id), data: { status: 'posted', postedById: actorId }, include: entryInclude });
      });
    },

    accountActivity(id: string, from: string, to: string, page: number) {
      return run('accounting.view', false, async (tx, currency) => {
        const account = await tx.ledgerAccount.findUniqueOrThrow({ where: key(id) });
        const where = { ...scope, accountId: id, entry: { status: 'posted' as const, date: { gte: date(from), lte: date(to) } } };
        const [rows, total] = await Promise.all([
          tx.ledgerLine.findMany({ where, skip: (page - 1) * 50, take: 50, orderBy: [{ entry: { date: 'asc' } }, { entry: { number: 'asc' } }, { entryId: 'asc' }, { position: 'asc' }],
            select: { baseDebit: true, baseCredit: true, id: true, entry: { select: { date: true, number: true, description: true, id: true } } } }),
          tx.ledgerLine.count({ where }),
        ]);
        return { account, currency, rows, total, page, pageSize: 50 };
      });
    },

    report(from: string, to: string) {
      return run('accounting.view', false, async (tx, currency) => {
        type Row = { code: string; name: string; type: LedgerAccountType; debit: string; credit: string; opening: string; operatingMovement: string };
        const accounts = await tx.$queryRaw<Row[]>`
          SELECT a."code", a."name", a."type"::text,
            coalesce(sum(l."baseDebit") FILTER (WHERE e."date" >= ${date(from)}::date),0)::text AS debit,
            coalesce(sum(l."baseCredit") FILTER (WHERE e."date" >= ${date(from)}::date),0)::text AS credit,
            coalesce(sum(l."baseDebit"-l."baseCredit") FILTER (
              WHERE e."date" >= ${date(from)}::date AND e."sourceType" IS DISTINCT FROM 'fiscalClose'),0)::text AS "operatingMovement",
            coalesce(sum(l."baseDebit"-l."baseCredit") FILTER (WHERE e."date" < ${date(from)}::date),0)::text AS opening
          FROM "LedgerEntry" e JOIN "LedgerLine" l ON l."entryId" = e."id"
          JOIN "LedgerAccount" a ON a."id" = l."accountId"
          WHERE e."tenantId" = ${tenantId}::uuid AND e."companyId" = ${companyId}::uuid
            AND e."status" = 'posted' AND e."date" <= ${date(to)}::date
          GROUP BY a."id", a."code", a."name", a."type" ORDER BY a."code"
        `;
        let debit = 0n; let credit = 0n; let revenue = 0n; let expenses = 0n;
        let assets = 0n; let liabilities = 0n; let equity = 0n; let earnings = 0n;
        const rows = accounts.map(({ operatingMovement, ...row }) => {
          const inDebit = money(row.debit);
          const inCredit = money(row.credit);
          const movement = inDebit - inCredit;
          const closing = money(row.opening) + movement;
          debit += inDebit;
          credit += inCredit;
          if (row.type === 'revenue') { revenue -= money(operatingMovement); earnings -= closing; }
          if (row.type === 'expense') { expenses += money(operatingMovement); earnings -= closing; }
          if (row.type === 'asset') assets += closing;
          if (row.type === 'liability') liabilities -= closing;
          if (row.type === 'equity') equity -= closing;
          return { ...row, closing: decimal(closing) };
        });
        return { currency, rows, trial: { debit: decimal(debit), credit: decimal(credit) },
          profit: { revenue: decimal(revenue), expenses: decimal(expenses), net: decimal(revenue - expenses) },
          balance: { assets: decimal(assets), liabilities: decimal(liabilities), equity: decimal(equity), earnings: decimal(earnings) } };
      });
    },
  };
}
