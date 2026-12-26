import { createHash, randomUUID } from 'node:crypto';
import { Prisma, type PaymentProvider, type PaymentProviderMode, type PrismaClient } from '@prisma/client';
import { OrganizationError, organizationTransaction, type CompanyScope } from './organizations.js';
import { openSecret, sealSecret } from './sealed-secrets.js';

type Access = 'view' | 'admin' | 'post' | 'reverse';
type ConnectionInput = { code: string; name: string; provider: PaymentProvider; mode: PaymentProviderMode;
  accountId: string; methodId: string; journalId: string; credential: string };
type Notice = { eventId: string; providerOrder: string; providerTransaction: string | null; amount: number;
  currency: string; state: 'paid' | 'pending' | 'failed' | 'expired' };
type RefundResult = { providerRefund: string; amount: number; state: 'succeeded' | 'pending' | 'failed' };

const credentialPurpose = 'erp.gateway.credential.v1';
const linkPurpose = 'erp.gateway.checkout.v1';
const connectionSummary = { id: true, code: true, name: true, provider: true, mode: true, active: true, version: true,
  accountId: true, methodId: true, journalId: true } satisfies Prisma.PaymentConnectionSelect;
const requestSummary = { id: true, invoiceId: true, invoiceNumber: true, connectionId: true, currency: true, amountMinor: true, fractionDigits: true,
  status: true, providerOrder: true, providerTransaction: true, settlementId: true, errorCode: true, createdAt: true,
  connection: { select: { name: true, provider: true, mode: true } } } satisfies Prisma.PaymentRequestSelect;
const refundSummary = { id: true, requestId: true, amountMinor: true, status: true, providerRefund: true, settlementId: true,
  errorCode: true, createdAt: true } satisfies Prisma.PaymentRefundSelect;

const stripeWholeUnits = new Set(['BIF','CLP','DJF','GNF','JPY','KMF','KRW','MGA','PYG','RWF','VND','VUV','XAF','XOF','XPF']);
const stripeTwoDecimals = new Set(['AED','AUD','BRL','CAD','CHF','CNY','DKK','EGP','EUR','GBP','HKD','INR','MXN','NOK','NZD','PLN','SAR','SEK','SGD','USD','ZAR']);

function digits(provider: PaymentProvider, currency: string) {
  if (provider === 'stripe' && stripeWholeUnits.has(currency)) return 0;
  if ((provider === 'stripe' && stripeTwoDecimals.has(currency)) || (provider === 'paymob' && currency === 'EGP')) return 2;
  throw new OrganizationError('conflict');
}

function toMinor(value: string | Prisma.Decimal, fractionDigits: number) {
  const amount = new Prisma.Decimal(value).mul(10 ** fractionDigits);
  if (!amount.isInteger() || amount.lte(0) || amount.gt(99999999)) throw new OrganizationError('conflict');
  return amount.toNumber();
}

function hash(data: object) {
  return createHash('sha256').update(JSON.stringify(data)).digest('hex');
}

function lock(tx: Prisma.TransactionClient, companyId: string) {
  return tx.$queryRaw`SELECT ledger_lock(${companyId}::uuid)::text`;
}

function decrypt(secret: string, id: string, envelope: string) {
  const value = openSecret(secret,credentialPurpose,id,envelope);
  if (!value) throw new OrganizationError('unavailable');
  return value.toString('utf8');
}

