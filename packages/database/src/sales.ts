import { createHash } from 'node:crypto';
import type { StockTraceInput } from './inventory.js';
import type { Prisma, PrismaClient, SalesDocumentKind, SalesDocumentStatus, SalesShipmentKind } from '@prisma/client';
import { OrganizationError, organizationTransaction, type CompanyScope } from './organizations.js';

type Intent = 'view' | 'create' | 'update' | 'approve' | 'post' | 'admin';
type SalesInput = {
  kind: SalesDocumentKind;
  idempotencyKey: string;
  customerId: string | null;
  quoteId: string | null;
  priceListId: string | null;
  date: string;
  validThrough: string | null;
  currency: string | null;
  notes: string | null;
  lines: { productId: string; unitId: string; quantity: string; unitPrice?: string; discountPercent: string }[];
};
type ShipmentInput = {
  idempotencyKey: string;
  date: string;
  reference: string;
  lines: { lineId: string; quantity: string; traceInputs?: StockTraceInput[] }[];
};
type InvoiceInput = ShipmentInput & { journalId: string };
type MarginQuery = { from: string; to: string; customerId?: string; page: number };
type MarginAmounts = { revenue: string; cost: string; grossMargin: string };
type MarginReport = { currency: string; total: number; totals: MarginAmounts;
  rows: (MarginAmounts & { orderId: string; orderNumber: string; customerName: string })[] };

const pageSize = 30;
const lines = { orderBy: { position: 'asc' as const } };
const eInvoiceFields = { id:true,mode:true,state:true,submissionId:true,documentId:true,reason:true,updatedAt:true } as const;

