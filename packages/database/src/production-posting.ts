import { randomUUID } from 'node:crypto';
import { Prisma, type ProductionEventKind, type PrismaClient } from '@prisma/client';
import { writeLedgerLines } from './ledger.js';
import { productionConflict, productionContext, productionDate, productionFingerprint, productionToday, productionUnavailable } from './production-context.js';
import type { CompanyScope } from './organizations.js';

type Header = { date: string; reference: string; idempotencyKey: string };
type Trace = { code: string; quantity: string; expiresOn?: string };
type StockLine = { productId: string; unitId: string; quantity: string; traceInputs: Trace[];
  sourceId?: string; destinationId?: string; reservationId?: string; inboundValue?: string };
type LedgerLine = { accountId: string; amount: Prisma.Decimal };
type Work = Prisma.ProductionOrderGetPayload<{ include: { profile: true; bom: { include: { lines: true } } } }>;
type EventInput = { id: string; date: Date; reference: string; fingerprint: string };
type Posted = { stockDocumentId?: string; ledgerEntryId?: string; wipChange?: Prisma.Decimal; detail: Prisma.InputJsonObject };
type Move = Header & { lines: { reservationId: string; quantity: string; traceInputs: Trace[] }[] };
type Inspect = { date: string; reference: string; checkName: string; quantity: string; passed: boolean; notes: string | null };
type Output = Header & { inspectionId: string; traceInputs: Trace[];
  byproducts: { productId: string; quantity: string; traceInputs: Trace[] }[] };

const zero = new Prisma.Decimal(0);

