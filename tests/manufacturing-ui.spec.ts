import { randomUUID } from 'node:crypto';
import { expect, request as clients, test, type APIResponse } from '@playwright/test';
import { openCapture } from '../apps/api/dist/auth/crypto.js';
import { apiOrigin, browserOrigin, database, loginPage, password, post, verifiedFixture } from './auth-fixtures';

test.afterAll(async () => database.$disconnect());

test('manufacturing plans multiple BOM levels and reconciles partial production, waste, labor, inventory and WIP', async ({ page, request }) => {
  const owner = await verifiedFixture(request, 'company');
  expect((await post(request, 'company', 'login', { email: owner, password })).status()).toBe(204);
  const headers = { Origin: browserOrigin.company };
  const root = apiOrigin + '/api/v1/workspace';
  const json = async (response: APIResponse, status: number) => {
    expect(response.status(), response.url() + ' ' + await response.text()).toBe(status);
    return response.json();
  };
  await json(await request.post(root + '/onboarding', { headers, data: {
    idempotencyKey: randomUUID(), tenantName: 'Production tenant',
    company: { name: 'Manufacturing company', code: 'FACTORY', baseCurrency: 'EGP', timeZone: 'Africa/Cairo', fiscalStartMonth: 1 },
    branch: { name: 'Production branch', code: 'MAIN' },
  } }), 201);
  const { selection: { tenantId, companyId, branchId } } = await json(await request.get(root), 200);
  const tenant = root + '/tenants/' + tenantId;
  const company = tenant + '/companies/' + companyId;
  const create = async (path: string, data: object) => json(await request.post(company + path, { headers, data }), 201);
  const patch = async (path: string, data: object) => json(await request.patch(company + path, { headers, data }), 200);
  const get = (path: string) => request.get(company + path).then((response) => json(response, 200));
  const mfg = '/manufacturing';
  const date = '2026-01-10';
  const event = (reference: string) => ({ date, reference, idempotencyKey: randomUUID() });
  await create('/ledger/years', { name: '2026', start: '2026-01-01' });
  const account = (code: string, name: string, type: string) => create('/ledger/accounts', { code, name, type, parentId: null, postable: true });
  const stockAsset = await account('1200', 'Production inventory', 'asset');
  const cogs = await account('5100', 'Cost of sales', 'expense');
  const received = await account('2200', 'Goods received', 'liability');
  const wip = await account('1250', 'Manufacturing WIP', 'asset');
  const labor = await account('5200', 'Absorbed labor', 'expense');
  const overhead = await account('5300', 'Absorbed overhead', 'expense');
  const scrap = await account('5400', 'Production scrap', 'expense');
  for (const [purpose,id] of [['stockAsset',stockAsset.id],['costOfSales',cogs.id],['goodsReceived',received.id]]) {
    await patch('/ledger/posting-accounts/' + purpose, { accountId: id });
  }
  await create('/ledger/journals', { code: 'INV', name: 'Inventory', type: 'inventory' });
  const factoryJournal = await create('/ledger/journals', { code: 'MFG', name: 'Manufacturing', type: 'general' });
  const warehouse = await create('/inventory/warehouses', { code: 'FACTORY', name: 'Factory warehouse', branchId });
  const intake = await create('/inventory/locations', { code: 'INPUT', name: 'Materials', warehouseId: warehouse.id });
  const finish = await create('/inventory/locations', { code: 'OUTPUT', name: 'Finished goods', warehouseId: warehouse.id });
  const category = await create('/master/categories', { code: 'FACTORY', name: 'Manufacturing' });
  const unit = await create('/master/units', { code: 'EA', name: 'Each', precision: 0 });
  const product = (sku: string, name: string) => create('/master/products', { sku, name, categoryId: category.id, unitId: unit.id, kind: 'stockable' });
  const raw = await product('RAW', 'Raw material');
  const sub = await product('SUB', 'Subassembly');
  const finished = await product('FINISH', 'Finished assembly');
  const byproduct = await product('BYPRODUCT', 'Recoverable residue');
  await patch('/inventory/products/' + finished.id + '/tracking-mode', { mode: 'lot' });
  const inbound = await create('/inventory/documents', { ...event('Opening materials'), kind: 'receipt', lines: [
    { productId: raw.id, unitId: unit.id, quantity: '10', destinationId: intake.id, inboundValue: '100' },
    { productId: sub.id, unitId: unit.id, quantity: '2', destinationId: intake.id, inboundValue: '80' },
  ] });
  await patch('/inventory/documents/' + inbound.id + '/post', {});

  const profile = await create(mfg + '/profiles', { code: 'FACTORY', name: 'Factory profile', branchId, materialLocationId: intake.id,
    outputLocationId: finish.id, journalId: factoryJournal.id, wipAccountId: wip.id, laborAccountId: labor.id,
    overheadAccountId: overhead.id, scrapAccountId: scrap.id });
  const center = await create(mfg + '/centers', { code: 'LINE', name: 'Assembly line', branchId, parallelSlots: 1, hourlyLabor: '60', hourlyOverhead: '30' });
  const baseBom = (code: string, productId: string) => create(mfg + '/boms', { code, name: code, branchId, productId, version: 1, batchQuantity: '1' });
  const addMaterial = (id: string, productId: string, quantity: string) => create(mfg + '/boms/' + id + '/lines', { kind: 'material', productId, quantity });
  const route = (id: string) => create(mfg + '/boms/' + id + '/routing', { centerId: center.id, name: 'Assembly', sequence: 1, minutesPerBatch: 30 });
  const activate = (id: string) => patch(mfg + '/boms/' + id + '/activate', {});
  const subBom = await baseBom('SUB-BOM', sub.id);
  await addMaterial(subBom.id,raw.id,'3');
  await route(subBom.id);
  await activate(subBom.id);
  const bom = await baseBom('FINAL-BOM',finished.id);
  await addMaterial(bom.id,sub.id,'1');
  await addMaterial(bom.id,raw.id,'2');
  await create(mfg + '/boms/' + bom.id + '/lines', { kind: 'byproduct', productId: byproduct.id, quantity: '1', allocationPercent: '10' });
  await route(bom.id);
  await activate(bom.id);
  const cycle = await baseBom('CYCLE',raw.id);
  await addMaterial(cycle.id,finished.id,'1');
  await route(cycle.id);
  expect((await request.patch(company + mfg + '/boms/' + cycle.id + '/activate', { headers, data: {} })).status()).toBe(409);
  const mrp = mfg + '/boms/' + bom.id + '/plan?profileId=' + profile.id + '&target=2';
  expect(await get(mrp)).toEqual(expect.arrayContaining([
    expect.objectContaining({ sku: 'RAW', required: '10.000000', available: '10.000000', shortage: '0.000000' }),
    expect.objectContaining({ sku: 'SUB', required: '2.000000', available: '2.000000' }),
  ]));

  const orderData = { bomId: bom.id, profileId: profile.id, target: '2', scheduledStart: '2026-01-10T08:00:00Z' };
  const order = await create(mfg + '/orders', { ...orderData, code: 'WO-1', name: 'First assembly order', idempotencyKey: randomUUID() });
  const path = mfg + '/orders/' + order.id;
  await patch(path + '/release', {});
  const extra = await create(mfg + '/orders', { ...orderData, code: 'WO-2', name: 'Capacity check', idempotencyKey: randomUUID() });
  const extraPath = mfg + '/orders/' + extra.id;
  expect((await request.patch(company + extraPath + '/release', { headers, data: {} })).status()).toBe(409);
  await patch(extraPath + '/schedule',{ scheduledStart: '2026-01-10T10:00:00Z' });
  await patch(extraPath + '/release', {});
  await patch(extraPath + '/cancel',event('Cancelled extra order'));

  const opened = await get(path);
  const material = (productId: string) => opened.materials.find((item: { productId: string }) => item.productId === productId);
  expect(material(raw.id)).toMatchObject({ required: '4' });
  const reservationInput = { ...event('Reserved production material'), lines: [{ materialId: material(raw.id).id, quantity: '4' },
    { materialId: material(sub.id).id, quantity: '2' }] };
  const reserved = await create(path + '/reservations',reservationInput);
  expect((await create(path + '/reservations',reservationInput)).id).toBe(reserved.id);
  const { reservations } = await get(path);
  const rawReservation = reservations.find((item: { materialId: string }) => item.materialId === material(raw.id).id);
  const subReservation = reservations.find((item: { materialId: string }) => item.materialId === material(sub.id).id);
  expect((await request.patch(company + '/inventory/reservations/' + rawReservation.inventoryReservationId + '/release', { headers, data: {} })).status()).toBe(409);
  const ingredients = [{ reservationId: rawReservation.id, quantity: '1' },{ reservationId: subReservation.id, quantity: '1' }];
  const consumed = await create(path + '/consumption',{ ...event('First material issue'),lines: ingredients });
  expect(consumed).toMatchObject({ wipChange: '50' });
  const lost = await create(path + '/waste',{ ...event('Spoiled material'),lines: [ingredients[0]] });
  expect(lost).toMatchObject({ wipChange: '0',detail: { cost: '10.0000' } });
  const time = await create(path + '/work',{ ...event('First setup and work'),stepId: opened.steps[0].id,minutes: 60 });
  expect(time).toMatchObject({ wipChange: '90', detail: { labor: '60.0000', overhead: '30.0000' } });
  const inspect = (passed: boolean, reference: string) => create(path + '/inspections',{ date,reference,checkName: 'Dimensions',quantity: '1',passed });
  const rejected = await inspect(false,'Dimensions out of tolerance');
  const output = (inspectionId: string, lot: string) => ({ ...event('Finished assembly receipt'), inspectionId,
    traceInputs: [{ code: lot,quantity: '1' }],byproducts: [{ productId: byproduct.id,quantity: '1' }] });
  expect((await request.post(company + path + '/output',{ headers,data: output(rejected.id,'REJECTED-LOT') })).status()).toBe(404);
  const accepted = await inspect(true,'First accepted batch');
  const outputInput = output(accepted.id,'FACTORY-LOT-1');
  const firstReceipt = await create(path + '/output',outputInput);
  expect(firstReceipt).toMatchObject({ wipChange: '-70',detail: { cost: '70.0000' } });
  expect((await create(path + '/output',outputInput)).id).toBe(firstReceipt.id);
  expect((await request.patch(company + path + '/close',{ headers,data: event('Early close') })).status()).toBe(409);

  await create(path + '/consumption',{ ...event('Second material issue'),lines: ingredients });
  await create(path + '/work',{ ...event('Final work'),stepId: opened.steps[0].id,minutes: 30 });
  const secondCheck = await inspect(true,'Second accepted batch');
  const secondReceipt = await create(path + '/output',output(secondCheck.id,'FACTORY-LOT-2'));
  expect(secondReceipt).toMatchObject({ wipChange: '-165',detail: { byproducts: [{ cost: '16.5000' }] } });
  expect(await patch(path + '/close',event('Close completed production'))).toMatchObject({ detail: { reservationsReleased: 1, variance: '0.0000' } });
  const completed = await get(path);
  expect(completed.row).toMatchObject({ status: 'completed',produced: '2',wip: '0' });
  expect(completed.steps[0].loggedMinutes).toBe(90);
  const valuation = (productId: string) => database.stockValuation.findUniqueOrThrow({ where: { tenantId_companyId_productId: { tenantId,companyId,productId } } });
  expect((await valuation(finished.id)).value.toFixed(4)).toBe('211.5000');
  expect((await valuation(byproduct.id)).value.toFixed(4)).toBe('23.5000');
  expect((await valuation(raw.id)).value.toFixed(4)).toBe('70.0000');
  const movement = (await get('/inventory/documents/' + firstReceipt.stockDocumentId)).lines[0];
  expect((await database.stockTraceMovement.findMany({ where: { lineId: movement.id },include: { traceCode: true } }))[0]?.traceCode.code).toBe('FACTORY-LOT-1');
  const balances = (await get('/inventory/balances?productId=' + raw.id)).rows[0];
  expect(balances).toMatchObject({ onHand: '7', reserved: '0' });
  const total = (accountId: string) => database.ledgerLine.aggregate({ where: { tenantId,companyId,accountId },_sum: { debit: true, credit: true } });
  const [wipLedger,costLedger,scrapLedger] = await Promise.all([total(wip.id),total(cogs.id),total(scrap.id)]);
  expect(wipLedger._sum.debit?.toFixed(4)).toBe('235.0000');
  expect(wipLedger._sum.credit?.toFixed(4)).toBe('235.0000');
  expect(costLedger._sum.debit?.equals(costLedger._sum.credit!)).toBe(true);
  expect(scrapLedger._sum.debit?.toFixed(4)).toBe('10.0000');

  await loginPage(page, 'company', owner);
  await page.getByRole('button', { name: 'تبديل اللغة' }).click();
  await page.getByRole('link', { name: 'Manufacturing', exact: true }).click();
  await page.getByRole('button', { name: 'WO-1 · First assembly order' }).click();
  const details = page.getByRole('region', { name: 'Work order details' });
  await expect(details.getByRole('heading', { name: 'First assembly order · Completed' })).toBeVisible();
  await expect(details.getByRole('table', { name: 'Operation schedule' }).getByText('90', { exact: true })).toBeVisible();
  await expect(details.getByRole('table', { name: 'Production activity' }).getByText('Spoiled material')).toBeVisible();

  const planner = await clients.newContext();
  try {
    const email = await verifiedFixture(planner,'company');
    expect((await post(planner,'company','login',{ email,password })).status()).toBe(204);
    const { roles } = await json(await request.get(tenant + '/team'),200);
    const grant = await json(await request.post(tenant + '/invitations',{ headers,data: { email,branchId,companyId,
      roleId: roles.find((role: { code: string }) => role.code === 'production-planner').id } }),201);
    const invitation = await database.orgInvitation.findUniqueOrThrow({ where: { id: grant.id } });
    const token = openCapture(process.env.AUTH_SECRET!,invitation.hash,invitation.capture);
    await json(await planner.post(root + '/accept-invitation',{ headers,data: { token } }),200);
    expect((await planner.get(company + '/inventory/setup')).status()).toBe(404);
    expect(await json(await planner.get(company + mrp),200)).toEqual(expect.arrayContaining([expect.objectContaining({ sku: 'RAW',shortage: '3.000000' })]));
    expect((await planner.post(company + path + '/work',{ headers,data: { ...event('Attempt to post labor'),stepId: opened.steps[0].id,minutes: 30 } })).status()).toBe(404);
  } finally {
    await planner.dispose();
  }
});
