import { randomUUID } from 'node:crypto';
import { expect, request as clients, test, type APIResponse } from '@playwright/test';
import { openCapture } from '../apps/api/dist/auth/crypto.js';
import { apiOrigin, browserOrigin, database, loginPage, password, post, verifiedFixture } from './auth-fixtures';

test.afterAll(async () => database.$disconnect());

test('asset registry posts capitalization, depreciation, class revaluation, transfer and sale', async ({ page, request }) => {
  const owner = await verifiedFixture(request, 'company');
  expect((await post(request, 'company', 'login', { email: owner, password })).status()).toBe(204);
  const headers = { Origin: browserOrigin.company };
  const root = apiOrigin + '/api/v1/workspace';
  const json = async (response: APIResponse, status: number) => {
    expect(response.status(), response.url() + ' ' + await response.text()).toBe(status);
    return response.json();
  };
  await json(await request.post(root + '/onboarding', { headers, data: {
    idempotencyKey: randomUUID(), tenantName: 'Fixed assets tenant',
    company: { name: 'Asset company', code: 'ASSETS', baseCurrency: 'EGP', timeZone: 'Africa/Cairo', fiscalStartMonth: 1 },
    branch: { name: 'Workshop branch', code: 'MAIN' },
  } }), 201);
  const { selection: { tenantId, companyId, branchId } } = await json(await request.get(root), 200);
  const tenant = root + '/tenants/' + tenantId;
  const company = tenant + '/companies/' + companyId;
  const endpoint = company + '/fixed-assets';
  const create = async (path: string, data: object) => json(await request.post(company + path, { headers, data }), 201);
  const patch = async (path: string, data: object) => json(await request.patch(company + path, { headers, data }), 200);
  const header = (date: string, reference: string) => ({ date, reference, idempotencyKey: randomUUID() });
  const date = '2026-01-01';
  const targetBranch = await create('/branches', { name: 'Service branch', code: 'SERVICE' });
  await create('/ledger/years', { name: '2026', start: date });
  const journal = await create('/ledger/journals', { code: 'FA', name: 'Fixed asset journal', type: 'general' });
  const account = (code: string, name: string, type: string) => create('/ledger/accounts', { code, name, type, parentId: null, postable: true });
  const gross = await account('1400', 'Equipment cost', 'asset');
  const accumulated = await account('1410', 'Accumulated depreciation', 'asset');
  const depreciation = await account('5300', 'Depreciation expense', 'expense');
  const disposal = await account('5310', 'Disposal gain and loss', 'expense');
  const result = await account('5320', 'Revaluation gain and loss', 'expense');
  const reserve = await account('3200', 'Revaluation surplus', 'equity');
  const clearing = await account('1490', 'Acquisition clearing', 'asset');
  const cash = await account('1100', 'Sale proceeds', 'asset');
  const category = await create('/fixed-assets/categories', { code: 'EQUIPMENT', name: 'Equipment',
    journalId: journal.id, assetAccountId: gross.id, accumulatedAccountId: accumulated.id, expenseAccountId: depreciation.id,
    resultAccountId: disposal.id, reserveAccountId: reserve.id, revaluationAccountId: result.id });
  const workshop = await create('/fixed-assets/locations', { code: 'WORKSHOP', name: 'Workshop', branchId });
  const depot = await create('/fixed-assets/locations', { code: 'DEPOT', name: 'Service depot', branchId: targetBranch.id });

  await loginPage(page, 'company', owner);
  await page.getByRole('button', { name: 'تبديل اللغة' }).click();
  await page.getByRole('link', { name: 'Fixed assets', exact: true }).click();
  await page.getByRole('button', { name: 'Record acquisition' }).click();
  const acquisition = page.getByRole('form', { name: 'Record acquisition' });
  await acquisition.getByLabel('Code').fill('LATHE');
  await acquisition.getByLabel('Name', { exact: true }).fill('Production lathe');
  await acquisition.getByLabel('Date').fill(date);
  await acquisition.getByLabel('Reference').fill('Supplier acquisition');
  await acquisition.getByRole('combobox', { name: 'Category' }).selectOption(category.id);
  await acquisition.getByRole('combobox', { name: 'Location' }).selectOption(workshop.id);
  await acquisition.getByLabel('Acquisition cost').fill('3650');
  await acquisition.getByLabel('Useful life in months').fill('12');
  await acquisition.getByRole('button', { name: 'Save', exact: true }).click();
  const detail = page.getByRole('region', { name: 'Asset details' });
  await expect(detail.getByRole('heading', { name: 'Production lathe' })).toBeVisible();
  const { rows: [lathe] } = await json(await request.get(endpoint + '/records'), 200);
  const machine = await create('/fixed-assets/records', { ...header(date, 'Second acquisition'), code: 'PRESS', name: 'Workshop press',
    categoryId: category.id, locationId: workshop.id, cost: '365', residual: '0', usefulMonths: 12 });
  const path = (id: string) => '/fixed-assets/records/' + id;
  const capitalize = { ...header(date, 'Commissioned lathe'), offsetAccountId: clearing.id };
  const first = await patch(path(lathe.id) + '/capitalize', capitalize);
  expect(first.ledgerEntry.number).toMatch(/^FA-/);
  expect((await patch(path(lathe.id) + '/capitalize', capitalize)).id).toBe(first.id);
  expect(await database.ledgerEntry.count({ where: { sourceType: 'fixedAsset', sourceId: first.id } })).toBe(1);
  await patch(path(machine.id) + '/capitalize', { ...header(date, 'Commissioned press'), offsetAccountId: clearing.id });
  const feb = '2026-02-28';
  expect((await request.patch(company + path(lathe.id) + '/depreciate', { headers, data: header(feb, 'Missing January period') })).status()).toBe(409);

  await page.reload();
  await page.getByRole('button', { name: 'LATHE · Production lathe' }).click();
  const schedule = page.getByRole('table', { name: 'Depreciation schedule' });
  await expect(schedule.getByRole('row').filter({ hasText: '2026-01-31' })).toContainText('310.0000 EGP');
  await page.getByRole('button', { name: 'Post depreciation' }).click();
  const charge = page.getByRole('form', { name: 'Post depreciation' });
  await expect(charge.getByLabel('Date')).toHaveValue('2026-01-31');
  await charge.getByLabel('Reference').fill('January depreciation');
  await charge.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('table', { name: 'Asset activity' }).getByText('January depreciation')).toBeVisible();
  await patch(path(lathe.id) + '/depreciate', header(feb, 'February depreciation'));
  await patch(path(machine.id) + '/depreciate', header('2026-01-31', 'January charge'));
  await patch(path(machine.id) + '/depreciate', header(feb, 'February charge'));

  const valuation = { ...header('2026-03-01', 'March valuation'), categoryId: category.id,
    values: [{ assetId: lathe.id, fairValue: '3500' }, { assetId: machine.id, fairValue: '300' }] };
  expect((await request.post(endpoint + '/revaluations', { headers, data: { ...valuation, values: valuation.values.slice(0, 1) } })).status()).toBe(409);
  const batch = await create('/fixed-assets/revaluations', valuation);
  expect(batch.events).toEqual(expect.arrayContaining([
    expect.objectContaining({ assetId: lathe.id, detail: expect.objectContaining({ effect: '440.0000', reserve: '440.0000' }) }),
    expect.objectContaining({ assetId: machine.id, detail: expect.objectContaining({ effect: '-6.0000', earnings: '-6.0000' }) }),
  ]));
  expect(await create('/fixed-assets/revaluations', { ...valuation, values: [...valuation.values].reverse() })).toEqual(batch);
  expect(await database.ledgerLine.findFirst({ where: { entryId: batch.events.find((event: { assetId: string }) => event.assetId === lathe.id).ledgerEntryId,
    accountId: reserve.id } }).then((line) => line?.credit.toFixed(4))).toBe('440.0000');

  const reportPath = company + '/ledger/reports?from=2026-01-01&to=2026-03-01';
  const valued = await json(await request.get(reportPath), 200);
  const latheValue = await json(await request.get(company + path(lathe.id)), 200);
  const pressValue = await json(await request.get(company + path(machine.id)), 200);
  expect(latheValue.bookValue).toBe('3500.0000');
  expect(pressValue.bookValue).toBe('300.0000');
  expect(valued.rows).toEqual(expect.arrayContaining([
    expect.objectContaining({ code: gross.code, closing: '3800.0000' }),
    expect.objectContaining({ code: accumulated.code, closing: '0.0000' }),
    expect.objectContaining({ code: reserve.code, closing: '-440.0000' }),
    expect.objectContaining({ code: result.code, closing: '6.0000' }),
  ]));
  expect(valued.trial.debit).toBe(valued.trial.credit);

  const operator = await clients.newContext();
  try {
    const email = await verifiedFixture(operator, 'company');
    expect((await post(operator, 'company', 'login', { email, password })).status()).toBe(204);
    const { roles } = await json(await request.get(tenant + '/team'), 200);
    const invitation = await json(await request.post(tenant + '/invitations', { headers, data: { email, branchId, companyId,
      roleId: roles.find((role: { code: string }) => role.code === 'fixed-asset-operator').id } }), 201);
    const invitationRow = await database.orgInvitation.findUniqueOrThrow({ where: { id: invitation.id } });
    const token = openCapture(process.env.AUTH_SECRET!, invitationRow.hash, invitationRow.capture);
    await json(await operator.post(root + '/accept-invitation', { headers, data: { token } }), 200);
    expect((await operator.get(company + path(lathe.id))).status()).toBe(200);
    expect((await operator.patch(company + path(lathe.id) + '/depreciate', { headers, data: header('2026-03-02', 'Attempted unauthorized posting') })).status()).toBe(404);
    expect((await operator.patch(company + path(lathe.id) + '/transfer', { headers, data: {
      ...header('2026-03-01', 'Out-of-scope transfer'), locationId: depot.id,
    } })).status()).toBe(404);
    await patch(path(lathe.id) + '/transfer', { ...header('2026-03-01', 'Relocated for inspection'), locationId: depot.id });
    expect((await operator.get(company + path(lathe.id))).status()).toBe(404);
    const service = await patch(path(lathe.id) + '/maintenance', { ...header('2026-03-01', 'Service inspection'),
      provider: 'Workshop mechanics', cost: '120', notes: 'Inspection complete' });
    expect(service).toMatchObject({ ledgerEntryId: null, amount: '120' });
  } finally {
    await operator.dispose();
  }

  expect((await request.patch(company + path(lathe.id) + '/dispose', { headers, data: {
    ...header('2026-03-03', 'Depreciation not current'), proceeds: '4000', proceedsAccountId: cash.id,
  } })).status()).toBe(409);
  const sale = await patch(path(lathe.id) + '/dispose', { ...header('2026-03-01', 'Sold after inspection'),
    proceeds: '4000', proceedsAccountId: cash.id });
  expect(sale).toMatchObject({ kind: 'sale', amount: '4000', detail: { bookValue: '3500.0000', gainOrLoss: '500.0000' } });
  const ledger = await database.ledgerEntry.findUniqueOrThrow({ where: { id: sale.ledgerEntryId }, include: { lines: true } });
  expect(ledger).toMatchObject({ status: 'posted', sourceType: 'fixedAsset', sourceId: sale.id });
  expect(ledger.lines).toEqual(expect.arrayContaining([expect.objectContaining({ accountId: cash.id }),
    expect.objectContaining({ accountId: disposal.id })]));
  expect(ledger.lines.find((line) => line.accountId === disposal.id)?.credit.toFixed(4)).toBe('500.0000');
  const reverse = await request.post(company + '/ledger/entries/' + ledger.id + '/reverse', { headers,
    data: { date: '2026-03-01', idempotencyKey: randomUUID() } });
  expect(reverse.status()).toBe(409);
  const sold = await json(await request.get(company + path(lathe.id)), 200);
  expect(sold).toMatchObject({ row: { status: 'disposed', locationId: depot.id }, bookValue: '0.0000', schedule: [] });
  const scrapped = await patch(path(machine.id) + '/dispose', { ...header('2026-03-01', 'Scrapped press'), proceeds: '0' });
  expect(scrapped).toMatchObject({ kind: 'disposal', detail: { bookValue: '300.0000', gainOrLoss: '-300.0000' } });
  const loss = await database.ledgerLine.findFirstOrThrow({ where: { entryId: scrapped.ledgerEntryId, accountId: disposal.id } });
  expect(loss.debit.toFixed(4)).toBe('300.0000');
  expect(await json(await request.get(company + path(machine.id)), 200)).toMatchObject({
    row: { status: 'disposed' }, bookValue: '0.0000', schedule: [],
  });
  const disposed = await json(await request.get(reportPath), 200);
  expect(disposed.rows).toEqual(expect.arrayContaining([
    expect.objectContaining({ code: gross.code, closing: '0.0000' }),
    expect.objectContaining({ code: accumulated.code, closing: '0.0000' }),
    expect.objectContaining({ code: disposal.code, closing: '-200.0000' }),
    expect.objectContaining({ code: cash.code, closing: '4000.0000' }),
  ]));
  expect(disposed.trial.debit).toBe(disposed.trial.credit);
  await page.reload();
  await page.getByRole('button', { name: 'LATHE · Production lathe' }).click();
  await expect(detail.getByText('Sold after inspection', { exact: true })).toBeVisible();
});
