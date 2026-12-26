import { createHash, randomUUID } from 'node:crypto';
import { Prisma, type CommerceConnection, type PrismaClient } from '@prisma/client';
import { sealCommerceCredential, verifyCommerceSignature } from './commerce-credentials.js';
import { OrganizationError, organizationTransaction, type CompanyScope } from './organizations.js';

type ConnectionSettings = { name: string; locationId: string; priceListId: string; active: boolean };
type Customer = { externalId: string; name: string; email: string | null; phone: string | null };
type Order = { externalId: string; date: string; currency: string; customer: Customer;
  lines: { sku: string; quantity: string; unitPrice: string }[] };
type Refund = { externalId: string; orderExternalId: string; invoiceId: string; date: string;
  amount: string; lines: { lineId: string; quantity: string }[] };
export type CommerceWebhook = { topic: 'order.created'; data: Order } | { topic: 'refund.created'; data: Refund };
export type CommerceFeed = { topic: 'catalog.snapshot'; requestId: string; after: string | null } |
  { topic: 'order.status'; requestId: string; externalId: string };

const connectionFields = { id: true, branchId: true, locationId: true, priceListId: true, code: true, name: true,
  provider: true, active: true, version: true, createdAt: true, updatedAt: true } satisfies Prisma.CommerceConnectionSelect;
const eventFields = { id: true, direction: true, externalId: true, topic: true, state: true,
  attempts: true, reason: true, createdAt: true, updatedAt: true } satisfies Prisma.CommerceEventSelect;
const eventReceipt = { id: true, state: true, result: true, reason: true } satisfies Prisma.CommerceEventSelect;
type SignedConnection = Pick<CommerceConnection, 'id' | 'tenantId' | 'companyId' | 'actorId' | 'version'>;

function hash(value: object) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function scopeFrom(connection: Pick<CommerceConnection, 'tenantId' | 'companyId'>): CompanyScope {
  return { tenantId: connection.tenantId, companyId: connection.companyId };
}

function companyTransaction<T>(database: PrismaClient, actorId: string, scope: CompanyScope, task: (tx: Prisma.TransactionClient) => Promise<T>) {
  return organizationTransaction(database, actorId, async (tx) => {
    await tx.$queryRaw`SELECT set_config('erp.tenant_id',${scope.tenantId},true),set_config('erp.company_id',${scope.companyId},true)`;
    return task(tx);
  });
}

async function canCommerce(tx: Prisma.TransactionClient, scope: CompanyScope, branchId: string | null, action: 'view' | 'manage') {
  const [row] = await tx.$queryRaw<{ allowed: boolean }[]>`SELECT commerce_scope(
    ${scope.tenantId}::uuid,${scope.companyId}::uuid,${branchId}::uuid,${action},${branchId === null}) AS allowed`;
  return row?.allowed === true;
}

async function lock(tx: Prisma.TransactionClient, companyId: string) {
  await tx.$queryRaw`SELECT ledger_lock(${companyId}::uuid)::text`;
}

