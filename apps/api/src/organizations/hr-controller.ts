import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, Inject,
  NotFoundException, Param, Patch, Post, Query, Req, type RawBodyRequest } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import { authenticateHrDevice, hrDirectory, hrPayroll, OrganizationError } from '@erp/database';
import { authService, readCookie, validate, type AuthRuntime } from '../auth/controller.js';
import { importRows, importTemplate } from './csv-import.js';

const id = z.uuid();
const scope = z.object({ tenantId: id, companyId: id });
const name = (limit: number) => z.string().trim().min(1).max(limit);
const code = name(24).toUpperCase().regex(/^[A-Z0-9][A-Z0-9_-]{0,23}$/);
const label = { code, name: name(120) };
const money = z.string().regex(/^\d{1,15}(?:\.\d{1,4})?$/);
const positive = money.refine((value) => /[1-9]/.test(value));
const date = z.iso.date();
const month = z.string().regex(/^[1-9]\d{3}-(0[1-9]|1[0-2])$/);
const details = { name: name(160), positionId: id, email: z.email().max(254).nullable().default(null),
  phone: name(32).nullable().default(null) };
const dateAndKey = { date, idempotencyKey: id };
const payment = z.strictObject({ ...dateAndKey, accountId: id, methodId: id, journalId: id, reference: name(80) });
const attendance = z.strictObject({ date, status: z.enum(['present','absent','excused']),
  clockIn: z.iso.datetime({ offset: true }).nullable().default(null),
  clockOut: z.iso.datetime({ offset: true }).nullable().default(null), reference: name(120) });
const validClock = (input: z.infer<typeof attendance>) => input.status === 'present'
  ? Boolean(input.clockIn && input.clockOut) : input.clockIn === null && input.clockOut === null;
const signingKey = z.string().regex(/^[A-Za-z0-9_-]{43,128}$/);
const device = { name: name(120), active: z.boolean().default(true) };
const lookup = z.strictObject({ page: z.coerce.number().int().min(1).max(10_000).default(1), branchId: id.optional() });
const employeeColumns = ['code', 'name', 'branchCode', 'positionCode', 'hiredOn', 'email', 'phone'];
const employeeImport = z.strictObject({
  code, name: details.name, branchCode: name(20).toUpperCase().regex(/^[A-Z0-9][A-Z0-9_-]*$/),
  positionCode: code, hiredOn: date, email: details.email, phone: details.phone,
});

async function employeeImportRows(input: unknown, authorizeWorkbook: () => Promise<unknown>) {
  const rows = await importRows(input, employeeColumns, authorizeWorkbook);
  return rows.map((columns, index) => {
    const row = index + 2;
    if (columns.length !== employeeColumns.length) return { row, problems: ['columns'] };
    const [code, name, branchCode, positionCode, hiredOn, email, phone] = columns.map((value) => value.trim());
    const parsed = employeeImport.safeParse({ code, name, branchCode, positionCode, hiredOn, email: email || null, phone: phone || null });
    if (!parsed.success) return { row, problems: [...new Set(parsed.error.issues.map((issue) => String(issue.path[0])))] };
    return { row, employee: parsed.data };
  });
}

async function hrErrors<T>(task: () => Promise<T>) {
  try { return await task(); }
  catch (error) {
    if (error instanceof OrganizationError) {
      if (error.code === 'conflict') throw new ConflictException();
      throw new NotFoundException();
    }
    if (error instanceof Error && 'code' in error) {
      if (error.code === 'P2025') throw new NotFoundException();
      if (['P2002','P2003','P2004'].includes(String(error.code))) throw new ConflictException();
      if (error.code === 'P2010' && 'meta' in error && error.meta && typeof error.meta === 'object' && 'code' in error.meta) {
        if (['23505','23514','22003'].includes(String(error.meta.code))) throw new ConflictException();
        if (error.meta.code === '42501') throw new NotFoundException();
      }
    }
    if (error instanceof Error && /code: "(235(?:05|14)|22003)"/.test(error.message)) throw new ConflictException();
    throw error;
  }
}

