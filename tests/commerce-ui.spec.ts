import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { expect, request as clients, test, type APIResponse } from '@playwright/test';
import { apiOrigin, browserOrigin, database, loginPage, password, post, verifiedFixture } from './auth-fixtures';

test.afterAll(async () => database.$disconnect());

test('a signed store synchronizes ERP catalog and stock, imports one order, and links a posted refund', async ({ page, request }) => {
  const owner = await verifiedFixture(request, 'company');
  const headers = { Origin: browserOrigin.company };
  const root = apiOrigin + '/api/v1/workspace';
  const json = async (response: APIResponse, status: number) => {
    expect(response.status(), response.url() + ' ' + await response.text()).toBe(status);
    return response.json();
  };
  expect((await post(request, 'company', 'login', { email: owner, password })).status()).toBe(204);
  await json(await request.post(root + '/onboarding', { headers, data: {
    idempotencyKey: randomUUID(), tenantName: 'Store tenant',
    company: { name: 'Commerce company', code: 'STORE', baseCurrency: 'EGP', timeZone: 'Africa/Cairo', fiscalStartMonth: 1 },
    branch: { name: 'Store branch', code: 'MAIN' },
  } }), 201);
  const { selection: { tenantId, companyId, branchId } } = await json(await request.get(root), 200);
  const company = root + '/tenants/' + tenantId + '/companies/' + companyId;
  const commerce = company + '/commerce';
  const create = async (path: string, data: object) => json(await request.post(company + path, { headers, data }), 201);
  const patch = async (path: string, data: object) => json(await request.patch(company + path, { headers, data }), 200);
  const date = '2026-02-04';
  await create('/ledger/years', { name: '2026', start: '2026-01-01' });
  for (const [purpose, code, name, type] of [
    ['stockAsset', '1200', 'Inventory', 'asset'], ['goodsReceived', '2200', 'Goods received', 'liability'],
    ['costOfSales', '5100', 'Cost of sales', 'expense'], ['receivables', '1300', 'Trade receivables', 'asset'],
    ['salesRevenue', '4100', 'Revenue', 'revenue'],
  ]) {
    const account = await create('/ledger/accounts', { code, name, type, parentId: null, postable: true });
    await patch('/ledger/posting-accounts/' + purpose, { accountId: account.id });
  }
  await create('/ledger/journals', { code: 'INV', name: 'Inventory', type: 'inventory' });
  const salesJournal = await create('/ledger/journals', { code: 'SAL', name: 'Sales', type: 'sales' });
  const warehouse = await create('/inventory/warehouses', { branchId, code: 'STORE', name: 'Store warehouse' });
  const location = await create('/inventory/locations', { warehouseId: warehouse.id, code: 'PICK', name: 'Picking location' });
  const priceList = await create('/master/price-lists', { code: 'WEB', name: 'Web prices', currency: 'EGP' });
  const category = await create('/master/categories', { code: 'WEB', name: 'Web products' });
  const unit = await create('/master/units', { code: 'EA', name: 'Each', precision: 0 });
  const product = await create('/master/products', { name: 'Store product', sku: 'WEB-1', kind: 'stockable', categoryId: category.id, unitId: unit.id });
  await create('/master/prices', { listId: priceList.id, productId: product.id, amount: '20' });
  const stock = await create('/inventory/documents', { idempotencyKey: randomUUID(), kind: 'receipt', date, reference: 'Opening inventory',
    lines: [{ productId: product.id, unitId: unit.id, quantity: '5', destinationId: location.id, inboundValue: '50' }] });
  await patch('/inventory/documents/' + stock.id + '/post', {});

  const key = randomBytes(32).toString('base64url');
  await loginPage(page, 'company', owner);
  await page.getByRole('button', { name: 'تبديل اللغة' }).click();
  await page.getByRole('link', { name: 'E-commerce', exact: true }).click();
  await page.getByRole('button', { name: 'Add connection' }).click();
  const form = page.getByRole('form', { name: 'Store connection' });
  await form.getByLabel('Name', { exact: true }).fill('Test storefront');
  await form.getByLabel('Code', { exact: true }).fill('TESTSHOP');
  await form.getByLabel('Provider', { exact: true }).fill('signed-store');
  await form.getByRole('combobox', { name: /Stock location/ }).selectOption(location.id);
  await form.getByRole('combobox', { name: /Price list/ }).selectOption(priceList.id);
  await form.getByLabel('Signing key', { exact: true }).fill(key);
  await form.getByRole('button', { name: 'Save connection' }).click();
  await expect(page.getByRole('heading', { name: 'Test storefront', exact: true })).toBeVisible();
  const { connections: [connection] } = await json(await request.get(commerce + '/setup'), 200);
  expect(connection).toMatchObject({ active: true, locationId: location.id, priceListId: priceList.id });
  expect(connection).not.toHaveProperty('credential');
  const encrypted = await database.commerceConnection.findUniqueOrThrow({ where: { id: connection.id } });
  expect(encrypted.credential).not.toContain(key);

  const store = await clients.newContext();
  try {
    const send = (action: 'webhook' | 'feed', payload: object, options: { key?: string; timestamp?: string; connectionId?: string } = {}) => {
      const connectionId = options.connectionId ?? connection.id;
      const raw = JSON.stringify(payload);
      const timestamp = options.timestamp ?? String(Math.floor(Date.now() / 1000));
      const signature = createHmac('sha256', options.key ?? key).update(timestamp + '.' + connectionId + '.').update(raw).digest('hex');
      return store.post(apiOrigin + '/api/v1/commerce/' + connectionId + '/' + action, {
        headers: { 'Content-Type': 'application/json', 'X-ERP-Timestamp': timestamp, 'X-ERP-Signature': 'sha256=' + signature }, data: raw,
      });
    };
    const catalogRequest = { topic: 'catalog.snapshot', requestId: randomUUID() };
    expect((await send('feed', catalogRequest, { key: randomBytes(32).toString('base64url') })).status()).toBe(404);
    expect((await send('feed', catalogRequest, { timestamp: '1000000000' })).status()).toBe(404);
    expect((await send('feed', catalogRequest, { connectionId: randomUUID() })).status()).toBe(404);
    const initial = await json(await send('feed', catalogRequest), 200);
    expect(initial).toMatchObject({ currency: 'EGP', rows: [{ sku: 'WEB-1', price: '20.0000', available: '5.000000' }] });
    expect((await store.get(commerce + '/setup')).status()).toBe(401);
    expect((await send('feed', { ...catalogRequest, after: 'WEB-1' })).status()).toBe(409);

    const customer = { externalId: 'consumer-1', name: 'Store buyer', email: 'store-buyer@example.invalid' };
    const order = { topic: 'order.created', data: { externalId: 'checkout-1', date, currency: 'EGP', customer,
      lines: [{ sku: product.sku, quantity: '2', unitPrice: '20.0000' }] } };
    const [first, replay] = await Promise.all([send('webhook', order), send('webhook', order)]);
    const accepted = await json(first, 202);
    expect((await json(replay, 202)).id).toBe(accepted.id);
    expect((await send('webhook', { ...order, data: { ...order.data, date: '2026-02-05' } })).status()).toBe(409);
    const processing = (id: string) => database.commerceEvent.findUniqueOrThrow({ where: { id }, select: { state: true, reason: true, result: true } });
    await expect.poll(() => processing(accepted.id)).toMatchObject({ state: 'processed', result: { orderId: expect.any(String), customerId: expect.any(String) } });
    expect(await database.commerceOrder.count({ where: { connectionId: connection.id } })).toBe(1);
    expect(await database.commerceCustomer.count({ where: { connectionId: connection.id } })).toBe(1);
    const { orderId } = (await processing(accepted.id)).result as { orderId: string };
    const orderPath = '/sales/documents/' + orderId;
    const { row: { lines: [line], status } } = await json(await request.get(company + orderPath), 200);
    expect(status).toBe('submitted');
    await patch(orderPath + '/approve', { date, locations: { [line.id]: location.id } });
    const shipment = await create(orderPath + '/deliveries', { idempotencyKey: randomUUID(), date, reference: 'Web delivery',
      lines: [{ lineId: line.id, quantity: '2' }] });
    const invoice = await create(orderPath + '/invoices', { idempotencyKey: randomUUID(), date, reference: 'Store invoice',
      journalId: salesJournal.id, lines: [{ lineId: shipment.lines[0].id, quantity: '2' }] });
    const returned = await create(orderPath + '/returns', { idempotencyKey: randomUUID(), date, reference: 'Verified received return',
      lines: [{ lineId: shipment.lines[0].id, quantity: '1' }] });
    const outgoing = await json(await send('feed', { topic: 'order.status', requestId: randomUUID(), externalId: 'checkout-1' }), 200);
    expect(outgoing).toMatchObject({ status: 'approved', invoices: [{ id: invoice.id }],
      shipments: expect.arrayContaining([expect.objectContaining({ kind: 'delivery' }), expect.objectContaining({ kind: 'returnGoods' })]) });
    expect(await json(await send('feed', catalogRequest), 200)).toEqual(initial);
    const current = await json(await send('feed', { ...catalogRequest, requestId: randomUUID() }), 200);
    expect(current.rows[0]).toMatchObject({ sku: product.sku, available: '4.000000' });

    const refund = { topic: 'refund.created', data: { externalId: 'refund-1', orderExternalId: 'checkout-1', invoiceId: invoice.id,
      date, amount: '20', lines: [{ lineId: returned.lines[0].id, quantity: '1' }] } };
    const mismatched = await json(await send('webhook', { ...refund, data: { ...refund.data, externalId: 'refund-wrong-total', amount: '19' } }), 202);
    await expect.poll(() => processing(mismatched.id)).toMatchObject({ state: 'review', reason: 'refund_amount_mismatch' });
    expect(await database.salesInvoice.count({ where: { originalInvoiceId: invoice.id } })).toBe(0);
    const refundEvent = await json(await send('webhook', refund), 202);
    await expect.poll(() => processing(refundEvent.id)).toMatchObject({ state: 'processed', result: { orderId, creditId: expect.any(String) } });
    const credit = await database.salesInvoice.findFirstOrThrow({ where: { originalInvoiceId: invoice.id } });
    expect(credit.ledgerEntryId).toBeTruthy();
    expect(credit.total.toFixed(4)).toBe('20.0000');
    expect((await json(await send('webhook', refund), 202)).id).toBe(refundEvent.id);
    expect(await database.salesInvoice.count({ where: { originalInvoiceId: invoice.id } })).toBe(1);

    const unknownSku = 'WEB-NEW';
    const pending = await json(await send('webhook', { ...order, data: { ...order.data, externalId: 'checkout-2',
      lines: [{ sku: unknownSku, quantity: '1', unitPrice: '5' }] } }), 202);
    await expect.poll(() => processing(pending.id)).toMatchObject({ state: 'review', reason: 'unmapped_sku' });
    await page.getByRole('button', { name: 'Refresh', exact: true }).click();
    const rejected = page.getByRole('row').filter({ hasText: 'checkout-2' });
    await expect(rejected.getByText('Needs review', { exact: true })).toBeVisible();
    const newProduct = await create('/master/products', { name: 'New service', sku: unknownSku, kind: 'service', categoryId: category.id, unitId: unit.id });
    await create('/master/prices', { listId: priceList.id, productId: newProduct.id, amount: '5' });
    await rejected.getByRole('button', { name: 'Retry' }).click();
    await expect.poll(() => processing(pending.id)).toMatchObject({ state: 'processed' });
    expect(await database.commerceCustomer.count({ where: { connectionId: connection.id } })).toBe(1);
    const settings = { name: connection.name, locationId: location.id, priceListId: priceList.id, active: true, version: connection.version };
    const nextKey = randomBytes(32).toString('base64url');
    const rotated = await patch('/commerce/connections/' + connection.id, { ...settings, signingKey: nextKey });
    expect(rotated.version).toBe(2);
    expect((await send('feed', { ...catalogRequest, requestId: randomUUID() })).status()).toBe(404);
    expect((await send('feed', { ...catalogRequest, requestId: randomUUID() }, { key: nextKey })).status()).toBe(200);
    await patch('/commerce/connections/' + connection.id, { ...settings, version: rotated.version, active: false });
    expect((await send('feed', { ...catalogRequest, requestId: randomUUID() }, { key: nextKey })).status()).toBe(404);
  } finally {
    await store.dispose();
  }
});