export function salesStore(database: PrismaClient, actorId: string, scope: CompanyScope) {
  const { tenantId, companyId } = scope;
  const key = (id: string) => ({ tenantId_companyId_id: { ...scope, id } });
  const get = (tx: Prisma.TransactionClient, id: string | null | undefined) => {
    if (!id) throw new OrganizationError('unavailable');
    return tx.salesDocument.findUniqueOrThrow({ where: key(id), include: { lines } });
  };
  const permits = async (tx: Prisma.TransactionClient, action: Intent) => {
    const [result] = await tx.$queryRaw<{ allowed: boolean }[]>`SELECT sales_scope(${tenantId}::uuid,${companyId}::uuid,${action}) AS allowed`;
    return Boolean(result?.allowed);
  };
  const canViewMargin = async (tx: Prisma.TransactionClient) => {
    const [row] = await tx.$queryRaw<{ allowed: boolean }[]>`SELECT stock_scope(${tenantId}::uuid,${companyId}::uuid,'view') AS allowed`;
    return Boolean(row?.allowed);
  };
  const run = <T>(intent: Intent, operation: (tx: Prisma.TransactionClient) => Promise<T>) =>
    organizationTransaction(database, actorId, async (tx) => {
      await tx.$queryRaw`SELECT set_config('erp.tenant_id',${tenantId},true), set_config('erp.company_id',${companyId},true)`;
      if (!await permits(tx,intent)) throw new OrganizationError('unavailable');
      return operation(tx);
    });

  return {
    setup() {
      return run('view', async (tx) => {
        const [company, create, update, approve, post, admin, margin, locationRows, journalRows] = await Promise.all([
          tx.orgCompany.findUniqueOrThrow({
            where: { tenantId_id: { tenantId, id:companyId } }, select: { baseCurrency:true,timeZone:true },
          }),
          permits(tx,'create'), permits(tx,'update'), permits(tx,'approve'), permits(tx,'post'), permits(tx,'admin'), canViewMargin(tx),
          tx.$queryRaw<{ locations: object[] }[]>`SELECT sales_approval_locations(${tenantId}::uuid,${companyId}::uuid) AS locations`,
          tx.$queryRaw<{ journals: object[] }[]>`SELECT sales_invoice_journals(${tenantId}::uuid,${companyId}::uuid) AS journals`,
        ]);
        return { company, locations:locationRows[0]?.locations ?? [], journals:journalRows[0]?.journals ?? [],
          capabilities:{ create,update,approve,post,admin,margin } };
      });
    },
    margin({ from, to, customerId, page }: MarginQuery) {
      return run('view', async (tx) => {
        if (!await canViewMargin(tx)) throw new OrganizationError('unavailable');
        const [row] = await tx.$queryRaw<{ report: MarginReport }[]>`
          WITH activity AS (
            SELECT i."orderId", CASE WHEN i.kind = 'invoice' THEN l."baseNet" ELSE -l."baseNet" END AS revenue,
              0::numeric AS cost
            FROM "SalesInvoice" i JOIN "SalesInvoiceLine" l
              ON (i."tenantId", i."companyId", i.id) = (l."tenantId", l."companyId", l."invoiceId")
            WHERE i."tenantId" = ${tenantId}::uuid AND i."companyId" = ${companyId}::uuid
              AND i.date BETWEEN ${from}::date AND ${to}::date
            UNION ALL
            SELECT s."orderId", 0::numeric, CASE WHEN s.kind = 'delivery' THEN m.value ELSE -m.value END
            FROM "StockMovement" m JOIN "SalesShipmentLine" l
              ON (m."tenantId", m."companyId", m."lineId") = (l."tenantId", l."companyId", l."stockLineId")
            JOIN "SalesShipment" s ON (l."tenantId", l."companyId", l."shipmentId") = (s."tenantId", s."companyId", s.id)
            WHERE m."tenantId" = ${tenantId}::uuid AND m."companyId" = ${companyId}::uuid
              AND m.date BETWEEN ${from}::date AND ${to}::date
          ), order_totals AS (
            SELECT o.id AS "orderId", o.number AS "orderNumber", o."customerName", max(o.date) AS ordered,
              sum(a.revenue) AS revenue, sum(a.cost) AS cost
            FROM activity a JOIN "SalesDocument" o ON o.id = a."orderId"
            WHERE o."tenantId" = ${tenantId}::uuid AND o."companyId" = ${companyId}::uuid
              AND (${customerId ?? null}::uuid IS NULL OR o."customerId" = ${customerId ?? null}::uuid)
            GROUP BY o.id, o.number, o."customerName"
          ), totals AS (
            SELECT count(*) AS total, coalesce(sum(revenue), 0) AS revenue, coalesce(sum(cost), 0) AS cost FROM order_totals
          ), paged AS (
            SELECT "orderId", "orderNumber", "customerName", ordered, round(revenue, 4)::text AS revenue,
              round(cost, 4)::text AS cost, round(revenue - cost, 4)::text AS "grossMargin"
            FROM order_totals ORDER BY ordered DESC, "orderId" LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}
          )
          SELECT jsonb_build_object('currency', c."baseCurrency", 'total', totals.total,
            'totals', jsonb_build_object('revenue', round(totals.revenue, 4)::text, 'cost', round(totals.cost, 4)::text,
              'grossMargin', round(totals.revenue - totals.cost, 4)::text),
            'rows', coalesce((SELECT jsonb_agg(to_jsonb(p) - 'ordered' ORDER BY p.ordered DESC, p."orderId") FROM paged p), '[]')) AS report
          FROM "OrgCompany" c CROSS JOIN totals WHERE c."tenantId" = ${tenantId}::uuid AND c.id = ${companyId}::uuid`;
        if (!row) throw new OrganizationError('unavailable');
        return { ...row.report, from, to, page, pageSize };
      });
    },
    options(resource: 'customers' | 'products' | 'price-lists' | 'commission-members', search: string) {
      if (resource === 'commission-members') {
        return run('admin', async (tx) => {
          const [result] = await tx.$queryRaw<{ options: object[] }[]>`SELECT sales_commission_members(
            ${tenantId}::uuid,${companyId}::uuid,${search}) AS options`;
          return result?.options ?? [];
        });
      }
      return run('view', async (tx) => {
        const [result] = await tx.$queryRaw<{ options: object[] }[]>`SELECT sales_options(
          ${tenantId}::uuid,${companyId}::uuid,${resource},${search}) AS options`;
        return result?.options ?? [];
      });
    },
    list(kind: SalesDocumentKind, page: number) {
      return run('view', async (tx) => {
        const where = { ...scope,kind };
        const [rows,total] = await Promise.all([
          tx.salesDocument.findMany({ where,skip:(page - 1) * pageSize,take:pageSize,orderBy:[{ date:'desc' },{ id:'asc' }] }),
          tx.salesDocument.count({ where }),
        ]);
        return { rows,total,page,pageSize };
      });
    },
    detail(id: string) {
      return run('view', async (tx) => {
        const [row,events,shipments,invoices] = await Promise.all([
          get(tx,id),
          tx.salesDocumentEvent.findMany({
            where: { ...scope,documentId:id }, orderBy: { id:'desc' }, take:40,
            select: { status:true,previousStatus:true,occurredAt:true,actorId:true },
          }),
          tx.salesShipment.findMany({
            where: { ...scope,orderId:id }, orderBy: [{ date:'asc' },{ number:'asc' }],
            include: { lines: { orderBy: { id:'asc' } } },
          }),
          tx.salesInvoice.findMany({
            where: { ...scope,orderId:id }, orderBy: [{ date:'asc' },{ number:'asc' }],
            include: { lines: { orderBy: { id:'asc' } },commission: true,eInvoices: { select:eInvoiceFields,orderBy:{ mode:'asc' } } },
          }),
        ]);
        return { row,events,shipments,invoices };
      });
    },
    create(data: SalesInput) {
      return run('create', async (tx) => {
        const fingerprint = createHash('sha256').update(JSON.stringify(data)).digest('hex');
        const [result] = await tx.$queryRaw<{ id: string | null }[]>`SELECT sales_create_document(
          ${tenantId}::uuid,${companyId}::uuid,${data.kind}::"SalesDocumentKind",${data.idempotencyKey}::uuid,${fingerprint},
          ${data.customerId}::uuid,${data.quoteId}::uuid,${data.priceListId}::uuid,${data.date}::date,${data.validThrough}::date,
          ${data.currency},${data.notes},${JSON.stringify(data.lines)}::jsonb) AS id`;
        return get(tx,result?.id);
      });
    },
    decide(id: string, status: Extract<SalesDocumentStatus,'sent' | 'accepted' | 'submitted' | 'cancelled'>) {
      return run('update', async (tx) => {
        const [result] = await tx.$queryRaw<{ id: string | null }[]>`SELECT sales_change_status(
          ${tenantId}::uuid,${companyId}::uuid,${id}::uuid,${status}::"SalesDocumentStatus") AS id`;
        return get(tx,result?.id);
      });
    },
    approve(id: string, date: string, locations: Record<string,string>) {
      return run('approve', async (tx) => {
        const [result] = await tx.$queryRaw<{ id: string | null }[]>`SELECT sales_approve(
          ${tenantId}::uuid,${companyId}::uuid,${id}::uuid,${date}::date,${JSON.stringify(locations)}::jsonb) AS id`;
        return get(tx,result?.id);
      });
    },
    cancelApproved(id: string) {
      return run('approve', async (tx) => {
        const [result] = await tx.$queryRaw<{ id: string | null }[]>`SELECT sales_cancel_approved(
          ${tenantId}::uuid,${companyId}::uuid,${id}::uuid) AS id`;
        return get(tx,result?.id);
      });
    },
    ship(id: string, kind: SalesShipmentKind, data: ShipmentInput) {
      return run('post', async (tx) => {
        const fingerprint = createHash('sha256').update(JSON.stringify({ id,kind,...data })).digest('hex');
        const [result] = await tx.$queryRaw<{ id: string | null }[]>`SELECT sales_post_shipment(
          ${tenantId}::uuid,${companyId}::uuid,${id}::uuid,${kind}::"SalesShipmentKind",${data.idempotencyKey}::uuid,
          ${fingerprint},${data.date}::date,${data.reference},${JSON.stringify(data.lines)}::jsonb) AS id`;
        if (!result?.id) throw new OrganizationError('unavailable');
        return tx.salesShipment.findUniqueOrThrow({ where: key(result.id), include: { lines: { orderBy: { id:'asc' } } } });
      });
    },
    invoice(orderId: string | null, originalInvoiceId: string | null, data: InvoiceInput) {
      return run('post', async (tx) => {
        const fingerprint = createHash('sha256').update(JSON.stringify({ orderId,originalInvoiceId,...data })).digest('hex');
        const [result] = await tx.$queryRaw<{ id: string | null }[]>`SELECT sales_post_invoice(
          ${tenantId}::uuid,${companyId}::uuid,${orderId}::uuid,${originalInvoiceId}::uuid,${data.idempotencyKey}::uuid,
          ${fingerprint},${data.date}::date,${data.reference},${data.journalId}::uuid,${JSON.stringify(data.lines)}::jsonb) AS id`;
        if (!result?.id) throw new OrganizationError('unavailable');
        return tx.salesInvoice.findUniqueOrThrow({ where: key(result.id),include: { lines: { orderBy: { id:'asc' } },commission: true } });
      });
    },
    assignPriceList(customerId: string, priceListId: string | null) {
      return run('admin', async (tx) => {
        await tx.$queryRaw`SELECT sales_set_price_list(${tenantId}::uuid,${companyId}::uuid,${customerId}::uuid,${priceListId}::uuid)`;
        return tx.salesCustomerPrice.findUniqueOrThrow({ where: { tenantId_companyId_customerId: { ...scope,customerId } } });
      });
    },
    setCommission(actorId: string, percent: string) {
      return run('admin', async (tx) => {
        await tx.$queryRaw`SELECT sales_set_commission_rate(${tenantId}::uuid,${companyId}::uuid,${actorId}::uuid,${percent}::numeric)`;
        return tx.salesCommissionRate.findUniqueOrThrow({ where: { tenantId_companyId_actorId: { ...scope,actorId } } });
      });
    },
    queueEta(invoiceId: string, mode: 'preprod' | 'production', signedDocument: string) {
      return run('admin', async (tx) => {
        const [result] = await tx.$queryRaw<{ id: string | null }[]>`SELECT sales_queue_eta(
          ${tenantId}::uuid,${companyId}::uuid,${invoiceId}::uuid,${mode},${signedDocument}) AS id`;
        if (!result?.id) throw new OrganizationError('unavailable');
        return tx.salesEInvoiceSubmission.findFirstOrThrow({ where:{ ...scope,id:result.id },select:eInvoiceFields });
      });
    },
  };
}
