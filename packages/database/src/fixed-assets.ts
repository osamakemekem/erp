import { createHash, randomUUID } from 'node:crypto';
import { Prisma, type FixedAssetCategory, type FixedAssetEventKind, type PrismaClient } from '@prisma/client';
import { addAssetDays, addAssetMonths, assetDate, assetDepreciation, depreciationSchedule, isoAssetDate } from './fixed-asset-depreciation.js';
import { writeLedgerLines } from './ledger.js';
import { OrganizationError, organizationTransaction, type CompanyScope } from './organizations.js';

type Action = 'view' | 'write' | 'admin' | 'post';
type Label = { code: string; name: string };
type Category = Label & { journalId: string; assetAccountId: string; accumulatedAccountId: string; expenseAccountId: string;
  resultAccountId: string; reserveAccountId: string | null; revaluationAccountId: string | null };
type TransactionInput = { date: string; reference: string; idempotencyKey: string };
type Acquisition = TransactionInput & Label & { locationId: string; categoryId: string; serial: string | null;
  cost: string; residual: string; usefulMonths: number };
type Disposal = TransactionInput & { proceeds: string; proceedsAccountId: string | null };
type Valuation = TransactionInput & { categoryId: string; values: { assetId: string; fairValue: string; residual?: string }[] };
type Asset = Prisma.FixedAssetGetPayload<{ include: { category: true; location: true } }>;
type Company = { baseCurrency: string; timeZone: string };
type Event = { kind: FixedAssetEventKind; amount: Prisma.Decimal; detail: Prisma.InputJsonObject; batchId?: string };
type PostingLine = { accountId: string; signed: Prisma.Decimal };

const includeAsset = { category: true, location: true } as const;
const includeLedger = { ledgerEntry: { select: { id: true, number: true, date: true } } } as const;
const zero = new Prisma.Decimal(0);
const digest = (record: object) => createHash('sha256').update(JSON.stringify(record)).digest('hex');
const conflict = () => new OrganizationError('conflict');
const unavailable = () => new OrganizationError('unavailable');

function requireDate(current: Company, day: string, earliest: Date) {
  const date = assetDate(day);
  const companyToday = new Intl.DateTimeFormat('en-CA', { timeZone: current.timeZone, year: 'numeric',
    month: '2-digit', day: '2-digit' }).format(new Date());
  if (date < earliest || day > companyToday) throw conflict();
  return date;
}

function requireService(asset: Asset) {
  if (asset.status !== 'inService' || !asset.inServiceOn || !asset.serviceEndsOn || !asset.depreciationStart || !asset.depreciatedThrough) throw conflict();
  return { start: asset.inServiceOn, end: asset.serviceEndsOn, versionStart: asset.depreciationStart, through: asset.depreciatedThrough };
}

function requireDepreciated(asset: Asset, day: Date) {
  const dates = requireService(asset);
  const yesterday = addAssetDays(day, -1);
  const last = addAssetDays(dates.end, -1);
  const required = yesterday < last ? yesterday : last;
  if (day < dates.versionStart || dates.through >= day ||
    (dates.through < required && assetDepreciation(asset, dates.through, required).gt(0))) throw conflict();
}