export function productionPosting(database: PrismaClient, actorId: string, scope: CompanyScope) {
  const { tenantId, companyId } = scope;
  const { run,key,replay,company,order,requireGrant } = productionContext(database,actorId,scope);
  const material = (tx: Prisma.TransactionClient, orderId: string, id: string) =>
    tx.productionMaterial.findFirstOrThrow({ where: { ...scope, orderId, id } });
  async function catalog(tx: Prisma.TransactionClient, id: string) {
    const [row] = await tx.$queryRaw<{ id: string; unitId: string; unit: { precision: number } }[]>`
      SELECT id,"unitId",unit FROM production_products(${tenantId}::uuid,${companyId}::uuid,${id}::uuid)`;
    if (!row) throw productionUnavailable();
    return row;
  }

  async function draftEvent(tx: Prisma.TransactionClient, row: Work, kind: ProductionEventKind, input: Header, fingerprint: string,
    links: { stepId?: string; inspectionId?: string }) {
    const [transaction] = await tx.$queryRaw<{ id: string }[]>`SELECT pg_current_xact_id()::text AS id`;
    if (!transaction) throw productionUnavailable();
    return tx.productionEvent.create({ data: { ...scope, ...links, orderId: row.id, actorId, fingerprint, kind,
      date: productionDate(input.date), reference: input.reference, idempotencyKey: input.idempotencyKey,
      detail: {}, postingXid: transaction.id }, select: { id: true, date: true, reference: true, fingerprint: true } });
  }

  function post(id: string, kind: ProductionEventKind, data: Header, task: (tx: Prisma.TransactionClient, row: Work, entry: EventInput) => Promise<Posted>,
    links: { stepId?: string; inspectionId?: string } = {}) {
    return run(async (tx) => {
      const row = await order(tx,id);
      await requireGrant(tx,row.profile.branchId,'operate');
      const fingerprint = productionFingerprint({ id,kind,data });
      const existing = await tx.productionEvent.findUnique({ where: replay(data.idempotencyKey) });
      if (existing) {
        if (existing.fingerprint !== fingerprint) throw productionConflict();
        return existing;
      }
      if ((row.status !== 'released' && !(kind === 'cancel' && row.status === 'planned')) ||
        data.date > productionToday((await company(tx)).timeZone)) throw productionConflict();
      const chronological = await tx.productionEvent.findFirst({ where: { ...scope, orderId: id, postedAt: { not: null },
        date: { gt: productionDate(data.date) }, kind: { in: ['consume','work','output','waste'] } }, select: { id: true } });
      if (chronological) throw productionConflict();
      const entry = await draftEvent(tx,row,kind,data,fingerprint,links);
      const posted = await task(tx,row,entry);
      return tx.productionEvent.update({ where: key(entry.id), data: { ...posted, postedAt: new Date(), postingXid: null } });
    }, true);
  }

  async function stock(tx: Prisma.TransactionClient, event: EventInput, kind: 'delivery' | 'receipt', lines: StockLine[]) {
    const document = await tx.stockDocument.create({ data: { ...scope, kind, date: event.date, reference: event.reference,
      idempotencyKey: event.id, fingerprint: event.fingerprint }, select: { id: true } });
    await tx.productionEvent.update({ where: key(event.id), data: { stockDocumentId: document.id }, select: { id: true } });
    await tx.stockDocumentLine.createMany({ data: lines.map((line, index) => ({ ...scope, ...line, documentId: document.id,
      position: index + 1, baseQuantity: line.quantity })) });
    const [posted] = await tx.$queryRaw<{ id: string | null }[]>`SELECT stock_post(${tenantId}::uuid,${companyId}::uuid,${document.id}::uuid) AS id`;
    if (!posted?.id) throw productionUnavailable();
    const movement = await tx.stockMovement.aggregate({ where: { ...scope, line: { documentId: document.id } }, _sum: { value: true } });
    return { stockDocumentId: document.id, cost: movement._sum.value ?? zero };
  }

  async function control(tx: Prisma.TransactionClient, purpose: 'costOfSales' | 'goodsReceived') {
    return (await tx.ledgerPostingMap.findUniqueOrThrow({ where: { tenantId_companyId_purpose: { ...scope,purpose } },
      select: { accountId: true } })).accountId;
  }

  async function ledger(tx: Prisma.TransactionClient, row: Work, event: EventInput, lines: LedgerLine[]) {
    const amounts = new Map<string, Prisma.Decimal>();
    for (const line of lines) amounts.set(line.accountId,(amounts.get(line.accountId) ?? zero).plus(line.amount));
    const postings = [...amounts].filter(([,amount]) => !amount.isZero());
    if (!postings.length) return undefined;
    const { baseCurrency } = await company(tx);
    const entry = await tx.ledgerEntry.create({ data: { ...scope, date: event.date, journalId: row.profile.journalId, description: event.reference,
      rate: '1', rateDate: event.date, rateSource: 'base', currency: baseCurrency, baseCurrency, idempotencyKey: event.id,
      fingerprint: event.fingerprint, sourceType: 'manufacturing', sourceId: event.id, sourceEvent: 'posted' }, select: { id: true } });
    await writeLedgerLines(tx, scope, entry.id, postings.map(([accountId,amount]) => ({ accountId,
      debit: amount.gt(0) ? amount.toFixed(4) : '0', credit: amount.lt(0) ? amount.abs().toFixed(4) : '0' })), '1');
    await tx.ledgerEntry.update({ where: key(entry.id), data: { status: 'posted', postedById: actorId }, select: { id: true } });
    return entry.id;
  }

  async function releaseReservations(tx: Prisma.TransactionClient, id: string) {
    const rows = await tx.productionReservation.findMany({ where: { ...scope, orderId: id }, select: { inventoryReservationId: true } });
    const stock = await tx.stockReservation.findMany({
      where: { ...scope, id: { in: rows.map((item) => item.inventoryReservationId) }, releasedAt: null },
      select: { id: true, quantity: true, consumed: true },
    });
    const active = stock.filter((item) => item.quantity.gt(item.consumed));
    for (const item of active) {
      const [released] = await tx.$queryRaw<{ id: string | null }[]>`SELECT stock_release(${tenantId}::uuid,${companyId}::uuid,${item.id}::uuid) AS id`;
      if (!released?.id) throw productionUnavailable();
    }
    return active.length;
  }

  return {
    reserve(id: string, data: Header & { lines: { materialId: string; quantity: string }[] }) {
      return post(id,'reserve',data,async (tx,row,event) => {
        const reserved: { materialId: string; reservationId: string; quantity: string }[] = [];
        for (const line of data.lines) {
          const item = await material(tx,id,line.materialId);
          const existing = await tx.productionReservation.findMany({
            where: { ...scope, orderId: id, materialId: item.id }, select: { inventoryReservationId: true },
          });
          const stock = await tx.stockReservation.findMany({ where: { ...scope, releasedAt: null,
            id: { in: existing.map((record) => record.inventoryReservationId) } }, select: { quantity: true, consumed: true } });
          const pending = stock.reduce((sum,current) => sum.plus(current.quantity.minus(current.consumed)),zero);
          if (item.required.minus(item.used).minus(item.wasted).minus(pending).lt(line.quantity)) throw productionConflict();
          const [created] = await tx.$queryRaw<{ id: string | null }[]>`SELECT stock_reserve(
            ${tenantId}::uuid,${companyId}::uuid,${item.productId}::uuid,${row.profile.materialLocationId}::uuid,
            ${line.quantity}::numeric,${randomUUID()}::uuid,${event.fingerprint}) AS id`;
          if (!created?.id) throw productionUnavailable();
          const link = await tx.productionReservation.create({ data: { ...scope, orderId: id, materialId: item.id,
            inventoryReservationId: created.id, eventId: event.id } });
          reserved.push({ materialId: item.id, reservationId: link.id, quantity: line.quantity });
        }
        return { detail: { reserved } };
      });
    },
    move(id: string, kind: 'consume' | 'waste', data: Move) {
      return post(id,kind,data,async (tx,row,event) => {
        const ids = data.lines.map((line) => line.reservationId);
        const links = await tx.productionReservation.findMany({ where: { ...scope, orderId: id, id: { in: ids } } });
        if (links.length !== ids.length) throw productionConflict();
        const byId = new Map(links.map((link) => [link.id,link]));
        const lines = [];
        for (const line of data.lines) {
          const mapped = byId.get(line.reservationId)!;
          const item = await material(tx,id,mapped.materialId);
          const product = await catalog(tx,item.productId);
          lines.push({ productId: product.id, unitId: product.unitId, reservationId: mapped.inventoryReservationId,
            quantity: line.quantity, traceInputs: line.traceInputs, sourceId: row.profile.materialLocationId });
          await tx.productionMaterial.update({ where: key(item.id), data: kind === 'consume'
            ? { used: { increment: line.quantity } } : { wasted: { increment: line.quantity } } });
        }
        const receipt = await stock(tx,event,'delivery',lines);
        const cost = receipt.cost;
        const ledgerEntryId = cost.gt(0) ? await ledger(tx,row,event,[
          { accountId: kind === 'consume' ? row.profile.wipAccountId : row.profile.scrapAccountId, amount: cost },
          { accountId: await control(tx,'costOfSales'), amount: cost.negated() },
        ]) : undefined;
        if (kind === 'consume' && cost.gt(0)) await tx.productionOrder.update({ where: key(id), data: { wip: { increment: cost } } });
        return { stockDocumentId: receipt.stockDocumentId, ledgerEntryId, wipChange: kind === 'consume' ? cost : zero,
          detail: { cost: cost.toFixed(4), lines: data.lines.map(({ reservationId,quantity }) => ({ reservationId,quantity })) } };
      });
    },
    time(id: string, data: Header & { stepId: string; minutes: number }) {
      return post(id,'work',data,async (tx,row,event) => {
        const step = await tx.productionStep.findFirstOrThrow({ where: { ...scope, orderId: id, id: data.stepId } });
        const [cost] = await tx.$queryRaw<{ labor: string; overhead: string }[]>`SELECT
          round(${step.hourlyLabor.toFixed(4)}::numeric * ${data.minutes}::int / 60,4)::text AS labor,
          round(${step.hourlyOverhead.toFixed(4)}::numeric * ${data.minutes}::int / 60,4)::text AS overhead`;
        if (!cost) throw productionUnavailable();
        const labor = new Prisma.Decimal(cost.labor);
        const overhead = new Prisma.Decimal(cost.overhead);
        const amount = labor.plus(overhead);
        const ledgerEntryId = await ledger(tx,row,event,[
          { accountId: row.profile.wipAccountId, amount },
          { accountId: row.profile.laborAccountId, amount: labor.negated() },
          { accountId: row.profile.overheadAccountId, amount: overhead.negated() },
        ]);
        await tx.productionOrder.update({ where: key(id), data: { wip: { increment: amount } } });
        await tx.productionStep.update({ where: key(step.id), data: { loggedMinutes: { increment: data.minutes } } });
        return { ledgerEntryId, wipChange: amount, detail: { minutes: data.minutes, labor: cost.labor, overhead: cost.overhead } };
      },{ stepId: data.stepId });
    },
    inspect(id: string, data: Inspect) {
      return run(async (tx) => {
        const row = await order(tx,id);
        await requireGrant(tx,row.profile.branchId,'operate');
        const finished = await catalog(tx,row.bom.productId);
        const quantity = new Prisma.Decimal(data.quantity);
        if (row.status !== 'released' || quantity.gt(row.target.minus(row.produced)) ||
          !quantity.equals(quantity.toDecimalPlaces(finished.unit.precision)) ||
          data.date > productionToday((await company(tx)).timeZone)) throw productionConflict();
        return tx.productionInspection.create({ data: { ...scope, ...data, date: productionDate(data.date), orderId: id, inspectorId: actorId } });
      },true);
    },
    output(id: string, data: Output) {
      return post(id,'output',data,async (tx,row,event) => {
        const inspection = await tx.productionInspection.findFirstOrThrow({ where: { ...scope, id: data.inspectionId, orderId: id, passed: true } });
        const remaining = row.target.minus(row.produced);
        if (inspection.date > event.date || inspection.quantity.gt(remaining) || !row.wip.gt(0) ||
          await tx.productionStep.count({ where: { ...scope, orderId: id, loggedMinutes: 0 } })) throw productionConflict();
        const [value] = await tx.$queryRaw<{ amount: string }[]>`
          SELECT round(${row.wip.toFixed(4)}::numeric * ${inspection.quantity.toFixed(6)}::numeric / ${remaining.toFixed(6)}::numeric,4)::text AS amount
        `;
        if (!value) throw productionUnavailable();
        const allocated = new Prisma.Decimal(value.amount);
        const product = await catalog(tx,row.bom.productId);
        const lines: StockLine[] = [];
        let byproductCost = zero;
        const earlier = await tx.productionEvent.findMany({ where: { ...scope, orderId: id, kind: 'output', postedAt: { not: null } }, select: { detail: true } });
        const byproductQuantities = new Map<string,Prisma.Decimal>();
        for (const result of earlier) {
          for (const item of (result.detail as { byproducts: { productId: string; quantity: string }[] }).byproducts) {
            byproductQuantities.set(item.productId,(byproductQuantities.get(item.productId) ?? zero).plus(item.quantity));
          }
        }
        const byproducts = [];
        for (const result of data.byproducts) {
          const template = row.bom.lines.find((item) => item.kind === 'byproduct' && item.productId === result.productId);
          if (!template) throw productionConflict();
          const secondary = await catalog(tx,result.productId);
          const past = byproductQuantities.get(result.productId) ?? zero;
          const cap = template.quantity.times(row.target).dividedBy(row.bom.batchQuantity)
            .toDecimalPlaces(secondary.unit.precision,Prisma.Decimal.ROUND_CEIL);
          if (past.plus(result.quantity).gt(cap)) throw productionConflict();
          const share = Prisma.Decimal.min(allocated.times(template.allocationPercent).dividedBy(100).toDecimalPlaces(4),allocated.minus(byproductCost));
          byproductCost = byproductCost.plus(share);
          const item = { productId: secondary.id, unitId: secondary.unitId, quantity: result.quantity,
            traceInputs: result.traceInputs, destinationId: row.profile.outputLocationId, inboundValue: share.toFixed(4) };
          lines.push(item);
          byproducts.push({ productId: item.productId, quantity: item.quantity, cost: item.inboundValue });
        }
        lines.unshift({ productId: product.id, unitId: product.unitId, quantity: inspection.quantity.toFixed(6),
          traceInputs: data.traceInputs, destinationId: row.profile.outputLocationId, inboundValue: allocated.minus(byproductCost).toFixed(4) });
        const receipt = await stock(tx,event,'receipt',lines);
        if (!receipt.cost.equals(allocated)) throw productionConflict();
        const ledgerEntryId = allocated.gt(0) ? await ledger(tx,row,event,[
          { accountId: await control(tx,'goodsReceived'), amount: allocated },
          { accountId: row.profile.wipAccountId, amount: allocated.negated() },
        ]) : undefined;
        await tx.productionOrder.update({ where: key(id), data: { produced: { increment: inspection.quantity }, wip: { decrement: allocated } } });
        return { stockDocumentId: receipt.stockDocumentId, ledgerEntryId, wipChange: allocated.negated(),
          detail: { quantity: inspection.quantity.toFixed(6), cost: allocated.toFixed(4), byproducts } };
      },{ inspectionId: data.inspectionId });
    },
    close(id: string, kind: 'close' | 'cancel', data: Header) {
      return post(id,kind,data,async (tx,row,event) => {
        if (kind === 'close' && !row.produced.equals(row.target)) throw productionConflict();
        if (kind === 'cancel' && await tx.productionEvent.count({ where: { ...scope, orderId: id, postedAt: { not: null },
          kind: { in: ['work','consume','waste','output'] } } })) throw productionConflict();
        const variance = row.wip;
        const released = await releaseReservations(tx,id);
        const ledgerEntryId = await ledger(tx,row,event,[
          { accountId: row.profile.scrapAccountId, amount: variance },
          { accountId: row.profile.wipAccountId, amount: variance.negated() },
        ]);
        await tx.productionOrder.update({ where: key(id), data: { wip: zero, status: kind === 'close' ? 'completed' : 'cancelled', closedAt: new Date() } });
        return { ledgerEntryId, wipChange: variance.negated(), detail: { reservationsReleased: released, variance: variance.toFixed(4) } };
      });
    },
  };
}
