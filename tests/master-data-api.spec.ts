import { randomUUID } from 'node:crypto';
import { expect, request as clients, test, type APIRequestContext } from '@playwright/test';
import { openCapture } from '../apps/api/dist/auth/crypto.js';
import { organizationTransaction } from '../packages/database/dist/index.js';
import { apiOrigin, browserOrigin, database, organizationFixture, password, post, verifiedFixture } from './auth-fixtures';
import { fillWorkbook } from './spreadsheet-fixture';

const root = apiOrigin + '/api/v1/workspace';
const headers = { Origin: browserOrigin.company };
const company = { name: 'Trade company', code: 'TRADE', baseCurrency: 'EGP', timeZone: 'Africa/Cairo', fiscalStartMonth: 1 };

async function setup(client: APIRequestContext) {
  const email = await verifiedFixture(client, 'company');
  expect((await post(client, 'company', 'login', { email, password })).status()).toBe(204);
  await organizationFixture(email, {
    idempotencyKey: randomUUID(), tenantName: 'Master data fixture', company, branch: { name: 'Main', code: 'MAIN' },
  });
  const { selection } = await (await client.get(root)).json();
  const actor = await database.authIdentity.findUniqueOrThrow({ where: { realm_email: { realm: 'company', email } } });
  const path = root + '/tenants/' + selection.tenantId + '/companies/' + selection.companyId + '/master';
  return { path, selection, actorId: actor.id, email };
}

test.afterAll(async () => database.$disconnect());

