import { randomUUID } from 'node:crypto';
import { expect, request as clients, test } from '@playwright/test';
import { apiOrigin, browserOrigin, database, organizationFixture, password, post, verifiedFixture } from './auth-fixtures';

const root = apiOrigin + '/api/v1/workspace';
const headers = { Origin: browserOrigin.company };
const company = { name: 'Ledger company', code: 'LEDGER', baseCurrency: 'EGP', timeZone: 'Africa/Cairo', fiscalStartMonth: 1 };

test.afterAll(async () => database.$disconnect());

test('opening-balance CSV stages one reconciled journal draft for separate posting', async () => {
  const owner = await clients.newContext();
  const outsider = await clients.newContext();
  try {
    const email = await verifiedFixture(owner, 'company');
    expect((await post(owner, 'company', 'login', { email, password })).status()).toBe(204);
    await organizationFixture(email, {
      idempotencyKey: randomUUID(), tenantName: 'Opening balances fixture', company, branch: { name: 'Main', code: 'MAIN' },
    });
    const { selection: { tenantId, companyId } } = await (await owner.get(root)).json();
    const ledger = root + '/tenants/' + tenantId + '/companies/' + companyId + '/ledger';
    const write = (path: string, data: object) => owner.post(ledger + path, { headers, data });
    const create = async (path: string, data: object) => {
      const response = await write(path, data);
      expect(response.status()).toBe(201);
      return response.json();
    };
    const cash = await create('/accounts', { code: '1000', name: 'Bank', type: 'asset', parentId: null, postable: true });
    const equity = await create('/accounts', { code: '3000', name: 'Equity', type: 'equity', parentId: null, postable: true });
    const control = await create('/accounts', { code: '1200', name: 'Receivables control', type: 'asset', parentId: null, postable: true });
    const customerControl = await create('/accounts', { code:'1210',name:'Customer control override',type:'asset',parentId:null,postable:true });
    const productControl = await create('/accounts', { code:'1220',name:'Product control override',type:'asset',parentId:null,postable:true });
    const master = ledger.replace(/\/ledger$/, '/master');
    const addMaster = async (path: string, data: object) => {
      const response = await owner.post(master + path,{ headers,data });
      expect(response.status(),path).toBe(201);
      return response.json();
    };
    await addMaster('/contacts',{ code:'CREDIT',name:'Credit customer',customer:true,supplier:false,receivableAccountId:customerControl.id });
    const productCategory = await addMaster('/categories',{ code:'STOCK',name:'Stock' });
    const productUnit = await addMaster('/units',{ code:'EA',name:'Each',precision:0 });
    await addMaster('/products',{ sku:'BOX',name:'Box',kind:'stockable',categoryId:productCategory.id,unitId:productUnit.id,inventoryAccountId:productControl.id });
    const center = await create('/cost-centers', { code: 'OPS', name: 'Operations' });
    const mapped = await owner.patch(ledger + '/posting-accounts/receivables', { headers, data: { accountId: control.id } });
    expect(mapped.status()).toBe(200);
    const journal = await create('/journals', { code: 'OPEN', name: 'Opening journal', type: 'opening' });
    await create('/years', { name: 'Fiscal 2026', start: '2026-01-01' });

    const path = '/opening-balances';
    const columns = 'accountCode,debit,credit,costCenterCode';
    const template = await owner.get(ledger + path + '/import-template');
    expect(template.status()).toBe(200);
    expect((await template.text()).trim()).toBe(columns);
    const otherEmail = await verifiedFixture(outsider, 'company');
    expect((await post(outsider, 'company', 'login', { email: otherEmail, password })).status()).toBe(204);
    expect((await outsider.get(ledger + path + '/import-template')).status()).toBe(404);
    const csv = columns + '\n1000,120.1254,,OPS\n3000,,120.1254,\n';
    const body = { journalId: journal.id, date: '2026-01-01', description: 'Imported opening balance', idempotencyKey: randomUUID(), csv };
    const preview = await write(path + '/import-preview', body);
    expect(preview.status()).toBe(200);
    expect(await preview.json()).toMatchObject({ canImport: true, currency: 'EGP', totalDebit: '120.1254', totalCredit: '120.1254',
      rows: [{ code: '1000', status: 'ready' }, { code: '3000', status: 'ready' }] });
    for (const code of ['1200','1210','1220']) {
      const controlFile = { ...body, csv: csv.replace('1000,', code + ',') };
      const blocked = await write(path + '/import-preview', controlFile);
      expect(blocked.status()).toBe(200);
      expect(await blocked.json()).toMatchObject({ canImport:false,rows:[{ status:'missingReference',problems:['accountCode'] },{ status:'ready' }] });
      expect((await write(path + '/import', controlFile)).status()).toBe(409);
    }
    expect((await write(path + '/import', { ...body, csv: csv.replace(',,120.1254', ',,120.1253') })).status()).toBe(409);
    expect((await write(path + '/import', { ...body, date: '2025-12-31' })).status()).toBe(409);
    expect((await (await owner.get(ledger + '/entries')).json()).rows).toHaveLength(0);

    const results = await Promise.all([write(path + '/import', body), write(path + '/import', body)]);
    expect(results.map((response) => response.status())).toEqual([201, 201]);
    const [draft, replay] = await Promise.all(results.map((response) => response.json()));
    expect(draft).toMatchObject({ id: replay.id, number: null, status: 'draft', lines: [
      { accountId: cash.id, debit: '120.1254', costCenterId: center.id }, { accountId: equity.id, credit: '120.1254' },
    ] });
    expect((await write(path + '/import', { ...body, description: 'Changed' })).status()).toBe(409);
    const posted = await write('/entries/' + draft.id + '/post', {});
    expect(posted.status()).toBe(201);
    expect(await posted.json()).toMatchObject({ status: 'posted', number: 'OPEN-000001' });
    const entries = await (await owner.get(ledger + '/entries')).json();
    expect(entries.rows).toMatchObject([{ id: draft.id, status: 'posted' }]);
  } finally {
    await outsider.dispose();
    await owner.dispose();
  }
});

