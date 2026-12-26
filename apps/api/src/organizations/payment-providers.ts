import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

const token = z.string().min(1).max(256);
const currency = z.string().regex(/^[A-Za-z]{3}$/).transform((value) => value.toUpperCase());
const minorUnits = z.number().int().positive().max(99999999);
const paymobId = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const paymobOrigin = 'https://accept.paymob.com';
const stripeOrigin = 'https://api.stripe.com';
const stripeVersion = '2026-11-18.endive';

export const paymentCredentials = z.discriminatedUnion('provider', [
  z.strictObject({ provider: z.literal('stripe'), mode: z.enum(['test','live']),
    secretKey: z.string().regex(/^(sk|rk)_(test|live)_[a-zA-Z0-9]+$/).max(256),
    webhookSecret: z.string().regex(/^whsec_[a-zA-Z0-9]+$/).max(256) }),
  z.strictObject({ provider: z.literal('paymob'), mode: z.enum(['test','live']),
    secretKey: z.string().regex(/^sk_(test|live)_[a-zA-Z0-9_-]+$/).max(256),
    publicKey: z.string().regex(/^pk_(test|live)_[a-zA-Z0-9_-]+$/).max(256),
    apiKey: z.string().min(16).max(512),webhookSecret: z.string().min(16).max(256), integrationId: paymobId, ownerId: paymobId }),
]).superRefine((value, context) => {
  if (!value.secretKey.includes('_' + value.mode + '_') ||
    (value.provider === 'paymob' && !value.publicKey.startsWith('pk_' + value.mode + '_'))) {
    context.addIssue({ code: 'custom', path: ['mode'], message: 'Provider keys must match the configured mode' });
  }
});

export type PaymentCredentials = z.infer<typeof paymentCredentials>;
type Customer = { firstName: string; lastName: string; email: string; phone: string };
type Checkout = { id: string; amount: number; currency: string; description: string; successUrl: string;
  cancelUrl: string; notificationUrl: string; customer?: Customer };
type CheckoutResult = { providerOrder: string; url: string };
export type PaymentSignal = { eventId: string; providerOrder: string; providerTransaction: string | null;
  amount: number; currency: string; state: 'paid' | 'pending' | 'failed' | 'expired' };
export type PaymentRefundSignal = { providerRefund: string; amount: number; state: 'succeeded' | 'pending' | 'failed' };

export class PaymentProviderError extends Error {
  constructor(readonly category: 'rejected' | 'unconfirmed' | 'invalidResponse') {
    super('Payment provider request ' + category);
  }
}

async function providerRequest<T>(transport: typeof fetch, url: string, request: RequestInit, schema: z.ZodType<T>) {
  let response: Response;
  try {
    response = await transport(url, { ...request, redirect: 'error', signal: AbortSignal.timeout(10000) });
  } catch {
    throw new PaymentProviderError('unconfirmed');
  }
  if (!response.ok) {
    throw new PaymentProviderError([400,401,403,404,422].includes(response.status) ? 'rejected' : 'unconfirmed');
  }
  const parsed = schema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) throw new PaymentProviderError('invalidResponse');
  return parsed.data;
}

const stripeSession = z.object({ id: z.string().regex(/^cs_[a-zA-Z0-9_]+$/), livemode: z.boolean(),
  mode: z.literal('payment'), amount_total: minorUnits, currency, client_reference_id: z.uuid(),
  payment_intent: z.string().regex(/^pi_[a-zA-Z0-9_]+$/).nullable(), url: z.url().nullable(),
  payment_status: z.enum(['paid','unpaid','no_payment_required']), status: z.enum(['open','complete','expired']) });

function stripeHeaders(credentials: Extract<PaymentCredentials,{ provider: 'stripe' }>) {
  return { Authorization: 'Bearer ' + credentials.secretKey, 'Stripe-Version': stripeVersion };
}

