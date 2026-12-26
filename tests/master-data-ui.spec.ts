import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { apiOrigin, browserOrigin, database, loginPage, password, post, verifiedFixture } from './auth-fixtures';
import { fillWorkbook } from './spreadsheet-fixture';

test.afterAll(async () => database.$disconnect());

test('workspace manages a contact and creates a stockable product from saved references', async ({ page, request }) => {
  const email = await verifiedFixture(request, 'company');
  expect((await post(request, 'company', 'login', { email, password })).status()).toBe(204);
  const onboard = await request.post(apiOrigin + '/api/v1/workspace/onboarding', {
    headers: { Origin: browserOrigin.company }, data: {
      idempotencyKey: randomUUID(), tenantName: 'Trade browser fixture',
      company: { name: 'Trade browser company', code: 'TRADE', baseCurrency: 'EGP', timeZone: 'Africa/Cairo', fiscalStartMonth: 1 },
      branch: { name: 'Main', code: 'MAIN' },
    },
  });
  expect(onboard.status()).toBe(201);
  await loginPage(page, 'company', email);
  await page.getByRole('button', { name: 'تبديل اللغة' }).click();

  const editor = page.getByRole('form', { name: 'New record' });
  const add = () => page.getByRole('button', { name: 'Add record' }).click();
  const save = () => editor.getByRole('button', { name: 'Save record' }).click();
  const cell = (name: string) => page.getByRole('cell', { name, exact: true });
  await page.getByRole('link', { name: 'Contacts', exact: true }).click();
  await page.getByRole('button', { name: 'Import contacts', exact: true }).click();
  const importer = page.getByRole('region', { name: 'Import contacts' });
  const csvHeader = 'code,name,customer,supplier,email,phone,taxNumber,paymentDays,creditLimit';
  const file = (row: string) => ({ name: 'contacts.csv', mimeType: 'text/csv', buffer: Buffer.from(csvHeader + '\n' + row + '\n') });
  await importer.getByLabel('CSV or Excel file').setInputFiles(file('BROKEN,Invalid contact,false,false,,,,0,'));
  await importer.getByRole('button', { name: 'Preview file' }).click();
  await expect(importer.getByRole('cell', { name: /Invalid fields/ })).toBeVisible();
  await expect(importer.getByRole('button', { name: 'Confirm import' })).toBeDisabled();
  await importer.getByLabel('CSV or Excel file').setInputFiles(file('IMPORT,جهة اتصال تجريبية,true,false,,,,30,'));
  await importer.getByRole('button', { name: 'Preview file' }).click();
  const preview = importer.getByRole('table', { name: 'Import preview' });
  await expect(preview.getByRole('cell', { name: 'Ready to import' })).toBeVisible();
  await page.setViewportSize({ width: 375, height: 780 });
  await page.getByRole('button', { name: 'Switch language' }).click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByRole('table', { name: 'معاينة الاستيراد' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.getByRole('button', { name: 'تبديل اللغة' }).click();
  await page.setViewportSize({ width: 1280, height: 720 });
  await importer.getByRole('button', { name: 'Confirm import' }).click();
  await expect(importer.getByRole('status')).toContainText('Added 1.');
  await importer.getByRole('button', { name: 'Close import' }).click();
  await expect(cell('جهة اتصال تجريبية')).toBeVisible();

  await add();
  await editor.getByLabel('Code', { exact: true }).fill('BOTH');
  await editor.getByLabel('Name', { exact: true }).fill('Browser trade partner');
  await editor.getByRole('checkbox', { name: 'Customer' }).check();
  await editor.getByRole('checkbox', { name: 'Supplier' }).check();
  await save();
  await expect(cell('Browser trade partner')).toBeVisible();
  await page.getByRole('row').filter({ has: cell('Browser trade partner') }).getByRole('button', { name: 'Details' }).click();
  await expect(page.getByRole('heading', { name: 'Activity history' })).toBeVisible();
  page.once('dialog', (dialog) => void dialog.accept());
  await page.getByRole('button', { name: 'Archive', exact: true }).click();
  await expect(cell('Browser trade partner')).toHaveCount(0);
  await page.getByRole('combobox', { name: 'Status', exact: true }).selectOption('archived');
  await expect(cell('Browser trade partner')).toBeVisible();

  await page.getByRole('link', { name: 'Product catalog', exact: true }).click();
  await page.getByRole('button', { name: 'Categories', exact: true }).click();
  await add();
  await editor.getByLabel('Code', { exact: true }).fill('TOOLS');
  await editor.getByLabel('Name', { exact: true }).fill('Tools');
  await save();
  await expect(cell('Tools')).toBeVisible();
  await page.getByRole('button', { name: 'Units of measure', exact: true }).click();
  await add();
  await editor.getByLabel('Code', { exact: true }).fill('EA');
  await editor.getByLabel('Name', { exact: true }).fill('Each');
  await save();
  await expect(cell('Each')).toBeVisible();

  await page.getByRole('button', { name: 'Product families', exact: true }).click();
  await add();
  await editor.getByLabel('Code', { exact: true }).fill('HAND-TOOLS');
  await editor.getByLabel('Name', { exact: true }).fill('Hand tools');
  await save();
  await expect(cell('Hand tools')).toBeVisible();

  await page.getByRole('button', { name: 'Products', exact: true }).click();
  await page.getByRole('button', { name: 'Import products', exact: true }).click();
  const productImport = page.getByRole('region', { name: 'Import products' });
  const [template] = await Promise.all([
    page.waitForEvent('download'), productImport.getByRole('link', { name: 'Download Excel template' }).click(),
  ]);
  expect(template.suggestedFilename()).toBe('products-template.xlsx');
  await productImport.getByLabel('CSV or Excel file').setInputFiles({
    name: 'products.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: await fillWorkbook(await readFile(await template.path()), ['IMPORT-SKU', 'Imported stock item', 'stockable', 'TOOLS', 'EA', '000999']),
  });
  await productImport.getByRole('button', { name: 'Preview file' }).click();
  await expect(productImport.getByRole('cell', { name: 'Ready to import' })).toBeVisible();
  await productImport.getByRole('button', { name: 'Confirm import' }).click();
  await expect(productImport.getByRole('status')).toContainText('Added 1.');
  await productImport.getByRole('button', { name: 'Close import' }).click();
  await expect(cell('Imported stock item')).toBeVisible();
  await add();
  await editor.getByLabel('SKU').fill('TOOL-200');
  await editor.getByLabel('Name', { exact: true }).fill('Browser stock item');
  await editor.getByRole('combobox', { name: 'Product type' }).selectOption('stockable');
  await editor.getByRole('combobox', { name: 'Category', exact: true }).selectOption({ label: 'TOOLS · Tools' });
  await editor.getByRole('combobox', { name: 'Base unit', exact: true }).selectOption({ label: 'EA · Each' });
  await editor.getByRole('combobox', { name: 'Product family', exact: true }).selectOption({ label: 'HAND-TOOLS · Hand tools' });
  await editor.getByRole('button', { name: 'Add attribute' }).click();
  await editor.getByLabel('Attribute key').fill('size');
  await editor.getByLabel('Attribute value').fill('Small');
  await save();
  const savedProduct = page.getByRole('row').filter({ has: cell('Browser stock item') });
  await expect(savedProduct.getByRole('cell', { name: 'Stockable', exact: true })).toBeVisible();
  await expect(savedProduct.getByRole('cell', { name: 'HAND-TOOLS · Hand tools', exact: true })).toBeVisible();
});