export function paymentGatewayStore(database: PrismaClient, actorId: string, scope: CompanyScope, secret: string) {
  const key = (id: string) => ({ tenantId_companyId_id: { ...scope,id } });
  const { tenantId,companyId } = scope;
  const permitted = async (tx: Prisma.TransactionClient, access: Access) => {
    const [permission] = await tx.$queryRaw<{ allowed: boolean }[]>`
      SELECT treasury_scope(${tenantId}::uuid,${companyId}::uuid,NULL,${access},false) AS allowed`;
    return permission?.allowed === true;
  };
  const run = <T>(access: Access, task: (tx: Prisma.TransactionClient) => Promise<T>) =>
    organizationTransaction(database,actorId,async (tx) => {
      await tx.$queryRaw`SELECT set_config('erp.tenant_id',${tenantId},true),set_config('erp.company_id',${companyId},true)`;
      if (!await permitted(tx,access)) throw new OrganizationError('unavailable');
      return task(tx);
    });

  return {
    setup() {
      return run('view',async (tx) => {
        const select = { id: true, code: true, name: true } as const;
        const [connections,accounts,methods,journals,admin,post,reverse] = await Promise.all([
          tx.paymentConnection.findMany({ where: scope, select: connectionSummary, orderBy: { code: 'asc' } }),
          tx.treasuryAccount.findMany({ where: { ...scope, active: true, kind: 'bank', branchId: null }, select, orderBy: { code: 'asc' } }),
          tx.treasuryMethod.findMany({ where: { ...scope, active: true, kind: 'card' }, select, orderBy: { code: 'asc' } }),
          tx.ledgerJournal.findMany({ where: { ...scope, type: 'bank' }, select, orderBy: { code: 'asc' } }),
          permitted(tx,'admin'),permitted(tx,'post'),permitted(tx,'reverse'),
        ]);
        return { connections,accounts,methods,journals,admin,post,reverse };
      });
    },

    addConnection(data: ConnectionInput) {
      return run('admin',async (tx) => {
        const [account,method,journal,company] = await Promise.all([
          tx.treasuryAccount.findFirst({ where: { ...scope, id: data.accountId, active: true, kind: 'bank', branchId: null }, select: { id: true } }),
          tx.treasuryMethod.findFirst({ where: { ...scope, id: data.methodId, active: true, kind: 'card' }, select: { id: true } }),
          tx.ledgerJournal.findFirst({ where: { ...scope, id: data.journalId, type: 'bank' }, select: { id: true } }),
          tx.orgCompany.findUniqueOrThrow({ where: { tenantId_id: { tenantId,id: companyId } },select: { baseCurrency: true } }),
        ]);
        if (!account || !method || !journal) throw new OrganizationError('unavailable');
        digits(data.provider,company.baseCurrency);
        const id = randomUUID();
        return tx.paymentConnection.create({ data: { ...scope,...data,id,actorId,
          credential: sealSecret(secret,credentialPurpose,id,data.credential) },select: connectionSummary });
      });
    },

    changeConnection(id: string, data: { version: number; active: boolean; credential?: string }) {
      return run('admin',async (tx) => {
        await lock(tx,companyId);
        const row = await tx.paymentConnection.findUniqueOrThrow({ where: key(id),select: { version: true } });
        if (row.version !== data.version) throw new OrganizationError('conflict');
        const credential = data.credential && sealSecret(secret,credentialPurpose,id,data.credential);
        return tx.paymentConnection.update({ where: key(id),data: { active: data.active, credential,
          version: { increment: 1 },actorId,updatedAt: new Date() },select: connectionSummary });
      });
    },

    connection(id: string) {
      return run('view',(tx) => tx.paymentConnection.findUniqueOrThrow({ where: key(id),select: connectionSummary }));
    },

    requests(page: number, invoiceId?: string) {
      return run('view',async (tx) => {
        const where = { ...scope,invoiceId };
        const [rows,total] = await Promise.all([
          tx.paymentRequest.findMany({ where,select: requestSummary,orderBy: [{ createdAt: 'desc' },{ id: 'desc' }],skip: 25 * (page - 1),take: 25 }),
          tx.paymentRequest.count({ where }),
        ]);
        return { rows,total,page,pageSize: 25 };
      });
    },

    detail(id: string) {
      return run('view',async (tx) => {
        const { checkoutLink,refunds,...request } = await tx.paymentRequest.findUniqueOrThrow({ where: key(id),select: {
          ...requestSummary,checkoutLink: true,refunds: { select: refundSummary,orderBy: { createdAt: 'asc' } },
        } });
        return { ...request,refunds,url: request.status === 'open' && checkoutLink ? openSecret(secret,linkPurpose,id,checkoutLink)?.toString('utf8') ?? null : null };
      });
    },

    events(connectionId: string, page: number) {
      return run('view',async (tx) => {
        const where = { ...scope,connectionId };
        const [rows,total] = await Promise.all([
          tx.paymentEvent.findMany({ where,orderBy: [{ createdAt: 'desc' },{ id: 'desc' }],skip: 25 * (page - 1),take: 25 }),
          tx.paymentEvent.count({ where }),
        ]);
        return { rows,total,page,pageSize: 25 };
      });
    },

    beginRequest(data: { invoiceId: string; connectionId: string; idempotencyKey: string }) {
      return run('post',async (tx) => {
        await lock(tx,companyId);
        const fingerprint = hash(data);
        const existing = await tx.paymentRequest.findUnique({ where: { tenantId_companyId_idempotencyKey: { ...scope,idempotencyKey: data.idempotencyKey } },
          select: { id: true, fingerprint: true } });
        if (existing) {
          if (existing.fingerprint !== fingerprint) throw new OrganizationError('conflict');
          return { id: existing.id, checkout: null };
        }
        const connection = await tx.paymentConnection.findFirstOrThrow({ where: { ...scope,id: data.connectionId,active: true },
          select: { id: true,provider: true,mode: true,credential: true } });
        const [obligation] = await tx.$queryRaw<{ balance: string | null; number: string; currency: string }[]>`
          SELECT balance::text,invoice_number AS number,currency_code AS currency
          FROM gateway_invoice_terms(${tenantId}::uuid,${companyId}::uuid,${data.invoiceId}::uuid)`;
        if (!obligation?.balance) throw new OrganizationError('unavailable');
        if (await tx.paymentRequest.count({ where: { ...scope,invoiceId: data.invoiceId,status: 'paid',settlementId: null } })) {
          throw new OrganizationError('conflict');
        }
        const fractionDigits = digits(connection.provider,obligation.currency);
        const amountMinor = toMinor(obligation.balance,fractionDigits);
        const request = await tx.paymentRequest.create({ data: { ...scope,...data,actorId,fingerprint,currency: obligation.currency,
          invoiceNumber: obligation.number,fractionDigits,amountMinor },select: { id: true } });
        return { id: request.id, checkout: { amount: amountMinor,currency: obligation.currency,invoiceNumber: obligation.number,
          credential: decrypt(secret,connection.id,connection.credential) } };
      });
    },

    beginRefund(requestId: string, amount: string, idempotencyKey: string) {
      return run('reverse',async (tx) => {
        await lock(tx,companyId);
        const request = await tx.paymentRequest.findUniqueOrThrow({ where: key(requestId),select: { status: true,settlementId: true,
          currency: true,amountMinor: true,fractionDigits: true,providerTransaction: true,connection: { select: { id: true,mode: true,credential: true } } } });
        if (request.status !== 'paid' || !request.providerTransaction ||
          (request.connection.mode === 'live' && !request.settlementId)) throw new OrganizationError('conflict');
        const amountMinor = toMinor(amount,request.fractionDigits);
        const fingerprint = hash({ requestId,amountMinor });
        const existing = await tx.paymentRefund.findUnique({ where: { tenantId_companyId_idempotencyKey: { ...scope,idempotencyKey } },
          select: { id: true,fingerprint: true } });
        if (existing) {
          if (existing.fingerprint !== fingerprint) throw new OrganizationError('conflict');
          return { id: existing.id, submission: null };
        }
        const remaining = await tx.paymentRefund.aggregate({ where: { ...scope,requestId,status: { not: 'failed' } },_sum: { amountMinor: true } });
        if (amountMinor + (remaining._sum.amountMinor ?? 0) > request.amountMinor) throw new OrganizationError('conflict');
        const refund = await tx.paymentRefund.create({ data: { ...scope,requestId,amountMinor,actorId,fingerprint,idempotencyKey },select: { id: true } });
        return { id: refund.id, submission: { amount: amountMinor,currency: request.currency,transaction: request.providerTransaction,
          credential: decrypt(secret,request.connection.id,request.connection.credential) } };
      });
    },

    lookupRequest(id: string) {
      return run('post',async (tx) => {
        const request = await tx.paymentRequest.findUniqueOrThrow({ where: key(id),select: { providerOrder: true,connectionId: true } });
        if (!request.providerOrder) throw new OrganizationError('conflict');
        return { providerOrder: request.providerOrder,connectionId: request.connectionId };
      });
    },

    lookupRefund(requestId: string, id: string) {
      return run('reverse',async (tx) => {
        const refund = await tx.paymentRefund.findFirstOrThrow({ where: { ...scope,requestId,id },select: { providerRefund: true,status: true,
          amountMinor: true,request: { select: { currency: true,providerTransaction: true,connectionId: true } } } });
        if (!refund.providerRefund || !refund.request.providerTransaction) throw new OrganizationError('conflict');
        return { ...refund,providerRefund: refund.providerRefund,transaction: refund.request.providerTransaction };
      });
    },

    reconcile(id: string, refundId: string | null, date: string) {
      return run(refundId ? 'reverse' : 'post',async (tx) => {
        const [entry] = await tx.$queryRaw<{ id: string | null }[]>`
          SELECT gateway_reconcile(${tenantId}::uuid,${companyId}::uuid,${id}::uuid,${refundId}::uuid,${date}::date) AS id`;
        if (!entry?.id) throw new OrganizationError('unavailable');
        return { settlementId: entry.id };
      });
    },
  };
}

