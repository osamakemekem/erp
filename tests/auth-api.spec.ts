import { randomUUID } from 'node:crypto';
import { expect, test, type APIRequestContext, type APIResponse } from '@playwright/test';
import { apiOrigin, browserOrigin, capturedToken, database, fixture, password, post, verifiedFixture } from './auth-fixtures';

function cookie(response: APIResponse, name: string) {
  const match = response.headersArray().find(({ name: key, value }) => key.toLowerCase() === 'set-cookie' && value.startsWith(name + '='));
  if (!match) throw new Error('Expected authentication cookie.');
  expect(/HttpOnly/i.test(match.value)).toBe(true);
  expect(/SameSite=Strict/i.test(match.value)).toBe(true);
  return match.value.split(';')[0];
}

function session(request: APIRequestContext, cookie: string, realm = 'company') {
  return request.get(apiOrigin + '/api/v1/auth/' + realm + '/session', { headers: { Cookie: cookie } });
}

test.afterAll(async () => database.$disconnect());

test('requires verified email, realm and allowed browser origin', async ({ request }) => {
  const email = await fixture('company');
  expect((await session(request, '')).status()).toBe(401);
  const payload = { email, password };
  const missing = await request.post(apiOrigin + '/api/v1/auth/company/login', { data: payload });
  expect(missing.status()).toBe(403);
  expect((await post(request, 'company', 'login', payload, { Origin: browserOrigin.platform })).status()).toBe(403);
  expect((await post(request, 'company', 'login', payload)).status()).toBe(401);

  const token = await capturedToken('company', email, 'verify');
  expect((await post(request, 'platform', 'verify-email', { token })).status()).toBe(400);
  expect((await post(request, 'company', 'verify-email', { token })).status()).toBe(204);
  expect((await post(request, 'company', 'verify-email', { token })).status()).toBe(400);
  expect((await post(request, 'platform', 'login', payload)).status()).toBe(401);
  const signedIn = await post(request, 'company', 'login', payload);
  expect(signedIn.status()).toBe(204);
  expect(signedIn.headers()['cache-control']).toBe('no-store');
  const access = cookie(signedIn, 'company_access');
  const account = await session(request, access);
  expect(account.status()).toBe(200);
  expect(await account.json()).toEqual({ realm: 'company', email });
  const crossRealm = access.replace('company_access', 'platform_access');
  expect((await session(request, crossRealm, 'platform')).status()).toBe(401);
  const foreignOrigin = await request.get(apiOrigin + '/api/v1/auth/company/session', {
    headers: { Cookie: access, Origin: browserOrigin.platform },
  });
  expect(foreignOrigin.status()).toBe(403);
});

test('rotates a session and rejects an expired or revoked session', async ({ request }) => {
  const email = await verifiedFixture(request, 'company');
  const login = await post(request, 'company', 'login', { email, password });
  const oldRefresh = cookie(login, 'company_refresh');
  const refreshed = await post(request, 'company', 'refresh', {}, { Cookie: oldRefresh });
  expect(refreshed.status()).toBe(204);
  const nextRefresh = cookie(refreshed, 'company_refresh');
  const access = cookie(refreshed, 'company_access');
  expect(nextRefresh === oldRefresh).toBe(false);
  expect((await session(request, access)).status()).toBe(200);
  expect((await post(request, 'company', 'logout', {}, { Cookie: nextRefresh })).status()).toBe(204);
  expect((await post(request, 'company', 'refresh', {}, { Cookie: nextRefresh })).status()).toBe(401);
  expect((await session(request, access)).status()).toBe(401);

  const second = await post(request, 'company', 'login', { email, password });
  const expiredRefresh = cookie(second, 'company_refresh');
  const expiredAccess = cookie(second, 'company_access');
  await database.authSession.updateMany({
    where: { identity: { realm: 'company', email }, revokedAt: null },
    data: { expiresAt: new Date(Date.now() - 1000) },
  });
  expect((await post(request, 'company', 'refresh', {}, { Cookie: expiredRefresh })).status()).toBe(401);
  expect((await session(request, expiredAccess)).status()).toBe(401);
});

test('concurrent refresh reuse revokes the session family', async ({ request }) => {
  const email = await verifiedFixture(request, 'company');
  const login = await post(request, 'company', 'login', { email, password });
  const initial = cookie(login, 'company_refresh');
  const results = await Promise.all([
    post(request, 'company', 'refresh', {}, { Cookie: initial }),
    post(request, 'company', 'refresh', {}, { Cookie: initial }),
  ]);
  expect(results.map((item) => item.status()).sort()).toEqual([204, 401]);
  const winner = results.find((item) => item.status() === 204)!;
  const rotated = cookie(winner, 'company_refresh');
  expect((await post(request, 'company', 'refresh', {}, { Cookie: rotated })).status()).toBe(401);
  expect((await session(request, cookie(winner, 'company_access'))).status()).toBe(401);
});

test('rate limits repeated failed sign-in attempts and keeps recovery responses generic', async ({ request }) => {
  const email = await verifiedFixture(request, 'company');
  const unknown = randomUUID() + '@example.invalid';
  const existing = await post(request, 'company', 'request-reset', { email });
  const missing = await post(request, 'company', 'request-reset', { email: unknown });
  expect([existing.status(), missing.status()]).toEqual([204, 204]);
  expect(await existing.text()).toBe('');
  expect(await missing.text()).toBe('');

  for (let attempt = 0; attempt < 8; attempt++) {
    expect((await post(request, 'company', 'login', { email, password: 'incorrect test password' })).status()).toBe(401);
  }
  const limited = await post(request, 'company', 'login', { email, password });
  expect(limited.status()).toBe(429);
  expect((await limited.json()).error.code).toBe('HTTP_429');
});

test('logout everywhere revokes other issued sessions', async ({ request }) => {
  const email = await verifiedFixture(request, 'platform');
  const first = await post(request, 'platform', 'login', { email, password });
  const second = await post(request, 'platform', 'login', { email, password });
  const access = cookie(first, 'platform_access');
  const otherAccess = cookie(second, 'platform_access');
  const otherRefresh = cookie(second, 'platform_refresh');
  expect((await post(request, 'platform', 'logout-all', {}, { Cookie: access })).status()).toBe(204);
  expect((await session(request, otherAccess, 'platform')).status()).toBe(401);
  expect((await post(request, 'platform', 'refresh', {}, { Cookie: otherRefresh })).status()).toBe(401);
});