export function fixedAssetStore(database: PrismaClient, actorId: string, scope: CompanyScope) {
  const { tenantId, companyId } = scope;
  const key = (id: string) => ({ tenantId_companyId_id: { ...scope, id } });
  const replayKey = (idempotencyKey: string) => ({ tenantId_companyId_idempotencyKey: { ...scope, idempotencyKey } });
  const asset = (tx: Prisma.TransactionClient, id: string) => tx.fixedAsset.findUniqueOrThrow({ where: key(id), include: includeAsset });
  const company = (tx: Prisma.TransactionClient) => tx.orgCompany.findUniqueOrThrow({
    where: { tenantId_id: { tenantId, id: companyId } }, select: { baseCurrency: true, timeZone: true },
  });

  async function permitted(tx: Prisma.TransactionClient, branchId: string | null, action: Action, discover = false) {
    const [result] = await tx.$queryRaw<{ allowed: boolean }[]>`SELECT fixed_asset_scope(
      ${tenantId}::uuid,${companyId}::uuid,${branchId}::uuid,${action},${discover}) AS allowed`;
    return result?.allowed === true;
  }

  async function requireScope(tx: Prisma.TransactionClient, branchId: string | null, action: Action, discover = false) {
    if (!await permitted(tx, branchId, action, discover)) throw unavailable();
  }

  function run<T>(task: (tx: Prisma.TransactionClient) => Promise<T>, mutation = false) {
    return organizationTransaction(database, actorId, async (tx) => {
      await tx.$queryRaw`SELECT set_config('erp.tenant_id',${tenantId},true),set_config('erp.company_id',${companyId},true)`;
      await requireScope(tx, null, 'view', true);
      if (mutation) await tx.$queryRaw`SELECT ledger_lock(${companyId}::uuid)::text`;
      return task(tx);
    });
  }

  async function previous(tx: Prisma.TransactionClient, data: TransactionInput, fingerprint: string) {
    const prior = await tx.fixedAssetEvent.findUnique({ where: replayKey(data.idempotencyKey) });
    if (prior && prior.fingerprint !== fingerprint) throw conflict();
    return prior;
  }

  async function readEntry(tx: Prisma.TransactionClient, eventId: string) {
    return tx.fixedAssetEvent.findUniqueOrThrow({ where: key(eventId), include: includeLedger });
  }

  async function writeEvent(tx: Prisma.TransactionClient, record: Asset, data: TransactionInput, fingerprint: string,
    event: Event, lines: PostingLine[] = [], current?: Company) {
    const date = assetDate(data.date);
    const stored = await tx.fixedAssetEvent.create({ data: { ...scope, ...event, date, actorId, assetId: record.id,
      reference: data.reference, idempotencyKey: data.idempotencyKey, fingerprint }, select: { id: true } });
    const transfers = lines.filter((line) => !line.signed.isZero());
    if (transfers.length) {
      const { baseCurrency } = current ?? await company(tx);
      const entry = await tx.ledgerEntry.create({ data: { ...scope, date, journalId: record.category.journalId,
        description: data.reference, currency: baseCurrency, baseCurrency, rate: '1', rateDate: date, rateSource: 'base',
        idempotencyKey: stored.id, fingerprint, sourceType: 'fixedAsset', sourceId: stored.id, sourceEvent: 'posted' },
        select: { id: true } });
      await writeLedgerLines(tx, scope, entry.id, transfers.map(({ accountId, signed }) => ({
        accountId, debit: signed.gt(0) ? signed.toFixed(4) : '0', credit: signed.lt(0) ? signed.abs().toFixed(4) : '0',
      })), '1');
      await tx.ledgerEntry.update({ where: key(entry.id), data: { status: 'posted', postedById: actorId }, select: { id: true } });
      await tx.fixedAssetEvent.update({ where: key(stored.id), data: { ledgerEntryId: entry.id }, select: { id: true } });
    }
    return readEntry(tx, stored.id);
  }

  async function offset(tx: Prisma.TransactionClient, category: FixedAssetCategory, id: string, kind: 'capitalize' | 'sell') {
    if ([category.assetAccountId, category.accumulatedAccountId, category.expenseAccountId, category.resultAccountId,
      category.reserveAccountId, category.revaluationAccountId].includes(id)) throw conflict();
    await tx.ledgerAccount.findFirstOrThrow({ where: {
      ...scope, id, active: true, postable: true, type: { in: kind === 'capitalize' ? ['asset','liability'] : ['asset'] },
    }, select: { id: true } });
  }

  function act(id: string, data: TransactionInput, kind: FixedAssetEventKind, permission: 'write' | 'post',
    work: (tx: Prisma.TransactionClient, record: Asset, date: Date, fingerprint: string, current: Company) => Promise<object>) {
    return run(async (tx) => {
      const record = await asset(tx, id);
      await requireScope(tx, record.location.branchId, permission);
      const fingerprint = digest({ id, kind, data });
      const prior = await previous(tx, data, fingerprint);
      if (prior) return readEntry(tx, prior.id);
      const current = await company(tx);
      const date = requireDate(current, data.date, record.acquisitionDate);
      return work(tx, record, date, fingerprint, current);
    }, true);
  }

  return {
    setup() {
      return run(async (tx) => {
        const [current, categories, locations, accounts, journals, branches, admin, revalue] = await Promise.all([
          company(tx),
          tx.fixedAssetCategory.findMany({ where: scope, orderBy: { code: 'asc' } }),
          tx.fixedAssetLocation.findMany({ where: scope, orderBy: { code: 'asc' } }),
          tx.ledgerAccount.findMany({ where: { ...scope, active: true, postable: true, type: { in: ['asset','liability','expense','equity'] } },
            select: { id: true, code: true, name: true, type: true }, orderBy: { code: 'asc' } }),
          tx.ledgerJournal.findMany({ where: { ...scope, type: 'general' }, select: { id: true, code: true, name: true }, orderBy: { code: 'asc' } }),
          tx.$queryRaw<{ id: string; name: string; admin: boolean; write: boolean; post: boolean }[]>`
            SELECT id,name,fixed_asset_scope("tenantId","companyId",id,'admin') AS admin,
              fixed_asset_scope("tenantId","companyId",id,'write') AS write,
              fixed_asset_scope("tenantId","companyId",id,'post') AS post
            FROM "OrgBranch" WHERE "tenantId" = ${tenantId}::uuid AND "companyId" = ${companyId}::uuid
              AND fixed_asset_scope("tenantId","companyId",id,'view') ORDER BY name,id
          `,
          permitted(tx, null, 'admin'), permitted(tx, null, 'post'),
        ]);
        return { ...current, categories, locations, accounts, journals, branches, admin, revalue };
      });
    },
    addCategory(data: Category) {
      return run(async (tx) => {
        await requireScope(tx, null, 'admin');
        return tx.fixedAssetCategory.create({ data: { ...scope, ...data } });
      }, true);
    },
    addLocation(data: Label & { branchId: string }) {
      return run(async (tx) => {
        await requireScope(tx, data.branchId, 'admin');
        return tx.fixedAssetLocation.create({ data: { ...scope, ...data } });
      }, true);
    },
    list(page: number, locationId?: string, categoryId?: string) {
      return run(async (tx) => {
        const where = { ...scope, locationId, categoryId };
        const [rows, total] = await Promise.all([tx.fixedAsset.findMany({ where, include: includeAsset, orderBy: [{ code: 'asc' }, { id: 'asc' }],
          skip: (page - 1) * 30, take: 30 }), tx.fixedAsset.count({ where })]);
        return { rows, total, page, pageSize: 30 };
      });
    },
    detail(id: string) {
      return run(async (tx) => {
        const row = await asset(tx, id);
        const events = await tx.fixedAssetEvent.findMany({ where: { ...scope, assetId: id }, orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
          include: includeLedger });
        return { row, bookValue: row.gross.minus(row.accumulated).toFixed(4), events, schedule: depreciationSchedule(row) };
      });
    },
    acquire(data: Acquisition) {
      return run(async (tx) => {
        const location = await tx.fixedAssetLocation.findUniqueOrThrow({ where: key(data.locationId) });
        await requireScope(tx, location.branchId, 'write');
        const fingerprint = digest({ kind: 'acquisition', data });
        const prior = await previous(tx, data, fingerprint);
        if (prior) return asset(tx, prior.assetId);
        const current = await company(tx);
        const { categoryId, locationId, code, name, serial, residual, usefulMonths } = data;
        const date = requireDate(current, data.date, assetDate('1900-01-01'));
        const cost = new Prisma.Decimal(data.cost);
        if (cost.lte(0) || cost.lt(residual)) throw conflict();
        const created = await tx.fixedAsset.create({ data: { ...scope, categoryId, locationId, code, name, serial,
          residual, usefulMonths, acquisitionCost: cost, acquisitionDate: date }, include: includeAsset });
        await writeEvent(tx, created, data, fingerprint, { kind: 'acquisition', amount: cost, detail: { locationId } });
        return created;
      }, true);
    },
    capitalize(id: string, data: TransactionInput & { offsetAccountId: string }) {
      return act(id, data, 'capitalization', 'post', async (tx, record, date, fingerprint, current) => {
        if (record.status !== 'acquired') throw conflict();
        await offset(tx, record.category, data.offsetAccountId, 'capitalize');
        const amount = record.acquisitionCost;
        const event = await writeEvent(tx, record, data, fingerprint, { kind: 'capitalization', amount,
          detail: { offsetAccountId: data.offsetAccountId } }, [
          { accountId: record.category.assetAccountId, signed: amount }, { accountId: data.offsetAccountId, signed: amount.negated() },
        ], current);
        await tx.fixedAsset.update({ where: key(id), data: { status: 'inService', inServiceOn: date,
          serviceEndsOn: addAssetMonths(date, record.usefulMonths), depreciationStart: date, depreciatedThrough: addAssetDays(date,-1),
          depreciationBasis: amount.minus(record.residual), gross: amount } });
        return event;
      });
    },
    depreciate(id: string, data: TransactionInput) {
      return act(id, data, 'depreciation', 'post', async (tx, record, date, fingerprint, current) => {
        const service = requireService(record);
        if (date <= service.through || date >= service.end) throw conflict();
        const from = addAssetDays(service.through, 1);
        const period = await tx.ledgerPeriod.findFirst({ where: {
          ...scope, start: { lte: from }, end: { gte: date }, closedAt: null, year: { closedAt: null },
        }, select: { id: true } });
        if (!period) throw conflict();
        const amount = assetDepreciation(record, service.through, date);
        const event = await writeEvent(tx, record, data, fingerprint, { kind: 'depreciation', amount,
          detail: { from: isoAssetDate(from), through: data.date } }, [
          { accountId: record.category.expenseAccountId, signed: amount }, { accountId: record.category.accumulatedAccountId, signed: amount.negated() },
        ], current);
        await tx.fixedAsset.update({ where: key(id), data: { depreciatedThrough: date, accumulated: { increment: amount } } });
        return event;
      });
    },
    transfer(id: string, data: TransactionInput & { locationId: string }) {
      return act(id, data, 'transfer', 'write', async (tx, record, date, fingerprint) => {
        if (record.status === 'disposed' || data.locationId === record.locationId) throw conflict();
        const last = await tx.fixedAssetEvent.findFirst({ where: { ...scope, assetId: id, kind: 'transfer' },
          orderBy: [{ date: 'desc' }, { createdAt: 'desc' }], select: { date: true } });
        if (last && last.date > date) throw conflict();
        const location = await tx.fixedAssetLocation.findUniqueOrThrow({ where: key(data.locationId) });
        await requireScope(tx, location.branchId, 'write');
        const event = await writeEvent(tx, record, data, fingerprint, { kind: 'transfer', amount: zero,
          detail: { from: record.locationId, to: location.id, fromName: record.location.name, toName: location.name } });
        await tx.fixedAsset.update({ where: key(id), data: { locationId: location.id } });
        return event;
      });
    },
    maintenance(id: string, data: TransactionInput & { provider: string | null; cost: string; notes: string }) {
      return act(id, data, 'maintenance', 'write', async (tx, record, _date, fingerprint) => {
        if (record.status === 'disposed') throw conflict();
        return writeEvent(tx, record, data, fingerprint, { kind: 'maintenance', amount: new Prisma.Decimal(data.cost),
          detail: { provider: data.provider, notes: data.notes } });
      });
    },
    dispose(id: string, data: Disposal) {
      const proceeds = new Prisma.Decimal(data.proceeds);
      const kind = proceeds.gt(0) ? 'sale' : 'disposal';
      return act(id, data, kind, 'post', async (tx, record, date, fingerprint, current) => {
        requireDepreciated(record, date);
        if (data.proceedsAccountId) await offset(tx, record.category, data.proceedsAccountId, 'sell');
        const bookValue = record.gross.minus(record.accumulated);
        const result = proceeds.minus(bookValue);
        const postings = [
          { accountId: record.category.assetAccountId, signed: record.gross.negated() },
          { accountId: record.category.accumulatedAccountId, signed: record.accumulated },
          { accountId: record.category.resultAccountId, signed: result.negated() },
        ];
        if (data.proceedsAccountId) postings.push({ accountId: data.proceedsAccountId, signed: proceeds });
        const event = await writeEvent(tx, record, data, fingerprint, { kind, amount: proceeds,
          detail: { bookValue: bookValue.toFixed(4), gainOrLoss: result.toFixed(4), proceedsAccountId: data.proceedsAccountId } },
        postings, current);
        await tx.fixedAsset.update({ where: key(id), data: { status: 'disposed', disposedOn: date, gross: zero, accumulated: zero } });
        return event;
      });
    },
    revalue(data: Valuation) {
      return run(async (tx) => {
        await requireScope(tx, null, 'post');
        const values = [...data.values].sort((left, right) => left.assetId.localeCompare(right.assetId));
        const fingerprint = digest({ ...data, values });
        const prior = await tx.fixedAssetRevaluation.findUnique({ where: replayKey(data.idempotencyKey),
          include: { events: { orderBy: { assetId: 'asc' }, include: includeLedger } } });
        if (prior) {
          if (prior.fingerprint !== fingerprint) throw conflict();
          return prior;
        }
        const category = await tx.fixedAssetCategory.findUniqueOrThrow({ where: key(data.categoryId) });
        if (!category.reserveAccountId || !category.revaluationAccountId) throw conflict();
        const current = await company(tx);
        const date = requireDate(current, data.date, assetDate('1900-01-01'));
        const records = await tx.fixedAsset.findMany({ where: { ...scope, categoryId: category.id, status: 'inService' },
          orderBy: { id: 'asc' }, include: includeAsset });
        const selected = new Map(values.map((item) => [item.assetId, item]));
        if (records.length !== values.length || selected.size !== values.length || records.some(({ id }) => !selected.has(id))) throw conflict();
        const batch = await tx.fixedAssetRevaluation.create({ data: { ...scope, categoryId: category.id, date, reference: data.reference,
          fingerprint, idempotencyKey: data.idempotencyKey } });
        const events = [];
        for (const record of records) {
          requireDepreciated(record, date);
          if (date >= requireService(record).end) throw conflict();
          const selectedValue = selected.get(record.id)!;
          const fairValue = new Prisma.Decimal(selectedValue.fairValue);
          const residual = new Prisma.Decimal(selectedValue.residual ?? record.residual);
          if (fairValue.lt(residual)) throw conflict();
          const oldNet = record.gross.minus(record.accumulated);
          const delta = fairValue.minus(oldNet);
          const profit = delta.gte(0) ? Prisma.Decimal.min(delta, record.revaluationLoss)
            : delta.plus(Prisma.Decimal.min(delta.abs(), record.revaluationReserve));
          const reserve = delta.minus(profit);
          events.push(await writeEvent(tx, record, { ...data, idempotencyKey: randomUUID() }, fingerprint, { kind: 'revaluation',
            batchId: batch.id, amount: delta.abs(), detail: { previousBookValue: oldNet.toFixed(4), fairValue: fairValue.toFixed(4),
              effect: delta.toFixed(4), reserve: reserve.toFixed(4), earnings: profit.toFixed(4) } }, [
            { accountId: category.assetAccountId, signed: fairValue.minus(record.gross) },
            { accountId: category.accumulatedAccountId, signed: record.accumulated },
            { accountId: category.reserveAccountId, signed: reserve.negated() },
            { accountId: category.revaluationAccountId, signed: profit.negated() },
          ], current));
          await tx.fixedAsset.update({ where: key(record.id), data: { gross: fairValue, accumulated: zero, residual,
            depreciationStart: date, depreciatedThrough: addAssetDays(date, -1), depreciationBasis: fairValue.minus(residual),
            revaluationReserve: { increment: reserve }, revaluationLoss: { decrement: profit } } });
        }
        return { ...batch, events };
      }, true);
    },
  };
}
