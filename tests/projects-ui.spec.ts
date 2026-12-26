import { randomUUID } from 'node:crypto';
import { expect, request as clients, test, type APIResponse } from '@playwright/test';
import { openCapture } from '../apps/api/dist/auth/crypto.js';
import { apiOrigin, browserOrigin, database, loginPage, password, post, verifiedFixture } from './auth-fixtures';

test.afterAll(async () => database.$disconnect());

test('project planning applies dependencies and approved time and reconciles booked profitability', async ({ page, request }) => {
  const owner = await verifiedFixture(request, 'company');
  expect((await post(request, 'company', 'login', { email: owner, password })).status()).toBe(204);
  const headers = { Origin: browserOrigin.company };
  const root = apiOrigin + '/api/v1/workspace';
  const json = async (response: APIResponse, status: number) => {
    expect(response.status(), response.url() + ' ' + await response.text()).toBe(status);
    return response.json();
  };
  await json(await request.post(root + '/onboarding', { headers, data: {
    idempotencyKey: randomUUID(), tenantName: 'Project tenant',
    company: { name: 'Project company', code: 'PROJECT', baseCurrency: 'EGP', timeZone: 'Africa/Cairo', fiscalStartMonth: 1 },
    branch: { name: 'Installation branch', code: 'MAIN' },
  } }), 201);
  const { selection: { tenantId, companyId, branchId } } = await json(await request.get(root), 200);
  const tenant = root + '/tenants/' + tenantId;
  const company = tenant + '/companies/' + companyId;
  const create = async (path: string, data: object) => json(await request.post(company + path, { headers, data }), 201);
  const patch = async (path: string, data: object) => json(await request.patch(company + path, { headers, data }), 200);
  const get = (path: string) => request.get(company + path).then((response) => json(response, 200));
  const startsOn = '2026-01-01';
  const endsOn = '2026-01-31';
  const date = '2026-01-07';
  await create('/ledger/years', { name: '2026', start: startsOn });
  const { years: [{ periods: [period] }] } = await get('/ledger/setup');
  const center = await create('/ledger/cost-centers', { code: 'INSTALL', name: 'Installation' });
  const otherCenter = await create('/ledger/cost-centers', { code: 'OTHER', name: 'Other cost center' });
  const other = await create('/branches', { code: 'OTHER', name: 'Other branch' });
  const journal = await create('/ledger/journals', { code: 'PRJ', name: 'Project journal', type: 'general' });
  const cashJournal = await create('/ledger/journals', { code: 'CSH', name: 'Cash', type: 'cash' });
  const account = (code: string, name: string, type: string) => create('/ledger/accounts', { code, name, type, parentId: null, postable: true });
  const expenses = await account('5400', 'Project expenses', 'expense');
  const income = await account('4100', 'Project income', 'revenue');
  const receivable = await account('1200', 'Contract receivable', 'asset');
  const cash = await account('1100', 'Project cash', 'asset');
  const cashAccount = await create('/treasury/accounts', { code: 'PROJECT', name: 'Project cash', kind: 'cash', ledgerAccountId: cash.id, branchId });
  const method = await create('/treasury/methods', { code: 'CASH', name: 'Cash', kind: 'cash' });
  await create('/treasury/settlements', { date: startsOn, reference: 'Opening project funding', accountId: cashAccount.id,
    journalId: cashJournal.id, methodId: method.id, kind: 'receipt', offsetAccountId: income.id, amount: '500',
    idempotencyKey: randomUUID() });
  const department = await create('/hr/departments', { code: 'INSTALL', name: 'Installation' });
  const position = await create('/hr/positions', { code: 'TECH', name: 'Technician', departmentId: department.id });
  const employee = await create('/hr/employees', { branchId, positionId: position.id, code: 'TECH-1', name: 'Project technician', hiredOn: startsOn });
  const projectData = { name: 'January installation', startsOn, endsOn, customerId: null, description: 'January installation plan' };
  const project = await create('/projects/records', { ...projectData, code: 'INSTALL', branchId, costCenterId: center.id });
  const otherProject = await create('/projects/records', { ...projectData, name: 'Other project', code: 'OTHER', branchId: other.id, costCenterId: otherCenter.id });
  const path = '/projects/records/' + project.id;
  expect(await get(path + '/employees')).toMatchObject([{ id: employee.id }]);
  const resource = await create(path + '/resources', { code: 'LEAD', name: employee.name, kind: 'employee',
    employeeId: employee.id, role: 'Installation lead', hourlyCost: '100' });
  const designData = { name: 'Design', startsOn, endsOn: '2026-01-05', resourceId: resource.id, estimateMinutes: 300 };
  const installData = { name: 'Install', startsOn: '2026-01-05', endsOn: '2026-01-10', resourceId: resource.id, estimateMinutes: 600 };
  const design = await create(path + '/tasks', { code: 'DESIGN', ...designData });
  const install = await create(path + '/tasks', { code: 'INSTALL', ...installData });
  const inspectionData = { name: 'Inspection', startsOn: '2026-01-10', endsOn: '2026-01-10', estimateMinutes: 0 };
  const handoverData = { ...inspectionData, name: 'Handover' };
  const inspection = await create(path + '/tasks', { code: 'INSPECT', milestone: true, ...inspectionData });
  const handover = await create(path + '/tasks', { code: 'HANDOVER', milestone: true, ...handoverData });
  await create(path + '/dependencies', { fromId: design.id, toId: install.id });
  await create(path + '/dependencies', { fromId: install.id, toId: inspection.id });
  await create(path + '/dependencies', { fromId: inspection.id, toId: handover.id });
  expect((await request.post(company + path + '/dependencies', { headers, data: { fromId: handover.id, toId: inspection.id } })).status()).toBe(409);
  expect((await request.patch(company + path + '/tasks/' + install.id, { headers, data: { ...installData, progress: 50 } })).status()).toBe(409);
  await patch(path + '/tasks/' + design.id, { ...designData, progress: 100 });
  await patch(path + '/tasks/' + install.id, { ...installData, progress: 50 });
  const time = { date, taskId: install.id, resourceId: resource.id, minutes: 90, notes: 'Installation work', idempotencyKey: randomUUID() };
  const recorded = await create(path + '/timesheets', time);
  expect((await create(path + '/timesheets', time)).id).toBe(recorded.id);
  expect((await request.post(company + path + '/timesheets', { headers, data: { ...time, minutes: 1400, idempotencyKey: randomUUID() } })).status()).toBe(409);
  await patch(path + '/timesheets/' + recorded.id, { status: 'approved' });
  await create(path + '/budgets', { periodId: period.id, ledgerAccountId: expenses.id, amount: '500' });
  await create(path + '/budgets', { periodId: period.id, ledgerAccountId: income.id, amount: '1000' });
  const revenue = { mode: 'ledger', kind: 'revenue', accountId: income.id, offsetAccountId: receivable.id, date,
    reference: 'Installation revenue', amount: '1000', journalId: journal.id, idempotencyKey: randomUUID() };
  const revenueEvent = await create(path + '/finance', revenue);
  expect((await create(path + '/finance', revenue)).id).toBe(revenueEvent.id);
  expect(await database.ledgerLine.findFirst({ where: { entryId: revenueEvent.ledgerEntryId, accountId: income.id } }).then((line) => line?.costCenterId)).toBe(center.id);
  const cashCost = { mode: 'treasury', kind: 'expense', accountId: expenses.id, treasuryAccountId: cashAccount.id, methodId: method.id,
    date, reference: 'Site expense', amount: '250', journalId: cashJournal.id, idempotencyKey: randomUUID() };
  const expenseEvent = await create(path + '/finance', cashCost);
  const report = () => get(path + '/profitability?from=' + startsOn + '&to=' + endsOn);
  expect(await report()).toMatchObject({ revenue: '1000.0000', expense: '250.0000', profit: '750.0000',
    plannedRevenue: '1000.0000', plannedExpense: '500.0000', approvedMinutes: 90, approvedTimeCost: '150.0000' });

  await loginPage(page, 'company', owner);
  await page.getByRole('button', { name: 'تبديل اللغة' }).click();
  await page.getByRole('link', { name: 'Projects', exact: true }).click();
  await page.getByRole('button', { name: projectData.name, exact: true }).click();
  const workspace = page.getByRole('region', { name: 'Project details' });
  await expect(workspace.getByText('67%', { exact: true })).toBeVisible();
  await expect(workspace.getByRole('table', { name: 'Project schedule' }).getByText('Handover', { exact: false })).toBeVisible();
  await workspace.getByRole('button', { name: 'Resources and time' }).click();
  await expect(workspace.getByRole('table', { name: 'Timesheets' }).getByText('Approved', { exact: true })).toBeVisible();
  await workspace.getByRole('button', { name: 'Finances', exact: true }).click();
  await expect(workspace.getByText('750.0000 EGP', { exact: true })).toBeVisible();
  await expect(workspace.getByRole('table', { name: 'Project postings' }).getByText(/Site expense/)).toBeVisible();

  const operator = await clients.newContext();
  try {
    const email = await verifiedFixture(operator, 'company');
    expect((await post(operator, 'company', 'login', { email, password })).status()).toBe(204);
    const { roles } = await json(await request.get(tenant + '/team'), 200);
    const invitation = await json(await request.post(tenant + '/invitations', { headers, data: { email, branchId, companyId,
      roleId: roles.find((role: { code: string }) => role.code === 'project-operator').id } }), 201);
    const invite = await database.orgInvitation.findUniqueOrThrow({ where: { id: invitation.id } });
    await json(await operator.post(root + '/accept-invitation', { headers,
      data: { token: openCapture(process.env.AUTH_SECRET!, invite.hash, invite.capture) } }), 200);
    expect((await operator.get(company + '/projects/records/' + otherProject.id)).status()).toBe(404);
    expect((await operator.get(company + path)).status()).toBe(200);
    expect((await operator.post(company + path + '/finance', { headers, data: { ...cashCost, idempotencyKey: randomUUID() } })).status()).toBe(404);
  } finally {
    await operator.dispose();
  }

  await create('/treasury/settlements/' + expenseEvent.settlementId + '/reverse', { date, reference: 'Reversed site expense', idempotencyKey: randomUUID() });
  expect(await report()).toMatchObject({ expense: '0.0000', profit: '1000.0000' });
  await create('/ledger/entries/' + revenueEvent.ledgerEntryId + '/reverse', { date, idempotencyKey: randomUUID() });
  expect(await report()).toMatchObject({ revenue: '0.0000', profit: '0.0000' });
  expect((await request.patch(company + path, { headers, data: { ...projectData, status: 'completed' } })).status()).toBe(409);
  await patch(path + '/tasks/' + install.id, { ...installData, progress: 100 });
  await patch(path + '/tasks/' + inspection.id, { ...inspectionData, progress: 100 });
  await patch(path + '/tasks/' + handover.id, { ...handoverData, progress: 100 });
  expect(await patch(path, { ...projectData, status: 'completed' })).toMatchObject({ status: 'completed' });
  expect((await get(path)).progress).toBe(100);
});