@ApiTags('HR and payroll')
@Controller('workspace/tenants/:tenantId/companies/:companyId/hr')
export class HrController {
  constructor(@Inject(authService) private readonly auth: AuthRuntime) {}

  @Get('setup')
  setup(@Req() request: Request, @Param() params: unknown) {
    return this.run(request, params, ({ directory }) => directory.setup());
  }

  @Post('departments')
  department(@Req() request: Request, @Param() params: unknown, @Body() input: unknown) {
    return this.run(request, params, ({ directory }) => directory.addDepartment(validate(z.strictObject(label), input)));
  }

  @Post('positions')
  position(@Req() request: Request, @Param() params: unknown, @Body() input: unknown) {
    return this.run(request, params, ({ directory }) => directory.addPosition(validate(z.strictObject({ ...label, departmentId: id }), input)));
  }

  @Post('shifts')
  shift(@Req() request: Request, @Param() params: unknown, @Body() input: unknown) {
    const schema = z.strictObject({ ...label, startMinute: z.number().int().min(0).max(1439), durationMinutes: z.number().int().min(1).max(1440),
      unpaidBreakMinutes: z.number().int().min(0).default(0), weekdays: z.array(z.number().int().min(0).max(6)).min(1).max(7) })
      .refine((item) => item.unpaidBreakMinutes < item.durationMinutes && new Set(item.weekdays).size === item.weekdays.length);
    return this.run(request, params, ({ directory }) => directory.addShift(validate(schema, input)));
  }

  @Post('structures')
  structure(@Req() request: Request, @Param() params: unknown, @Body() input: unknown) {
    return this.run(request, params, ({ directory }) => directory.addStructure(validate(z.strictObject(label), input)));
  }

  @Post('structures/:id/components')
  component(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown, @Body() input: unknown) {
    const schema = z.strictObject({ ...label, kind: z.enum(['earning','deduction']), formula: z.enum(['fixed','percentage']),
      value: positive, accountId: id.nullable().default(null) });
    return this.run(request, params, ({ directory }) => directory.addComponent(validate(id, record), validate(schema, input)));
  }

  @Get('employees')
  employees(@Req() request: Request, @Param() params: unknown, @Query() input: unknown) {
    const { page, branchId } = validate(lookup, input);
    return this.run(request, params, ({ directory }) => directory.employees(page, branchId));
  }

  @Get('employees/import-template')
  employeeImportTemplate(@Req() request: Request, @Param() params: unknown, @Query('format') format: unknown) {
    return this.run(request, params, async ({ directory }) => {
      await directory.previewEmployeeImport([]);
      return importTemplate(employeeColumns, 'employees-template', format);
    });
  }

  @Post('employees/import-preview')
  @HttpCode(200)
  previewEmployees(@Req() request: Request, @Param() params: unknown, @Body() input: unknown) {
    return this.run(request, params, async ({ directory }) => {
      const rows = await employeeImportRows(input, () => directory.previewEmployeeImport([]));
      const states = await directory.previewEmployeeImport(rows.flatMap(({ employee }) => employee ? [employee] : []));
      let position = 0;
      const results = rows.map(({ row, employee, problems }) => employee
        ? { row, code: employee.code, name: employee.name, ...states[position++] }
        : { row, status: 'invalid', problems });
      return { rows: results, canImport: results.every(({ status }) => status === 'ready' || status === 'existing') };
    });
  }

  @Post('employees/import')
  importEmployees(@Req() request: Request, @Param() params: unknown, @Body() input: unknown) {
    return this.run(request, params, async ({ directory }) => {
      const rows = await employeeImportRows(input, () => directory.previewEmployeeImport([]));
      const employees = rows.map(({ employee }) => {
        if (!employee) throw new BadRequestException();
        return employee;
      });
      return directory.commitEmployeeImport(employees);
    });
  }

  @Get('employees/:id')
  employee(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown, @Query() input: unknown) {
    return this.run(request, params, ({ directory }) => directory.detail(validate(id, record), validate(z.strictObject({ month }), input).month));
  }

