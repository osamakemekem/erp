import { randomUUID } from 'node:crypto';
import { expect, request as clients, test, type APIRequestContext } from '@playwright/test';
import { useChallenge } from '../apps/api/dist/auth/accounts.js';
import { openCapture } from '../apps/api/dist/auth/crypto.js';
import { apiOrigin, browserOrigin, capturedToken, database, fixture, organizationFixture, password, post } from './auth-fixtures';

test.afterAll(async () => database.$disconnect());

test('opening trade items reconcile to aging, settlement reversal, statements and credit exposure', async () => {
  const owner = await clients.newContext();
  const clerk = await clients.newContext();
  const root = apiOrigin + '/api/v1/workspace';
  const headers = { Origin: browserOrigin.company };
  async function login(client: APIRequestContext) {
    const email = await fixture('company');
    await useChallenge(database, 'company', { kind: 'verify', token: await capturedToken('company', email, 'verify') });
    expect((await post(client, 'company', 'login', { email, password })).status()).toBe(204);
    return email;
  }
  try {
    const email = await login(owner);
    const clerkEmail = await login(clerk);
    await organizationFixture(email, { idempotencyKey: randomUUID(), tenantName: 'Opening trade fixture',
      company: { name: 'SAR opening fixture', code: 'OPEN', baseCurrency: 'SAR', timeZone: 'Asia/Riyadh', fiscalStartMonth: 1 },
      branch: { name: 'Main', code: 'MAIN' } });
    const { selection } = await (await owner.get(root)).json();
    const tenant = root + '/tenants/' + selection.tenantId;
    const company = tenant + '/companies/' + selection.companyId;
    async function create(route: string, data: object) {
      const response = await owner.post(company + route, { headers, data });
      expect(response.status(), route).toBe(201);
      return response.json();
    }
    async function read(route: string) {
      const response = await owner.get(company + route);
      expect(response.status(), route).toBe(200);
      return response.json();
    }
    const account = (code: string, name: string, type: string) => create('/ledger/accounts', { code,name,type,parentId:null,postable:true });
    const cash = await account('1000','Cash','asset');
    const receivable = await account('1200','Receivables control','asset');
    const payable = await account('2000','Payables control','liability');
    const clearing = await account('3100','Opening clearing','equity');
    for (const [purpose, accountId] of [['receivables', receivable.id], ['payables', payable.id]]) {
      expect((await owner.patch(company + '/ledger/posting-accounts/' + purpose, { headers,data:{ accountId } })).status()).toBe(200);
    }
    const opening = await create('/ledger/journals',{ code:'OPN',name:'Opening journal',type:'opening' });
    const cashJournal = await create('/ledger/journals',{ code:'CSH',name:'Cash journal',type:'cash' });
    await create('/ledger/years',{ name:'Fiscal 2026',start:'2026-01-01' });
    const fund = await create('/ledger/entries',{ idempotencyKey:randomUUID(),journalId:opening.id,date:'2026-01-01',currency:'SAR',description:'Opening cash',
      lines:[{ accountId:cash.id,debit:'200',credit:'0' },{ accountId:clearing.id,debit:'0',credit:'200' }] });
    await create('/ledger/entries/' + fund.id + '/post',{});
    const till = await create('/treasury/accounts',{ code:'TILL',name:'Company till',kind:'cash',ledgerAccountId:cash.id });
    const method = await create('/treasury/methods',{ code:'CASH',name:'Cash',kind:'cash' });
    const customer = await create('/master/contacts',{ code:'BUYER',name:'Opening buyer',customer:true,supplier:false,creditLimit:'130' });
    const supplier = await create('/master/contacts',{ code:'SELLER',name:'Opening supplier',customer:false,supplier:true });
    const openingPath = company + '/treasury/opening-items';
    expect((await clerk.get(openingPath)).status()).toBe(404);
    const role = await owner.post(tenant + '/roles',{ headers,data:{ name:'Opening clerk',
      permissions:['workspace.read','payments.view','accounting.view','accounting.create'] } });
    expect(role.status()).toBe(201);
    const invitation = await owner.post(tenant + '/invitations',{ headers,data:{ email:clerkEmail,companyId:selection.companyId,
      branchId:null,roleId:(await role.json()).id } });
    expect(invitation.status()).toBe(201);
    const invite = await database.orgInvitation.findUniqueOrThrow({ where:{ id:(await invitation.json()).id } });
    expect((await clerk.post(root + '/accept-invitation',{ headers,data:{
      token:openCapture(process.env.AUTH_SECRET!,invite.hash,invite.capture),
    } })).status()).toBe(200);
    const options = await clerk.get(openingPath);
    expect(options.status()).toBe(200);
    expect((await options.json()).access).toMatchObject({ create:true,post:false,cancel:false });
    const template = await clerk.get(openingPath + '/import-template');
    expect(template.status()).toBe(200);
    const columns = 'kind,contactCode,sourceNumber,sourceDate,dueDate,amount';
    expect((await template.text()).trim()).toBe(columns);
    const csv = columns + '\nreceivable,BUYER,CUSTOMER-101,2025-12-20,2026-01-15,120.2500\n'
      + 'receivable,BUYER,CREDIT-41,2025-12-21,2026-01-15,-5.0000\npayable,SELLER,VENDOR-22,2025-12-16,2026-01-18,80.7500\n';
    const body = { csv,journalId:opening.id,clearingAccountId:clearing.id,idempotencyKey:randomUUID(),date:'2026-01-07',reference:'Customer cutover' };
    const previews = await clerk.post(openingPath + '/import-preview',{ headers,data:body });
    expect(previews.status()).toBe(200);
    expect(await previews.json()).toMatchObject({ canImport:true,currency:'SAR',receivables:'115.2500',payables:'80.7500',
      rows:[{ code:'BUYER',status:'ready' },{ code:'BUYER',status:'ready' },{ code:'SELLER',status:'ready' }] });
    const stage = (data: object) => clerk.post(openingPath + '/import',{ headers,data });
    expect((await stage({ ...body,csv:csv.replace('payable,SELLER','payable,BUYER') })).status()).toBe(409);
    expect((await stage({ ...body,csv:csv + 'receivable,BUYER,customer-101,2025-12-20,2026-01-15,120.2500\n' })).status()).toBe(409);
    const stages = await Promise.all([stage(body),stage(body)]);
    expect(stages.map((response) => response.status())).toEqual([201,201]);
    const [draft,retry] = await Promise.all(stages.map((response) => response.json()));
    expect(draft).toMatchObject({ id:retry.id,status:'draft',ledgerEntryId:null });
    expect((await stage({ ...body,reference:'Changed retry' })).status()).toBe(409);
    expect((await clerk.post(openingPath + '/' + draft.id + '/post',{ headers,data:{} })).status()).toBe(404);
    const competitor = await stage({ ...body,idempotencyKey:randomUUID() });
    expect(competitor.status()).toBe(201);
    const duplicateDraft = await competitor.json();
    const aging = (kind: string, date = '2026-01-31') => read('/treasury/open?kind=' + kind + '&date=' + date);
    expect((await aging('collection')).rows).toHaveLength(0);
    const postBatch = (id: string) => owner.post(openingPath + '/' + id + '/post',{ headers,data:{} });
    const posting = await Promise.all([postBatch(draft.id),postBatch(duplicateDraft.id)]);
    expect(posting.map((response) => response.status()).sort()).toEqual([200,409]);
    const batch = await posting.find((response) => response.status() === 200)!.json();
    expect(batch).toMatchObject({ status:'posted',ledgerEntryId:expect.any(String) });
    expect((await (await postBatch(batch.id)).json()).ledgerEntryId).toBe(batch.ledgerEntryId);
    const unposted = batch.id === draft.id ? duplicateDraft.id : draft.id;
    expect((await owner.post(openingPath + '/' + unposted + '/cancel',{ headers,data:{} })).status()).toBe(200);
    const standaloneReverse = await owner.post(company + '/ledger/entries/' + batch.ledgerEntryId + '/reverse',{ headers,data:{
      idempotencyKey:randomUUID(),date:'2026-01-08',
    } });
    expect(standaloneReverse.status()).toBe(409);
    expect((await aging('collection','2026-01-06')).rows).toHaveLength(0);
    expect((await aging('collection')).totals).toMatchObject({ total:'115.2500',credit:'-5.0000' });
    expect((await aging('payment')).totals.total).toBe('80.7500');
    const receivableItem = batch.items.find(({ sourceNumber }: { sourceNumber: string }) => sourceNumber === 'CUSTOMER-101');
    const payableItem = batch.items.find(({ sourceNumber }: { sourceNumber: string }) => sourceNumber === 'VENDOR-22');

    const unit = await create('/master/units',{ code:'EA',name:'Each',precision:0 });
    const category = await create('/master/categories',{ code:'SERV',name:'Services' });
    const product = await create('/master/products',{ sku:'SERV',name:'Service',kind:'service',categoryId:category.id,unitId:unit.id });
    const order = await create('/sales/documents',{ kind:'order',date:'2026-01-08',idempotencyKey:randomUUID(),customerId:customer.id,currency:'SAR',
      lines:[{ productId:product.id,unitId:unit.id,quantity:'1',unitPrice:'30' }] });
    expect((await owner.patch(company + '/sales/documents/' + order.id + '/decision',{ headers,data:{ status:'submitted' } })).status()).toBe(200);
    const approve = () => owner.patch(company + '/sales/documents/' + order.id + '/approve',{ headers,data:{ date:'2026-01-10',locations:{} } });
    expect((await approve()).status()).toBe(409);
    const settle = (kind: string, documentId: string, amount: string, date: string) => ({
      kind,idempotencyKey:randomUUID(),date,reference:'Opening ' + kind,accountId:till.id,methodId:method.id,journalId:cashJournal.id,amount,
      allocations:[{ documentId,amount }],
    });
    expect((await owner.post(company + '/treasury/settlements',{ headers,data:settle('collection',receivableItem.id,'50','2026-01-06') })).status()).toBe(409);
    const collection = await create('/treasury/settlements',settle('collection',receivableItem.id,'50','2026-01-08'));
    const payment = await create('/treasury/settlements',settle('payment',payableItem.id,'30','2026-01-09'));
    expect(collection.allocations).toMatchObject([{ openingItemId:receivableItem.id,invoiceId:null,billId:null,amount:'50' }]);
    expect(payment.allocations).toMatchObject([{ openingItemId:payableItem.id,invoiceId:null,billId:null,amount:'30' }]);
    expect((await approve()).status()).toBe(200);
    const reversed = await create('/treasury/settlements/' + payment.id + '/reverse',{
      idempotencyKey:randomUUID(),date:'2026-01-10',reference:'Opening payment reversal',
    });
    expect(reversed.allocations).toMatchObject([{ openingItemId:payableItem.id,amount:'30' }]);
    expect((await aging('payment','2026-01-09')).totals.total).toBe('50.7500');
    expect((await aging('payment')).totals.total).toBe('80.7500');
    expect((await aging('collection')).totals.total).toBe('65.2500');
    const statement = (kind: string, contactId: string) => read('/treasury/statements?kind=' + kind + '&contactId=' + contactId + '&from=2026-01-01&to=2026-01-31');
    expect(await statement('payment',supplier.id)).toMatchObject({ closing:'80.7500',rows:[
      { kind:'opening',number:'VENDOR-22',amount:'80.7500' },{ kind:'payment',amount:'-30.0000' },{ kind:'reversal',amount:'30.0000' },
    ] });
    expect((await statement('collection',customer.id)).closing).toBe('65.2500');
    const reports = await read('/ledger/reports?from=2026-01-01&to=2026-01-31');
    expect(reports.rows).toEqual(expect.arrayContaining([
      expect.objectContaining({ code:'1200',closing:'65.2500' }),expect.objectContaining({ code:'2000',closing:'-80.7500' }),
    ]));
  } finally {
    await owner.dispose();
    await clerk.dispose();
  }
});
