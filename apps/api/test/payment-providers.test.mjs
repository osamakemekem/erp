import { createHmac } from 'node:crypto';
import { expect, jest, test } from '@jest/globals';
import { openPaymentCheckout, paymentCallback, paymentCredentials, refreshPaymentRefund, refreshStripePayment,
  requestPaymentRefund, verifyPaymobPayment } from '../dist/organizations/payment-providers.js';

const id = '8d9afcd4-ccac-4bcc-beaf-44cd57cc1dbf';
const stripe = { provider: 'stripe', mode: 'test', secretKey: 'sk_test_Fixture', webhookSecret: 'whsec_Fixture' };
const paymob = { provider: 'paymob', mode: 'test', secretKey: 'sk_test_Fixture', publicKey: 'pk_test_Fixture',
  apiKey: 'fixture-only-paymob-api-key',webhookSecret: 'fixture-only-paymob-signing-key', integrationId: 85, ownerId: 37 };
const checkout = { id, amount: 12500, currency: 'EGP', description: 'Invoice INV-1',
  successUrl: 'https://erp.example.invalid/workspace', cancelUrl: 'https://erp.example.invalid/workspace',
  notificationUrl: 'https://api.example.invalid/payment-webhooks/test',
  customer: { firstName: 'Test', lastName: 'Customer', email: 'customer@example.invalid', phone: '+201000000000' } };
const session = { id: 'cs_test_fixture', livemode: false, mode: 'payment', amount_total: checkout.amount,
  currency: 'egp', client_reference_id: id, payment_intent: null, url: 'https://checkout.stripe.com/c/pay/cs_test_fixture',
  payment_status: 'unpaid', status: 'open' };

test('Stripe checkout uses the ERP amount, mode and idempotency key and checks the returned session', async () => {
  const transport = jest.fn(async () => Response.json(session));
  await expect(openPaymentCheckout(stripe,checkout,transport)).resolves.toEqual({ providerOrder: session.id, url: session.url });
  const [url,request] = transport.mock.calls[0];
  expect(url).toBe('https://api.stripe.com/v1/checkout/sessions');
  expect(request.headers['Idempotency-Key']).toBe(id);
  expect(request.redirect).toBe('error');
  expect(request.body.get('line_items[0][price_data][unit_amount]')).toBe('12500');
  expect(request.body.get('adaptive_pricing[enabled]')).toBe('false');
  await expect(openPaymentCheckout(stripe,checkout,async () => Response.json({ ...session, amount_total: 12501 }))).rejects.toMatchObject({ category: 'invalidResponse' });
  await expect(openPaymentCheckout(stripe,checkout,async () => Response.json({ ...session, url: 'https://wrong.example.invalid' }))).rejects.toMatchObject({ category: 'invalidResponse' });
  expect(paymentCredentials.safeParse({ ...stripe, mode: 'live' }).success).toBe(false);
});

test('Stripe verifies the raw callback and timestamp, and inquiry returns the same payment details', async () => {
  const time = '1797220800';
  const paid = { ...session, payment_status: 'paid', status: 'complete', payment_intent: 'pi_fixture' };
  const body = Buffer.from(JSON.stringify({ id: 'evt_fixture', livemode: false, type: 'checkout.session.completed', data: { object: paid } }));
  const valid = createHmac('sha256',stripe.webhookSecret).update(time + '.').update(body).digest('hex');
  const header = 'other=unknown,v1=' + '0'.repeat(64) + ',t=' + time + ',v1=' + valid;
  const now = Number(time) * 1000;
  expect(paymentCallback(stripe,body,header,now)).toMatchObject({ eventId: 'evt_fixture', providerOrder: session.id,
    providerTransaction: 'pi_fixture', amount: 12500, currency: 'EGP', state: 'paid' });
  expect(() => paymentCallback(stripe,body,header,now + 301000)).toThrow('rejected');
  expect(() => paymentCallback(stripe,Buffer.concat([body,Buffer.from(' ')]),header,now)).toThrow('rejected');
  await expect(refreshStripePayment(stripe,session.id,async () => Response.json(paid))).resolves.toMatchObject({ state: 'paid' });
});

