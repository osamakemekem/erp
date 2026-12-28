import type { PlatformBillingInterval, PaymentProvider, PaymentProviderMode, Prisma, PrismaClient } from '@prisma/client';
import { OrganizationError, organizationTransaction } from './organizations.js';
import { PlatformPolicyError, platformTransaction } from './platform.js';
import { openSecret, sealSecret } from './sealed-secrets.js';

type Provider = { provider: PaymentProvider; mode: PaymentProviderMode };
type Event = { eventId: string; providerOrder: string; providerTransaction: string | null; amount: number; currency: string;
  state: 'paid' | 'pending' | 'failed' | 'expired' };
type PriceData = { planId: string; code: string; currency: string; amountMinor: number; interval: PlatformBillingInterval;
  trialDays: number; graceDays: number };
const linkPurpose = 'erp.platform.billing.link.v1';
const price = { id: true,code: true,planId: true,currency: true,amountMinor: true,interval: true,trialDays: true,graceDays: true,
  active: true } satisfies Prisma.PlatformPlanPriceSelect;
const checkout = { id: true,provider: true,mode: true,status: true,providerOrder: true,errorCode: true,createdAt: true,
  checkoutLink: true } satisfies Prisma.PlatformBillingCheckoutSelect;
const invoice = { id: true,number: true,status: true,amountMinor: true,currency: true,periodStart: true,periodEnd: true,
  paidAt: true,discountMinor: true,couponCode: true } satisfies Prisma.PlatformBillingInvoiceSelect;
const refundableDecisions = ['activated','outsidePeriod','planIneligible','duplicatePayment','testPayment'];
const activeRefundStatuses = ['submitting','review','pending'] as const;

export function publicBillingPrices(database: PrismaClient) {
  return database.$queryRaw<{ id: string; code: string; planName: string; planNameArabic: string | null; currency: string;
    amountMinor: number; interval: string; trialDays: number; graceDays: number; companyLimit: number; branchLimit: number; memberLimit: number }[]>`
    SELECT id,code,plan_name AS "planName",plan_name_arabic AS "planNameArabic",money AS currency,minor AS "amountMinor",
      cadence AS interval,trial_days AS "trialDays",grace_days AS "graceDays",company_limit AS "companyLimit",
      branch_limit AS "branchLimit",member_limit AS "memberLimit" FROM billing_price_catalog()`;
}

