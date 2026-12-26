import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { apiOrigin, browserOrigin, database, loginPage, password, post, verifiedFixture } from './auth-fixtures';

test.afterAll(async () => database.$disconnect());

test('accounting workspace creates a ledger draft, posts it, and displays posted balances', async ({ page, request }) => {
  const email = await verifiedFixture(request, 'company');
  expect((await post(request, 'company', 'login', { email, password })).status()).toBe(204);
  const result = await request.post(apiOrigin + '/api/v1/workspace/onboarding', {
    headers: { Origin: browserOrigin.company }, data: {
      idempotencyKey: randomUUID(), tenantName: 'Accounting browser tenant',
      company: { name: 'Accounting browser company', code: 'BOOKS', baseCurrency: 'EGP', timeZone: 'Africa/Cairo', fiscalStartMonth: 1 },
      branch: { name: 'Main', code: 'MAIN' },
    },
  });
  expect(result.status()).toBe(201);
  await loginPage(page, 'company', email);
  await page.getByRole('button', { name: 'تبديل اللغة' }).click();
  await page.getByRole('link', { name: 'Accounting', exact: true }).click();
  await page.getByRole('button', { name: 'Accounting setup' }).click();
  const account = page.getByRole('form', { name: 'Create account' });
  await account.getByLabel('Account code').fill('1000');
  await account.getByLabel('Account name').fill('Cash');
  await account.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('cell', { name: 'Cash', exact: true })).toBeVisible();
  await account.getByLabel('Account code').fill('3000');
  await account.getByLabel('Account name').fill('Opening equity');
  await account.getByLabel('Account type').selectOption('equity');
  await account.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('cell', { name: 'Opening equity', exact: true })).toBeVisible();
  await page.getByText('Posting accounts', { exact: true }).click();
  await page.getByRole('combobox', { name: 'Posting account', exact: true }).selectOption({ label: '1000 · Cash' });
  await page.getByRole('button', { name: 'Save posting account' }).click();
  await expect(page.getByRole('listitem').filter({ hasText: /Receivables.*1000.*Cash/ })).toBeVisible();

  const journal = page.getByRole('form', { name: 'Create journal' });
  await journal.getByLabel('Journal code').fill('OPEN');
  await journal.getByLabel('Journal name').fill('Opening journal');
  await journal.getByLabel('Journal type').selectOption('opening');
  await journal.getByRole('button', { name: 'Create journal' }).click();
  await expect(page.getByText('Opening journal', { exact: false }).first()).toBeVisible();
  const year = page.getByRole('form', { name: 'Create fiscal year' });
  await year.getByLabel('Fiscal year name').fill('2026 fiscal year');
  await year.getByLabel('Fiscal year start').fill('2026-01-01');
  await year.getByRole('button', { name: 'Create fiscal year' }).click();
  await expect(page.getByText(/2026 fiscal year/).first()).toBeVisible();

  await page.getByRole('button', { name: 'Journal entries' }).click();
  const form = page.getByRole('form', { name: 'Journal draft' });
  await form.getByLabel('Entry date').fill('2026-01-15');
  await form.getByLabel('Entry description').fill('Opening funds');
  await form.getByRole('group', { name: 'Line 1' }).getByLabel('Account').selectOption({ label: '1000 · Cash' });
  await form.getByRole('group', { name: 'Line 1' }).getByLabel('Debit').fill('125.50');
  await form.getByRole('group', { name: 'Line 2' }).getByLabel('Account').selectOption({ label: '3000 · Opening equity' });
  await form.getByRole('group', { name: 'Line 2' }).getByLabel('Credit').fill('125.50');
  await form.getByRole('button', { name: 'Save draft' }).click();
  const row = page.getByRole('row').filter({ hasText: 'Opening funds' });
  await expect(row.getByRole('cell', { name: 'Draft', exact: true })).toBeVisible();
  const edit = row.getByRole('button', { name: 'Edit draft' });
  await expect(edit).toBeEnabled();
  await edit.press('Enter');
  await expect(form.getByRole('combobox', { name: 'Journal', exact: true })).toBeFocused();
  await form.getByLabel('Entry description').fill('Discarded change');
  await form.getByRole('button', { name: 'Cancel' }).press('Enter');
  await expect(edit).toBeFocused();
  await expect(row).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Switch language' }).click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await row.getByRole('button', { name: 'تعديل المسودة' }).press('Enter');
  const localizedDraft = page.getByRole('form', { name: 'مسودة قيد' });
  await expect(localizedDraft.getByRole('combobox', { name: 'دفتر اليومية', exact: true })).toBeFocused();
  await expect(localizedDraft.getByLabel('وصف القيد')).toHaveValue('Opening funds');
  await localizedDraft.getByLabel('وصف القيد').fill('Opening funds reviewed');
  await localizedDraft.getByRole('button', { name: 'حفظ المسودة' }).press('Enter');
  await expect(row).toContainText('Opening funds reviewed');
  await expect(row.getByRole('button', { name: 'تعديل المسودة' })).toBeFocused();
  await page.getByRole('button', { name: 'تبديل اللغة' }).click();
  page.once('dialog', (dialog) => void dialog.accept());
  await row.getByRole('button', { name: 'Post entry' }).click();
  await expect(row.getByRole('cell', { name: 'Posted', exact: true })).toBeVisible();
  await expect(row.getByText(/OPEN-000001/)).toBeVisible();

  await page.getByRole('button', { name: 'Financial reports' }).click();
  await page.getByLabel('From date').fill('2026-01-01');
  await page.getByLabel('To date').fill('2026-01-31');
  await page.getByRole('button', { name: 'Run reports' }).click();
  await expect(page.getByRole('heading', { name: /Trial balance/ })).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: 'Movement totals' }).getByRole('cell', { name: '125.5000' })).toHaveCount(2);
});

