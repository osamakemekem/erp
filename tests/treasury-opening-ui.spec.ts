import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { useChallenge } from '../apps/api/dist/auth/accounts.js';
import { apiOrigin, browserOrigin, capturedToken, database, fixture, loginPage, organizationFixture, password, post } from './auth-fixtures';
import { fillWorkbook } from './spreadsheet-fixture';

test.afterAll(async () => database.$disconnect());

test('Treasury previews and posts an opening receivables workbook for customer aging', async ({ page, request }) => {
  const email = await fixture('company');
  await useChallenge(database,'company',{ kind:'verify',token:await capturedToken('company',email,'verify') });
  expect((await post(request,'company','login',{ email,password })).status()).toBe(204);
  await organizationFixture(email,{
    idempotencyKey:randomUUID(),tenantName:'Opening treasury browser fixture',
    company:{ name:'Opening treasury',code:'TRADE',baseCurrency:'SAR',timeZone:'Asia/Riyadh',fiscalStartMonth:1 },
    branch:{ name:'Main branch',code:'MAIN' },
  });
  const root = apiOrigin + '/api/v1/workspace';
  const { selection } = await (await request.get(root)).json();
  const path = root + '/tenants/' + selection.tenantId + '/companies/' + selection.companyId;
  const headers = { Origin:browserOrigin.company };
  const create = async (route: string,data: object) => {
    const response = await request.post(path + route,{ headers,data });
    expect(response.status(),route).toBe(201);
    return response.json();
  };
  const receivable = await create('/ledger/accounts',{ code:'1200',name:'Receivables',type:'asset',parentId:null,postable:true });
  const clearing = await create('/ledger/accounts',{ code:'3100',name:'Trade opening clearing',type:'equity',parentId:null,postable:true });
  const journal = await create('/ledger/journals',{ code:'OPEN',name:'Opening journal',type:'opening' });
  expect((await request.patch(path + '/ledger/posting-accounts/receivables',{ headers,data:{ accountId:receivable.id } })).status()).toBe(200);
  await create('/ledger/years',{ name:'2026 fiscal year',start:'2026-01-01' });
  await create('/master/contacts',{ code:'BUYER',name:'Opening buyer',customer:true,supplier:false });

  await loginPage(page,'company',email);
  await page.getByRole('button',{ name:'تبديل اللغة' }).click();
  await page.getByRole('link',{ name:'Treasury',exact:true }).click();
  await page.getByRole('button',{ name:'Import opening items' }).click();
  const form = page.getByRole('region',{ name:'Import opening items' });
  const [template] = await Promise.all([
    page.waitForEvent('download'),form.getByRole('link',{ name:'Download Excel template' }).click(),
  ]);
  expect(template.suggestedFilename()).toBe('opening-items-template.xlsx');
  await form.getByRole('combobox',{ name:'Opening journal' }).selectOption(journal.id);
  await form.getByRole('combobox',{ name:'Opening clearing account' }).selectOption(clearing.id);
  await form.getByLabel('Cutover date').fill('2026-01-07');
  await form.getByLabel('Reference',{ exact:true }).fill('Opening trade workbook');
  await form.getByLabel('CSV or Excel file').setInputFiles({
    name:'opening-items.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer:await fillWorkbook(await readFile(await template.path()),['receivable','BUYER','LEGACY-101',new Date('2025-12-20'),new Date('2026-01-20'),54.25]),
  });
  await form.getByRole('button',{ name:'Preview file' }).click();
  await expect(form.getByText('54.2500 SAR')).toBeVisible();
  await expect(form.getByRole('cell',{ name:'LEGACY-101' })).toBeVisible();
  await form.getByRole('button',{ name:'Create opening item draft' }).click();
  await expect(form.getByRole('status')).toHaveText('Opening item draft saved for review.');
  await form.getByRole('button',{ name:'Close import' }).click();
  const row = page.getByRole('row').filter({ hasText:'Opening trade workbook' });
  await expect(row.getByRole('cell',{ name:'Draft',exact:true })).toBeVisible();
  await row.getByRole('button',{ name:'Details' }).click();
  const details = page.getByRole('region',{ name:'Opening item details' });
  await expect(details.getByRole('cell',{ name:'2026-01-20' })).toBeVisible();
  page.once('dialog',(dialog) => void dialog.accept());
  await details.getByRole('button',{ name:'Post opening items' }).click();
  await expect(row.getByRole('cell',{ name:'Posted',exact:true })).toBeVisible();
  const aging = await request.get(path + '/treasury/open?kind=collection&date=2026-01-31');
  expect(aging.status()).toBe(200);
  expect(await aging.json()).toMatchObject({ rows:[{ number:'LEGACY-101',contactName:'Opening buyer',balance:'54.2500' }] });
});