export async function paymentCallbackCredential(database: PrismaClient, secret: string, id: string) {
  const [connection] = await database.$queryRaw<(CompanyScope & { id: string; provider: PaymentProvider; mode: PaymentProviderMode;
    version: number; credential: string })[]>`SELECT * FROM payment_callback_connection(${id}::uuid)`;
  if (!connection) throw new OrganizationError('unavailable');
  const { credential,...scope } = connection;
  return { ...scope, credential: decrypt(secret,id,credential) };
}

function paymentProviderTransaction<T>(database: PrismaClient, scope: CompanyScope, task: (tx: Prisma.TransactionClient) => Promise<T>) {
  return database.$transaction(async (tx) => {
    await tx.$executeRaw`SET LOCAL ROLE erp_payment_provider`;
    await tx.$queryRaw`SELECT set_config('erp.tenant_id',${scope.tenantId},true),set_config('erp.company_id',${scope.companyId},true)`;
    return task(tx);
  });
}

export async function recordPaymentNotice(database: PrismaClient, connection: CompanyScope & { id: string; version: number },
  notice: Notice, source: 'callback' | 'inquiry') {
  const { tenantId,companyId } = connection;
  return paymentProviderTransaction(database, connection, async (tx) => {
    await lock(tx,companyId);
    const current = await tx.paymentConnection.findUniqueOrThrow({ where: { tenantId_companyId_id: { tenantId,companyId,id: connection.id } },
      select: { version: true,provider: true } });
    if (current.version !== connection.version) throw new OrganizationError('conflict');
    const where = { connectionId_providerEvent_source: { connectionId: connection.id,providerEvent: notice.eventId,source } };
    const existing = await tx.paymentEvent.findUnique({ where });
    if (existing) {
      if (existing.providerOrder !== notice.providerOrder || existing.providerTransaction !== notice.providerTransaction ||
        existing.amountMinor !== notice.amount || existing.currency !== notice.currency || existing.providerState !== notice.state) {
        throw new OrganizationError('conflict');
      }
      if (existing.decision !== 'unmatched') return { decision: existing.decision };
      const replay = await tx.paymentEvent.findUnique({ where: { connectionId_providerEvent_source: {
        connectionId: connection.id,providerEvent: notice.eventId,source: 'retry-' + source } },select: { decision: true } });
      if (replay) return replay;
    }
    const request = await tx.paymentRequest.findUnique({ where: { connectionId_providerOrder: { connectionId: connection.id,
      providerOrder: notice.providerOrder } },select: { id: true,amountMinor: true,currency: true,status: true,providerTransaction: true } });
    let decision = 'unmatched';
    if (request) {
      if (request.amountMinor !== notice.amount || request.currency !== notice.currency) decision = 'amountMismatch';
      else if (request.status === 'paid') decision = notice.state === 'paid' && request.providerTransaction !== notice.providerTransaction ? 'duplicatePayment' : 'ignored';
      else if (notice.state === 'paid' && notice.providerTransaction) {
        await tx.paymentRequest.update({ where: { id: request.id },select: { id: true },data: { status: 'paid',providerTransaction: notice.providerTransaction,
          checkoutLink: null,errorCode: null,updatedAt: new Date() } });
        decision = 'matched';
      } else if (notice.state === 'expired' && request.status === 'open') {
        await tx.paymentRequest.update({ where: { id: request.id },select: { id: true },data: { status: 'expired',checkoutLink: null,updatedAt: new Date() } });
        decision = 'matched';
      } else if (notice.state === 'failed' && current.provider === 'stripe' && request.status === 'open') {
        await tx.paymentRequest.update({ where: { id: request.id },select: { id: true },data: { status: 'rejected',checkoutLink: null,
          errorCode: 'providerPaymentFailed',updatedAt: new Date() } });
        decision = 'matched';
      } else decision = 'ignored';
    }
    if (!existing || decision !== 'unmatched') {
      await tx.paymentEvent.create({ data: { tenantId,companyId,connectionId: connection.id,requestId: request?.id,
        providerEvent: notice.eventId,providerOrder: notice.providerOrder,providerTransaction: notice.providerTransaction,
        amountMinor: notice.amount,currency: notice.currency,providerState: notice.state,source: existing ? 'retry-' + source : source,decision } });
    }
    return { decision };
  });
}

