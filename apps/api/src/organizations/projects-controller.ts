import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Inject,
  NotFoundException, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import { OrganizationError, projectStore } from '@erp/database';
import { authService, readCookie, validate, type AuthRuntime } from '../auth/controller.js';

const id = z.uuid();
const scope = z.object({ tenantId: id, companyId: id });
const name = (max: number) => z.string().trim().min(1).max(max);
const code = name(24).toUpperCase().regex(/^[A-Z0-9][A-Z0-9_-]{0,23}$/);
const date = z.iso.date();
const amount = z.string().regex(/^\d{1,16}(?:\.\d{1,4})?$/);
const positive = amount.refine((value) => /[1-9]/.test(value));
const ordered = (fields: { startsOn: string; endsOn: string }) => fields.startsOn <= fields.endsOn;
const settings = z.strictObject({ name: name(160), customerId: id.nullable().default(null),
  description: name(1000).nullable().default(null), startsOn: date, endsOn: date });
const resource = z.strictObject({ name: name(160), role: name(120), hourlyCost: amount, active: z.boolean().default(true) });
const plan = z.strictObject({ name: name(160), resourceId: id.nullable().default(null),
  startsOn: date, endsOn: date, estimateMinutes: z.number().int().min(0).max(10_000_000),
  progress: z.number().int().min(0).max(100).default(0), notes: name(1000).nullable().default(null) });
const finance = z.strictObject({ kind: z.enum(['expense','revenue']), date, reference: name(80), amount: positive,
  accountId: id, journalId: id, idempotencyKey: id });
const posting = z.discriminatedUnion('mode', [
  finance.extend({ mode: z.literal('ledger'), offsetAccountId: id }),
  finance.extend({ mode: z.literal('treasury'), treasuryAccountId: id, methodId: id }),
]);

@ApiTags('Projects')
@Controller('workspace/tenants/:tenantId/companies/:companyId/projects')
export class ProjectsController {
  constructor(@Inject(authService) private readonly auth: AuthRuntime) {}

  @Get('setup')
  setup(@Req() request: Request, @Param() params: unknown) {
    return this.run(request, params, (store) => store.setup());
  }

  @Get('records')
  list(@Req() request: Request, @Param() params: unknown, @Query() input: unknown) {
    const options = validate(z.strictObject({ page: z.coerce.number().int().min(1).max(10_000).default(1), branchId: id.optional() }), input);
    return this.run(request, params, (store) => store.list(options.page, options.branchId));
  }

  @Get('records/:id')
  detail(@Req() request: Request, @Param() params: unknown, @Param('id') item: unknown) {
    return this.run(request, params, (store) => store.detail(validate(id, item)));
  }

  @Get('records/:id/employees')
  employees(@Req() request: Request, @Param() params: unknown, @Param('id') item: unknown) {
    return this.run(request, params, (store) => store.employees(validate(id, item)));
  }

  @Get('records/:id/profitability')
  profitability(@Req() request: Request, @Param() params: unknown, @Param('id') item: unknown, @Query() input: unknown) {
    const range = validate(z.strictObject({ from: date, to: date }).refine(({ from,to }) => from <= to), input);
    return this.run(request, params, (store) => store.profitability(validate(id, item),range.from,range.to));
  }

  @Post('records')
  create(@Req() request: Request, @Param() params: unknown, @Body() input: unknown) {
    const schema = settings.extend({ code, branchId: id, costCenterId: id }).refine(ordered);
    return this.run(request, params, (store) => store.create(validate(schema, input)));
  }

  @Patch('records/:id')
  update(@Req() request: Request, @Param() params: unknown, @Param('id') item: unknown, @Body() input: unknown) {
    const schema = settings.extend({ status: z.enum(['active','onHold','completed']) }).refine(ordered);
    return this.run(request, params, (store) => store.update(validate(id, item),validate(schema, input)));
  }

