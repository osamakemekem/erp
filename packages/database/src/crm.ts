import { createHash } from 'node:crypto';
import type { CrmActivityKind, CrmLeadStatus, CrmStageOutcome, Prisma, PrismaClient } from '@prisma/client';
import { OrganizationError, organizationTransaction, type CompanyScope } from './organizations.js';

type Action = 'view' | 'create' | 'update' | 'convert' | 'admin';
type Definition = 'sources' | 'segments' | 'pipelines';
type Reference = { code: string; name: string };
type Lead = { branchId: string; assignedToId?: string; sourceId: string | null; name: string; companyName: string | null;
  email: string | null; phone: string | null; taxNumber: string | null };
type Opportunity = { branchId: string; assignedToId?: string; leadId: string | null; contactId: string | null; pipelineId: string;
  stageId: string; title: string; expectedAmount: string; currency: string; expectedClose: string };
type Activity = { branchId: string; assignedToId?: string; leadId: string | null; opportunityId: string | null;
  kind: CrmActivityKind; subject: string; body: string | null; dueAt: string | null; remindAt: string | null };
type Quote = { idempotencyKey: string; date: string; validThrough: string; priceListId: string | null; notes: string | null;
  lines: { productId: string; unitId: string; quantity: string; unitPrice: string; discountPercent: string }[] };