export async function finishPaymentCheckout(database: PrismaClient, secret: string, scope: CompanyScope, id: string,
  outcome: { providerOrder: string; url: string } | { error: string; definite: boolean }) {
  await paymentProviderTransaction(database, scope, (tx) => tx.paymentRequest.updateMany({ where: { ...scope,id,status: 'creating' },data: 'error' in outcome ? {
    status: outcome.definite ? 'rejected' : 'review',errorCode: outcome.error,updatedAt: new Date(),
  } : { status: 'open',providerOrder: outcome.providerOrder,checkoutLink: sealSecret(secret,linkPurpose,id,outcome.url),updatedAt: new Date() } }));
}

export async function finishPaymentRefund(database: PrismaClient, scope: CompanyScope, id: string,
  outcome: RefundResult | { error: string; definite: boolean }) {
  return paymentProviderTransaction(database, scope, async (tx) => {
    await lock(tx,scope.companyId);
    const where = { tenantId_companyId_id: { ...scope,id } };
    const current = await tx.paymentRefund.findUniqueOrThrow({ where,select: refundSummary });
    if (current.status === 'succeeded' || current.status === 'failed') return current;
    if ('error' in outcome) {
      if (current.status !== 'submitting') return current;
      return tx.paymentRefund.update({ where,data: { status: outcome.definite ? 'failed' : 'review',errorCode: outcome.error,
        updatedAt: new Date() },select: refundSummary });
    }
    if ((current.providerRefund && current.providerRefund !== outcome.providerRefund) || current.amountMinor !== outcome.amount) {
      throw new OrganizationError('conflict');
    }
    return tx.paymentRefund.update({ where,data: { status: outcome.state,providerRefund: outcome.providerRefund,
      errorCode: null,updatedAt: new Date() },select: refundSummary });
  });
}