test('employee CSV is branch-scoped, atomic and audited once across retries', async () => {
  const owner = await clients.newContext();
  const manager = await clients.newContext();
  try {
    const primary = await setup(owner);
    const { tenantId, companyId, branchId } = primary.selection;
    const tenant = root + '/tenants/' + tenantId;
    const company = tenant + '/companies/' + companyId;
    const path = company + '/hr/employees';
    const create = async (path: string, data: object) => {
      const response = await owner.post(path, { headers, data });
      expect(response.status()).toBe(201);
      return response.json();
    };
    const otherBranch = await create(company + '/branches', { name: 'Other branch', code: 'OTHER' });
    const department = await create(company + '/hr/departments', { code: 'OPS', name: 'Operations' });
    const position = await create(company + '/hr/positions', { code: 'TECH', name: 'Technician', departmentId: department.id });
    const hidden = await create(path, { code: 'HIDDEN', name: 'Other branch technician', branchId: otherBranch.id,
      positionId: position.id, hiredOn: '2026-01-01' });
    const manualDetail = await owner.get(path + '/' + hidden.id + '?month=2026-01');
    expect(manualDetail.status()).toBe(200);
    expect((await manualDetail.json()).creation).toMatchObject({ actorId: primary.actorId, createdAt: expect.any(String) });

    const email = await verifiedFixture(manager, 'company');
    expect((await post(manager, 'company', 'login', { email, password })).status()).toBe(204);
    expect((await manager.get(path + '/import-template')).status()).toBe(404);
    const role = await create(tenant + '/roles', { name: 'Branch HR manager', permissions: ['workspace.read', 'hr.view', 'hr.manage'] });
    const invitation = await create(tenant + '/invitations', { email, companyId, branchId, roleId: role.id });
    const invited = await database.orgInvitation.findUniqueOrThrow({ where: { id: invitation.id } });
    const token = openCapture(process.env.AUTH_SECRET!, invited.hash, invited.capture);
    expect((await manager.post(root + '/accept-invitation', { headers, data: { token } })).status()).toBe(200);
    const actor = await database.authIdentity.findUniqueOrThrow({ where: { realm_email: { realm: 'company', email } } });
    const columns = 'code,name,branchCode,positionCode,hiredOn,email,phone';
    const template = await manager.get(path + '/import-template');
    expect(template.status()).toBe(200);
    expect((await template.text()).trim()).toBe(columns);

    const csv = columns + '\nemp-a,"فني, تجريبي",main,tech,2026-01-01,employee@example.invalid,+9660500000000\n';
    const preview = (csv: string) => manager.post(path + '/import-preview', { headers, data: { csv } });
    const commit = (csv: string) => manager.post(path + '/import', { headers, data: { csv } });
    const proposed = await preview(csv);
    expect(proposed.status()).toBe(200);
    expect(await proposed.json()).toMatchObject({ canImport: true, rows: [{ row: 2, code: 'EMP-A', status: 'ready' }] });
    const missing = csv + 'DENIED,Denied,OTHER,MAX,2026-01-01,,\n';
    expect(await (await preview(missing)).json()).toMatchObject({ canImport: false, rows: [
      { status: 'ready' }, { status: 'missingReference', problems: ['branchCode', 'positionCode'] },
    ] });
    expect((await commit(missing)).status()).toBe(409);
    expect((await commit(csv + 'INVALID,Invalid,MAIN,TECH,2026-02-30,,\n')).status()).toBe(400);
    const duplicate = csv + 'EMP-A,Duplicate,MAIN,TECH,2026-01-01,,\n';
    expect(await (await preview(duplicate)).json()).toMatchObject({ canImport: false, rows: [{ status: 'duplicate' }, { status: 'duplicate' }] });
    expect((await commit(csv + 'HIDDEN,Collision,MAIN,TECH,2026-01-01,,\n')).status()).toBe(409);
    expect((await (await manager.get(path)).json()).rows).toHaveLength(0);
    expect((await manager.get(path + '/' + hidden.id + '?month=2026-01')).status()).toBe(404);

    const outcomes = await Promise.all([commit(csv), commit(csv)]);
    expect(outcomes.map((response) => response.status())).toEqual([201, 201]);
    const counts = await Promise.all(outcomes.map((response) => response.json()));
    expect(counts).toEqual(expect.arrayContaining([{ created: 1, existing: 0 }, { created: 0, existing: 1 }]));
    const { rows } = await (await manager.get(path)).json();
    expect(rows).toMatchObject([{ code: 'EMP-A', name: 'فني, تجريبي', branchId, positionId: position.id, phone: '+9660500000000' }]);
    const detail = await manager.get(path + '/' + rows[0].id + '?month=2026-01');
    expect(detail.status()).toBe(200);
    expect((await detail.json()).creation).toMatchObject({ actorId: actor.id, createdAt: expect.any(String) });
    expect((await commit(csv.replace('فني, تجريبي', 'Changed'))).status()).toBe(409);
  } finally {
    await manager.dispose();
    await owner.dispose();
  }
});

