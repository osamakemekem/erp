import { randomUUID } from 'node:crypto';
import { expect, request as clients, test } from '@playwright/test';
import { openCapture } from '../apps/api/dist/auth/crypto.js';
import { apiOrigin, browserOrigin, database, loginPage, password, post, verifiedFixture } from './auth-fixtures';

test.afterAll(async () => database.$disconnect());

test('CRM carries an assigned opportunity through quotation and sales order conversion', async ({ page, request }) => {
  const email = await verifiedFixture(request, 'company');
  expect((await post(request, 'company', 'login', { email, password })).status()).toBe(204);
  const headers = { Origin: browserOrigin.company };
  const root = apiOrigin + '/api/v1/workspace';
  expect((await request.post(root + '/onboarding', { headers, data: { idempotencyKey: randomUUID(), tenantName: 'CRM tenant',
    company: { name: 'Prospecting company', code: 'PIPE', baseCurrency: 'EGP', timeZone: 'Africa/Cairo', fiscalStartMonth: 1 },
    branch: { name: 'Main', code: 'MAIN' },
  } })).status()).toBe(201);
  const { selection: { tenantId, companyId, branchId } } = await (await request.get(root)).json();
  const tenant = root + '/tenants/' + tenantId;
  const company = tenant + '/companies/' + companyId;
  const crm = company + '/crm';
  const write = async (path: string, data: object, method: 'post' | 'patch' = 'post') => {
    const result = await request[method](company + path, { headers, data });
    expect(result.status(), path).toBe(method === 'post' ? 201 : 200);
    return result.json();
  };

  await loginPage(page, 'company', email);
  await page.getByRole('button', { name: 'تبديل اللغة' }).click();
  await page.getByRole('link', { name: 'CRM', exact: true }).click();
  await page.getByRole('button', { name: 'CRM setup', exact: true }).click();
  async function definition(label: string, code: string, name: string) {
    const form = page.getByRole('form', { name: label, exact: true });
    await form.getByLabel('Code', { exact: true }).fill(code);
    await form.getByLabel('Name', { exact: true }).fill(name);
    await form.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(page.getByRole('listitem').filter({ hasText: name })).toBeVisible();
  }
  await definition('Lead sources', 'EXPO', 'Trade exhibition');
  await definition('Segments', 'RETAIL', 'Retail customers');
  await definition('Pipelines', 'LOCAL', 'Local deals');
  const stageForm = page.getByRole('form', { name: 'New stage' });
  await stageForm.getByLabel('Name', { exact: true }).fill('Proposal');
  await stageForm.getByLabel('Position').fill('1');
  await stageForm.getByLabel('Probability').fill('75');
  await stageForm.getByRole('button', { name: 'Add stage' }).click();
  await expect(page.getByRole('listitem').filter({ hasText: 'Proposal' })).toBeVisible();
  const setup = await (await request.get(crm + '/setup')).json();
  const pipeline = setup.pipelines[0];
  const won = await write('/crm/pipelines/' + pipeline.id + '/stages', { name: 'Won deal', position: 2, probability: '100', outcome: 'won' });

  await page.getByRole('button', { name: 'Leads', exact: true }).click();
  await page.getByRole('button', { name: 'New lead', exact: true }).click();
  const leadForm = page.getByRole('form', { name: 'New lead' });
  await leadForm.getByLabel('Name', { exact: true }).fill('Karim Lead');
  await leadForm.getByLabel('Organization name').fill('Prospect Retail');
  await leadForm.getByLabel('Email', { exact: true }).fill('prospect@example.invalid');
  await leadForm.getByRole('combobox', { name: 'Lead source' }).selectOption(setup.sources[0].id);
  await leadForm.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByRole('button', { name: 'Karim Lead', exact: true }).click();
  const detail = page.getByRole('region', { name: 'CRM record details' });
  await detail.getByRole('checkbox', { name: 'Retail customers' }).click();
  await expect(detail.getByRole('checkbox', { name: 'Retail customers' })).toBeChecked();
  await expect(page.getByRole('cell', { name: 'Retail customers' })).toBeVisible();
  await detail.getByRole('combobox', { name: 'Lead status' }).selectOption('qualified');
  await detail.getByRole('button', { name: 'Save lead status' }).click();
  await detail.getByRole('button', { name: 'Convert to customer' }).click();
  await expect(detail.getByText('Linked to a customer', { exact: true })).toBeVisible();
  const lead = (await (await request.get(crm + '/leads')).json()).rows[0];
  expect(lead).toMatchObject({ status: 'converted', contactId: expect.any(String) });

  const duplicate = await write('/crm/leads', { branchId, name: 'Second exhibition visit', email: 'PROSPECT@example.invalid' });
  await write('/crm/leads/' + duplicate.id, { status: 'qualified' }, 'patch');
  const converted = await Promise.all([1, 2].map(() => write('/crm/leads/' + duplicate.id + '/convert', {})));
  expect(converted.map((result) => result.contactId)).toEqual([lead.contactId, lead.contactId]);
  expect(await database.tradeContact.count({ where: { tenantId, companyId, email: { equals: 'prospect@example.invalid', mode: 'insensitive' } } })).toBe(1);

  await detail.getByRole('button', { name: 'Create opportunity from lead' }).click();
  const opportunity = page.getByRole('form', { name: 'New opportunity' });
  await opportunity.getByLabel('Opportunity title').fill('Retail rollout');
  await opportunity.getByRole('combobox', { name: 'Pipeline', exact: true }).selectOption(pipeline.id);
  await opportunity.getByRole('combobox', { name: 'Stage', exact: true }).selectOption(pipeline.stages[0].id);
  await opportunity.getByLabel('Expected value').fill('2000');
  await opportunity.getByLabel('Expected close').fill('2026-12-30');
  await opportunity.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByRole('button', { name: 'Opportunities', exact: true }).click();
  await page.getByRole('button', { name: 'Retail rollout' }).click();
  const item = (await (await request.get(crm + '/opportunities')).json()).rows[0];
  const meeting = await write('/crm/activities', { branchId, opportunityId: item.id, kind: 'meeting', subject: 'Proposal meeting',
    dueAt: '2026-12-20T08:00:00Z', remindAt: '2026-01-20T08:00:00Z' });
  await write('/crm/activities', { branchId, opportunityId: item.id, kind: 'call', subject: 'Scope call' });
  await write('/crm/activities', { branchId, leadId: lead.id, kind: 'note', subject: 'Exhibition note', body: 'Met the purchasing director.' });
  await page.getByRole('button', { name: 'New activity' }).click();
  const task = page.getByRole('form', { name: 'New activity' });
  await task.getByLabel('Subject').fill('Confirm requirements');
  await task.getByLabel('Due at').fill('2026-12-21T15:00');
  await task.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(detail.getByRole('cell', { name: 'Confirm requirements' })).toBeVisible();
  await page.getByRole('button', { name: 'Reminders', exact: true }).click();
  const reminder = page.getByRole('row').filter({ hasText: 'Proposal meeting' });
  await reminder.getByRole('button', { name: 'Complete activity' }).click();
  await expect(reminder).toHaveCount(0);
  expect((await write('/crm/activities/' + meeting.id + '/complete', {}, 'patch')).completedAt).toBeTruthy();

  await page.getByRole('button', { name: 'Forecast', exact: true }).click();
  const forecast = page.getByRole('form', { name: 'Sales forecast' });
  await forecast.getByLabel('From date').fill('2026-12-01');
  await forecast.getByLabel('To date').fill('2026-12-31');
  await forecast.getByRole('button', { name: 'Run forecast' }).click();
  const pipelineStage = page.getByRole('region', { name: 'Pipeline stage breakdown' });
  await expect(pipelineStage.getByRole('row').filter({ hasText: 'Proposal' }).getByRole('cell'))
    .toHaveText(['Local deals', 'Proposal', 'Open', 'EGP', '1', '2000.0000', '1500.0000']);
  const stageForecast = crm + '/forecast/detail?from=2026-12-01&to=2026-12-31&branchId=' + branchId;

  const other = await clients.newContext();
  try {
    const representative = await verifiedFixture(other, 'company');
    expect((await post(other, 'company', 'login', { email: representative, password })).status()).toBe(204);
    expect((await other.get(crm + '/setup')).status()).toBe(404);
    const { roles } = await (await request.get(tenant + '/team')).json();
    const invited = await request.post(tenant + '/invitations', { headers, data: {
      email: representative, roleId: roles.find((role: { code: string }) => role.code === 'crm-representative').id, companyId, branchId,
    } });
    expect(invited.status()).toBe(201);
    const invitation = await database.orgInvitation.findUniqueOrThrow({ where: { id: (await invited.json()).id } });
    const token = openCapture(process.env.AUTH_SECRET!, invitation.hash, invitation.capture);
    expect((await other.post(root + '/accept-invitation', { headers, data: { token } })).status()).toBe(200);
    expect((await other.get(crm + '/opportunities/' + item.id)).status()).toBe(404);
    const unassignedForecast = await other.get(stageForecast);
    expect(unassignedForecast.status()).toBe(200);
    expect(await unassignedForecast.json()).toEqual({ monthly: [], stages: [] });
    const member = (await (await request.get(crm + '/members?branchId=' + branchId)).json()).find((member: { email: string }) => member.email === representative);
    await write('/crm/opportunities/' + item.id, { assignedToId: member.id }, 'patch');
    expect((await other.get(crm + '/opportunities/' + item.id)).status()).toBe(200);
    expect((await other.get(company + '/sales/setup')).status()).toBe(404);
    const category = await write('/master/categories', { code: 'CONSULT', name: 'Consulting' });
    const unit = await write('/master/units', { code: 'EA', name: 'Each', precision: 0 });
    const product = await write('/master/products', { sku: 'CONSULT', name: 'Consulting package', categoryId: category.id, unitId: unit.id, kind: 'service' });
    expect((await (await other.get(crm + '/options/products?branchId=' + branchId + '&search=CONSULT')).json())[0].id).toBe(product.id);
    const quote = { idempotencyKey: randomUUID(), date: '2026-12-13', validThrough: '2026-12-31',
      lines: [{ productId: product.id, unitId: unit.id, quantity: '2', unitPrice: '900' }] };
    const route = crm + '/opportunities/' + item.id + '/quote';
    const created = await other.post(route, { headers, data: quote });
    expect(created.status()).toBe(201);
    const quotation = await created.json();
    expect((await (await other.post(route, { headers, data: quote })).json()).id).toBe(quotation.id);
    expect((await other.post(route, { headers, data: { ...quote, idempotencyKey: randomUUID() } })).status()).toBe(409);
    expect((await (await request.get(company + '/sales/documents/' + quotation.id)).json()).row.customerId).toBe(lead.contactId);
    const sales = company + '/sales/documents';
    const proposedOrder = { kind: 'order', quoteId: quotation.id, date: quote.date, idempotencyKey: randomUUID() };
    expect((await other.post(sales, { headers, data: proposedOrder })).status()).toBe(404);
    await page.getByRole('link', { name: 'Sales', exact: true }).click();
    await page.getByRole('button', { name: quotation.number, exact: true }).click();
    const salesDetail = page.getByRole('region', { name: 'Sales document details' });
    await salesDetail.getByRole('button', { name: 'Mark as sent' }).click();
    await salesDetail.getByRole('button', { name: 'Record customer acceptance' }).click();
    await salesDetail.getByRole('button', { name: 'Create order from quotation' }).click();
    await page.getByRole('form', { name: 'New sales order' }).getByRole('button', { name: 'Save document' }).click();
    await expect(salesDetail.getByRole('heading', { name: /SO-2026-.*Draft/ })).toBeVisible();
    await salesDetail.getByRole('button', { name: 'Submit order' }).click();
    await expect(salesDetail.getByRole('heading', { name: /SO-2026-.*Submitted/ })).toBeVisible();
    const orders = (await (await request.get(sales + '?kind=order')).json()).rows;
    expect(orders).toMatchObject([{ quoteId: quotation.id, customerId: lead.contactId, status: 'submitted' }]);
    expect((await request.post(sales, { headers, data: proposedOrder })).status()).toBe(409);
    expect((await other.get(sales + '/' + orders[0].id)).status()).toBe(404);
    const assigned = await other.get(crm + '/opportunities/' + item.id);
    expect(assigned.status()).toBe(200);
    expect(await assigned.json()).toMatchObject({ quote: { id: quotation.id, status: 'converted' } });

    await write('/crm/opportunities/' + item.id, { stageId: won.id }, 'patch');
    expect((await (await request.get(crm + '/forecast?from=2026-12-01&to=2026-12-31')).json())[0]).toMatchObject({
      month: '2026-12', currency: 'EGP', opportunities: 1, weighted: '0', won: '2000.0000',
    });
    const assignedForecast = await other.get(stageForecast);
    expect(assignedForecast.status()).toBe(200);
    expect(await assignedForecast.json()).toMatchObject({ monthly: [{ month: '2026-12', won: '2000.0000' }], stages: [
      { stageId: won.id, outcome: 'won', currency: 'EGP', opportunities: 1, expected: '2000.0000', weighted: '0' },
    ] });
    await page.getByRole('link', { name: 'CRM', exact: true }).click();
    await page.getByRole('button', { name: 'Opportunities', exact: true }).click();
    await page.getByRole('button', { name: 'Retail rollout' }).click();
    await expect(detail.getByText('Converted to order', { exact: false })).toBeVisible();
    await page.getByRole('button', { name: 'Forecast', exact: true }).click();
    await forecast.getByLabel('From date').fill('2026-12-01');
    await forecast.getByLabel('To date').fill('2026-12-31');
    await forecast.getByRole('button', { name: 'Run forecast' }).click();
    await expect(pipelineStage.getByRole('row').filter({ hasText: 'Won deal' }).getByRole('cell'))
      .toHaveText(['Local deals', 'Won deal', 'Won', 'EGP', '1', '2000.0000', '0']);
  } finally {
    await other.dispose();
  }
});
