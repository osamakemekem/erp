import type { Prisma,PrismaClient } from '@prisma/client';
import { analyticsDatasets,type AnalyticsDataset } from './analytics-datasets.js';
import { OrganizationError,organizationTransaction,type CompanyScope } from './organizations.js';

const groups = { none: '',code: 'code',status: 'status',month: "to_char(day,'YYYY-MM')",branch: 'branch::text' } as const;
const sorts = { date: 'day',code: 'code',amount: 'amount',quantity: 'quantity',count: 'count' } as const;
export type AnalyticsDefinition = { dataset: AnalyticsDataset; branchId: string | null; from: string | null; to: string | null;
  search: string; status: string; group: keyof typeof groups; sort: keyof typeof sorts; direction: 'asc' | 'desc'; bucket?: string };
type Row = { id?: string; date?: string | null; code?: string; label?: string; status?: string; branch?: string | null;
  bucket?: string; amount: string | null; quantity: string | null; count?: number };
export type AnalyticsResult = { rows: Row[]; total: number; currency: string;
  totals: { count: number; amount: string | null; quantity: string | null } };
type SaveInput = { name: string; definition: AnalyticsDefinition; pinned: boolean; scheduleHour: number | null };
type Dates = { from: string; to: string };
type ComparisonPeriod = Dates & { branchId?: string };
type ComparableDefinition = AnalyticsDefinition & Dates;
type Comparison = { currency: string; primary: AnalyticsResult['totals']; comparison: AnalyticsResult['totals']; delta: AnalyticsResult['totals'] };
const maxExport = 1500;
const comparableDatasets = new Set<AnalyticsDataset>(['finance', 'sales', 'purchases', 'pos', 'payroll', 'projects', 'treasury', 'tax']);

function reportFilters(definition: AnalyticsDefinition) {
  const group = groups[definition.group];
  const partition = group ? `AND ($7::text IS NULL OR coalesce(${group},'')=$7)` : 'AND $7::text IS NULL';
  return `($6::text = '' OR strpos(lower(code || ' ' || label),lower($6)) > 0) ${partition}
    AND ($8::text = '' OR lower(status)=lower($8))`;
}

async function authorize(tx: Prisma.TransactionClient,scope: CompanyScope,definition: AnalyticsDefinition,exporting: boolean) {
  const dataset = analyticsDatasets[definition.dataset];
  const branch = definition.branchId;
  if (!dataset || (branch && !dataset.branch) || (definition.group === 'branch' && !dataset.branch)) throw new OrganizationError('conflict');
  const extra = 'extra' in dataset ? [...dataset.extra] : [];
  const [result] = await tx.$queryRaw<{ allowed: boolean }[]>`
    SELECT org_analytics_permitted(${scope.tenantId}::uuid) AND org_feature_permitted(${scope.tenantId}::uuid,${dataset.feature})
      AND (${branch}::uuid IS NULL OR EXISTS (SELECT 1 FROM "OrgBranch" b
        WHERE (b."tenantId",b."companyId",b.id)=(${scope.tenantId}::uuid,${scope.companyId}::uuid,${branch}::uuid)))
      AND NOT EXISTS (SELECT 1 FROM unnest(${[dataset.permission,...extra,'analytics.view',...(exporting ? ['analytics.export'] : [])]}::text[]) AS required(permission)
        WHERE org_can(${scope.tenantId}::uuid,required.permission,${scope.companyId}::uuid,${branch}::uuid,false) IS NOT TRUE) AS allowed`;
  if (!result?.allowed) throw new OrganizationError('unavailable');
}

