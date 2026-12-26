import {
  BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Inject,
  NotFoundException, Param, Patch, Post, Query, Req,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import { OrganizationError, representativeStore } from '@erp/database';
import { authService, readCookie, validate, type AuthRuntime } from '../auth/controller.js';

const id = z.uuid();
const scope = z.object({ tenantId: id, companyId: id });
const search = z.string().trim().max(120).default('');
const name = z.string().trim().min(1).max(120);
const page = z.strictObject({ page: z.coerce.number().int().min(1).max(10000).default(1) });
const profileSettings = z.strictObject({
  name, locationId: id, invoiceJournalId: id.nullable().default(null),
  cashAccountId: id.nullable().default(null), cashMethodId: id.nullable().default(null), cashJournalId: id.nullable().default(null),
  active: z.boolean().default(true),
});
const profileCreate = profileSettings.extend({ actorId: id, branchId: id, code: name.toUpperCase().regex(/^[A-Z0-9][A-Z0-9_-]{0,23}$/) });
const adminOption = z.enum(['members','locations','customers','price-lists','sales-journals','cash-journals','cash-accounts','cash-methods']);
const moment = z.iso.datetime({ offset: true });
const schedule = z.strictObject({ subject: z.string().trim().min(1).max(160), scheduledAt: moment, notes: z.string().trim().min(1).max(1000).nullable().default(null) });
const position = z.strictObject({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180), accuracy: z.number().min(0).max(99999999) });
const finish = z.strictObject({ status: z.enum(['completed','cancelled']), notes: schedule.shape.notes, position: position.nullable().default(null) })
  .refine((item) => item.status === 'completed' || item.position === null);
const document = z.strictObject({ date: z.iso.date(), idempotencyKey: id, reference: name.max(80) });
const money = z.string().regex(/^\d{1,16}(?:\.\d{1,4})?$/);
const quantity = z.string().regex(/^\d{1,15}(?:\.\d{1,6})?$/).refine((value) => /[1-9]/.test(value));
const order = document.extend({ lines: z.array(z.strictObject({ productId: id, unitId: id, quantity, expectedPrice: money })).min(1).max(100) });
const invoice = document.extend({ orderId: id, lines: z.array(z.strictObject({ lineId: id, quantity })).min(1).max(100) });
const collection = document.extend({ invoiceId: id, amount: money.refine((value) => /[1-9]/.test(value)) });
const range = z.strictObject({ from: z.iso.date(), to: z.iso.date() }).refine(({ from, to }) => from <= to);

@ApiTags('Mobile sales representatives')
@Controller('workspace/tenants/:tenantId/companies/:companyId/representatives')
export class RepresentativesController {
  constructor(@Inject(authService) private readonly auth: AuthRuntime) {}

  @Get('setup')
  setup(@Req() request: Request, @Param() params: unknown) {
    return this.run(request, params, (store) => store.setup());
  }

  @Get('options/:resource')
  options(@Req() request: Request, @Param() params: unknown, @Param('resource') resource: unknown, @Query() input: unknown) {
    return this.run(request, params, (store) => {
      const query = validate(z.strictObject({ branchId: id, search }), input);
      return store.options(query.branchId, validate(adminOption, resource), query.search);
    });
  }

  @Post('profiles')
  create(@Req() request: Request, @Param() params: unknown, @Body() input: unknown) {
    return this.run(request, params, (store) => store.createProfile(validate(profileCreate, input)));
  }

  @Patch('profiles/:id')
  update(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown, @Body() input: unknown) {
    return this.run(request, params, (store) => store.updateProfile(validate(id, record), validate(profileSettings, input)));
  }

  @Get('profiles/:id/customers')
  customers(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown) {
    return this.run(request, params, (store) => store.customers(validate(id, record)));
  }

  @Post('profiles/:id/customers')
  assign(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown, @Body() input: unknown) {
    return this.run(request, params, (store) => store.assign(validate(id, record),
      validate(z.strictObject({ contactId: id, priceListId: id, active: z.boolean().default(true) }), input)));
  }

  @Get('profiles/:id/visits')
  visits(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown, @Query() query: unknown) {
    return this.run(request, params, (store) => store.visits(validate(id, record), validate(page, query).page));
  }

  @Post('customers/:id/visits')
  visit(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown, @Body() input: unknown) {
    return this.run(request, params, (store) => store.scheduleVisit(validate(id, record), validate(schedule, input)));
  }

  @Patch('visits/:id/finish')
  finish(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown, @Body() input: unknown) {
    return this.run(request, params, (store) => {
      const body = validate(finish, input);
      return store.finishVisit(validate(id, record), body.status, body.notes, body.position);
    });
  }

  @Get('customers/:id/products')
  products(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown, @Query() query: unknown) {
    return this.run(request, params, (store) => store.products(validate(id, record), validate(z.strictObject({ search }), query).search));
  }

  @Get('customers/:id/orders/:orderId/billable')
  billable(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown, @Param('orderId') target: unknown) {
    return this.run(request, params, (store) => store.billable(validate(id, record), validate(id, target)));
  }

  @Get('customers/:id/open-invoices')
  open(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown) {
    return this.run(request, params, (store) => store.openInvoices(validate(id, record)));
  }

  @Get('profiles/:id/history')
  history(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown, @Query() query: unknown) {
    return this.run(request, params, (store) => store.history(validate(id, record), validate(page, query).page));
  }

  @Get('profiles/:id/performance')
  performance(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown, @Query() query: unknown) {
    return this.run(request, params, (store) => {
      const { from, to } = validate(range, query);
      return store.performance(validate(id, record), from, to);
    });
  }

  @Post('customers/:id/orders')
  order(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown, @Body() input: unknown) {
    return this.run(request, params, (store) => store.order(validate(id, record), validate(order, input)));
  }

  @Post('customers/:id/invoices')
  invoice(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown, @Body() input: unknown) {
    return this.run(request, params, (store) => store.invoice(validate(id, record), validate(invoice, input)));
  }

  @Post('customers/:id/collections')
  collect(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown, @Body() input: unknown) {
    return this.run(request, params, (store) => store.collection(validate(id, record), validate(collection, input)));
  }

  private async run<T>(request: Request, params: unknown, operation: (store: ReturnType<typeof representativeStore>) => Promise<T>) {
    const origin = request.get('origin');
    const read = request.method === 'GET';
    if ((!read || origin) && origin !== this.auth.origins.company) throw new ForbiddenException();
    if (!read && !request.is('application/json')) throw new BadRequestException();
    const session = await this.auth.sessions.lookup('company', readCookie(request, 'company_access'));
    try {
      return await operation(representativeStore(this.auth.database, session.identityId, validate(scope, params)));
    } catch (error) {
      if (error instanceof OrganizationError) {
        if (error.code === 'conflict') throw new ConflictException();
        throw new NotFoundException();
      }
      if (error instanceof Error && 'code' in error) {
        if (error.code === 'P2025') throw new NotFoundException();
        if (['P2002','P2003','P2004'].includes(String(error.code))) throw new ConflictException();
        if (error.code === 'P2010' && 'meta' in error && error.meta && typeof error.meta === 'object' && 'code' in error.meta) {
          if (['23505','23514'].includes(String(error.meta.code))) throw new ConflictException();
          if (error.meta.code === '42501') throw new NotFoundException();
        }
      }
      if (error instanceof Error && /code: "235(?:05|14)"/.test(error.message)) throw new ConflictException();
      throw error;
    }
  }
}