test('contact CSV preview is read-only and commit is atomic, company-scoped and retry-safe', async () => {
  const owner = await clients.newContext();
  const other = await clients.newContext();
  try {
    const primary = await setup(owner);
    const secondary = await setup(other);
    const path = primary.path + '/contacts';
    const template = await owner.get(path + '/import-template');
    expect(template.status()).toBe(200);
    expect(template.headers()['content-type']).toContain('text/csv');
    const columns = 'code,name,customer,supplier,email,phone,taxNumber,paymentDays,creditLimit';
    expect((await template.text()).trim()).toBe(columns);
    const csv = '\uFEFF' + columns + '\r\n'
      + 'cus-a,"عميل, تجريبي",true,false,customer@example.invalid,+9660500000000,00123,30,125.4000\r\n'
      + 'sup-b,"Vendor ""B""",false,true,,,,45,\r\n';
    const preview = (text: string) => owner.post(path + '/import-preview', { headers, data: { csv: text } });
    const commit = (text: string) => owner.post(path + '/import', { headers, data: { csv: text } });
    const proposed = await preview(csv);
    expect(proposed.status()).toBe(200);
    expect(await proposed.json()).toMatchObject({ canImport: true, rows: [{ row: 2, code: 'CUS-A', status: 'ready' },
      { row: 3, code: 'SUP-B', status: 'ready' }] });
    expect((await (await owner.get(path)).json()).rows).toHaveLength(0);
    const templateWorkbook = await owner.get(path + '/import-template?format=xlsx');
    expect(templateWorkbook.status()).toBe(200);
    expect(templateWorkbook.headers()['content-type']).toContain('spreadsheetml');
    const workbook = await templateWorkbook.body();
    const fields = ['CUS-A', 'عميل, تجريبي', true, false, 'customer@example.invalid', '+9660500000000', '00123', 30, '125.4000'];
    const excel = (file: Buffer) => ({ headers, data: { xlsx: file.toString('base64') } });
    expect((await other.post(path + '/import-preview', excel(workbook))).status()).toBe(404);
    const filled = await fillWorkbook(workbook, fields);
    const workbookPreview = await owner.post(path + '/import-preview', excel(filled));
    expect(workbookPreview.status()).toBe(200);
    expect(await workbookPreview.json()).toMatchObject({ canImport: true, rows: [{ code: 'CUS-A', name: 'عميل, تجريبي', status: 'ready' }] });
    const formula = await fillWorkbook(workbook, [fields[0]!, { formula: '1+1', result: 'Should be rejected' }, ...fields.slice(2)]);
    expect((await owner.post(path + '/import-preview', excel(formula))).status()).toBe(400);
    expect((await other.post(path + '/import', { headers, data: { csv } })).status()).toBe(404);
    expect((await other.post(path + '/import-preview', { headers, data: { csv } })).status()).toBe(404);
    const tenant = root + '/tenants/' + primary.selection.tenantId;
    const { roles } = await (await owner.get(tenant + '/team')).json();
    const salesRole = roles.find(({ code }) => code === 'sales');
    const invitation = await owner.post(tenant + '/invitations', { headers, data: {
      email: secondary.email, roleId: salesRole.id, companyId: primary.selection.companyId, branchId: null,
    } });
    expect(invitation.status()).toBe(201);
    const invited = await database.orgInvitation.findUniqueOrThrow({ where: { id: (await invitation.json()).id } });
    const token = openCapture(process.env.AUTH_SECRET!, invited.hash, invited.capture);
    expect((await other.post(root + '/accept-invitation', { headers, data: { token } })).status()).toBe(200);
    expect((await other.get(path)).status()).toBe(200);
    expect((await other.get(path + '/import-template')).status()).toBe(404);
    expect((await other.post(path + '/import-preview', { headers, data: { csv } })).status()).toBe(404);
    expect((await other.post(path + '/import', { headers, data: { csv } })).status()).toBe(404);

    const duplicate = csv + 'CUS-A,Other,true,false,,,,0,\r\n';
    expect(await (await preview(duplicate)).json()).toMatchObject({ canImport: false, rows: [
      { status: 'duplicate' }, { status: 'ready' }, { status: 'duplicate' },
    ] });
    expect((await commit(duplicate)).status()).toBe(409);
    const invalid = csv + 'BAD,Bad,no,false,,,,0,\r\n';
    expect(await (await preview(invalid)).json()).toMatchObject({ canImport: false, rows: [
      { status: 'ready' }, { status: 'ready' }, { status: 'invalid', problems: ['customer'] },
    ] });
    expect((await commit(invalid)).status()).toBe(400);
    expect((await preview(columns + '\nUNCLOSED,"bad')).status()).toBe(400);
    expect((await preview(columns + '\n' + Array.from({ length: 251 }, (_, i) => `ROW-${i},Company,true,false,,,,0,`).join('\n'))).status()).toBe(400);
    expect((await (await owner.get(path)).json()).rows).toHaveLength(0);

    const outcomes = await Promise.all([commit(csv), commit(csv)]);
    expect(outcomes.map((response) => response.status())).toEqual([201, 201]);
    const counts = await Promise.all(outcomes.map((response) => response.json()));
    expect(counts).toEqual(expect.arrayContaining([{ created: 2, existing: 0 }, { created: 0, existing: 2 }]));
    const workbookRetry = await owner.post(path + '/import', excel(filled));
    expect(workbookRetry.status()).toBe(201);
    expect(await workbookRetry.json()).toEqual({ created: 0, existing: 1 });
    const records = (await (await owner.get(path)).json()).rows;
    expect(records).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'CUS-A', name: 'عميل, تجريبي', creditLimit: '125.4', taxNumber: '00123', phone: '+9660500000000' }),
      expect.objectContaining({ code: 'SUP-B', name: 'Vendor "B"', supplier: true, paymentDays: 45 }),
    ]));
    for (const { id } of records) {
      const detail = await (await owner.get(path + '/' + id)).json();
      expect(detail.history).toMatchObject([{ actorId: primary.actorId, action: 'created' }]);
    }
    const changed = await commit(csv.replace('Vendor ""B""', 'Different vendor') + 'NEW,New partner,true,false,,,,0,\r\n');
    expect(changed.status()).toBe(409);
    expect((await (await owner.get(path + '?search=NEW')).json()).rows).toHaveLength(0);
    const otherCsv = columns + '\nCUS-A,Other tenant,true,false,,,,0,\n';
    const otherPath = secondary.path + '/contacts';
    const importedElsewhere = await other.post(otherPath + '/import', { headers, data: { csv: otherCsv } });
    expect(importedElsewhere.status()).toBe(201);
    expect(await importedElsewhere.json()).toEqual({ created: 1, existing: 0 });
    expect((await (await other.get(otherPath)).json()).rows).toMatchObject([{ code: 'CUS-A', name: 'Other tenant' }]);
  } finally {
    await Promise.all([owner.dispose(), other.dispose()]);
  }
});