async function query(tx: Prisma.TransactionClient,scope: CompanyScope,definition: AnalyticsDefinition,limit: number,offset: number) {
  const dataset = analyticsDatasets[definition.dataset];
  const group = groups[definition.group];
  const grouping = Boolean(group) && definition.bucket === undefined;
  const ordering = grouping ? ['amount','quantity','count'].includes(definition.sort) ? definition.sort : 'bucket'
    : definition.sort === 'count' ? 'day' : sorts[definition.sort];
  const direction = definition.direction === 'asc' ? 'ASC' : 'DESC';
  const visible = grouping
    ? `SELECT coalesce(${group},'') AS bucket,count(*)::int AS count,sum(amount) AS amount,sum(quantity) AS quantity FROM filtered GROUP BY 1`
    : 'SELECT id,day,code,label,status,branch,amount,quantity FROM filtered';
  const columns = grouping ? 'bucket,count,amount::text,quantity::text' : 'id,day::text AS date,code,label,status,branch,amount::text,quantity::text';
  const tie = grouping ? 'bucket' : 'id';
  const order = `visible.${ordering} ${direction} NULLS LAST,visible.${tie} ASC`;
  const [result] = await tx.$queryRawUnsafe<{ result: AnalyticsResult }[]>(`
    WITH source(id,day,code,label,status,branch,amount,quantity) AS (${dataset.sql}),
    filtered AS (SELECT * FROM source WHERE ($3::uuid IS NULL OR branch=$3::uuid) AND ${reportFilters(definition)}
      AND ($4::date IS NULL OR day >= $4::date) AND ($5::date IS NULL OR day <= $5::date)),
    visible AS (${visible}),
    totals AS (SELECT count(*)::int AS count,sum(amount)::text AS amount,sum(quantity)::text AS quantity FROM filtered),
    page AS (SELECT ${columns},row_number() OVER (ORDER BY ${order}) AS position FROM visible ORDER BY ${order} LIMIT $9 OFFSET $10)
    SELECT jsonb_build_object('rows',coalesce((SELECT jsonb_agg(to_jsonb(p)-'position' ORDER BY p.position) FROM page p),'[]'::jsonb),
      'total',(SELECT count(*)::int FROM visible),'totals',(SELECT to_jsonb(t) FROM totals t),
      'currency',(SELECT "baseCurrency" FROM "OrgCompany" WHERE ("tenantId",id)=($1::uuid,$2::uuid))) AS result`,
    scope.tenantId,scope.companyId,definition.branchId,definition.from,definition.to,definition.search,
    definition.bucket ?? null,definition.status,limit,offset);
  if (!result?.result) throw new OrganizationError('unavailable');
  return result.result;
}

async function comparePeriods(tx: Prisma.TransactionClient, scope: CompanyScope, definition: ComparableDefinition, comparison: ComparisonPeriod) {
  const dataset = analyticsDatasets[definition.dataset];
  const [row] = await tx.$queryRawUnsafe<{ result: Comparison }[]>(`
    WITH source(id,day,code,label,status,branch,amount,quantity) AS (${dataset.sql}),
    matched AS (
      SELECT day, branch, amount, quantity FROM source WHERE ${reportFilters(definition)}
        AND ($3::uuid IS NULL OR $11::uuid IS NULL OR branch IN ($3::uuid,$11::uuid))
        AND (day BETWEEN $4::date AND $5::date OR day BETWEEN $9::date AND $10::date)
    ), periods AS (
      SELECT p.name, count(m.day)::int AS count, sum(m.amount) AS amount, sum(m.quantity) AS quantity
      FROM (VALUES ('primary', $4::date, $5::date, $3::uuid), ('comparison', $9::date, $10::date, $11::uuid)) p(name,first_day,last_day,branch)
      LEFT JOIN matched m ON m.day BETWEEN p.first_day AND p.last_day AND (p.branch IS NULL OR m.branch=p.branch) GROUP BY p.name
    )
    SELECT jsonb_build_object('currency', c."baseCurrency",
      'primary', jsonb_build_object('count', p.count, 'amount', p.amount::text, 'quantity', p.quantity::text),
      'comparison', jsonb_build_object('count', q.count, 'amount', q.amount::text, 'quantity', q.quantity::text),
      'delta', jsonb_build_object('count', p.count - q.count,
        'amount', (CASE WHEN p.amount IS NOT NULL OR q.amount IS NOT NULL THEN
          CASE WHEN p.count = 0 THEN 0 ELSE p.amount END - CASE WHEN q.count = 0 THEN 0 ELSE q.amount END END)::text,
        'quantity', (CASE WHEN p.quantity IS NOT NULL OR q.quantity IS NOT NULL THEN
          CASE WHEN p.count = 0 THEN 0 ELSE p.quantity END - CASE WHEN q.count = 0 THEN 0 ELSE q.quantity END END)::text)) AS result
    FROM periods p CROSS JOIN periods q CROSS JOIN "OrgCompany" c
    WHERE p.name = 'primary' AND q.name = 'comparison' AND (c."tenantId",c.id)=($1::uuid,$2::uuid)`,
  scope.tenantId,scope.companyId,definition.branchId,definition.from,definition.to,definition.search,
  definition.bucket ?? null,definition.status,comparison.from,comparison.to,comparison.branchId ?? definition.branchId);
  if (!row) throw new OrganizationError('unavailable');
  return row.result;
}

function analyticsTransaction<T>(database: PrismaClient,actorId: string,scope: CompanyScope,task: (tx: Prisma.TransactionClient) => Promise<T>) {
  return organizationTransaction(database,actorId,async (tx) => {
    await tx.$queryRaw`SELECT set_config('erp.tenant_id',${scope.tenantId},true),set_config('erp.company_id',${scope.companyId},true)`;
    return task(tx);
  });
}

