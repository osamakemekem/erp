import { randomUUID } from 'node:crypto';
import { expect, request as clients, test } from '@playwright/test';
import { openCapture } from '../apps/api/dist/auth/crypto.js';
import { apiOrigin, browserOrigin, database, organizationFixture, password, post, verifiedFixture } from './auth-fixtures';

const root = apiOrigin + '/api/v1/workspace';
const headers = { Origin: browserOrigin.company };
const company = { name: 'Purchase company', code: 'BUY', baseCurrency: 'EGP', timeZone: 'Africa/Cairo', fiscalStartMonth: 1 };
const date = '2026-01-20';

test.afterAll(async () => database.$disconnect());

test('approved purchases connect partial receipts, service billing, unit price variance, returns and supplier debit notes', async () => {
  const owner = await clients.newContext();
  const outside = await clients.newContext();
  const buyer = await clients.newContext();
  try {
    const email = await verifiedFixture(owner, 'company');
    expect((await post(owner, 'company', 'login', { email, password })).status()).toBe(204);
    await organizationFixture(email, {
      idempotencyKey: randomUUID(), tenantName: 'Purchase fixture', company, branch: { name: 'Main', code: 'MAIN' },
    });
    const { selection } = await (await owner.get(root)).json();
    const path = root + '/tenants/' + selection.tenantId + '/companies/' + selection.companyId;
    const buy = path + '/purchases';
    const create = async (route: string, data: object) => {
      const response = await owner.post(path + route, { headers, data });
      expect(response.status(), route).toBe(201);
      return response.json();
    };
    const account = async (code: string, name: string, type: string) =>
      (await create('/ledger/accounts',{ code,name,type,parentId:null,postable:true })).id;
    const control: [string,string][] = [
      ['stockAsset',await account('1200','Inventory stock','asset')],
      ['goodsReceived',await account('2100','Goods received','liability')],
      ['payables',await account('2200','Accounts payable','liability')],
      ['inputTax',await account('1300','Input tax','asset')],
      ['purchaseServiceExpense',await account('5100','Purchased service','expense')],
      ['purchaseVarianceLoss',await account('5200','Purchase variance loss','expense')],
      ['purchaseVarianceGain',await account('4200','Purchase variance gain','revenue')],
    ];
    for (const [purpose,accountId] of control) {
      expect((await owner.patch(path + '/ledger/posting-accounts/' + purpose, { headers,data:{ accountId } })).status()).toBe(200);
    }
    await create('/ledger/years',{ name:'2026 fiscal year',start:'2026-01-01' });
    await create('/ledger/journals',{ code:'INV',name:'Inventory journal',type:'inventory' });
    const purchaseJournal = await create('/ledger/journals',{ code:'PUR',name:'Purchases journal',type:'purchases' });
    const warehouse = await create('/inventory/warehouses',{ code:'MAIN',name:'Stock receiving' });
    const location = await create('/inventory/locations',{ code:'DOCK',name:'Receiving dock',warehouseId:warehouse.id });
    const supplier = await create('/master/contacts',{ code:'VENDOR',name:'Office supplier',supplier:true,customer:false,paymentDays:30 });
    const unit = await create('/master/units',{ code:'EA',name:'Each',precision:0 });
    const category = await create('/master/categories',{ code:'BUY',name:'Purchased' });
    const taxId = (await create('/ledger/taxes',{ code:'VAT',name:'Input tax',percent:'10',inclusive:false,active:true })).id;
    const catalog = { categoryId:category.id,unitId:unit.id };
    const product = await create('/master/products',{ ...catalog,sku:'BOX',name:'Boxes',kind:'stockable',taxId });
    expect((await owner.patch(path + '/inventory/products/' + product.id + '/tracking-mode',{ headers,data:{ mode:'lot' } })).status()).toBe(200);
    const service = await create('/master/products',{ ...catalog,sku:'SVC',name:'Installation',kind:'service' });
    const items = [{ productId:product.id,unitId:unit.id,quantity:'10' }, { productId:service.id,unitId:unit.id,quantity:'2' }];
    const decisions = async (kind: string,id: string,status: string,reason = null as string | null) => {
      const response = await owner.patch(buy + '/' + kind + '/' + id + '/decision',{ headers,data:{ status,reason } });
      expect(response.status(),status).toBe(200);
      return response.json();
    };

    const request = await create('/purchases/requests',{ idempotencyKey:randomUUID(),date,reason:'Supplies and installation',lines:items });
    const tenant = root + '/tenants/' + selection.tenantId;
    const buyerEmail = await verifiedFixture(buyer,'company');
    expect((await post(buyer,'company','login',{ email:buyerEmail,password })).status()).toBe(204);
    const { roles } = await (await owner.get(tenant + '/team')).json();
    const invitation = await owner.post(tenant + '/invitations',{ headers,data:{
      email:buyerEmail,roleId:roles.find(({ code }) => code === 'purchases').id,companyId:selection.companyId,branchId:null,
    } });
    expect(invitation.status()).toBe(201);
    const invited = await database.orgInvitation.findUniqueOrThrow({ where:{ id:(await invitation.json()).id } });
    const token = openCapture(process.env.AUTH_SECRET!,invited.hash,invited.capture);
    expect((await buyer.post(root + '/accept-invitation',{ headers,data:{ token } })).status()).toBe(200);
    expect((await buyer.get(buy + '/requests/' + request.id)).status()).toBe(200);
    await decisions('requests',request.id,'submitted');
    expect((await buyer.patch(buy + '/requests/' + request.id + '/decision',{
      headers,data:{ status:'approved' },
    })).status()).toBe(404);
    await decisions('requests',request.id,'approved');
    expect((await owner.post(buy + '/quotes',{ headers,data:{ idempotencyKey:randomUUID(),date,requestId:request.id,supplierId:supplier.id,
      currency:'EGP',lines:[{ ...items[0],quantity:'6' },{ ...items[0],quantity:'6' }],
    } })).status()).toBe(409);
    const quote = await create('/purchases/quotes',{ idempotencyKey:randomUUID(),date,requestId:request.id,supplierId:supplier.id,
      currency:'EGP',lines:items });
    expect((await owner.patch(buy + '/quotes/' + quote.id + '/response',{ headers,data:{
      reference:'Q-OFFICE',expiration:'2026-02-01',lines:quote.lines.map((line,index) => ({ id:line.id,unitPrice:index === 0 ? '10' : '50' })),
    } })).status()).toBe(200);
    const order = await create('/purchases/orders',{ idempotencyKey:randomUUID(),date,expectedDate:date,quoteId:quote.id });
    await decisions('orders',order.id,'submitted');
    const receiveInput = { idempotencyKey:randomUUID(),date,reference:'PART-1',lines:[
      { orderLineId:order.lines[0].id,quantity:'6',locationId:location.id,
        traceInputs:[{ code:'SUPPLIER-LOT-1',quantity:'6',expiresOn:'2026-06-01' }] },
      { orderLineId:order.lines[1].id,quantity:'2' },
    ] };
    const receives = '/purchases/orders/' + order.id + '/receipts';
    expect((await owner.post(path + receives,{ headers,data:receiveInput })).status()).toBe(409);
    await decisions('orders',order.id,'approved');
    const first = await create(receives,receiveInput);
    expect(first.stockDocumentId).toBeTruthy();
    expect((await create(receives,receiveInput)).id).toBe(first.id);
    const performanceUrl = buy + '/supplier-delivery?from=' + date + '&supplierId=' + supplier.id;
    const performance = async (to: string) => {
      const response = await owner.get(performanceUrl + '&to=' + to);
      expect(response.status()).toBe(200);
      return response.json();
    };
    expect(await performance('2026-01-21')).toMatchObject({ total:1,rows:[{ supplierId:supplier.id,orderCount:1,
      completedCount:0,onTimeCount:0,lateCount:0,overdueCount:1,undatedCount:0 }] });
    const partTwo = { idempotencyKey:randomUUID(),date,reference:'PART-2',lines:[{ orderLineId:order.lines[0].id,quantity:'4',locationId:location.id,
      traceInputs:[{ code:'SUPPLIER-LOT-2',quantity:'4' }] }] };
    const received = await Promise.all([
      owner.post(path + receives,{ headers,data:partTwo }),
      owner.post(path + receives,{ headers,data:{ ...partTwo,idempotencyKey:randomUUID(),reference:'OVER-RECEIPT' } }),
    ]);
    expect(received.map((response) => response.status()).sort()).toEqual([201,409]);
    const second = await received.find((response) => response.status() === 201)!.json();
    const ledgerBalances = async () => {
      const response = await owner.get(path + '/ledger/reports?from=2026-01-01&to=2026-01-31');
      expect(response.status()).toBe(200);
      const { rows } = await response.json();
      return Object.fromEntries(rows.map(({ code,closing }) => [code,closing]));
    };
    expect(await ledgerBalances()).toMatchObject({ '1200':'100.0000','2100':'-100.0000' });
    const billPath = '/purchases/orders/' + order.id + '/bills';
    const firstStock = first.lines.find((line) => line.orderLineId === order.lines[0].id);
    const firstService = first.lines.find((line) => line.orderLineId === order.lines[1].id);
    const billInput = { idempotencyKey:randomUUID(),date,reference:'BILL-1',journalId:purchaseJournal.id,
      lines:[{ receiptLineId:firstStock.id,quantity:'6' },{ receiptLineId:firstService.id,quantity:'2' }] };
    const bill = await create(billPath,billInput);
    expect(bill).toMatchObject({ total:'166',net:'160',tax:'6',dueDate:'2026-02-19T00:00:00.000Z' });
    expect((await create(billPath,billInput)).id).toBe(bill.id);
    expect((await owner.post(path + billPath,{ headers,data:{ ...billInput,idempotencyKey:randomUUID(),reference:'OVERBILL' } })).status()).toBe(409);
    expect(await ledgerBalances()).toMatchObject({ '1200':'100.0000','2100':'-40.0000','2200':'-166.0000' });
    const changedPrice = { idempotencyKey:randomUUID(),date,reference:'BILL-2',journalId:purchaseJournal.id,
      lines:[{ receiptLineId:second.lines[0].id,quantity:'4',unitPrice:'11' }] };
    expect((await owner.post(path + billPath,{ headers,data:changedPrice })).status()).toBe(409);
    // A valid match must remain available after a later line aborts the posting.
    expect((await owner.post(path + billPath,{ headers,data:{
      ...changedPrice, varianceReason:'Approved variance',
      lines:[...changedPrice.lines,{ receiptLineId:randomUUID(),quantity:'1' }],
    } })).status()).toBe(409);
    expect((await (await owner.get(buy + '/orders/' + order.id)).json()).row.bills).toHaveLength(1);
    expect(await ledgerBalances()).toMatchObject({ '1200':'100.0000','2100':'-40.0000','2200':'-166.0000' });
    const approvedBill = { ...changedPrice,varianceReason:'Supplier quote rose after agreement' };
    const billAttempts = [approvedBill,{ ...approvedBill,idempotencyKey:randomUUID(),reference:'BILL-2-COMPETING' }];
    const postedBills = await Promise.all(billAttempts.map((data) => owner.post(path + billPath,{ headers,data })));
    expect(postedBills.map((response) => response.status()).sort()).toEqual([201,409]);
    const winningBill = postedBills.findIndex((response) => response.status() === 201);
    const secondBill = await postedBills[winningBill].json();
    expect(secondBill).toMatchObject({ total:'48.4',net:'44',tax:'4.4' });
    expect((await create(billPath,billAttempts[winningBill])).id).toBe(secondBill.id);
    expect(await ledgerBalances()).toMatchObject({ '1200':'100.0000','2100':'0.0000','2200':'-214.4000','5200':'4.0000' });

    const returnPath = '/purchases/orders/' + order.id + '/returns';
    const returned = await create(returnPath,{ idempotencyKey:randomUUID(),date,reference:'RETURN-1',journalId:purchaseJournal.id,
        reason:'Damaged cartons',lines:[{ receiptLineId:firstStock.id,quantity:'2',traceInputs:[{ code:'SUPPLIER-LOT-1',quantity:'2' }] }] });
    expect(returned.stockDocumentId).toBeTruthy();
    const debit = await create('/purchases/bills/' + bill.id + '/debit-notes',{ idempotencyKey:randomUUID(),date,reference:'DEBIT-1',
      journalId:purchaseJournal.id,lines:[{ returnLineId:returned.lines[0].id,quantity:'1' }] });
    expect(debit).toMatchObject({ kind:'debitNote',originalBillId:bill.id,total:'11',net:'10',tax:'1' });
    const laterDebit = await create('/purchases/bills/' + bill.id + '/debit-notes',{ idempotencyKey:randomUUID(),date,reference:'DEBIT-2',
      journalId:purchaseJournal.id,lines:[{ returnLineId:returned.lines[0].id,quantity:'1' }] });
    expect(laterDebit).toMatchObject({ originalBillId:bill.id,total:'11' });
    expect((await owner.post(buy + '/bills/' + bill.id + '/debit-notes',{ headers,data:{
      idempotencyKey:randomUUID(),date,reference:'OVER-DEBIT',journalId:purchaseJournal.id,lines:[{ returnLineId:returned.lines[0].id,quantity:'1' }],
    } })).status()).toBe(409);
    const inventory = await (await owner.get(path + '/inventory/valuation')).json();
    expect(inventory.rows).toHaveLength(1);
    expect(inventory.rows[0]).toMatchObject({ productId:product.id,quantity:'8',value:'80' });
    const lots = (await (await owner.get(path + '/inventory/tracking-balances?productId=' + product.id)).json()).rows;
    expect(lots).toMatchObject([{ code:'SUPPLIER-LOT-1',quantity:'4.000000' },{ code:'SUPPLIER-LOT-2',quantity:'4.000000' }]);
    const financial = await (await owner.get(path + '/ledger/reports?from=2026-01-01&to=2026-01-31')).json();
    expect(financial.balance.assets).toBe('88.4000');
    expect(financial.balance.liabilities).toBe('192.4000');
    const grni = await (await owner.get(path + '/ledger/accounts/' + control[1]![1] + '/activity?from=2026-01-01&to=2026-01-31')).json();
    expect(grni.rows.reduce((sum,line) => sum + Number(line.baseDebit) - Number(line.baseCredit),0)).toBe(0);
    await decisions('orders',order.id,'closed','Receipts and invoices reconciled');
    const replacement = await create('/purchases/orders',{ idempotencyKey:randomUUID(),date,requestId:request.id,supplierId:supplier.id,
      currency:'EGP',lines:[{ ...items[0],quantity:'2',unitPrice:'10' }],
    });
    expect(replacement.lines[0].quantity).toBe('2');
    await expect(database.vendorBill.update({ where:{ id:bill.id },data:{ supplierReference:'Edited bill' } })).rejects.toThrow('immutable');
    const outsideEmail = await verifiedFixture(outside,'company');
    expect((await post(outside,'company','login',{ email:outsideEmail,password })).status()).toBe(204);
    expect((await outside.get(buy + '/orders/' + order.id)).status()).toBe(404);

    const pricing = { supplierId:supplier.id,productId:product.id,unitId:unit.id,currency:'EGP' };
    const pricingPath = '/purchases/supplier-prices';
    const priceQuery = new URLSearchParams(pricing).toString();
    await create(pricingPath,{ ...pricing,effectiveFrom:'2026-01-01',unitPrice:'8' });
    const preferred = { ...pricing,effectiveFrom:'2026-01-15',effectiveThrough:'2026-01-25',unitPrice:'9' };
    const price = await create(pricingPath,preferred);
    expect((await (await owner.get(path + pricingPath + '?' + priceQuery)).json()).rows.map((row) => row.unitPrice)).toEqual(['9','8']);
    expect((await outside.get(path + pricingPath + '?' + priceQuery)).status()).toBe(404);

    const pricedOrder = { idempotencyKey:randomUUID(),date,supplierId:supplier.id,currency:'EGP',lines:[items[0]] };
    const priced = await create('/purchases/orders',pricedOrder);
    expect(priced.lines[0].unitPrice).toBe('9');
    expect((await create(pricingPath,{ ...preferred,unitPrice:'12' })).id).toBe(price.id);
    expect((await create('/purchases/orders',pricedOrder)).lines[0].unitPrice).toBe('9');
    expect((await create('/purchases/orders',{ ...pricedOrder,idempotencyKey:randomUUID(),date:'2026-01-26' })).lines[0].unitPrice).toBe('8');
    expect((await owner.post(buy + '/orders',{ headers,data:{ ...pricedOrder,idempotencyKey:randomUUID(),currency:'USD' } })).status()).toBe(409);
    expect((await owner.post(buy + '/orders',{ headers,data:{ ...pricedOrder,idempotencyKey:randomUUID(),lines:[items[1]] } })).status()).toBe(409);

    const cashLedger = await account('1100','Payments till','asset');
    const equity = await account('3100','Opening equity','equity');
    const cashJournal = await create('/ledger/journals',{ code:'CSH',name:'Cash journal',type:'cash' });
    const opening = await create('/ledger/journals',{ code:'OPN',name:'Opening cash journal',type:'opening' });
    const funded = await create('/ledger/entries',{
      idempotencyKey:randomUUID(),journalId:opening.id,date,description:'Fund the payments till',currency:'EGP',
      lines:[{ accountId:cashLedger,debit:'200',credit:'0' },{ accountId:equity,debit:'0',credit:'200' }],
    });
    await create('/ledger/entries/' + funded.id + '/post',{});
    const cash = await create('/treasury/accounts',{ ledgerAccountId:cashLedger,code:'AP',name:'Payments till',kind:'cash' });
    const method = await create('/treasury/methods',{ code:'CSH',name:'Cash method',kind:'cash' });
    const paid = await create('/treasury/settlements',{
      idempotencyKey:randomUUID(),kind:'payment',date:'2026-02-20',reference:'Partial supplier payment',accountId:cash.id,
      methodId:method.id,journalId:cashJournal.id,amount:'100',allocations:[{ documentId:bill.id,amount:'100' }],
    });
    expect(paid).toMatchObject({ contactId:supplier.id,amount:'100',allocations:[{ billId:bill.id,amount:'100' }] });
    const agingResponse = await owner.get(path + '/treasury/open?kind=payment&date=2026-02-20');
    expect(agingResponse.status()).toBe(200);
    const aging = await agingResponse.json();
    expect(aging.rows.find((row) => row.id === bill.id)).toMatchObject({ booked:'166.0000',credits:'22.0000',applied:'100.0000',balance:'44.0000' });
    const statement = await owner.get(path + '/treasury/statements?kind=payment&contactId=' + supplier.id + '&from=2026-01-01&to=2026-02-20');
    expect(statement.status()).toBe(200);
    expect(await statement.json()).toMatchObject({ opening:'0',closing:'92.4000',total:5 });

    const competingPayments = ['Supplier payment A', 'Supplier payment B'].map((reference) => ({
      idempotencyKey: randomUUID(), kind: 'payment', date: '2026-02-20', reference, accountId: cash.id,
      methodId: method.id, journalId: cashJournal.id, amount: '30', allocations: [{ documentId: bill.id, amount: '30' }],
    }));
    const settlements = await Promise.all(competingPayments.map((data) => owner.post(path + '/treasury/settlements', { headers, data })));
    expect(settlements.map((response) => response.status()).sort()).toEqual([201, 409]);
    const winner = settlements.findIndex((response) => response.status() === 201);
    const settlement = await settlements[winner].json();
    expect((await create('/treasury/settlements', competingPayments[winner])).ledgerEntryId).toBe(settlement.ledgerEntryId);
    const updatedAging = await (await owner.get(path + '/treasury/open?kind=payment&date=2026-02-20')).json();
    expect(updatedAging.rows.find((row) => row.id === bill.id)).toMatchObject({ booked: '166.0000', credits: '22.0000',
      applied: '130.0000', balance: '14.0000' });
    const updatedStatement = await (await owner.get(path + '/treasury/statements?kind=payment&contactId=' + supplier.id +
      '&from=2026-01-01&to=2026-02-20')).json();
    expect(updatedStatement).toMatchObject({ opening: '0', closing: '62.4000', total: 6 });
    const entries = await database.ledgerLine.findMany({ where: { entryId: settlement.ledgerEntryId } });
    const payable = control.find(([purpose]) => purpose === 'payables')?.[1];
    expect(entries).toHaveLength(2);
    expect(entries.find((line) => line.accountId === payable)?.baseDebit.toFixed(4)).toBe('30.0000');
    expect(entries.find((line) => line.accountId === cashLedger)?.baseCredit.toFixed(4)).toBe('30.0000');

    const serviceOrder = async (expectedDate: string | null) => {
      const document = await create('/purchases/orders',{ idempotencyKey:randomUUID(),date,expectedDate,supplierId:supplier.id,currency:'EGP',
        lines:[{ ...items[1],quantity:'1',unitPrice:'50' }] });
      await decisions('orders',document.id,'submitted');
      await decisions('orders',document.id,'approved');
      return document;
    };
    const lateOrder = await serviceOrder('2026-01-21');
    const undatedOrder = await serviceOrder(null);
    for (const [document,reference] of [[lateOrder,'Late service'],[undatedOrder,'Undated service']]) {
      await create('/purchases/orders/' + document.id + '/receipts',{ idempotencyKey:randomUUID(),date:'2026-01-23',reference,
        lines:[{ orderLineId:document.lines[0].id,quantity:'1' }] });
    }
    expect(await performance('2026-01-22')).toMatchObject({ rows:[{ orderCount:3,completedCount:1,onTimeCount:1,lateCount:0,
      overdueCount:1,undatedCount:1 }] });
    expect(await performance('2026-01-31')).toMatchObject({ rows:[{ orderCount:3,completedCount:3,onTimeCount:1,lateCount:1,
      overdueCount:0,undatedCount:1 }] });
    expect((await outside.get(performanceUrl + '&to=2026-01-31')).status()).toBe(404);

    const draft = { idempotencyKey:randomUUID(),date:'2026-12-31',supplierId:supplier.id,currency:'EGP',
      lines:[{ ...items[1],quantity:'1',unitPrice:'50' }] };
    const anotherDraft = { ...draft,idempotencyKey:randomUUID() };
    const [firstDraft,replay,secondDraft] = await Promise.all([
      create('/purchases/orders',draft),
      create('/purchases/orders',draft),
      create('/purchases/orders',anotherDraft),
    ]);
    expect(replay).toMatchObject({ id:firstDraft.id,number:firstDraft.number });
    expect(secondDraft.id).not.toBe(firstDraft.id);
    const numbers = [firstDraft.number,secondDraft.number].sort();
    expect(numbers[0]).toMatch(/^PO-2026-\d{6}$/);
    expect(numbers[1]).toMatch(/^PO-2026-\d{6}$/);
    const highest = Number(numbers[1].split('-')[2]);
    expect(highest).toBe(Number(numbers[0].split('-')[2]) + 1);
    expect((await owner.post(buy + '/orders',{ headers,data:{ ...draft,notes:'A changed retry' } })).status()).toBe(409);

    const yearOpening = await create('/purchases/orders',{ ...draft,idempotencyKey:randomUUID(),date:'2027-01-01' });
    expect(yearOpening.number).toBe('PO-2027-000001');
    const nextDecemberOrder = await create('/purchases/orders',{ ...draft,idempotencyKey:randomUUID() });
    expect(nextDecemberOrder.number).toBe('PO-2026-' + String(highest + 1).padStart(6,'0'));
  } finally {
    await Promise.all([owner.dispose(),outside.dispose(),buyer.dispose()]);
  }
});
