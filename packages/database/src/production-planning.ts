import { Prisma, type PrismaClient } from '@prisma/client';
import { productionConflict, productionContext, productionFingerprint, productionOptions, productionUnavailable } from './production-context.js';
import type { CompanyScope } from './organizations.js';

type Named = { code: string; name: string };
type Profile = Named & { branchId: string; materialLocationId: string; outputLocationId: string; journalId: string;
  wipAccountId: string; laborAccountId: string; overheadAccountId: string; scrapAccountId: string };
type Center = Named & { branchId: string; parallelSlots: number; hourlyLabor: string; hourlyOverhead: string; active: boolean };
type Bom = Named & { branchId: string; productId: string; version: number; batchQuantity: string };
type BomLine = { productId: string; kind: 'material' | 'byproduct'; quantity: string; allocationPercent: string };
type Routing = { centerId: string; sequence: number; name: string; minutesPerBatch: number; setupMinutes: number };
type Order = Named & { bomId: string; profileId: string; target: string; scheduledStart: string; idempotencyKey: string };
type Scheduled = { centerId: string; sequence: number; name: string; scheduledStart: Date; scheduledEnd: Date;
  hourlyLabor: Prisma.Decimal; hourlyOverhead: Prisma.Decimal };
const routingWithCenter = { orderBy: { sequence: 'asc' }, include: { center: true } } as const;

function schedule(routing: (Routing & { center: { active: boolean; hourlyLabor: Prisma.Decimal; hourlyOverhead: Prisma.Decimal } })[],
  scheduledStart: Date, target: string | Prisma.Decimal, batch: Prisma.Decimal) {
  if (!routing.length || routing.some((step) => !step.center.active)) throw productionConflict();
  let from = scheduledStart;
  const steps: Scheduled[] = routing.map((item) => {
    const minutes = new Prisma.Decimal(target).times(item.minutesPerBatch).dividedBy(batch).ceil().plus(item.setupMinutes).toNumber();
    const end = new Date(from.getTime() + minutes * 60_000);
    if (!Number.isSafeInteger(minutes) || Number.isNaN(end.getTime())) throw productionConflict();
    const step = { centerId: item.centerId, sequence: item.sequence, name: item.name,
      scheduledStart: from, scheduledEnd: end, hourlyLabor: item.center.hourlyLabor, hourlyOverhead: item.center.hourlyOverhead };
    from = end;
    return step;
  });
  return { steps, end: from };
}

