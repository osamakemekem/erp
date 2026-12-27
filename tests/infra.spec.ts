import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { expect, test } from '@playwright/test';
import { apiOrigin, configuredOrigin } from '../packages/ui/src/hosting.mjs';

test('hosted frontends require an explicit HTTPS API origin and keep the local ERP fallback', () => {
  expect(apiOrigin({})).toBe('http://127.0.0.1:3401');
  expect(apiOrigin({ API_PORT: '3411' })).toBe('http://127.0.0.1:3411');
  expect(apiOrigin({ VERCEL: '1', ERP_API_ORIGIN: 'https://api.example.invalid/' })).toBe('https://api.example.invalid');
  expect(() => apiOrigin({ VERCEL: '1' })).toThrow('Missing ERP_API_ORIGIN');
  for (const origin of ['https://127.0.0.1:3401', 'http://api.example.invalid', 'https://api.example.invalid/api/v1',
    'https://user:secret@api.example.invalid']) {
    expect(() => apiOrigin({ VERCEL: '1', ERP_API_ORIGIN: origin })).toThrow('Invalid origin in ERP_API_ORIGIN');
  }
  expect(() => configuredOrigin('ERP_WORKSPACE_ORIGIN', 'http://127.0.0.1:3400', { VERCEL: '1' }))
    .toThrow('Missing ERP_WORKSPACE_ORIGIN');
});

test('API readiness checks the isolated PostgreSQL and Redis instances', async ({ request }) => {
  const endpoint = '/api/v1/health';
  const live = await request.get(endpoint);
  expect(live.status()).toBe(200);
  await expect.poll(async () => {
    const response = await request.get(endpoint + '/ready');
    return { code: response.status(), payload: await response.json() };
  }).toEqual({ code: 200, payload: { status: 'ok', checks: { postgres: 'ok', redis: 'ok' } } });
});

test('readiness stays bounded through dependency outages and recovers without restarting', async () => {
  await promisify(execFile)(process.execPath, ['tests/fixtures/dependency-readiness.mjs'], { timeout: 30_000 });
});

test('hosted readiness accepts the restricted login and rejects the fixture administrator', async () => {
  test.skip(!process.env.ERP_VERIFY_API_DATABASE_URL, 'Requires the isolated restricted-role fixture');
  const { stdout } = await promisify(execFile)(process.execPath, ['tests/fixtures/hosted-readiness.mjs']);
  expect(JSON.parse(stdout)).toEqual([
    { status: 'ok', checks: { postgres: 'ok', redis: 'ok' } },
    { status: 'unavailable', checks: { postgres: 'unavailable', redis: 'ok' } },
  ]);
});
