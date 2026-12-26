import { createHash } from 'node:crypto';
import { Prisma, type PrismaClient, type StockCostMethod, type StockDocumentKind, type StockTrackingMode } from '@prisma/client';
import { organizationPermission, type OrganizationPermission } from './organization-permissions.js';
import { OrganizationError, organizationTransaction, type CompanyScope } from './organizations.js';

type Intent = 'view' | 'admin' | 'create' | 'update' | 'post';
type Lookup = { id: string; sku: string; name: string; unitId: string; units: { id: string; code: string; name: string; precision: number }[] };
export type StockTraceInput = { code: string; quantity: string; expiresOn?: string | null };
type Line = {
  productId: string; unitId: string; quantity: string;
  sourceId: string | null; destinationId: string | null; reservationId: string | null;
  originalLineId: string | null; inboundValue: string | null;
  traceInputs?: StockTraceInput[];
};
type Header = { date: string; reference: string; notes: string | null };
type Draft = Header & { kind: StockDocumentKind; idempotencyKey: string; lines: Line[] };
type OpeningHeader = Header & { idempotencyKey: string };
type OpeningRow = { row: number; sku: string; warehouseCode: string; locationCode: string; quantity: string;
  inboundValue: string; traceCode: string | null; expiresOn: string | null };
type OpeningInputs = { currency: string; openPeriod: boolean; journalReady: boolean; rows: {
  productId: string | null; name: string | null; unitId: string | null; precision: number | null;
  tracking: StockTrackingMode | null; locationId: string | null; priorStock: boolean; accountsReady: boolean;
  traceExists: boolean; traceExpiry: string | null;
}[] };
type Warehouse = { code: string; name: string; branchId: string | null; active: boolean };
type Location = { code: string; name: string; warehouseId: string; active: boolean };
type Reservation = { idempotencyKey: string; productId: string; locationId: string; quantity: string };
type Count = { idempotencyKey: string; productId: string; locationId: string; date: string; reference: string;
  counted: string; expected: string; inboundValue: string | null; traceInputs?: StockTraceInput[] };
type ReorderRule = { productId: string; locationId: string; minimum: string; target: string; active: boolean };
type Query = { page: number; productId?: string; locationId?: string };
const date = (value: string) => new Date(value + 'T00:00:00.000Z');
const hash = (value: object) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const size = 30;
const windowFor = (page: number) => ({ skip: (page - 1) * size, take: size });
const stockLine = { include: { movement: true, costAllocations: {
  orderBy: { position: 'asc' as const },
  select: { id: true, quantity: true, value: true, returnedFromId: true,
    layer: { select: { receivedAt: true, origin: { select: { document: { select: { reference: true } } } } } } },
}, traceMovements: {
  orderBy: { position: 'asc' as const }, select: { id: true, quantity: true, returnOfId: true, traceCode: { select: { code: true, expiresOn: true } },
    origin: { select: { document: { select: { reference: true } } } } },
} }, orderBy: { position: 'asc' as const } };

async function paginate<T>(page: number, rowsQuery: Promise<T[]>, countQuery: Promise<number>) {
  const [rows, total] = await Promise.all([rowsQuery, countQuery]);
  return { rows, total, page, pageSize: size };
}