test('product CSV imports resolve scoped references and reserve each SKU and barcode once', async () => {
  const owner = await clients.newContext();
  const other = await clients.newContext();
  try {
    const { path, actorId } = await setup(owner);
    const secondary = await setup(other);
    async function create(client: APIRequestContext, base: string, route: string, data: object) {
      const response = await client.post(base + route, { headers, data });
      expect(response.status(), route).toBe(201);
      return response.json();
    }
    const category = await create(owner, path, '/categories', { code: 'PARTS', name: 'Parts' });
    const unit = await create(owner, path, '/units', { code: 'EA', name: 'Each', precision: 0 });
    await create(other, secondary.path, '/categories', { code: 'FOREIGN', name: 'Other tenant category' });
    const columns = 'sku,name,kind,categoryCode,unitCode,barcode';
    const route = path + '/products';
    expect((await (await owner.get(route + '/import-template')).text()).trim()).toBe(columns);
    const csv = columns + '\nPART-1,"قطعة, تجريبية",stockable,parts,ea,000041\nSVC-1,Fitting,service,PARTS,EA,\n';
    const preview = (text: string) => owner.post(route + '/import-preview', { headers, data: { csv: text } });
    const commit = (text: string) => owner.post(route + '/import', { headers, data: { csv: text } });
    expect(await (await preview(csv)).json()).toMatchObject({ canImport: true, rows: [
      { code: 'PART-1', status: 'ready' }, { code: 'SVC-1', status: 'ready' },
    ] });
    expect((await (await owner.get(route)).json()).rows).toHaveLength(0);
    expect((await other.post(route + '/import', { headers, data: { csv } })).status()).toBe(404);
    const wrongScope = csv.replace('PARTS,EA,', 'FOREIGN,EA,');
    expect(await (await preview(wrongScope)).json()).toMatchObject({ canImport: false, rows: [
      { status: 'ready' }, { status: 'missingReference', problems: ['categoryCode'] },
    ] });
    expect((await commit(wrongScope)).status()).toBe(409);
    const barcodeDuplicate = csv + 'PART-2,Another item,stockable,PARTS,EA,000041\n';
    expect(await (await preview(barcodeDuplicate)).json()).toMatchObject({ canImport: false, rows: [
      { status: 'duplicateBarcode' }, { status: 'ready' }, { status: 'duplicateBarcode' },
    ] });
    expect((await commit(barcodeDuplicate)).status()).toBe(409);
    expect((await (await owner.get(route)).json()).rows).toHaveLength(0);

    const result = await Promise.all([commit(csv), commit(csv)]);
    expect(result.map((response) => response.status())).toEqual([201, 201]);
    expect(await Promise.all(result.map((response) => response.json()))).toEqual(expect.arrayContaining([
      { created: 2, existing: 0 }, { created: 0, existing: 2 },
    ]));
    const product = await (await owner.get(route + '/by-barcode?code=000041')).json();
    expect(product).toMatchObject({ sku: 'PART-1', barcode: '000041', categoryId: category.id, unitId: unit.id });
    const { history } = await (await owner.get(route + '/' + product.id)).json();
    expect(history).toMatchObject([{ actorId, action: 'created' }]);
    const conflicting = columns + '\nDIFFERENT,New name,stockable,PARTS,EA,000041\n';
    expect(await (await preview(conflicting)).json()).toMatchObject({ canImport: false, rows: [{ status: 'barcodeConflict' }] });
    expect((await commit(conflicting)).status()).toBe(409);
    const separateUnit = await create(owner, path, '/units', { code: 'BOX', name: 'Box', precision: 0 });
    const unavailable = columns + '\nFUTURE,Future item,stockable,PARTS,BOX,\n';
    expect(await (await preview(unavailable)).json()).toMatchObject({ canImport: true });
    expect((await owner.patch(path + '/units/' + separateUnit.id + '/status', { headers, data: { active: false } })).status()).toBe(200);
    expect(await (await preview(unavailable)).json()).toMatchObject({ canImport: false, rows: [
      { status: 'missingReference', problems: ['unitCode'] },
    ] });
    expect((await commit(unavailable)).status()).toBe(409);
  } finally {
    await Promise.all([owner.dispose(), other.dispose()]);
  }
});

