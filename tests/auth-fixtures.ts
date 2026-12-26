import { randomBytes, randomUUID } from 'node:crypto';
import { expect, type APIRequestContext, type Page } from '@playwright/test';
import { organizationStore, PrismaClient, type AuthRealm } from '../packages/database/dist/index.js';
import { provisionIdentity } from '../apps/api/dist/auth/accounts.js';
import { openCapture } from '../apps/api/dist/auth/crypto.js';
import { apiOrigin, browserOrigin } from './verification-origins';

export { apiOrigin, browserOrigin };
export const password = randomBytes(24).toString('base64url');

const url = new URL(process.env.DATABASE_URL ?? 'postgresql://127.0.0.1:55432/erp');
if (url.searchParams.get('schema') !== 'erp_auth_verify' || !process.env.AUTH_SECRET) {
  throw new Error('Run Playwright through pnpm test:e2e or pnpm test:infra.');
}
export const database = new PrismaClient({ datasourceUrl: url.href, log: [] });
const secret = process.env.AUTH_SECRET;

export async function fixture(realm: AuthRealm) {
  const email = randomUUID() + '@example.invalid';
  await provisionIdentity(database, secret, realm, email, password);
  return email;
}

export async function capturedToken(realm: AuthRealm, email: string, kind: 'reset' | 'verify') {
  const item = await database.authMailCapture.findFirstOrThrow({
    where: { challenge: { kind, usedAt: null, identity: { realm, email } } },
    orderBy: { createdAt: 'desc' },
  });
  return openCapture(secret, item.challengeHash, item.envelope);
}

export function post(request: APIRequestContext, realm: AuthRealm, action: string, data: object = {}, extra: Record<string, string> = {}) {
  return request.post(apiOrigin + '/api/v1/auth/' + realm + '/' + action, {
    data, headers: { Origin: browserOrigin[realm], ...extra },
  });
}

export async function verifiedFixture(request: APIRequestContext, realm: AuthRealm) {
  const email = await fixture(realm);
  const token = await capturedToken(realm, email, 'verify');
  expect((await post(request, realm, 'verify-email', { token })).status()).toBe(204);
  return email;
}

export async function organizationFixture(email: string, input: Parameters<ReturnType<typeof organizationStore>['onboard']>[0]) {
  const identity = await database.authIdentity.findUniqueOrThrow({
    where: { realm_email: { realm: 'company', email } }, select: { id: true },
  });
  return organizationStore(database, identity.id).onboard(input, email);
}

export async function loginPage(page: Page, realm: AuthRealm, email: string, secret = password) {
  await page.goto(browserOrigin[realm]);
  await page.getByRole('textbox', { name: /البريد الإلكتروني|Email address/ }).fill(email);
  await page.locator('input[name=password]').fill(secret);
  await page.getByRole('button', { name: /^(تسجيل الدخول|Sign in)$/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: realm === 'platform' ? /إدارة المنصة|Platform administration/ : /مساحة الشركة|Company workspace/ })).toBeVisible();
}
