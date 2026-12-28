import { fork } from 'node:child_process';
import { createHmac, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { PrismaClient,runPlatformBillingCycle } from '../packages/database/dist/index.js';
import { apiOrigin, browserOrigin, capturedToken, database, loginPage, password, post, verifiedFixture } from './auth-fixtures';

test.afterAll(async () => database.$disconnect());

test('a new subscriber configures its workspace, receives entitlements and renews with a verified payment',async ({ page,request }) => {
  const suffix = randomUUID().slice(0,8).toUpperCase();
  const platform = apiOrigin + '/api/v1/platform';
  const workspace = apiOrigin + '/api/v1/workspace';
  const adminHeaders = { Origin: browserOrigin.platform };
  const companyHeaders = { Origin: browserOrigin.company };
  const operator = await verifiedFixture(request,'platform');
  expect((await post(request,'platform','login',{ email: operator,password })).status()).toBe(204);
  const add = async (route: string,data: object) => {
    const response = await request.post(platform + route,{ headers: adminHeaders,data });
    expect(response.status(),route + ' ' + await response.text()).toBe(201);
    return response.json();
  };
  const plan = await add('/plans',{ code: 'bill-' + suffix.toLowerCase(),name: 'Billing ' + suffix,companyLimit: 2,branchLimit: 3,memberLimit: 4,active: true });
  const lowerPlan = await add('/plans',{ code: 'bill-lean-' + suffix.toLowerCase(),name: 'Billing Lean ' + suffix,
    companyLimit: 1,branchLimit: 2,memberLimit: 4,active: true });
  const monthly = await add('/billing/prices',{ planId: plan.id,code: 'MONTH-' + suffix,currency: 'EGP',amountMinor: 69000,
    interval: 'monthly',trialDays: 14,graceDays: 2 });
  const annual = await add('/billing/prices',{ planId: lowerPlan.id,code: 'YEAR-' + suffix,currency: 'EGP',amountMinor: 720000,
    interval: 'yearly',trialDays: 0,graceDays: 2 });
  expect(await (await request.get(apiOrigin + '/api/v1/public-billing/prices')).json()).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: monthly.id,trialDays: 14 }),expect.objectContaining({ id: annual.id,interval: 'yearly' }),
  ]));
  expect((await post(request,'platform','sign-up',{ email: 'administrator' + suffix + '@example.invalid',password })).status()).toBe(403);

  const email = randomUUID() + '@example.invalid';
  await page.goto(browserOrigin.company + '/sign-up');
  await page.getByRole('textbox',{ name: /البريد الإلكتروني|Email address/ }).fill(email);
  await page.locator('input[name=password]').fill(password);
  await page.getByRole('button',{ name: /إنشاء حساب|Create account/ }).click();
  await expect(page.locator('main [role=status]')).toContainText(/رابط|link/);
  expect((await post(request,'company','login',{ email,password })).status()).toBe(401);
  expect((await post(request,'company','verify-email',{ token: await capturedToken('company',email,'verify') })).status()).toBe(204);
  expect((await post(request,'company','login',{ email,password })).status()).toBe(204);
  const tenantName = 'Trial customer ' + suffix;
  const enrollment = { idempotencyKey: randomUUID(),tenantName,
    company: { name: 'Trial company',code: 'TRIAL',baseCurrency: 'EGP',timeZone: 'Africa/Cairo',fiscalStartMonth: 1 },
    branch: { name: 'Main store',code: 'MAIN' } };
  expect((await request.post(workspace + '/onboarding',{ headers: companyHeaders,data: enrollment })).status()).toBe(409);
  const enrollmentBody = { ...enrollment,priceId: monthly.id };
  const created = await request.post(workspace + '/onboarding',{ headers: companyHeaders,data: enrollmentBody });
  expect(created.status(),await created.text()).toBe(201);
  const { tenantId } = await created.json();
  const enrolled = await request.post(workspace + '/onboarding',{ headers: companyHeaders,data: enrollmentBody });
  expect(enrolled.ok()).toBe(true);
  expect(await enrolled.json()).toMatchObject({ tenantId,created: false });
  const billing = workspace + '/billing';
  const subscription = async () => (await (await request.get(billing)).json()).subscriptions.find((row: { tenantId: string }) => row.tenantId === tenantId);
  expect(await subscription()).toMatchObject({ status: 'trialing',price: { id: monthly.id } });
  const { selection } = await (await request.get(workspace)).json();
  expect(selection.tenantId).toBe(tenantId);
  const company = workspace + '/tenants/' + tenantId + '/companies/' + selection.companyId;
  const tradingProfile = { commercialRegistration: '00012345', taxRegistration: 'FIXTURE-TAX',
    addressCity: 'الرياض', addressPostalCode: '01111' };
  expect((await request.patch(company, { headers: companyHeaders, data: { ...enrollment.company, ...tradingProfile } })).status()).toBe(200);
  const createInCompany = async (path: string,data: object) => {
    const response = await request.post(company + path,{ headers: companyHeaders,data });
    expect(response.status(),path + ' ' + await response.text()).toBe(201);
    return response.json();
  };
  const branchAddress = { addressCity: 'الخرج', addressBuilding: '0042' };
  const branch = await createInCompany('/branches',{ name: 'North depot',code: 'NORTH', ...branchAddress });
  const warehouse = await createInCompany('/inventory/warehouses',{ branchId: branch.id,code: 'NORTH',name: 'North warehouse' });
  await createInCompany('/inventory/locations',{ warehouseId: warehouse.id,code: 'STOCK',name: 'Stockroom' });
  const department = await createInCompany('/hr/departments',{ code: 'OPS',name: 'Operations' });
  const position = await createInCompany('/hr/positions',{ code: 'DEPOT',name: 'Depot coordinator',departmentId: department.id });
  const employee = await createInCompany('/hr/employees',{ branchId: branch.id,positionId: position.id,
    code: 'EMP-1',name: 'Depot coordinator',hiredOn: '2026-01-05' });
  const employeePath = company + '/hr/employees/' + employee.id + '?month=2026-01';
  expect((await request.get(employeePath)).status()).toBe(200);
  const analytics = company + '/analytics/setup';
  expect((await request.get(analytics)).status()).toBe(200);
  const setEntitlement = (enabled: boolean) => request.patch(platform + '/tenants/' + tenantId + '/features/analytics',{
    headers: adminHeaders,data: { enabled },
  });
  expect((await setEntitlement(false)).status()).toBe(200);
  expect((await request.get(analytics)).status()).toBe(404);
  expect((await request.get(employeePath)).status()).toBe(200);
  expect((await setEntitlement(true)).status()).toBe(200);
  expect((await request.get(analytics)).status()).toBe(200);
  const directory = await request.get(platform + '?q=' + encodeURIComponent(tenantName));
  expect(directory.status()).toBe(200);
  expect((await directory.json()).tenants).toEqual([expect.objectContaining({
    id: tenantId,planId: plan.id,usage: { companies: 1,branches: 2,members: 1 },
  })]);
  expect((await request.patch(billing + '/' + tenantId + '/subscription',{ headers: companyHeaders,
    data: { action: 'schedule',priceId: annual.id } })).status()).toBe(200);
  const prepared = await request.post(billing + '/' + tenantId + '/invoices',{ headers: companyHeaders,data: {} });
  expect(prepared.status(),await prepared.text()).toBe(201);
  const { id: invoiceId } = await prepared.json();

  const child = fork('tests/fixtures/payment-provider-app.mjs',['--billing'],{ stdio: ['ignore','ignore','inherit','ipc'],execArgv: [] });
  const exited = once(child,'exit');
  const reply = () => Promise.race([once(child,'message').then(([value]) => value),
    exited.then(([code]) => { throw new Error('Billing fixture exited with code ' + code); })]);
  try {
    const { origin } = await reply() as { origin: string };
    const applyPayment = async (invoice: string,amount: number,event: string) => {
      const endpoint = origin + '/api/v1/workspace/billing/' + tenantId + '/invoices/' + invoice + '/checkout';
      const data = { idempotencyKey: randomUUID() };
      const first = await request.post(endpoint,{ headers: companyHeaders,data });
      expect(first.status(),await first.text()).toBe(201);
      const attempt = await first.json();
      expect(attempt).toMatchObject({ status: 'open',mode: 'live' });
      expect(await (await request.post(endpoint,{ headers: companyHeaders,data })).json()).toMatchObject({ id: attempt.id });
      const response = reply();child.send('state');
      const { session } = await response as { session: Record<string,unknown> };
      expect(session).toHaveProperty('amount_total',amount);
      const hook = origin + '/api/v1/platform-billing-webhook';
      const signedPayment = (eventId: string, paidAmount: number, paidCurrency = session.currency) => {
        const body = JSON.stringify({ id: eventId,type: 'checkout.session.completed',livemode: true,data: { object: { ...session,
          amount_total: paidAmount,currency: paidCurrency,payment_intent: 'pi_' + eventId,payment_status: 'paid',status: 'complete' } } });
        const timestamp = String(Math.floor(Date.now() / 1000));
        const signature = createHmac('sha256','whsec_BillingFixture').update(timestamp + '.').update(body).digest('hex');
        return { data: body,headers: { 'Content-Type': 'application/json','Stripe-Signature': 't=' + timestamp + ',v1=' + signature } };
      };
      const beforePayment = await subscription();
      expect(session).toHaveProperty('currency','egp');
      for (const mismatch of [
        { suffix: '_underpaid', amount: amount - 1, currency: 'egp' },
        { suffix: '_wrong_currency', amount, currency: 'usd' },
      ]) {
        const providerEvent = event + mismatch.suffix;
        expect((await request.post(hook,signedPayment(providerEvent,mismatch.amount,mismatch.currency))).status()).toBe(200);
        expect(await database.platformBillingEvent.findFirst({ where: { providerEvent } })).toMatchObject({
          decision: 'amountMismatch',amountMinor: mismatch.amount,currency: mismatch.currency.toUpperCase(),
        });
        expect(await database.platformBillingInvoice.findUnique({ where: { id: invoice } })).toMatchObject({ status: 'open',paidAt: null });
        expect(await database.platformBillingCheckout.findUnique({ where: { id: attempt.id } })).toMatchObject({ status: 'open' });
        expect(await subscription()).toEqual(beforePayment);
      }
      const signed = signedPayment(event,amount);
      expect((await request.post(hook,{ ...signed,headers: { ...signed.headers,'Stripe-Signature': 'invalid' } })).status()).toBe(403);
      expect((await Promise.all([request.post(hook,signed),request.post(hook,signed)])).map((item) => item.status())).toEqual([200,200]);
      expect(await database.platformBillingEvent.count({ where: { providerEvent: event } })).toBe(1);
    };
    await applyPayment(invoiceId,720000,'evt_paid_' + suffix);
    expect(await subscription()).toMatchObject({ status: 'active',price: { id: annual.id },nextPrice: null });
    expect(await database.platformBillingInvoice.findUnique({ where: { id: invoiceId } })).toMatchObject({ status: 'paid' });
    const settlement = await database.platformBillingEvent.findFirstOrThrow({ where: { providerEvent: 'evt_paid_' + suffix } });
    const paidBeforeRefund = await database.platformBillingInvoice.findUniqueOrThrow({ where: { id: invoiceId } });
    const subscriptionBeforeRefund = await subscription();
    const refundReference = 're_billing' + suffix;
    const formRefundReference = 're_form' + suffix;
    const refundAmount = 120000;
    const refundFixture = { id: refundReference,amount: refundAmount,currency: 'egp',
      payment_intent: settlement.providerTransaction,status: 'succeeded' };
    const refundsReady = reply();
    child.send({ refunds: [refundFixture,
      { ...refundFixture,id: formRefundReference,amount: 2500 },
      { ...refundFixture,id: 're_pending' + suffix,status: 'pending' },
      { ...refundFixture,id: 're_wrong' + suffix,payment_intent: 'pi_wrong' },
      { ...refundFixture,id: 're_excess' + suffix,amount: 700000 },
    ] });
    expect(await refundsReady).toBe('refunds-ready');
    const refundUrl = origin + '/api/v1/platform/billing/events/' + settlement.id + '/refunds';
    const recordRefund = (reference: string, amountMinor = refundAmount) => request.post(refundUrl,{ headers: adminHeaders,
      data: { reference,amountMinor } });
    expect((await recordRefund('re_pending' + suffix)).status()).toBe(409);
    expect((await recordRefund('re_wrong' + suffix)).status()).toBe(502);
    const recordedRefunds = await Promise.all([recordRefund(refundReference),recordRefund(refundReference)]);
    expect(recordedRefunds.map((response) => response.status())).toEqual([201,201]);
    const [recordedRefund,replayedRefund] = await Promise.all(recordedRefunds.map((response) => response.json()));
    expect(replayedRefund.id).toBe(recordedRefund.id);
    expect(recordedRefund).toMatchObject({ decision: 'refundRecorded',amountMinor: refundAmount,currency: 'EGP',
      providerTransaction: settlement.providerTransaction });
    expect((await recordRefund('re_excess' + suffix,700000)).status()).toBe(409);
    const initiationPath = '/api/v1/platform/billing/events/' + settlement.id + '/refund-requests';
    const initiation = { idempotencyKey: randomUUID(),amountMinor: 10000 };
    const requestRefund = (data: typeof initiation) => request.post(origin + initiationPath,{ headers: adminHeaders,data });
    expect((await request.post(apiOrigin + initiationPath,{ headers: adminHeaders,data: initiation })).status()).toBe(503);
    const requestedRefund = await requestRefund(initiation);
    expect(requestedRefund.status(),await requestedRefund.text()).toBe(201);
    expect(await requestedRefund.json()).toMatchObject({ status: 'pending',amountMinor: 10000 });
    expect((await requestRefund({ ...initiation,amountMinor: 20000 })).status()).toBe(409);
    expect((await requestRefund({ idempotencyKey: randomUUID(),amountMinor: 595000 })).status()).toBe(409);
    const completedRefund = await requestRefund(initiation);
    expect(completedRefund.status(),await completedRefund.text()).toBe(201);
    const initiated = await completedRefund.json();
    expect(initiated).toMatchObject({ id: initiation.idempotencyKey,status: 'succeeded',amountMinor: 10000 });
    expect(await (await requestRefund(initiation)).json()).toEqual(initiated);
    expect(await database.platformBillingEvent.count({ where: { providerEvent: 'refund:' + initiated.providerRefund } })).toBe(1);
    expect(await database.platformAudit.count({ where: { action: 'billing.refund.requested',subject: initiated.id } })).toBe(1);
    const providerState = reply();child.send('state');
    expect(await providerState).toMatchObject({ providerRefunds: 1 });
    expect(await database.platformAudit.count({ where: { action: 'billing.refund.recorded',subject: recordedRefund.id } })).toBe(1);
    expect(await database.platformBillingInvoice.findUniqueOrThrow({ where: { id: invoiceId } })).toEqual(paidBeforeRefund);
    expect(await subscription()).toEqual(subscriptionBeforeRefund);
    expect((await request.get(employeePath)).status()).toBe(200);
    const overLimit = await request.post(company + '/branches',{ headers: companyHeaders,data: { name: 'Third branch',code: 'THIRD' } });
    expect(overLimit.status()).toBe(409);
    const downgraded = await request.get(platform + '?q=' + encodeURIComponent(tenantName));
    expect(downgraded.status()).toBe(200);
    expect((await downgraded.json()).tenants).toEqual([expect.objectContaining({ id: tenantId,planId: lowerPlan.id,
      usage: { companies: 1,branches: 2,members: 1 } })]);
    const expectPaidHistory = async () => {
      const history = await request.get(billing + '/' + tenantId + '/invoices');
      expect(history.status()).toBe(200);
      expect((await history.json()).rows).toEqual(expect.arrayContaining([
        expect.objectContaining({ id: invoiceId,status: 'paid',amountMinor: 720000 }),
      ]));
    };
    const expectedSnapshot = { tenantId,tenantName,companies: [{
      company: { id: selection.companyId,tenantId,code: 'TRIAL',baseCurrency: 'EGP', ...tradingProfile },
      branches: [{ code: 'MAIN',addressCity: null },{ id: branch.id,code: 'NORTH', ...branchAddress }],
    }] };
    const expectOrganizationExport = async () => {
      const exported = await request.get(billing + '/' + tenantId + '/organization-export');
      expect(exported.status()).toBe(200);
      expect(await exported.json()).toMatchObject(expectedSnapshot);
      expect((await request.get(company + '/export')).status()).toBe(404);
    };

    const earlier = new Date(Date.now() - 3 * 86400000);
    await database.platformSubscription.update({ where: { tenantId },data: { serviceUntil: earlier,graceUntil: earlier } });
    expect((await (await request.get(workspace)).json()).selection).toBeNull();
    expect((await subscription()).tenantId).toBe(tenantId);
    await expectPaidHistory();
    await expectOrganizationExport();
    const workerUrl = process.env.ERP_PLATFORM_BILLING_DATABASE_URL;
    const billingWorker = workerUrl ? new PrismaClient({ datasourceUrl: workerUrl }) : database;
    try {
      await Promise.all([runPlatformBillingCycle(billingWorker),runPlatformBillingCycle(billingWorker)]);
    } finally {
      if (workerUrl) await billingWorker.$disconnect();
    }
    const [renewal,...duplicates] = await database.platformBillingInvoice.findMany({ where: { tenantId,status: 'open' } });
    expect(renewal.amountMinor).toBe(720000);
    expect(duplicates).toHaveLength(0);
    expect(await subscription()).toMatchObject({ status: 'pastDue' });
    await applyPayment(renewal.id,720000,'evt_renewed_' + suffix);
    expect((await (await request.get(workspace)).json()).selection.tenantId).toBe(tenantId);
    const setStatus = (status: 'active' | 'suspended') => request.patch(platform + '/tenants/' + tenantId + '/status',{
      headers: adminHeaders,data: { status },
    });
    expect((await setStatus('suspended')).status()).toBe(200);
    expect((await request.get(employeePath)).status()).toBe(404);
    expect((await request.get(analytics)).status()).toBe(404);
    await expectPaidHistory();
    await expectOrganizationExport();
    await loginPage(page,'company',email);
    await page.goto(browserOrigin.company + '/billing');
    const language = page.getByRole('button',{ name: 'تبديل اللغة' });
    if (await language.isVisible()) await language.click();
    const downloadEvent = page.waitForEvent('download');
    await page.getByRole('button',{ name: 'Download company and branch details',exact: true }).click();
    const download = await downloadEvent;
    expect(download.suggestedFilename()).toBe('organization-' + tenantId + '.json');
    expect(JSON.parse(await readFile(await download.path(),'utf8'))).toMatchObject(expectedSnapshot);
    const paidInvoice = await database.platformBillingInvoice.findUniqueOrThrow({ where: { id: invoiceId } });
    const paymentEvent = page.waitForEvent('download');
    await page.getByRole('row').filter({ hasText: paidInvoice.number })
      .getByRole('button', { name: 'Download payment record', exact: true }).click();
    const paymentDownload = await paymentEvent;
    expect(paymentDownload.suggestedFilename()).toBe(paidInvoice.number + '-payment-record.json');
    expect(JSON.parse(await readFile(await paymentDownload.path(), 'utf8'))).toEqual({
      formatVersion: 1, purpose: 'subscription-payment-record', number: paidInvoice.number,
      periodStart: paidInvoice.periodStart.toISOString(), periodEnd: paidInvoice.periodEnd.toISOString(),
      currency: paidInvoice.currency, amountMinor: paidInvoice.amountMinor, status: 'paid',
      paidAt: paidInvoice.paidAt?.toISOString(),
    });
    expect((await setStatus('active')).status()).toBe(200);
    expect((await request.get(employeePath)).status()).toBe(200);
    expect((await request.get(analytics)).status()).toBe(200);
    expect((await request.patch(billing + '/' + tenantId + '/subscription',{ headers: companyHeaders,data: { action: 'cancel' } })).status()).toBe(200);
    expect(await subscription()).toMatchObject({ cancelAtEnd: true,status: 'active' });
    expect((await request.patch(billing + '/' + tenantId + '/subscription',{ headers: companyHeaders,data: { action: 'resume' } })).status()).toBe(200);
    expect(await subscription()).toMatchObject({ cancelAtEnd: false });

    const otherEnrollment = await request.post(workspace + '/onboarding',{ headers: companyHeaders,data: {
      ...enrollmentBody, idempotencyKey: randomUUID(), tenantName: 'Other customer ' + suffix,
    } });
    expect(otherEnrollment.status(),await otherEnrollment.text()).toBe(201);
    const { tenantId: otherTenantId } = await otherEnrollment.json();
    const otherSubscription = await database.platformSubscription.findUniqueOrThrow({ where: { tenantId: otherTenantId } });
    await page.reload();
    const billingOrganization = page.getByRole('combobox',{ name: 'Organization',exact: true });
    await billingOrganization.selectOption(tenantId);
    await expect(page.getByRole('table',{ name: 'Subscription invoices' })).toContainText('7200.00 EGP');
    await expect(page.getByRole('table',{ name: 'Subscription invoices' })).toContainText('Paid');
    await database.platformBillingInvoice.createMany({ data: Array.from({ length: 20 }, (_, index) => ({
      tenantId, subscriptionId: paidInvoice.subscriptionId, priceId: paidInvoice.priceId,
      number: 'HISTORY-' + suffix + '-' + index, status: 'voided' as const,
      periodStart: paidInvoice.periodStart, periodEnd: paidInvoice.periodEnd,
      amountMinor: paidInvoice.amountMinor, currency: paidInvoice.currency,
      createdAt: new Date(paidInvoice.createdAt.getTime() + (index + 1) * 1000),
    })) });
    const otherInvoice = 'OTHER-HISTORY-' + suffix;
    await database.platformBillingInvoice.create({ data: {
      tenantId: otherTenantId, subscriptionId: otherSubscription.id, priceId: otherSubscription.priceId,
      number: otherInvoice, status: 'voided', periodStart: paidInvoice.periodStart, periodEnd: paidInvoice.periodEnd,
      amountMinor: paidInvoice.amountMinor, currency: paidInvoice.currency,
    } });
    await page.reload();
    await billingOrganization.selectOption(tenantId);
    const invoiceTable = page.getByRole('table',{ name: 'Subscription invoices' });
    const invoicePages = page.getByRole('navigation',{ name: 'Subscription invoice pages' });
    await expect(invoiceTable).toContainText('HISTORY-' + suffix + '-19');
    await expect(invoiceTable).not.toContainText(paidInvoice.number);
    await expect(invoicePages.getByRole('button',{ name: 'Previous' })).toBeDisabled();
    await invoicePages.getByRole('button',{ name: 'Next' }).click();
    await expect(invoiceTable.getByRole('row').filter({ hasText: paidInvoice.number })
      .getByRole('button',{ name: 'Download payment record' })).toBeVisible();
    await expect(invoicePages.getByRole('button',{ name: 'Next' })).toBeDisabled();
    await invoicePages.getByRole('button',{ name: 'Previous' }).click();
    await expect(invoiceTable).toContainText('HISTORY-' + suffix + '-19');
    await invoicePages.getByRole('button',{ name: 'Next' }).click();
    await expect(invoiceTable).toContainText(paidInvoice.number);
    await billingOrganization.selectOption(otherTenantId);
    await expect(invoiceTable).toContainText(otherInvoice);
    await expect(invoiceTable).not.toContainText(paidInvoice.number);
    await expect(invoicePages).toHaveCount(0);
    await billingOrganization.selectOption(tenantId);
    await expect(invoiceTable).toContainText('HISTORY-' + suffix + '-19');
    await expect(invoiceTable).not.toContainText(otherInvoice);
    await loginPage(page,'platform',operator);
    const switchLanguage = page.getByRole('button',{ name: 'تبديل اللغة' });
    if (await switchLanguage.isVisible()) await switchLanguage.click();
    await page.getByRole('link',{ name: 'Platform billing',exact: true }).click();
    await expect(page.getByRole('table',{ name: 'Organization subscriptions',exact: true })).toContainText(tenantName);
    await page.getByText('Platform billing events',{ exact: true }).click();
    const rejectedEvent = page.getByRole('listitem').filter({ hasText: 'evt_paid_' + suffix + '_underpaid' });
    await expect(rejectedEvent).toContainText('7199.99 EGP');
    await expect(rejectedEvent).toContainText('Live');
    await expect(rejectedEvent).toContainText('Amount or currency mismatch');
    const settledId = 'evt_paid_' + suffix;
    const settledEvent = page.getByRole('listitem').filter({ hasText: 'Subscription activated' }).filter({ hasText: 'Transaction reference pi_' + settledId });
    const settled = await database.platformBillingEvent.findFirstOrThrow({ where: { providerEvent: settledId } });
    await expect(settledEvent).toContainText('Checkout reference ' + settled.providerOrder);
    await expect(settledEvent).toContainText('Subscription activated');
    const refundEvent = page.getByRole('listitem').filter({ hasText: 'refund:' + refundReference });
    await expect(refundEvent).toContainText('Refund recorded');
    await page.route('**/platform-api/billing/events/' + settlement.id + '/refunds', async (route) => {
      const response = await page.request.post(refundUrl,{ headers: adminHeaders,data: route.request().postDataJSON() });
      await route.fulfill({ response });
    });
    await settledEvent.getByRole('button',{ name: 'Record provider refund' }).click();
    const refundForm = page.getByRole('form',{ name: 'Record provider refund' });
    await refundForm.getByLabel('Refund reference').fill(formRefundReference);
    await refundForm.getByLabel('Refund amount').fill('25.00');
    await refundForm.getByRole('button',{ name: 'Save' }).click();
    await expect(refundForm).toHaveCount(0);
    const formRefundEvent = page.getByRole('listitem').filter({ hasText: 'refund:' + formRefundReference });
    await expect(formRefundEvent).toContainText('25.00 EGP');
    await expect(formRefundEvent).toContainText('Refund recorded');
    await expect(settledEvent.getByRole('button',{ name: 'Request refund',exact: true })).toHaveCount(0);
    await page.route((url) => url.pathname === '/platform-api/billing',async (route) => {
      const query = new URL(route.request().url()).search;
      await route.fulfill({ response: await page.request.get(origin + '/api/v1/platform/billing' + query) });
    });
    await page.route('**/platform-api/billing/events/' + settlement.id + '/refund-requests',async (route) => {
      const response = await page.request.post(origin + initiationPath,{ headers: adminHeaders,data: route.request().postDataJSON() });
      await route.fulfill({ response });
    });
    await page.reload();
    await page.getByText('Platform billing events',{ exact: true }).click();
    await settledEvent.getByRole('button',{ name: 'Request refund',exact: true }).click();
    const initiationForm = page.getByRole('form',{ name: 'Request refund',exact: true });
    await initiationForm.getByLabel('Refund amount').fill('15.00');
    await initiationForm.getByRole('button',{ name: 'Save' }).click();
    const pendingRequests = page.getByRole('region',{ name: 'Open refund requests' });
    await expect(pendingRequests).toContainText('15.00 EGP');
    await expect(pendingRequests).toContainText('Pending');
    const continuationReference = await pendingRequests.getByText(/^re_init[0-9a-f]+$/).innerText();
    await page.reload();
    await pendingRequests.getByRole('button',{ name: 'Continue refund' }).click();
    await expect(pendingRequests).toHaveCount(0);
    await page.getByText('Platform billing events',{ exact: true }).click();
    const continuedRefund = page.getByRole('listitem').filter({ hasText: 'refund:' + continuationReference });
    await expect(continuedRefund).toContainText('15.00 EGP');
    await expect(continuedRefund).toContainText('Refund recorded');
    await settledEvent.getByRole('button',{ name: 'Request refund',exact: true }).click();
    await initiationForm.getByLabel('Refund amount').fill('16.00');
    await initiationForm.getByRole('button',{ name: 'Save' }).click();
    await expect(pendingRequests).toContainText('16.00 EGP');
    const manualReference = await pendingRequests.getByText(/^re_init[0-9a-f]+$/).innerText();
    await pendingRequests.getByRole('button',{ name: 'Record provider refund',exact: true }).click();
    await expect(refundForm.getByLabel('Refund reference')).toHaveValue(manualReference);
    await refundForm.getByRole('button',{ name: 'Save' }).click();
    await expect(pendingRequests).toHaveCount(0);
    const linkedRefund = page.getByRole('listitem').filter({ hasText: 'refund:' + manualReference });
    await expect(linkedRefund).toContainText('16.00 EGP');
    await expect(linkedRefund).toContainText('Refund recorded');
    const couponCode = 'SAVE-' + suffix;
    await page.getByRole('button',{ name: 'Create subscription coupon' }).click();
    const couponForm = page.getByRole('form',{ name: 'Create subscription coupon' });
    await couponForm.getByLabel('Organization').selectOption(otherTenantId);
    await couponForm.getByLabel('Price').selectOption(monthly.id);
    await couponForm.getByLabel('Coupon code').fill(couponCode);
    await couponForm.getByLabel('Discount',{ exact: true }).fill('100.00');
    await couponForm.getByLabel('Expires at').fill(new Date(Date.now() + 2 * 86400000).toISOString().slice(0,16));
    await couponForm.getByRole('button',{ name: 'Save' }).click();
    await expect(couponForm).toHaveCount(0);
    const issueCoupon = (scope: string,code: string) => request.post(billing + '/' + scope + '/invoices',{ headers: companyHeaders,data: { code } });
    expect((await issueCoupon(tenantId,couponCode)).status()).toBe(404);
    const discounted = await Promise.all([issueCoupon(otherTenantId,couponCode.toLowerCase()),issueCoupon(otherTenantId,couponCode)]);
    expect(discounted.map((response) => response.status())).toEqual([201,201]);
    const [discountedInvoice,discountedReplay] = await Promise.all(discounted.map((response) => response.json()));
    expect(discountedReplay.id).toBe(discountedInvoice.id);
    expect(await database.platformBillingInvoice.findUniqueOrThrow({ where: { id: discountedInvoice.id } })).toMatchObject({
      couponCode,discountMinor: 10000,amountMinor: 59000,currency: 'EGP',
    });
    const discountedCheckout = await request.post(origin + '/api/v1/workspace/billing/' + otherTenantId + '/invoices/' + discountedInvoice.id + '/checkout',{
      headers: companyHeaders,data: { idempotencyKey: randomUUID() },
    });
    expect(discountedCheckout.status(),await discountedCheckout.text()).toBe(201);
    const discountedSession = reply();child.send('state');
    expect(await discountedSession).toMatchObject({ session: { amount_total: 59000,currency: 'egp' } });
    await page.goto(browserOrigin.company + '/billing');
    await billingOrganization.selectOption(otherTenantId);
    await page.getByLabel('Coupon code').fill(couponCode);
    const couponReplayResponse = page.waitForResponse((response) => response.request().method() === 'POST' &&
      new URL(response.url()).pathname.endsWith('/' + otherTenantId + '/invoices'));
    await page.getByRole('button',{ name: 'Prepare subscription invoice' }).click();
    const couponReplay = await couponReplayResponse;
    expect(couponReplay.status()).toBe(201);
    expect(await couponReplay.json()).toMatchObject({ id: discountedInvoice.id });
    const couponRow = page.getByRole('row').filter({ hasText: couponCode });
    await expect(couponRow).toContainText('590.00 EGP');
    await expect(couponRow).toContainText('100.00 EGP');
  } finally {
    if (child.connected) child.send('close');
    await exited;
  }
});