export function analyticsStore(database: PrismaClient,actorId: string,scope: CompanyScope) {
  const run = <T>(task: (tx: Prisma.TransactionClient) => Promise<T>) => analyticsTransaction(database,actorId,scope,task);
  const key = (id: string) => ({ tenantId_companyId_id: { ...scope,id } });
  return {
    async setup() {
      return run(async (tx) => {
        const [allowed] = await tx.$queryRaw<{ allowed: boolean }[]>`
          SELECT org_can(${scope.tenantId}::uuid,'analytics.view',${scope.companyId}::uuid,NULL,true)
            AND org_analytics_permitted(${scope.tenantId}::uuid) AS allowed`;
        if (!allowed?.allowed) throw new OrganizationError('unavailable');
        const [branches,saved] = await Promise.all([
          tx.orgBranch.findMany({ where: scope,select: { id: true,name: true },orderBy: { name: 'asc' } }),
          tx.analyticsReport.findMany({ where: { ...scope,actorId },orderBy: [{ pinned: 'desc' },{ name: 'asc' }] }),
        ]);
        return { datasets: Object.entries(analyticsDatasets).map(([id,item]) => ({ id,branch: item.branch,
          comparable: comparableDatasets.has(id as AnalyticsDataset) })),branches,saved };
      });
    },
    preview(definition: AnalyticsDefinition,page: number) {
      return run(async (tx) => { await authorize(tx,scope,definition,false);return query(tx,scope,definition,50,(page - 1)*50); });
    },
    compare(definition: ComparableDefinition, comparison: ComparisonPeriod) {
      return run(async (tx) => {
        await authorize(tx,scope,definition,false);
        if (!comparableDatasets.has(definition.dataset)) throw new OrganizationError('conflict');
        if (comparison.branchId && comparison.branchId !== definition.branchId) {
          if (definition.group === 'branch' && definition.bucket !== undefined) throw new OrganizationError('conflict');
          await authorize(tx,scope,{ ...definition,branchId: comparison.branchId },false);
        }
        return comparePeriods(tx,scope,definition,comparison);
      });
    },
    exportRows(definition: AnalyticsDefinition) {
      return run(async (tx) => { await authorize(tx,scope,definition,true);return query(tx,scope,definition,maxExport,0); });
    },
    save(data: SaveInput,id?: string) {
      return run(async (tx) => {
        await authorize(tx,scope,data.definition,data.scheduleHour !== null);
        if (id) return tx.analyticsReport.update({ where: key(id),data: { ...data,updatedAt: new Date() } });
        if (await tx.analyticsReport.count({ where: { ...scope,actorId } }) >= 60) throw new OrganizationError('conflict');
        return tx.analyticsReport.create({ data: { ...scope,...data,actorId } });
      });
    },
    history(id: string) {
      return run(async (tx) => {
        const report = await tx.analyticsReport.findUniqueOrThrow({ where: key(id) });
        await authorize(tx,scope,report.definition as unknown as AnalyticsDefinition,false);
        return tx.analyticsRun.findMany({ where: { ...scope,reportId: id },orderBy: { scheduledDay: 'desc' },take: 30,
          select: { id: true,status: true,scheduledDay: true,finishedAt: true,errorCode: true } });
      });
    },
    exportRun(id: string) {
      return run(async (tx) => {
        const record = await tx.analyticsRun.findFirstOrThrow({ where: { ...scope,id,status: 'complete' } });
        await authorize(tx,scope,record.definition as unknown as AnalyticsDefinition,true);
        return record.result as unknown as AnalyticsResult;
      });
    },
  };
}

export async function runAnalyticsSchedules(database: PrismaClient,now = new Date()) {
  const reports = await database.$queryRaw<{ id: string; tenantId: string; companyId: string; actorId: string; definition: AnalyticsDefinition }[]>`
    SELECT * FROM analytics_claim_due(${now}::timestamptz)`;
  for (const { id,tenantId,companyId,actorId,definition } of reports) {
    let result: AnalyticsResult | undefined;
    let errorCode: string | null = null;
    try {
      result = await analyticsStore(database,actorId,{ tenantId,companyId }).exportRows(definition);
    } catch (error) {
      errorCode = error instanceof OrganizationError ? 'permissionOrScope' : 'reportFailed';
    }
    await database.$queryRaw`SELECT analytics_settle_run(${id}::uuid,${result ? JSON.stringify(result) : null}::jsonb,${errorCode}::text)`;
  }
}
