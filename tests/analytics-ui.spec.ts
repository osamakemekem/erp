import { randomUUID } from 'node:crypto';
import { expect,request as clients,test } from '@playwright/test';
import { PrismaClient,runAnalyticsSchedules } from '../packages/database/dist/index.js';
import { openCapture } from '../apps/api/dist/auth/crypto.js';
import { apiOrigin,browserOrigin,database,loginPage,organizationFixture,password,post,verifiedFixture } from './auth-fixtures';
import { fillWorkbook } from './spreadsheet-fixture';

test.afterAll(async () => database.$disconnect());

test('report builder scopes all datasets, groups ledger postings and exports a saved scheduled report',async ({ page,request }) => {
  const email = await verifiedFixture(request,'company');
  expect((await post(request,'company','login',{ email,password })).status()).toBe(204);
  await organizationFixture(email,{ idempotencyKey: randomUUID(),tenantName: 'Reporting fixture',
    company: { name: 'Reporting company',code: 'REPORT',baseCurrency: 'EGP',timeZone: 'Africa/Cairo',fiscalStartMonth: 1 },
    branch: { name: 'Main',code: 'MAIN' } });
  const root = apiOrigin + '/api/v1/workspace';
  const { selection: scope } = await (await request.get(root)).json();
  const company = root + '/tenants/' + scope.tenantId + '/companies/' + scope.companyId;
  const analytics = company + '/analytics';
  const headers = { Origin: browserOrigin.company };
  const write = async (path: string,data: object) => {
    const result = await request.post(company + path,{ headers,data });
    expect(result.status(),path + ' ' + await result.text()).toBe(201);
    return result.json();
  };
  const makeAccount = (code: string,name: string,type: string) => write('/ledger/accounts',{ code,name,type,parentId: null,postable: true });
  const till = await makeAccount('1100','=1+1','asset');
  const other = await makeAccount('1150','صندوق','asset');
  const equity = await makeAccount('3100','Opening equity','equity');
  const journal = await write('/ledger/journals',{ code: 'GEN',name: 'General',type: 'general' });
  await write('/ledger/journals',{ code: 'OPEN',name: 'Opening journal',type: 'opening' });
  await write('/ledger/years',{ name: 'Fiscal 2026',start: '2026-01-01' });
  const draft = await write('/ledger/entries',{ idempotencyKey: randomUUID(),journalId: journal.id,date: '2026-01-05',description: 'Reporting fixture',currency: 'EGP',
    lines: [{ accountId: till.id,debit: '125',credit: '0' },{ accountId: other.id,debit: '45',credit: '0' },{ accountId: equity.id,debit: '0',credit: '170' }] });
  await write('/ledger/entries/' + draft.id + '/post',{});
  const warehouse = await write('/inventory/warehouses',{ branchId: scope.branchId,code: 'MAIN',name: 'Report warehouse' });
  await write('/inventory/locations',{ warehouseId: warehouse.id,code: 'STOCK',name: 'Main shelves' });
  const preview = async (definition: { dataset: string; [key: string]: string | boolean | null | undefined }) => {
    const result = await request.post(analytics + '/preview',{ headers,data: { definition,page: 1 } });
    expect(result.status(),definition.dataset + ' ' + await result.text()).toBe(201);
    return result.json();
  };
  const response = await request.get(analytics + '/setup');
  expect(response.status(),await response.text()).toBe(200);
  const setup = await response.json();
  expect(setup.datasets).toHaveLength(13);
  for (const dataset of setup.datasets) expect((await preview({ dataset: dataset.id })).rows).toBeInstanceOf(Array);
  expect((await preview({ dataset: 'warehouse',branchId: scope.branchId })).rows[0]).toMatchObject({ code: 'MAIN/STOCK',branch: scope.branchId });
  expect((await request.post(analytics + '/preview',{ headers,data: { definition: { dataset: 'warehouse',branchId: randomUUID() } } })).status()).toBe(404);
  const grouped = { dataset: 'finance',group: 'code',sort: 'amount',direction: 'desc',from: '2026-01-01',to: '2026-01-31' };
  const result = await preview(grouped);
  expect(result.rows.map((row: { bucket: string }) => row.bucket)).toEqual(['1100','1150','3100']);
  expect(result.totals).toMatchObject({ count: 3,amount: '0.0000' });
  expect((await preview({ ...grouped,bucket: '1100' })).rows[0]).toMatchObject({ code: '1100',amount: '125.0000' });
  const raw = { dataset: 'finance',group: 'none',search: '' };
  for (const format of ['csv','xlsx','pdf']) {
    const response = await request.post(analytics + '/export',{ headers,data: { format,definition: raw } });
    expect(response.status()).toBe(201);
    const body = await response.body();
    if (format === 'csv') expect(body.toString()).toContain('"\'=1+1"');
    if (format === 'xlsx') expect(body.subarray(0,2).toString()).toBe('PK');
    if (format === 'pdf') expect(body.subarray(0,4).toString()).toBe('%PDF');
  }

  const saved = await write('/analytics/saved',{ name: 'January ledger',definition: grouped,pinned: true,scheduleHour: 0 });
  const schedulerUrl = process.env.ERP_ANALYTICS_DATABASE_URL;
  const scheduler = schedulerUrl ? new PrismaClient({ datasourceUrl: schedulerUrl }) : database;
  try {
    await Promise.all([runAnalyticsSchedules(scheduler),runAnalyticsSchedules(scheduler)]);
  } finally {
    if (schedulerUrl) await scheduler.$disconnect();
  }
  const history = await (await request.get(analytics + '/saved/' + saved.id + '/runs')).json();
  expect(history).toHaveLength(1);
  expect(history[0]).toMatchObject({ status: 'complete' });
  expect((await request.get(analytics + '/runs/' + history[0].id + '/export?format=csv')).status()).toBe(200);

  const secondBranch = await write('/branches',{ code: 'OTHER',name: 'Other branch' });
  const cashJournal = await write('/ledger/journals',{ code: 'CSH',name: 'Cash journal',type: 'cash' });
  const cash = await write('/treasury/methods',{ code: 'CSH',name: 'Cash',kind: 'cash' });
  const income = await makeAccount('4100','Receipt revenue','revenue');
  for (const [branch,account,amount] of [[scope.branchId,till,'15'],[secondBranch.id,other,'5']]) {
    const accountRecord = await write('/treasury/accounts',{ branchId: branch,ledgerAccountId: account.id,code: account.code,
      name: 'Branch cash drawer',kind: 'cash' });
    await write('/treasury/settlements',{ idempotencyKey: randomUUID(),date: '2026-03-05',reference: 'Branch reporting receipt',kind: 'receipt',
      accountId: accountRecord.id,methodId: cash.id,journalId: cashJournal.id,offsetAccountId: income.id,amount });
  }
  const branchPeriod = { from: '2026-03-01',to: '2026-03-31' };
  const branchComparison = { definition: { dataset: 'treasury',branchId: scope.branchId,...branchPeriod },
    comparison: { branchId: secondBranch.id,...branchPeriod } };
  const branchTotals = await request.post(analytics + '/compare',{ headers,data: branchComparison });
  expect(branchTotals.status()).toBe(201);
  expect(await branchTotals.json()).toMatchObject({ primary: { count: 1,amount: '15.0000' }, comparison: { count: 1,amount: '5.0000' },
    delta: { count: 0,amount: '10.0000' } });

  const outsider = await clients.newContext();
  try {
    const identity = await verifiedFixture(outsider,'company');
    expect((await post(outsider,'company','login',{ email: identity,password })).status()).toBe(204);
    expect((await outsider.get(analytics + '/setup')).status()).toBe(404);
    expect((await outsider.get(analytics + '/runs/' + history[0].id + '/export?format=csv')).status()).toBe(404);
    expect((await outsider.post(analytics + '/compare',{ headers,data: { definition: grouped,
      comparison: { from: '2026-02-01',to: '2026-02-28' } } })).status()).toBe(404);
    const tenant = root + '/tenants/' + scope.tenantId;
    const role = await request.post(tenant + '/roles',{ headers,data: { name: 'Branch reporting',
      permissions: ['workspace.read','analytics.view','payments.view','accounting.view'] } });
    expect(role.status()).toBe(201);
    const invitation = await request.post(tenant + '/invitations',{ headers,data: { email: identity, roleId: (await role.json()).id,
      companyId: scope.companyId,branchId: scope.branchId } });
    expect(invitation.status()).toBe(201);
    const invited = await database.orgInvitation.findUniqueOrThrow({ where: { id: (await invitation.json()).id } });
    const token = openCapture(process.env.AUTH_SECRET!,invited.hash,invited.capture);
    expect((await outsider.post(root + '/accept-invitation',{ headers,data: { token } })).status()).toBe(200);
    const ownBranch = await outsider.post(analytics + '/compare',{ headers,data: { ...branchComparison,comparison: branchPeriod } });
    expect(ownBranch.status()).toBe(201);
    expect(await ownBranch.json()).toMatchObject({ primary: { count: 1,amount: '15.0000' },delta: { count: 0,amount: '0.0000' } });
    expect((await outsider.post(analytics + '/compare',{ headers,data: branchComparison })).status()).toBe(404);
  } finally { await outsider.dispose(); }

  await loginPage(page,'company',email);
  await page.getByRole('button',{ name: 'تبديل اللغة' }).click();
  await page.getByRole('link',{ name: 'Reports',exact: true }).click();
  await page.getByRole('button',{ name: 'January ledger',exact: true }).click();
  const report = page.getByRole('table',{ name: 'Report results' });
  await expect(report).toContainText('125.0000');
  await report.getByRole('button',{ name: '1100',exact: true }).click();
  await expect(report).toContainText('=1+1');

  await page.getByRole('link', { name: 'Accounting', exact: true }).click();
  await page.getByRole('button', { name: 'Import opening balances' }).click();
  const opening = page.getByRole('region', { name: 'Import opening balances' });
  await opening.getByLabel('Opening balance date').fill('2026-02-01');
  await opening.getByLabel('Description').fill('Imported cutover draft');
  const workbook = await request.get(company + '/ledger/opening-balances/import-template?format=xlsx');
  expect(workbook.status()).toBe(200);
  await opening.getByLabel('CSV or Excel file').setInputFiles({
    name: 'opening.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: await fillWorkbook(await workbook.body(), ['1100', 5.25, null, null], ['3100', null, 5.25, null]),
  });
  const [openingPreview] = await Promise.all([
    page.waitForResponse((response) => response.url().endsWith('/ledger/opening-balances/import-preview') &&
      response.request().method() === 'POST'),
    opening.getByRole('button', { name: 'Preview file' }).click(),
  ]);
  expect(openingPreview.status(), 'Workbook preview HTTP status').toBe(200);
  await expect(opening.getByText('Total debit')).toContainText('5.2500 EGP');
  await expect(page.getByText('Imported cutover draft', { exact: true })).toHaveCount(0);
  await opening.getByRole('button', { name: 'Create journal draft' }).click();
  await expect(opening.getByRole('status')).toHaveText('Opening journal draft saved for review.');
  const imported = page.getByRole('row').filter({ hasText: 'Imported cutover draft' });
  await expect(imported.getByText('Draft', { exact: true })).toBeVisible();

  const february = await write('/ledger/entries',{ idempotencyKey: randomUUID(),journalId: journal.id,date: '2026-02-05',
    description: 'February reporting fixture',currency: 'EGP',
    lines: [{ accountId: till.id,debit: '50',credit: '0' },{ accountId: equity.id,debit: '0',credit: '50' }] });
  await write('/ledger/entries/' + february.id + '/post',{});
  const periods = { definition: { ...grouped,bucket: '1100' }, comparison: { from: '2026-02-01',to: '2026-02-28' } };
  const comparisonResult = await request.post(analytics + '/compare',{ headers,data: periods });
  expect(comparisonResult.status()).toBe(201);
  expect(await comparisonResult.json()).toMatchObject({ currency: 'EGP', primary: { count: 1,amount: '125.0000' },
    comparison: { count: 1,amount: '50.0000' },delta: { count: 0,amount: '75.0000',quantity: null } });
  expect((await request.post(analytics + '/compare',{ headers,data: {
    ...periods,definition: { ...periods.definition,from: '2026-01-31',to: '2026-01-01' },
  } })).status()).toBe(400);
  expect((await request.post(analytics + '/compare',{ headers,data: {
    ...periods,definition: { ...grouped,dataset: 'inventory' },
  } })).status()).toBe(409);

  await page.getByRole('link',{ name: 'Reports',exact: true }).click();
  await page.getByRole('button',{ name: 'January ledger',exact: true }).click();
  await report.getByRole('button',{ name: '1100',exact: true }).click();
  await expect(report).toContainText('=1+1');
  const comparisonForm = page.getByRole('form',{ name: 'Compare report periods' });
  await comparisonForm.getByLabel('Comparison from').fill('2026-02-01');
  await comparisonForm.getByLabel('Comparison through').fill('2026-02-28');
  await comparisonForm.getByRole('button',{ name: 'Compare periods' }).click();
  const periodTable = page.getByRole('table',{ name: 'Period comparison' });
  await expect(periodTable.getByRole('row').filter({ hasText: 'Report period' })).toContainText('125.0000 EGP');
  await expect(periodTable.getByRole('row').filter({ hasText: 'Comparison period' })).toContainText('50.0000 EGP');
  await expect(periodTable.getByRole('row').filter({ hasText: 'Change' })).toContainText('75.0000 EGP');

  const builder = page.getByRole('form',{ name: 'Report builder' });
  await builder.getByLabel('Dataset').selectOption('treasury');
  await builder.getByLabel('Branch',{ exact: true }).selectOption(scope.branchId);
  await builder.getByLabel('From date').fill(branchPeriod.from);
  await builder.getByLabel('To date').fill(branchPeriod.to);
  await builder.getByRole('button',{ name: 'Run report' }).click();
  await expect(report).toContainText('15.0000');
  await comparisonForm.getByLabel('Comparison from').fill(branchPeriod.from);
  await comparisonForm.getByLabel('Comparison through').fill(branchPeriod.to);
  await comparisonForm.getByLabel('Comparison branch').selectOption(secondBranch.id);
  await comparisonForm.getByRole('button',{ name: 'Compare periods' }).click();
  await expect(periodTable.getByRole('row').filter({ hasText: 'Other branch' })).toContainText('5.0000 EGP');
  await expect(periodTable.getByRole('row').filter({ hasText: 'Change' })).toContainText('10.0000 EGP');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Switch language' }).click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  const arabicBuilder = page.getByRole('form', { name: 'منشئ التقارير' });
  await arabicBuilder.getByLabel('مصدر البيانات').selectOption('treasury');
  await arabicBuilder.getByLabel('الفرع', { exact: true }).selectOption(scope.branchId);
  await arabicBuilder.getByLabel('من تاريخ').fill(branchPeriod.from);
  await arabicBuilder.getByLabel('إلى تاريخ').fill(branchPeriod.to);
  await arabicBuilder.getByRole('button', { name: 'تشغيل التقرير' }).click();
  const arabicComparison = page.getByRole('form', { name: 'مقارنة فترات التقرير' });
  await arabicComparison.getByLabel('بداية فترة المقارنة').fill(branchPeriod.from);
  await arabicComparison.getByLabel('نهاية فترة المقارنة').fill(branchPeriod.to);
  await arabicComparison.getByLabel('فرع المقارنة').selectOption(secondBranch.id);
  const compareButton = arabicComparison.getByRole('button', { name: 'مقارنة الفترات' });
  await compareButton.click();
  const comparisonRegion = page.getByRole('region', { name: 'مبالغ المقارنة' });
  await expect(comparisonRegion.getByRole('row').filter({ hasText: 'الفرق' })).toContainText('10.0000 EGP');
  await compareButton.focus();
  await page.keyboard.press('Tab');
  await expect(comparisonRegion).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('region', { name: 'بيانات التقرير' })).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