const day = (value: string) => new Date(value + 'T00:00:00Z');
const pageSize = 25;
const windowFor = (page: number) => ({ skip: (page - 1) * pageSize, take: pageSize });
const contains = (value: string) => ({ contains: value.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' as const });
const leadInclude = { source: { select: { id: true, name: true } }, segments: { include: { segment: { select: { id: true, name: true } } } } };
const opportunityInclude = { stage: true, pipeline: { select: { name: true } }, quotation: { select: { quoteId: true } } };

async function pageOf<T>(page: number, rowQuery: Promise<T[]>, countQuery: Promise<number>) {
  const [rows, total] = await Promise.all([rowQuery, countQuery]);
  return { rows, total, page, pageSize };
}

export function crmStore(database: PrismaClient, actorId: string, scope: CompanyScope) {
  const { tenantId, companyId } = scope;
  const key = (id: string) => ({ tenantId_companyId_id: { ...scope, id } });
  const can = async (tx: Prisma.TransactionClient, action: Action, branchId: string | null = null, discover = branchId === null) => {
    const [result] = await tx.$queryRaw<{ allowed: boolean }[]>`SELECT crm_scope(
      ${tenantId}::uuid,${companyId}::uuid,${branchId}::uuid,${action},${discover}) AS allowed`;
    return result?.allowed === true;
  };
  const run = <T>(action: Action, task: (tx: Prisma.TransactionClient) => Promise<T>, branchId: string | null = null, discover = branchId === null) =>
    organizationTransaction(database, actorId, async (tx) => {
      await tx.$queryRaw`SELECT set_config('erp.tenant_id',${tenantId},true), set_config('erp.company_id',${companyId},true)`;
      if (!await can(tx, action, branchId, discover)) throw new OrganizationError('unavailable');
      if (action !== 'view') await tx.$queryRaw`SELECT ledger_lock(${companyId}::uuid)::text`;
      return task(tx);
    });

  const owned = <T extends { assignedToId: string }>(row: T) => ({ ...row, own: row.assignedToId === actorId });
  function quotation(tx: Prisma.TransactionClient, id: string) {
    return tx.$queryRaw<{ quote: object | null }[]>`SELECT crm_quote_summary(${tenantId}::uuid,${companyId}::uuid,${id}::uuid) AS quote`;
  }

  return {
    setup() {
      return run('view', async (tx) => {
        const [company, branches, sources, segments, pipelines, admin] = await Promise.all([
          tx.orgCompany.findUniqueOrThrow({ where: { tenantId_id: { tenantId, id: companyId } }, select: { baseCurrency: true, timeZone: true } }),
          tx.$queryRaw<{ id: string; name: string; create: boolean; update: boolean; admin: boolean; convert: boolean }[]>`
            SELECT b.id,b.name,crm_scope(${tenantId}::uuid,${companyId}::uuid,b.id,'create') AS "create",
              crm_scope(${tenantId}::uuid,${companyId}::uuid,b.id,'update') AS "update",
              crm_scope(${tenantId}::uuid,${companyId}::uuid,b.id,'admin') AS admin,
              crm_scope(${tenantId}::uuid,${companyId}::uuid,b.id,'convert') AS convert
            FROM "OrgBranch" b WHERE b."tenantId" = ${tenantId}::uuid AND b."companyId" = ${companyId}::uuid
              AND crm_scope(${tenantId}::uuid,${companyId}::uuid,b.id,'view') ORDER BY b.name,b.id
          `,
          tx.crmSource.findMany({ where: scope, orderBy: { code: 'asc' } }),
          tx.crmSegment.findMany({ where: scope, orderBy: { code: 'asc' } }),
          tx.crmPipeline.findMany({ where: scope, orderBy: { code: 'asc' }, include: { stages: { orderBy: { position: 'asc' } } } }),
          can(tx, 'admin', null, false),
        ]);
        return { company, actorId, branches, sources, segments, pipelines, admin };
      });
    },

    definition(kind: Definition, data: Reference & { active: boolean }, id?: string) {
      return run('admin', async (tx) => {
        if (kind === 'sources') return id ? tx.crmSource.update({ where: key(id), data }) : tx.crmSource.create({ data: { ...scope, ...data } });
        if (kind === 'segments') return id ? tx.crmSegment.update({ where: key(id), data }) : tx.crmSegment.create({ data: { ...scope, ...data } });
        return id ? tx.crmPipeline.update({ where: key(id), data }) : tx.crmPipeline.create({ data: { ...scope, ...data } });
      }, null, false);
    },

    stage(pipelineId: string, data: { name: string; position: number; probability: string; outcome: CrmStageOutcome }) {
      return run('admin', (tx) => tx.crmStage.create({ data: { ...scope, pipelineId, ...data } }), null, false);
    },

    members(branchId: string) {
      return run('admin', (tx) => tx.$queryRaw<{ id: string; email: string }[]>`
        SELECT * FROM crm_members(${tenantId}::uuid,${companyId}::uuid,${branchId}::uuid)
      `, branchId);
    },

    customers(branchId: string, search: string) {
      return run('view', (tx) => tx.$queryRaw<object[]>`
        SELECT * FROM crm_customers(${tenantId}::uuid,${companyId}::uuid,${branchId}::uuid,${search})
      `, branchId);
    },

    products(branchId: string, search: string) {
      return run('convert', (tx) => tx.$queryRaw<object[]>`
        SELECT * FROM crm_products(${tenantId}::uuid,${companyId}::uuid,${branchId}::uuid,${search})
      `, branchId);
    },

    leads(query: { page: number; branchId?: string; status?: CrmLeadStatus; segmentId?: string; search?: string }) {
      return run('view', (tx) => {
        const { page, search, segmentId, ...filters } = query;
        const where: Prisma.CrmLeadWhereInput = { ...scope, ...filters, segments: segmentId ? { some: { segmentId } } : undefined,
          OR: search ? [{ name: contains(search) }, { companyName: contains(search) }, { email: contains(search) }] : undefined };
        return pageOf(page, tx.crmLead.findMany({ where, ...windowFor(page), orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], include: leadInclude }),
          tx.crmLead.count({ where })).then((result) => ({ ...result, rows: result.rows.map(owned) }));
      });
    },

    lead(id: string) {
      return run('view', async (tx) => {
        const row = await tx.crmLead.findUniqueOrThrow({ where: key(id), include: leadInclude });
        const events = await tx.crmEvent.findMany({ where: { ...scope, leadId: id }, orderBy: [{ at: 'desc' }, { id: 'asc' }], take: 50 });
        return { row: owned(row), events };
      });
    },

    addLead(data: Lead) {
      return run('create', (tx) => tx.crmLead.create({ data: { ...scope, ...data, assignedToId: data.assignedToId ?? actorId } }), data.branchId);
    },

    updateLead(id: string, data: Partial<Omit<Lead, 'branchId'>> & { status?: Exclude<CrmLeadStatus, 'converted'> }) {
      return run('update', (tx) => tx.crmLead.update({ where: key(id), data }));
    },

    segment(leadId: string, segmentId: string, included: boolean) {
      return run('update', async (tx) => {
        const where = { ...scope, leadId, segmentId };
        const lead = await tx.crmLead.findUniqueOrThrow({ where: key(leadId) });
        if (!await can(tx, 'update', lead.branchId)) throw new OrganizationError('unavailable');
        if (included) await tx.crmLeadSegment.createMany({ data: where, skipDuplicates: true });
        else await tx.crmLeadSegment.deleteMany({ where });
        return { leadId, segmentId, included };
      });
    },

    convertLead(id: string) {
      return run('convert', async (tx) => {
        const [result] = await tx.$queryRaw<{ contactId: string | null }[]>`
          SELECT crm_convert_lead(${tenantId}::uuid,${companyId}::uuid,${id}::uuid) AS "contactId"
        `;
        if (!result?.contactId) throw new OrganizationError('unavailable');
        return { leadId: id, contactId: result.contactId };
      });
    },

    opportunities(query: { page: number; branchId?: string; pipelineId?: string; stageId?: string; search?: string }) {
      return run('view', (tx) => {
        const { page, search, ...filters } = query;
        const where = { ...scope, ...filters, title: search ? contains(search) : undefined };
        return pageOf(page, tx.crmOpportunity.findMany({ where, ...windowFor(page), orderBy: [{ expectedClose: 'asc' }, { id: 'asc' }],
          include: opportunityInclude }), tx.crmOpportunity.count({ where })).then((result) => ({ ...result, rows: result.rows.map(owned) }));
      });
    },

    opportunity(id: string) {
      return run('view', async (tx) => {
        const row = await tx.crmOpportunity.findUniqueOrThrow({ where: key(id), include: opportunityInclude });
        const events = await tx.crmEvent.findMany({ where: { ...scope, opportunityId: id }, orderBy: [{ at: 'desc' }, { id: 'asc' }], take: 50 });
        const quote = row.quotation?.quoteId ? (await quotation(tx, row.quotation.quoteId))[0]?.quote ?? null : null;
        return { row: owned(row), events, quote };
      });
    },

    addOpportunity(data: Opportunity) {
      return run('create', (tx) => tx.crmOpportunity.create({ data: { ...scope, ...data, assignedToId: data.assignedToId ?? actorId,
        expectedClose: day(data.expectedClose) } }), data.branchId);
    },

    updateOpportunity(id: string, data: Partial<Pick<Opportunity, 'assignedToId' | 'stageId' | 'title' | 'expectedAmount' | 'currency' | 'expectedClose'>>) {
      return run('update', (tx) => tx.crmOpportunity.update({ where: key(id), data: { ...data,
        expectedClose: data.expectedClose ? day(data.expectedClose) : undefined } }));
    },

    quote(id: string, data: Quote) {
      return run('convert', async (tx) => {
        const fingerprint = createHash('sha256').update(JSON.stringify({ id, ...data })).digest('hex');
        const [result] = await tx.$queryRaw<{ id: string | null }[]>`SELECT crm_convert_quote(
          ${tenantId}::uuid,${companyId}::uuid,${id}::uuid,${data.idempotencyKey}::uuid,${fingerprint},${data.date}::date,
          ${data.validThrough}::date,${data.priceListId}::uuid,${data.notes},${JSON.stringify(data.lines)}::jsonb) AS id`;
        if (!result?.id) throw new OrganizationError('unavailable');
        const [record] = await quotation(tx, result.id);
        if (!record?.quote) throw new OrganizationError('unavailable');
        return record.quote;
      });
    },

    activities({ page, reminders, ...filters }: { page: number; branchId?: string; leadId?: string; opportunityId?: string; reminders: boolean }) {
      return run('view', (tx) => {
        const where = { ...scope, ...filters, ...(reminders ? { assignedToId: actorId, completedAt: null, remindAt: { lte: new Date() } } : {}) };
        return pageOf(page, tx.crmActivity.findMany({ where, ...windowFor(page), orderBy: [{ dueAt: 'asc' }, { createdAt: 'desc' }, { id: 'asc' }] }),
          tx.crmActivity.count({ where })).then((result) => ({ ...result, rows: result.rows.map(owned) }));
      });
    },

    addActivity(data: Activity) {
      return run('create', (tx) => tx.crmActivity.create({ data: { ...scope, ...data, assignedToId: data.assignedToId ?? actorId, createdById: actorId,
        dueAt: data.dueAt ? new Date(data.dueAt) : null, remindAt: data.remindAt ? new Date(data.remindAt) : null } }), data.branchId);
    },

    completeActivity(id: string) {
      return run('update', async (tx) => {
        const row = await tx.crmActivity.findUniqueOrThrow({ where: key(id) });
        if (!await can(tx, 'update', row.branchId)) throw new OrganizationError('unavailable');
        return row.completedAt ? row : tx.crmActivity.update({ where: key(id), data: { completedAt: new Date(), completedById: actorId } });
      });
    },

    forecast(from: string, to: string, branchId?: string, includeStages = false) {
      return run('view', async (tx) => {
        const [row] = await tx.$queryRaw<{ monthly: object[]; stages: object[] }[]>`
          WITH visible AS (
            SELECT to_char(date_trunc('month', o."expectedClose"), 'YYYY-MM') AS month, o.currency,
              o."pipelineId", s.id AS "stageId", s.name AS stage, s.position, s.outcome, o."expectedAmount" AS expected,
              o."expectedAmount" * s.probability / 100 AS weighted
            FROM "CrmOpportunity" o JOIN "CrmStage" s ON s."tenantId" = o."tenantId" AND s."companyId" = o."companyId"
              AND s."pipelineId" = o."pipelineId" AND s.id = o."stageId"
            WHERE o."tenantId" = ${tenantId}::uuid AND o."companyId" = ${companyId}::uuid
              AND o."expectedClose" BETWEEN ${from}::date AND ${to}::date
              AND (${branchId ?? null}::uuid IS NULL OR o."branchId" = ${branchId ?? null}::uuid)
          ), monthly AS (
            SELECT month, currency, count(*)::integer AS opportunities,
              coalesce(sum(expected) FILTER (WHERE outcome = 'open'), 0)::text AS open,
              coalesce(round(sum(weighted) FILTER (WHERE outcome = 'open'), 4), 0)::text AS weighted,
              coalesce(sum(expected) FILTER (WHERE outcome = 'won'), 0)::text AS won
            FROM visible GROUP BY month, currency
          ), stages AS (
            SELECT v."stageId", s.name AS pipeline, v.stage, v.position, v.outcome, v.currency, count(*)::integer AS opportunities,
              sum(v.expected)::text AS expected, coalesce(round(sum(v.weighted) FILTER (WHERE v.outcome = 'open'), 4), 0)::text AS weighted
            FROM visible v JOIN "CrmPipeline" s ON (s."tenantId", s."companyId", s.id) = (${tenantId}::uuid, ${companyId}::uuid, v."pipelineId")
            WHERE ${includeStages} GROUP BY v."stageId", s.name, v.stage, v.position, v.outcome, v.currency
          )
          SELECT coalesce((SELECT jsonb_agg(to_jsonb(m) ORDER BY m.month, m.currency) FROM monthly m), '[]') AS monthly,
            coalesce((SELECT jsonb_agg(to_jsonb(s) - 'position' ORDER BY s.pipeline, s.position, s."stageId", s.currency) FROM stages s), '[]') AS stages`;
        if (!row) throw new OrganizationError('unavailable');
        return row;
      }, branchId ?? null);
    },
  };
}
