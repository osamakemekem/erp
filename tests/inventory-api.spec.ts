import { randomUUID } from 'node:crypto';
import { expect, request as clients, test } from '@playwright/test';
import { useChallenge } from '../apps/api/dist/auth/accounts.js';
import { openCapture } from '../apps/api/dist/auth/crypto.js';
import { apiOrigin, browserOrigin, capturedToken, database, fixture, organizationFixture, password, post, verifiedFixture } from './auth-fixtures';

const root = apiOrigin + '/api/v1/workspace';
const headers = { Origin: browserOrigin.company };
const company = { name: 'Stock company', code: 'STOCK', baseCurrency: 'EGP', timeZone: 'Africa/Cairo', fiscalStartMonth: 1 };

test.afterAll(async () => database.$disconnect());

test('opening stock CSV stages one reviewed draft and reconciles FIFO, serials and the clearing account', async () => {
  const owner = await clients.newContext();
  const outsider = await clients.newContext();
  try {
    async function login(client: typeof owner) {
      const email = await fixture('company');
      await useChallenge(database, 'company', { kind: 'verify', token: await capturedToken('company', email, 'verify') });
      expect((await post(client, 'company', 'login', { email, password })).status()).toBe(204);
      return email;
    }
    const email = await login(owner);
    const clerkEmail = await login(outsider);
    await organizationFixture(email, { idempotencyKey: randomUUID(), tenantName: 'Opening stock fixture',
      company: { ...company, baseCurrency: 'SAR', timeZone: 'Asia/Riyadh' }, branch: { code: 'MAIN', name: 'Main' } });
    const { selection } = await (await owner.get(root)).json();
    const path = root + '/tenants/' + selection.tenantId + '/companies/' + selection.companyId;
    const actor = await database.authIdentity.findUniqueOrThrow({ where: { realm_email: { realm: 'company', email } } });
    const clerk = await database.authIdentity.findUniqueOrThrow({ where: { realm_email: { realm: 'company', email: clerkEmail } } });
    const stock = path + '/inventory';
    const create = async (route: string, data: object) => {
      const response = await owner.post(path + route, { headers, data });
      expect(response.status(), route).toBe(201);
      return response.json();
    };
    const account = (code: string, name: string, type: string) => create('/ledger/accounts', { code, name, type, parentId: null, postable: true });
    const asset = await account('1200', 'Stock asset', 'asset');
    const clearing = await account('3100', 'Opening stock clearing', 'equity');
    const expense = await account('5100', 'Cost of sales', 'expense');
    const mapping = (purpose: string, accountId: string) => owner.patch(path + '/ledger/posting-accounts/' + purpose, { headers, data: { accountId } });
    expect((await mapping('stockOpeningClearing', expense.id)).status()).toBe(409);
    expect((await mapping('stockOpeningClearing', clearing.id)).status()).toBe(200);
    expect((await mapping('stockAsset', asset.id)).status()).toBe(200);
    expect((await mapping('costOfSales', expense.id)).status()).toBe(200);
    await create('/ledger/journals', { code: 'STK', name: 'Inventory journal', type: 'inventory' });
    await create('/ledger/years', { name: '2026 opening year', start: '2026-01-01' });
    const category = await create('/master/categories', { code: 'PKG', name: 'Packaging' });
    const unit = await create('/master/units', { code: 'EA', name: 'Each', precision: 0 });
    const item = (sku: string) => create('/master/products', { sku, name: sku, kind: 'stockable', categoryId: category.id, unitId: unit.id });
    const lotItem = await item('CARTON-1');
    const serialItem = await item('DEVICE-1');
    const warehouse = await create('/inventory/warehouses', { code: 'MAIN', name: 'Main stock warehouse', branchId: selection.branchId });
    const location = await create('/inventory/locations', { code: 'A', name: 'Rack A', warehouseId: warehouse.id });
    const secondLocation = await create('/inventory/locations', { code: 'B', name: 'Rack B', warehouseId: warehouse.id });
    expect((await owner.patch(stock + '/products/' + lotItem.id + '/tracking-mode', { headers, data: { mode: 'lot' } })).status()).toBe(200);
    expect((await owner.patch(stock + '/products/' + lotItem.id + '/cost-method', { headers, data: { method: 'fifo' } })).status()).toBe(200);
    expect((await owner.patch(stock + '/products/' + serialItem.id + '/tracking-mode', { headers, data: { mode: 'serial' } })).status()).toBe(200);
    const columns = 'sku,warehouseCode,locationCode,quantity,inboundValue,traceCode,expiresOn';
    const opening = stock + '/opening-stock';
    const template = await owner.get(opening + '/import-template');
    expect(template.status()).toBe(200);
    expect((await template.text()).trim()).toBe(columns);
    expect((await outsider.get(opening + '/import-template')).status()).toBe(404);
    expect((await outsider.get(stock + '/receipt-aging')).status()).toBe(404);
    expect((await outsider.get(stock + '/inactivity')).status()).toBe(404);
    const tenant = root + '/tenants/' + selection.tenantId;
    const newRole = await owner.post(tenant + '/roles', { headers, data: {
      name: 'Opening stock clerk', permissions: ['workspace.read', 'inventory.view', 'inventory.create'],
    } });
    expect(newRole.status()).toBe(201);
    const invitation = await owner.post(tenant + '/invitations', { headers, data: {
      email: clerkEmail, companyId: selection.companyId, branchId: null, roleId: (await newRole.json()).id,
    } });
    expect(invitation.status()).toBe(201);
    const invite = await database.orgInvitation.findUniqueOrThrow({ where: { id: (await invitation.json()).id } });
    expect((await outsider.post(root + '/accept-invitation', { headers, data: {
      token: openCapture(process.env.AUTH_SECRET!, invite.hash, invite.capture),
    } })).status()).toBe(200);
    const csv = columns + '\nCARTON-1,MAIN,A,5,24.1250,LOT-01,2026-12-31\nDEVICE-1,MAIN,A,1,7.0000,00130,\n';
    const input = { idempotencyKey: randomUUID(), date: '2026-01-01', reference: 'Cutover stock', csv };
    const preview = (data: object) => owner.post(opening + '/import-preview', { headers, data });
    const save = (data: object) => owner.post(opening + '/import', { headers, data });
    const postStock = (id: string) => owner.patch(stock + '/documents/' + id + '/post', { headers, data: {} });
    const proposed = await preview(input);
    expect(proposed.status()).toBe(200);
    expect(await proposed.json()).toMatchObject({ canImport: true, currency: 'SAR', totalValue: '31.1250',
      rows: [{ code: 'CARTON-1', quantity: '5', value: '24.1250', status: 'ready' }, { code: 'DEVICE-1', traceCode: '00130', status: 'ready' }] });
    const invalid = { ...input, csv: csv.replace('CARTON-1,MAIN,A,5', 'CARTON-1,MAIN,OTHER,5') };
    expect(await (await preview(invalid)).json()).toMatchObject({ canImport: false, rows: [{ status: 'missingReference' }, { status: 'ready' }] });
    expect((await save(invalid)).status()).toBe(409);
    expect((await save({ ...input, csv: csv + 'DEVICE-1,MAIN,B,1,7,00130,\n' })).status()).toBe(409);
    expect((await save({ ...input, date: '2025-12-31' })).status()).toBe(409);
    expect((await (await owner.get(stock + '/documents')).json()).rows).toHaveLength(0);

    const clerkImport = (data: object) => outsider.post(opening + '/import', { headers, data });
    expect((await outsider.post(opening + '/import-preview', { headers, data: input })).status()).toBe(200);
    expect((await outsider.get(path + '/ledger/setup')).status()).toBe(404);
    const results = await Promise.all([clerkImport(input), clerkImport(input)]);
    expect(results.map((response) => response.status())).toEqual([201, 201]);
    const [draft, retry] = await Promise.all(results.map((response) => response.json()));
    expect(draft).toMatchObject({ id: retry.id, kind: 'opening', status: 'draft', ledgerEntryId: null, openingImportedById: clerk.id });
    expect((await outsider.patch(stock + '/documents/' + draft.id + '/post', { headers, data: {} })).status()).toBe(404);
    expect((await (await owner.get(stock + '/balances')).json()).rows).toHaveLength(0);
    expect((await owner.patch(stock + '/documents/' + draft.id, { headers, data: { date: '2026-01-02', reference: input.reference } })).status()).toBe(409);
    const competing = await save({ ...input, idempotencyKey: randomUUID() });
    expect(competing.status()).toBe(201);
    const competingDraft = await competing.json();
    const postResults = await Promise.all([postStock(draft.id), postStock(competingDraft.id)]);
    expect(postResults.map((response) => response.status()).sort()).toEqual([200, 409]);
    const posted = await postResults.find((response) => response.status() === 200)!.json();
    expect(posted).toMatchObject({ status: 'posted', postedById: actor.id, ledgerEntryId: expect.any(String) });
    expect((await (await postStock(posted.id)).json()).ledgerEntryId).toBe(posted.ledgerEntryId);
    expect((await save({ ...input, idempotencyKey: randomUUID() })).status()).toBe(409);
    const journals = await (await owner.get(path + '/ledger/entries')).json();
    expect(journals.rows).toHaveLength(1);
    expect(journals.rows[0].lines).toMatchObject([
      { accountId: asset.id, debit: '24.125' }, { accountId: clearing.id, credit: '24.125' },
      { accountId: asset.id, debit: '7' }, { accountId: clearing.id, credit: '7' },
    ]);
    const tracked = await (await owner.get(stock + '/tracking-balances')).json();
    expect(tracked.rows).toEqual(expect.arrayContaining([
      expect.objectContaining({ productId: lotItem.id, code: 'LOT-01', quantity: '5.000000' }),
      expect.objectContaining({ productId: serialItem.id, code: '00130', quantity: '1.000000' }),
    ]));
    const delivery = await create('/inventory/documents', { idempotencyKey: randomUUID(), kind: 'delivery',
      reference: 'Cutover stock consumption', date: '2026-01-02',
      lines: [{ productId: lotItem.id, unitId: unit.id, sourceId: location.id, quantity: '2' }],
    });
    const delivered = await postStock(delivery.id);
    expect(delivered.status()).toBe(200);
    expect((await delivered.json()).lines[0].costAllocations).toMatchObject([{ value: '9.65', layer: { origin: { document: { reference: input.reference } } } }]);
    expect((await save({ ...input, idempotencyKey: randomUUID(), csv: columns + '\nCARTON-1,MAIN,B,2,10,LOT-01,2026-12-31\n' })).status()).toBe(409);
    const valuation = await (await owner.get(stock + '/valuation')).json();
    expect(valuation.rows).toEqual(expect.arrayContaining([
      expect.objectContaining({ productId: lotItem.id, quantity: '3', value: '14.475' }),
      expect.objectContaining({ productId: serialItem.id, quantity: '1', value: '7' }),
    ]));
    const inactivityResponse = await owner.get(stock + '/inactivity?minimumDays=0');
    expect(inactivityResponse.status()).toBe(200);
    const inactivity = await inactivityResponse.json();
    const days = (date: string) => (Date.parse(inactivity.asOf) - Date.parse(date)) / 86_400_000;
    expect(inactivity).toMatchObject({ total: 2, rows: [
      { productId: serialItem.id, locationId: location.id, lastDate: '2026-01-01', inactiveDays: days('2026-01-01'), onHand: '1' },
      { productId: lotItem.id, locationId: location.id, lastDate: '2026-01-02', inactiveDays: days('2026-01-02'), onHand: '3', available: '3' },
    ] });
    const threshold = await owner.get(stock + '/inactivity?minimumDays=' + days('2026-01-01'));
    expect(await threshold.json()).toMatchObject({ total: 1, rows: [{ productId: serialItem.id }] });
    const byProduct = await owner.get(stock + '/inactivity?minimumDays=0&productId=' + lotItem.id);
    expect(await byProduct.json()).toMatchObject({ total: 1, rows: [{ productId: lotItem.id }] });
    expect((await owner.get(stock + '/inactivity?minimumDays=-1')).status()).toBe(400);
    const transfer = await create('/inventory/documents', { idempotencyKey: randomUUID(), kind: 'transfer',
      reference: 'Move one opening carton', date: '2026-01-03', lines: [{ productId: lotItem.id, unitId: unit.id,
        sourceId: location.id, destinationId: secondLocation.id, quantity: '1' }],
    });
    expect((await postStock(transfer.id)).status()).toBe(200);
    const originResponse = await owner.get(stock + '/receipt-aging?productId=' + lotItem.id);
    expect(originResponse.status()).toBe(200);
    expect(await originResponse.json()).toMatchObject({ total: 2, rows: expect.arrayContaining([
      expect.objectContaining({ locationId: location.id, recordedOn: '2026-01-01', basis: 'opening', ageDays: null, quantity: '2' }),
      expect.objectContaining({ locationId: secondLocation.id, recordedOn: '2026-01-01', basis: 'opening', ageDays: null, quantity: '1' }),
    ]) });
    await create('/inventory/documents', { idempotencyKey: randomUUID(), kind: 'delivery',
      reference: 'Unposted opening carton issue', date: '2026-01-04',
      lines: [{ productId: lotItem.id, unitId: unit.id, sourceId: location.id, quantity: '1' }],
    });
    const moved = await owner.get(stock + '/inactivity?minimumDays=0&productId=' + lotItem.id);
    expect(await moved.json()).toMatchObject({ total: 2, rows: expect.arrayContaining([
      expect.objectContaining({ locationId: location.id, lastDate: '2026-01-03', onHand: '2' }),
      expect.objectContaining({ locationId: secondLocation.id, lastDate: '2026-01-03', onHand: '1' }),
    ]) });
    const report = await (await owner.get(path + '/ledger/reports?from=2026-01-01&to=2026-01-31')).json();
    expect(report).toMatchObject({ balance: { assets: '21.4750', equity: '31.1250' }, profit: { revenue: '0.0000', expenses: '9.6500' } });
  } finally {
    await owner.dispose();
    await outsider.dispose();
  }
});

