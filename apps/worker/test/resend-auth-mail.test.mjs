import assert from 'node:assert/strict';
import test from 'node:test';
import { resendAuthMail } from '../dist/resend-auth-mail.js';
import { authMailSettings } from '../dist/auth-mail-schedule.js';

const settings = { apiKey: 're_fixture', from: 'erp@example.invalid' };
const message = {
  id: '0d792814-2333-410c-900d-90fa29206e71',
  recipient: 'member@example.invalid',
  realm: 'company',
  kind: 'invitation',
  link: 'https://company.example.invalid/accept-invitation#token=fixture',
  deadline: new Date(Date.now() + 60_000),
};

test('Resend sends the invitation link with the stable delivery ID after an ambiguous response', async () => {
  const requests = [];
  const transport = resendAuthMail(settings, async (url, request) => {
    requests.push({ url, request });
    if (requests.length === 1) throw new Error('Synthetic connection loss');
    return Response.json({ id: 'provider-fixture' }, { status: 200 });
  });
  assert.equal(await transport(message), 'retry');
  assert.equal(await transport(message), 'accepted');
  assert.equal(requests.length, 2);
  const [{ url, request }, repeated] = requests;
  assert.equal(url, 'https://api.resend.com/emails');
  assert.equal(request.method, 'POST');
  assert.equal(request.redirect, 'error');
  assert.equal(request.headers['Idempotency-Key'], 'auth-mail/' + message.id);
  assert.deepEqual(repeated.request.headers, request.headers);
  assert.equal(repeated.request.body, request.body);
  const payload = JSON.parse(request.body);
  assert.deepEqual(payload.to, [message.recipient]);
  assert.equal(payload.subject, 'Join an OR ERP workspace');
  assert.ok(payload.text.includes(message.link));
  assert.ok(request.signal instanceof AbortSignal);
});

test('Resend differentiates concurrent retries, invalid replays, and transient errors', async () => {
  for (const [status, response, outcome] of [
    [409, { name: 'concurrent_idempotent_requests' }, 'retry'],
    [409, { name: 'invalid_idempotent_request' }, 'failed'],
    [429, {}, 'retry'],
    [503, {}, 'retry'],
    [403, {}, 'failed'],
    [200, {}, 'retry'],
  ]) {
    const transport = resendAuthMail(settings, async () => Response.json(response, { status }));
    assert.equal(await transport(message), outcome);
  }
});

test('Resend never starts a request after the worker deadline', async () => {
  const transport = resendAuthMail(settings, async () => assert.fail('Provider must not be called'));
  assert.equal(await transport({ ...message, deadline: new Date(0) }), 'retry');
});

test('identity mail is opt-in and the production configuration fails closed', () => {
  const env = {
    NODE_ENV: 'production',
    ERP_AUTH_MAIL_DATABASE_URL: 'postgresql://mail_worker@database.example.invalid/erp',
    ERP_AUTH_MAIL_KEY: Buffer.alloc(32, 1).toString('base64url'),
    ERP_AUTH_MAIL_RESEND_KEY: 're_fixture',
    ERP_AUTH_MAIL_FROM: 'erp@example.invalid',
    ERP_WORKSPACE_ORIGIN: 'https://company.example.invalid',
    ERP_PLATFORM_ORIGIN: 'https://platform.example.invalid',
  };
  assert.equal(authMailSettings(env), undefined);
  const enabled = { ...env, ERP_AUTH_MAIL_PROVIDER: 'resend' };
  const config = authMailSettings(enabled);
  assert.equal(config.mailKey.length, 32);
  assert.deepEqual(config.origins, { company: env.ERP_WORKSPACE_ORIGIN, platform: env.ERP_PLATFORM_ORIGIN });
  for (const patch of [
    { NODE_ENV: 'development' },
    { ERP_AUTH_MAIL_PROVIDER: 'unknown' },
    { ERP_AUTH_MAIL_DATABASE_URL: undefined },
    { ERP_AUTH_MAIL_KEY: 'malformed_secret_fixture' },
    { ERP_PLATFORM_ORIGIN: 'http://127.0.0.1:3402' },
  ]) {
    assert.throws(() => authMailSettings({ ...enabled, ...patch }), /^Error: Invalid identity mail configuration:/);
  }
  assert.throws(() => authMailSettings({ ...enabled, ERP_PLATFORM_ORIGIN: env.ERP_WORKSPACE_ORIGIN }),
    /requires distinct realm hostnames/);
});