export async function openPaymentCheckout(credentials: PaymentCredentials, data: Checkout, transport = fetch): Promise<CheckoutResult> {
  if (credentials.provider === 'stripe') {
    const body = new URLSearchParams({ mode: 'payment', client_reference_id: data.id,
      success_url: data.successUrl, cancel_url: data.cancelUrl, 'adaptive_pricing[enabled]': 'false',
      'line_items[0][quantity]': '1', 'line_items[0][price_data][currency]': data.currency.toLowerCase(),
      'line_items[0][price_data][unit_amount]': String(data.amount),
      'line_items[0][price_data][product_data][name]': data.description });
    const session = await providerRequest(transport,stripeOrigin + '/v1/checkout/sessions', {
      method: 'POST', body, headers: { ...stripeHeaders(credentials), 'Idempotency-Key': data.id },
    },stripeSession);
    const url = session.url && new URL(session.url);
    if (!url || url.origin !== 'https://checkout.stripe.com' || url.username || url.password ||
      session.client_reference_id !== data.id || session.amount_total !== data.amount || session.currency !== data.currency ||
      session.livemode !== (credentials.mode === 'live')) throw new PaymentProviderError('invalidResponse');
    return { providerOrder: session.id, url: url.href };
  }

  if (!data.customer || data.currency !== 'EGP') throw new PaymentProviderError('rejected');
  const { firstName,lastName,email,phone } = data.customer;
  const intention = await providerRequest(transport,paymobOrigin + '/v1/intention/', {
    method: 'POST', headers: { Authorization: 'Token ' + credentials.secretKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ amount: data.amount, currency: data.currency,
      payment_methods: [credentials.integrationId], special_reference: data.id,
      items: [{ name: data.description, amount: data.amount, quantity: 1 }],
      notification_url: data.notificationUrl, redirection_url: data.successUrl, expiration: 3600,
      billing_data: { first_name: firstName, last_name: lastName, email, phone_number: phone, country: 'EG' } }),
  },z.object({ intention_order_id: paymobId, client_secret: token, special_reference: z.uuid() }));
  if (intention.special_reference !== data.id) throw new PaymentProviderError('invalidResponse');
  const url = new URL('/unifiedcheckout/',paymobOrigin);
  url.search = new URLSearchParams({ publicKey: credentials.publicKey, clientSecret: intention.client_secret }).toString();
  return { providerOrder: String(intention.intention_order_id), url: url.href };
}

function signatureMatches(expected: Buffer, received: string) {
  return /^[a-f0-9]+$/i.test(received) && received.length === expected.length * 2 &&
    timingSafeEqual(expected,Buffer.from(received,'hex'));
}

const stripeEvent = z.object({ id: z.string().regex(/^evt_[a-zA-Z0-9_]+$/).max(256), type: token,
  livemode: z.boolean(), data: z.object({ object: z.unknown() }) });

function stripeSignal(session: z.infer<typeof stripeSession>, eventId: string, failure = false): PaymentSignal {
  const paid = session.payment_status === 'paid' && Boolean(session.payment_intent);
  return { eventId, providerOrder: session.id, providerTransaction: session.payment_intent,
    amount: session.amount_total, currency: session.currency,
    state: paid ? 'paid' : session.status === 'expired' ? 'expired' : failure ? 'failed' : 'pending' };
}

const paymobCallback = z.object({ type: z.literal('TRANSACTION'), obj: z.object({
  amount_cents: minorUnits, created_at: token, currency: z.string().regex(/^EGP$/), error_occured: z.boolean(),
  has_parent_transaction: z.boolean(), id: paymobId, integration_id: paymobId, is_3d_secure: z.boolean(),
  is_auth: z.boolean(), is_capture: z.boolean(), is_refunded: z.boolean(), is_standalone_payment: z.boolean(),
  is_voided: z.boolean(), order: z.object({ id: paymobId }), owner: paymobId, pending: z.boolean(),
  source_data: z.object({ pan: token.nullable(), sub_type: token.nullable(), type: token }), success: z.boolean(),
}) });