export function inventoryStore(database: PrismaClient, actorId: string, scope: CompanyScope) {
  const { tenantId, companyId } = scope;
  const key = (id: string) => ({ tenantId_companyId_id: { ...scope, id } });
  const permits = (tx: Prisma.TransactionClient, permission: OrganizationPermission) =>
    organizationPermission(tx, tenantId, permission, companyId);

  function run<T>(permission: Intent, task: (tx: Prisma.TransactionClient) => Promise<T>, mutate = permission !== 'view') {
    return organizationTransaction(database, actorId, async (tx) => {
      const [view, intended, features] = await Promise.all([
        permits(tx, 'inventory.view'),
        permission === 'view' ? Promise.resolve(true) : permits(tx, 'inventory.' + permission as OrganizationPermission),
        tx.$queryRaw<{ allowed: boolean }[]>`SELECT org_feature_permitted(${tenantId}::uuid, 'inventory') AS allowed`,
      ]);
      if (!view || !intended || !features[0]?.allowed) throw new OrganizationError('unavailable');
      await tx.$queryRaw`SELECT set_config('erp.tenant_id', ${tenantId}, true), set_config('erp.company_id', ${companyId}, true)`;
      if (mutate) await tx.$queryRaw`SELECT ledger_lock(${companyId}::uuid)::text`;
      return task(tx);
    });
  }

  async function verifyLocation(tx: Prisma.TransactionClient, warehouseId: string) {
    if (!await tx.stockWarehouse.findFirst({ where: { ...scope, id: warehouseId, active: true }, select: { id: true } })) {
      throw new OrganizationError('conflict');
    }
  }

  async function currentDocument(tx: Prisma.TransactionClient, id: string) {
    return tx.stockDocument.findUniqueOrThrow({ where: key(id), include: { lines: stockLine } });
  }

  async function draftRetry(tx: Prisma.TransactionClient, idempotencyKey: string, fingerprint: string) {
    const prior = await tx.stockDocument.findUnique({ where: { tenantId_companyId_idempotencyKey: { ...scope, idempotencyKey } } });
    if (!prior) return;
    if (prior.fingerprint !== fingerprint) throw new OrganizationError('conflict');
    return currentDocument(tx, prior.id);
  }

  async function writeDraft(tx: Prisma.TransactionClient, input: Draft, fingerprint: string) {
    const { lines, ...header } = input;
    const document = await tx.stockDocument.create({ data: { ...scope, ...header, date: date(header.date), fingerprint } });
    await tx.stockDocumentLine.createMany({ data: lines.map((line, index) => ({
      ...scope, ...line, documentId: document.id, position: index + 1, baseQuantity: line.quantity,
    })) });
    return currentDocument(tx, document.id);
  }

  async function inspectOpening(tx: Prisma.TransactionClient, header: OpeningHeader, records: OpeningRow[]) {
    const lookups = records.map(({ sku, warehouseCode, locationCode, traceCode }) => ({ sku, warehouseCode, locationCode, traceCode }));
    const [loaded] = await tx.$queryRaw<{ inputs: OpeningInputs | null }[]>`
      SELECT stock_opening_inputs(${tenantId}::uuid,${companyId}::uuid,${header.date}::date,${JSON.stringify(lookups)}::jsonb) AS inputs
    `;
    if (!loaded?.inputs) throw new OrganizationError('unavailable');
    const { currency, openPeriod, journalReady, rows: inputs } = loaded.inputs;
    const locationKey = (record: OpeningRow) => JSON.stringify([record.sku, record.warehouseCode, record.locationCode, record.traceCode]);
    const traceKey = (record: OpeningRow) => JSON.stringify([record.sku, record.traceCode]);
    const locations = new Map<string, number>();
    const traces = new Map<string, { count: number; expiry: string | null; inconsistent: boolean }>();
    for (const record of records) {
      const code = locationKey(record);
      locations.set(code, (locations.get(code) ?? 0) + 1);
      if (!record.traceCode) continue;
      const key = traceKey(record);
      const existing = traces.get(key);
      traces.set(key, existing ? {
        ...existing, count: existing.count + 1, inconsistent: existing.inconsistent || existing.expiry !== record.expiresOn,
      } : { count: 1, expiry: record.expiresOn, inconsistent: false });
    }
    let total = new Prisma.Decimal(0);
    const rows = records.map((record, index) => {
      const { row, sku, quantity, inboundValue, traceCode, expiresOn, warehouseCode, locationCode } = record;
      const input = inputs[index]!;
      const units = new Prisma.Decimal(quantity);
      const value = new Prisma.Decimal(inboundValue);
      total = total.add(value);
      const info = { row, code: sku, name: input.name ?? undefined, quantity, value: value.toFixed(4),
        location: warehouseCode + ' / ' + locationCode, traceCode: traceCode ?? undefined };
      if (!input.productId || !input.unitId || !input.locationId || input.precision === null) return { ...info,
        status: 'missingReference', problems: [...(!input.productId || !input.unitId ? ['sku'] : []), ...(!input.locationId ? ['locationCode'] : [])] } as const;
      if (input.priorStock) return { ...info, status: 'stockConflict' } as const;
      const trace = traces.get(traceKey(record));
      if ((locations.get(locationKey(record)) ?? 0) > 1 || (input.tracking === 'serial' && (trace?.count ?? 0) > 1)) {
        return { ...info, status: 'duplicate' } as const;
      }
      const problems = [
        ...(units.decimalPlaces() > input.precision || (input.tracking === 'serial' && !units.eq(1)) ? ['quantity'] : []),
        ...((input.tracking === 'none') === Boolean(traceCode) ? ['traceCode'] : []),
        ...(trace?.inconsistent || (input.traceExists && (input.tracking === 'serial' || input.traceExpiry !== expiresOn)) ? ['traceConflict'] : []),
        ...(value.gt(0) && !input.accountsReady ? ['stockAccounts'] : []),
      ];
      if (problems.length) return { ...info, status: 'invalid', problems } as const;
      const data: Line = { productId: input.productId, unitId: input.unitId, quantity: units.toFixed(),
        sourceId: null, destinationId: input.locationId, reservationId: null, originalLineId: null, inboundValue: value.toFixed(4),
        traceInputs: traceCode ? [{ code: traceCode, quantity: units.toFixed(), expiresOn }] : [],
      };
      return { ...info, status: 'ready', data } as const;
    });
    const problems = [...(!openPeriod ? ['period'] : []), ...(!journalReady && total.gt(0) ? ['journal'] : [])];
    return { currency, totalValue: total.toFixed(4), rows, problems };
  }

  return {
    openingImportTemplate() {
      return run('create', async () => undefined, false);
    },
    previewOpeningImport(header: OpeningHeader, records: OpeningRow[]) {
      return run('create', async (tx) => {
        const plan = await inspectOpening(tx, header, records);
        const { rows, ...summary } = plan;
        return { ...summary, rows: rows.map((record) => {
          const { row, code, name, quantity, value, location, traceCode, status } = record;
          return { row, code, name, quantity, value, location, traceCode, status, problems: 'problems' in record ? record.problems : undefined };
        }), canImport: records.length > 0 && plan.problems.length === 0 && rows.every(({ status }) => status === 'ready') };
      }, false);
    },
    commitOpeningImport(header: OpeningHeader, records: OpeningRow[]) {
      return run('create', async (tx) => {
        const fingerprint = hash({ kind: 'opening', header, records });
        const prior = await draftRetry(tx, header.idempotencyKey, fingerprint);
        if (prior) return prior;
        const plan = await inspectOpening(tx, header, records);
        const lines = plan.rows.flatMap((row) => row.status === 'ready' ? [row.data] : []);
        if (!lines.length || plan.problems.length || lines.length !== records.length) throw new OrganizationError('conflict');
        return writeDraft(tx, { ...header, kind: 'opening', lines }, fingerprint);
      });
    },
    setup() {
      return run('view', async (tx) => {
        const [company, warehouses, branches, admin, create, update, post] = await Promise.all([
          tx.orgCompany.findUniqueOrThrow({ where: { tenantId_id: { tenantId, id: companyId } }, select: { baseCurrency: true, timeZone: true } }),
          tx.stockWarehouse.findMany({ where: scope, orderBy: { code: 'asc' }, include: { locations: { orderBy: { code: 'asc' } } } }),
          tx.orgBranch.findMany({ where: scope, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
          permits(tx, 'inventory.admin'), permits(tx, 'inventory.create'), permits(tx, 'inventory.update'), permits(tx, 'inventory.post'),
        ] as const);
        return { company, warehouses, branches, capabilities: { admin, create, update, post } };
      });
    },

    products(search: string, ids: string[]) {
      return run('view', (tx) => tx.$queryRaw<Lookup[]>`SELECT * FROM stock_product_lookup(${tenantId}::uuid, ${companyId}::uuid, ${search}, ${ids}::uuid[])`);
    },

    productByBarcode(barcode: string) {
      return run('view', async (tx) => {
        const [product] = await tx.$queryRaw<Lookup[]>`SELECT * FROM stock_barcode_lookup(${tenantId}::uuid,${companyId}::uuid,${barcode})`;
        if (!product) throw new OrganizationError('unavailable');
        return product;
      });
    },

    costMethod(productId: string, method?: StockCostMethod) {
      return run(method ? 'admin' : 'view', async (tx) => {
        type Row = { method: StockCostMethod | null };
        const [costing] = method
          ? await tx.$queryRaw<Row[]>`SELECT stock_set_cost_method(${tenantId}::uuid,${companyId}::uuid,${productId}::uuid,${method}::"StockCostMethod")::text AS method`
          : await tx.$queryRaw<Row[]>`SELECT stock_cost_method(${tenantId}::uuid,${companyId}::uuid,${productId}::uuid)::text AS method`;
        if (!costing?.method) throw new OrganizationError('unavailable');
        return { productId, method: costing.method };
      });
    },

    trackingMode(productId: string, mode?: StockTrackingMode) {
      return run(mode ? 'admin' : 'view', async (tx) => {
        type Row = { mode: StockTrackingMode | null };
        const [tracking] = mode
          ? await tx.$queryRaw<Row[]>`SELECT stock_set_tracking_mode(${tenantId}::uuid,${companyId}::uuid,${productId}::uuid,${mode}::"StockTrackingMode") AS mode`
          : await tx.$queryRaw<Row[]>`SELECT stock_tracking_mode(${tenantId}::uuid,${companyId}::uuid,${productId}::uuid) AS mode`;
        if (!tracking?.mode) throw new OrganizationError('unavailable');
        return { productId, mode: tracking.mode };
      });
    },

    trackingBalances({ page, productId, locationId, code, expiry }: Query & { code?: string; expiry: 'all' | 'expired' | 'expiring' }) {
      return run('view', async (tx) => {
        type Row = { id: string; productId: string; locationId: string; code: string; expiresOn: string | null; quantity: string };
        const [result] = await tx.$queryRaw<{ result: { total: number; rows: Row[] } }[]>`
          WITH company_day AS (
            SELECT (CURRENT_TIMESTAMP AT TIME ZONE "timeZone")::date AS today
            FROM "OrgCompany" WHERE "tenantId" = ${tenantId}::uuid AND id = ${companyId}::uuid
          ), movement AS (
            SELECT t."codeId",v."locationId",v.quantity
            FROM "StockTraceMovement" t CROSS JOIN LATERAL
              (VALUES (t."destinationId", t.quantity), (t."sourceId", -t.quantity)) v("locationId",quantity)
            WHERE t."tenantId" = ${tenantId}::uuid AND t."companyId" = ${companyId}::uuid AND v."locationId" IS NOT NULL
              AND (${locationId ?? null}::uuid IS NULL OR v."locationId" = ${locationId ?? null}::uuid)
          ), available AS (
            SELECT c.id::text || ':' || m."locationId"::text AS id,c."productId",m."locationId",c.code,c."expiresOn",sum(m.quantity)::text AS quantity
            FROM movement m JOIN "StockTraceCode" c ON c.id = m."codeId" CROSS JOIN company_day d
            WHERE c."tenantId" = ${tenantId}::uuid AND c."companyId" = ${companyId}::uuid
              AND (${productId ?? null}::uuid IS NULL OR c."productId" = ${productId ?? null}::uuid)
              AND (${code ?? null}::text IS NULL OR c.code = ${code ?? null}::text)
              AND (${expiry} = 'all' OR (${expiry} = 'expired' AND c."expiresOn" < d.today)
                OR (${expiry} = 'expiring' AND c."expiresOn" BETWEEN d.today AND d.today + 30))
            GROUP BY c.id,c."productId",m."locationId",c.code,c."expiresOn" HAVING sum(m.quantity) > 0
          ), paged AS (
            SELECT * FROM available ORDER BY "expiresOn" NULLS LAST,code,id
            LIMIT ${size}::integer OFFSET ${(page - 1) * size}::integer
          )
          SELECT jsonb_build_object('total',(SELECT count(*) FROM available),
            'rows',coalesce(jsonb_agg(to_jsonb(paged) ORDER BY paged."expiresOn" NULLS LAST,paged.code,paged.id),'[]'::jsonb)) AS result FROM paged
        `;
        return { ...result!.result, page, pageSize: size };
      });
    },

    trackingHistory({ page, productId, locationId, code }: Query & { code?: string }) {
      return run('view', async (tx) => {
        const where = { ...scope, traceCode: { productId, code },
          OR: locationId ? [{ sourceId: locationId }, { destinationId: locationId }] : undefined };
        const records = await paginate(page, tx.stockTraceMovement.findMany({ where, ...windowFor(page),
          orderBy: [{ line: { document: { date: 'desc' } } }, { id: 'asc' }],
          select: { id: true, sourceId: true, destinationId: true, quantity: true,
            traceCode: { select: { productId: true, code: true, expiresOn: true } },
            line: { select: { document: { select: { id: true, date: true, reference: true, kind: true } } } },
            origin: { select: { document: { select: { reference: true } } } } } }), tx.stockTraceMovement.count({ where }));
        return { ...records, rows: records.rows.map(({ traceCode, line, origin, ...row }) => ({
          ...row, ...traceCode, ...line.document, id: row.id, documentId: line.document.id, originReference: origin.document.reference,
        })) };
      });
    },

    warehouse(data: Warehouse, id?: string) {
      return run('admin', (tx) => id
        ? tx.stockWarehouse.update({ where: key(id), data })
        : tx.stockWarehouse.create({ data: { ...scope, ...data } }));
    },

    location(data: Location, id?: string) {
      return run('admin', async (tx) => {
        if (data.active) await verifyLocation(tx, data.warehouseId);
        return id ? tx.stockLocation.update({ where: key(id), data }) : tx.stockLocation.create({ data: { ...scope, ...data } });
      });
    },

    balances(query: Query) {
      return run('view', (tx) => {
        const { page, ...filter } = query;
        const where = { ...scope, ...filter, onHand: { gt: 0 } };
        return paginate(page, tx.stockBalance.findMany({ where, ...windowFor(page), orderBy: { id: 'asc' } }), tx.stockBalance.count({ where }));
      });
    },

    inactivity({ page, productId, locationId, minimumDays }: Query & { minimumDays: number }) {
      return run('view', async (tx) => {
        const [row] = await tx.$queryRaw<{ report: { asOf: string; total: number; rows: object[] } }[]>`
          WITH company_day AS (
            SELECT (CURRENT_TIMESTAMP AT TIME ZONE "timeZone")::date AS today
            FROM "OrgCompany" WHERE "tenantId" = ${tenantId}::uuid AND id = ${companyId}::uuid
          ), balances AS (
            SELECT id,"productId","locationId","onHand","reserved"
            FROM "StockBalance"
            WHERE "tenantId" = ${tenantId}::uuid AND "companyId" = ${companyId}::uuid AND "onHand" > 0
              AND (${productId ?? null}::uuid IS NULL OR "productId" = ${productId ?? null}::uuid)
              AND (${locationId ?? null}::uuid IS NULL OR "locationId" = ${locationId ?? null}::uuid)
          ), latest AS (
            SELECT l."productId", location.id AS "locationId", max(m.date) AS date
            FROM "StockDocumentLine" l JOIN "StockMovement" m
              ON (m."tenantId",m."companyId",m."lineId") = (l."tenantId",l."companyId",l.id)
            CROSS JOIN LATERAL (VALUES (l."sourceId"),(l."destinationId")) AS location(id)
            JOIN balances b ON (b."productId",b."locationId") = (l."productId",location.id)
            WHERE l."tenantId" = ${tenantId}::uuid AND l."companyId" = ${companyId}::uuid
              AND (${productId ?? null}::uuid IS NULL OR l."productId" = ${productId ?? null}::uuid)
            GROUP BY l."productId", location.id
          ), eligible AS (
            SELECT b.id,b."productId",b."locationId",trim_scale(b."onHand")::text AS "onHand",
              trim_scale(b."reserved")::text AS "reserved",trim_scale(b."onHand" - b."reserved")::text AS available,
              l.date AS "lastDate",d.today - l.date AS "inactiveDays"
            FROM balances b JOIN latest l USING ("productId","locationId") CROSS JOIN company_day d
            WHERE d.today - l.date >= ${minimumDays}::integer
          ), paged AS (
            SELECT * FROM eligible ORDER BY "inactiveDays" DESC,id LIMIT ${size}::integer OFFSET ${windowFor(page).skip}::integer
          )
          SELECT jsonb_build_object('asOf',d.today,'total',(SELECT count(*) FROM eligible),
            'rows',coalesce((SELECT jsonb_agg(to_jsonb(p) ORDER BY p."inactiveDays" DESC,p.id) FROM paged p),'[]'::jsonb)) AS report
          FROM company_day d
        `;
        if (!row) throw new OrganizationError('unavailable');
        return { ...row.report, page, pageSize: size };
      });
    },

    receiptAging({ page, productId, locationId }: Query) {
      return run('view', async (tx) => {
        const [row] = await tx.$queryRaw<{ consistent: boolean; report: { asOf: string; total: number; rows: object[] } }[]>`
          WITH company_day AS (
            SELECT (CURRENT_TIMESTAMP AT TIME ZONE "timeZone")::date AS today
            FROM "OrgCompany" WHERE "tenantId" = ${tenantId}::uuid AND id = ${companyId}::uuid
          ), balances AS (
            SELECT id, "productId", "locationId", "onHand" FROM "StockBalance"
            WHERE "tenantId" = ${tenantId}::uuid AND "companyId" = ${companyId}::uuid AND "onHand" > 0
              AND (${productId ?? null}::uuid IS NULL OR "productId" = ${productId ?? null}::uuid)
              AND (${locationId ?? null}::uuid IS NULL OR "locationId" = ${locationId ?? null}::uuid)
          ), traced AS (
            SELECT b.id, t."originLineId", sum(v.quantity) AS quantity
            FROM "StockTraceMovement" t JOIN "StockTraceCode" c
              ON (t."tenantId", t."companyId", t."codeId") = (c."tenantId", c."companyId", c.id)
            CROSS JOIN LATERAL (VALUES (t."destinationId", t.quantity), (t."sourceId", -t.quantity)) v("locationId", quantity)
            JOIN balances b ON (b."productId", b."locationId") = (c."productId", v."locationId")
            WHERE t."tenantId" = ${tenantId}::uuid AND t."companyId" = ${companyId}::uuid
            GROUP BY b.id, t."originLineId" HAVING sum(v.quantity) > 0
          ), origins AS (
            SELECT id, "originLineId", quantity, 'trace' AS basis FROM traced
            UNION ALL
            SELECT b.id, f."originLineId", f."remainingQuantity", 'fifo'
            FROM "StockCostLayer" f JOIN balances b ON (f."productId", f."locationId") = (b."productId", b."locationId")
            WHERE f."tenantId" = ${tenantId}::uuid AND f."companyId" = ${companyId}::uuid AND f."remainingQuantity" > 0
              AND NOT EXISTS (SELECT 1 FROM traced t WHERE t.id = b.id)
          ), known AS (
            SELECT o.id, d.date AS "recordedOn", CASE WHEN d.kind = 'opening' THEN 'opening' ELSE o.basis END AS basis,
              sum(o.quantity) AS quantity
            FROM origins o JOIN "StockDocumentLine" l ON l.id = o."originLineId"
            JOIN "StockDocument" d ON (l."tenantId", l."companyId", l."documentId") = (d."tenantId", d."companyId", d.id)
            WHERE l."tenantId" = ${tenantId}::uuid AND l."companyId" = ${companyId}::uuid
            GROUP BY o.id, d.date, CASE WHEN d.kind = 'opening' THEN 'opening' ELSE o.basis END
          ), cohorts AS (
            SELECT * FROM known
            UNION ALL
            SELECT b.id, NULL::date, 'unknown', b."onHand" - coalesce(sum(k.quantity), 0)
            FROM balances b LEFT JOIN known k ON k.id = b.id
            GROUP BY b.id, b."onHand" HAVING b."onHand" <> coalesce(sum(k.quantity), 0)
          ), paged AS (
            SELECT concat(c.id, ':', c.basis, ':', c."recordedOn") AS id,
              b."productId", b."locationId", c."recordedOn", c.basis, trim_scale(c.quantity)::text AS quantity,
              CASE WHEN c.basis <> 'opening' AND c."recordedOn" <= d.today THEN d.today - c."recordedOn" END AS "ageDays"
            FROM cohorts c JOIN balances b USING (id) CROSS JOIN company_day d
            ORDER BY c."recordedOn" NULLS LAST, id
            LIMIT ${size}::integer OFFSET ${windowFor(page).skip}::integer
          )
          SELECT NOT EXISTS (SELECT 1 FROM cohorts WHERE quantity < 0) AS consistent,
            jsonb_build_object('asOf', d.today, 'total', (SELECT count(*) FROM cohorts),
              'rows', coalesce((SELECT jsonb_agg(to_jsonb(p) ORDER BY p."recordedOn" NULLS LAST, p.id) FROM paged p), '[]')) AS report
          FROM company_day d`;
        if (!row) throw new OrganizationError('unavailable');
        if (!row.consistent) throw new OrganizationError('conflict');
        return { ...row.report, page, pageSize: size };
      });
    },

    valuation(query: Query) {
      return run('view', (tx) => {
        const where = { ...scope, productId: query.productId };
        return paginate(query.page, tx.stockValuation.findMany({ where, ...windowFor(query.page), orderBy: { id: 'asc' } }),
          tx.stockValuation.count({ where }));
      });
    },

    reservations(query: Query) {
      return run('view', (tx) => {
        const { page, ...filter } = query;
        const where = { ...scope, ...filter };
        return paginate(page, tx.stockReservation.findMany({ where, ...windowFor(page), orderBy: [{ createdAt: 'desc' }, { id: 'asc' }] }),
          tx.stockReservation.count({ where }));
      });
    },

    reserve(data: Reservation) {
      return run('create', async (tx) => {
        const [reservation] = await tx.$queryRaw<{ id: string }[]>`SELECT stock_reserve(${tenantId}::uuid, ${companyId}::uuid,
          ${data.productId}::uuid, ${data.locationId}::uuid, ${data.quantity}::numeric, ${data.idempotencyKey}::uuid, ${hash(data)}) AS id`;
        return tx.stockReservation.findUniqueOrThrow({ where: key(reservation!.id) });
      });
    },

    release(id: string) {
      return run('update', async (tx) => {
        const [reservation] = await tx.$queryRaw<{ id: string | null }[]>`SELECT stock_release(${tenantId}::uuid, ${companyId}::uuid, ${id}::uuid) AS id`;
        if (!reservation?.id) throw new OrganizationError('unavailable');
        return tx.stockReservation.findUniqueOrThrow({ where: key(reservation.id) });
      });
    },

    documents(page: number, status?: 'draft' | 'posted' | 'cancelled') {
      return run('view', (tx) => {
        const where = { ...scope, status };
        return paginate(page, tx.stockDocument.findMany({ where, ...windowFor(page), orderBy: [{ date: 'desc' }, { createdAt: 'desc' }, { id: 'asc' }],
          include: { _count: { select: { lines: true } } } }), tx.stockDocument.count({ where }));
      });
    },

    document(id: string) { return run('view', (tx) => currentDocument(tx, id)); },

    draft(input: Draft) {
      return run('create', async (tx) => {
        const fingerprint = hash(input);
        return await draftRetry(tx, input.idempotencyKey, fingerprint) ?? writeDraft(tx, input, fingerprint);
      });
    },

    edit(id: string, input: Header) {
      return run('update', async (tx) => {
        const entry = await currentDocument(tx, id);
        if (entry.status !== 'draft' || entry.kind === 'opening') throw new OrganizationError('conflict');
        return tx.stockDocument.update({ where: key(id), data: { ...input, date: date(input.date) }, include: { lines: stockLine } });
      });
    },

    cancel(id: string) {
      return run('update', async (tx) => {
        const entry = await currentDocument(tx, id);
        if (entry.status === 'cancelled') return entry;
        if (entry.status !== 'draft') throw new OrganizationError('conflict');
        return tx.stockDocument.update({ where: key(id), data: { status: 'cancelled' }, include: { lines: stockLine } });
      });
    },

    post(id: string) {
      return run('post', async (tx) => {
        const [result] = await tx.$queryRaw<{ id: string | null }[]>`SELECT stock_post(${tenantId}::uuid, ${companyId}::uuid, ${id}::uuid) AS id`;
        if (!result?.id) throw new OrganizationError('unavailable');
        return currentDocument(tx, id);
      });
    },

    movements(query: Query) {
      return run('view', (tx) => {
        const where: Prisma.StockMovementWhereInput = {
          ...scope, line: { productId: query.productId, OR: query.locationId ?
            [{ sourceId: query.locationId }, { destinationId: query.locationId }] : undefined },
        };
        return paginate(query.page, tx.stockMovement.findMany({
          where, ...windowFor(query.page), orderBy: [{ date: 'desc' }, { createdAt: 'desc' }, { id: 'asc' }],
          include: { line: { include: { document: { select: { id: true, reference: true, kind: true } } } } },
        }), tx.stockMovement.count({ where }));
      });
    },

    counts(query: Query) {
      return run('view', (tx) => {
        const { page, ...filter } = query;
        const where = { ...scope, ...filter };
        return paginate(page, tx.stockCount.findMany({ where, ...windowFor(page), orderBy: [{ date: 'desc' }, { id: 'asc' }] }),
          tx.stockCount.count({ where }));
      });
    },

    countStock(data: Count) {
      return run('post', async (tx) => {
        const [result] = await tx.$queryRaw<{ id: string }[]>`SELECT stock_count_post(${tenantId}::uuid, ${companyId}::uuid,
          ${data.productId}::uuid, ${data.locationId}::uuid, ${data.date}::date, ${data.reference}, ${data.counted}::numeric,
        ${data.expected}::numeric, ${data.inboundValue}::numeric, ${data.idempotencyKey}::uuid, ${hash(data)},
        ${JSON.stringify(data.traceInputs ?? [])}::jsonb) AS id`;
        return tx.stockCount.findUniqueOrThrow({ where: key(result!.id) });
      });
    },

    reorderRules(query: Query) {
      return run('view', async (tx) => {
        const { page, ...filter } = query;
        const where = { ...scope, ...filter };
        const result = await paginate(page, tx.stockReorderRule.findMany({ where, ...windowFor(page), orderBy: { id: 'asc' } }),
          tx.stockReorderRule.count({ where }));
        if (result.rows.length === 0) return result;
        const balances = await tx.stockBalance.findMany({ where: { ...scope, OR: result.rows.map(({ productId, locationId }) => ({ productId, locationId })) } });
        const rows = result.rows.map((rule) => {
          const balance = balances.find(({ productId, locationId }) => productId === rule.productId && locationId === rule.locationId);
          const available = balance ? balance.onHand.minus(balance.reserved) : rule.minimum.minus(rule.minimum);
          return { ...rule, available: available.toString(), suggested: rule.active && available.lt(rule.minimum) ? rule.target.minus(available).toString() : '0' };
        });
        return { ...result, rows };
      });
    },

    reorderRule(data: ReorderRule, id?: string) {
      return run('admin', (tx) => id ? tx.stockReorderRule.update({ where: key(id), data })
        : tx.stockReorderRule.create({ data: { ...scope, ...data } }));
    },

    lowAlerts({ page, state, ...filter }: Query & { state: 'open' | 'resolved' | 'all' }) {
      return run('view', async (tx) => {
        const where = { ...scope, ...filter, resolvedAt: state === 'open' ? null : state === 'resolved' ? { not: null } : undefined };
        const result = await paginate(page, tx.stockLowAlert.findMany({ where, ...windowFor(page), orderBy: [{ openedAt: 'desc' }, { id: 'asc' }],
          include: { receipts: { where: { recipientId: actorId }, select: { readAt: true } } } }),
        tx.stockLowAlert.count({ where }));
        return { ...result, rows: result.rows.map(({ receipts, ...alert }) => ({ ...alert, readAt: receipts[0]?.readAt ?? null })) };
      });
    },

    readLowAlert(id: string) {
      return run('view', async (tx) => {
        if (!await tx.stockLowAlert.findUnique({ where: key(id), select: { id: true } })) throw new OrganizationError('unavailable');
        await tx.stockLowAlertReceipt.createMany({ data: { ...scope, alertId: id, recipientId: actorId }, skipDuplicates: true });
        return { id, read: true };
      });
    },
  };
}
