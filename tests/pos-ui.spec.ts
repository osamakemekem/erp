import { randomUUID } from 'node:crypto';
import { expect, request as clients, test } from '@playwright/test';
import { openCapture } from '../apps/api/dist/auth/crypto.js';
import { apiOrigin, browserOrigin, database, loginPage, password, post, verifiedFixture } from './auth-fixtures';

test.afterAll(async () => database.$disconnect());

test('point of sale configures a scoped terminal and reconciles a cashier shift against the drawer ledger', async ({ page, request }) => {
  const email = await verifiedFixture(request, 'company');
  expect((await post(request, 'company', 'login', { email, password })).status()).toBe(204);
  const headers = { Origin: browserOrigin.company };
  const root = apiOrigin + '/api/v1/workspace';
  const onboarding = await request.post(root + '/onboarding', { headers, data: {
    idempotencyKey: randomUUID(), tenantName: 'POS tenant',
    company: { name: 'Retail company', code: 'RETAIL', baseCurrency: 'EGP', timeZone: 'Africa/Cairo', fiscalStartMonth: 1 },
    branch: { name: 'Retail branch', code: 'MAIN' },
  } });
  expect(onboarding.status()).toBe(201);
  const { selection: { tenantId, companyId, branchId } } = await (await request.get(root)).json();
  const tenant = root + '/tenants/' + tenantId;
  const company = tenant + '/companies/' + companyId;
  const pos = company + '/pos';
  const create = async (path: string, data: object) => {
    const result = await request.post(company + path, { headers, data });
    expect(result.status(), path).toBe(201);
    return result.json();
  };

  await create('/ledger/years', { name: '2026', start: '2026-01-01' });
  const currentYear = new Intl.DateTimeFormat('en', { timeZone: 'Africa/Cairo', year: 'numeric' }).format(new Date());
  if (currentYear !== '2026') await create('/ledger/years', { name: currentYear, start: currentYear + '-01-01' });
  const cashLedger = await create('/ledger/accounts', { code: '1100', name: 'Drawer asset', type: 'asset', parentId: null, postable: true });
  const income = await create('/ledger/accounts', { code: '4100', name: 'Cash income', type: 'revenue', parentId: null, postable: true });
  const cashJournal = await create('/ledger/journals', { code: 'CSH', name: 'Cash', type: 'cash' });
  const salesJournal = await create('/ledger/journals', { code: 'SAL', name: 'Retail sales', type: 'sales' });
  const warehouse = await create('/inventory/warehouses', { code: 'MAIN', name: 'Retail warehouse', branchId });
  const location = await create('/inventory/locations', { code: 'SHOP', name: 'Shop floor', warehouseId: warehouse.id });
  const cashAccount = await create('/treasury/accounts', { code: 'TILL', name: 'Main drawer', kind: 'cash', ledgerAccountId: cashLedger.id, branchId });
  const cashMethod = await create('/treasury/methods', { code: 'CASH', name: 'Cash', kind: 'cash' });
  const customer = await create('/master/contacts', { code: 'WALKIN', name: 'Walk-in customer', customer: true, supplier: false });
  const priceList = await create('/master/price-lists', { code: 'RETAIL', name: 'Retail prices', currency: 'EGP' });

  await loginPage(page, 'company', email);
  await page.getByRole('button', { name: 'تبديل اللغة' }).click();
  await page.getByRole('link', { name: 'Point of sale', exact: true }).click();
  await page.getByRole('button', { name: 'Add terminal' }).click();
  const terminalSetup = page.getByRole('form', { name: 'POS terminal' });
  await terminalSetup.getByLabel('Code', { exact: true }).fill('COUNTER');
  await terminalSetup.getByLabel('Name', { exact: true }).fill('Checkout counter');
  await terminalSetup.getByRole('combobox', { name: 'Branch', exact: true }).selectOption(branchId);
  await terminalSetup.getByRole('combobox', { name: 'Stock location' }).selectOption(location.id);
  await terminalSetup.getByRole('combobox', { name: 'Cash drawer' }).selectOption(cashAccount.id);
  await terminalSetup.getByRole('combobox', { name: 'Walk-in customer' }).selectOption(customer.id);
  await terminalSetup.getByRole('combobox', { name: 'Price list' }).selectOption(priceList.id);
  await terminalSetup.getByRole('combobox', { name: 'Sales journal' }).selectOption(salesJournal.id);
  await terminalSetup.getByRole('button', { name: 'Save terminal' }).click();
  await expect(page.getByRole('button', { name: 'Checkout counter' })).toBeVisible();
  const { terminals: [terminal] } = await (await request.get(pos + '/setup')).json();
  expect(terminal).toMatchObject({ branchId, salesJournalId: salesJournal.id, cashAccountId: cashAccount.id, canAdmin: true });

  const cashier = await clients.newContext();
  const outsider = await clients.newContext();
  try {
    for (const [client, branch] of [[cashier, branchId], [outsider, null]] as const) {
      const actor = await verifiedFixture(client, 'company');
      expect((await post(client, 'company', 'login', { email: actor, password })).status()).toBe(204);
      if (branch) {
        const { roles } = await (await request.get(tenant + '/team')).json();
        const invitation = await request.post(tenant + '/invitations', { headers, data: {
          email: actor, roleId: roles.find((role: { code: string }) => role.code === 'pos-cashier').id, companyId, branchId: branch,
        } });
        expect(invitation.status()).toBe(201);
        const row = await database.orgInvitation.findUniqueOrThrow({ where: { id: (await invitation.json()).id } });
        const token = openCapture(process.env.AUTH_SECRET!, row.hash, row.capture);
        expect((await client.post(root + '/accept-invitation', { headers, data: { token } })).status()).toBe(200);
      }
    }
    expect((await outsider.get(pos + '/setup')).status()).toBe(404);
    const cashierSetup = await (await cashier.get(pos + '/setup')).json();
    expect(cashierSetup).toMatchObject({ admin: false, terminals: [{ id: terminal.id, canOperate: true, canAdmin: false }] });
    expect((await cashier.get(pos + '/options/customers')).status()).toBe(404);

    const opening = { openingCash: '100', idempotencyKey: randomUUID() };
    const shiftPath = pos + '/terminals/' + terminal.id + '/shifts';
    const concurrent = await Promise.all([
      request.post(shiftPath, { headers, data: opening }),
      request.post(shiftPath, { headers, data: { ...opening, idempotencyKey: randomUUID() } }),
    ]);
    expect(concurrent.map((response) => response.status()).sort()).toEqual([201, 409]);
    const shift = await concurrent.find((response) => response.status() === 201)!.json();
    expect((await (await request.post(shiftPath, { headers, data: { ...opening, idempotencyKey: shift.idempotencyKey } })).json()).id).toBe(shift.id);
    expect((await cashier.get(pos + '/shifts/' + shift.id)).status()).toBe(404);
    expect((await cashier.patch(pos + '/shifts/' + shift.id + '/close', { headers, data: { countedCash: '100' } })).status()).toBe(404);
    expect((await request.patch(pos + '/terminals/' + terminal.id, { headers, data: { name: terminal.name, active: false } })).status()).toBe(409);

    await create('/treasury/settlements', { idempotencyKey: randomUUID(), date: '2026-01-20', reference: 'Cash during shift', kind: 'receipt',
      accountId: cashAccount.id, methodId: cashMethod.id, journalId: cashJournal.id, offsetAccountId: income.id, amount: '20' });
    await page.reload();
    await page.getByRole('button', { name: 'Checkout counter' }).click();
    const closing = page.getByRole('form', { name: 'Close shift' });
    await expect(closing).toHaveCount(1);
    await expect(closing.getByText('120.0000 EGP', { exact: true })).toBeVisible();
    expect((await request.patch(pos + '/shifts/' + shift.id + '/close', { headers, data: { countedCash: '118' } })).status()).toBe(409);
    await closing.getByLabel('Counted cash').fill('118');
    await closing.getByLabel('Reason for cash difference').fill('Drawer count two under');
    await closing.getByRole('button', { name: 'Close shift' }).click();
    await expect(page.getByRole('table', { name: 'Shift history' }).getByText('Drawer count two under', { exact: true })).toBeVisible();
    const stored = await (await request.get(pos + '/shifts/' + shift.id)).json();
    expect(stored).toMatchObject({ countedCash: '118', expectedCash: '120.0000', discrepancyNote: 'Drawer count two under' });
    expect((await request.patch(pos + '/shifts/' + shift.id + '/close', { headers, data: { countedCash: '119' } })).status()).toBe(409);

    const addAccount = (code: string, name: string, type: string) => create('/ledger/accounts', { code, name, type, parentId: null, postable: true });
    const stockAsset = await addAccount('1200', 'Retail inventory', 'asset');
    const receiving = await addAccount('2200', 'Goods received', 'liability');
    const costOfSales = await addAccount('5100', 'Retail cost of sales', 'expense');
    const receivables = await addAccount('1300', 'Trade receivables', 'asset');
    const outputTax = await addAccount('2300', 'Output tax', 'liability');
    const bankLedger = await addAccount('1110', 'Card settlement bank', 'asset');
    for (const [purpose, accountId] of [
      ['stockAsset', stockAsset.id], ['goodsReceived', receiving.id], ['costOfSales', costOfSales.id],
      ['receivables', receivables.id], ['salesRevenue', income.id], ['outputTax', outputTax.id],
    ]) {
      expect((await request.patch(company + '/ledger/posting-accounts/' + purpose, { headers, data: { accountId } })).status()).toBe(200);
    }
    await create('/ledger/journals', { code: 'INV', name: 'Inventory', type: 'inventory' });
    const bankJournal = await create('/ledger/journals', { code: 'BNK', name: 'Card bank', type: 'bank' });
    const bank = await create('/treasury/accounts', { code: 'BANK', name: 'Card bank', kind: 'bank', ledgerAccountId: bankLedger.id, branchId });
    const card = await create('/treasury/methods', { code: 'CARD', name: 'Card', kind: 'card' });
    await page.getByRole('button', { name: 'Add tender channel' }).click();
    const channelForm = page.getByRole('form', { name: 'Tender channel' });
    await channelForm.getByRole('combobox', { name: 'Treasury account' }).selectOption(cashAccount.id);
    await channelForm.getByRole('combobox', { name: 'Tender method' }).selectOption(cashMethod.id);
    await channelForm.getByRole('combobox', { name: 'Treasury journal' }).selectOption(cashJournal.id);
    await channelForm.getByRole('button', { name: 'Save tender channel' }).click();
    await expect(page.getByText('Cash · Active', { exact: false })).toBeVisible();
    const [cashChannel] = await (await request.get(pos + '/terminals/' + terminal.id + '/channels')).json();
    const cardChannel = await create('/pos/terminals/' + terminal.id + '/channels', { methodId: card.id, accountId: bank.id, journalId: bankJournal.id });
    const category = await create('/master/categories', { code: 'RETAIL', name: 'Retail' });
    const unit = await create('/master/units', { code: 'EA', name: 'Each', precision: 0 });
    const tax = await create('/ledger/taxes', { code: 'VAT', name: 'Retail VAT', percent: '10', inclusive: false, active: true });
    const product = await create('/master/products', { name: 'Retail product', sku: 'RETAIL-1', barcode: '0000042',
      kind: 'stockable', categoryId: category.id, unitId: unit.id, taxId: tax.id });
    await create('/master/prices', { listId: priceList.id, productId: product.id, amount: '20' });
    const intake = await create('/inventory/documents', { idempotencyKey: randomUUID(), kind: 'receipt', reference: 'Retail starting stock', date: '2026-01-20',
      lines: [{ productId: product.id, unitId: unit.id, quantity: '5', destinationId: location.id, inboundValue: '50' }] });
    expect((await request.patch(company + '/inventory/documents/' + intake.id + '/post', { headers, data: {} })).status()).toBe(200);

    const cashierShiftResponse = await cashier.post(shiftPath, { headers, data: { openingCash: '100', idempotencyKey: randomUUID() } });
    expect(cashierShiftResponse.status()).toBe(201);
    const cashierShift = await cashierShiftResponse.json();
    expect((await cashier.get(company + '/sales/setup')).status()).toBe(404);
    expect((await cashier.get(company + '/treasury/setup')).status()).toBe(404);
    const catalog = await cashier.get(pos + '/terminals/' + terminal.id + '/products?barcode=0000042');
    expect((await catalog.json())[0]).toMatchObject({ id: product.id, price: '20.0000' });
    const checkoutPath = pos + '/shifts/' + cashierShift.id + '/checkout';
    const sale = { idempotencyKey: randomUUID(),
      lines: [{ productId: product.id, unitId: unit.id, quantity: '2', expectedPrice: '20', discountPercent: '10' }],
      payments: [{ channelId: cashChannel.id, amount: '20' }, { channelId: cardChannel.id, amount: '19.60', reference: 'CARD-123' }],
    };
    expect((await cashier.post(checkoutPath, { headers, data: { ...sale, idempotencyKey: randomUUID(),
      lines: [{ ...sale.lines[0], expectedPrice: '19' }] } })).status()).toBe(409);
    const posted = await Promise.all([1, 2].map(() => cashier.post(checkoutPath, { headers, data: sale })));
    expect(posted.map((response) => response.status())).toEqual([201, 201]);
    const receipts = await Promise.all(posted.map((response) => response.json()));
    expect(receipts[0]).toMatchObject({ id: receipts[1].id, amount: '39.6000', tax: '3.6000',
      payments: expect.arrayContaining([expect.objectContaining({ method: 'Cash', amount: '20.0000' }),
        expect.objectContaining({ method: 'Card', amount: '19.6000', reference: 'CARD-123' })]) });
    const available = async () => (await (await request.get(company + '/inventory/balances?productId=' + product.id)).json()).rows[0].onHand;
    const drawer = async () => {
      const response = await cashier.get(pos + '/shifts/' + cashierShift.id);
      expect(response.status()).toBe(200);
      return response.json();
    };
    const ledgerBalances = async () => {
      const response = await request.get(company + '/ledger/reports?from=2026-01-01&to=' + currentYear + '-12-31');
      expect(response.status()).toBe(200);
      const { rows } = await response.json();
      return Object.fromEntries(rows.map(({ code, closing }) => [code, closing]));
    };
    expect(await available()).toBe('3');
    expect(await database.treasuryAllocation.count({ where: { invoiceId: receipts[0].invoiceId } })).toBe(2);
    expect(await drawer()).toMatchObject({ expectedCash: '120.0000' });
    expect(await ledgerBalances()).toMatchObject({ '1100': '40.0000', '1110': '19.6000', '1200': '30.0000', '1300': '0.0000' });
    const refundPath = pos + '/shifts/' + cashierShift.id + '/refunds';
    const refund = { idempotencyKey: randomUUID(), receiptId: receipts[0].id };
    expect((await cashier.post(refundPath, { headers, data: refund })).status()).toBe(404);
    const refundResponse = await request.post(refundPath, { headers, data: refund });
    expect(refundResponse.status()).toBe(201);
    expect(await refundResponse.json()).toMatchObject({ originalId: receipts[0].id, amount: '39.6000' });
    expect(await available()).toBe('5');
    expect((await request.post(refundPath, { headers, data: { ...refund, idempotencyKey: randomUUID() } })).status()).toBe(409);
    expect(await drawer()).toMatchObject({ expectedCash: '100.0000' });
    expect(await ledgerBalances()).toMatchObject({ '1100': '20.0000', '1110': '0.0000', '1200': '50.0000', '1300': '0.0000' });

    await page.reload();
    await page.getByRole('button', { name: 'Checkout counter' }).click();
    const scan = page.getByLabel('Scan barcode', { exact: true });
    await scan.fill('0000042');
    await scan.press('Enter');
    const checkout = page.getByRole('form', { name: 'Checkout' });
    await expect(checkout.getByText('22.0000 EGP', { exact: true }).first()).toBeVisible();
    await checkout.getByRole('group', { name: 'Cash', exact: true }).getByLabel('Tender amount').fill('22');
    await page.context().setOffline(true);
    await checkout.getByRole('button', { name: 'Complete sale' }).click();
    await expect(page.getByText('Waiting to sync', { exact: false })).toBeVisible();
    await page.context().setOffline(false);
    const receipt = page.getByRole('region', { name: 'POS receipt' });
    await expect(receipt.getByRole('button', { name: 'Print receipt' })).toBeVisible();
    await expect(page.getByText('Waiting to sync', { exact: false })).toHaveCount(0);
    expect(await available()).toBe('4');
    expect((await (await request.get(pos + '/terminals/' + terminal.id + '/receipts')).json()).total).toBe(3);
    const closeCount = { countedCash: '122' };
    const closed = await cashier.patch(pos + '/shifts/' + cashierShift.id + '/close', { headers, data: closeCount });
    expect(closed.status()).toBe(200);
    expect(await closed.json()).toMatchObject({ expectedCash: '122.0000', countedCash: '122', discrepancyNote: null });
    expect(await ledgerBalances()).toMatchObject({ '1100': '42.0000', '1110': '0.0000', '1200': '40.0000', '1300': '0.0000',
      '2300': '-2.0000', '5100': '10.0000' });
    const priorYear = String(Number(currentYear) - 1);
    const periods = { definition: { dataset: 'pos',branchId,from: currentYear + '-01-01',to: currentYear + '-12-31' },
      comparison: { from: priorYear + '-01-01',to: priorYear + '-12-31' } };
    const compare = company + '/analytics/compare';
    const comparison = await request.post(compare, { headers,data: periods });
    expect(comparison.status()).toBe(201);
    expect(await comparison.json()).toMatchObject({ primary: { count: 3, amount: '22.0000' }, comparison: { count: 0, amount: null },
      delta: { count: 3, amount: '22.0000' } });
    expect((await cashier.post(compare, { headers,data: periods })).status()).toBe(404);
    expect((await request.post(compare, { headers,data: { ...periods,definition: { ...periods.definition,branchId: randomUUID() } } })).status()).toBe(404);
  } finally {
    await Promise.all([cashier.dispose(), outsider.dispose()]);
  }
});
