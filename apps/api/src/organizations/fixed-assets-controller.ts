import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Inject,
  NotFoundException, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import { fixedAssetStore, OrganizationError } from '@erp/database';
import { authService, readCookie, validate, type AuthRuntime } from '../auth/controller.js';

const id = z.uuid();
const scope = z.object({ tenantId: id, companyId: id });
const name = (size: number) => z.string().trim().min(1).max(size);
const code = name(24).toUpperCase().regex(/^[A-Z0-9][A-Z0-9_-]{0,23}$/);
const optional = (size: number) => name(size).nullable().default(null);
const money = z.string().regex(/^\d{1,16}(?:\.\d{1,4})?$/);
const positive = money.refine((value) => /[1-9]/.test(value));
const label = { name: name(120), code };
const event = z.strictObject({ date: z.iso.date(), reference: name(96), idempotencyKey: id });
const category = z.strictObject({ ...label, journalId: id, assetAccountId: id, accumulatedAccountId: id, expenseAccountId: id,
  resultAccountId: id, reserveAccountId: id.nullable().default(null), revaluationAccountId: id.nullable().default(null) });
const location = z.strictObject({ ...label, branchId: id });
const acquisition = event.extend({ code, name: name(160), categoryId: id, locationId: id, serial: optional(96),
  cost: positive, residual: money, usefulMonths: z.number().int().min(1).max(600) });
const capitalization = event.extend({ offsetAccountId: id });
const transfer = event.extend({ locationId: id });
const maintenance = event.extend({ provider: optional(120), cost: money, notes: name(1000) });
const disposal = event.extend({ proceeds: money, proceedsAccountId: id.nullable().default(null) })
  .refine(({ proceeds, proceedsAccountId }) => Boolean(proceedsAccountId) === /[1-9]/.test(proceeds));
const revaluation = event.extend({ categoryId: id, values: z.array(z.strictObject({
  assetId: id, fairValue: money, residual: money.optional(),
})).min(1).max(250) });
const listing = z.strictObject({ page: z.coerce.number().int().min(1).max(10_000).default(1),
  categoryId: id.optional(), locationId: id.optional() });

@ApiTags('Fixed assets')
@Controller('workspace/tenants/:tenantId/companies/:companyId/fixed-assets')
export class FixedAssetsController {
  constructor(@Inject(authService) private readonly auth: AuthRuntime) {}

  @Get('setup')
  setup(@Req() request: Request, @Param() params: unknown) {
    return this.run(request, params, (store) => store.setup());
  }

  @Post('categories')
  category(@Req() request: Request, @Param() params: unknown, @Body() input: unknown) {
    return this.run(request, params, (store) => store.addCategory(validate(category, input)));
  }

  @Post('locations')
  location(@Req() request: Request, @Param() params: unknown, @Body() input: unknown) {
    return this.run(request, params, (store) => store.addLocation(validate(location, input)));
  }

  @Get('records')
  records(@Req() request: Request, @Param() params: unknown, @Query() input: unknown) {
    const { page, locationId, categoryId } = validate(listing, input);
    return this.run(request, params, (store) => store.list(page, locationId, categoryId));
  }

  @Get('records/:id')
  record(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown) {
    return this.run(request, params, (store) => store.detail(validate(id, record)));
  }

  @Post('records')
  acquire(@Req() request: Request, @Param() params: unknown, @Body() input: unknown) {
    return this.run(request, params, (store) => store.acquire(validate(acquisition, input)));
  }

  @Patch('records/:id/capitalize')
  capitalize(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown, @Body() input: unknown) {
    return this.run(request, params, (store) => store.capitalize(validate(id, record), validate(capitalization, input)));
  }

  @Patch('records/:id/depreciate')
  depreciate(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown, @Body() input: unknown) {
    return this.run(request, params, (store) => store.depreciate(validate(id, record), validate(event, input)));
  }

  @Patch('records/:id/transfer')
  transfer(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown, @Body() input: unknown) {
    return this.run(request, params, (store) => store.transfer(validate(id, record), validate(transfer, input)));
  }

  @Patch('records/:id/maintenance')
  maintain(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown, @Body() input: unknown) {
    return this.run(request, params, (store) => store.maintenance(validate(id, record), validate(maintenance, input)));
  }

  @Patch('records/:id/dispose')
  dispose(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown, @Body() input: unknown) {
    return this.run(request, params, (store) => store.dispose(validate(id, record), validate(disposal, input)));
  }

  @Post('revaluations')
  revalue(@Req() request: Request, @Param() params: unknown, @Body() input: unknown) {
    return this.run(request, params, (store) => store.revalue(validate(revaluation, input)));
  }

  private async run<T>(request: Request, params: unknown, operation: (store: ReturnType<typeof fixedAssetStore>) => Promise<T>) {
    const origin = request.get('origin');
    if ((request.method !== 'GET' || origin) && origin !== this.auth.origins.company) throw new ForbiddenException();
    if (request.method !== 'GET' && !request.is('application/json')) throw new BadRequestException();
    const session = await this.auth.sessions.lookup('company', readCookie(request, 'company_access'));
    try {
      return await operation(fixedAssetStore(this.auth.database, session.identityId, validate(scope, params)));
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
