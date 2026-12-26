import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { apiOrigin, browserOrigin, database, loginPage, organizationFixture, password, post, verifiedFixture } from './auth-fixtures';

test.afterAll(async () => database.$disconnect());

test('purchasing workspace uses supplier prices and posts a receipt, bill and return', async ({ page, request }) => {
  const email = await verifiedFixture(request, 'company');
  expect((await post(request,'company','login',{ email,password })).status()).toBe(204);
  const root = apiOrigin + '/api/v1/workspace';
  const headers = { Origin: browserOrigin.company };
  await organizationFixture(email, {
    idempotencyKey: randomUUID(), tenantName: 'Purchasing browser fixture',
    company: { name:'Purchasing browser company',code:'BUY',baseCurrency:'EGP',timeZone:'Africa/Cairo',fiscalStartMonth:1 },
    branch: { name:'Main',code:'MAIN' },
  });
  const { selection } = await (await request.get(root)).json();
  const path = root + '/tenants/' + selection.tenantId + '/companies/' + selection.companyId;
  const create = async (route: string,data: object) => {
    const response = await request.post(path + route,{ headers,data });
    expect(response.status(),route).toBe(201);
    return response.json();
  };
  await create('/ledger/years',{ name:'2026 fiscal year',start:'2026-01-01' });
  const posting = [
    ['stockAsset','1200','Stock asset','asset'],
    ['goodsReceived','2100','Goods received','liability'],
    ['payables','2200','Supplier payables','liability'],
  ];
  for (const [purpose,code,name,type] of posting) {
    const account = await create('/ledger/accounts',{ code,name,type,parentId:null,postable:true });
    expect((await request.patch(path + '/ledger/posting-accounts/' + purpose,{ headers,data:{ accountId:account.id } })).status()).toBe(200);
  }
  await create('/ledger/journals',{ code:'INV',name:'Inventory journal',type:'inventory' });
  await create('/ledger/journals',{ code:'PUR',name:'Purchases journal',type:'purchases' });
  const unit = await create('/master/units',{ code:'EA',name:'Each',precision:0 });
  const category = await create('/master/categories',{ code:'BUY',name:'Purchased products' });
  await create('/master/products',{ sku:'BOX-PUR',name:'Receiving carton',categoryId:category.id,unitId:unit.id,kind:'stockable' });
  await create('/master/contacts',{ code:'VENDOR',name:'Browser supplier',customer:false,supplier:true });
  const warehouse = await create('/inventory/warehouses',{ code:'MAIN',name:'Main receiving' });
  await create('/inventory/locations',{ code:'DOCK',name:'Receiving dock',warehouseId:warehouse.id });

  await loginPage(page,'company',email);
  await page.getByRole('button',{ name:'تبديل اللغة' }).click();
  await page.getByRole('link',{ name:'Purchasing',exact:true }).click();
  await page.getByRole('button',{ name:'Supplier prices',exact:true }).click();
  const prices = page.getByRole('region',{ name:'Supplier prices',exact:true });
  await prices.getByRole('combobox',{ name:'Supplier',exact:true }).selectOption({ label:'VENDOR · Browser supplier' });
  await prices.getByRole('combobox',{ name:'Product',exact:true }).selectOption({ label:'BOX-PUR · Receiving carton' });
  const pricing = prices.getByRole('form',{ name:'Save supplier price' });
  await pricing.getByLabel('Effective from').fill('2026-01-01');
  await pricing.getByLabel('Unit price').fill('10');
  await pricing.getByRole('button',{ name:'Save price',exact:true }).click();
  await expect(prices.getByRole('cell',{ name:'10 EGP',exact:true })).toBeVisible();
  await page.getByRole('button',{ name:'Purchase orders',exact:true }).click();
  await page.getByRole('button',{ name:'New purchase order' }).click();
  const draft = page.getByRole('form',{ name:'New purchase order' });
  await draft.getByLabel('Date',{ exact:true }).fill('2026-01-20');
  await draft.getByLabel('Required date',{ exact:true }).fill('2026-01-20');
  await draft.getByRole('combobox',{ name:'Supplier',exact:true }).selectOption({ label:'VENDOR · Browser supplier' });
  await draft.getByRole('combobox',{ name:'Product',exact:true }).selectOption({ label:'BOX-PUR · Receiving carton' });
  await draft.getByLabel('Quantity',{ exact:true }).fill('3');
  await draft.getByRole('button',{ name:'Save document' }).click();

  const details = page.getByRole('region',{ name:'Purchasing record details' });
  await expect(details.getByRole('heading',{ name:/PO-2026-.*Draft/ })).toBeVisible();
  await details.getByRole('button',{ name:'Submit',exact:true }).click();
  await details.getByRole('button',{ name:'Approve',exact:true }).click();
  await expect(details.getByRole('heading',{ name:/PO-2026-.*Approved/ })).toBeVisible();
  await details.getByRole('button',{ name:'Post goods receipt' }).click();
  const receipt = page.getByRole('form',{ name:'Post goods receipt' });
  await receipt.getByLabel('Date',{ exact:true }).fill('2026-01-20');
  await receipt.getByLabel('Reference',{ exact:true }).fill('Browser partial receiving');
  await receipt.getByRole('checkbox',{ name:'Include line' }).check();
  await receipt.getByLabel('Quantity',{ exact:true }).fill('2');
  await receipt.getByRole('combobox',{ name:'Receiving location' }).selectOption({ label:'Main receiving / DOCK · Receiving dock' });
  await receipt.getByRole('button',{ name:'Post goods receipt' }).click();
  await expect(details.getByRole('heading',{ name:/GR-2026-.*Posted/ })).toBeVisible();
  await expect(details.getByText('Inventory movement linked')).toBeVisible();
  await details.getByRole('button',{ name:/Open purchase order/ }).click();
  await expect(details.getByRole('cell',{ name:'1.000000',exact:true })).toBeVisible();
  const postDocument = async (name: string, reference: string, heading: RegExp, reason?: string) => {
    await details.getByRole('button',{ name,exact:true }).click();
    const document = page.getByRole('form',{ name,exact:true });
    await document.getByLabel('Date',{ exact:true }).fill('2026-01-20');
    await document.getByLabel('Reference',{ exact:true }).fill(reference);
    if (reason) await document.getByLabel('Reason',{ exact:true }).fill(reason);
    await document.getByRole('checkbox',{ name:'Include line' }).check();
    await document.getByLabel('Quantity',{ exact:true }).fill('1');
    await document.getByRole('button',{ name,exact:true }).click();
    await expect(details.getByRole('heading',{ name:heading })).toBeVisible();
  };
  await postDocument('Post vendor bill','BROWSER-BILL',/VB-2026-.*Bill/);
  await expect(details.getByText('Posted to the purchases journal')).toBeVisible();
  await details.getByRole('button',{ name:/Open purchase order/ }).click();
  await postDocument('Post supplier return','BROWSER-RETURN',/PRT-2026-.*Posted/,'Damaged carton');
  await expect(details.getByText('Inventory movement linked')).toBeVisible();

  await page.getByRole('button',{ name:'Supplier delivery performance',exact:true }).click();
  const performance = page.getByRole('region',{ name:'Supplier delivery performance',exact:true });
  await performance.getByLabel('Order date from').fill('2026-01-01');
  await performance.getByLabel('Report through').fill('2026-01-21');
  await performance.getByRole('button',{ name:'Run report' }).click();
  const supplierRow = performance.getByRole('row').filter({ hasText:'Browser supplier' });
  await expect(supplierRow.getByRole('cell')).toHaveText(['Browser supplier','1','0','0','0','1','0']);
});