export function commerceStore(database: PrismaClient, actorId: string, scope: CompanyScope, secret: string) {
  const connectionKey = (id: string) => ({ tenantId_companyId_id: { ...scope, id } });
  const run = <T>(task: (tx: Prisma.TransactionClient) => Promise<T>) => companyTransaction(database, actorId, scope, task);

  return {
    setup() {
      return run(async (tx) => {
        if (!await canCommerce(tx, scope, null, 'view')) throw new OrganizationError('unavailable');
        const [connections, branches] = await Promise.all([
          tx.commerceConnection.findMany({ where: scope, orderBy: { code: 'asc' }, select: connectionFields }),
          tx.$queryRaw<{ id: string; name: string; manage: boolean }[]>`
            SELECT id,name,commerce_scope("tenantId","companyId",id,'manage') AS manage
            FROM "OrgBranch" WHERE "tenantId" = ${scope.tenantId}::uuid AND "companyId" = ${scope.companyId}::uuid
              AND commerce_scope("tenantId","companyId",id,'view') ORDER BY name,id
          `,
        ]);
        return { connections, branches };
      });
    },
    options(branchId: string) {
      return run(async (tx) => {
        if (!await canCommerce(tx, scope, branchId, 'manage')) throw new OrganizationError('unavailable');
        const { baseCurrency } = await tx.orgCompany.findUniqueOrThrow({
          where: { tenantId_id: { tenantId: scope.tenantId, id: scope.companyId } }, select: { baseCurrency: true },
        });
        const select = { id: true, code: true, name: true } as const;
        const [locations, priceLists] = await Promise.all([
          tx.stockLocation.findMany({ where: { ...scope, active: true, warehouse: { active: true, branchId } }, orderBy: { code: 'asc' }, select }),
          tx.catalogPriceList.findMany({ where: { ...scope, active: true, currency: baseCurrency }, orderBy: { code: 'asc' }, select }),
        ]);
        return { locations, priceLists };
      });
    },
    create(data: ConnectionSettings & { branchId: string; code: string; provider: string; signingKey: string }) {
      return run(async (tx) => {
        if (!await canCommerce(tx, scope, data.branchId, 'manage')) throw new OrganizationError('unavailable');
        const id = randomUUID();
        const { signingKey, ...settings } = data;
        return tx.commerceConnection.create({ data: { ...scope, ...settings, id, actorId, credential: sealCommerceCredential(secret, id, signingKey) },
          select: connectionFields });
      });
    },
    update(id: string, data: ConnectionSettings & { version: number; signingKey?: string }) {
      return run(async (tx) => {
        await lock(tx, scope.companyId);
        const connection = await tx.commerceConnection.findUniqueOrThrow({ where: connectionKey(id), select: { branchId: true, version: true } });
        if (!await canCommerce(tx, scope, connection.branchId, 'manage')) throw new OrganizationError('unavailable');
        const { signingKey, version, ...settings } = data;
        if (connection.version !== version) throw new OrganizationError('conflict');
        return tx.commerceConnection.update({ where: connectionKey(id), data: { ...settings, actorId, version: version + 1,
          credential: signingKey ? sealCommerceCredential(secret, id, signingKey) : undefined, updatedAt: new Date() }, select: connectionFields });
      });
    },
    events(connectionId: string, page: number) {
      return run(async (tx) => {
        await tx.commerceConnection.findUniqueOrThrow({ where: connectionKey(connectionId), select: { id: true } });
        const where = { ...scope, connectionId };
        const [rows, total] = await Promise.all([tx.commerceEvent.findMany({ where, select: eventFields,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (page - 1) * 25, take: 25 }), tx.commerceEvent.count({ where })]);
        return { rows, total, page, pageSize: 25 };
      });
    },
    retry(connectionId: string, eventId: string) {
      return run(async (tx) => {
        await lock(tx, scope.companyId);
        const connection = await tx.commerceConnection.findUniqueOrThrow({ where: connectionKey(connectionId), select: { branchId: true, active: true } });
        if (!connection.active || !await canCommerce(tx, scope, connection.branchId, 'manage')) throw new OrganizationError('unavailable');
        const event = await tx.commerceEvent.findFirstOrThrow({ where: { ...scope, id: eventId, connectionId, direction: 'inbound' }, select: eventReceipt });
        if (event.state !== 'review') return event;
        return tx.commerceEvent.update({ where: connectionKey(eventId), data: { state: 'queued', reason: null, updatedAt: new Date() }, select: eventReceipt });
      });
    },
  };
}

export async function authenticateCommerce(database: PrismaClient, secret: string, id: string, timestamp: string, signature: string, body: Buffer) {
  const [connection] = await database.$queryRaw<(SignedConnection & { credential: string })[]>`
    SELECT * FROM commerce_webhook_connection(${id}::uuid)`;
  if (!connection || !verifyCommerceSignature(secret, id, connection.credential, timestamp, signature, body)) {
    throw new OrganizationError('unavailable');
  }
  const { tenantId, companyId, actorId, version } = connection;
  return { id, tenantId, companyId, actorId, version };
}

function useConnection<T>(database: PrismaClient, connection: SignedConnection, task: (tx: Prisma.TransactionClient, current: CommerceConnection) => Promise<T>) {
  const scope = scopeFrom(connection);
  return companyTransaction(database, connection.actorId, scope, async (tx) => {
    await lock(tx, scope.companyId);
    const current = await tx.commerceConnection.findUniqueOrThrow({ where: { tenantId_companyId_id: { ...scope, id: connection.id } } });
    if (!current.active || current.version !== connection.version || !await canCommerce(tx, scope, current.branchId, 'manage')) {
      throw new OrganizationError('unavailable');
    }
    return task(tx, current);
  });
}

export function acceptCommerceWebhook(database: PrismaClient, connection: SignedConnection, webhook: CommerceWebhook) {
  return useConnection(database, connection, async (tx) => {
    const fingerprint = hash(webhook);
    const key = { connectionId: connection.id, direction: 'inbound' as const, externalId: webhook.topic + ':' + webhook.data.externalId };
    const existing = await tx.commerceEvent.findUnique({ where: { connectionId_direction_externalId: key },
      select: { ...eventReceipt, fingerprint: true } });
    if (existing) {
      if (existing.fingerprint !== fingerprint) throw new OrganizationError('conflict');
      const { id, state, result, reason } = existing;
      return { id, state, result, reason };
    }
    return tx.commerceEvent.create({ data: { ...scopeFrom(connection), ...key, fingerprint,
      topic: webhook.topic, payload: webhook }, select: eventReceipt });
  });
}