export function paymentCallback(credentials: PaymentCredentials, body: Buffer, signature: string, now = Date.now()): PaymentSignal | null {
  if (credentials.provider === 'stripe') {
    const parts = signature.split(',');
    const timestamps = parts.filter((part) => part.startsWith('t='));
    const timestamp = timestamps[0]?.slice(2);
    if (timestamps.length !== 1 || !timestamp || !/^\d{10}$/.test(timestamp) || Math.abs(now / 1000 - Number(timestamp)) > 300) {
      throw new PaymentProviderError('rejected');
    }
    const expected = createHmac('sha256',credentials.webhookSecret).update(timestamp + '.').update(body).digest();
    if (!parts.some((part) => part.startsWith('v1=') && signatureMatches(expected,part.slice(3)))) {
      throw new PaymentProviderError('rejected');
    }
    const event = stripeEvent.parse(JSON.parse(body.toString('utf8')));
    if (event.livemode !== (credentials.mode === 'live')) throw new PaymentProviderError('rejected');
    if (!['checkout.session.completed','checkout.session.async_payment_succeeded',
      'checkout.session.async_payment_failed','checkout.session.expired'].includes(event.type)) return null;
    const session = stripeSession.parse(event.data.object);
    if (event.livemode !== session.livemode) throw new PaymentProviderError('rejected');
    return stripeSignal(session,event.id,event.type === 'checkout.session.async_payment_failed');
  }

  const input: unknown = JSON.parse(body.toString('utf8'));
  const obj = paymobCallback.parse(input).obj;
  const text = [obj.amount_cents,obj.created_at,obj.currency,obj.error_occured,obj.has_parent_transaction,
    obj.id,obj.integration_id,obj.is_3d_secure,obj.is_auth,obj.is_capture,obj.is_refunded,obj.is_standalone_payment,
    obj.is_voided,obj.order.id,obj.owner,obj.pending,obj.source_data.pan,obj.source_data.sub_type,
    obj.source_data.type,obj.success].map(String).join('');
  const expected = createHmac('sha512',credentials.webhookSecret).update(text).digest();
  if (!signatureMatches(expected,signature) || obj.integration_id !== credentials.integrationId || obj.owner !== credentials.ownerId) {
    throw new PaymentProviderError('rejected');
  }
  if (obj.has_parent_transaction || !obj.is_standalone_payment || obj.is_voided || obj.is_refunded || obj.is_auth) return null;
  const state = obj.pending ? 'pending' : obj.success && !obj.error_occured ? 'paid' : 'failed';
  return { eventId: String(obj.id) + ':' + state, providerOrder: String(obj.order.id), providerTransaction: String(obj.id),
    amount: obj.amount_cents, currency: obj.currency, state };
}

export async function refreshStripePayment(credentials: Extract<PaymentCredentials,{ provider: 'stripe' }>,
  providerOrder: string, transport = fetch): Promise<PaymentSignal> {
  const session = await providerRequest(transport,stripeOrigin + '/v1/checkout/sessions/' + encodeURIComponent(providerOrder),
    { headers: stripeHeaders(credentials) },stripeSession);
  if (session.id !== providerOrder || session.livemode !== (credentials.mode === 'live')) throw new PaymentProviderError('invalidResponse');
  return stripeSignal(session,session.id + ':' + session.status + ':' + session.payment_status);
}

const stripeRefund = z.object({ id: z.string().regex(/^re_[a-zA-Z0-9_]+$/).max(256), amount: minorUnits, currency,
  payment_intent: token, status: z.enum(['succeeded','pending','failed','canceled','requires_action']) });

function stripeRefundSignal(refund: z.infer<typeof stripeRefund>,transaction: string,amount: number,currencyCode: string): PaymentRefundSignal {
  if (refund.amount !== amount || refund.payment_intent !== transaction || refund.currency !== currencyCode) {
    throw new PaymentProviderError('invalidResponse');
  }
  const state = refund.status === 'succeeded' ? 'succeeded' : ['failed','canceled'].includes(refund.status) ? 'failed' : 'pending';
  return { providerRefund: refund.id, amount, state };
}

const paymobInquiry = z.object({ id: paymobId, amount_cents: minorUnits, currency, integration_id: paymobId, owner: paymobId,
  pending: z.boolean(),success: z.boolean(),error_occured: z.boolean(),is_live: z.boolean(),is_voided: z.boolean(),
  is_auth: z.boolean(),is_refund: z.boolean(),is_standalone_payment: z.boolean(),has_parent_transaction: z.boolean(),
  parent_transaction: z.union([paymobId,z.string().regex(/^\d+$/)]).nullish(),order: z.object({ id: paymobId }) });

async function paymobToken(credentials: Extract<PaymentCredentials,{ provider: 'paymob' }>,transport: typeof fetch) {
  const response = await providerRequest(transport,paymobOrigin + '/api/auth/tokens', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },body: JSON.stringify({ api_key: credentials.apiKey }),
  },z.object({ token: z.string().min(1).max(8192) }));
  return response.token;
}

function checkPaymobInquiry(credentials: Extract<PaymentCredentials,{ provider: 'paymob' }>,transaction: z.infer<typeof paymobInquiry>) {
  if (transaction.owner !== credentials.ownerId || transaction.integration_id !== credentials.integrationId ||
    transaction.is_live !== (credentials.mode === 'live')) throw new PaymentProviderError('invalidResponse');
}