export function productionPlanning(database: PrismaClient, actorId: string, scope: CompanyScope) {
  const { tenantId, companyId } = scope;
  const { run, key, replay, company, order, requireGrant } = productionContext(database, actorId, scope);
  const bomDetail = { lines: { orderBy: [{ kind: 'asc' }, { id: 'asc' }] }, routing: routingWithCenter } satisfies Prisma.ProductionBomInclude;
  const bom = (tx: Prisma.TransactionClient, id: string) => tx.productionBom.findUniqueOrThrow({ where: key(id), include: bomDetail });

  async function checkCapacity(tx: Prisma.TransactionClient, steps: Scheduled[]) {
    for (const item of steps) {
      const center = await tx.productionWorkCenter.findUniqueOrThrow({ where: key(item.centerId), select: { active: true, parallelSlots: true } });
      if (!center.active) throw productionConflict();
      const existing = await tx.productionStep.findMany({
        where: { ...scope, centerId: item.centerId, order: { status: 'released' },
          scheduledStart: { lt: item.scheduledEnd }, scheduledEnd: { gt: item.scheduledStart } },
        select: { scheduledStart: true, scheduledEnd: true },
      });
      const edges = existing.flatMap((other) => [
        { time: Math.max(other.scheduledStart.getTime(),item.scheduledStart.getTime()), delta: 1 },
        { time: Math.min(other.scheduledEnd.getTime(),item.scheduledEnd.getTime()), delta: -1 },
      ]).sort((left,right) => left.time - right.time || left.delta - right.delta);
      let concurrent = 0;
      for (const edge of edges) {
        concurrent += edge.delta;
        if (concurrent >= center.parallelSlots) throw productionConflict();
      }
    }
  }

  return {
    setup() {
      return run(async (tx) => {
        const [current, profiles, centers, branches, locations, products, accounts, journals] = await Promise.all([
          company(tx),
          tx.productionProfile.findMany({ where: scope, orderBy: { code: 'asc' } }),
          tx.productionWorkCenter.findMany({ where: scope, orderBy: { code: 'asc' } }),
          tx.$queryRaw<{ id: string; name: string; admin: boolean; plan: boolean; operate: boolean }[]>`
            SELECT id,name,production_scope("tenantId","companyId",id,'admin') AS admin,
              production_scope("tenantId","companyId",id,'plan') AS plan,production_scope("tenantId","companyId",id,'operate') AS operate
            FROM "OrgBranch" WHERE "tenantId" = ${tenantId}::uuid AND "companyId" = ${companyId}::uuid
              AND production_scope("tenantId","companyId",id,'view') ORDER BY name,id
          `,
          tx.stockLocation.findMany({ where: { ...scope, active: true, warehouse: { active: true, branchId: { not: null } } },
            select: { ...productionOptions, warehouse: { select: { branchId: true } } }, orderBy: { code: 'asc' } }),
          tx.$queryRaw<{ id: string; sku: string; name: string; unitId: string; unit: { code: string; precision: number } }[]>`
            SELECT * FROM production_products(${tenantId}::uuid,${companyId}::uuid)`,
          tx.ledgerAccount.findMany({ where: { ...scope, active: true, postable: true, type: { in: ['asset','expense'] } },
            select: { ...productionOptions, type: true }, orderBy: { code: 'asc' } }),
          tx.ledgerJournal.findMany({ where: { ...scope, type: 'general' }, select: productionOptions, orderBy: { code: 'asc' } }),
        ]);
        return { ...current, profiles, centers, branches, locations, products, accounts, journals };
      });
    },
    profile(data: Profile) {
      return run(async (tx) => {
        await requireGrant(tx,data.branchId,'admin');
        return tx.productionProfile.create({ data: { ...scope, ...data } });
      }, true);
    },
    center(data: Center) {
      return run(async (tx) => {
        await requireGrant(tx,data.branchId,'admin');
        return tx.productionWorkCenter.create({ data: { ...scope, ...data } });
      }, true);
    },
    updateCenter(id: string, data: Pick<Center,'name' | 'parallelSlots' | 'hourlyLabor' | 'hourlyOverhead' | 'active'>) {
      return run(async (tx) => {
        const row = await tx.productionWorkCenter.findUniqueOrThrow({ where: key(id) });
        await requireGrant(tx,row.branchId,'admin');
        if ((!data.active || data.parallelSlots < row.parallelSlots) && await tx.productionStep.count({
          where: { ...scope, centerId: id, order: { status: 'released' } },
        })) throw productionConflict();
        return tx.productionWorkCenter.update({ where: key(id), data });
      }, true);
    },
    boms(branchId?: string) {
      return run((tx) => tx.productionBom.findMany({ where: { ...scope, branchId },
        orderBy: [{ code: 'asc' }, { version: 'desc' }], include: bomDetail }));
    },
    bom(data: Bom) {
      return run(async (tx) => {
        await requireGrant(tx,data.branchId,'admin');
        return tx.productionBom.create({ data: { ...scope, ...data } });
      }, true);
    },
    line(id: string, data: BomLine) {
      return run(async (tx) => {
        const row = await bom(tx,id);
        await requireGrant(tx,row.branchId,'admin');
        return tx.productionBomLine.create({ data: { ...scope, ...data, bomId: id } });
      }, true);
    },
    routing(id: string, data: Routing) {
      return run(async (tx) => {
        const row = await bom(tx,id);
        await requireGrant(tx,row.branchId,'admin');
        return tx.productionRoutingStep.create({ data: { ...scope, ...data, bomId: id } });
      }, true);
    },
    remove(id: string, record: string, resource: 'line' | 'routing') {
      return run(async (tx) => {
        const row = await bom(tx,id);
        await requireGrant(tx,row.branchId,'admin');
        const where = { ...scope, bomId: id, id: record };
        const result = resource === 'line' ? await tx.productionBomLine.deleteMany({ where }) : await tx.productionRoutingStep.deleteMany({ where });
        return { removed: result.count === 1 };
      }, true);
    },
    activate(id: string) {
      return run(async (tx) => {
        const row = await bom(tx,id);
        await requireGrant(tx,row.branchId,'admin');
        if (row.status === 'active') return row;
        if (row.status !== 'draft') throw productionConflict();
        await tx.productionBom.updateMany({ where: { ...scope, productId: row.productId, branchId: row.branchId, status: 'active' },
          data: { status: 'retired' } });
        return tx.productionBom.update({ where: key(id), data: { status: 'active' }, include: bomDetail });
      }, true);
    },
    plan(id: string, profileId: string, target: string) {
      return run(async (tx) => {
        const row = await bom(tx,id);
        const profile = await tx.productionProfile.findUniqueOrThrow({ where: key(profileId) });
        if (row.branchId !== profile.branchId || row.status !== 'active') throw productionUnavailable();
        return tx.$queryRaw<{ productId: string; sku: string; name: string; depth: number; required: string; available: string; shortage: string }[]>`
          SELECT * FROM production_material_plan(${tenantId}::uuid,${companyId}::uuid,${id}::uuid,${profileId}::uuid,${target}::numeric)`;
      });
    },
    orders(page: number, branchId?: string) {
      return run(async (tx) => {
        const where = { ...scope, profile: { branchId } };
        const [rows, total] = await Promise.all([tx.productionOrder.findMany({ where, orderBy: [{ scheduledStart: 'desc' }, { id: 'desc' }],
          skip: (page - 1) * 30, take: 30, include: { profile: true, bom: true } }), tx.productionOrder.count({ where })]);
        return { rows, total, page, pageSize: 30 };
      });
    },
    detail(id: string) {
      return run(async (tx) => {
        const row = await order(tx,id);
        const where = { ...scope, orderId: id };
        const [materials, reservations, steps, inspections, events] = await Promise.all([
          tx.productionMaterial.findMany({ where, orderBy: { productId: 'asc' } }),
          tx.$queryRaw<object[]>`SELECT * FROM production_reservation_info(${tenantId}::uuid,${companyId}::uuid,${id}::uuid)`,
          tx.productionStep.findMany({ where, orderBy: { sequence: 'asc' } }),
          tx.productionInspection.findMany({ where, orderBy: [{ date: 'desc' }, { id: 'asc' }] }),
          tx.productionEvent.findMany({ where: { ...where, postedAt: { not: null } }, orderBy: [{ date: 'desc' }, { postedAt: 'desc' }, { id: 'asc' }] }),
        ]);
        return { row, materials, steps, inspections, events, reservations };
      });
    },
    create(data: Order) {
      return run(async (tx) => {
        const profile = await tx.productionProfile.findUniqueOrThrow({ where: key(data.profileId) });
        await requireGrant(tx,profile.branchId,'plan');
        const fingerprint = productionFingerprint(data);
        const prior = await tx.productionOrder.findUnique({ where: replay(data.idempotencyKey) });
        if (prior) {
          if (prior.fingerprint !== fingerprint) throw productionConflict();
          return prior;
        }
        const template = await bom(tx,data.bomId);
        if (template.status !== 'active' || template.branchId !== profile.branchId) throw productionConflict();
        const scheduledStart = new Date(data.scheduledStart);
        const { steps, end } = schedule(template.routing,scheduledStart,data.target,template.batchQuantity);
        const row = await tx.productionOrder.create({ data: { ...scope, ...data, scheduledStart, scheduledEnd: end, fingerprint } });
        const needs = await tx.$queryRaw<{ productId: string; required: string }[]>`
          SELECT * FROM production_requirements(${tenantId}::uuid,${companyId}::uuid,${template.id}::uuid,${data.target}::numeric)`;
        if (needs.length !== template.lines.filter((item) => item.kind === 'material').length) throw productionUnavailable();
        await tx.productionMaterial.createMany({ data: needs.map((item) => ({ ...scope, ...item, orderId: row.id })) });
        await tx.productionStep.createMany({ data: steps.map((item) => ({ ...scope, ...item, orderId: row.id })) });
        return row;
      }, true);
    },
    reschedule(id: string, start: string) {
      return run(async (tx) => {
        const row = await order(tx,id);
        await requireGrant(tx,row.profile.branchId,'plan');
        if (row.status !== 'planned') throw productionConflict();
        const scheduledStart = new Date(start);
        const existing = await tx.productionStep.findMany({ where: { ...scope, orderId: id }, orderBy: { sequence: 'asc' } });
        if (!existing.length) throw productionConflict();
        const offset = scheduledStart.getTime() - row.scheduledStart.getTime();
        const scheduledEnd = new Date(row.scheduledEnd.getTime() + offset);
        if (Number.isNaN(scheduledEnd.getTime())) throw productionConflict();
        for (const step of existing) {
          await tx.productionStep.update({ where: key(step.id), data: { scheduledStart: new Date(step.scheduledStart.getTime() + offset),
            scheduledEnd: new Date(step.scheduledEnd.getTime() + offset) } });
        }
        return tx.productionOrder.update({ where: key(id), data: { scheduledStart, scheduledEnd } });
      }, true);
    },
    release(id: string) {
      return run(async (tx) => {
        const row = await order(tx,id);
        await requireGrant(tx,row.profile.branchId,'plan');
        if (row.status === 'released') return row;
        if (row.status !== 'planned') throw productionConflict();
        const steps = await tx.productionStep.findMany({ where: { ...scope, orderId: id }, orderBy: { sequence: 'asc' } });
        await checkCapacity(tx,steps);
        return tx.productionOrder.update({ where: key(id), data: { status: 'released', releasedAt: new Date() } });
      }, true);
    },
  };
}
