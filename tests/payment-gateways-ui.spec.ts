import { createHmac, randomUUID } from 'node:crypto';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { expect, test } from '@playwright/test';
import { apiOrigin, browserOrigin, database, loginPage, organizationFixture, password, post, verifiedFixture } from './auth-fixtures';

test.afterAll(async () => database.$disconnect());

test('signed hosted payment settles one POS invoice, posts partial refunds and leaves drawer cash unchanged', async ({ page, request }) => {
  const email = await verifiedFixture(request,'company');
  expect((await post(request,'company','login',{ email,password })).status()).toBe(204);
  await organizationFixture(email,{ idempotencyKey: randomUUID(),tenantName: 'Gateway fixture',
    company: { name: 'Gateway company',code: 'PAY',baseCurrency: 'EGP',timeZone: 'Africa/Cairo',fiscalStartMonth: 1 },
    branch: { name: 'Store',code: 'MAIN' } });
  const root = apiOrigin + '/api/v1/workspace';
  const { selection: { tenantId,companyId,branchId } } = await (await request.get(root)).json();
  const companyPath = '/tenants/' + tenantId + '/companies/' + companyId;
  const company = root + companyPath;
  const headers = { Origin: browserOrigin.company };
  const create = async (path: string,data: object) => {
    const result = await request.post(company + path,{ headers,data });
    expect(result.status(),path + ' ' + await result.text()).toBe(201);
    return result.json();
  };
  const account = (code: string,name: string,type: string) => create('/ledger/accounts',{ code,name,type,parentId: null,postable: true });
  const day = new Intl.DateTimeFormat('sv-SE',{ timeZone: 'Africa/Cairo',year: 'numeric',month: '2-digit',day: '2-digit' }).format(new Date());
  await create('/ledger/years',{ name: 'Current year',start: day.slice(0,4) + '-01-01' });
  const cashLedger = await account('1100','Register cash','asset');
  const clearingLedger = await account('1200','Provider clearing','asset');
  const receivables = await account('1300','Trade receivables','asset');
  const revenue = await account('4100','Sales revenue','revenue');
  const stockLedger = await account('1400','Inventory','asset');
  const receiving = await account('2100','Goods received','liability');
  const cogs = await account('5100','Cost of goods','expense');
  const outputTax = await account('2300','Output tax','liability');
  for (const [key,value] of Object.entries({ stockAsset: stockLedger.id,goodsReceived: receiving.id,costOfSales: cogs.id,
    salesRevenue: revenue.id,receivables: receivables.id,outputTax: outputTax.id })) {
    expect((await request.patch(company + '/ledger/posting-accounts/' + key,{ headers,data: { accountId: value } })).status()).toBe(200);
  }
  const saleJournal = await create('/ledger/journals',{ code: 'SAL',name: 'Sales journal',type: 'sales' });
  const bankJournal = await create('/ledger/journals',{ code: 'BNK',name: 'Clearing journal',type: 'bank' });
  await create('/ledger/journals',{ code: 'INV',name: 'Stock journal',type: 'inventory' });
  const cash = await create('/treasury/accounts',{ code: 'DRAWER',name: 'POS drawer',kind: 'cash',ledgerAccountId: cashLedger.id,branchId });
  const clearing = await create('/treasury/accounts',{ code: 'CLEAR',name: 'Gateway clearing',kind: 'bank',ledgerAccountId: clearingLedger.id });
  const card = await create('/treasury/methods',{ code: 'CARD',name: 'Online card',kind: 'card' });
  const warehouse = await create('/inventory/warehouses',{ code: 'WH',name: 'Warehouse',branchId });
  const location = await create('/inventory/locations',{ code: 'SALE',name: 'Sale floor',warehouseId: warehouse.id });
  const buyer = await create('/master/contacts',{ code: 'WALKIN',name: 'Walk-in',customer: true,supplier: false });
  const priceList = await create('/master/price-lists',{ code: 'POS',name: 'Register prices',currency: 'EGP' });
  const category = await create('/master/categories',{ code: 'POS',name: 'Retail' });
  const unit = await create('/master/units',{ code: 'EA',name: 'Each',precision: 0 });
  const product = await create('/master/products',{ categoryId: category.id,unitId: unit.id,sku: 'ONLINE',name: 'Online payment item',kind: 'stockable' });
  await create('/master/prices',{ listId: priceList.id,productId: product.id,amount: '125' });
  const intake = await create('/inventory/documents',{ idempotencyKey: randomUUID(),kind: 'receipt',date: day,reference: 'Fixture opening stock',
    lines: [{ productId: product.id,unitId: unit.id,destinationId: location.id,quantity: '4',inboundValue: '40' }] });
  expect((await request.patch(company + '/inventory/documents/' + intake.id + '/post',{ headers,data: {} })).status()).toBe(200);
  const terminal = await create('/pos/terminals',{ branchId,locationId: location.id,cashAccountId: cash.id,customerId: buyer.id,
    priceListId: priceList.id,salesJournalId: saleJournal.id,code: 'T1',name: 'Online counter' });
  const shift = await create('/pos/terminals/' + terminal.id + '/shifts',{ idempotencyKey: randomUUID(),openingCash: '0' });

  const signingSecret = 'whsec_GatewayFixtureVerification';
  const child = fork('tests/fixtures/payment-provider-app.mjs',{ stdio: ['ignore','ignore','inherit','ipc'],execArgv: [] });
  const exited = once(child,'exit');
  const reply = () => Promise.race([once(child,'message').then(([value]) => value),
    exited.then(([code]) => { throw new Error('Payment fixture exited with code ' + code); })]);
  const providerState = async () => {
    const response = reply();
    child.send('state');
    return response as Promise<{ session: Record<string,unknown>; paymentRequests: number; providerRefunds: number }>;
  };
  try {
    const { origin } = await reply() as { origin: string };
    const fixture = origin + '/api/v1/workspace' + companyPath;
    const gateway = fixture + '/payment-gateways';
    const fixturePost = async (path: string,data: object,status = 201) => {
      const result = await request.post(path,{ headers,data });
      expect(result.status(),new URL(path).pathname + ' ' + await result.text()).toBe(status);
      return result.json();
    };
    const configuration = { name: 'Stripe online',code: 'STRIPE',accountId: clearing.id,methodId: card.id,journalId: bankJournal.id,
      credentials: { provider: 'stripe',mode: 'live',secretKey: 'sk_live_Fixture',webhookSecret: signingSecret } };
    const connection = await fixturePost(gateway + '/connections',configuration);
    expect(connection).not.toHaveProperty('credential');
    expect(JSON.stringify(await database.paymentConnection.findUniqueOrThrow({ where: { id: connection.id } }))).not.toContain(signingSecret);
    const checkout = { idempotencyKey: randomUUID(),lines: [{ productId: product.id,unitId: unit.id,quantity: '1',expectedPrice: '125' }],
      payments: [],gatewayConnectionId: connection.id };
    const checkoutPath = fixture + '/pos/shifts/' + shift.id + '/checkout';
    const receipt = await fixturePost(checkoutPath,checkout);
    expect(receipt).toMatchObject({ gatewayConnectionId: connection.id,gatewayState: 'unpaid',amount: '125.0000',payments: [] });
    expect((await fixturePost(checkoutPath,checkout)).id).toBe(receipt.id);
    expect(await database.treasuryAllocation.count({ where: { invoiceId: receipt.invoiceId } })).toBe(0);

    const input = { connectionId: connection.id,invoiceId: receipt.invoiceId,idempotencyKey: randomUUID() };
    const sends = await Promise.all([fixturePost(gateway + '/requests',input),fixturePost(gateway + '/requests',input)]);
    expect(sends[0].id).toBe(sends[1].id);
    const { session,paymentRequests } = await providerState();
    expect(paymentRequests).toBe(1);
    const detailPath = gateway + '/requests/' + sends[0].id;
    const opened = await (await request.get(detailPath)).json();
    expect(opened).toMatchObject({ status: 'open',amountMinor: 12500,url: 'https://checkout.stripe.com/c/pay/cs_live_fixture' });
    const hook = origin + '/api/v1/payment-webhooks/' + connection.id;
    const callback = async (eventId: string, amount: number, valid = true, snapshot = session, failed = false) => {
      const type = failed ? 'checkout.session.async_payment_failed' : 'checkout.session.completed';
      const body = JSON.stringify({ id: eventId,type,livemode: true,data: { object: { ...snapshot,
        amount_total: amount,payment_intent: 'pi_fixture',payment_status: failed ? 'unpaid' : 'paid',status: 'complete' } } });
      const time = String(Math.floor(Date.now() / 1000));
      const signature = createHmac('sha256',valid ? signingSecret : 'invalid').update(time + '.').update(body).digest('hex');
      return request.post(hook,{ data: body,headers: { 'Content-Type': 'application/json','Stripe-Signature': 't=' + time + ',v1=' + signature } });
    };
    expect((await callback('evt_forged',12500,false)).status()).toBe(403);
    expect((await callback('evt_wrongamount',12501)).status()).toBe(200);
    expect((await (await request.get(detailPath)).json()).status).toBe('open');
    expect((await Promise.all([callback('evt_paid',12500),callback('evt_paid',12500)])).map((item) => item.status())).toEqual([200,200]);
    expect(await database.paymentEvent.count({ where: { connectionId: connection.id,providerEvent: 'evt_paid' } })).toBe(1);
    expect(await (await request.get(detailPath)).json()).toMatchObject({ status: 'paid',providerTransaction: 'pi_fixture',url: null,settlementId: null });
    const collected = await fixturePost(detailPath + '/reconcile',{ date: day },200);
    expect(await fixturePost(detailPath + '/reconcile',{ date: day },200)).toEqual(collected);
    expect((await request.post(company + '/treasury/settlements/' + collected.settlementId + '/reverse',{ headers,data: {
      date: day,reference: 'Duplicate manual reversal',idempotencyKey: randomUUID() } })).status()).toBe(409);

    const refundInput = { idempotencyKey: randomUUID(),amount: '25' };
    let refunded = await fixturePost(detailPath + '/refunds',refundInput);
    expect(refunded.refunds[0]).toMatchObject({ status: 'pending',amountMinor: 2500 });
    await fixturePost(detailPath + '/refunds',refundInput);
    expect((await providerState()).providerRefunds).toBe(1);
    expect((await request.post(detailPath + '/refunds',{ headers,data: { idempotencyKey: randomUUID(),amount: '101' } })).status()).toBe(409);
    const refundPath = detailPath + '/refunds/' + refunded.refunds[0].id;
    refunded = await fixturePost(refundPath + '/refresh',{},200);
    expect(refunded.refunds[0]).toMatchObject({ status: 'succeeded',amountMinor: 2500 });
    const booked = await fixturePost(refundPath + '/reconcile',{ date: day },200);
    expect(await fixturePost(refundPath + '/reconcile',{ date: day },200)).toEqual(booked);
    const statement = await (await request.get(company + '/treasury/statements?kind=collection&contactId=' + buyer.id + '&from=' + day + '&to=' + day)).json();
    expect(statement.rows).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'customerRefund',amount: '25.0000' })]));
    expect(Number(statement.closing)).toBe(25);
    const clearingTotals = await database.ledgerLine.aggregate({ where: { companyId,accountId: clearingLedger.id },_sum: { debit: true,credit: true } });
    expect(clearingTotals._sum.debit?.toFixed(4)).toBe('125.0000');
    expect(clearingTotals._sum.credit?.toFixed(4)).toBe('25.0000');
    expect(Number((await (await request.get(company + '/pos/shifts/' + shift.id)).json()).expectedCash)).toBe(0);
    const creditPath = fixture + '/pos/shifts/' + shift.id + '/refunds';
    const credit = { receiptId: receipt.id,idempotencyKey: randomUUID() };
    expect((await request.post(creditPath,{ headers,data: credit })).status()).toBe(409);
    const fullyRefunded = await fixturePost(detailPath + '/refunds',{ idempotencyKey: randomUUID(),amount: '100' });
    const second = fullyRefunded.refunds.find((row: { amountMinor: number }) => row.amountMinor === 10000);
    expect(second).toMatchObject({ status: 'succeeded' });
    await fixturePost(detailPath + '/refunds/' + second.id + '/reconcile',{ date: day },200);
    expect(await fixturePost(creditPath,credit)).toMatchObject({ originalId: receipt.id,amount: '125.0000' });
    const closed = await (await request.get(company + '/treasury/statements?kind=collection&contactId=' + buyer.id + '&from=' + day + '&to=' + day)).json();
    expect(Number(closed.closing)).toBe(0);
    const stock = await (await request.get(company + '/inventory/balances?productId=' + product.id)).json();
    expect(stock.rows[0].onHand).toBe('4');

    const secondReceipt = await fixturePost(checkoutPath,{ ...checkout,idempotencyKey: randomUUID() });
    const secondInput = { ...input,invoiceId: secondReceipt.invoiceId,idempotencyKey: randomUUID() };
    const rejected = await fixturePost(gateway + '/requests',secondInput);
    expect((await callback('evt_failed',12500,true,(await providerState()).session,true)).status()).toBe(200);
    expect(await (await request.get(gateway + '/requests/' + rejected.id)).json()).toMatchObject({ status: 'rejected',url: null });
    expect(await fixturePost(gateway + '/requests',{ ...secondInput,idempotencyKey: randomUUID() })).toMatchObject({ status: 'open' });

    await loginPage(page,'company',email);
    await page.getByRole('button',{ name: 'تبديل اللغة' }).click();
    await page.getByRole('link',{ name: 'Payment gateways',exact: true }).click();
    await page.getByRole('table',{ name: 'Payment requests' }).getByRole('button',{ name: receipt.invoiceNumber }).click();
    await expect(page.getByRole('table',{ name: 'Refunds',exact: true })).toContainText('25.00 EGP');
    await expect(page.getByRole('table',{ name: 'Refunds',exact: true })).toContainText('100.00 EGP');
    await expect(page.getByRole('table',{ name: 'Refunds',exact: true })).toContainText('Posted');
    await page.getByRole('link',{ name: 'Point of sale',exact: true }).click();
    await page.getByRole('button',{ name: 'Online counter',exact: true }).click();
    await page.getByRole('button',{ name: receipt.number,exact: true }).click();
    await page.getByRole('link',{ name: 'Manage online payment',exact: true }).click();
    await expect(page).toHaveURL(new RegExp('gatewayInvoice=' + receipt.invoiceId + '.*#payment-gateways$'));
    await expect(page.getByRole('table',{ name: 'Payment requests',exact: true })).toContainText(receipt.invoiceNumber);
  } finally {
    if (child.connected) child.send('close');
    await exited;
  }
});