test('Paymob hosted checkout correlates the intention order and accepts only the signed merchant transaction', async () => {
  const transport = jest.fn(async () => Response.json({ intention_order_id: 17, client_secret: 'csk_test_Fixture', special_reference: id }));
  const result = await openPaymentCheckout(paymob,checkout,transport);
  expect(result.providerOrder).toBe('17');
  expect(result.url).toBe('https://accept.paymob.com/unifiedcheckout/?publicKey=pk_test_Fixture&clientSecret=csk_test_Fixture');
  expect(JSON.parse(transport.mock.calls[0][1].body)).toMatchObject({ amount: 12500, currency: 'EGP', payment_methods: [85], special_reference: id });

  const obj = { amount_cents: 12500, created_at: '2026-12-14T08:00:00+02:00', currency: 'EGP', error_occured: false,
    has_parent_transaction: false, id: 105, integration_id: 85, is_3d_secure: true, is_auth: false, is_capture: false,
    is_refunded: false, is_standalone_payment: true, is_voided: false, order: { id: 17 }, owner: 37, pending: false,
    source_data: { pan: '2346', sub_type: 'MasterCard', type: 'card' }, success: true };
  const body = (value) => Buffer.from(JSON.stringify({ type: 'TRANSACTION', obj: value }));
  const sequence = '125002026-12-14T08:00:00+02:00EGPfalsefalse10585truefalsefalsefalsetruefalse1737false2346MasterCardcardtrue';
  const signature = createHmac('sha512',paymob.webhookSecret).update(sequence).digest('hex');
  const received = paymentCallback(paymob,body(obj),signature);
  expect(received).toEqual({ eventId: '105:paid', providerOrder: '17', providerTransaction: '105', amount: 12500, currency: 'EGP', state: 'paid' });
  expect(() => paymentCallback(paymob,body({ ...obj, order: { id: 18 } }),signature)).toThrow('rejected');
  expect(() => paymentCallback({ ...paymob, integrationId: 86 },body(obj),signature)).toThrow('rejected');
});

test('refunds retain the provider reference and reject unexpected amounts or transaction responses', async () => {
  const stripeTransport = jest.fn(async () => Response.json({ id: 're_fixture', amount: 2000, currency: 'egp', payment_intent: 'pi_fixture', status: 'pending' }));
  await expect(requestPaymentRefund(stripe,id,'pi_fixture',2000,'EGP',stripeTransport)).resolves.toEqual({ providerRefund: 're_fixture', amount: 2000, state: 'pending' });
  expect(stripeTransport.mock.calls[0][1].headers['Idempotency-Key']).toBe(id);
  await expect(requestPaymentRefund(stripe,id,'pi_wrong',2000,'EGP',stripeTransport)).rejects.toMatchObject({ category: 'invalidResponse' });
  const paymobTransport = jest.fn(async () => Response.json({ id: 109, amount_cents: 2000, currency: 'EGP', pending: false, success: true }));
  await expect(requestPaymentRefund(paymob,id,'105',2000,'EGP',paymobTransport)).resolves.toEqual({ providerRefund: '109', amount: 2000, state: 'succeeded' });
  expect(JSON.parse(paymobTransport.mock.calls[0][1].body)).toEqual({ transaction_id: '105', amount_cents: '2000' });
});

test('Paymob authenticated inquiry binds the captured payment and refund to the configured mode, merchant and parent', async () => {
  const payment = { id: 105,amount_cents: 12500,currency: 'EGP',integration_id: 85,owner: 37,pending: false,success: true,
    error_occured: false,is_live: false,is_voided: false,is_auth: false,is_refund: false,is_standalone_payment: true,
    has_parent_transaction: false,parent_transaction: null,order: { id: 17 } };
  const transport = (response) => jest.fn(async (url) => Response.json(url.endsWith('/api/auth/tokens') ? { token: 'fixture-auth-token' } : response));
  const signal = { eventId: '105:paid',providerOrder: '17',providerTransaction: '105',state: 'paid',amount: 12500,currency: 'EGP' };
  await expect(verifyPaymobPayment(paymob,signal,transport(payment))).resolves.toBeUndefined();
  await expect(verifyPaymobPayment(paymob,signal,transport({ ...payment,is_live: true }))).rejects.toMatchObject({ category: 'invalidResponse' });
  await expect(verifyPaymobPayment(paymob,signal,transport({ ...payment,owner: 38 }))).rejects.toMatchObject({ category: 'invalidResponse' });
  const refund = { ...payment,id: 109,amount_cents: 2000,is_refund: true,has_parent_transaction: true,parent_transaction: '105' };
  await expect(refreshPaymentRefund(paymob,'109','105',2000,'EGP',transport(refund))).resolves.toEqual({ providerRefund: '109',amount: 2000,state: 'succeeded' });
  await expect(refreshPaymentRefund(paymob,'109','106',2000,'EGP',transport(refund))).rejects.toMatchObject({ category: 'invalidResponse' });
});
