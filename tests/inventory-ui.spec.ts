import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { useChallenge } from '../apps/api/dist/auth/accounts.js';
import { apiOrigin, browserOrigin, capturedToken, database, fixture, loginPage, organizationFixture, password, post } from './auth-fixtures';
import { fillWorkbook } from './spreadsheet-fixture';

test.afterAll(async () => database.$disconnect());

test('opening stock workbook creates a reviewable draft that posts through Inventory', async ({ page, request }) => {
  const email = await fixture('company');
  await useChallenge(database, 'company', { kind: 'verify', token: await capturedToken('company', email, 'verify') });
  expect((await post(request, 'company', 'login', { email, password })).status()).toBe(204);
  await organizationFixture(email, {
    idempotencyKey: randomUUID(), tenantName: 'Opening stock browser fixture',
    company: { name: 'Trade stock', code: 'TRADE', baseCurrency: 'SAR', timeZone: 'Asia/Riyadh', fiscalStartMonth: 1 },
    branch: { name: 'Main branch', code: 'MAIN' },
  });
  const root = apiOrigin + '/api/v1/workspace';
  const { selection } = await (await request.get(root)).json();
  const path = root + '/tenants/' + selection.tenantId + '/companies/' + selection.companyId;
  const headers = { Origin: browserOrigin.company };
  async function create(route: string, data: object) {
    const response = await request.post(path + route, { headers, data });
    expect(response.status(), route).toBe(201);
    return response.json();
  }
  const asset = await create('/ledger/accounts', { code: '1200', name: 'Stock asset', type: 'asset', parentId: null, postable: true });
  const clearing = await create('/ledger/accounts', { code: '3100', name: 'Cutover clearing', type: 'equity', parentId: null, postable: true });
  for (const [purpose, accountId] of [['stockAsset', asset.id], ['stockOpeningClearing', clearing.id]]) {
    expect((await request.patch(path + '/ledger/posting-accounts/' + purpose, { headers, data: { accountId } })).status()).toBe(200);
  }
  await create('/ledger/journals', { code: 'STK', name: 'Inventory journal', type: 'inventory' });
  await create('/ledger/years', { name: '2026 stock year', start: '2026-01-01' });
  const category = await create('/master/categories', { code: 'BOX', name: 'Boxes' });
  const unit = await create('/master/units', { code: 'EA', name: 'Each', precision: 0 });
  const product = await create('/master/products', { sku: 'BX-1', name: 'Stock box', barcode: '00004711',
    categoryId: category.id, unitId: unit.id, kind: 'stockable' });
  expect((await request.patch(path + '/inventory/products/' + product.id + '/cost-method', { headers, data: { method: 'fifo' } })).status()).toBe(200);
  const warehouse = await create('/inventory/warehouses', { code: 'MAIN', name: 'Main warehouse', branchId: selection.branchId });
  const origin = await create('/inventory/locations', { warehouseId: warehouse.id, code: 'A', name: 'Rack A' });
  const stagingWarehouse = await create('/inventory/warehouses', { code: 'STAGE', name: 'Staging warehouse', branchId: selection.branchId });
  const destination = await create('/inventory/locations', { warehouseId: stagingWarehouse.id, code: 'B', name: 'Rack B' });

  await loginPage(page, 'company', email);
  await page.getByRole('button', { name: 'تبديل اللغة' }).click();
  await page.getByRole('link', { name: 'Inventory', exact: true }).click();
  await page.getByRole('button', { name: 'Import opening stock' }).click();
  const form = page.getByRole('region', { name: 'Import opening stock' });
  const [template] = await Promise.all([
    page.waitForEvent('download'), form.getByRole('link', { name: 'Download Excel template' }).click(),
  ]);
  expect(template.suggestedFilename()).toBe('opening-stock-template.xlsx');
  await form.getByLabel('Date', { exact: true }).fill('2026-01-01');
  await form.getByLabel('Reference').fill('Warehouse cutover');
  await form.getByLabel('CSV or Excel file').setInputFiles({
    name: 'opening-stock.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: await fillWorkbook(await readFile(await template.path()), ['BX-1', 'MAIN', 'A', 4, 17.25, null, null]),
  });
  const [preview] = await Promise.all([
    page.waitForResponse((response) => response.request().method() === 'POST' &&
      new URL(response.url()).pathname.endsWith('/opening-stock/import-preview')),
    form.getByRole('button', { name: 'Preview file' }).click(),
  ]);
  expect(preview.status(), 'Opening stock preview response').toBe(200);
  await expect(form.getByText('Total opening value')).toContainText('17.2500 SAR');
  await expect(form.getByRole('cell', { name: 'MAIN / A' })).toBeVisible();
  await form.getByRole('button', { name: 'Create opening stock draft' }).click();
  await expect(form.getByRole('status')).toHaveText('Opening stock draft saved for review.');
  await form.getByRole('button', { name: 'Close import' }).click();
  const row = page.getByRole('row').filter({ hasText: 'Warehouse cutover' });
  await expect(row.getByRole('cell', { name: 'Draft', exact: true })).toBeVisible();
  await row.getByRole('button', { name: 'Details' }).click();
  const details = page.getByRole('region', { name: 'Stock document details' });
  await expect(details.getByText('Stock box', { exact: false })).toBeVisible();
  page.once('dialog', (dialog) => void dialog.accept());
  await details.getByRole('button', { name: 'Post stock document' }).click();
  await expect(details.getByText('Posted to the inventory journal')).toBeVisible();
  await expect(row.getByRole('cell', { name: 'Posted', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Stock inactivity', exact: true }).click();
  const inactive = page.getByRole('row').filter({ hasText: 'Stock box' });
  await expect(inactive.getByRole('cell', { name: '2026-01-01', exact: true })).toBeVisible();
  await expect(inactive.getByRole('cell', { name: 'MAIN / Rack A', exact: true })).toBeVisible();
  await page.getByLabel('Minimum inactive days').fill('36500');
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(inactive).toHaveCount(0);

  await page.getByRole('button', { name: 'Stock documents', exact: true }).click();
  await page.getByRole('button', { name: 'New stock document' }).click();
  const transfer = page.getByRole('form', { name: 'Stock document', exact: true });
  await transfer.getByLabel('Document type').selectOption('transfer');
  await transfer.getByLabel('Date', { exact: true }).fill('2026-01-02');
  await transfer.getByLabel('Reference').fill('Barcode transfer');
  const barcode = transfer.getByLabel('Scan barcode');
  await barcode.fill('4711');
  await barcode.press('Enter');
  await expect(transfer.getByRole('alert')).toHaveText('No active stock item could be found for this barcode.');
  await expect(transfer.getByLabel('Product', { exact: true })).toHaveValue('');
  await barcode.fill('00004711');
  await barcode.press('Enter');
  await expect(transfer.getByLabel('Product', { exact: true })).toHaveValue(product.id);
  await transfer.getByLabel('Quantity', { exact: true }).fill('1');
  await transfer.getByLabel('Source location').selectOption(origin.id);
  await transfer.getByLabel('Destination location').selectOption(destination.id);
  await transfer.getByRole('button', { name: 'Save stock draft' }).click();
  const transferRow = page.getByRole('row').filter({ hasText: 'Barcode transfer' });
  await expect(transferRow.getByRole('cell', { name: 'Draft', exact: true })).toBeVisible();
  await expect(details.getByText('Stock box')).toBeVisible();
  page.once('dialog', (dialog) => void dialog.accept());
  await details.getByRole('button', { name: 'Post stock document' }).click();
  await expect(transferRow.getByRole('cell', { name: 'Posted', exact: true })).toBeVisible();
  const balances = await request.get(path + '/inventory/balances?productId=' + product.id);
  expect(balances.status()).toBe(200);
  const rows = (await balances.json()).rows;
  expect(rows.map(({ locationId, onHand }) => [locationId, onHand])).toEqual(expect.arrayContaining([[origin.id, '3'], [destination.id, '1']]));
  const valuation = await request.get(path + '/inventory/valuation?productId=' + product.id);
  expect(valuation.status()).toBe(200);
  expect((await valuation.json()).rows).toMatchObject([{ quantity: '4', value: '17.25' }]);
  await page.getByRole('button', { name: 'Stock receipt aging', exact: true }).click();
  const agedSource = page.getByRole('row').filter({ hasText: 'MAIN / Rack A' });
  const agedDestination = page.getByRole('row').filter({ hasText: 'STAGE / Rack B' });
  await expect(agedSource.getByRole('cell')).toHaveText(['BX-1 · Stock box','MAIN / Rack A','3','2026-01-01','—','Opening stock']);
  await expect(agedDestination.getByRole('cell')).toHaveText(['BX-1 · Stock box','STAGE / Rack B','1','2026-01-01','—','Opening stock']);

  await page.getByRole('button', { name: 'Physical counts', exact: true }).click();
  await page.getByRole('button', { name: 'New physical count' }).click();
  const count = page.getByRole('form', { name: 'Physical count', exact: true });
  await count.getByLabel('Location', { exact: true }).selectOption(origin.id);
  const countBarcode = count.getByLabel('Scan barcode');
  await countBarcode.fill('00004711');
  await countBarcode.press('Enter');
  await expect(count.getByRole('status')).toHaveText('3');
  await countBarcode.fill('00004711');
  await countBarcode.press('Enter');
  await expect(countBarcode).toHaveValue('');
  await expect(count.getByRole('status')).toHaveText('3');
  await count.getByLabel('Date', { exact: true }).fill('2026-01-03');
  await count.getByLabel('Reference').fill('Barcode count');
  await count.getByLabel('Counted quantity').fill('3');
  await count.getByRole('button', { name: 'Post count' }).click();
  const postedCount = page.getByRole('row').filter({ hasText: 'Barcode count' });
  await expect(postedCount.getByRole('cell')).toHaveText(['Barcode count','2026-01-03','BX-1 · Stock box','MAIN / Rack A','3','3','0']);

  await create('/inventory/reorder-rules', {
    productId: product.id, locationId: destination.id, minimum: '2', target: '5', active: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Switch language' }).click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await page.getByRole('button', { name: 'تنبيهات نقص المخزون', exact: true }).click();
  const alerts = page.getByRole('region', { name: 'تنبيهات نقص المخزون', exact: true });
  const shortage = alerts.getByRole('row').filter({ hasText: 'STAGE / Rack B' });
  await expect(shortage).toContainText('Stock box');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByLabel('حالة التنبيه').focus();
  await page.keyboard.press('Tab');
  await expect(alerts).toBeFocused();
  await alerts.press('ArrowLeft');
  await expect.poll(() => alerts.evaluate((element) => element.scrollLeft)).toBeLessThan(0);
  await page.keyboard.press('Tab');
  const acknowledge = shortage.getByRole('button', { name: 'تحديد كمقروء' });
  await expect(acknowledge).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(shortage.getByRole('cell', { name: 'مقروء', exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'تنبيهات نقص المخزون', exact: true }).click();
  await expect(shortage.getByRole('cell', { name: 'مقروء', exact: true })).toBeVisible();
});
