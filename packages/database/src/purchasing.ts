import { createHash } from 'node:crypto';
import type { StockTraceInput } from './inventory.js';
import type { Prisma, PrismaClient, PurchaseDecision, SupplierQuoteStatus } from '@prisma/client';
import { organizationPermission, type OrganizationPermission } from './organization-permissions.js';
import { OrganizationError, organizationTransaction, type CompanyScope } from './organizations.js';

export const purchasingCollections = ['requests','quotes','orders','receipts','bills','returns'] as const;
type Collection = typeof purchasingCollections[number];
type Intent = 'view' | 'create' | 'update' | 'approve' | 'post';
type Row = { id: string; number: string };
type ListInput = { page: number; search?: string };
type SupplierDeliveryQuery = { from: string; to: string; supplierId?: string; page: number };
type SupplierDeliveryRow = { supplierId: string; supplierName: string; orderCount: number; completedCount: number;
  onTimeCount: number; lateCount: number; overdueCount: number; undatedCount: number };
type Item = { productId: string; unitId: string; quantity: string };
type RequestInput = { idempotencyKey: string; date: string; neededBy: string | null; reason: string; lines: Item[] };
type QuoteInput = { idempotencyKey: string; date: string; requestId: string | null; supplierId: string; currency: string; notes: string | null; lines: Item[] };
type OrderInput = { idempotencyKey: string; date: string; expectedDate: string | null; requestId: string | null; quoteId: string | null;
  supplierId: string | null; currency: string | null; notes: string | null; lines: (Item & { unitPrice?: string })[] };
type PriceKey = { supplierId: string; productId: string; unitId: string; currency: string };
type PriceInput = PriceKey & { effectiveFrom: string; effectiveThrough: string | null; unitPrice: string };
type ReceiptInput = { idempotencyKey: string; date: string; reference: string;
  lines: { orderLineId: string; quantity: string; locationId: string | null; traceInputs?: StockTraceInput[] }[] };
type BillInput = { idempotencyKey: string; date: string; reference: string; journalId: string; varianceReason: string | null;
  lines: { receiptLineId: string; quantity: string; unitPrice: string | null }[] };
type ReturnInput = { idempotencyKey: string; date: string; reference: string; journalId: string | null; reason: string;
  lines: { receiptLineId: string; quantity: string; traceInputs?: StockTraceInput[] }[] };
type DebitInput = { idempotencyKey: string; date: string; reference: string; journalId: string; lines: { returnLineId: string; quantity: string }[] };