async function paymobTransaction(credentials: Extract<PaymentCredentials,{ provider: 'paymob' }>,id: string,transport: typeof fetch) {
  const authToken = await paymobToken(credentials,transport);
  const response = await providerRequest(transport,paymobOrigin + '/api/acceptance/transactions/' + encodeURIComponent(id),
    { headers: { Authorization: 'Bearer ' + authToken } },paymobInquiry);
  checkPaymobInquiry(credentials,response);
  if (String(response.id) !== id) throw new PaymentProviderError('invalidResponse');
  return response;
}

export async function verifyPaymobPayment(credentials: Extract<PaymentCredentials,{ provider: 'paymob' }>,
  signal: PaymentSignal, transport = fetch) {
  if (!signal.providerTransaction) throw new PaymentProviderError('invalidResponse');
  const response = await paymobTransaction(credentials,signal.providerTransaction,transport);
  if (!response.success || response.pending || response.is_voided || response.error_occured || response.is_refund ||
    response.has_parent_transaction || response.is_auth || !response.is_standalone_payment || String(response.order.id) !== signal.providerOrder ||
    response.amount_cents !== signal.amount || response.currency !== signal.currency) throw new PaymentProviderError('invalidResponse');
}

export async function refreshPaymobPayment(credentials: Extract<PaymentCredentials,{ provider: 'paymob' }>,
  providerOrder: string, transport = fetch): Promise<PaymentSignal> {
  const authToken = await paymobToken(credentials,transport);
  const transaction = await providerRequest(transport,paymobOrigin + '/api/ecommerce/orders/transaction_inquiry', {
    method: 'POST',headers: { 'Content-Type': 'application/json' },body: JSON.stringify({ auth_token: authToken,order_id: providerOrder }),
  },paymobInquiry);
  checkPaymobInquiry(credentials,transaction);
  if (String(transaction.order.id) !== providerOrder || transaction.is_refund || transaction.has_parent_transaction ||
    transaction.is_auth || !transaction.is_standalone_payment) throw new PaymentProviderError('invalidResponse');
  const state = transaction.pending ? 'pending' : transaction.success && !transaction.is_voided && !transaction.error_occured ? 'paid' : 'failed';
  return { eventId: String(transaction.id) + ':' + state, providerOrder, providerTransaction: String(transaction.id),
    amount: transaction.amount_cents,currency: transaction.currency,state };
}

export async function refreshPaymentRefund(credentials: PaymentCredentials, providerRefund: string, transaction: string,
  amount: number, currencyCode: string, transport = fetch): Promise<PaymentRefundSignal> {
  if (credentials.provider === 'stripe') {
    const refund = await providerRequest(transport,stripeOrigin + '/v1/refunds/' + encodeURIComponent(providerRefund),
      { headers: stripeHeaders(credentials) },stripeRefund);
    if (refund.id !== providerRefund) throw new PaymentProviderError('invalidResponse');
    return stripeRefundSignal(refund,transaction,amount,currencyCode);
  }
  const refund = await paymobTransaction(credentials,providerRefund,transport);
  if (!refund.is_refund || !refund.has_parent_transaction ||
    String(refund.parent_transaction) !== transaction || refund.amount_cents !== amount || refund.currency !== currencyCode) {
    throw new PaymentProviderError('invalidResponse');
  }
  return { providerRefund,amount,state: refund.pending ? 'pending' : refund.success && !refund.error_occured ? 'succeeded' : 'failed' };
}

export async function requestPaymentRefund(credentials: PaymentCredentials, refundId: string, transaction: string,
  amount: number, currencyCode: string, transport = fetch): Promise<PaymentRefundSignal> {
  if (credentials.provider === 'stripe') {
    const refund = await providerRequest(transport,stripeOrigin + '/v1/refunds', {
      method: 'POST', headers: { ...stripeHeaders(credentials), 'Idempotency-Key': refundId },
      body: new URLSearchParams({ payment_intent: transaction, amount: String(amount), 'metadata[erp_refund]': refundId }),
    },stripeRefund);
    return stripeRefundSignal(refund,transaction,amount,currencyCode);
  }
  const refund = await providerRequest(transport,paymobOrigin + '/api/acceptance/void_refund/refund', {
    method: 'POST', headers: { Authorization: 'Token ' + credentials.secretKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ transaction_id: transaction, amount_cents: String(amount) }),
  },z.object({ id: paymobId, amount_cents: minorUnits, currency, pending: z.boolean(), success: z.boolean() }));
  if (refund.amount_cents !== amount || refund.currency !== currencyCode || String(refund.id) === transaction) {
    throw new PaymentProviderError('invalidResponse');
  }
  return { providerRefund: String(refund.id), amount, state: refund.pending ? 'pending' : refund.success ? 'succeeded' : 'failed' };
}
