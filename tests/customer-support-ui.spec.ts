import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { useChallenge } from '../apps/api/dist/auth/accounts.js';
import { capturedToken, database, fixture, loginPage, organizationFixture } from './auth-fixtures';

test.afterAll(async () => database.$disconnect());

test('customer submits a support case and sees an operator status change', async ({ page, browser }) => {
  const customer = await fixture('company');
  const operator = await fixture('platform');
  await useChallenge(database, 'company', { kind: 'verify', token: await capturedToken('company', customer, 'verify') });
  await useChallenge(database, 'platform', { kind: 'verify', token: await capturedToken('platform', operator, 'verify') });
  await organizationFixture(customer, {
    idempotencyKey: randomUUID(), tenantName: 'Support browser fixture',
    company: { name: 'Riyadh support', code: 'SUPPORT', baseCurrency: 'SAR', timeZone: 'Asia/Riyadh', fiscalStartMonth: 1 },
    branch: { name: 'Main', code: 'MAIN' },
  });
  await loginPage(page, 'company', customer);
  await page.getByRole('link', { name: 'الدعم', exact: true }).click();
  await expect(page.getByRole('form', { name: 'طلب دعم جديد' })).toBeVisible();
  await page.getByRole('button', { name: 'تبديل اللغة' }).click();
  await page.getByRole('link', { name: 'Setup checklist', exact: true }).click();
  await page.getByText('Opening stock · Awaiting review', { exact: true }).click();
  const stockReview = page.getByRole('form', { name: 'Opening stock', exact: true });
  await stockReview.getByLabel('Review reference (optional)').fill('Synthetic stock review');
  await stockReview.getByRole('button', { name: 'Mark reviewed' }).click();
  await expect(stockReview.getByRole('status')).toHaveText('Review status saved.');
  await page.reload();
  await page.getByText('Opening stock · Reviewed', { exact: true }).click();
  await expect(stockReview.getByText('Synthetic stock review', { exact: true })).toBeVisible();
  await stockReview.getByRole('button', { name: 'Reopen review' }).click();
  await expect(page.getByText('Opening stock · Awaiting review', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Support', exact: true }).click();
  const form = page.getByRole('form', { name: 'New support case' });
  const subject = 'Workbook review ' + randomUUID().slice(0, 8);
  await form.getByLabel('Subject').fill(subject);
  await form.getByLabel('Message').fill('Synthetic request about opening balances');
  await form.getByRole('button', { name: 'Submit support case' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Support case submitted.' })).toBeVisible();
  const customerRow = page.getByRole('table', { name: 'My support cases' }).getByRole('row').filter({ hasText: subject });
  await expect(customerRow.getByRole('cell', { name: 'Open', exact: true })).toBeVisible();

  const operatorPage = await browser.newPage();
  try {
    await loginPage(operatorPage, 'platform', operator);
    await operatorPage.getByRole('button', { name: 'تبديل اللغة' }).click();
    await operatorPage.getByRole('link', { name: 'Support', exact: true }).first().click();
    const operatorRow = operatorPage.getByRole('row').filter({ hasText: subject });
    await operatorRow.getByText(subject, { exact: true }).click();
    await expect(operatorRow.getByText('Synthetic request about opening balances')).toBeVisible();
    await operatorRow.getByRole('button', { name: 'In progress', exact: true }).click();
    await expect(operatorRow.getByRole('cell', { name: 'In progress', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Refresh case status' }).click();
    await expect(customerRow.getByRole('cell', { name: 'In progress', exact: true })).toBeVisible();
  } finally {
    await operatorPage.close();
  }
});