test('branch warehouses transfer, count and adjust stock and reconcile valuation with the ledger', async () => {
  const owner = await clients.newContext();
  const outsider = await clients.newContext();
  try {
    const email = await verifiedFixture(owner, 'company');
    expect((await post(owner, 'company', 'login', { email, password })).status()).toBe(204);
    const onboard = await owner.post(root + '/onboarding', { headers, data: {
      idempotencyKey: randomUUID(), tenantName: 'Stock fixture', company, branch: { name: 'Main', code: 'MAIN' },
    } });
    expect(onboard.status()).toBe(201);
    const { selection } = await (await owner.get(root)).json();
    const path = root + '/tenants/' + selection.tenantId + '/companies/' + selection.companyId;
    const stock = path + '/inventory';
    const create = async (route: string, data: object) => {
      const response = await owner.post(path + route, { headers, data });
      expect(response.status(), route).toBe(201);
      return response.json();
    };
    const asset = await create('/ledger/accounts', { code: '1200', name: 'Inventory stock', type: 'asset', parentId: null, postable: true });
    const offset = await create('/ledger/accounts', { code: '2010', name: 'Goods received', type: 'liability', parentId: null, postable: true });
    const cost = await create('/ledger/accounts', { code: '5100', name: 'Cost of sales', type: 'expense', parentId: null, postable: true });
    for (const [purpose, accountId] of [['stockAsset', asset.id], ['goodsReceived', offset.id], ['costOfSales', cost.id], ['stockAdjustmentLoss', cost.id]]) {
      expect((await owner.patch(path + '/ledger/posting-accounts/' + purpose, { headers, data: { accountId } })).status()).toBe(200);
    }
    await create('/ledger/journals', { code: 'STK', name: 'Stock journal', type: 'inventory' });
    await create('/ledger/years', { name: '2026 stock year', start: '2026-01-01' });
    const category = await create('/master/categories', { code: 'STOCK', name: 'Stock parts' });
    const unit = await create('/master/units', { code: 'EA', name: 'Each', precision: 0 });
    const productFields = { name: 'Product', categoryId: category.id, unitId: unit.id };
    const product = await create('/master/products', { ...productFields, sku: 'STK-1', kind: 'stockable' });
    const service = await create('/master/products', { ...productFields, sku: 'SRV-1', kind: 'service' });
    const warehouse = await create('/inventory/warehouses', { code: 'MAIN', name: 'Main stock warehouse', branchId: selection.branchId });
    const depot = await create('/branches', { name: 'North depot', code: 'NORTH' });
    const depotWarehouse = await create('/inventory/warehouses', { code: 'DEPOT', name: 'Depot stock warehouse', branchId: depot.id });
    const a = await create('/inventory/locations', { code: 'A', name: 'Rack A', warehouseId: warehouse.id });
    const b = await create('/inventory/locations', { code: 'B', name: 'Rack B', warehouseId: depotWarehouse.id });
    const item = { productId: product.id, unitId: unit.id };
    const draft = (kind: string, reference: string, lines: object[], date = '2026-01-12') => ({
      idempotencyKey: randomUUID(), kind, reference, date, lines,
    });
    const postDocument = (id: string) => owner.patch(stock + '/documents/' + id + '/post', { headers, data: {} });
    const postAndGet = async (data: object) => {
      const doc = await create('/inventory/documents', data);
      const posted = await postDocument(doc.id);
      expect(posted.status(), doc.reference).toBe(200);
      return posted.json();
    };
    const invalid = draft('receipt', 'Service check', [{ ...item, productId: service.id, quantity: '10', destinationId: a.id, inboundValue: '100' }]);
    expect((await owner.post(stock + '/documents', { headers, data: invalid })).status()).toBe(409);
    const receiptInput = draft('receipt', 'Receive 10 units', [{ ...item, quantity: '10', destinationId: a.id, inboundValue: '100.0000' }]);
    const receipt = await postAndGet(receiptInput);
    expect(receipt.ledgerEntryId).toBeTruthy();
    expect((await create('/inventory/documents', receiptInput)).id).toBe(receipt.id);
    expect((await (await postDocument(receipt.id)).json()).ledgerEntryId).toBe(receipt.ledgerEntryId);
    const distinct = await owner.get(stock + '/products?search=STK');
    expect(distinct.status()).toBe(200);
    expect(await distinct.json()).toHaveLength(1);
    expect((await (await owner.get(stock + '/products?ids=' + product.id)).json())[0].units).toHaveLength(1);

    const reservationInput = () => ({ idempotencyKey: randomUUID(), productId: product.id, locationId: a.id, quantity: '7' });
    const requested = await Promise.all([
      owner.post(stock + '/reservations', { headers, data: reservationInput() }),
      owner.post(stock + '/reservations', { headers, data: reservationInput() }),
    ]);
    expect(requested.map((response) => response.status()).sort()).toEqual([201, 409]);
    const reservation = await requested.find((response) => response.status() === 201)!.json();
    const delivery = await postAndGet(draft('delivery', 'Deliver 3 reserved units', [
      { ...item, quantity: '3', sourceId: a.id, reservationId: reservation.id },
    ]));
    expect(delivery.ledgerEntryId).toBeTruthy();
    const transfer = await postAndGet(draft('transfer', 'Transfer 2 units', [{ ...item, quantity: '2', sourceId: a.id, destinationId: b.id }]));
    expect(transfer.ledgerEntryId).toBeNull();
    const returned = await postAndGet(draft('deliveryReturn', 'Receive 1 returned unit', [
      { ...item, quantity: '1', originalLineId: delivery.lines[0].id, destinationId: a.id },
    ]));
    expect(returned.ledgerEntryId).toBeTruthy();
    const overReturn = await create('/inventory/documents', draft('deliveryReturn', 'Excess return', [
      { ...item, quantity: '3', originalLineId: delivery.lines[0].id, destinationId: a.id },
    ]));
    expect((await postDocument(overReturn.id)).status()).toBe(409);
    const early = await create('/inventory/documents', draft('receipt', 'Too early', [
      { ...item, quantity: '2', destinationId: a.id, inboundValue: '20' },
    ], '2026-01-11'));
    expect((await postDocument(early.id)).status()).toBe(409);
    expect((await owner.patch(stock + '/reservations/' + reservation.id + '/release', { headers, data: {} })).status()).toBe(200);
    await postAndGet(draft('receiptReturn', 'Return 2 to supplier', [{ ...item, quantity: '2', originalLineId: receipt.lines[0].id, sourceId: a.id }]));

    const balances = await (await owner.get(stock + '/balances')).json();
    expect(balances.rows).toEqual(expect.arrayContaining([
      expect.objectContaining({ locationId: a.id, onHand: '4', reserved: '0' }),
      expect.objectContaining({ locationId: b.id, onHand: '2', reserved: '0' }),
    ]));
    const valuation = await (await owner.get(stock + '/valuation')).json();
    expect(valuation.rows).toHaveLength(1);
    expect(valuation.rows[0]).toMatchObject({ productId: product.id, quantity: '6', value: '60' });
    const history = await (await owner.get(stock + '/movements?productId=' + product.id)).json();
    expect(history.total).toBe(5);
    const report = await (await owner.get(path + '/ledger/reports?from=2026-01-01&to=2026-01-31')).json();
    expect(report.balance.assets).toBe('60.0000');
    const countInput = { idempotencyKey: randomUUID(), productId: product.id, locationId: a.id, date: '2026-01-12',
      reference: 'Count rack A', expected: '4', counted: '3' };
    expect((await owner.post(stock + '/counts', { headers, data: { ...countInput, expected: '5' } })).status()).toBe(409);
    const count = await create('/inventory/counts', countInput);
    expect(count).toMatchObject({ expected: '4', counted: '3', variance: '-1' });
    expect(count.documentId).toBeTruthy();
    expect((await create('/inventory/counts', countInput)).id).toBe(count.id);
    const afterCount = await (await owner.get(path + '/ledger/reports?from=2026-01-01&to=2026-01-31')).json();
    expect(afterCount.balance.assets).toBe('50.0000');
    const ruleInput = { productId: product.id, locationId: b.id, minimum: '3', target: '10', active: true };
    const rule = await create('/inventory/reorder-rules', ruleInput);
    const rules = await (await owner.get(stock + '/reorder-rules')).json();
    expect(rules.rows[0]).toMatchObject({ id: rule.id, available: '2', suggested: '8' });
    const alerts = stock + '/low-stock-alerts';
    const notices = async (state = 'open') => (await (await owner.get(alerts + '?state=' + state)).json()).rows;
    const [alert] = await notices();
    expect(alert).toMatchObject({ ruleId: rule.id, availableAtOpen: '2', minimum: '3', resolvedAt: null, readAt: null });
    const acknowledgments = await Promise.all([1, 2].map(() => owner.patch(alerts + '/' + alert.id + '/read', { headers, data: {} })));
    expect(acknowledgments.map((item) => item.status())).toEqual([200, 200]);
    expect((await notices())[0].readAt).toBeTruthy();
    await postAndGet(draft('transfer', 'Recover to the reorder threshold', [{ ...item, quantity: '1', sourceId: a.id, destinationId: b.id }]));
    expect(await notices()).toHaveLength(0);
    await postAndGet(draft('transfer', 'Drop below the reorder threshold again', [{ ...item, quantity: '1', sourceId: b.id, destinationId: a.id }]));
    const [nextAlert] = await notices();
    expect(nextAlert.id).not.toBe(alert.id);
    expect(nextAlert.readAt).toBeNull();
    expect((await owner.patch(stock + '/reorder-rules/' + rule.id, { headers, data: { ...ruleInput, active: false } })).status()).toBe(200);
    expect((await (await owner.get(stock + '/reorder-rules')).json()).rows[0].suggested).toBe('0');
    expect(await notices()).toHaveLength(0);
    expect((await notices('resolved')).map((notice: { id: string }) => notice.id)).toEqual(expect.arrayContaining([alert.id, nextAlert.id]));
    const manual = await create('/ledger/entries', { idempotencyKey: randomUUID(), journalId: (await create('/ledger/journals', {
      code: 'MAN', name: 'Manual', type: 'general',
    })).id, date: '2026-01-12', description: 'Manual inventory control adjustment', currency: 'EGP', lines: [
      { accountId: asset.id, debit: '10', credit: '0' }, { accountId: cost.id, debit: '0', credit: '10' },
    ] });
    expect((await owner.post(path + '/ledger/entries/' + manual.id + '/post', { headers, data: {} })).status()).toBe(409);
    expect((await owner.post(path + '/ledger/entries/' + receipt.ledgerEntryId + '/reverse', {
      headers, data: { date: '2026-01-12', idempotencyKey: randomUUID() },
    })).status()).toBe(409);
    await expect(database.stockDocument.update({ where: { id: receipt.id }, data: { reference: 'Alter posted data' } })).rejects.toThrow('immutable');
    await expect(database.stockMovement.update({ where: { id: history.rows[0].id }, data: { value: '0' } })).rejects.toThrow('immutable');
    const otherEmail = await verifiedFixture(outsider, 'company');
    expect((await post(outsider, 'company', 'login', { email: otherEmail, password })).status()).toBe(204);
    expect((await outsider.get(stock + '/balances')).status()).toBe(404);
    expect((await outsider.patch(alerts + '/' + alert.id + '/read', { headers, data: {} })).status()).toBe(404);

    const fifo = await create('/master/products', { ...productFields, name: 'FIFO product', sku: 'FIFO-1', kind: 'stockable' });
    const fifoItem = { productId: fifo.id, unitId: unit.id };
    const method = (productId: string) => stock + '/products/' + productId + '/cost-method';
    const setFifo = (productId: string) => owner.patch(method(productId), { headers, data: { method: 'fifo' } });
    expect((await (await owner.get(method(fifo.id))).json()).method).toBe('weightedAverage');
    expect((await setFifo(product.id)).status()).toBe(409);
    expect((await setFifo(service.id)).status()).toBe(404);
    expect((await setFifo(fifo.id)).status()).toBe(200);
    expect((await outsider.get(method(fifo.id))).status()).toBe(404);

    const older = await postAndGet(draft('receipt', 'Older FIFO stock', [
      { ...fifoItem, quantity: '3', destinationId: a.id, inboundValue: '30' },
    ], '2026-01-10'));
    const later = await postAndGet(draft('receipt', 'Later FIFO stock', [
      { ...fifoItem, quantity: '4', destinationId: a.id, inboundValue: '80' },
    ], '2026-01-11'));
    const move = await postAndGet(draft('transfer', 'Transfer across FIFO layers', [
      { ...fifoItem, quantity: '4', sourceId: a.id, destinationId: b.id },
    ]));
    expect(move.ledgerEntryId).toBeNull();
    expect(move.lines[0].costAllocations).toEqual([
      expect.objectContaining({ quantity: '3', value: '30', layer: expect.objectContaining({ origin: { document: { reference: older.reference } } }) }),
      expect.objectContaining({ quantity: '1', value: '20', layer: expect.objectContaining({ origin: { document: { reference: later.reference } } }) }),
    ]);
    const issue = await postAndGet(draft('delivery', 'Deliver from transferred layers', [
      { ...fifoItem, quantity: '4', sourceId: b.id },
    ]));
    expect(issue.lines[0].movement.value).toBe('50');
    const deliveryReturn = (reference: string) => postAndGet(draft('deliveryReturn', reference, [
      { ...fifoItem, quantity: '2', destinationId: b.id, originalLineId: issue.lines[0].id },
    ]));
    const partial = await deliveryReturn('Return only older cost units');
    expect(partial.lines[0].movement.value).toBe('20');
    const remainingLayers = await deliveryReturn('Return remainder across two layers');
    expect(remainingLayers.lines[0].movement.value).toBe('30');
    const cohortResponse = await owner.get(stock + '/receipt-aging?productId=' + fifo.id + '&locationId=' + b.id);
    expect(cohortResponse.status()).toBe(200);
    const cohorts = await cohortResponse.json();
    const ageOn = (date: string) => (Date.parse(cohorts.asOf) - Date.parse(date)) / 86_400_000;
    expect(cohorts).toMatchObject({ total: 2, rows: [
      { basis: 'fifo', recordedOn: '2026-01-10', quantity: '3', ageDays: ageOn('2026-01-10') },
      { basis: 'fifo', recordedOn: '2026-01-11', quantity: '1', ageDays: ageOn('2026-01-11') },
    ] });
    const unavailableOrigin = await create('/inventory/documents', draft('receiptReturn', 'Cannot return stock from another layer', [
      { ...fifoItem, quantity: '1', sourceId: a.id, originalLineId: older.lines[0].id },
    ]));
    expect((await postDocument(unavailableOrigin.id)).status()).toBe(409);
    const supplierReturn = await postAndGet(draft('receiptReturn', 'Return available stock from the selected receipt', [
      { ...fifoItem, quantity: '1', sourceId: a.id, originalLineId: later.lines[0].id },
    ]));
    expect(supplierReturn.lines[0].movement.value).toBe('20');
    expect((await (await owner.get(stock + '/valuation?productId=' + fifo.id)).json()).rows[0]).toMatchObject({ quantity: '6', value: '90' });
    const bothMethods = await (await owner.get(path + '/ledger/reports?from=2026-01-01&to=2026-01-31')).json();
    expect(bothMethods.balance.assets).toBe('140.0000');
    expect((await owner.patch(method(fifo.id), { headers, data: { method: 'weightedAverage' } })).status()).toBe(409);

    const trackingMode = (id: string, mode: string) => owner.patch(stock + '/products/' + id + '/tracking-mode', { headers, data: { mode } });
    const lot = await create('/master/products', { ...productFields, name: 'Dated lots', sku: 'LOT-1', kind: 'stockable' });
    const lotItem = { productId: lot.id, unitId: unit.id };
    expect((await trackingMode(lot.id, 'lot')).status()).toBe(200);
    const missingTrace = await create('/inventory/documents', draft('receipt', 'Lot receipt without codes',
      [{ ...lotItem, quantity: '1', destinationId: a.id, inboundValue: '0' }]));
    expect((await postDocument(missingTrace.id)).status()).toBe(409);
    await postAndGet(draft('receipt', 'Receive expired and current lots', [{ ...lotItem, quantity: '6', destinationId: a.id, inboundValue: '0',
      traceInputs: [{ code: 'EXPIRED', quantity: '3', expiresOn: '2026-01-11' }, { code: 'FRESH', quantity: '3', expiresOn: '2027-01-01' }],
    }]));
    const expired = await create('/inventory/documents', draft('delivery', 'Attempt to ship expired lots', [
      { ...lotItem, quantity: '1', sourceId: a.id, traceInputs: [{ code: 'EXPIRED', quantity: '1' }] },
    ]));
    expect((await postDocument(expired.id)).status()).toBe(409);
    const currentLot = await postAndGet(draft('delivery', 'Automatic selection skips expired lots', [
      { ...lotItem, quantity: '2', sourceId: a.id },
    ]));
    expect(currentLot.lines[0].traceMovements).toMatchObject([{ quantity: '2', traceCode: { code: 'FRESH' } }]);
    const datedBalances = (await (await owner.get(stock + '/tracking-balances?productId=' + lot.id + '&expiry=expired')).json()).rows;
    expect(datedBalances).toMatchObject([{ code: 'EXPIRED', quantity: '3.000000' }]);
    expect((await trackingMode(lot.id, 'serial')).status()).toBe(409);

    const serialized = await create('/master/products', { ...productFields, name: 'Serial records', sku: 'SER-1', kind: 'stockable' });
    const serialItem = { productId: serialized.id, unitId: unit.id };
    expect((await trackingMode(serialized.id, 'serial')).status()).toBe(200);
    const firstSerialReceipt = await postAndGet(draft('receipt', 'Receive two unique serials', [{
      ...serialItem, quantity: '2', destinationId: a.id, inboundValue: '0',
      traceInputs: [{ code: 'SER-01', quantity: '1' }, { code: 'SER-02', quantity: '1' }],
    }]));
    const duplicated = await create('/inventory/documents', draft('receipt', 'Attempt to receive an existing serial', [{
      ...serialItem, quantity: '1', destinationId: a.id, inboundValue: '0', traceInputs: [{ code: 'SER-01', quantity: '1' }],
    }]));
    expect((await postDocument(duplicated.id)).status()).toBe(409);
    const serialDelivery = await postAndGet(draft('delivery', 'Dispatch the chosen serial', [{
      ...serialItem, quantity: '1', sourceId: a.id, traceInputs: [{ code: 'SER-02', quantity: '1' }],
    }]));
    const returnSerial = await postAndGet(draft('deliveryReturn', 'Restore the previously shipped serial', [{
      ...serialItem, quantity: '1', destinationId: a.id, originalLineId: serialDelivery.lines[0].id,
    }]));
    expect(returnSerial.lines[0].traceMovements).toMatchObject([{ traceCode: { code: 'SER-02' }, returnOfId: serialDelivery.lines[0].traceMovements[0].id }]);
    const historyByCode = await (await owner.get(stock + '/tracking-history?code=SER-02')).json();
    expect(historyByCode.total).toBe(3);
    expect(historyByCode.rows.every((entry: { originReference: string }) => entry.originReference === firstSerialReceipt.reference)).toBe(true);
    expect((await outsider.get(stock + '/tracking-history?code=SER-02')).status()).toBe(404);

    const competingProduct = await create('/master/products', { ...productFields, name: 'Concurrent dispatch', sku: 'RACE-1', kind: 'stockable' });
    const dispatchItem = { productId: competingProduct.id, unitId: unit.id };
    await postAndGet(draft('receipt', 'Receive five dispatch units', [
      { ...dispatchItem, quantity: '5', destinationId: a.id, inboundValue: '100' },
    ]));
    const requests = await Promise.all(['Dispatch A', 'Dispatch B'].map((reference) =>
      create('/inventory/documents', draft('delivery', reference, [{ ...dispatchItem, quantity: '4', sourceId: a.id }]))));
    const postings = await Promise.all(requests.map(({ id }) => postDocument(id)));
    expect(postings.map((response) => response.status()).sort()).toEqual([200, 409]);
    const committed = await postings.find((response) => response.status() === 200)!.json();
    const rejected = requests[postings.findIndex((response) => response.status() === 409)];
    expect(committed.ledgerEntryId).toBeTruthy();
    expect((await (await postDocument(committed.id)).json()).ledgerEntryId).toBe(committed.ledgerEntryId);
    expect(await (await owner.get(stock + '/documents/' + rejected.id)).json()).toMatchObject({ status: 'draft', ledgerEntryId: null });
    const dispatchValue = await (await owner.get(stock + '/valuation?productId=' + competingProduct.id)).json();
    expect(dispatchValue.rows).toEqual([expect.objectContaining({ quantity: '1', value: '20' })]);
    expect((await (await owner.get(stock + '/movements?productId=' + competingProduct.id)).json()).total).toBe(2);
    const dispatchLedger = await (await owner.get(path + '/ledger/reports?from=2026-01-01&to=2026-01-31')).json();
    expect(dispatchLedger.balance.assets).toBe('160.0000');

    const shrinkage = await postAndGet(draft('adjustment', 'Record depot shrinkage', [
      { ...item, quantity: '1', sourceId: b.id },
    ]));
    expect(shrinkage.ledgerEntryId).toBeTruthy();
    expect((await (await postDocument(shrinkage.id)).json()).ledgerEntryId).toBe(shrinkage.ledgerEntryId);
    const finalBalances = await (await owner.get(stock + '/balances?productId=' + product.id)).json();
    expect(finalBalances.rows).toEqual(expect.arrayContaining([
      expect.objectContaining({ locationId: a.id, onHand: '3', reserved: '0' }),
      expect.objectContaining({ locationId: b.id, onHand: '1', reserved: '0' }),
    ]));
    const finalValuation = await (await owner.get(stock + '/valuation?productId=' + product.id)).json();
    expect(finalValuation.rows).toMatchObject([{ quantity: '4', value: '40' }]);
    const unknownAge = await owner.get(stock + '/receipt-aging?productId=' + product.id + '&locationId=' + b.id);
    expect(unknownAge.status()).toBe(200);
    expect(await unknownAge.json()).toMatchObject({ total: 1, rows: [{ locationId: b.id, basis: 'unknown', recordedOn: null, ageDays: null, quantity: '1' }] });
    const finalLedger = await (await owner.get(path + '/ledger/reports?from=2026-01-01&to=2026-01-31')).json();
    expect(finalLedger.balance.assets).toBe('150.0000');
  } finally {
    await Promise.all([owner.dispose(), outsider.dispose()]);
  }
});