const size = 30;
const windowFor = (page: number) => ({ skip: (page - 1) * size, take: size, orderBy: [{ date: 'desc' as const }, { id: 'asc' as const }] });
const find = (search: string) => ({ contains: search.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' as const });
const fingerprint = (data: object) => createHash('sha256').update(JSON.stringify(data)).digest('hex');
const positions = { orderBy: { position: 'asc' as const } };
const table: Record<Collection, string> = {
  requests: 'PurchaseRequest', quotes: 'SupplierQuote', orders: 'PurchaseOrder', receipts: 'PurchaseReceipt', bills: 'VendorBill', returns: 'PurchaseReturn',
};
const orderInclude = {
  lines: positions,
  receipts: { include: { lines: true }, orderBy: { number: 'asc' as const } },
  bills: { include: { lines: true }, orderBy: { number: 'asc' as const } },
  returns: { include: { lines: true }, orderBy: { number: 'asc' as const } },
} satisfies Prisma.PurchaseOrderInclude;
type RawId = { id: string | null };

function postResult(rows: RawId[]) {
  const id = rows[0]?.id;
  if (!id) throw new OrganizationError('unavailable');
  return id;
}

async function pageOf<T>(page: number, rowsQuery: Promise<T[]>, countQuery: Promise<number>) {
  const [rows, total] = await Promise.all([rowsQuery, countQuery]);
  return { rows, total, page, pageSize: size };
}

export function purchasingStore(database: PrismaClient, actorId: string, scope: CompanyScope) {
  const { tenantId, companyId } = scope;
  const key = (id: string) => ({ tenantId_companyId_id: { ...scope, id } });
  const permits = (tx: Prisma.TransactionClient, permission: OrganizationPermission) =>
    organizationPermission(tx, tenantId, permission, companyId);
  function run<T>(action: Intent, task: (tx: Prisma.TransactionClient) => Promise<T>) {
    return organizationTransaction(database, actorId, async (tx) => {
      const [view, allowed, features] = await Promise.all([
        permits(tx, 'purchases.view'), action === 'view' ? Promise.resolve(true) : permits(tx, `purchases.${action}`),
        tx.$queryRaw<{ allowed: boolean }[]>`SELECT org_feature_permitted(${tenantId}::uuid, 'purchases') AS allowed`,
      ]);
      if (!view || !allowed || !features[0]?.allowed) throw new OrganizationError('unavailable');
      await tx.$queryRaw`SELECT set_config('erp.tenant_id', ${tenantId}, true), set_config('erp.company_id', ${companyId}, true)`;
      return task(tx);
    });
  }

  function record(tx: Prisma.TransactionClient, collection: Collection, id: string): Promise<Row> {
    switch (collection) {
      case 'requests': return tx.purchaseRequest.findUniqueOrThrow({ where: key(id), include: { lines: positions } });
      case 'quotes': return tx.supplierQuote.findUniqueOrThrow({ where: key(id), include: { lines: positions } });
      case 'orders': return tx.purchaseOrder.findUniqueOrThrow({ where: key(id), include: orderInclude });
      case 'receipts': return tx.purchaseReceipt.findUniqueOrThrow({ where: key(id), include: { lines: true } });
      case 'bills': return tx.vendorBill.findUniqueOrThrow({ where: key(id), include: { lines: true } });
      case 'returns': return tx.purchaseReturn.findUniqueOrThrow({ where: key(id), include: { lines: true } });
    }
  }

  return {
    setup() {
      return run('view', async (tx) => {
        const [company, options, create, update, approve, post] = await Promise.all([
          tx.orgCompany.findUniqueOrThrow({ where: { tenantId_id: { tenantId, id: companyId } }, select: { baseCurrency: true, timeZone: true } }),
          tx.$queryRaw<{ locations: object[]; journals: object[] }[]>`SELECT * FROM purchase_post_options(${tenantId}::uuid, ${companyId}::uuid)`,
          permits(tx, 'purchases.create'), permits(tx, 'purchases.update'), permits(tx, 'purchases.approve'), permits(tx, 'purchases.post'),
        ] as const);
        return { company, locations: options[0]?.locations ?? [], journals: options[0]?.journals ?? [], capabilities: { create, update, approve, post } };
      });
    },

    products(search: string) {
      return run('view', (tx) => tx.$queryRaw`SELECT * FROM purchase_product_options(${tenantId}::uuid,${companyId}::uuid,${search})`);
    },

    suppliers(search: string) {
      return run('view', (tx) => tx.$queryRaw`SELECT * FROM purchase_supplier_options(${tenantId}::uuid,${companyId}::uuid,${search})`);
    },

    supplierDelivery({ from, to, supplierId, page }: SupplierDeliveryQuery) {
      return run('view', async (tx) => {
        const [row] = await tx.$queryRaw<{ report: { rows: SupplierDeliveryRow[]; total: number } }[]>`
          WITH orders AS (
            SELECT id, "supplierId", "supplierName", "expectedDate", date FROM "PurchaseOrder"
            WHERE "tenantId" = ${tenantId}::uuid AND "companyId" = ${companyId}::uuid
              AND status IN ('approved', 'closed') AND date BETWEEN ${from}::date AND ${to}::date
              AND (${supplierId ?? null}::uuid IS NULL OR "supplierId" = ${supplierId ?? null}::uuid)
          ), received AS (
            SELECT rl."orderLineId", r.date,
              sum(sum(rl.quantity)) OVER (PARTITION BY rl."orderLineId" ORDER BY r.date) AS quantity
            FROM orders o JOIN "PurchaseReceipt" r ON r."orderId" = o.id
            JOIN "PurchaseReceiptLine" rl ON (rl."tenantId", rl."companyId", rl."receiptId") = (r."tenantId", r."companyId", r.id)
            WHERE r."tenantId" = ${tenantId}::uuid AND r."companyId" = ${companyId}::uuid AND r.date <= ${to}::date
            GROUP BY rl."orderLineId", r.date
          ), line_completions AS (
            SELECT l."orderId", min(r.date) FILTER (WHERE r.quantity >= l.quantity) AS completed
            FROM orders o JOIN "PurchaseOrderLine" l ON l."orderId" = o.id
            LEFT JOIN received r ON r."orderLineId" = l.id
            WHERE l."tenantId" = ${tenantId}::uuid AND l."companyId" = ${companyId}::uuid
            GROUP BY l."orderId", l.id, l.quantity
          ), order_completions AS (
            SELECT "orderId", CASE WHEN count(completed) = count(*) THEN max(completed) END AS completed
            FROM line_completions GROUP BY "orderId"
          ), names AS (
            SELECT DISTINCT ON ("supplierId") "supplierId", "supplierName" FROM orders
            ORDER BY "supplierId", date DESC, id
          ), totals AS (
            SELECT o."supplierId", count(*) AS "orderCount", count(c.completed) AS "completedCount",
              count(*) FILTER (WHERE c.completed <= o."expectedDate") AS "onTimeCount",
              count(*) FILTER (WHERE c.completed > o."expectedDate") AS "lateCount",
              count(*) FILTER (WHERE c.completed IS NULL AND o."expectedDate" < ${to}::date) AS "overdueCount",
              count(*) FILTER (WHERE o."expectedDate" IS NULL) AS "undatedCount"
            FROM orders o LEFT JOIN order_completions c ON c."orderId" = o.id GROUP BY o."supplierId"
          ), paged AS (
            SELECT * FROM totals JOIN names USING ("supplierId") ORDER BY "supplierName", "supplierId"
              LIMIT ${size} OFFSET ${windowFor(page).skip}
          )
          SELECT jsonb_build_object('rows', coalesce((SELECT jsonb_agg(to_jsonb(p) ORDER BY p."supplierName", p."supplierId") FROM paged p), '[]'),
            'total', (SELECT count(*) FROM totals)) AS report`;
        if (!row) throw new Error('Supplier delivery report was not returned');
        return { ...row.report, from, to, page, pageSize: size };
      });
    },

    prices(pricing: PriceKey, page: number) {
      return run('view', (tx) => {
        const where = { ...scope, ...pricing };
        return pageOf(page, tx.supplierPrice.findMany({
          where, skip: (page - 1) * size, take: size, orderBy: { effectiveFrom: 'desc' },
        }), tx.supplierPrice.count({ where }));
      });
    },

    savePrice(data: PriceInput) {
      return run('update', async (tx) => {
        const rows = await tx.$queryRaw<RawId[]>`SELECT purchase_save_price(${tenantId}::uuid,${companyId}::uuid,
          ${data.supplierId}::uuid,${data.productId}::uuid,${data.unitId}::uuid,${data.currency},
          ${data.effectiveFrom}::date,${data.effectiveThrough}::date,${data.unitPrice}::numeric) AS id`;
        return tx.supplierPrice.findFirstOrThrow({ where: { ...scope, id: postResult(rows) } });
      });
    },

    list(collection: Collection, { page, search }: ListInput) {
      return run('view', (tx) => {
        const options = windowFor(page);
        const query = search ? find(search) : undefined;
        switch (collection) {
          case 'requests': {
            const where = { ...scope, OR: query && [{ number: query }, { reason: query }] };
            return pageOf<Row>(page, tx.purchaseRequest.findMany({ where, ...options }), tx.purchaseRequest.count({ where }));
          }
          case 'quotes': {
            const where = { ...scope, OR: query && [{ number: query }, { supplierName: query }] };
            return pageOf<Row>(page, tx.supplierQuote.findMany({ where, ...options }), tx.supplierQuote.count({ where }));
          }
          case 'orders': {
            const where = { ...scope, OR: query && [{ number: query }, { supplierName: query }] };
            return pageOf<Row>(page, tx.purchaseOrder.findMany({ where, ...options }), tx.purchaseOrder.count({ where }));
          }
          case 'receipts': {
            const where = { ...scope, OR: query && [{ number: query }, { reference: query }] };
            return pageOf<Row>(page, tx.purchaseReceipt.findMany({ where, ...options }), tx.purchaseReceipt.count({ where }));
          }
          case 'bills': {
            const where = { ...scope, OR: query && [{ number: query }, { supplierReference: query }] };
            return pageOf<Row>(page, tx.vendorBill.findMany({ where, ...options }), tx.vendorBill.count({ where }));
          }
          case 'returns': {
            const where = { ...scope, OR: query && [{ number: query }, { reference: query }] };
            return pageOf<Row>(page, tx.purchaseReturn.findMany({ where, ...options }), tx.purchaseReturn.count({ where }));
          }
        }
      });
    },

    detail(collection: Collection, id: string) {
      return run('view', async (tx) => {
        const row = await record(tx, collection, id);
        const audit = await tx.purchaseAudit.findMany({
          where: { ...scope, kind: table[collection], recordId: id }, orderBy: { id: 'desc' }, take: 40,
          select: { occurredAt: true, actorId: true, previousStatus: true, status: true },
        });
        return { row, audit };
      });
    },

    newRequest(data: RequestInput) {
      return run('create', async (tx) => {
        const result = await tx.$queryRaw<RawId[]>`SELECT purchase_new_request(${tenantId}::uuid,${companyId}::uuid,${data.idempotencyKey}::uuid,
          ${fingerprint(data)},${data.date}::date,${data.neededBy}::date,${data.reason},${JSON.stringify(data.lines)}::jsonb) AS id`;
        return record(tx, 'requests', postResult(result));
      });
    },

    newQuote(data: QuoteInput) {
      return run('create', async (tx) => {
        const result = await tx.$queryRaw<RawId[]>`SELECT purchase_new_quote(${tenantId}::uuid,${companyId}::uuid,${data.idempotencyKey}::uuid,
          ${fingerprint(data)},${data.requestId}::uuid,${data.supplierId}::uuid,${data.date}::date,${data.currency},
          ${data.notes},${JSON.stringify(data.lines)}::jsonb) AS id`;
        return record(tx, 'quotes', postResult(result));
      });
    },

    receiveQuote(id: string, data: { reference: string; expiration: string | null; lines: { id: string; unitPrice: string }[] }) {
      return run('update', async (tx) => {
        const result = await tx.$queryRaw<RawId[]>`SELECT purchase_quote_receive(${tenantId}::uuid,${companyId}::uuid,${id}::uuid,
          ${data.reference},${data.expiration}::date,${JSON.stringify(data.lines)}::jsonb) AS id`;
        return record(tx, 'quotes', postResult(result));
      });
    },

    closeQuote(id: string, status: Extract<SupplierQuoteStatus,'declined' | 'cancelled'>) {
      return run('update', async (tx) => {
        const result = await tx.$queryRaw<RawId[]>`SELECT purchase_quote_close(${tenantId}::uuid,${companyId}::uuid,${id}::uuid,
          ${status}::"SupplierQuoteStatus") AS id`;
        return record(tx, 'quotes', postResult(result));
      });
    },

    newOrder(data: OrderInput) {
      return run('create', async (tx) => {
        const result = await tx.$queryRaw<RawId[]>`SELECT purchase_new_order(${tenantId}::uuid,${companyId}::uuid,${data.idempotencyKey}::uuid,
          ${fingerprint(data)},${data.requestId}::uuid,${data.quoteId}::uuid,${data.supplierId}::uuid,${data.date}::date,${data.expectedDate}::date,
          ${data.currency},${data.notes},${JSON.stringify(data.lines)}::jsonb) AS id`;
        return record(tx, 'orders', postResult(result));
      });
    },

    decide(collection: 'requests' | 'orders', id: string, status: Exclude<PurchaseDecision,'draft'>, reason: string | null) {
      const intent = status === 'submitted' || status === 'cancelled' ? 'update' : 'approve';
      return run(intent, async (tx) => {
        const result = await tx.$queryRaw<RawId[]>`SELECT purchase_decide(${tenantId}::uuid,${companyId}::uuid,
          ${collection === 'requests' ? 'request' : 'order'},${id}::uuid,${status}::"PurchaseDecision",${reason}) AS id`;
        return record(tx, collection, postResult(result));
      });
    },

    receive(orderId: string, data: ReceiptInput) {
      return run('post', async (tx) => {
        const result = await tx.$queryRaw<RawId[]>`SELECT purchase_receive(${tenantId}::uuid,${companyId}::uuid,${orderId}::uuid,
          ${data.idempotencyKey}::uuid,${fingerprint({ orderId, ...data })},${data.date}::date,${data.reference},${JSON.stringify(data.lines)}::jsonb) AS id`;
        return record(tx, 'receipts', postResult(result));
      });
    },

    bill(orderId: string, data: BillInput) {
      return run('post', async (tx) => {
        const result = await tx.$queryRaw<RawId[]>`SELECT purchase_bill(${tenantId}::uuid,${companyId}::uuid,${orderId}::uuid,${data.idempotencyKey}::uuid,
          ${fingerprint({ orderId, ...data })},${data.date}::date,${data.reference},${data.journalId}::uuid,${data.varianceReason},
          ${JSON.stringify(data.lines)}::jsonb) AS id`;
        return record(tx, 'bills', postResult(result));
      });
    },

    returnGoods(orderId: string, data: ReturnInput) {
      return run('post', async (tx) => {
        const result = await tx.$queryRaw<RawId[]>`SELECT purchase_return(${tenantId}::uuid,${companyId}::uuid,${orderId}::uuid,${data.idempotencyKey}::uuid,
          ${fingerprint({ orderId, ...data })},${data.date}::date,${data.reference},${data.reason},${data.journalId}::uuid,${JSON.stringify(data.lines)}::jsonb) AS id`;
        return record(tx, 'returns', postResult(result));
      });
    },

    debitNote(billId: string, data: DebitInput) {
      return run('post', async (tx) => {
        const result = await tx.$queryRaw<RawId[]>`SELECT purchase_debit_note(${tenantId}::uuid,${companyId}::uuid,${billId}::uuid,${data.idempotencyKey}::uuid,
          ${fingerprint({ billId, ...data })},${data.date}::date,${data.reference},${data.journalId}::uuid,${JSON.stringify(data.lines)}::jsonb) AS id`;
        return record(tx, 'bills', postResult(result));
      });
    },
  };
}