export function platformBillingAdmin(database: PrismaClient, actorId: string) {
  const refundablePayment = (tx: Prisma.TransactionClient, id: string) => tx.platformBillingEvent.findFirstOrThrow({
    where: { id,provider: 'stripe',providerState: 'paid',providerTransaction: { not: null },tenantId: { not: null },
      decision: { in: refundableDecisions } },
  });
  async function lockedPayment(tx: Prisma.TransactionClient, id: string) {
    const payment = await refundablePayment(tx,id);
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${payment.providerTransaction},19))::text`;
    return payment;
  }
  async function checkRefundLimit(tx: Prisma.TransactionClient, payment: Awaited<ReturnType<typeof refundablePayment>>,
    amount: number, excludedRequestId?: string) {
    const { provider,mode,providerTransaction } = payment;
    const [refunds,reservations] = await Promise.all([
      tx.platformBillingEvent.aggregate({ where: { provider,mode,providerTransaction,decision: 'refundRecorded' },_sum: { amountMinor: true } }),
      tx.platformBillingRefundRequest.aggregate({ where: { paymentEvent: { provider,mode,providerTransaction },
        status: { in: [...activeRefundStatuses] },id: { not: excludedRequestId } },_sum: { amountMinor: true } }),
    ]);
    if ((refunds._sum.amountMinor ?? 0) + (reservations._sum.amountMinor ?? 0) + amount > payment.amountMinor) {
      throw new OrganizationError('conflict');
    }
  }
  return {
    addCoupon(data: { tenantId: string; priceId: string; code: string; amountMinor: number; expiresAt: Date }) {
      return platformTransaction(database,async (tx) => {
        const price = await tx.platformPlanPrice.findUniqueOrThrow({ where: { id: data.priceId },select: { amountMinor: true } });
        await tx.platformSubscription.findUniqueOrThrow({ where: { tenantId: data.tenantId },select: { id: true } });
        if (data.amountMinor >= price.amountMinor || data.expiresAt <= new Date()) throw new OrganizationError('conflict');
        const coupon = await tx.platformBillingCoupon.create({ data });
        await tx.platformAudit.createMany({ data: { actorId,action: 'billing.coupon.created',subject: coupon.id,
          metadata: { ...data,expiresAt: data.expiresAt.toISOString() } } });
        return coupon;
      });
    },
    reserveRefund(id: string, requestId: string, amountMinor: number) {
      return platformTransaction(database,async (tx) => {
        const payment = await lockedPayment(tx,id);
        const existing = await tx.platformBillingRefundRequest.findUnique({ where: { id: requestId } });
        if (existing) {
          if (existing.paymentEventId !== id || existing.amountMinor !== amountMinor) throw new OrganizationError('conflict');
          return existing;
        }
        await checkRefundLimit(tx,payment,amountMinor);
        const refund = await tx.platformBillingRefundRequest.create({ data: { id: requestId,paymentEventId: id,amountMinor,status: 'submitting' } });
        await tx.platformAudit.createMany({ data: { actorId,action: 'billing.refund.requested',subject: refund.id,
          metadata: { paymentEventId: id,amountMinor,currency: payment.currency } } });
        return refund;
      });
    },
    refundPayment(id: string) {
      return platformTransaction(database,(tx) => refundablePayment(tx,id));
    },
    recordRefund(id: string, reference: string, amount: number, requestId?: string) {
      return platformTransaction(database,async (tx) => {
        const payment = await lockedPayment(tx,id);
        const { provider,mode,tenantId,providerOrder,providerTransaction,currency } = payment;
        const request = await tx.platformBillingRefundRequest.findFirst({ where: { paymentEventId: id,
          ...(requestId ? { id: requestId } : { providerRefund: reference }) } });
        if (requestId && (!request || request.amountMinor !== amount || (request.providerRefund && request.providerRefund !== reference) ||
          request.status === 'failed')) throw new OrganizationError('conflict');
        if (requestId && await tx.platformBillingRefundRequest.findFirst({ where: {
          paymentEventId: id,providerRefund: reference,id: { not: requestId },
        },select: { id: true } })) throw new OrganizationError('conflict');
        const matchedRequest = request?.amountMinor === amount && request.status !== 'failed' ? request : undefined;
        const providerEvent = 'refund:' + reference;
        const existing = await tx.platformBillingEvent.findUnique({ where: { provider_mode_providerEvent: { provider,mode,providerEvent } } });
        if (existing) {
          if (existing.decision !== 'refundRecorded' || existing.providerTransaction !== providerTransaction ||
            existing.amountMinor !== amount || existing.currency !== currency) throw new OrganizationError('conflict');
          if (matchedRequest && matchedRequest.status !== 'succeeded') await tx.platformBillingRefundRequest.update({
            where: { id: matchedRequest.id },data: { providerRefund: reference,status: 'succeeded' } });
          return existing;
        }
        await checkRefundLimit(tx,payment,amount,matchedRequest?.id);
        const recorded = await tx.platformBillingEvent.create({ data: { provider,mode,tenantId,providerOrder,providerTransaction,currency,
          providerEvent,amountMinor: amount,providerState: 'succeeded',decision: 'refundRecorded' } });
        await tx.platformAudit.createMany({ data: { actorId,action: 'billing.refund.recorded',subject: recorded.id,
          metadata: { paymentEventId: payment.id,reference,amountMinor: amount,currency } } });
        if (matchedRequest) await tx.platformBillingRefundRequest.update({ where: { id: matchedRequest.id },
          data: { providerRefund: reference,status: 'succeeded' } });
        return recorded;
      });
    },
    updateRefundRequest(id: string, requestId: string, providerRefund: string, status: 'pending' | 'failed') {
      return platformTransaction(database,async (tx) => {
        await lockedPayment(tx,id);
        const request = await tx.platformBillingRefundRequest.findUniqueOrThrow({ where: { id: requestId,paymentEventId: id } });
        if (request.providerRefund && request.providerRefund !== providerRefund) throw new OrganizationError('conflict');
        if (request.status === 'succeeded' || request.status === 'failed') return request;
        return tx.platformBillingRefundRequest.update({ where: { id: requestId },data: { providerRefund,status } });
      });
    },
    dashboard(page: number) {
      return platformTransaction(database,async (tx) => {
        const [prices,plans,subscriptions,count,events,refundRequests] = await Promise.all([
          tx.platformPlanPrice.findMany({ select: price,orderBy: { code: 'asc' } }),
          tx.platformPlan.findMany({ select: { id: true,code: true,name: true,active: true },orderBy: { code: 'asc' } }),
          tx.platformSubscription.findMany({ select: { id: true,tenantId: true,tenantName: true,status: true,serviceUntil: true,
            price: { select: price },invoices: { select: invoice,take: 3,orderBy: { createdAt: 'desc' } } },
            orderBy: [{ createdAt: 'desc' },{ id: 'asc' }],skip: 25 * (page - 1),take: 25 }),
          tx.platformSubscription.count(),
          tx.platformBillingEvent.findMany({ orderBy: [{ createdAt: 'desc' },{ id: 'desc' }],take: 25 }),
          tx.platformBillingRefundRequest.findMany({ where: { status: { in: [...activeRefundStatuses] } },
            orderBy: [{ createdAt: 'asc' },{ id: 'asc' }],take: 25,
            select: { id: true,paymentEventId: true,amountMinor: true,status: true,providerRefund: true,createdAt: true,
              paymentEvent: { select: { currency: true,mode: true,providerTransaction: true } } } }),
        ]);
        return { prices,plans,subscriptions,count,page,pageSize: 25,refundRequests,events: events.map((event) => ({ ...event,
          refundable: event.provider === 'stripe' && event.providerState === 'paid' && Boolean(event.tenantId && event.providerTransaction)
            && refundableDecisions.includes(event.decision),
        })) };
      });
    },
    addPrice(data: PriceData) {
      return platformTransaction(database,async (tx) => {
        if (!await tx.platformPlan.findFirst({ where: { id: data.planId,active: true },select: { id: true } })) {
          throw new PlatformPolicyError('unavailable');
        }
        const created = await tx.platformPlanPrice.create({ data,select: price });
        await tx.platformAudit.createMany({ data: { actorId,action: 'billing.price.created',subject: created.id,
          metadata: { planId: data.planId,code: data.code,amountMinor: data.amountMinor,currency: data.currency,interval: data.interval } } });
        return created;
      });
    },
    publishPrice(id: string,active: boolean) {
      return platformTransaction(database,async (tx) => {
        const updated = await tx.platformPlanPrice.update({ where: { id },data: { active },select: price });
        await tx.platformAudit.createMany({ data: { actorId,action: 'billing.price.published',subject: id,metadata: { active } } });
        return updated;
      });
    },
  };
}

export function platformBillingOwner(database: PrismaClient, actorId: string, secret: string) {
  const run = <T>(operation: (tx: Prisma.TransactionClient) => Promise<T>) => organizationTransaction(database,actorId,operation);
  return {
    subscriptions() {
      return run(async (tx) => tx.platformSubscription.findMany({ select: { id: true,tenantId: true,tenantName: true,status: true,
        serviceUntil: true,graceUntil: true,cancelAtEnd: true,price: { select: price },nextPrice: { select: price } },
        orderBy: [{ tenantName: 'asc' },{ id: 'asc' }] }));
    },
    enrollmentOrganizations() {
      return run((tx) => tx.$queryRaw<{ id: string; name: string }[]>`SELECT * FROM billing_enrollment_organizations()`);
    },
    exportOrganizations() {
      return run((tx) => tx.$queryRaw<{ id: string; name: string }[]>`SELECT * FROM billing_export_organizations()`);
    },
    exportOrganization(tenantId: string) {
      return run(async (tx) => {
        const [result] = await tx.$queryRaw<{ snapshot: Prisma.JsonValue }[]>`
          SELECT billing_export_organization(${tenantId}::uuid) AS snapshot`;
        if (!result?.snapshot) throw new OrganizationError('unavailable');
        return result.snapshot;
      });
    },
    invoices(tenantId: string, page: number) {
      return run(async (tx) => {
        const found = await tx.platformSubscription.findUnique({ where: { tenantId },select: { id: true } });
        if (!found) throw new OrganizationError('unavailable');
        const where = { tenantId,subscriptionId: found.id };
        const [rows,total] = await Promise.all([
          tx.platformBillingInvoice.findMany({ where, select: { ...invoice,checkouts: { select: checkout,
            orderBy: [{ createdAt: 'desc' },{ id: 'asc' }],take: 5 } },orderBy: [{ createdAt: 'desc' },{ id: 'asc' }],
            skip: 20 * (page - 1),take: 20 }),tx.platformBillingInvoice.count({ where }),
        ]);
        return { rows: rows.map(({ checkouts,...input }) => ({ ...input,checkouts: checkouts.map(({ checkoutLink,...attempt }) => ({
          ...attempt,url: attempt.status === 'open' && checkoutLink ? openSecret(secret,linkPurpose,attempt.id,checkoutLink)?.toString('utf8') ?? null : null,
        })) })),total,page,pageSize: 20 };
      });
    },
    start(tenantId: string,priceId: string) {
      return run(async (tx) => {
        const [result] = await tx.$queryRaw<{ id: string | null }[]>`SELECT billing_start_subscription(${tenantId}::uuid,${priceId}::uuid) AS id`;
        if (!result?.id) throw new OrganizationError('unavailable');
        return { id: result.id };
      });
    },
    manage(tenantId: string,action: 'cancel' | 'resume' | 'schedule',priceId: string | null) {
      return run(async (tx) => {
        const [result] = await tx.$queryRaw<{ id: string | null }[]>`
          SELECT billing_manage_subscription(${tenantId}::uuid,${action},${priceId}::uuid) AS id`;
        if (!result?.id) throw new OrganizationError('unavailable');
        return { id: result.id };
      });
    },
    prepare(tenantId: string, couponCode?: string) {
      return run(async (tx) => {
        const [result] = couponCode
          ? await tx.$queryRaw<{ id: string | null }[]>`SELECT billing_prepare_coupon_invoice(${tenantId}::uuid,${couponCode}) AS id`
          : await tx.$queryRaw<{ id: string | null }[]>`SELECT billing_prepare_invoice(${tenantId}::uuid) AS id`;
        if (!result?.id) throw new OrganizationError('unavailable');
        return { id: result.id };
      });
    },
    claim(tenantId: string,invoiceId: string,key: string,provider: Provider) {
      return run(async (tx) => {
        const [result] = await tx.$queryRaw<{ id: string; fresh: boolean; number: string; amount_minor: number; currency_code: string }[]>`
          SELECT * FROM billing_claim_checkout(${tenantId}::uuid,${invoiceId}::uuid,${key}::uuid,
            ${provider.provider}::"PaymentProvider",${provider.mode}::"PaymentProviderMode")`;
        if (!result) throw new OrganizationError('unavailable');
        return result;
      });
    },
    checkout(tenantId: string,id: string) {
      return run(async (tx) => {
        const { checkoutLink,...result } = await tx.platformBillingCheckout.findFirstOrThrow({ where: { tenantId,id },select: checkout });
        return { ...result,url: result.status === 'open' && checkoutLink ? openSecret(secret,linkPurpose,id,checkoutLink)?.toString('utf8') ?? null : null };
      });
    },
  };
}

async function assumeBillingProvider(tx: Prisma.TransactionClient, tenantId: string) {
  await tx.$executeRaw`SET LOCAL ROLE erp_platform_billing_provider`;
  await tx.$queryRaw`SELECT set_config('erp.tenant_id',${tenantId},true)`;
}

export async function finishPlatformBillingCheckout(database: PrismaClient,secret: string,tenantId: string,id: string,
  result: { providerOrder: string; url: string } | { error: string; definite: boolean }) {
  return database.$transaction(async (tx) => {
    await assumeBillingProvider(tx, tenantId);
    return tx.platformBillingCheckout.updateMany({ where: { tenantId,id,status: 'creating' },data: 'error' in result ? {
      status: result.definite ? 'failed' : 'review',errorCode: result.error,updatedAt: new Date(),
    } : { status: 'open',providerOrder: result.providerOrder,checkoutLink: sealSecret(secret,linkPurpose,id,result.url),updatedAt: new Date() } });
  });
}

export async function recordPlatformBillingEvent(database: PrismaClient,{ provider,mode }: Provider,notice: Event) {
  return database.$transaction(async (tx) => {
    const [attempt] = await tx.$queryRaw<{ id: string; tenantId: string }[]>`SELECT * FROM billing_provider_checkout_target(
      ${provider}::"PaymentProvider",${mode}::"PaymentProviderMode",${notice.providerOrder})`;
    if (!attempt) return { decision: 'unmatched' };
    await assumeBillingProvider(tx, attempt.tenantId);
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${attempt.tenantId},9))::text`;
    const [existing,row] = await Promise.all([
      tx.platformBillingEvent.findUnique({ where: { provider_mode_providerEvent: { provider,mode,providerEvent: notice.eventId } } }),
      tx.platformBillingCheckout.findUniqueOrThrow({ where: { id: attempt.id },select: { id: true,tenantId: true,status: true,
        invoice: { select: { id: true,priceId: true,subscriptionId: true,amountMinor: true,currency: true,status: true,periodEnd: true,
          price: { select: { planId: true,graceDays: true } } } } } }),
    ]);
    if (existing) {
      if (existing.providerOrder !== notice.providerOrder || existing.providerTransaction !== notice.providerTransaction ||
        existing.amountMinor !== notice.amount || existing.currency !== notice.currency || existing.providerState !== notice.state) {
        throw new OrganizationError('conflict');
      }
      return { decision: existing.decision };
    }
    const bill = row.invoice;
    const now = new Date();
    let decision = 'ignored';
    if (notice.amount !== bill.amountMinor || notice.currency !== bill.currency) decision = 'amountMismatch';
    else if (notice.state === 'paid' && notice.providerTransaction && row.status !== 'paid') {
      if (bill.status !== 'open') decision = 'duplicatePayment';
      else if (mode === 'test') decision = 'testPayment';
      else {
        await tx.platformBillingInvoice.update({ where: { id: bill.id },select: { id: true },data: { status: 'paid',paidAt: now } });
        const [eligible] = await tx.$queryRaw<{ allowed: boolean }[]>`SELECT billing_plan_eligible(${row.tenantId}::uuid,${bill.price.planId}::uuid) AS allowed`;
        if (bill.periodEnd <= now) decision = 'outsidePeriod';
        else if (!eligible?.allowed) decision = 'planIneligible';
        else {
          await tx.platformSubscription.update({ where: { id: bill.subscriptionId },select: { id: true },data: { priceId: bill.priceId,nextPriceId: null,
            status: 'active',serviceUntil: bill.periodEnd,graceUntil: new Date(bill.periodEnd.getTime() + bill.price.graceDays * 86400000),updatedAt: now } });
          await tx.orgTenant.update({ where: { id: row.tenantId },data: { planId: bill.price.planId },select: { id: true } });
          decision = 'activated';
        }
      }
      await tx.platformBillingCheckout.update({ where: { id: row.id },select: { id: true },data: { status: 'paid',providerTransaction: notice.providerTransaction,
        checkoutLink: null, updatedAt: now } });
    } else if (row.status === 'open' && (notice.state === 'expired' || notice.state === 'failed')) {
      await tx.platformBillingCheckout.update({ where: { id: row.id },select: { id: true },data: { status: notice.state,checkoutLink: null,updatedAt: now } });
      decision = 'matched';
    }
    await tx.platformBillingEvent.create({ data: { provider,mode,tenantId: row.tenantId,providerEvent: notice.eventId,
      providerOrder: notice.providerOrder,providerTransaction: notice.providerTransaction,amountMinor: notice.amount,currency: notice.currency,
      providerState: notice.state,decision } });
    return { decision };
  });
}

export async function runPlatformBillingCycle(database: PrismaClient) {
  const due = await database.$queryRaw<{ tenantId: string }[]>`SELECT * FROM billing_due_cycles()`;
  for (const { tenantId } of due) {
    await database.$queryRaw`SELECT billing_advance_due_cycle(${tenantId}::uuid)::text`;
  }
  return due.length;
}