test('financial planning reports postings and reversals and finalizes the fiscal year', async ({ page, request }) => {
  const email = await verifiedFixture(request, 'company');
  expect((await post(request, 'company', 'login', { email, password })).status()).toBe(204);
  const workspace = apiOrigin + '/api/v1/workspace';
  const headers = { Origin: browserOrigin.company };
  const fixture = await request.post(workspace + '/onboarding', { headers, data: {
    idempotencyKey: randomUUID(), tenantName: 'Planning browser tenant',
    company: { name: 'Planning company', code: 'PLAN', baseCurrency: 'EGP', timeZone: 'Africa/Cairo', fiscalStartMonth: 1 },
    branch: { name: 'Main', code: 'MAIN' },
  } });
  expect(fixture.status()).toBe(201);
  const { selection: { tenantId, companyId } } = await (await request.get(workspace)).json();
  const path = workspace + '/tenants/' + tenantId + '/companies/' + companyId + '/ledger';
  const create = async (action: string, data: object) => {
    const result = await request.post(path + action, { headers, data });
    expect(result.status(), action).toBe(201);
    return result.json();
  };
  const cash = await create('/accounts', { code: '1000', name: 'Cash', type: 'asset', parentId: null, postable: true });
  const expense = await create('/accounts', { code: '5100', name: 'Rent', type: 'expense', parentId: null, postable: true });
  const equity = await create('/accounts', { code: '3000', name: 'Capital', type: 'equity', parentId: null, postable: true });
  const journal = await create('/journals', { code: 'GEN', name: 'General', type: 'general' });
  const year = await create('/years', { name: 'Fiscal 2026', start: '2026-01-01' });
  expect((await request.patch(path + '/posting-accounts/cash', { headers, data: { accountId: cash.id } })).status()).toBe(200);
  const opening = await create('/entries', { idempotencyKey: randomUUID(), journalId: journal.id, date: '2026-01-02',
    currency: 'EGP', description: 'Opening funds', lines: [
      { accountId: cash.id, debit: '500', credit: '0' }, { accountId: equity.id, debit: '0', credit: '500' },
    ] });
  await create('/entries/' + opening.id + '/post', {});

  await loginPage(page, 'company', email);
  await page.getByRole('button', { name: 'تبديل اللغة' }).click();
  await page.getByRole('link', { name: 'Accounting', exact: true }).click();
  await page.getByRole('button', { name: 'Financial planning' }).click();
  const group = page.getByRole('form', { name: 'Create account group' });
  await group.getByLabel('Code').fill('OPEX');
  await group.getByLabel('Name', { exact: true }).fill('Operating expenses');
  await group.getByLabel('Account type').selectOption('expense');
  await group.getByRole('button').click();
  await expect(page.getByRole('listitem').filter({ hasText: 'Operating expenses' })).toBeVisible();
  const center = page.getByRole('form', { name: 'Create cost center' });
  await center.getByLabel('Code').fill('HQ');
  await center.getByLabel('Name', { exact: true }).fill('Head office');
  await center.getByRole('button').click();
  await expect(page.getByRole('listitem').filter({ hasText: 'Head office' })).toBeVisible();
  const classification = page.getByRole('form', { name: 'Classify account' });
  await classification.getByRole('combobox').first().selectOption(expense.id);
  await classification.getByLabel('Account group').selectOption({ label: 'OPEX · Operating expenses' });
  await classification.getByLabel('Cash-flow category').selectOption('operating');
  await classification.getByRole('button').click();
  await expect(page.getByText('Saved.', { exact: true })).toBeVisible();
  const setup = await (await request.get(path + '/setup')).json();
  expect(setup.accounts.find((item: { id: string }) => item.id === expense.id)).toMatchObject({
    groupId: setup.groups[0].id, cashFlowClass: 'operating',
  });
  expect((await request.patch(path + '/accounts/' + cash.id + '/classification', {
    headers, data: { groupId: setup.groups[0].id, cashFlowClass: null },
  })).status()).toBe(409);
  const budget = page.getByRole('form', { name: 'Save budget' });
  await budget.getByLabel('Fiscal period').selectOption(year.periods[0].id);
  await budget.getByLabel('Cost center').selectOption(setup.centers[0].id);
  await budget.getByLabel('Budget amount').fill('200');
  await budget.getByRole('button').click();
  await expect(page.getByRole('table', { name: /Budget versus actual/ }).getByRole('row', { name: /5100.*HQ.*200.0000.*0.*-200.0000/ })).toBeVisible();

  await page.getByRole('button', { name: 'Journal entries' }).click();
  const draft = page.getByRole('form', { name: 'Journal draft' });
  await draft.getByLabel('Entry date').fill('2026-01-20');
  await draft.getByLabel('Entry description').fill('January rent');
  const debit = draft.getByRole('group', { name: 'Line 1' });
  await debit.getByLabel('Account').selectOption(expense.id);
  await debit.getByLabel('Debit').fill('150');
  await debit.getByLabel('Cost center').selectOption(setup.centers[0].id);
  const credit = draft.getByRole('group', { name: 'Line 2' });
  await credit.getByLabel('Account').selectOption(cash.id);
  await credit.getByLabel('Credit').fill('150');
  await draft.getByRole('button', { name: 'Save draft' }).click();
  const row = page.getByRole('row').filter({ hasText: 'January rent' });
  await expect(row.getByRole('cell', { name: 'Draft', exact: true })).toBeVisible();
  page.once('dialog', (dialog) => void dialog.accept());
  await row.getByRole('button', { name: 'Post entry' }).click();
  await expect(row.getByRole('cell', { name: 'Posted', exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Financial planning' }).click();
  await page.getByRole('form', { name: 'Budget report' }).getByLabel('Fiscal period').selectOption(year.periods[0].id);
  await page.getByRole('button', { name: 'Show budget versus actual' }).click();
  await expect(page.getByRole('row', { name: /5100.*HQ.*200.0000.*150.0000.*-50.0000/ })).toBeVisible();
  await page.getByLabel('From date').fill('2026-01-10');
  await page.getByLabel('To date').fill('2026-01-31');
  await page.getByRole('button', { name: 'Run cash-flow report' }).click();
  await expect(page.getByText('-150.0000 EGP', { exact: true })).toHaveCount(2);
  await expect(page.getByText('350.0000 EGP', { exact: true })).toBeVisible();

  const entries = await (await request.get(path + '/entries')).json();
  const entry = entries.rows.find((item: { description: string }) => item.description === 'January rent');
  const reversal = await create('/entries/' + entry.id + '/reverse', { date: '2026-01-21', idempotencyKey: randomUUID() });
  expect(reversal.lines[0]).toMatchObject({ costCenterId: setup.centers[0].id, credit: '150', debit: '0' });
  await page.getByRole('button', { name: 'Show budget versus actual' }).click();
  await expect(page.getByRole('row', { name: /5100.*HQ.*200.0000.*0.0000.*-200.0000/ })).toBeVisible();
  await page.getByRole('button', { name: 'Run cash-flow report' }).click();
  await expect(page.getByText('500.0000 EGP', { exact: true })).toHaveCount(2);
  await expect(page.getByText('-150.0000 EGP', { exact: true })).toHaveCount(0);

  const december = year.periods[11];
  const closingDraft = { journalId: journal.id, date: '2026-12-05', currency: 'EGP', description: 'December rent',
    lines: [{ accountId: expense.id, costCenterId: setup.centers[0].id, debit: '75', credit: '0' },
      { accountId: cash.id, debit: '0', credit: '75' }] };
  const decemberEntry = await create('/entries', { ...closingDraft, idempotencyKey: randomUUID() });
  await create('/entries/' + decemberEntry.id + '/post', {});
  for (const period of year.periods.slice(0, 11)) await create('/periods/' + period.id + '/close', {});
  expect((await request.post(path + '/periods/' + december.id + '/close', { headers, data: {} })).status()).toBe(409);
  const preview = await (await request.get(path + '/years/' + year.id + '/close-preview')).json();
  expect(preview).toMatchObject({ netIncome: '-75.0000', finalPeriodOpen: true, priorPeriodsOpen: 0,
    rows: [{ accountId: expense.id, costCenterId: setup.centers[0].id, balance: '75.0000' }] });

  await page.getByRole('button', { name: 'Accounting setup' }).click();
  await page.getByText(/Fiscal 2026 ·/).click();
  await page.getByRole('button', { name: 'Review fiscal close' }).click();
  await expect(page.getByRole('table', { name: 'Balances to close' }).getByRole('row', { name: 'Rent HQ 75.0000' })).toBeVisible();
  const close = page.getByRole('form', { name: 'Close fiscal year' });
  await close.getByLabel('Closing journal').selectOption(journal.id);
  await close.getByLabel('Retained earnings account').selectOption(equity.id);
  page.once('dialog', (dialog) => void dialog.accept());
  const closingResponse = page.waitForResponse((response) => response.request().method() === 'POST'
    && new URL(response.url()).pathname.endsWith('/ledger/years/' + year.id + '/close'));
  await close.getByRole('button', { name: 'Close fiscal year' }).click();
  expect((await closingResponse).status(), 'Fiscal close response').toBe(201);
  await expect(page.getByText(/Fiscal year closed.*GEN-/)).toBeVisible();

  const afterClosing = await (await request.get(path + '/years/' + year.id + '/close-preview')).json();
  expect(afterClosing).toMatchObject({ finalPeriodOpen: false, rows: [] });
  expect(afterClosing.entry.id).toBeTruthy();
  const closingEntries = (await (await request.get(path + '/entries')).json()).rows;
  const postedClosing = closingEntries.find((item: { id: string }) => item.id === afterClosing.entry.id);
  expect(postedClosing.lines).toEqual(expect.arrayContaining([
    expect.objectContaining({ accountId: expense.id, costCenterId: setup.centers[0].id, credit: '75' }),
    expect.objectContaining({ accountId: equity.id, debit: '75' }),
  ]));
  expect((await request.post(path + '/entries/' + afterClosing.entry.id + '/reverse', { headers,
    data: { date: '2027-01-01', idempotencyKey: randomUUID() } })).status()).toBe(409);
  const balance = await (await request.get(path + '/reports?from=2026-01-01&to=2026-12-31')).json();
  expect(balance.profit.net).toBe('-75.0000');
  expect(balance.balance).toMatchObject({ assets: '425.0000', liabilities: '0.0000', equity: '425.0000', earnings: '0.0000' });
});
