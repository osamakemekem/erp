import { randomUUID } from 'node:crypto';
import { expect, request as clients, test, type APIResponse } from '@playwright/test';
import { openCapture } from '../apps/api/dist/auth/crypto.js';
import { apiOrigin, browserOrigin, database, password, post, verifiedFixture } from './auth-fixtures';
import { representativeOrigin } from './verification-origins';

test.afterAll(async () => database.$disconnect());

test('a field representative checks in and syncs a mobile order through shipment, billing and collection', async ({ page, request }) => {
  const owner = await verifiedFixture(request, 'company');
  expect((await post(request, 'company', 'login', { email: owner, password })).status()).toBe(204);
  const headers = { Origin: browserOrigin.company };
  const root = apiOrigin + '/api/v1/workspace';
  const json = async (response: APIResponse, status: number) => {
    expect(response.status(), response.url() + ' ' + await response.text()).toBe(status);
    return response.json();
  };
  await json(await request.post(root + '/onboarding', { headers, data: {
    idempotencyKey: randomUUID(), tenantName: 'Field sales tenant',
    company: { name: 'Field distribution', code: 'FIELD', baseCurrency: 'EGP', timeZone: 'Africa/Cairo', fiscalStartMonth: 1 },
    branch: { name: 'Main branch', code: 'MAIN' },
  } }), 201);
  const { selection: { tenantId, companyId, branchId } } = await json(await request.get(root), 200);
  const tenant = root + '/tenants/' + tenantId;
  const company = tenant + '/companies/' + companyId;
  const representatives = company + '/representatives';
  const create = async (path: string, data: object) => json(await request.post(company + path, { headers, data }), 201);
  const patch = async (path: string, data: object) => json(await request.patch(company + path, { headers, data }), 200);
  const date = '2026-01-20';
  await create('/ledger/years', { name: '2026', start: '2026-01-01' });
  const account = (code: string, name: string, type: string) => create('/ledger/accounts', { code, name, type, parentId: null, postable: true });
  for (const [purpose, code, name, type] of [
    ['stockAsset', '1200', 'Inventory', 'asset'], ['goodsReceived', '2200', 'Goods received', 'liability'],
    ['costOfSales', '5100', 'Cost of sales', 'expense'], ['receivables', '1300', 'Trade receivables', 'asset'],
    ['salesRevenue', '4100', 'Sales revenue', 'revenue'],
  ]) await patch('/ledger/posting-accounts/' + purpose, { accountId: (await account(code, name, type)).id });
  const cash = await account('1100', 'Field cash', 'asset');
  const cashJournal = await create('/ledger/journals', { code: 'CSH', name: 'Cash', type: 'cash' });
  const salesJournal = await create('/ledger/journals', { code: 'SAL', name: 'Sales', type: 'sales' });
  await create('/ledger/journals', { code: 'INV', name: 'Inventory', type: 'inventory' });
  const warehouse = await create('/inventory/warehouses', { code: 'FIELD', name: 'Sales warehouse', branchId });
  const location = await create('/inventory/locations', { code: 'DISPATCH', name: 'Dispatch', warehouseId: warehouse.id });
  const cashAccount = await create('/treasury/accounts', { code: 'FIELD', name: 'Field cash', kind: 'cash', ledgerAccountId: cash.id, branchId });
  const cashMethod = await create('/treasury/methods', { code: 'CASH', name: 'Cash', kind: 'cash' });
  const customer = await create('/master/contacts', { code: 'FIELD-BUYER', name: 'Field buyer', customer: true, supplier: false });
  const priceList = await create('/master/price-lists', { code: 'FIELD', name: 'Field prices', currency: 'EGP' });
  const category = await create('/master/categories', { code: 'FIELD', name: 'Field products' });
  const unit = await create('/master/units', { code: 'EA', name: 'Each', precision: 0 });
  const product = await create('/master/products', { name: 'Field product', sku: 'FIELD-1', kind: 'stockable', categoryId: category.id, unitId: unit.id });
  await create('/master/prices', { listId: priceList.id, productId: product.id, amount: '20' });
  const intake = await create('/inventory/documents', { idempotencyKey: randomUUID(), kind: 'receipt', date, reference: 'Starting stock',
    lines: [{ productId: product.id, unitId: unit.id, quantity: '5', destinationId: location.id, inboundValue: '50' }] });
  await patch('/inventory/documents/' + intake.id + '/post', {});

  const agent = await clients.newContext();
  try {
    const email = await verifiedFixture(agent, 'company');
    expect((await post(agent, 'company', 'login', { email, password })).status()).toBe(204);
    const { roles } = await json(await request.get(tenant + '/team'), 200);
    const invitation = await json(await request.post(tenant + '/invitations', { headers, data: {
      email, roleId: roles.find((role: { code: string }) => role.code === 'field-sales-post').id, companyId, branchId,
    } }), 201);
    const row = await database.orgInvitation.findUniqueOrThrow({ where: { id: invitation.id } });
    const token = openCapture(process.env.AUTH_SECRET!, row.hash, row.capture);
    await json(await agent.post(root + '/accept-invitation', { headers, data: { token } }), 200);
    const { actorId } = await json(await agent.get(representatives + '/setup'), 200);
    const profile = await create('/representatives/profiles', { actorId, branchId, code: 'FIELD-AGENT', name: 'Field agent', locationId: location.id,
      invoiceJournalId: salesJournal.id, cashAccountId: cashAccount.id, cashMethodId: cashMethod.id, cashJournalId: cashJournal.id });
    const assignment = await create('/representatives/profiles/' + profile.id + '/customers', { contactId: customer.id, priceListId: priceList.id });
    const scopedCustomer = representatives + '/customers/' + assignment.id;
    expect((await agent.get(company + '/sales/setup')).status()).toBe(404);
    expect((await agent.get(company + '/treasury/setup')).status()).toBe(404);
    expect((await agent.get(representatives + '/customers/' + randomUUID() + '/products')).status()).toBe(404);

    const mobile = representativeOrigin;
    page.setDefaultTimeout(15_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.context().grantPermissions(['geolocation'], { origin: mobile });
    await page.context().setGeolocation({ latitude: 30.04, longitude: 31.23, accuracy: 10 });
    await page.goto(mobile + '/sign-in');
    await page.getByRole('textbox', { name: /البريد الإلكتروني|Email address/ }).fill(email);
    await page.getByLabel(/كلمة المرور|Password/).fill(password);
    await page.getByRole('button', { name: /^(تسجيل الدخول|Sign in)$/ }).click();
    await page.getByRole('button', { name: 'تبديل اللغة' }).click();
    await expect(page.getByRole('heading', { name: 'Field Sales', exact: true })).toBeVisible();
    const manifest = await json(await page.request.get(mobile + '/manifest.webmanifest'), 200);
    expect(manifest).toMatchObject({ display: 'standalone', start_url: '/' });
    await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller?.scriptURL)).toBe(mobile + '/worker.js');
    await page.getByRole('button', { name: 'FIELD-BUYER · Field buyer' }).click();
    await expect(page.getByText(/FIELD-1 · Field product.*20.0000 EGP.*Available 5/)).toBeVisible();
    const visitForm = page.getByRole('form', { name: 'Schedule visit' });
    const scheduleVisit = async (subject: string, time: string) => {
      await page.getByRole('button', { name: 'Schedule visit' }).click();
      await visitForm.getByLabel('Subject').fill(subject);
      await visitForm.getByLabel('Visit time').fill(date + 'T' + time);
      await visitForm.getByRole('button', { name: 'Schedule visit' }).click();
      await expect(visitForm).toHaveCount(0);
    };
    await scheduleVisit('Buyer check-in', '10:30');
    await scheduleVisit('Buyer follow-up without location', '11:30');
    await page.getByRole('button', { name: 'Visits', exact: true }).click();
    const checkIn = page.getByRole('article').filter({ hasText: 'Buyer check-in' });
    await checkIn.getByRole('button', { name: 'Complete with location' }).click();
    await expect(checkIn.getByText('Completed', { exact: true })).toBeVisible();
    await expect(checkIn.getByText(/30.04.*31.23/)).toBeVisible();
    const followUp = page.getByRole('article').filter({ hasText: 'Buyer follow-up without location' });
    await followUp.getByRole('button', { name: 'Complete visit', exact: true }).click();
    await expect(followUp.getByText('Completed', { exact: true })).toBeVisible();
    expect(await database.representativeVisit.findFirstOrThrow({ where: { tenantId, companyId, assignmentId: assignment.id,
      subject: 'Buyer follow-up without location' }, select: { latitude: true, longitude: true, accuracy: true } })).toEqual({
      latitude: null, longitude: null, accuracy: null,
    });

    await page.getByRole('button', { name: 'Customers', exact: true }).click();
    await page.getByRole('button', { name: 'FIELD-BUYER · Field buyer' }).click();
    const orderInput = { date, reference: 'Mobile stock order', idempotencyKey: randomUUID(),
      lines: [{ productId: product.id, unitId: unit.id, expectedPrice: '19', quantity: '2' }] };
    expect((await agent.post(scopedCustomer + '/orders', { headers, data: orderInput })).status()).toBe(409);
    await expect(page.getByRole('button', { name: 'New order' })).toBeEnabled();
    await page.getByRole('button', { name: 'FIELD-BUYER · Field buyer' }).click();
    await expect(page.getByRole('button', { name: 'New order' })).toBeEnabled();
    await page.getByRole('button', { name: 'New order' }).click();
    const orderForm = page.getByRole('form', { name: 'New order' });
    await orderForm.getByLabel('Date', { exact: true }).fill(date);
    await orderForm.getByLabel('Reference').fill(orderInput.reference);
    await orderForm.getByLabel('Include line').click();
    await orderForm.getByLabel('Quantity').fill('2');
    await page.context().setOffline(true);
    await orderForm.getByRole('button', { name: 'Save and sync' }).click();
    await expect(page.getByText(/Waiting to sync/)).toBeVisible();
    await page.context().setOffline(false);
    await expect(page.getByRole('region', { name: 'Posted record' }).getByRole('heading', { name: /Sales order/ })).toBeVisible();
    await expect(page.getByText(/Waiting to sync/)).toHaveCount(0);

    const history = () => agent.get(representatives + '/profiles/' + profile.id + '/history').then((response) => json(response, 200));
    const { total, rows: [operation] } = await history();
    expect(total).toBe(1);
    expect(operation).toMatchObject({ amount: '40.0000', orderStatus: 'submitted' });
    const replay = await json(await agent.post(scopedCustomer + '/orders', { headers, data: {
      ...orderInput, idempotencyKey: (await database.representativeOperation.findUniqueOrThrow({ where: { id: operation.id } })).idempotencyKey,
      lines: [{ ...orderInput.lines[0], expectedPrice: '20.0000' }],
    } }), 201);
    expect(replay.id).toBe(operation.id);
    const orderPath = '/sales/documents/' + operation.orderId;
    const { row: { lines: [line] } } = await json(await request.get(company + orderPath), 200);
    await patch(orderPath + '/approve', { date, locations: { [line.id]: location.id } });
    const delivery = await create(orderPath + '/deliveries', { idempotencyKey: randomUUID(), date, reference: 'Mobile dispatch',
      lines: [{ lineId: line.id, quantity: '2' }] });
    expect((await database.stockDocument.findUniqueOrThrow({ where: { id: delivery.stockDocumentId } })).ledgerEntryId).toBeTruthy();
    const balances = await json(await request.get(company + '/inventory/balances?productId=' + product.id), 200);
    expect(balances.rows[0]).toMatchObject({ onHand: '3', reserved: '0' });
    const billable = await json(await agent.get(scopedCustomer + '/orders/' + operation.orderId + '/billable'), 200);
    expect(billable).toEqual([expect.objectContaining({ id: delivery.lines[0].id, quantity: expect.stringMatching(/^2(?:\.0+)?$/) })]);

    await page.getByRole('button', { name: 'History', exact: true }).click();
    await page.getByRole('button', { name: 'Post invoice' }).click();
    const invoiceForm = page.getByRole('form', { name: 'New invoice' });
    await invoiceForm.getByLabel('Date', { exact: true }).fill(date);
    await invoiceForm.getByLabel('Reference').fill('Field invoice');
    await invoiceForm.getByLabel('Include line').click();
    await invoiceForm.getByRole('button', { name: 'Save and sync' }).click();
    const receipt = page.getByRole('region', { name: 'Posted record' });
    await expect(receipt.getByRole('heading', { name: /^Invoice/ })).toBeVisible();
    const { rows: [invoice] } = await history();
    expect(invoice).toMatchObject({ kind: 'invoice', amount: '40.0000' });
    const invoiceRecord = await database.salesInvoice.findUniqueOrThrow({ where: { id: invoice.invoiceId } });
    expect(invoiceRecord.ledgerEntryId).toBeTruthy();

    await page.getByRole('button', { name: 'Customers', exact: true }).click();
    await page.getByRole('button', { name: 'FIELD-BUYER · Field buyer' }).click();
    await page.getByRole('button', { name: 'New collection' }).click();
    const collection = page.getByRole('form', { name: 'New collection' });
    await collection.getByLabel('Date', { exact: true }).fill(date);
    await collection.getByLabel('Reference').fill('Cash collected');
    await collection.getByLabel('Invoice', { exact: true }).selectOption(invoice.invoiceId);
    await collection.getByLabel('Amount').fill('40');
    await page.route('**/representatives/customers/' + assignment.id + '/collections', async (route) => {
      const posted = await route.fetch();
      await route.abort();
      expect(posted.status()).toBe(201);
    }, { times: 1 });
    await collection.getByRole('button', { name: 'Save and sync' }).click();
    const localDrafts = page.getByRole('region', { name: 'Local drafts' });
    await expect(localDrafts.getByText(/Field buyer.*Waiting to sync/)).toBeVisible();
    await expect.poll(() => database.treasuryAllocation.count({ where: { invoiceId: invoice.invoiceId } })).toBe(1);
    await localDrafts.getByRole('button', { name: 'Retry' }).click();
    await expect(receipt.getByRole('heading', { name: /^Collection receipt/ })).toBeVisible();
    await expect(localDrafts).toHaveCount(0);
    await expect(receipt.getByRole('button', { name: 'Print' })).toBeVisible();
    expect(await json(await agent.get(scopedCustomer + '/open-invoices'), 200)).toEqual([]);
    expect(await database.treasuryAllocation.count({ where: { invoiceId: invoice.invoiceId } })).toBe(1);

    await page.getByRole('button', { name: 'Performance', exact: true }).click();
    await page.getByLabel('From date').fill(date);
    await page.getByLabel('To date').fill(date);
    await page.getByRole('button', { name: 'Run performance report' }).click();
    await expect(page.getByText(/Collection · 1 · 40.0000 EGP/)).toBeVisible();
    await expect(page.getByText(/Visits · Completed · 2/)).toBeVisible();
  } finally {
    await agent.dispose();
  }
});
