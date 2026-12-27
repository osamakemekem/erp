import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, request as clients, test } from '@playwright/test';
import { processEInvoice } from '../apps/worker/dist/e-invoice-jobs.js';
import { PrismaClient } from '../packages/database/dist/index.js';
import { apiOrigin, browserOrigin, database, loginPage, organizationFixture, password, post, verifiedFixture } from './auth-fixtures';

test.afterAll(async () => database.$disconnect());

test('sales converts an accepted priced quotation into one audited sales order', async ({ page, request }) => {
  const email = await verifiedFixture(request,'company');
  expect((await post(request,'company','login',{ email,password })).status()).toBe(204);
  await organizationFixture(email,{
    idempotencyKey:randomUUID(),tenantName:'Sales fixture',
    company:{ name:'Sales company',code:'SELL',baseCurrency:'EGP',timeZone:'Africa/Cairo',fiscalStartMonth:1 },
    branch:{ name:'Main',code:'MAIN' },
  });
  const root = apiOrigin + '/api/v1/workspace';
  const headers = { Origin:browserOrigin.company };
  const { selection } = await (await request.get(root)).json();
  const path = root + '/tenants/' + selection.tenantId + '/companies/' + selection.companyId;
  const sales = path + '/sales/documents';
  const create = async (route: string,data: object) => {
    const result = await request.post(path + route,{ headers,data });
    expect(result.status(),route).toBe(201);
    return result.json();
  };
  const date = '2026-01-20';
  const customer = await create('/master/contacts',{ code:'BUYER',name:'Customer fixture',customer:true,supplier:false,paymentDays:30,creditLimit:'250' });
  await create('/ledger/years',{ name:'2026 fiscal year',start:'2026-01-01' });
  const unit = await create('/master/units',{ code:'EA',name:'Each',precision:0 });
  const category = await create('/master/categories',{ code:'SALE',name:'Sales services' });
  const tax = await create('/ledger/taxes',{ code:'VAT',name:'Sales tax',percent:'10',inclusive:false,active:true });
  const product = await create('/master/products',{ sku:'SETUP',name:'Setup service',categoryId:category.id,unitId:unit.id,kind:'service',taxId:tax.id });
  const priceList = await create('/master/price-lists',{ code:'RETAIL',name:'Retail prices',currency:'EGP' });
  const price = await create('/master/prices',{ listId:priceList.id,productId:product.id,amount:'100' });

  await loginPage(page,'company',email);
  await page.getByRole('button',{ name:'تبديل اللغة' }).click();
  await page.getByRole('link',{ name:'Sales',exact:true }).click();
  await page.getByRole('button',{ name:'Sales settings',exact:true }).click();
  const assignment = page.getByRole('form',{ name:'Customer price list' });
  await assignment.getByRole('combobox',{ name:'Customer',exact:true }).selectOption({ label:'BUYER · Customer fixture' });
  await assignment.getByRole('combobox',{ name:'Price list',exact:true }).selectOption({ label:'RETAIL · Retail prices' });
  await assignment.getByRole('button',{ name:'Save price list' }).click();
  await expect(page.getByText('Settings saved.',{ exact:true })).toBeVisible();
  const rates = page.getByRole('form',{ name:'Commission rate' });
  await rates.getByRole('combobox',{ name:'Team member',exact:true }).selectOption({ label:email });
  const ownerId = await rates.getByRole('combobox',{ name:'Team member',exact:true }).inputValue();
  await rates.getByLabel('Rate %',{ exact:true }).fill('10');
  await rates.getByRole('button',{ name:'Save rate' }).click();
  await expect(page.getByText('Settings saved.',{ exact:true })).toBeVisible();
  await page.getByRole('button',{ name:'Customer quotations',exact:true }).click();
  await page.getByRole('button',{ name:'New customer quotation' }).click();
  const draft = page.getByRole('form',{ name:'New customer quotation' });
  await draft.getByLabel('Date',{ exact:true }).fill(date);
  await draft.getByLabel('Valid through').fill('2026-02-20');
  await draft.getByRole('combobox',{ name:'Customer',exact:true }).selectOption({ label:'BUYER · Customer fixture' });
  await expect(draft.getByRole('combobox',{ name:'Price list',exact:true })).toHaveValue(priceList.id);
  await draft.getByRole('combobox',{ name:'Product',exact:true }).selectOption({ label:'SETUP · Setup service' });
  await draft.getByLabel('Quantity',{ exact:true }).fill('2');
  await draft.getByLabel('Discount %',{ exact:true }).fill('10');
  await draft.getByRole('button',{ name:'Save document' }).click();
  const detail = page.getByRole('region',{ name:'Sales document details' });
  await expect(detail.getByRole('heading',{ name:/SQ-2026-.*Draft/ })).toBeVisible();
  const quote = (await (await request.get(sales + '?kind=quote')).json()).rows[0];
  const quoteResult = page.getByRole('row').getByRole('button',{ name:quote.number,exact:true });
  await quoteResult.press('Enter');
  await expect(detail).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(detail.getByRole('button',{ name:'Mark as sent' })).toBeFocused();
  const conversion = { kind:'order',quoteId:quote.id,date,idempotencyKey:randomUUID() };
  expect((await request.post(sales,{ headers,data:conversion })).status()).toBe(409);
  await detail.getByRole('button',{ name:'Mark as sent' }).click();
  await detail.getByRole('button',{ name:'Record customer acceptance' }).click();
  await expect(detail.getByRole('heading',{ name:/SQ-2026-.*Accepted/ })).toBeVisible();
  expect((await request.post(sales,{ headers,data:{ ...conversion,date:'2026-02-21' } })).status()).toBe(409);
  expect((await request.patch(path + '/master/prices/' + price.id,{
    headers,data:{ listId:priceList.id,productId:product.id,amount:'125' },
  })).status()).toBe(200);

  await detail.getByRole('button',{ name:'Create order from quotation' }).click();
  await page.getByRole('form',{ name:'New sales order' }).getByRole('button',{ name:'Save document' }).click();
  await expect(detail.getByRole('heading',{ name:/SO-2026-.*Draft/ })).toBeVisible();
  await expect(detail.getByRole('cell',{ name:'198',exact:true })).toBeVisible();
  await detail.getByRole('button',{ name:'Submit order' }).click();
  await expect(detail.getByRole('heading',{ name:/SO-2026-.*Submitted/ })).toBeVisible();

  const order = (await (await request.get(sales + '?kind=order')).json()).rows[0];
  const stored = await (await request.get(sales + '/' + order.id)).json();
  expect(stored.row).toMatchObject({ customerId:customer.id,quoteId:quote.id,paymentDays:30,lines:[
    { unitPrice:'100',discountPercent:'10',net:'180',tax:'18',total:'198' },
  ] });
  expect(stored.events.map((event) => event.status)).toEqual(['submitted','draft']);
  expect((await request.post(sales,{ headers,data:conversion })).status()).toBe(409);
  expect((await (await request.get(sales + '/' + quote.id)).json()).row.status).toBe('converted');

  await detail.getByRole('button',{ name:'Approve sales order' }).click();
  const approval = detail.getByRole('form',{ name:'Approve sales order' });
  await approval.getByLabel('Approval date').fill(date);
  await approval.getByRole('button',{ name:'Approve',exact:true }).click();
  await expect(detail.getByRole('heading',{ name:/SO-2026-.*Approved/ })).toBeVisible();
  const directOrder = (customerId: string, productId: string, quantity: string, unitPrice: string) =>
    create('/sales/documents',{ kind:'order',idempotencyKey:randomUUID(),date,customerId,currency:'EGP',
      lines:[{ productId,unitId:unit.id,quantity,unitPrice }],
    });
  const submit = async (id: string) =>
    expect((await request.patch(sales + '/' + id + '/decision',{ headers,data:{ status:'submitted' } })).status()).toBe(200);
  const approve = (id: string, locations: Record<string,string> = {}) =>
    request.patch(sales + '/' + id + '/approve',{ headers,data:{ date,locations } });
  const cancel = (id: string) => request.patch(sales + '/' + id + '/cancel-approval',{ headers,data:{} });
  const aboveCredit = await directOrder(customer.id,product.id,'1','53');
  await submit(aboveCredit.id);
  expect((await approve(aboveCredit.id)).status()).toBe(409);
  expect((await cancel(order.id)).status()).toBe(200);
  expect((await approve(aboveCredit.id)).status()).toBe(200);
  expect((await approve(aboveCredit.id)).status()).toBe(200);

  const warehouse = await create('/inventory/warehouses',{ code:'SELL',name:'Sales warehouse',branchId:selection.branchId });
  const location = await create('/inventory/locations',{ code:'PICK',name:'Picking',warehouseId:warehouse.id });
  const stockable = await create('/master/products',{ sku:'STOCK',name:'Stock product',categoryId:category.id,unitId:unit.id,kind:'stockable',taxId:tax.id });
  expect((await request.patch(path + '/inventory/products/' + stockable.id + '/tracking-mode',{ headers,data:{ mode:'lot' } })).status()).toBe(200);
  for (const [purpose,code,name,type] of [
    ['stockAsset','1200','Stock asset','asset'],['goodsReceived','2100','Goods received','liability'],
    ['costOfSales','5100','Cost of sales','expense'],
    ['receivables','1300','Trade receivables','asset'],['salesRevenue','4100','Sales revenue','revenue'],
    ['outputTax','2300','Output tax','liability'],
  ]) {
    const account = await create('/ledger/accounts',{ code,name,type,parentId:null,postable:true });
    expect((await request.patch(path + '/ledger/posting-accounts/' + purpose,{ headers,data:{ accountId:account.id } })).status()).toBe(200);
  }
  await create('/ledger/journals',{ code:'INV',name:'Inventory journal',type:'inventory' });
  const journal = await create('/ledger/journals',{ code:'SAL',name:'Sales journal',type:'sales' });
  const intake = await create('/inventory/documents',{ idempotencyKey:randomUUID(),kind:'receipt',reference:'Initial stock',date,lines:[
    { productId:stockable.id,unitId:unit.id,quantity:'5',destinationId:location.id,inboundValue:'50',
      traceInputs:[{ code:'SELL-LOT',quantity:'5',expiresOn:'2026-12-31' }] },
  ] });
  expect((await request.patch(path + '/inventory/documents/' + intake.id + '/post',{ headers,data:{} })).status()).toBe(200);
  const stockOrders = await Promise.all([
    directOrder(customer.id,stockable.id,'4','20'),
    directOrder(customer.id,stockable.id,'4','20'),
  ]);
  await Promise.all(stockOrders.map(({ id }) => submit(id)));
  const attempts = await Promise.all(stockOrders.map((row) => approve(row.id,{ [row.lines[0].id]:location.id })));
  expect(attempts.map((response) => response.status()).sort()).toEqual([200,409]);
  const reserved = await attempts.find((response) => response.status() === 200)!.json();
  const rejected = stockOrders.find((row) => row.id !== reserved.id)!;
  const balance = async () => (await (await request.get(path + '/inventory/balances')).json()).rows[0];
  expect(await balance()).toMatchObject({ onHand:'5',reserved:'4' });
  const release = await request.patch(path + '/inventory/reservations/' + reserved.lines[0].reservationId + '/release',{ headers,data:{} });
  expect(release.status()).toBe(409);
  expect((await cancel(reserved.id)).status()).toBe(200);
  expect(await balance()).toMatchObject({ onHand:'5',reserved:'0' });
  expect((await approve(rejected.id,{ [rejected.lines[0].id]:location.id })).status()).toBe(200);

  const deliveries = sales + '/' + rejected.id + '/deliveries';
  const shipment = { idempotencyKey:randomUUID(),date,reference:'Partial delivery',lines:[{ lineId:rejected.lines[0].id,quantity:'3' }] };
  const delivered = await request.post(deliveries,{ headers,data:shipment });
  expect(delivered.status()).toBe(201);
  const delivery = await delivered.json();
  expect(delivery.stockDocumentId).toBeTruthy();
  expect((await (await request.post(deliveries,{ headers,data:shipment })).json()).id).toBe(delivery.id);
  expect((await request.post(deliveries,{ headers,data:{ ...shipment,idempotencyKey:randomUUID() } })).status()).toBe(409);
  expect(await balance()).toMatchObject({ onHand:'2',reserved:'1' });
  expect((await cancel(rejected.id)).status()).toBe(200);
  expect(await balance()).toMatchObject({ onHand:'2',reserved:'0' });
  expect((await request.post(deliveries,{ headers,data:{ ...shipment,idempotencyKey:randomUUID(),lines:[
    { lineId:rejected.lines[0].id,quantity:'1' },
  ] } })).status()).toBe(409);
  const deliveryStock = await database.stockDocument.findUniqueOrThrow({ where:{ id:delivery.stockDocumentId } });
  expect(deliveryStock.ledgerEntryId).toBeTruthy();
  const deliveryTrace = await (await request.get(path + '/inventory/documents/' + delivery.stockDocumentId)).json();
  expect(deliveryTrace.lines[0].traceMovements).toMatchObject([{ quantity:'3',traceCode:{ code:'SELL-LOT' } }]);
  const invoiceRoute = sales + '/' + rejected.id + '/invoices';
  const invoiceInput = { idempotencyKey:randomUUID(),date,reference:'Invoice issued',journalId:journal.id,
    lines:[{ lineId:delivery.lines[0].id,quantity:'3' }] };
  const response = await request.post(invoiceRoute,{ headers,data:invoiceInput });
  expect(response.status()).toBe(201);
  const invoice = await response.json();
  expect(invoice).toMatchObject({ net:'60',tax:'6',total:'66',baseTotal:'66',dueDate:'2026-02-19T00:00:00.000Z' });
  expect(invoice.commission).toMatchObject({ actorId:ownerId,percent:'10',baseNet:'60',amount:'6' });
  expect(invoice.ledgerEntryId).toBeTruthy();
  expect((await (await request.post(invoiceRoute,{ headers,data:invoiceInput })).json()).id).toBe(invoice.id);
  expect((await request.post(invoiceRoute,{ headers,data:{ ...invoiceInput,idempotencyKey:randomUUID() } })).status()).toBe(409);
  expect((await request.patch(path + '/sales/commission-members/' + ownerId + '/rate',{ headers,data:{ percent:'20' } })).status()).toBe(200);
  const returnInput = { idempotencyKey:randomUUID(),date,reference:'One unit returned',
    lines:[{ lineId:delivery.lines[0].id,quantity:'1',traceInputs:[{ code:'SELL-LOT',quantity:'1' }] }] };
  const returned = await request.post(sales + '/' + rejected.id + '/returns',{ headers,data:returnInput });
  expect(returned.status()).toBe(201);
  const returnDocument = await returned.json();
  expect(returnDocument.stockDocumentId).toBeTruthy();
  const returnedTrace = await (await request.get(path + '/inventory/documents/' + returnDocument.stockDocumentId)).json();
  expect(returnedTrace.lines[0].traceMovements).toMatchObject([{ quantity:'1',returnOfId:deliveryTrace.lines[0].traceMovements[0].id }]);
  expect(await balance()).toMatchObject({ onHand:'3',reserved:'0' });
  const valuation = await (await request.get(path + '/inventory/valuation')).json();
  expect(valuation.rows[0]).toMatchObject({ productId:stockable.id,quantity:'3',value:'30' });
  const report = await (await request.get(path + '/ledger/reports?from=2026-01-01&to=2026-01-31')).json();
  expect(report.balance.assets).toBe('96.0000');

  await page.reload();
  await page.getByRole('link',{ name:'Sales',exact:true }).click();
  await page.getByRole('button',{ name:'Sales orders',exact:true }).click();
  await page.getByRole('button',{ name:rejected.number,exact:true }).click();
  await detail.getByRole('button',{ name:new RegExp('Post credit note · ' + invoice.number) }).click();
  const creditForm = detail.getByRole('form',{ name:'Post credit note' });
  await creditForm.getByLabel('Date',{ exact:true }).fill(date);
  await creditForm.getByLabel('Reference',{ exact:true }).fill('Credit for returned unit');
  await creditForm.getByRole('checkbox',{ name:'Include line' }).check();
  await creditForm.getByRole('button',{ name:'Post credit note',exact:true }).click();
  const postedDocuments = detail.getByRole('region', { name: 'Invoices and credit notes' });
  await expect(postedDocuments.locator('summary').filter({ hasText: /CN-2026-/ })).toBeVisible();
  const refreshed = await (await request.get(sales + '/' + rejected.id)).json();
  const credit = refreshed.invoices.find(({ kind }) => kind === 'creditNote');
  expect(credit).toMatchObject({
    originalInvoiceId:invoice.id,net:'20',tax:'2',total:'22',commission:{ actorId:ownerId,percent:'10',baseNet:'-20',amount:'-2' },
  });
  await postedDocuments.locator('summary').filter({ hasText: invoice.number }).click();
  const invoiceAmounts = postedDocuments.getByRole('region', { name: 'Posted amounts · ' + invoice.number });
  await expect(invoiceAmounts.getByRole('row').filter({ hasText: 'Stock product' }).getByRole('cell'))
    .toHaveText(['3 EA', '60 EGP', '6 EGP']);
  await expect(invoiceAmounts.getByRole('row', { name: /Document totals/ }).getByRole('cell')).toHaveText(['60 EGP', '6 EGP']);
  await postedDocuments.locator('summary').filter({ hasText: credit.number }).press('Enter');
  const creditAmounts = postedDocuments.getByRole('region', { name: 'Posted amounts · ' + credit.number });
  await expect(creditAmounts.getByRole('row').filter({ hasText: 'Stock product' }).getByRole('cell'))
    .toHaveText(['1 EA', '20 EGP', '2 EGP']);
  const creditRecord = postedDocuments.getByRole('listitem').filter({
    has: page.getByRole('region', { name: 'Posted amounts · ' + credit.number }),
  });
  await expect(creditRecord.getByText(/Original invoice/)).toContainText(invoice.number);
  await expect(creditRecord).toContainText('22 EGP');
  const review = page.waitForEvent('download');
  await creditRecord.getByRole('button', { name: 'Download for internal review' }).click();
  const downloaded = await review;
  expect(downloaded.suggestedFilename()).toBe(credit.number + '-internal-review.json');
  const file = JSON.parse(await readFile(await downloaded.path(), 'utf8'));
  expect(file).toMatchObject({
    formatVersion: 1, purpose: 'internal-review', kind: 'creditNote', number: credit.number,
    originalInvoice: invoice.number, date, currency: 'EGP', net: '20', tax: '2', total: '22',
    seller: credit.sellerSnapshot, buyer: credit.buyerSnapshot,
    lines: [{ sku: 'STOCK', name: 'Stock product', unit: 'EA', quantity: '1', net: '20', tax: '2',
      stockBranch: credit.lines[0].stockBranchSnapshot }],
  });
  expect(file).not.toHaveProperty('eInvoices');

  const desktopViewport = page.viewportSize()!;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Switch language' }).click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  const arabicAmounts = page.getByRole('region', { name: 'المبالغ المرحلة · ' + credit.number });
  await expect(arabicAmounts.getByRole('columnheader', { name: 'الضريبة' })).toBeVisible();
  await expect(arabicAmounts.getByRole('row', { name: /إجمالي المستند/ }).getByRole('cell')).toHaveText(['20 EGP', '2 EGP']);
  const printPopup = page.waitForEvent('popup');
  await arabicAmounts.locator('xpath=ancestor::details').getByRole('button', { name: 'فتح نسخة للطباعة' }).click();
  const printable = await printPopup;
  await expect(printable.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(printable.getByRole('heading', { name: 'نسخة للمراجعة الداخلية' })).toBeVisible();
  await expect(printable.getByText(/الفاتورة الأصلية/)).toContainText(invoice.number);
  await expect(printable.getByText(/المبلغ الإجمالي/)).toContainText('22 EGP');
  await expect(printable.getByRole('row', { name: /إجمالي المستند/ }).getByRole('cell')).toHaveText(['20 EGP', '2 EGP']);
  await expect(printable.getByRole('button', { name: 'طباعة', exact: true })).toBeVisible();
  await printable.emulateMedia({ media: 'print' });
  await expect(printable.getByRole('button', { name: 'طباعة', exact: true })).toBeHidden();
  await printable.close();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByRole('button', { name: 'تبديل اللغة' }).click();
  await page.setViewportSize(desktopViewport);
  expect((await request.post(path + '/sales/invoices/' + invoice.id + '/credit-notes',{ headers,data:{
    ...invoiceInput,idempotencyKey:randomUUID(),lines:[{ lineId:returnDocument.lines[0].id,quantity:'1' }],
  } })).status()).toBe(409);
  const corrected = await (await request.get(path + '/ledger/reports?from=2026-01-01&to=2026-01-31')).json();
  expect(corrected.balance.assets).toBe('74.0000');
  await expect(database.salesInvoice.update({ where:{ id:invoice.id },data:{ reference:'Changed invoice' } })).rejects.toThrow('immutable');

  const signedFixture = {
    internalID:invoice.number,documentType:'i',issuer:{ id:'123456789' },totalAmount:66,
    signatures:[{ signatureType:'I',value:'test-fixture-signature' }],
  };
  const etaRoute = path + '/sales/invoices/' + invoice.id + '/e-invoices';
  expect((await request.post(etaRoute,{ headers,data:{
    mode:'preprod',signedDocument:JSON.stringify({ ...signedFixture,totalAmount:67 }),
  } })).status()).toBe(409);
  await detail.getByRole('button',{ name:'Submit to ETA · ' + invoice.number,exact:true }).click();
  const etaForm = detail.getByRole('form',{ name:'Submit to ETA' });
  const signedDocument = JSON.stringify(signedFixture,null,2);
  await etaForm.getByRole('combobox',{ name:'Submission environment' }).selectOption('preprod');
  await etaForm.getByLabel('Signed JSON document').fill(signedDocument);
  await etaForm.getByRole('button',{ name:'Queue submission' }).click();
  await expect(detail.getByText('Test environment · Queued')).toBeVisible();
  const repeated = await request.post(etaRoute,{ headers,data:{ mode:'preprod',signedDocument } });
  expect(repeated.status()).toBe(201);
  const eta = await repeated.json();
  expect(eta.signedDocument).toBeUndefined();
  let sent = 0;
  const reference = { submissionId:'TESTSUBMISSION001',documentId:'TESTDOCUMENT001' };
  const provider = {
    async submit(internalId: string, document: string) {
      sent++;
      expect(internalId).toBe(invoice.number);
      expect(document).toBe(signedDocument);
      return { state:'submitted',reference } as const;
    },
    async status(input: typeof reference) {
      expect(input).toEqual(reference);
      return { state:'valid' } as const;
    },
  };
  const settings = { tenantId:selection.tenantId,companyId:selection.companyId,mode:'preprod' as const,issuerId:'123456789' };
  const etaDatabaseUrl = process.env.ERP_ETA_DATABASE_URL;
  const etaWorker = etaDatabaseUrl ? new PrismaClient({ datasourceUrl: etaDatabaseUrl }) : database;
  try {
    if (etaDatabaseUrl) {
      const login = new URL(etaDatabaseUrl).username;
      await database.etaWorkerScope.create({ data:{ login,tenantId:settings.tenantId,companyId:settings.companyId,mode:settings.mode } });
      const source = await database.salesEInvoiceSubmission.findUniqueOrThrow({ where:{ id:eta.id },select:{ submittedById:true } });
      const otherMode = await database.salesEInvoiceSubmission.create({ data:{ tenantId:settings.tenantId,companyId:settings.companyId,
        invoiceId:invoice.id,provider:'eta',mode:'production',signedDocument,submittedById:source.submittedById } });
      await processEInvoice(etaWorker,{ ...settings,mode:'production' },provider);
      expect(sent).toBe(0);
      expect(await database.salesEInvoiceSubmission.findUniqueOrThrow({ where:{ id:otherMode.id } })).toMatchObject({ state:'queued',attempts:0 });
    }
    await Promise.all([processEInvoice(etaWorker,settings,provider),processEInvoice(etaWorker,settings,provider)]);
    expect(sent).toBe(1);
    const queued = await database.salesEInvoiceSubmission.findUniqueOrThrow({ where:{ id:eta.id } });
    expect(queued).toMatchObject({ state:'submitted',...reference });
    await database.salesEInvoiceSubmission.update({ where:{ id:eta.id },data:{ nextAttemptAt:new Date(0) } });
    await processEInvoice(etaWorker,settings,provider);
  } finally {
    if (etaDatabaseUrl) await etaWorker.$disconnect();
  }
  await detail.getByRole('button',{ name:'Refresh submission status' }).click();
  await expect(detail.getByText(reference.documentId,{ exact:true })).toBeVisible();

  const cashLedger = await create('/ledger/accounts',{ code:'1000',name:'Collection till',type:'asset',parentId:null,postable:true });
  const cashJournal = await create('/ledger/journals',{ code:'CSH',name:'Cash collection journal',type:'cash' });
  const cash = await create('/treasury/accounts',{ ledgerAccountId:cashLedger.id,code:'TILL',name:'Sales till',kind:'cash' });
  const method = await create('/treasury/methods',{ code:'CSH',name:'Cash tender',kind:'cash' });
  const cashDate = '2026-03-10';
  const outstanding = async (day: string) => {
    const response = await request.get(path + '/treasury/open?kind=collection&date=' + day);
    expect(response.status()).toBe(200);
    return response;
  };
  expect((await (await outstanding(cashDate)).json()).rows).toEqual([
    expect.objectContaining({ id:invoice.id,balance:'44.0000' }),
  ]);
  await page.getByRole('link',{ name:'Treasury',exact:true }).click();
  await page.getByRole('button',{ name:'Customer collection',exact:true }).click();
  const collection = page.getByRole('form',{ name:'Customer collection',exact:true });
  await collection.getByLabel('Date',{ exact:true }).fill(cashDate);
  await collection.getByLabel('Reference',{ exact:true }).fill('Partial customer collection');
  await collection.getByRole('combobox',{ name:'Treasury account' }).selectOption(cash.id);
  await collection.getByRole('combobox',{ name:'Payment method' }).selectOption(method.id);
  await collection.getByRole('combobox',{ name:'Journal' }).selectOption(cashJournal.id);
  await collection.getByRole('checkbox',{ name:new RegExp(invoice.number) }).check();
  await collection.getByLabel(new RegExp('Amount · ' + invoice.number)).fill('20');
  await collection.getByRole('button',{ name:'Post',exact:true }).click();
  await expect(page.getByRole('cell',{ name:/CR-2026-.*Partial customer collection/ })).toBeVisible();
  const aged = await (await outstanding(cashDate)).json();
  expect(aged.rows[0]).toMatchObject({ id:invoice.id,applied:'20.0000',balance:'24.0000' });
  expect(aged.totals).toMatchObject({ days30:'24.0000',total:'24.0000' });
  expect((await (await outstanding(date)).json()).rows[0].balance).toBe('44.0000');
  const { rows:[postedCollection] } = await (await request.get(path + '/treasury/settlements')).json();
  expect(postedCollection).toMatchObject({ amount:'20',allocations:[{ invoiceId:invoice.id,amount:'20' }] });
  const over = await request.post(path + '/treasury/settlements',{ headers,data:{
    idempotencyKey:randomUUID(),date:cashDate,reference:'Over-allocation',kind:'collection',accountId:cash.id,methodId:method.id,
    journalId:cashJournal.id,amount:'25',allocations:[{ documentId:invoice.id,amount:'25' }],
  } });
  expect(over.status()).toBe(409);
  await create('/treasury/settlements/' + postedCollection.id + '/reverse',{ idempotencyKey:randomUUID(),date:cashDate,reference:'Collection reversed' });
  expect((await (await outstanding(cashDate)).json()).rows[0].balance).toBe('44.0000');
  const statementPath = path + '/treasury/statements?kind=collection&contactId=' + customer.id + '&from=2026-01-01&to=' + cashDate;
  const statement = await request.get(statementPath);
  expect(statement.status()).toBe(200);
  expect(await statement.json()).toMatchObject({ opening:'0',closing:'44.0000',total:4 });
  const statementUI = page.getByRole('region',{ name:'Contact statements' });
  await statementUI.getByLabel('From date').fill('2026-01-01');
  await statementUI.getByLabel('Through date').fill(cashDate);
  await statementUI.getByRole('combobox',{ name:'Contact',exact:true }).selectOption(customer.id);
  await expect(statementUI.getByRole('cell',{ name:/Collection reversed/ })).toBeVisible();

  const service = await request.post(sales + '/' + aboveCredit.id + '/deliveries',{ headers,data:{
    idempotencyKey:randomUUID(),date,reference:'Service provided',lines:[{ lineId:aboveCredit.lines[0].id,quantity:'1' }],
  } });
  expect(service.status()).toBe(201);
  expect((await service.json()).stockDocumentId).toBeNull();

  await page.getByRole('link',{ name:'Sales',exact:true }).click();
  await page.getByRole('button',{ name:'Sales gross margin',exact:true }).click();
  const margin = page.getByRole('region',{ name:'Sales gross margin' });
  await margin.getByLabel('From date').fill('2026-01-01');
  await margin.getByLabel('Through date').fill('2026-01-31');
  await margin.getByRole('combobox',{ name:'Customer',exact:true }).selectOption(customer.id);
  await margin.getByRole('button',{ name:'Run report' }).click();
  const orderMargin = margin.getByRole('row').filter({ hasText:rejected.number });
  await expect(orderMargin.getByRole('cell')).toHaveText([customer.name,'40.0000 EGP','20.0000 EGP','20.0000 EGP']);
  const periodTotal = margin.getByRole('row').filter({ hasText:'Period total' });
  await expect(periodTotal.getByRole('cell')).toHaveText(['40.0000 EGP','20.0000 EGP','20.0000 EGP']);

  const outside = await clients.newContext();
  try {
    const outsideEmail = await verifiedFixture(outside,'company');
    expect((await post(outside,'company','login',{ email:outsideEmail,password })).status()).toBe(204);
    expect((await outside.get(sales + '/' + order.id)).status()).toBe(404);
  } finally {
    await outside.dispose();
  }
});