test('company ledger reconciles postings and reversals and closes the year once under concurrent requests', async () => {
  const owner = await clients.newContext();
  const outsider = await clients.newContext();
  try {
    const email = await verifiedFixture(owner, 'company');
    expect((await post(owner, 'company', 'login', { email, password })).status()).toBe(204);
    const setup = await owner.post(root + '/onboarding', { headers, data: {
      idempotencyKey: randomUUID(), tenantName: 'Ledger test tenant', company, branch: { name: 'Main', code: 'MAIN' },
    } });
    expect(setup.status()).toBe(201);
    const { selection: { tenantId, companyId } } = await (await owner.get(root)).json();
    const path = root + '/tenants/' + tenantId + '/companies/' + companyId + '/ledger';
    const write = (action: string, data: object = {}) => owner.post(path + action, { headers, data });
    const addAccount = async (code: string, name: string, type: string) => {
      const result = await write('/accounts', { code, name, type, parentId: null, postable: true });
      expect(result.status()).toBe(201);
      return (await result.json()).id as string;
    };
    const cash = await addAccount('1000', 'Cash', 'asset');
    const equity = await addAccount('3000', 'Opening equity', 'equity');
    const revenue = await addAccount('4000', 'Revenue', 'revenue');
    const map = (purpose: string, accountId: string) => owner.patch(path + '/posting-accounts/' + purpose, { headers, data: { accountId } });
    expect((await map('receivables', revenue)).status()).toBe(409);
    expect((await map('receivables', cash)).status()).toBe(200);
    expect((await owner.patch(path + '/accounts/' + cash, { headers, data: { name: 'Cash', active: false } })).status()).toBe(409);
    expect((await (await owner.get(path + '/setup')).json()).mappings).toContainEqual({ purpose: 'receivables', accountId: cash });
    const journal = await write('/journals', { code: 'GEN', name: 'General journal', type: 'general' });
    expect(journal.status()).toBe(201);
    const journalId = (await journal.json()).id;
    const year = await write('/years', { name: 'Fiscal 2026', start: '2026-01-01' });
    expect(year.status()).toBe(201);
    const fiscal = await year.json();
    expect(fiscal.periods).toHaveLength(12);
    expect((await write('/years/' + fiscal.id + '/close')).status()).toBe(409);

    const entries = (debit: string, credit: string, accountId: string) => [
      { accountId: cash, debit, credit: '0' }, { accountId, debit: '0', credit },
    ];
    const draft = { idempotencyKey: randomUUID(), journalId, date: '2026-01-12', description: 'Opening trial', currency: 'EGP', lines: entries('1000', '999', equity) };
    const draftResponse = await write('/entries', draft);
    expect(draftResponse.status()).toBe(201);
    const draftId = (await draftResponse.json()).id;
    const retry = await write('/entries', draft);
    expect((await retry.json()).id).toBe(draftId);
    expect((await write('/entries', { ...draft, description: 'Different form' })).status()).toBe(409);
    expect((await write('/entries/' + draftId + '/post')).status()).toBe(409);
    expect((await database.ledgerJournal.findUniqueOrThrow({ where: { id: journalId } })).nextNumber).toBe(1);
    const { idempotencyKey: ignoredKey, ...edit } = draft;
    expect(ignoredKey).toBe(draft.idempotencyKey);
    const fixed = await owner.patch(path + '/entries/' + draftId, { headers, data: { ...edit, lines: entries('1000', '1000', equity) } });
    expect(fixed.status()).toBe(200);
    const repeated = await Promise.all([write('/entries/' + draftId + '/post'), write('/entries/' + draftId + '/post')]);
    expect(repeated.map((result) => result.status())).toEqual([201, 201]);
    expect((await Promise.all(repeated.map((result) => result.json()))).map((entry) => entry.number)).toEqual(['GEN-000001', 'GEN-000001']);
    expect((await owner.patch(path.replace(/\/ledger$/, ''), { headers, data: { ...company, baseCurrency: 'USD' } })).status()).toBe(409);
    expect((await owner.patch(path + '/entries/' + draftId, { headers, data: { ...edit, lines: entries('1', '1', equity) } })).status()).toBe(409);

    expect((await write('/rates', { currency: 'USD', rate: '50.12345', date: '2026-01-12', source: 'Test treasury rate' })).status()).toBe(201);
    expect((await write('/taxes', { code: 'ZERO', name: 'Zero percent fixture', percent: '0', inclusive: false, active: true })).status()).toBe(201);
    const foreign = await write('/entries', { ...draft, idempotencyKey: randomUUID(), currency: 'USD', description: 'Foreign sale', lines: entries('10', '10', revenue) });
    expect(foreign.status()).toBe(201);
    const foreignId = (await foreign.json()).id;
    const booked = await write('/entries/' + foreignId + '/post');
    expect(booked.status()).toBe(201);
    const paid = await booked.json();
    expect(paid).toMatchObject({ number: 'GEN-000002', baseCurrency: 'EGP', currency: 'USD', rateSource: 'Test treasury rate' });
    expect(paid.lines[0].baseDebit).toBe('501.2345');

    const january = fiscal.periods.find(({ start }) => start.startsWith('2026-01-01'));
    expect((await write('/periods/' + january.id + '/close')).status()).toBe(201);
    const closed = await write('/entries', { ...draft, idempotencyKey: randomUUID(), lines: entries('1', '1', equity) });
    expect(closed.status()).toBe(201);
    expect((await write('/entries/' + (await closed.json()).id + '/post')).status()).toBe(409);
    expect((await write('/rates', { currency: 'USD', rate: '55.50000', date: '2026-02-01', source: 'February treasury rate' })).status()).toBe(201);
    const reverseInput = { date: '2026-02-01', idempotencyKey: randomUUID() };
    const reversed = await write('/entries/' + foreignId + '/reverse', reverseInput);
    expect(reversed.status()).toBe(201);
    const reversal = await reversed.json();
    expect(reversal).toMatchObject({
      number: 'GEN-000003', reversesId: foreignId, currency: 'USD', baseCurrency: 'EGP',
      rate: paid.rate, rateDate: paid.rateDate, rateSource: 'Test treasury rate'
    });
    expect(reversal.lines.map(({ baseDebit, baseCredit }) => [baseDebit, baseCredit]))
      .toEqual(paid.lines.map(({ baseDebit, baseCredit }) => [baseCredit, baseDebit]));
    expect((await (await write('/entries/' + foreignId + '/reverse', reverseInput)).json()).id).toBe(reversal.id);
    expect((await write('/entries/' + foreignId + '/reverse', { ...reverseInput, idempotencyKey: randomUUID() })).status()).toBe(409);

    const balance = await (await owner.get(path + '/reports?from=2026-01-01&to=2026-02-28')).json();
    expect(balance.trial).toEqual({ debit: '2002.4690', credit: '2002.4690' });
    expect(balance.profit.net).toBe('0.0000');
    expect(balance.balance).toEqual({ assets: '1000.0000', liabilities: '0.0000', equity: '1000.0000', earnings: '0.0000' });
    const activity = await (await owner.get(path + '/accounts/' + cash + '/activity?from=2026-01-01&to=2026-02-28')).json();
    expect(activity.rows.map((item) => item.entry.number)).toEqual(['GEN-000001', 'GEN-000002', 'GEN-000003']);

    const firstLine = await database.ledgerLine.findFirstOrThrow({ where: { entryId: draftId } });
    await expect(database.ledgerLine.update({ where: { id: firstLine.id }, data: { position: 3 } }))
      .rejects.toThrow('Posted ledger lines are immutable');
    await expect(database.ledgerEntry.update({ where: { id: draftId }, data: { description: 'Rewrite posted history' } }))
      .rejects.toThrow('Posted ledger entries are immutable');
    const otherEmail = await verifiedFixture(outsider, 'company');
    expect((await post(outsider, 'company', 'login', { email: otherEmail, password })).status()).toBe(204);
    expect((await outsider.get(path + '/reports?from=2026-01-01&to=2026-02-28')).status()).toBe(404);

    const decemberSale = await write('/entries', { ...draft, idempotencyKey: randomUUID(), date: '2026-12-15',
      description: 'December sale', lines: entries('125', '125', revenue) });
    expect(decemberSale.status()).toBe(201);
    expect((await write('/entries/' + (await decemberSale.json()).id + '/post')).status()).toBe(201);
    const priorPeriods = fiscal.periods.filter(({ id, end }) => id !== january.id && !end.startsWith('2026-12-31'));
    expect(priorPeriods).toHaveLength(10);
    for (const period of priorPeriods) expect((await write('/periods/' + period.id + '/close')).status()).toBe(201);

    const yearClose = '/years/' + fiscal.id + '/close';
    const configuration = { journalId, retainedEarningsId: equity };
    expect((await outsider.post(path + yearClose, { headers, data: configuration })).status()).toBe(404);
    const responses = await Promise.all([write(yearClose, configuration), write(yearClose, configuration)]);
    expect(responses.map((response) => response.status())).toEqual([201, 201]);
    const [closedYear, sameYear] = await Promise.all(responses.map((response) => response.json()));
    expect(closedYear.closedAt).toBeTruthy();
    expect(sameYear.closedAt).toBe(closedYear.closedAt);
    expect(closedYear.periods.every(({ closedAt }) => Boolean(closedAt))).toBe(true);
    const entriesFromClose = await database.ledgerEntry.findMany({ where: { tenantId, companyId, sourceType: 'fiscalClose', sourceId: fiscal.id },
      select: { status: true, lines: { select: { accountId: true, baseDebit: true, baseCredit: true } } } });
    expect(entriesFromClose).toHaveLength(1);
    expect(entriesFromClose[0].status).toBe('posted');
    expect(entriesFromClose[0].lines.map((line) => ({ accountId: line.accountId,
      debit: line.baseDebit.toFixed(4), credit: line.baseCredit.toFixed(4) }))).toEqual(expect.arrayContaining([
      { accountId: revenue, debit: '125.0000', credit: '0.0000' },
      { accountId: equity, debit: '0.0000', credit: '125.0000' },
    ]));
    const closingBalance = await (await owner.get(path + '/reports?from=2026-01-01&to=2026-12-31')).json();
    expect(closingBalance.profit.net).toBe('125.0000');
    expect(closingBalance.balance).toEqual({ assets: '1125.0000', liabilities: '0.0000', equity: '1125.0000', earnings: '0.0000' });
  } finally {
    await Promise.all([owner.dispose(), outsider.dispose()]);
  }
});
