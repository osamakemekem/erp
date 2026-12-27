import { randomUUID } from 'node:crypto';
import { expect, request as clients, test, type APIRequestContext } from '@playwright/test';
import { useChallenge } from '../apps/api/dist/auth/accounts.js';
import { apiOrigin, browserOrigin, capturedToken, database, fixture, organizationFixture, password, post, verifiedFixture } from './auth-fixtures';

test.afterAll(async () => database.$disconnect());

test('two Saudi distributors reconcile concurrent stock receipts and journal postings', async () => {
  const left = await clients.newContext();
  const right = await clients.newContext();
  const workspace = apiOrigin + '/api/v1/workspace';
  const headers = { Origin: browserOrigin.company };
  const reportPath = '/ledger/reports?from=2026-01-01&to=2026-01-31';

  async function load(client: APIRequestContext, tag: string, amounts: {
    total: string; openingQuantity: string; stockValue: string; receivableValue: string; payableValue: string;
  }) {
    const { total,openingQuantity,stockValue,receivableValue,payableValue } = amounts;
    const email = await fixture('company');
    await useChallenge(database, 'company', { kind: 'verify', token: await capturedToken('company', email, 'verify') });
    expect((await post(client, 'company', 'login', { email, password })).status()).toBe(204);
    await organizationFixture(email, {
      idempotencyKey: randomUUID(), tenantName: 'Saudi cutover fixture ' + tag,
      company: { name: 'Synthetic distributor ' + tag, code: 'TRADE', baseCurrency: 'SAR', timeZone: 'Asia/Riyadh', fiscalStartMonth: 1 },
      branch: { name: 'Riyadh', code: 'RUH' },
    });
    const { selection } = await (await client.get(workspace)).json();
    const company = workspace + '/tenants/' + selection.tenantId + '/companies/' + selection.companyId;
    const create = async (path: string, data: object) => {
      const response = await client.post(company + path, { headers, data });
      expect(response.status(), path).toBe(201);
      return response.json();
    };
    async function csv(path: string, body: object, count: number) {
      const preview = await client.post(company + path + '/import-preview', { headers, data: body });
      expect(preview.status(), path).toBe(200);
      expect(await preview.json()).toMatchObject({ canImport: true, rows: Array.from({ length: count }, () => ({ status: 'ready' })) });
      return create(path + '/import', body);
    }

    const contactFile = {
      csv: 'code,name,customer,supplier,email,phone,taxNumber,paymentDays,creditLimit\n'
        + 'CUSTOMER,عميل ' + tag + ',true,false,,,,30,\n'
        + 'SUPPLIER,مورد ' + tag + ',false,true,,,,15,\n',
    };
    expect(await csv('/master/contacts', contactFile, 2)).toEqual({ created: 2, existing: 0 });
    expect(await create('/master/contacts/import', contactFile)).toEqual({ created: 0, existing: 2 });
    await create('/master/categories', { code: 'PACK', name: 'Packaging', active: true });
    const unit = await create('/master/units', { code: 'EA', name: 'Each', precision: 0, active: true });
    expect(await csv('/master/products', { csv: 'sku,name,kind,categoryCode,unitCode,barcode\n'
      + 'BOX,عبوة ' + tag + ',stockable,PACK,EA,001234\n' }, 1)).toEqual({ created: 1, existing: 0 });
    const department = await create('/hr/departments', { code: 'OPS', name: 'Operations' });
    await create('/hr/positions', { code: 'WH', name: 'Warehouse clerk', departmentId: department.id });
    expect(await csv('/hr/employees', { csv: 'code,name,branchCode,positionCode,hiredOn,email,phone\n'
      + 'EMP,موظف ' + tag + ',RUH,WH,2026-01-01,,\n' }, 1)).toEqual({ created: 1, existing: 0 });
    const bank = await create('/ledger/accounts', { code: '1100', name: 'Bank', type: 'asset', parentId: null, postable: true });
    const equity = await create('/ledger/accounts', { code: '3100', name: 'Opening equity', type: 'equity', parentId: null, postable: true });
    const journal = await create('/ledger/journals', { code: 'OPEN', name: 'Opening journal', type: 'opening' });
    await create('/ledger/years', { name: 'Fiscal 2026', start: '2026-01-01' });
    const draft = await csv('/ledger/opening-balances', {
      date: '2026-01-01', description: 'Opening ledger ' + tag, journalId: journal.id, idempotencyKey: randomUUID(),
      csv: 'accountCode,debit,credit,costCenterCode\n1100,' + total + ',,\n3100,,' + total + ',\n',
    }, 2);
    expect(draft.status).toBe('draft');
    expect((await create('/ledger/entries/' + draft.id + '/post', {})).number).toBe('OPEN-000001');
    const initial = await client.get(company + reportPath);
    expect(initial.status()).toBe(200);
    expect((await initial.json()).trial).toEqual({ debit: total, credit: total });

    const asset = await create('/ledger/accounts', { code: '1200', name: 'Stock asset', type: 'asset', parentId: null, postable: true });
    const clearing = await create('/ledger/accounts', { code: '3200', name: 'Stock opening clearing', type: 'equity', parentId: null, postable: true });
    for (const [purpose, accountId] of [['stockAsset', asset.id], ['stockOpeningClearing', clearing.id]]) {
      expect((await client.patch(company + '/ledger/posting-accounts/' + purpose, { headers, data: { accountId } })).status()).toBe(200);
    }
    await create('/ledger/journals', { code: 'STK', name: 'Inventory journal', type: 'inventory' });
    const warehouse = await create('/inventory/warehouses', { code: 'RUH', name: 'Riyadh warehouse', branchId: selection.branchId });
    const location = await create('/inventory/locations', { code: 'BIN', name: 'Opening bin', warehouseId: warehouse.id });
    const openingStock = await csv('/inventory/opening-stock', {
      date: '2026-01-01', reference: 'Opening stock ' + tag, idempotencyKey: randomUUID(),
      csv: 'sku,warehouseCode,locationCode,quantity,inboundValue,traceCode,expiresOn\nBOX,RUH,BIN,'
        + openingQuantity + ',' + stockValue + ',,\n',
    }, 1);
    expect(openingStock.status).toBe('draft');
    const posted = await client.patch(company + '/inventory/documents/' + openingStock.id + '/post', { headers, data: {} });
    expect(posted.status()).toBe(200);
    expect(await posted.json()).toMatchObject({ status: 'posted', ledgerEntryId: expect.any(String) });

    const receivable = await create('/ledger/accounts',{ code:'1300',name:'Receivables',type:'asset',parentId:null,postable:true });
    const payable = await create('/ledger/accounts',{ code:'2100',name:'Payables',type:'liability',parentId:null,postable:true });
    for (const [purpose, accountId] of [['receivables', receivable.id], ['payables', payable.id]]) {
      expect((await client.patch(company + '/ledger/posting-accounts/' + purpose,{ headers,data:{ accountId } })).status()).toBe(200);
    }
    const openingTrade = await csv('/treasury/opening-items',{
      date:'2026-01-01',reference:'Opening trade items ' + tag,journalId:journal.id,clearingAccountId:equity.id,idempotencyKey:randomUUID(),
      csv:'kind,contactCode,sourceNumber,sourceDate,dueDate,amount\nreceivable,CUSTOMER,CUST-1,2025-12-23,2026-01-15,' + receivableValue
        + '\npayable,SUPPLIER,SUP-1,2025-12-24,2026-01-20,' + payableValue + '\n',
    },2);
    expect(openingTrade.status).toBe('draft');
    const postedTrade = await client.post(company + '/treasury/opening-items/' + openingTrade.id + '/post',{ headers,data:{} });
    expect(postedTrade.status()).toBe(200);
    expect(await postedTrade.json()).toMatchObject({ status:'posted',ledgerEntryId:expect.any(String) });
    async function prepareBurst() {
      const offset = await create('/ledger/accounts', { code: '2050', name: 'Goods received', type: 'liability', parentId: null, postable: true });
      expect((await client.patch(company + '/ledger/posting-accounts/goodsReceived', {
        headers, data: { accountId: offset.id },
      })).status()).toBe(200);
      const general = await create('/ledger/journals', { code: 'GEN', name: 'General', type: 'general' });
      const { rows: [product] } = await (await client.get(company + '/master/products')).json();
      const stockIds: string[] = [];
      const journalIds: string[] = [];
      for (let index = 1; index <= 4; index++) {
        const stock = await create('/inventory/documents', {
          idempotencyKey: randomUUID(), kind: 'receipt', date: '2026-01-10', reference: 'Capacity receipt ' + index,
          lines: [{ productId: product.id, unitId: unit.id, destinationId: location.id, quantity: '1', inboundValue: '10' }],
        });
        const entry = await create('/ledger/entries', {
          idempotencyKey: randomUUID(), date: '2026-01-10', description: 'Capacity journal ' + index,
          journalId: general.id, currency: 'SAR',
          lines: [{ accountId: bank.id, debit: '2.50', credit: '0' }, { accountId: equity.id, debit: '0', credit: '2.50' }],
        });
        stockIds.push(stock.id);
        journalIds.push(entry.id);
      }
      return async () => {
        const [receipts, entries] = await Promise.all([
          Promise.all([...stockIds, stockIds[0]].map(async (id) => {
            const started = performance.now();
            const response = await client.patch(company + '/inventory/documents/' + id + '/post', { headers, data: {} });
            expect(response.status(), 'stock receipt posting').toBe(200);
            const { ledgerEntryId, status } = await response.json();
            expect(status).toBe('posted');
            expect(ledgerEntryId).toEqual(expect.any(String));
            return { ledgerEntryId: ledgerEntryId as string, durationMs: performance.now() - started };
          })),
          Promise.all([...journalIds, journalIds[0]].map(async (id) => {
            const started = performance.now();
            const response = await client.post(company + '/ledger/entries/' + id + '/post', { headers, data: {} });
            expect(response.status(), 'direct journal posting').toBe(201);
            const { number, status } = await response.json();
            expect(status).toBe('posted');
            return { number: number as string, durationMs: performance.now() - started };
          })),
        ]);
        const stock = receipts.map(({ ledgerEntryId }) => ledgerEntryId);
        const journals = entries.map(({ number }) => number);
        expect(new Set(stock).size).toBe(4);
        expect(stock[4]).toBe(stock[0]);
        expect([...new Set(journals)].sort()).toEqual(['GEN-000001', 'GEN-000002', 'GEN-000003', 'GEN-000004']);
        expect(journals[4]).toBe(journals[0]);
        return { stock, durations: [...receipts, ...entries].map(({ durationMs }) => durationMs) };
      };
    }
    return { company, prepareBurst };
  }

  try {
    const [first,second] = await Promise.all([
      load(left,'أ',{ total:'125.2500',openingQuantity:'2',stockValue:'41.5000',receivableValue:'20.0000',payableValue:'12.0000' }),
      load(right,'ب',{ total:'842.7500',openingQuantity:'5',stockValue:'83.2500',receivableValue:'75.0000',payableValue:'37.0000' }),
    ]);
    for (const { client,company,other,tag,total,assets,equity,quantity,value,receivables,payables } of [
      { client:left,company:first.company,other:second.company,tag:'أ',total:'198.7500',assets:'186.7500',equity:'174.7500',quantity:'2',value:'41.5',
        receivables:'20.0000',payables:'12.0000' },
      { client:right,company:second.company,other:first.company,tag:'ب',total:'1038.0000',assets:'1001.0000',equity:'964.0000',quantity:'5',value:'83.25',
        receivables:'75.0000',payables:'37.0000' },
    ] as const) {
      const read = async (path: string) => {
        const response = await client.get(company + path);
        expect(response.status(), path).toBe(200);
        expect((await client.get(other + path)).status(), path).toBe(404);
        return response.json();
      };
      const contacts = await read('/master/contacts');
      expect(contacts.rows).toHaveLength(2);
      expect(contacts.rows).toEqual(expect.arrayContaining([
        expect.objectContaining({ code: 'CUSTOMER', name: 'عميل ' + tag }), expect.objectContaining({ code: 'SUPPLIER', name: 'مورد ' + tag }),
      ]));
      expect((await read('/master/products')).rows).toMatchObject([{ sku: 'BOX', name: 'عبوة ' + tag, barcode: '001234' }]);
      expect((await read('/hr/employees')).rows).toMatchObject([{ code: 'EMP', name: 'موظف ' + tag }]);
      expect((await read('/inventory/valuation')).rows).toMatchObject([{ quantity, value }]);
      expect((await read('/treasury/open?kind=collection&date=2026-01-31')).rows)
        .toMatchObject([{ number:'CUST-1',contactName:'عميل ' + tag,balance:receivables }]);
      expect((await read('/treasury/open?kind=payment&date=2026-01-31')).rows)
        .toMatchObject([{ number:'SUP-1',contactName:'مورد ' + tag,balance:payables }]);
      const report = await read(reportPath);
      expect(report).toMatchObject({ currency:'SAR',trial:{ debit:total,credit:total },balance:{ assets,liabilities:payables,equity } });
    }
    const postBursts = await Promise.all([first.prepareBurst(), second.prepareBurst()]);
    const started = performance.now();
    const [firstResult, secondResult] = await Promise.all(postBursts.map((run) => run()));
    const elapsed = performance.now() - started;

    for (const { client, company, stock, trial, assets, liabilities, equity, quantity, value } of [
      { client: left, company: first.company, stock: firstResult.stock,
        trial: '248.7500', assets: '236.7500', liabilities: '52.0000', equity: '184.7500', quantity: '6', value: '81.5' },
      { client: right, company: second.company, stock: secondResult.stock,
        trial: '1088.0000', assets: '1051.0000', liabilities: '77.0000', equity: '974.0000', quantity: '9', value: '123.25' },
    ]) {
      const [report, valuation, entries] = await Promise.all(
        [reportPath, '/inventory/valuation', '/ledger/entries'].map((route) => client.get(company + route)),
      );
      expect([report.status(), valuation.status(), entries.status()]).toEqual([200, 200, 200]);
      expect(await report.json()).toMatchObject({ trial: { debit: trial, credit: trial }, balance: { assets, liabilities, equity } });
      expect((await valuation.json()).rows).toMatchObject([{ quantity, value }]);
      const ledger = await entries.json();
      expect(ledger.total).toBe(11);
      expect(ledger.rows).toEqual(expect.arrayContaining([...new Set(stock)].map((id) => expect.objectContaining({ id, status: 'posted' }))));
      expect(ledger.rows.every(({ status }: { status: string }) => status === 'posted')).toBe(true);
    }
    const durations = [...firstResult.durations, ...secondResult.durations];
    console.log(JSON.stringify({
      event: 'verification.distributor.postingBurst', attempts: durations.length, tenants: 2,
      elapsedMs: Math.round(elapsed), maxRequestMs: Math.round(Math.max(...durations)),
    }));
  } finally {
    await left.dispose();
    await right.dispose();
  }
});