async function importOrder(tx: Prisma.TransactionClient, connection: CommerceConnection, data: Order, key: string, fingerprint: string) {
  const scope = scopeFrom(connection);
  const { tenantId, companyId } = scope;
  const company = await tx.orgCompany.findUniqueOrThrow({ where: { tenantId_id: { tenantId, id: companyId } }, select: { baseCurrency: true } });
  const priceList = await tx.catalogPriceList.findFirst({ where: { ...scope, id: connection.priceListId, active: true, currency: company.baseCurrency }, select: { id: true } });
  if (company.baseCurrency !== data.currency || !priceList) throw new CommerceReview('pricing_configuration');
  const catalog = await tx.catalogProduct.findMany({ where: { ...scope, active: true, sku: { in: data.lines.map((line) => line.sku) },
    prices: { some: { listId: priceList.id, active: true } } }, select: { id: true, unitId: true, sku: true } });
  const products = new Map(catalog.map((item) => [item.sku, item]));
  const lines = data.lines.map((line) => {
    const product = products.get(line.sku);
    if (!product) throw new CommerceReview('unmapped_sku');
    return { productId: product.id, unitId: product.unitId, quantity: line.quantity };
  });
  const customerKey = { connectionId: connection.id, externalId: data.customer.externalId };
  const mapped = await tx.commerceCustomer.findUnique({ where: { connectionId_externalId: customerKey }, select: { contactId: true } });
  let customerId = mapped?.contactId;
  if (!customerId) {
    const code = 'EC-' + hash(customerKey).slice(0, 28).toUpperCase();
    const { id } = await tx.tradeContact.create({ data: { ...scope, code, name: data.customer.name,
      email: data.customer.email, phone: data.customer.phone, customer: true }, select: { id: true } });
    await tx.commerceCustomer.create({ data: { ...scope, ...customerKey, contactId: id } });
    customerId = id;
  }
  const notes = 'Store order ' + data.externalId;
  const [created] = await tx.$queryRaw<{ id: string | null }[]>`
    SELECT sales_create_document(${tenantId}::uuid,${companyId}::uuid,'order',${key}::uuid,${fingerprint},
      ${customerId}::uuid,NULL,${priceList.id}::uuid,${data.date}::date,NULL,${data.currency},${notes},${JSON.stringify(lines)}::jsonb) AS id
  `;
  if (!created?.id) throw new CommerceReview('order_unavailable');
  const orderId = created.id;
  const prices = await tx.salesLine.findMany({ where: { ...scope, documentId: orderId }, orderBy: { position: 'asc' },
    select: { unitPrice: true } });
  if (prices.length !== lines.length || prices.some((line, index) => !line.unitPrice.equals(data.lines[index]!.unitPrice))) {
    throw new CommerceReview('price_mismatch');
  }
  await tx.$queryRaw`SELECT sales_change_status(${tenantId}::uuid,${companyId}::uuid,${orderId}::uuid,'submitted')::text`;
  await tx.commerceOrder.create({ data: { ...scope, connectionId: connection.id, externalId: data.externalId, fingerprint, orderId } });
  return { orderId, customerId };
}

async function creditRefund(tx: Prisma.TransactionClient, connection: CommerceConnection, data: Refund, key: string, fingerprint: string) {
  const scope = scopeFrom(connection);
  const { tenantId, companyId } = scope;
  const mapped = await tx.commerceOrder.findUnique({ where: { connectionId_externalId: { connectionId: connection.id, externalId: data.orderExternalId } } });
  if (!mapped) throw new CommerceReview('unmapped_order');
  const invoice = await tx.salesInvoice.findFirst({ where: { ...scope, id: data.invoiceId, orderId: mapped.orderId, kind: 'invoice' },
    select: { ledgerEntry: { select: { journalId: true } } } });
  if (!invoice?.ledgerEntry) throw new CommerceReview('invoice_unavailable');
  const reference = ('Commerce refund ' + data.externalId).slice(0, 80);
  const [created] = await tx.$queryRaw<{ id: string | null }[]>`
    SELECT sales_post_invoice(${tenantId}::uuid,${companyId}::uuid,NULL,${data.invoiceId}::uuid,${key}::uuid,${fingerprint},
      ${data.date}::date,${reference},${invoice.ledgerEntry.journalId}::uuid,${JSON.stringify(data.lines)}::jsonb) AS id
  `;
  if (!created?.id) throw new CommerceReview('credit_unavailable');
  const credit = await tx.salesInvoice.findFirstOrThrow({ where: { ...scope, id: created.id }, select: { total: true } });
  if (!credit.total.equals(data.amount)) throw new CommerceReview('refund_amount_mismatch');
  return { orderId: mapped.orderId, creditId: created.id };
}