test('trade records enforce company references, archive history and catalog rules', async () => {
  const client = await clients.newContext();
  const other = await clients.newContext();
  try {
    const { path, selection } = await setup(client);
    const outsider = await setup(other);
    const create = async (route: string, data: object) => {
      const response = await client.post(path + '/' + route, { headers, data });
      expect(response.status(), route).toBe(201);
      return (await response.json()).id as string;
    };
    const contact = { code: 'tr-001', name: 'Cairo Trade', customer: true, supplier: true, creditLimit: '1234.5678', paymentDays: 30 };
    const contactId = await create('contacts', contact);
    expect((await client.post(path + '/contacts', { headers, data: { ...contact, code: 'TR-001' } })).status()).toBe(409);
    expect((await client.post(path + '/contacts', { headers, data: { ...contact, customer: false, supplier: false } })).status()).toBe(400);
    const address = { contactId, label: 'Head office', line1: '20 Main Street', city: 'Cairo', country: 'EG' };
    const addressId = await create('addresses', address);
    await create('people', { contactId, name: 'Main contact', email: 'trade@example.invalid' });
    expect((await client.get(path + '/contacts?search=cairo')).status()).toBe(200);
    expect((await (await client.get(path + '/contacts?search=Tr-001')).json()).rows).toHaveLength(1);
    expect((await other.get(path + '/contacts/' + contactId)).status()).toBe(404);
    expect((await other.post(outsider.path + '/addresses', { headers, data: address })).status()).toBe(409);
    await organizationTransaction(database, outsider.actorId, async (tx) => {
      await tx.$queryRaw`SELECT set_config('erp.tenant_id', ${selection.tenantId}, true), set_config('erp.company_id', ${selection.companyId}, true)`;
      expect(await tx.tradeContact.count({ where: { id: contactId } })).toBe(0);
    });
    expect((await client.patch(path + '/contacts/' + contactId + '/status', { headers, data: { active: false } })).status()).toBe(200);
    expect((await client.get(path + '/addresses/' + addressId)).status()).toBe(200);
    expect((await client.post(path + '/addresses', { headers, data: { ...address, label: 'New billing' } })).status()).toBe(409);
    const history = await (await client.get(path + '/contacts/' + contactId)).json();
    expect(history.row).toMatchObject({ active: false, creditLimit: '1234.5678' });
    expect(history.history.map((event: { action: string }) => event.action)).toEqual(['archived', 'created']);

    const categoryId = await create('categories', { code: 'TOOLS', name: 'Tools' });
    const unitId = await create('units', { code: 'EA', name: 'Each', precision: 0 });
    const box = await create('units', { code: 'BOX', name: 'Box', precision: 0 });
    const product = { sku: 'TOOL-01', name: 'Test product', kind: 'stockable', categoryId, unitId, barcode: '01421000' };
    const productId = await create('products', product);
    expect((await client.post(path + '/products', { headers, data: { ...product, sku: 'TOOL-02' } })).status()).toBe(409);
    expect((await client.post(path + '/products', { headers, data: {
      ...product, sku: 'SERVICE', kind: 'service', inventoryAccountId: randomUUID(),
    } })).status()).toBe(400);
    await create('products', { ...product, barcode: null, sku: 'SERVICE', kind: 'service' });
    expect((await client.post(path + '/conversions', { headers, data: { productId, unitId, baseQuantity: '10' } })).status()).toBe(409);
    await create('conversions', { productId, unitId: box, baseQuantity: '12.500000' });
    const listId = await create('price-lists', { name: 'Retail', code: 'RETAIL', currency: 'EGP' });
    await create('prices', { productId, listId, amount: '8.9001' });
    expect((await client.patch(path + '/products/' + productId, { headers, data: { ...product, unitId: box } })).status()).toBe(409);
    expect((await client.patch(path + '/products/' + productId, { headers, data: { ...product, unitId: box, active: false } })).status()).toBe(409);
    expect((await client.patch(path + '/price-lists/' + listId, { headers, data: { name: 'Retail', code: 'RETAIL', currency: 'USD' } })).status()).toBe(409);
    const familyId = await create('product-families', { name: 'Wrenches', code: 'WRENCHES' });
    const variant = { ...product, familyId, barcode: '00123456789', sku: 'WRENCH-RED', variantAttributes: { size: 'Small', color: 'Red' } };
    const variantId = await create('products', variant);
    expect((await client.post(path + '/products', { headers, data: {
      ...variant, sku: 'OTHER', barcode: null, variantAttributes: { color: 'Red', size: 'Small' },
    } })).status()).toBe(409);
    expect((await (await client.get(path + '/products?parentId=' + familyId)).json()).rows).toMatchObject([{ id: variantId }]);
    expect((await (await client.get(path + '/products/by-barcode?code=00123456789')).json()).id).toBe(variantId);
    expect((await client.get(path + '/products/by-barcode?code=123456789')).status()).toBe(404);
    expect((await other.get(path + '/products/by-barcode?code=00123456789')).status()).toBe(404);
    expect((await client.patch(path + '/product-families/' + familyId + '/status', { headers, data: { active: false } })).status()).toBe(409);
    expect((await client.patch(path + '/products/' + variantId + '/status', { headers, data: { active: false } })).status()).toBe(200);
    expect((await client.get(path + '/products/by-barcode?code=00123456789')).status()).toBe(404);
    expect((await client.patch(path + '/product-families/' + familyId + '/status', { headers, data: { active: false } })).status()).toBe(200);
  } finally {
    await Promise.all([client.dispose(), other.dispose()]);
  }
});