test('Saudi distributor reconciles one traced lot from purchase through sale, return and settlement', async ({ request }) => {
  const email = await verifiedFixture(request, 'company');
  expect((await post(request, 'company', 'login', { email, password })).status()).toBe(204);
  const headers = { Origin: browserOrigin.company };
  const workspace = apiOrigin + '/api/v1/workspace';
  const onboarding = await request.post(workspace + '/onboarding', { headers, data: {
    idempotencyKey: randomUUID(), tenantName: 'Synthetic Saudi distributor',
    company: { name: 'شركة التوزيع التجريبية', code: 'SA-DEMO', baseCurrency: 'SAR', timeZone: 'Asia/Riyadh', fiscalStartMonth: 1 },
    branch: { name: 'الرياض', code: 'RUH' },
  } });
  expect(onboarding.status()).toBe(201);
  const { selection } = await (await request.get(workspace)).json();
  const path = workspace + '/tenants/' + selection.tenantId + '/companies/' + selection.companyId;
  const date = '2026-01-20';
  const event = () => ({ idempotencyKey: randomUUID(), date });
  async function create(route: string, data: object) {
    const response = await request.post(path + route, { headers, data });
    expect(response.status(), route + ' ' + await response.text()).toBe(201);
    return response.json();
  }
  async function createOnceUnderContention(route: string, reference: string, payload: object) {
    const attempts = ['A', 'B'].map((suffix) => ({ ...payload, ...event(), reference: reference + ' ' + suffix }));
    const results = await Promise.all(attempts.map((data) => request.post(path + route, { headers, data })));
    expect(results.map((result) => result.status()).sort(), route).toEqual([201, 409]);
    const winner = results.findIndex((result) => result.status() === 201);
    const posted = await results[winner].json();
    expect((await create(route, attempts[winner])).id).toBe(posted.id);
    return posted;
  }
  async function change(route: string, data: object) {
    const response = await request.patch(path + route, { headers, data });
    expect(response.status(), route + ' ' + await response.text()).toBe(200);
  }
  async function read(route: string) {
    const response = await request.get(path + route);
    expect(response.status(), route).toBe(200);
    return response.json();
  }

  const account = (code: string, name: string, type: string) =>
    create('/ledger/accounts', { code, name, type, parentId: null, postable: true });
  const cashLedger = await account('1100', 'Cash', 'asset');
  const openingEquity = await account('3100', 'Opening equity', 'equity');
  for (const [purpose, code, name, type] of [
    ['stockAsset', '1200', 'Stock', 'asset'],
    ['receivables', '1300', 'Trade receivables', 'asset'],
    ['inputTax', '1400', 'Input VAT', 'asset'],
    ['goodsReceived', '2100', 'Goods received', 'liability'],
    ['payables', '2200', 'Trade payables', 'liability'],
    ['outputTax', '2300', 'Output VAT', 'liability'],
    ['salesRevenue', '4100', 'Sales', 'revenue'],
    ['costOfSales', '5100', 'Cost of sales', 'expense'],
  ]) {
    const { id: accountId } = await account(code, name, type);
    await change('/ledger/posting-accounts/' + purpose, { accountId });
  }
  const fiscal = await create('/ledger/years', { name: '2026', start: '2026-01-01' });
  const journal = (code: string, name: string, type: string) => create('/ledger/journals', { code, name, type });
  const opening = await journal('OPN', 'Opening', 'opening');
  const cashJournal = await journal('CSH', 'Cash', 'cash');
  const purchasing = await journal('PUR', 'Purchasing', 'purchases');
  const salesJournal = await journal('SAL', 'Sales', 'sales');
  await journal('INV', 'Inventory', 'inventory');
  const funding = await create('/ledger/entries', { ...event(), journalId: opening.id, currency: 'SAR', description: 'Synthetic opening funds',
    lines: [{ accountId: cashLedger.id, debit: '500', credit: '0' }, { accountId: openingEquity.id, debit: '0', credit: '500' }],
  });
  await create('/ledger/entries/' + funding.id + '/post', {});
  const cash = await create('/treasury/accounts', { ledgerAccountId: cashLedger.id, code: 'RUHCASH', name: 'Riyadh till', kind: 'cash' });
  const cashMethod = await create('/treasury/methods', { code: 'CSH', name: 'Cash', kind: 'cash' });

  const supplier = await create('/master/contacts', { code: 'SUPPLY', name: 'مورد تجريبي', supplier: true, customer: false, paymentDays: 30 });
  const buyer = { code: 'RETAIL', name: 'عميل تجريبي', taxNumber: 'FIXTURE-BUYER', customer: true, supplier: false, paymentDays: 30 };
  const customer = await create('/master/contacts', buyer);
  const warehouse = await create('/inventory/warehouses', { code: 'RUH', name: 'مستودع الرياض', branchId: selection.branchId });
  const location = await create('/inventory/locations', { code: 'STOCK', name: 'Stock', warehouseId: warehouse.id });
  const distributionBranch = await create('/branches', { code: 'RUH-D', name: 'Riyadh distribution' });
  const distributionWarehouse = await create('/inventory/warehouses', { code: 'DISPATCH', name: 'Distribution warehouse',
    branchId: distributionBranch.id });
  const dispatchLocation = await create('/inventory/locations', { code: 'OUTBOUND', name: 'Dispatch', warehouseId: distributionWarehouse.id });
  const category = await create('/master/categories', { code: 'PACK', name: 'Packaging' });
  const unit = await create('/master/units', { code: 'BOX', name: 'Box', precision: 0 });
  const tax = await create('/ledger/taxes', { code: 'VAT', name: 'Synthetic standard VAT', percent: '15', inclusive: false, active: true });
  const product = await create('/master/products', { sku: 'CARTON', name: 'صندوق كرتون', categoryId: category.id,
    unitId: unit.id, kind: 'stockable', taxId: tax.id });
  const item = { productId: product.id, unitId: unit.id };
  await change('/inventory/products/' + product.id + '/tracking-mode', { mode: 'lot' });

  const purchase = await create('/purchases/orders', { ...event(), supplierId: supplier.id, currency: 'SAR',
    lines: [{ ...item, quantity: '10', unitPrice: '40' }] });
  const purchasePath = '/purchases/orders/' + purchase.id;
  await change(purchasePath + '/decision', { status: 'submitted' });
  await change(purchasePath + '/decision', { status: 'approved' });
  const receiptInput = { ...event(), reference: 'RUH receipt', lines: [{
    orderLineId: purchase.lines[0].id, quantity: '10', locationId: location.id,
    traceInputs: [{ code: 'RUH-26-01', quantity: '10' }],
  }] };
  const receipt = await create(purchasePath + '/receipts', receiptInput);
  expect((await create(purchasePath + '/receipts', receiptInput)).id).toBe(receipt.id);
  const bill = await create(purchasePath + '/bills', { ...event(), reference: 'Supplier fixture bill', journalId: purchasing.id,
    lines: [{ receiptLineId: receipt.lines[0].id, quantity: '10' }] });
  expect(bill).toMatchObject({ net: '400', tax: '60', total: '460' });
  const transfer = await create('/inventory/documents', { ...event(), kind: 'transfer', reference: 'Move stock to distribution branch',
    lines: [{ ...item, sourceId: location.id, destinationId: dispatchLocation.id, quantity: '8',
      traceInputs: [{ code: 'RUH-26-01', quantity: '8' }] }] });
  await change('/inventory/documents/' + transfer.id + '/post', {});
  const transferred = await read('/inventory/documents/' + transfer.id);
  expect(transferred).toMatchObject({ ledgerEntryId: null,lines: [{ productId: product.id,
    traceMovements: [{ quantity: '8',traceCode: { code: 'RUH-26-01' } }] }] });

  const sales = '/sales/documents';
  const quote = await create(sales, { ...event(), kind: 'quote', validThrough: '2026-02-01', customerId: customer.id, currency: 'SAR',
    lines: [{ ...item, quantity: '8', unitPrice: '70' }] });
  await change(sales + '/' + quote.id + '/decision', { status: 'sent' });
  await change(sales + '/' + quote.id + '/decision', { status: 'accepted' });
  const order = await create(sales, { ...event(), kind: 'order', quoteId: quote.id });
  const orderPath = sales + '/' + order.id;
  await change(orderPath + '/decision', { status: 'submitted' });
  await change(orderPath + '/approve', { date, locations: { [order.lines[0].id]: dispatchLocation.id } });
  const shipment = await createOnceUnderContention(orderPath + '/deliveries', 'RUH dispatch', {
    lines: [{ lineId: order.lines[0].id, quantity: '6' }] });
  const shipmentStock = await read('/inventory/documents/' + shipment.stockDocumentId);
  const [shippedLot] = shipmentStock.lines[0].traceMovements;
  expect(shippedLot).toMatchObject({ quantity: '6', traceCode: { code: 'RUH-26-01' } });
  const marginPath = '/sales/margin?from=2026-01-01&to=2026-01-31';
  expect(await read(marginPath)).toMatchObject({ currency: 'SAR',total: 1,
    totals: { revenue: '0.0000',cost: '240.0000',grossMargin: '-240.0000' } });
  const dispatchBalance = '/inventory/balances?productId=' + product.id + '&locationId=' + dispatchLocation.id;
  expect(await read(dispatchBalance)).toMatchObject({ rows: [{ onHand: '2', reserved: '2' }] });
  await change(orderPath + '/cancel-approval', {});
  await change(orderPath + '/cancel-approval', {});
  const closedOrder = await read(orderPath);
  expect(closedOrder.row).toMatchObject({ id: order.id, status: 'cancelled' });
  expect(closedOrder.events.filter(({ status }) => status === 'cancelled')).toHaveLength(1);
  expect(await read(dispatchBalance)).toMatchObject({ rows: [{ onHand: '2', reserved: '0' }] });
  expect((await request.post(path + orderPath + '/deliveries', { headers, data: { ...event(), reference: 'Closed remainder',
    lines: [{ lineId: order.lines[0].id, quantity: '1' }] } })).status()).toBe(409);
  const sellerSettings = { name: 'شركة التوزيع التجريبية', code: 'SA-DEMO', baseCurrency: 'SAR',
    timeZone: 'Asia/Riyadh', fiscalStartMonth: 1, commercialRegistration: '00012345', taxRegistration: 'FIXTURE-TAX' };
  const firstSeller = { ...sellerSettings, addressCity: 'الرياض', addressPostalCode: '01111' };
  await change('', firstSeller);
  const branchPath = '/branches/' + distributionBranch.id;
  const branchSettings = { code: 'RUH-D', name: 'Riyadh distribution' };
  await change(branchPath, { ...branchSettings, addressCity: 'الرياض' });
  const invoice = await createOnceUnderContention(orderPath + '/invoices', 'Customer invoice fixture', { journalId: salesJournal.id,
    lines: [{ lineId: shipment.lines[0].id, quantity: '6' }] });
  expect(invoice).toMatchObject({ net: '420', tax: '63', total: '483', baseTotal: '483' });
  const returned = await create(orderPath + '/returns', { ...event(), reference: 'Two boxes returned',
    lines: [{ lineId: shipment.lines[0].id, quantity: '2', traceInputs: [{ code: 'RUH-26-01', quantity: '2' }] }] });
  const returnStock = await read('/inventory/documents/' + returned.stockDocumentId);
  expect(returnStock.lines[0].traceMovements).toMatchObject([{ quantity: '2', returnOfId: shippedLot.id }]);
  expect(await read(marginPath)).toMatchObject({ totals: { revenue: '420.0000',cost: '160.0000',grossMargin: '260.0000' } });
  await change('', { ...sellerSettings, addressCity: 'جدة', addressPostalCode: '02222' });
  await change(branchPath, { ...branchSettings, addressCity: 'الخرج' });
  await change('/master/contacts/' + customer.id, { ...buyer, taxNumber: 'UPDATED-FIXTURE-BUYER' });
  const credit = await createOnceUnderContention('/sales/invoices/' + invoice.id + '/credit-notes', 'Credit for two boxes', {
    journalId: salesJournal.id, lines: [{ lineId: returned.lines[0].id, quantity: '2' }] });
  expect(credit).toMatchObject({ originalInvoiceId: invoice.id, net: '140', tax: '21', total: '161' });
  const postedDocuments = (await read(orderPath)).invoices;
  expect(postedDocuments).toEqual(expect.arrayContaining([invoice.id, credit.id].map((id) =>
    expect.objectContaining({ id, buyerSnapshot: { name: buyer.name, taxNumber: buyer.taxNumber } }))));
  expect(postedDocuments).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: invoice.id, sellerSnapshot: { name: sellerSettings.name, commercialRegistration: '00012345',
      taxRegistration: 'FIXTURE-TAX', addressCity: 'الرياض', addressPostalCode: '01111' } }),
    expect.objectContaining({ id: credit.id, sellerSnapshot: { name: sellerSettings.name, commercialRegistration: '00012345',
      taxRegistration: 'FIXTURE-TAX', addressCity: 'جدة', addressPostalCode: '02222' } }),
  ]));
  expect(postedDocuments).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: invoice.id, currency: 'SAR', net: '420', tax: '63', total: '483',
      lines: [expect.objectContaining({ deliveryLineId: shipment.lines[0].id, quantity: '6', net: '420', tax: '63',
        stockBranchSnapshot: { id: distributionBranch.id, ...branchSettings, addressCity: 'الرياض' } })] }),
    expect.objectContaining({ id: credit.id, originalInvoiceId: invoice.id, currency: 'SAR', net: '140', tax: '21', total: '161',
      lines: [expect.objectContaining({ deliveryLineId: shipment.lines[0].id, quantity: '2', net: '140', tax: '21',
        stockBranchSnapshot: { id: distributionBranch.id, ...branchSettings, addressCity: 'الخرج' } })] }),
  ]));
  const margin = { revenue: '280.0000',cost: '160.0000',grossMargin: '120.0000' };
  expect(await read(marginPath + '&customerId=' + customer.id)).toMatchObject({ currency: 'SAR',total: 1,totals: margin,
    rows: [{ orderId: order.id, customerName: customer.name,...margin }] });
  expect(await read(marginPath + '&customerId=' + supplier.id)).toMatchObject({ total: 0,rows: [] });
  expect(await read('/sales/margin?from=2026-01-01&to=2026-01-19')).toMatchObject({ total: 0,rows: [] });

  const settle = (kind: string, reference: string, documentId: string, amount: string) =>
    create('/treasury/settlements', { ...event(), kind, reference, amount, accountId: cash.id,
      methodId: cashMethod.id, journalId: cashJournal.id, allocations: [{ documentId, amount }] });
  await settle('collection', 'Customer part payment', invoice.id, '200');
  await settle('payment', 'Supplier part payment', bill.id, '250');

  const [receivables, payables, stock, trace, ledger] = await Promise.all([
    read('/treasury/open?kind=collection&date=' + date),
    read('/treasury/open?kind=payment&date=' + date),
    read('/inventory/valuation?productId=' + product.id),
    read('/inventory/tracking-balances?productId=' + product.id),
    read('/ledger/reports?from=2026-01-01&to=2026-01-31'),
  ]);
  expect(receivables.rows).toMatchObject([{ id: invoice.id, booked: '483.0000', credits: '161.0000', applied: '200.0000', balance: '122.0000' }]);
  expect(payables.rows).toMatchObject([{ id: bill.id, booked: '460.0000', applied: '250.0000', balance: '210.0000' }]);
  expect(stock.rows).toMatchObject([{ productId: product.id, value: '240', quantity: '6' }]);
  expect(trace.rows).toHaveLength(2);
  expect(trace.rows).toEqual(expect.arrayContaining([
    expect.objectContaining({ code: 'RUH-26-01', locationId: location.id, quantity: '2.000000' }),
    expect.objectContaining({ code: 'RUH-26-01', locationId: dispatchLocation.id, quantity: '4.000000' }),
  ]));
  const receiptAge = await read('/inventory/receipt-aging?productId=' + product.id);
  expect(receiptAge).toMatchObject({ total: 2, rows: expect.arrayContaining([
    expect.objectContaining({ locationId: location.id, basis: 'trace', recordedOn: date, quantity: '2' }),
    expect.objectContaining({ locationId: dispatchLocation.id, basis: 'trace', recordedOn: date, quantity: '4' }),
  ]) });
  expect(ledger).toMatchObject({
    currency: 'SAR',
    profit: { revenue: '280.0000', expenses: '160.0000', net: '120.0000' },
    balance: { assets: '872.0000', liabilities: '252.0000', equity: '500.0000', earnings: '120.0000' },
  });
  expect(ledger.trial.debit).toBe(ledger.trial.credit);
  expect(Object.fromEntries(ledger.rows.map(({ code, closing }) => [code, closing]))).toMatchObject({
    '1100': '450.0000', '1200': '240.0000', '1300': '122.0000', '1400': '60.0000',
    '2100': '0.0000', '2200': '-210.0000', '2300': '-42.0000',
  });
  await settle('collection', 'Final customer payment', invoice.id, '122');
  const [closedReceivables, statement, closedLedger] = await Promise.all([
    read('/treasury/open?kind=collection&date=' + date),
    read('/treasury/statements?kind=collection&contactId=' + customer.id + '&from=2026-01-01&to=2026-01-31'),
    read('/ledger/reports?from=2026-01-01&to=2026-01-31'),
  ]);
  expect(closedReceivables.rows).toEqual([]);
  expect(statement).toMatchObject({ closing: '0.0000' });
  expect(statement.rows.map(({ amount }) => amount).sort()).toEqual(['-122.0000', '-161.0000', '-200.0000', '483.0000']);
  expect(closedLedger.trial.debit).toBe(closedLedger.trial.credit);
  expect(Object.fromEntries(closedLedger.rows.map(({ code, closing }) => [code, closing]))).toMatchObject({
    '1100': '572.0000', '1200': '240.0000', '1300': '0.0000', '2200': '-210.0000',
  });

  const roundingDate = '2026-02-15';
  const roundingEvent = () => ({ idempotencyKey: randomUUID(), date: roundingDate });
  const roundingOrder = await create(sales, {
    ...roundingEvent(), kind: 'order', customerId: customer.id, currency: 'SAR',
    lines: [{ ...item, quantity: '3', unitPrice: '1.2344' }],
  });
  expect(roundingOrder.lines).toMatchObject([{ net: '3.7032', tax: '0.5555', total: '4.2587' }]);
  const roundingPath = sales + '/' + roundingOrder.id;
  await change(roundingPath + '/decision', { status: 'submitted' });
  await change(roundingPath + '/approve', {
    date: roundingDate, locations: { [roundingOrder.lines[0].id]: dispatchLocation.id },
  });
  const roundingShipment = await create(roundingPath + '/deliveries', {
    ...roundingEvent(), reference: 'Split billing dispatch', lines: [{ lineId: roundingOrder.lines[0].id, quantity: '3' }],
  });
  const shipmentLineId = roundingShipment.lines[0].id;
  const invoicePart = (quantity: string) => create(roundingPath + '/invoices', {
    ...roundingEvent(), reference: 'Split billing ' + quantity, journalId: salesJournal.id,
    lines: [{ lineId: shipmentLineId, quantity }],
  });
  const firstPart = await invoicePart('2');
  const finalPart = await invoicePart('1');
  expect(firstPart).toMatchObject({ net: '2.4688', tax: '0.3703', total: '2.8391' });
  expect(finalPart).toMatchObject({ net: '1.2344', tax: '0.1852', total: '1.4196' });

  const creditBox = async (originalInvoiceId: string, sequence: number) => {
    const returnedBox = await create(roundingPath + '/returns', {
      ...roundingEvent(), reference: 'Split billing return ' + sequence,
      lines: [{ lineId: shipmentLineId, quantity: '1', traceInputs: [{ code: 'RUH-26-01', quantity: '1' }] }],
    });
    const route = '/sales/invoices/' + originalInvoiceId + '/credit-notes';
    const data = {
      ...roundingEvent(), reference: 'Split billing credit ' + sequence, journalId: salesJournal.id,
      lines: [{ lineId: returnedBox.lines[0].id, quantity: '1' }],
    };
    const note = await create(route, data);
    expect((await create(route, data)).id).toBe(note.id);
    return note;
  };
  const firstCredit = await creditBox(firstPart.id, 1);
  const completingCredit = await creditBox(firstPart.id, 2);
  expect(firstCredit).toMatchObject({ originalInvoiceId: firstPart.id, net: '1.2344', tax: '0.1852', total: '1.4196' });
  expect(completingCredit).toMatchObject({ originalInvoiceId: firstPart.id, net: '1.2344', tax: '0.1851', total: '1.4195' });
  const remaining = await read('/treasury/open?kind=collection&date=' + roundingDate);
  expect(remaining.rows).toMatchObject([{ id: finalPart.id, balance: '1.4196' }]);

  const finalCredit = await creditBox(finalPart.id, 3);
  expect(finalCredit).toMatchObject({ originalInvoiceId: finalPart.id, net: '1.2344', tax: '0.1852', total: '1.4196' });
  const [roundingLedger, roundingStock, roundingReceivables, roundingStatement, roundingDetails] = await Promise.all([
    read('/ledger/reports?from=2026-02-01&to=2026-02-28'),
    read('/inventory/valuation?productId=' + product.id),
    read('/treasury/open?kind=collection&date=' + roundingDate),
    read('/treasury/statements?kind=collection&contactId=' + customer.id + '&from=2026-02-01&to=2026-02-28'),
    read(roundingPath),
  ]);
  expect(roundingDetails.invoices).toHaveLength(5);
  expect(roundingReceivables.rows).toEqual([]);
  expect(roundingStatement).toMatchObject({ closing: '0.0000' });
  expect(roundingStatement.rows.map(({ amount }) => amount).sort()).toEqual([
    '-1.4195', '-1.4196', '-1.4196', '1.4196', '2.8391',
  ]);
  expect(roundingLedger.profit).toMatchObject({ revenue: '0.0000', expenses: '0.0000', net: '0.0000' });
  expect(roundingLedger.balance).toEqual(closedLedger.balance);
  expect(roundingLedger.trial.debit).toBe(roundingLedger.trial.credit);
  expect(roundingStock.rows).toMatchObject([{ productId: product.id, value: '240', quantity: '6' }]);

  const closeJournal = await journal('GEN', 'General ledger', 'general');
  const retainedEarnings = await account('3200', 'Retained earnings', 'equity');
  const closePath = '/ledger/years/' + fiscal.id;
  for (const period of fiscal.periods.slice(0, -1)) await create('/ledger/periods/' + period.id + '/close', {});
  const closing = { journalId: closeJournal.id, retainedEarningsId: retainedEarnings.id };
  const [closedYear, replayedClose] = await Promise.all([create(closePath + '/close', closing), create(closePath + '/close', closing)]);
  expect(closedYear.closedAt).toBeTruthy();
  expect(replayedClose.closedAt).toBe(closedYear.closedAt);
  expect(closedYear.periods.every(({ closedAt }) => Boolean(closedAt))).toBe(true);
  const closingEntries = await database.ledgerEntry.count({ where: { tenantId: selection.tenantId, companyId: selection.companyId,
    sourceType: 'fiscalClose', sourceId: fiscal.id, status: 'posted' } });
  expect(closingEntries).toBe(1);
  const [yearEnd, yearEndStock, yearEndPayables] = await Promise.all([
    read('/ledger/reports?from=2026-01-01&to=2026-12-31'),
    read('/inventory/valuation?productId=' + product.id),
    read('/treasury/open?kind=payment&date=2026-12-31'),
  ]);
  expect(yearEnd.profit.net).toBe('120.0000');
  expect(yearEnd.balance).toEqual({ assets: '872.0000', liabilities: '252.0000', equity: '620.0000', earnings: '0.0000' });
  expect(yearEnd.trial.debit).toBe(yearEnd.trial.credit);
  expect(Object.fromEntries(yearEnd.rows.map(({ code, closing }) => [code, closing]))).toMatchObject({
    '1200': '240.0000', '1300': '0.0000', '2200': '-210.0000', '3200': '-120.0000',
  });
  expect(yearEndStock.rows).toMatchObject([{ productId: product.id, value: '240', quantity: '6' }]);
  expect(yearEndPayables.rows).toMatchObject([{ id: bill.id, balance: '210.0000' }]);
});