  @Post('records/:id/resources')
  resource(@Req() request: Request, @Param() params: unknown, @Param('id') item: unknown, @Body() input: unknown) {
    const schema = resource.extend({ code, kind: z.enum(['employee','contractor','equipment']), employeeId: id.nullable().default(null) });
    return this.run(request, params, (store) => store.addResource(validate(id, item),validate(schema, input)));
  }

  @Patch('records/:id/resources/:resourceId')
  updateResource(@Req() request: Request, @Param() params: unknown, @Param('id') item: unknown, @Param('resourceId') member: unknown, @Body() input: unknown) {
    return this.run(request, params, (store) => store.updateResource(validate(id, item),validate(id, member),validate(resource, input)));
  }

  @Post('records/:id/tasks')
  task(@Req() request: Request, @Param() params: unknown, @Param('id') item: unknown, @Body() input: unknown) {
    return this.run(request, params, (store) => store.addTask(validate(id, item),
      validate(plan.extend({ code, milestone: z.boolean().default(false) }).refine(ordered), input)));
  }

  @Patch('records/:id/tasks/:taskId')
  updateTask(@Req() request: Request, @Param() params: unknown, @Param('id') item: unknown, @Param('taskId') task: unknown, @Body() input: unknown) {
    return this.run(request, params, (store) => store.updateTask(validate(id, item),validate(id, task),validate(plan.refine(ordered), input)));
  }

  @Post('records/:id/dependencies')
  dependency(@Req() request: Request, @Param() params: unknown, @Param('id') item: unknown, @Body() input: unknown) {
    return this.run(request, params, (store) => store.addDependency(validate(id, item),validate(z.strictObject({ fromId: id, toId: id }), input)));
  }

  @Patch('records/:id/dependencies/:dependencyId/remove')
  removeDependency(@Req() request: Request, @Param() params: unknown, @Param('id') item: unknown, @Param('dependencyId') edge: unknown) {
    return this.run(request, params, (store) => store.removeDependency(validate(id, item),validate(id, edge)));
  }

  @Post('records/:id/timesheets')
  timesheet(@Req() request: Request, @Param() params: unknown, @Param('id') item: unknown, @Body() input: unknown) {
    const schema = z.strictObject({ taskId: id, resourceId: id, date, minutes: z.number().int().min(1).max(1440),
      notes: name(500), idempotencyKey: id });
    return this.run(request, params, (store) => store.submitTime(validate(id, item),validate(schema, input)));
  }

  @Patch('records/:id/timesheets/:timeId')
  decide(@Req() request: Request, @Param() params: unknown, @Param('id') item: unknown, @Param('timeId') entry: unknown, @Body() input: unknown) {
    return this.run(request, params, (store) => store.decideTime(validate(id, item),validate(id, entry),
      validate(z.strictObject({ status: z.enum(['approved','rejected']) }), input).status));
  }

  @Post('records/:id/budgets')
  budget(@Req() request: Request, @Param() params: unknown, @Param('id') item: unknown, @Body() input: unknown) {
    return this.run(request, params, (store) => store.budget(validate(id, item),
      validate(z.strictObject({ periodId: id, ledgerAccountId: id, amount }), input)));
  }

  @Post('records/:id/finance')
  finance(@Req() request: Request, @Param() params: unknown, @Param('id') item: unknown, @Body() input: unknown) {
    return this.run(request, params, (store) => store.finance(validate(id, item),validate(posting, input)));
  }

  private async run<T>(request: Request, params: unknown, operation: (store: ReturnType<typeof projectStore>) => Promise<T>) {
    const origin = request.get('origin');
    if ((request.method !== 'GET' || origin) && origin !== this.auth.origins.company) throw new ForbiddenException();
    if (request.method !== 'GET' && !request.is('application/json')) throw new BadRequestException();
    const session = await this.auth.sessions.lookup('company', readCookie(request, 'company_access'));
    try {
      return await operation(projectStore(this.auth.database, session.identityId, validate(scope, params)));
    } catch (error) {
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
}