  @Post('employees')
  add(@Req() request: Request, @Param() params: unknown, @Body() input: unknown) {
    return this.run(request, params, ({ directory }) => directory.addEmployee(validate(z.strictObject({ ...details, branchId: id, code, hiredOn: date }), input)));
  }

  @Patch('employees/:id')
  amend(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown, @Body() input: unknown) {
    return this.run(request, params, ({ directory }) => directory.amendEmployee(validate(id, record),
      validate(z.strictObject({ ...details, endedOn: date.nullable().default(null) }), input)));
  }

  @Post('employees/:id/contracts')
  contract(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown, @Body() input: unknown) {
    const schema = z.strictObject({ shiftId: id, structureId: id, reference: name(96), startsOn: date, endsOn: date.nullable().default(null),
      monthlySalary: positive, overtimeHourly: money.default('0'), deductAbsence: z.boolean().default(false) });
    return this.run(request, params, ({ directory }) => directory.contract(validate(id, record), validate(schema, input)));
  }

  @Patch('employees/:id/contracts/:contractId/end')
  end(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown, @Param('contractId') contractId: unknown, @Body() input: unknown) {
    return this.run(request, params, ({ directory }) => directory.endContract(validate(id, record),
      validate(id, contractId), validate(z.strictObject({ endsOn: date }), input).endsOn));
  }

  @Post('employees/:id/documents')
  document(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown, @Body() input: unknown) {
    const schema = z.strictObject({ name: name(120), category: name(40), mimeType: z.enum(['application/pdf','image/png','image/jpeg']),
      contents: z.string().min(4).max(240_000).regex(/^[A-Za-z0-9+/]+={0,2}$/), expiresOn: date.nullable().default(null) });
    return this.run(request, params, ({ directory }) => directory.document(validate(id, record), validate(schema, input)));
  }

  @Get('employees/:id/documents/:fileId')
  file(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown, @Param('fileId') fileId: unknown) {
    return this.run(request, params, ({ directory }) => directory.documentFile(validate(id, record), validate(id, fileId)));
  }

  @Post('employees/:id/attendance')
  attendance(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown, @Body() input: unknown) {
    return this.run(request, params, ({ directory }) => directory.attendance(validate(id, record), validate(attendance.refine(validClock), input)));
  }

  @Patch('employees/:id/attendance/:attendanceId/overtime')
  overtime(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown, @Param('attendanceId') target: unknown, @Body() input: unknown) {
    return this.run(request, params, ({ directory }) => directory.overtime(validate(id, record), validate(id, target),
      validate(z.strictObject({ minutes: z.number().int().min(0).max(1440) }), input).minutes));
  }

  @Post('employees/:id/leaves')
  leave(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown, @Body() input: unknown) {
    const schema = z.strictObject({ startsOn: date, endsOn: date, kind: name(40), paid: z.boolean(), reference: name(120) })
      .refine((item) => item.endsOn >= item.startsOn);
    return this.run(request, params, ({ directory }) => directory.leave(validate(id, record), validate(schema, input)));
  }

  @Patch('employees/:id/leaves/:leaveId')
  decide(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown, @Param('leaveId') target: unknown, @Body() input: unknown) {
    return this.run(request, params, ({ directory }) => directory.decideLeave(validate(id, record), validate(id, target),
      validate(z.strictObject({ status: z.enum(['approved','rejected','cancelled']) }), input).status));
  }

  @Post('devices')
  device(@Req() request: Request, @Param() params: unknown, @Body() input: unknown) {
    return this.run(request, params, ({ directory }) => directory.device(validate(z.strictObject({ ...device, branchId: id, code,
      provider: name(32).toLowerCase().regex(/^[a-z0-9][a-z0-9-]*$/), signingKey }), input)));
  }

  @Patch('devices/:id')
  updateDevice(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown, @Body() input: unknown) {
    return this.run(request, params, ({ directory }) => directory.updateDevice(validate(id, record),
      validate(z.strictObject({ ...device, version: z.number().int().min(1).max(2_147_483_646), signingKey: signingKey.optional() }), input)));
  }

