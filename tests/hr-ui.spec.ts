import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { expect, request as clients, test, type APIResponse } from '@playwright/test';
import { openCapture } from '../apps/api/dist/auth/crypto.js';
import { apiOrigin, browserOrigin, database, loginPage, password, post, verifiedFixture } from './auth-fixtures';
import { fillWorkbook } from './spreadsheet-fixture';

test.afterAll(async () => database.$disconnect());

test('approved payroll reconciles attendance, deductions and Treasury disbursements and displays a payslip', async ({ page, request }) => {
  const owner = await verifiedFixture(request, 'company');
  expect((await post(request, 'company', 'login', { email: owner, password })).status()).toBe(204);
  const headers = { Origin: browserOrigin.company };
  const root = apiOrigin + '/api/v1/workspace';
  const decoded = async (response: APIResponse, status: number) => {
    expect(response.status(), response.url() + ' ' + await response.text()).toBe(status);
    return response.json();
  };
  await decoded(await request.post(root + '/onboarding', { headers, data: {
    idempotencyKey: randomUUID(), tenantName: 'Payroll tenant',
    company: { name: 'Payroll company', code: 'PAYROLL', baseCurrency: 'EGP', timeZone: 'Africa/Cairo', fiscalStartMonth: 1 },
    branch: { name: 'Main branch', code: 'MAIN' },
  } }), 201);
  const { selection: { tenantId, companyId, branchId } } = await decoded(await request.get(root), 200);
  const tenant = root + '/tenants/' + tenantId;
  const company = tenant + '/companies/' + companyId;
  const create = async (path: string, data: object) => decoded(await request.post(company + path, { headers, data }), 201);
  const patch = async (path: string, data: object) => decoded(await request.patch(company + path, { headers, data }), 200);
  const get = async (path: string) => decoded(await request.get(company + path), 200);
  const date = '2026-01-01';
  await create('/ledger/years', { name: '2026', start: date });
  const account = (code: string, name: string, type: string) => create('/ledger/accounts', { code, name, type, parentId: null, postable: true });
  const salary = await account('5200', 'Salary expense', 'expense');
  const payable = await account('2200', 'Wages payable', 'liability');
  const withholding = await account('2300', 'Fixture withholdings', 'liability');
  const receivable = await account('1300', 'Employee receivables', 'asset');
  const cash = await account('1100', 'Payroll cash', 'asset');
  const funding = await account('4200', 'Test funding', 'revenue');
  const journal = await create('/ledger/journals', { code: 'PAY', name: 'Payroll', type: 'general' });
  const cashJournal = await create('/ledger/journals', { code: 'CSH', name: 'Cash', type: 'cash' });
  const cashAccount = await create('/treasury/accounts', { code: 'PAY', name: 'Payroll cash', kind: 'cash', ledgerAccountId: cash.id, branchId });
  const method = await create('/treasury/methods', { code: 'CASH', name: 'Cash', kind: 'cash' });
  const payment = (date: string, reference: string) => ({ date, reference, accountId: cashAccount.id, methodId: method.id,
    journalId: cashJournal.id, idempotencyKey: randomUUID() });
  await create('/treasury/settlements', { ...payment(date, 'Payroll fixture funds'), kind: 'receipt', amount: '5000', offsetAccountId: funding.id });
  const department = await create('/hr/departments', { code: 'OPS', name: 'Operations' });
  const position = await create('/hr/positions', { code: 'TECH', name: 'Technician', departmentId: department.id });
  const shift = await create('/hr/shifts', { code: 'MON', name: 'Monday shift', startMinute: 480,
    durationMinutes: 540, unpaidBreakMinutes: 60, weekdays: [1] });
  const structure = await create('/hr/structures', { code: 'STANDARD', name: 'Standard pay' });
  const component = '/hr/structures/' + structure.id + '/components';
  await create(component, { code: 'TRANSPORT', name: 'Transport allowance', kind: 'earning', formula: 'fixed', value: '100' });
  await create(component, { code: 'FIXTURE-TAX', name: 'Fixture deduction', kind: 'deduction', formula: 'percentage', value: '10', accountId: withholding.id });
  const employee = await create('/hr/employees', { branchId, positionId: position.id, code: 'TECH-1', name: 'Payroll technician', hiredOn: date });
  const path = '/hr/employees/' + employee.id;
  const agreement = { shiftId: shift.id, structureId: structure.id, reference: 'January employment',
    startsOn: date, monthlySalary: '3100', overtimeHourly: '25', deductAbsence: true };
  const contract = await create(path + '/contracts', agreement);
  expect((await request.post(company + path + '/contracts', { headers, data: { ...agreement, startsOn: '2026-01-10' } })).status()).toBe(409);
  const contents = Buffer.from('%PDF-1.4\n% local HR document fixture\n%%EOF\n').toString('base64');
  const document = await create(path + '/documents', { name: 'agreement.pdf', category: 'Contract', mimeType: 'application/pdf', contents });
  expect(document).not.toHaveProperty('content');
  expect((await get(path + '/documents/' + document.id)).content).toBe(contents);
  expect((await database.hrEmployeeDocument.findUniqueOrThrow({ where: { id: document.id } })).content).not.toContain(contents);

  const key = randomBytes(32).toString('base64url');
  const device = await create('/hr/devices', { code: 'CLOCK', name: 'Front desk clock', branchId, provider: 'fixture', signingKey: key });
  expect(device).not.toHaveProperty('credential');
  const signed = { deliveryId: 'device-batch-1', rows: [{ employeeCode: employee.code, date: '2026-01-05', status: 'present',
    clockIn: '2026-01-05T08:00:00+02:00', clockOut: '2026-01-05T19:00:00+02:00', reference: 'Imported device punches' }] };
  const deliver = (data: object, password: string) => {
    const timestamp = String(Math.floor(Date.now() / 1000));
    const raw = JSON.stringify(data);
    return request.post(apiOrigin + '/api/v1/hr-attendance/' + device.id + '/deliveries', { data: raw, headers: {
      'Content-Type': 'application/json', 'X-ERP-Timestamp': timestamp,
      'X-ERP-Signature': 'sha256=' + createHmac('sha256', password).update(timestamp + '.' + device.id + '.').update(raw).digest('hex'),
    } });
  };
  expect((await deliver(signed, randomBytes(32).toString('base64url'))).status()).toBe(404);
  const accepted = await decoded(await deliver(signed, key), 202);
  expect(accepted.accepted).toBe(1);
  expect(await decoded(await deliver(signed, key), 202)).toEqual(accepted);
  const payrollDay = (await get(path + '?month=2026-01')).attendance[0];
  expect(payrollDay).toMatchObject({ date: '2026-01-05T00:00:00.000Z', workedMinutes: 600, deviceId: device.id });
  for (const [day, paid] of [['2026-01-12', true], ['2026-01-26', false]] as const) {
    const leave = await create(path + '/leaves', { startsOn: day, endsOn: day, kind: paid ? 'Annual' : 'Unpaid', paid, reference: 'Leave request' });
    await patch(path + '/leaves/' + leave.id, { status: 'approved' });
  }
  await create(path + '/attendance', { date: '2026-01-19', status: 'absent', reference: 'Missed work day' });
  const loan = await create(path + '/loans', { ...payment('2026-01-03', 'Employee loan'), kind: 'loan', amount: '300',
    installment: '100', receivableAccountId: receivable.id });
  const advance = await create(path + '/loans', { ...payment('2026-01-04', 'Pay advance'), kind: 'advance', amount: '50',
    installment: '50', receivableAccountId: receivable.id });
  const draft = await create('/hr/payroll', { month: '2026-01', branchId, reference: 'January payroll',
    journalId: journal.id, expenseAccountId: salary.id, payableAccountId: payable.id, idempotencyKey: randomUUID() });
  const run = '/hr/payroll/' + draft.id;
  await patch(run + '/calculate', {});
  await patch(path + '/attendance/' + payrollDay.id + '/overtime', { minutes: 120 });
  expect((await request.patch(company + run + '/approve', { headers, data: { decision: 'approve' } })).status()).toBe(409);
  const calculated = await patch(run + '/calculate', {});
  expect(calculated.payslips[0]).toMatchObject({ base: '3100', gross: '3250', deductions: '2010', net: '1240',
    snapshot: { scheduledDays: 4, overtimeMinutes: 120, absenceDays: 1, paidLeaveDays: 1, unpaidLeaveDays: 1 } });
  await patch(run + '/approve', { decision: 'approve' });
  expect((await request.post(company + path + '/attendance', { headers, data: {
    date: '2026-01-19', status: 'excused', reference: 'Locked attendance attempt',
  } })).status()).toBe(409);
  expect((await request.patch(company + path + '/contracts/' + contract.id + '/end', { headers, data: { endsOn: '2026-01-29' } })).status()).toBe(409);
  const posting = { date: '2026-01-31', idempotencyKey: randomUUID() };
  const posted = await patch(run + '/post', posting);
  expect((await patch(run + '/post', posting)).payrollEntryId).toBe(posted.payrollEntryId);
  const lines = await database.ledgerLine.findMany({ where: { entryId: posted.payrollEntryId } });
  expect(lines.find((line) => line.accountId === salary.id)?.debit.toFixed(4)).toBe('1700.0000');
  expect(lines.find((line) => line.accountId === withholding.id)?.credit.toFixed(4)).toBe('310.0000');
  expect(lines.find((line) => line.accountId === receivable.id)?.credit.toFixed(4)).toBe('150.0000');
  expect(lines.find((line) => line.accountId === payable.id)?.credit.toFixed(4)).toBe('1240.0000');
  const disbursement = payment('2026-02-01', 'January wage disbursement');
  const paid = await patch(run + '/pay', disbursement);
  expect((await patch(run + '/pay', disbursement)).settlementId).toBe(paid.settlementId);
  const settlement = await database.treasurySettlement.findUniqueOrThrow({ where: { id: paid.settlementId } });
  expect(settlement).toMatchObject({ kind: 'payroll', offsetAccountId: payable.id });
  expect(settlement.amount.toFixed(4)).toBe('1240.0000');
  expect((await request.post(company + '/treasury/settlements/' + settlement.id + '/reverse', { headers,
    data: { date: '2026-02-01', reference: 'Attempts to reverse a payroll payment', idempotencyKey: randomUUID() },
  })).status()).toBe(409);
  expect((await database.hrLoan.findUniqueOrThrow({ where: { id: loan.id } })).remaining.toFixed(4)).toBe('200.0000');
  expect((await database.hrLoan.findUniqueOrThrow({ where: { id: advance.id } })).remaining.toFixed(4)).toBe('0.0000');
  const slip = await get(run + '/payslips/' + paid.payslips[0].id);
  expect(slip).toMatchObject({ slip: { employeeName: employee.name, net: '1240' }, period: { status: 'paid' } });

  await loginPage(page, 'company', owner);
  await page.getByRole('button', { name: 'تبديل اللغة' }).click();
  await page.getByRole('link', { name: 'HR and payroll', exact: true }).click();
  await page.getByRole('button', { name: 'Payroll technician' }).click();
  const person = page.getByRole('region', { name: 'Employee record' });
  await expect(person.getByRole('button', { name: 'agreement.pdf' })).toBeVisible();
  await person.getByLabel('Attendance and leave month').fill('2026-01');
  await expect(person.getByRole('table', { name: 'Attendance', exact: true }).getByText('Imported device punches')).toBeVisible();
  await page.getByRole('button', { name: 'Payroll', exact: true }).click();
  await page.getByRole('button', { name: 'January payroll' }).click();
  await page.getByRole('table', { name: 'Payslips', exact: true }).getByRole('button', { name: 'Payroll technician' }).click();
  const statement = page.getByRole('region', { name: 'Payslip', exact: true });
  await expect(statement.getByText('1240 EGP', { exact: true })).toBeVisible();
  await expect(statement.getByRole('button', { name: 'Print' })).toBeVisible();

  await page.getByRole('button', { name: 'Employees', exact: true }).click();
  await page.getByRole('button', { name: 'Import employees' }).click();
  const importer = page.getByRole('region', { name: 'Import employees' });
  const workbook = await request.get(company + '/hr/employees/import-template?format=xlsx');
  expect(workbook.status()).toBe(200);
  await importer.getByLabel('CSV or Excel file').setInputFiles({
    name: 'employees.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: await fillWorkbook(await workbook.body(), ['TECH-2', 'Imported technician', 'MAIN', 'TECH', new Date('2026-01-01'), null, null]),
  });
  await importer.getByRole('button', { name: 'Preview file' }).click();
  await expect(importer.getByText('Ready to import')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Imported technician' })).toHaveCount(0);
  await importer.getByRole('button', { name: 'Confirm import' }).click();
  await expect(importer.getByRole('status')).toHaveText('Added 1. Already present 0.');
  await expect(page.getByRole('button', { name: 'Imported technician' })).toBeVisible();

  const coordinator = await clients.newContext();
  try {
    const email = await verifiedFixture(coordinator, 'company');
    expect((await post(coordinator, 'company', 'login', { email, password })).status()).toBe(204);
    const { roles } = await decoded(await request.get(tenant + '/team'), 200);
    const invitation = await decoded(await request.post(tenant + '/invitations', { headers, data: { email, branchId, companyId,
      roleId: roles.find((role: { code: string }) => role.code === 'hr-coordinator').id } }), 201);
    const invite = await database.orgInvitation.findUniqueOrThrow({ where: { id: invitation.id } });
    await decoded(await coordinator.post(root + '/accept-invitation', { headers,
      data: { token: openCapture(process.env.AUTH_SECRET!, invite.hash, invite.capture) } }), 200);
    expect((await coordinator.get(company + '/hr/payroll')).status()).toBe(404);
    expect((await coordinator.get(company + '/hr/employees/import-template')).status()).toBe(404);
    expect((await coordinator.get(company + path + '/documents/' + document.id)).status()).toBe(404);
    const visible = await decoded(await coordinator.get(company + path + '?month=2026-01'), 200);
    expect(visible).toMatchObject({ creation: null, contracts: [], documents: [], loans: [], slips: [], attendance: expect.any(Array) });
  } finally {
    await coordinator.dispose();
  }
});
