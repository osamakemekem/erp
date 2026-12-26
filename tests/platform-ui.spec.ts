import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { apiOrigin, browserOrigin, database, loginPage, password, post, verifiedFixture } from './auth-fixtures';

test.afterAll(async () => database.$disconnect());

test('platform operator finds a subscriber, controls access and manages support', async ({ page, request }) => {
  const companyEmail = await verifiedFixture(request, 'company');
  expect((await post(request, 'company', 'login', { email: companyEmail, password })).status()).toBe(204);
  const name = 'Browser subscriber ' + randomUUID().slice(0, 8);
  const created = await request.post(apiOrigin + '/api/v1/workspace/onboarding', {
    headers: { Origin: browserOrigin.company },
    data: {
      idempotencyKey: randomUUID(), tenantName: name,
      company: { name: 'Browser test company', code: 'UI', baseCurrency: 'EGP', timeZone: 'Africa/Cairo', fiscalStartMonth: 1 },
      branch: { name: 'Main warehouse', code: 'MAIN' },
    },
  });
  expect(created.status()).toBe(201);
  await loginPage(page, 'platform', await verifiedFixture(request, 'platform'));
  await page.getByRole('button', { name: 'تبديل اللغة' }).click();
  await page.getByLabel('Find organizations').fill(name);
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await page.getByRole('button', { name, exact: true }).click();
  page.once('dialog', (dialog) => void dialog.accept());
  await page.getByRole('button', { name: 'Suspend access' }).click();
  await expect(page.getByRole('cell', { name: 'Suspended', exact: true })).toBeVisible();
  page.once('dialog', (dialog) => void dialog.accept());
  await page.getByRole('button', { name: 'Restore access' }).click();
  await expect(page.getByRole('cell', { name: 'Active', exact: true })).toBeVisible();

  await page.getByRole('link', { name: 'Support', exact: true }).first().click();
  const subject = 'Browser support case ' + randomUUID().slice(0, 8);
  await page.getByLabel('Subject', { exact: true }).fill(subject);
  await page.getByLabel('Support notes', { exact: true }).fill('Internal verification case');
  await page.getByRole('button', { name: 'Create case' }).click();
  const ticket = page.getByRole('row').filter({ has: page.getByText(subject, { exact: true }) });
  await expect(ticket).toBeVisible();
  await ticket.getByRole('button', { name: 'In progress' }).click();
  await expect(ticket.getByRole('cell', { name: 'In progress', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'System and audit', exact: true }).first().click();
  await expect(page.getByText('PostgreSQL · Available / Redis · Available')).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Support status changed', exact: true }).first()).toBeVisible();
  const unauthorized = await request.get(apiOrigin + '/api/v1/platform/backups');
  expect(unauthorized.status()).toBe(401);
  await page.getByRole('link', { name: 'Backup and recovery', exact: true }).click();
  await expect(page.getByRole('table', { name: 'Backup history' })).toBeVisible();
});
