import { randomBytes, randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { openCapture } from '../apps/api/dist/auth/crypto.js';
import { apiOrigin, browserOrigin, database, loginPage, password, post, verifiedFixture } from './auth-fixtures';

test.afterAll(async () => database.$disconnect());

test('owners can invite members and read-only invitees see only their allowed actions', async ({ page, request, browser }) => {
  const adminEmail = await verifiedFixture(request, 'company');
  expect((await post(request, 'company', 'login', { email: adminEmail, password })).status()).toBe(204);
  const origin = browserOrigin.company;
  const setup = await request.post(apiOrigin + '/api/v1/workspace/onboarding', {
    headers: { Origin: origin },
    data: {
      idempotencyKey: randomUUID(), tenantName: 'Meridian group',
      company: { name: 'Meridian wholesale', code: 'MWH', baseCurrency: 'EGP', timeZone: 'Africa/Cairo', fiscalStartMonth: 1 },
      branch: { name: 'Stock center', code: 'MAIN' },
    },
  });
  expect(setup.status()).toBe(201);
  const { tenantId } = await setup.json();
  await loginPage(page, 'company', adminEmail);
  await page.getByRole('button', { name: 'تبديل اللغة' }).click();
  await page.getByRole('link', { name: 'Team and permissions' }).click();
  const invitee = randomUUID() + '@example.invalid';
  await page.getByLabel('Invitee email').fill(invitee);
  await page.getByLabel('Role', { exact: true }).selectOption({ label: 'Read-only' });
  await page.getByLabel('Grant scope').selectOption({ label: 'Meridian wholesale / Stock center' });
  await page.getByRole('button', { name: 'Create invitation' }).click();
  await expect(page.getByRole('cell', { name: invitee, exact: true })).toBeVisible();

  const invite = await database.orgInvitation.findFirstOrThrow({ where: { tenantId, email: invitee } });
  const token = openCapture(process.env.AUTH_SECRET!, invite.hash, invite.capture);
  const newPassword = randomBytes(24).toString('base64url');
  const other = await browser.newPage();
  try {
    await other.goto(origin + '/accept-invitation#token=' + token);
    await other.getByRole('button', { name: 'تبديل اللغة' }).click();
    await other.getByLabel('Password for a new account').fill(newPassword);
    await other.getByRole('button', { name: 'Accept invitation' }).click();
    await expect(other.getByRole('status')).toContainText('Invitation accepted.');
    await loginPage(other, 'company', invitee, newPassword);
    await other.getByRole('combobox', { name: 'Organization', exact: true }).selectOption({ label: 'Meridian group' });
    await expect(other.getByRole('combobox', { name: 'Company', exact: true }).locator('option:checked')).toHaveText('Meridian wholesale');
    await expect(other.getByRole('link', { name: 'Team and permissions' })).toHaveCount(0);
    await other.getByRole('button', { name: 'Search navigation' }).click();
    const navigation = other.getByRole('dialog');
    await navigation.getByRole('searchbox').fill('Team');
    await expect(navigation.getByRole('link', { name: 'Team and permissions' })).toHaveCount(0);
    await navigation.getByRole('searchbox').fill('Branches');
    await expect(navigation.getByRole('link', { name: 'Branches', exact: true })).toHaveCount(1);
    await other.keyboard.press('Escape');
    await expect(navigation).not.toBeVisible();
    await expect(other.getByText('Add company', { exact: true })).toHaveCount(0);
    await expect(other.getByRole('button', { name: 'Export company data' })).toHaveCount(0);
    await other.getByRole('link', { name: 'Branches', exact: true }).first().click();
    await expect(other.getByRole('cell', { name: 'Stock center', exact: true })).toBeVisible();
    await expect(other.getByRole('button', { name: 'Create branch' })).toHaveCount(0);
  } finally {
    await other.close();
  }
});