class CommerceReview extends Error {
  constructor(readonly reason: string) { super(reason); }
}

export async function processCommerceEvent(database: PrismaClient, id: string) {
  const [connection] = await database.$queryRaw<SignedConnection[]>`SELECT * FROM commerce_queued_connection(${id}::uuid)`;
  if (!connection) return;
  try {
    await useConnection(database, connection, async (tx, current) => {
      const scope = scopeFrom(current);
      const row = await tx.commerceEvent.findFirstOrThrow({ where: { ...scope, id, connectionId: current.id } });
      if (row.state !== 'queued') return;
      const webhook = row.payload as CommerceWebhook;
      const result = webhook.topic === 'order.created'
        ? await importOrder(tx, current, webhook.data, id, row.fingerprint)
        : await creditRefund(tx, current, webhook.data, id, row.fingerprint);
      await tx.commerceEvent.update({ where: { id }, data: { state: 'processed', result, attempts: { increment: 1 }, updatedAt: new Date() } });
    });
  } catch (error) {
    const reason = error instanceof CommerceReview ? error.reason
      : error instanceof OrganizationError ? 'connection_unavailable' : 'posting_failed';
    await database.$queryRaw`SELECT commerce_review_queued(${id}::uuid,${reason})`;
  }
}

async function catalogSnapshot(tx: Prisma.TransactionClient, connection: CommerceConnection, after: string | null) {
  const scope = scopeFrom(connection);
  const list = await tx.catalogPriceList.findFirstOrThrow({ where: { ...scope, id: connection.priceListId, active: true }, select: { currency: true } });
  const products = await tx.catalogProduct.findMany({ where: { ...scope, sku: after === null ? undefined : { gt: after },
    prices: { some: { listId: connection.priceListId } } },
    orderBy: { sku: 'asc' }, take: 101, select: { sku: true, name: true, barcode: true, kind: true, active: true, unit: { select: { code: true } },
      family: { select: { code: true, name: true } }, variantAttributes: true,
      prices: { where: { listId: connection.priceListId, active: true }, select: { amount: true } },
      stockBalances: { where: { locationId: connection.locationId }, select: { onHand: true, reserved: true } },
    } });
  const rows = products.slice(0, 100).map(({ active, prices: [price], stockBalances: [balance], ...product }) => ({
    ...product, active: active && Boolean(price), price: price?.amount.toFixed(4) ?? null,
    available: product.kind === 'service' ? null : balance?.onHand.minus(balance.reserved).toFixed(6) ?? '0.000000',
  }));
  return { currency: list.currency, rows, next: products.length > 100 ? rows.at(-1)?.sku ?? null : null };
}

async function orderStatus(tx: Prisma.TransactionClient, connection: CommerceConnection, externalId: string) {
  const mapped = await tx.commerceOrder.findUniqueOrThrow({
    where: { connectionId_externalId: { connectionId: connection.id, externalId } },
    select: { order: { select: { id: true, number: true, status: true,
      shipments: { orderBy: { number: 'asc' }, select: { id: true, number: true, kind: true, date: true,
        lines: { select: { id: true, originalLineId: true, quantity: true, orderLine: { select: { snapshotSku: true } } } } } },
      invoices: { orderBy: { number: 'asc' }, select: { id: true, number: true, kind: true, originalInvoiceId: true, total: true, currency: true } },
    } } },
  });
  return JSON.parse(JSON.stringify({ externalId, ...mapped.order })) as Prisma.InputJsonObject;
}

export function readCommerceFeed(database: PrismaClient, connection: SignedConnection, feed: CommerceFeed) {
  return useConnection(database, connection, async (tx, current) => {
    const key = { connectionId: connection.id, direction: 'outbound' as const, externalId: feed.requestId };
    const fingerprint = hash(feed);
    const prior = await tx.commerceEvent.findUnique({ where: { connectionId_direction_externalId: key }, select: { fingerprint: true, result: true } });
    if (prior) {
      if (prior.fingerprint !== fingerprint) throw new OrganizationError('conflict');
      return prior.result;
    }
    const result = feed.topic === 'catalog.snapshot'
      ? await catalogSnapshot(tx, current, feed.after)
      : await orderStatus(tx, current, feed.externalId);
    const snapshot = JSON.parse(JSON.stringify(result)) as Prisma.InputJsonObject;
    await tx.commerceEvent.create({ data: { ...scopeFrom(connection), ...key, fingerprint, topic: feed.topic, state: 'processed',
      payload: feed, result: snapshot, attempts: 1 } });
    return snapshot;
  });
}