  @Post('employees/:id/loans')
  loan(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown, @Body() input: unknown) {
    return this.run(request, params, ({ payroll }) => payroll.loan(validate(id, record), validate(payment.extend({
      kind: z.enum(['loan','advance']), amount: positive, installment: positive, receivableAccountId: id,
    }), input)));
  }

  @Get('payroll')
  runs(@Req() request: Request, @Param() params: unknown, @Query() input: unknown) {
    const { page, branchId } = validate(lookup, input);
    return this.run(request, params, ({ payroll }) => payroll.list(page, branchId));
  }

  @Post('payroll')
  createRun(@Req() request: Request, @Param() params: unknown, @Body() input: unknown) {
    const schema = z.strictObject({ month, branchId: id, journalId: id, expenseAccountId: id, payableAccountId: id, reference: name(80), idempotencyKey: id });
    return this.run(request, params, ({ payroll }) => payroll.create(validate(schema, input)));
  }

  @Get('payroll/:id')
  runDetail(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown) {
    return this.run(request, params, ({ payroll }) => payroll.detail(validate(id, record)));
  }

  @Patch('payroll/:id/calculate')
  calculate(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown) {
    return this.run(request, params, ({ payroll }) => payroll.calculate(validate(id, record)));
  }

  @Patch('payroll/:id/approve')
  approve(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown, @Body() input: unknown) {
    return this.run(request, params, ({ payroll }) => payroll.approve(validate(id, record),
      validate(z.strictObject({ decision: z.enum(['approve','reopen']) }), input).decision));
  }

  @Patch('payroll/:id/post')
  post(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown, @Body() input: unknown) {
    return this.run(request, params, ({ payroll }) => payroll.post(validate(id, record), validate(z.strictObject(dateAndKey), input)));
  }

  @Patch('payroll/:id/pay')
  pay(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown, @Body() input: unknown) {
    return this.run(request, params, ({ payroll }) => payroll.pay(validate(id, record), validate(payment, input)));
  }

  @Get('payroll/:id/payslips/:payslipId')
  payslip(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown, @Param('payslipId') slip: unknown) {
    return this.run(request, params, ({ payroll }) => payroll.payslip(validate(id, record), validate(id, slip)));
  }

  private async run<T>(request: Request, params: unknown, operation: (services: {
    directory: ReturnType<typeof hrDirectory>; payroll: ReturnType<typeof hrPayroll>;
  }) => Promise<T>) {
    const origin = request.get('origin');
    if ((request.method !== 'GET' || origin) && origin !== this.auth.origins.company) throw new ForbiddenException();
    if (request.method !== 'GET' && !request.is('application/json')) throw new BadRequestException();
    const session = await this.auth.sessions.lookup('company', readCookie(request, 'company_access'));
    const context = validate(scope, params);
    return hrErrors(() => operation({
      directory: hrDirectory(this.auth.database, session.identityId, context, this.auth.secret),
      payroll: hrPayroll(this.auth.database, session.identityId, context),
    }));
  }
}

@ApiTags('Attendance devices')
@Controller('hr-attendance/:deviceId/deliveries')
export class HrAttendanceDeviceController {
  constructor(@Inject(authService) private readonly auth: AuthRuntime) {}

  @Post()
  @HttpCode(202)
  receive(@Req() request: RawBodyRequest<Request>, @Param('deviceId') target: unknown, @Body() input: unknown) {
    const rawBody = request.rawBody;
    if (!request.is('application/json') || !rawBody) throw new BadRequestException();
    return hrErrors(async () => {
      const deviceId = validate(id, target);
      const device = await authenticateHrDevice(this.auth.database, this.auth.secret, deviceId,
        request.get('x-erp-timestamp') ?? '', request.get('x-erp-signature') ?? '', rawBody);
      const schema = z.strictObject({ deliveryId: name(96), rows: z.array(attendance.extend({ employeeCode: code }).refine(validClock)).min(1).max(100) });
      return hrDirectory(this.auth.database, device.actorId, { tenantId: device.tenantId, companyId: device.companyId }, this.auth.secret)
        .deliver(deviceId, device.version, validate(schema, input));
    });
  }
}
