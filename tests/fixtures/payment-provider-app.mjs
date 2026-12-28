import { createApp } from '../../apps/api/dist/app.js';
import { createDependencies } from '../../apps/api/dist/dependencies.js';
import { parseEnv } from '../../apps/api/dist/env.js';

const billing = process.argv.includes('--billing');
const env = parseEnv({ ...process.env,PAYMENT_PUBLIC_API_ORIGIN: 'https://verify.example.invalid',PAYMENT_LIVE_ENABLED: 'true',
  ...(process.env.ERP_VERIFY_API_DATABASE_URL && { DATABASE_URL: process.env.ERP_VERIFY_API_DATABASE_URL }),
  ...(billing && { PLATFORM_BILLING_STRIPE_KEY: 'sk_live_BillingFixture',PLATFORM_BILLING_WEBHOOK_SECRET: 'whsec_BillingFixture',
    PLATFORM_BILLING_REFUNDS_ENABLED: 'true' }) });
const deps = createDependencies(env);
let session = {};
let paymentRequests = 0;
let providerRefunds = 0;
let lastRefund = {};
const billingRefunds = new Map();
const refundSubmissions = new Map();

async function transport(url,config) {
  const endpoint = new URL(String(url));
  if (endpoint.origin !== 'https://api.stripe.com') throw new Error('Unexpected fixture origin');
  if (endpoint.pathname === '/v1/checkout/sessions') {
    ++paymentRequests;
    const body = config.body;
    const reference = (billing ? 'cs_live_billing_' + body.get('client_reference_id').replaceAll('-','') : 'cs_live_fixture') +
      (paymentRequests === 1 ? '' : '_' + paymentRequests);
    session = { id: reference, mode: 'payment',livemode: true,amount_total: Number(body.get('line_items[0][price_data][unit_amount]')),
      currency: 'egp',client_reference_id: body.get('client_reference_id'),payment_intent: null,url: 'https://checkout.stripe.com/c/pay/' + reference,
      payment_status: 'unpaid',status: 'open' };
    return Response.json(session);
  }
  if (endpoint.pathname === '/v1/refunds') {
    if (billing) {
      const idempotencyKey = config.headers['Idempotency-Key'];
      if (!idempotencyKey) throw new Error('Expected refund idempotency key');
      if (!refundSubmissions.has(idempotencyKey)) {
        ++providerRefunds;
        const refund = { id: 're_init' + idempotencyKey.replaceAll('-',''),amount: Number(config.body.get('amount')),
          currency: 'egp',payment_intent: config.body.get('payment_intent'),status: 'pending' };
        refundSubmissions.set(idempotencyKey,refund);
        billingRefunds.set('/v1/refunds/' + refund.id,{ ...refund,status: 'succeeded' });
      }
      return Response.json(refundSubmissions.get(idempotencyKey));
    }
    ++providerRefunds;
    const body = config.body;
    lastRefund = { id: 're_fixture' + providerRefunds,amount: Number(body.get('amount')),currency: 'egp',
      payment_intent: body.get('payment_intent'),status: providerRefunds === 1 ? 'pending' : 'succeeded' };
    return Response.json(lastRefund);
  }
  if (endpoint.pathname === '/v1/refunds/re_fixture1') return Response.json({ ...lastRefund,status: 'succeeded' });
  const billingRefund = billingRefunds.get(endpoint.pathname);
  if (billingRefund && config.method !== 'POST') return Response.json(billingRefund);
  throw new Error('Unexpected fixture request');
}

const endpoint = new URL(env.DATABASE_URL);
if (endpoint.hostname !== '127.0.0.1' || endpoint.port !== '55432' || endpoint.searchParams.get('schema') !== 'erp_auth_verify') {
  throw new Error('Payment fixture requires the isolated ERP verification schema.');
}
const app = await createApp(env,deps.probe,deps,deps.auth,transport);
await app.listen(0,'127.0.0.1');
process.send({ origin: await app.getUrl() });
process.on('message',async (command) => {
  if (billing && command?.refunds) {
    for (const refund of command.refunds) billingRefunds.set('/v1/refunds/' + refund.id,refund);
    process.send('refunds-ready');
  }
  if (command === 'state') process.send({ session,paymentRequests,providerRefunds });
  if (command === 'close') {
    await app.close();
    process.disconnect();
  }
});
