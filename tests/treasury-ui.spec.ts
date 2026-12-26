import { randomUUID } from 'node:crypto';
import { expect, request as clients, test } from '@playwright/test';
import { openCapture } from '../apps/api/dist/auth/crypto.js';
import { apiOrigin, browserOrigin, database, loginPage, organizationFixture, password, post, verifiedFixture } from './auth-fixtures';

test.afterAll(async () => database.$disconnect());

test('treasury moves cash between scoped accounts and posts a linked exact reversal', async ({ page, request }) => {
  const ownerEmail = await verifiedFixture(request,'company');
  expect((await post(request,'company','login',{ email:ownerEmail,password })).status()).toBe(204);
  await organizationFixture(ownerEmail,{
    idempotencyKey:randomUUID(),tenantName:'Treasury fixture',
    company:{ name:'Treasury company',code:'TREAS',baseCurrency:'EGP',timeZone:'Africa/Cairo',fiscalStartMonth:1 },
    branch:{ name:'Main',code:'MAIN' },
  });
  const root = apiOrigin + '/api/v1/workspace';
  const { selection } = await (await request.get(root)).json();
  const path = root + '/tenants/' + selection.tenantId + '/companies/' + selection.companyId;
  const treasury = path + '/treasury';
  const headers = { Origin:browserOrigin.company };
  const date = '2026-01-20';
  const write = async (route: string,data: object) => {
    const response = await request.post(path + route,{ headers,data });
    expect(response.status(),route).toBe(201);
    return response.json();
  };
  const addAccount = (code: string,name: string,type: string) =>
    write('/ledger/accounts',{ code,name,type,parentId:null,postable:true });
  const cashLedger = await addAccount('1100','Cash till','asset');
  const bankLedger = await addAccount('1200','Bank deposit','asset');
  const equity = await addAccount('3100','Opening equity','equity');
  const opening = await write('/ledger/journals',{ code:'OPN',name:'Opening journal',type:'opening' });
  const cashJournal = await write('/ledger/journals',{ code:'CSH',name:'Cash journal',type:'cash' });
  await write('/ledger/years',{ name:'Fiscal 2026',start:'2026-01-01' });
  const funded = await write('/ledger/entries',{
    idempotencyKey:randomUUID(),journalId:opening.id,date,description:'Opening cash',currency:'EGP',
    lines:[{ accountId:cashLedger.id,debit:'500',credit:'0' },{ accountId:equity.id,debit:'0',credit:'500' }],
  });
  await write('/ledger/entries/' + funded.id + '/post',{});

  await loginPage(page,'company',ownerEmail);
  await page.getByRole('button',{ name:'تبديل اللغة' }).click();
  await page.getByRole('link',{ name:'Treasury',exact:true }).click();
  await page.getByRole('button',{ name:'New treasury account' }).click();
  const account = page.getByRole('form',{ name:'New treasury account' });
  await account.getByLabel('Code',{ exact:true }).fill('TILL');
  await account.getByLabel('Name',{ exact:true }).fill('Main till');
  await account.getByRole('combobox',{ name:'Ledger account' }).selectOption({ value:cashLedger.id });
  await account.getByRole('combobox',{ name:'Branch',exact:true }).selectOption({ value:selection.branchId });
  await account.getByRole('button',{ name:'Save',exact:true }).click();
  await expect(page.getByRole('cell',{ name:'TILL · Main till' })).toBeVisible();
  const bank = await write('/treasury/accounts',{ ledgerAccountId:bankLedger.id,code:'BANK',name:'Bank account',kind:'bank' });
  const method = await write('/treasury/methods',{ code:'DEPOSIT',name:'Deposit',kind:'cash' });
  await page.reload();
  await page.getByRole('link',{ name:'Treasury',exact:true }).click();
  await page.getByRole('button',{ name:'Post transfer',exact:true }).click();
  const transfer = page.getByRole('form',{ name:'Post transfer' });
  await transfer.getByLabel('Date',{ exact:true }).fill(date);
  await transfer.getByLabel('Reference',{ exact:true }).fill('Bank deposit');
  await transfer.getByRole('combobox',{ name:'Source account' }).selectOption({ label:'TILL · Main till' });
  await transfer.getByRole('combobox',{ name:'Destination account' }).selectOption({ value:bank.id });
  await transfer.getByRole('combobox',{ name:'Payment method' }).selectOption({ value:method.id });
  await transfer.getByRole('combobox',{ name:'Journal' }).selectOption({ value:cashJournal.id });
  await transfer.getByLabel(/Amount/).fill('150');
  await transfer.getByRole('button',{ name:'Post transfer',exact:true }).click();
  await expect(page.getByRole('cell',{ name:/TR-2026-.*Bank deposit/ })).toBeVisible();

  const { rows:[posted] } = await (await request.get(treasury + '/transfers')).json();
  expect(posted).toMatchObject({ amount:'150',currency:'EGP',destinationId:bank.id });
  const balances = async () => (await (await request.get(treasury + '/setup')).json()).accounts;
  expect(await balances()).toEqual(expect.arrayContaining([
    expect.objectContaining({ code:'TILL',balance:'350.0000' }),
    expect.objectContaining({ code:'BANK',balance:'150.0000' }),
  ]));
  const tooMuch = await request.post(treasury + '/transfers',{ headers,data:{
    idempotencyKey:randomUUID(),date,reference:'Insufficient funds',sourceId:posted.sourceId,
    destinationId:bank.id,methodId:method.id,journalId:cashJournal.id,amount:'351',
  } });
  expect(tooMuch.status()).toBe(409);
  expect((await request.post(path + '/ledger/entries/' + posted.ledgerEntryId + '/reverse',{ headers,data:{
    idempotencyKey:randomUUID(),date,
  } })).status()).toBe(409);
  await expect(database.treasuryTransfer.update({ where:{ id:posted.id },data:{ reference:'Edited transfer' } })).rejects.toThrow('immutable');

  await page.getByRole('button',{ name:'Reverse transfer · ' + posted.number,exact:true }).click();
  const reverse = page.getByRole('form',{ name:'Reverse transfer' });
  await reverse.getByLabel('Date',{ exact:true }).fill(date);
  await reverse.getByLabel('Reference',{ exact:true }).fill('Deposit reversed');
  await reverse.getByRole('button',{ name:'Reverse transfer',exact:true }).click();
  await expect(page.getByRole('cell',{ name:/TX-2026-.*Deposit reversed/ })).toBeVisible();
  expect(await balances()).toEqual(expect.arrayContaining([
    expect.objectContaining({ code:'TILL',balance:'500.0000' }),
    expect.objectContaining({ code:'BANK',balance:'0.0000' }),
  ]));
  const history = await (await request.get(treasury + '/transfers')).json();
  const undo = history.rows.find((row) => row.reversesId === posted.id);
  const journalEntry = await database.ledgerEntry.findUniqueOrThrow({ where:{ id:undo.ledgerEntryId } });
  expect(journalEntry.reversesId).toBe(posted.ledgerEntryId);
  expect((await request.post(treasury + '/transfers/' + posted.id + '/reverse',{ headers,data:{
    idempotencyKey:randomUUID(),date,reference:'Duplicate reversal',
  } })).status()).toBe(409);

  const simultaneous = [1,2].map((attempt) => ({
    idempotencyKey:randomUUID(),date,reference:'Concurrent deposit ' + attempt,sourceId:posted.sourceId,
    destinationId:bank.id,methodId:method.id,journalId:cashJournal.id,amount:'400',
  }));
  const responses = await Promise.all(simultaneous.map((data) => request.post(treasury + '/transfers',{ headers,data })));
  expect(responses.map((response) => response.status()).sort()).toEqual([201,409]);
  const accepted = responses.findIndex((response) => response.status() === 201);
  const confirmed = await responses[accepted]!.json();
  const retry = await request.post(treasury + '/transfers',{ headers,data:simultaneous[accepted] });
  expect((await retry.json()).id).toBe(confirmed.id);
  expect(await balances()).toEqual(expect.arrayContaining([
    expect.objectContaining({ code:'TILL',balance:'100.0000' }),
    expect.objectContaining({ code:'BANK',balance:'400.0000' }),
  ]));
  const expenseAccount = await addAccount('5200','Petty cash expenses','expense');
  const incomeAccount = await addAccount('4200','Other cash income','revenue');
  const cashMovement = { date,accountId:posted.sourceId,methodId:method.id,journalId:cashJournal.id };
  const receipt = await write('/treasury/settlements',{
    ...cashMovement,idempotencyKey:randomUUID(),reference:'Cash income',kind:'receipt',amount:'15',offsetAccountId:incomeAccount.id,
  });
  const expense = await write('/treasury/settlements',{
    ...cashMovement,idempotencyKey:randomUUID(),reference:'Petty cash expense',kind:'expense',amount:'5',offsetAccountId:expenseAccount.id,
  });
  expect(receipt.ledgerEntryId).toBeTruthy();
  const expenseLines = await database.ledgerLine.findMany({ where:{ entryId:expense.ledgerEntryId } });
  expect(expenseLines.find(({ accountId }) => accountId === expenseAccount.id)?.baseDebit.toString()).toBe('5');
  expect(await balances()).toEqual(expect.arrayContaining([expect.objectContaining({ code:'TILL',balance:'110.0000' })]));

  const closeInput = { accountId:posted.sourceId,date,idempotencyKey:randomUUID(),note:'Count verified',count:'109' };
  expect((await request.post(treasury + '/cash-closings',{ headers,data:closeInput })).status()).toBe(409);
  await page.getByRole('button',{ name:'Close cash register',exact:true }).click();
  const cashClose = page.getByRole('form',{ name:'Close cash register',exact:true });
  await cashClose.getByRole('combobox',{ name:'Treasury account' }).selectOption(posted.sourceId);
  await cashClose.getByLabel('Date',{ exact:true }).fill(date);
  await cashClose.getByLabel('Reference',{ exact:true }).fill('Count verified');
  await cashClose.getByLabel('Counted cash').fill('110');
  await cashClose.getByRole('button',{ name:'Close cash register',exact:true }).click();
  await expect(page.getByText(/CC-2026-/)).toBeVisible();
  expect((await request.post(treasury + '/settlements',{ headers,data:{
    ...cashMovement,idempotencyKey:randomUUID(),reference:'Backdated income',kind:'receipt',amount:'1',offsetAccountId:incomeAccount.id,
  } })).status()).toBe(409);
  const newDraft = await write('/ledger/entries',{
    idempotencyKey:randomUUID(),date,description:'Backdated manual cash',journalId:opening.id,currency:'EGP',
    lines:[{ accountId:cashLedger.id,debit:'1',credit:'0' },{ accountId:equity.id,debit:'0',credit:'1' }],
  });
  expect((await request.post(path + '/ledger/entries/' + newDraft.id + '/post',{ headers,data:{} })).status()).toBe(409);

  const bankJournal = await write('/ledger/journals',{ code:'BNK',name:'Bank journal',type:'bank' });
  await write('/treasury/settlements',{
    ...cashMovement,accountId:bank.id,journalId:bankJournal.id,idempotencyKey:randomUUID(),reference:'Deposit in transit',
    kind:'receipt',amount:'25',offsetAccountId:incomeAccount.id,
  });
  const ledgerOptions = await (await request.get(treasury + '/cash-control-options?accountId=' + bank.id + '&date=' + date)).json();
  const cleared = ledgerOptions.lines.find((line) => line.amount === '400.0000');
  expect(cleared.id).toBeTruthy();
  await page.getByRole('button',{ name:'Reconcile bank statement',exact:true }).click();
  const reconciliation = page.getByRole('form',{ name:'Reconcile bank statement' });
  await reconciliation.getByRole('combobox',{ name:'Treasury account' }).selectOption(bank.id);
  await reconciliation.getByLabel('Statement start date').fill('2026-01-01');
  await reconciliation.getByLabel('Statement end date').fill(date);
  await reconciliation.getByLabel('Reference',{ exact:true }).fill('January statement');
  await reconciliation.getByLabel('Opening balance').fill('0');
  await reconciliation.getByLabel('Closing balance').fill('400');
  await reconciliation.getByRole('combobox',{ name:'Match a bank ledger line' }).selectOption(cleared.id);
  await reconciliation.getByLabel('Statement line reference').fill('Bank cleared deposit');
  await reconciliation.getByRole('button',{ name:'Reconcile bank statement',exact:true }).click();
  await expect(page.getByText(/BR-2026-/)).toBeVisible();
  const control = await (await request.get(treasury + '/cash-controls')).json();
  expect(control.cash[0]).toMatchObject({ count:'110' });
  expect(control.banks[0]).toMatchObject({ closing:'400',bookBalance:'425',lines:[{ ledgerLineId:cleared.id,amount:'400' }] });
  expect((await request.post(treasury + '/reconciliations',{ headers,data:{
    idempotencyKey:randomUUID(),accountId:bank.id,start:'2026-01-21',end:'2026-01-31',opening:'400',closing:'800',reference:'Duplicate match',
    lines:[{ ledgerLineId:cleared.id,date:'2026-01-21',amount:'400',reference:'Duplicate match' }],
  } })).status()).toBe(409);

  const nextOptionsUrl = treasury + '/cash-control-options?accountId=' + bank.id + '&date=2026-01-31';
  const nextOptionsResponse = await request.get(nextOptionsUrl);
  expect(nextOptionsResponse.status()).toBe(200);
  const nextOptions = await nextOptionsResponse.json();
  expect(nextOptions.previousEnd.slice(0,10)).toBe(date);
  expect(Number(nextOptions.previousClosing)).toBe(400);
  expect(nextOptions.lines.some(({ id }) => id === cleared.id)).toBe(false);
  const inTransit = nextOptions.lines.find(({ amount }) => amount === '25.0000');
  expect(inTransit).toBeDefined();
  const continuedStatement = await write('/treasury/reconciliations',{
    idempotencyKey:randomUUID(),accountId:bank.id,start:'2026-01-21',end:'2026-01-31',
    opening:'400',closing:'425',reference:'Statement continuation',
    lines:[{ ledgerLineId:inTransit.id,date:'2026-01-25',amount:'25',reference:'Deposit cleared' }],
  });
  expect(continuedStatement).toMatchObject({
    opening:'400',closing:'425',bookBalance:'425',lines:[{ ledgerLineId:inTransit.id,amount:'25' }],
  });
  const remaining = await (await request.get(nextOptionsUrl)).json();
  expect(remaining.lines.some(({ id }) => id === inTransit.id || id === cleared.id)).toBe(false);

  const outside = await clients.newContext();
  try {
    const email = await verifiedFixture(outside,'company');
    expect((await post(outside,'company','login',{ email,password })).status()).toBe(204);
    expect((await outside.get(treasury + '/setup')).status()).toBe(404);
    const tenant = root + '/tenants/' + selection.tenantId;
    const role = await request.post(tenant + '/roles',{ headers,data:{
      name:'Branch cashier',permissions:['workspace.read','payments.view','payments.post'],
    } });
    expect(role.status()).toBe(201);
    const invitation = await request.post(tenant + '/invitations',{ headers,data:{
      email,roleId:(await role.json()).id,companyId:selection.companyId,branchId:selection.branchId,
    } });
    expect(invitation.status()).toBe(201);
    const invited = await database.orgInvitation.findUniqueOrThrow({ where:{ id:(await invitation.json()).id } });
    const token = openCapture(process.env.AUTH_SECRET!,invited.hash,invited.capture);
    expect((await outside.post(root + '/accept-invitation',{ headers,data:{ token } })).status()).toBe(200);
    const allowed = await (await outside.get(treasury + '/setup')).json();
    expect(allowed.accounts.map(({ code }) => code)).toEqual(['TILL']);
    expect((await (await outside.get(treasury + '/transfers')).json()).rows).toEqual([]);
    expect((await outside.post(treasury + '/transfers',{ headers,data:{
      ...simultaneous[0],idempotencyKey:randomUUID(),amount:'1',
    } })).status()).toBe(404);
  } finally { await outside.dispose(); }
});
