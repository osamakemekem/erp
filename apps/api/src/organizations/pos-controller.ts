import {
  BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Inject,
  NotFoundException, Param, Patch, Post, Query, Req, ServiceUnavailableException,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import { OrganizationError, posStore } from '@erp/database';
import { authService, readCookie, validate, type AuthRuntime } from '../auth/controller.js';
import { traceInputs } from './stock-trace-input.js';
import { paymentRuntime, type PaymentRuntime } from './payment-gateway-controller.js';

const id = z.uuid();
const scope = z.object({ tenantId: id, companyId: id });
const name = z.string().trim().min(1).max(120);
const cash = z.string().regex(/^\d{1,16}(?:\.\d{1,4})?$/);
const terminal = z.strictObject({
  name, code: z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9_-]{0,23}$/), branchId: id, locationId: id,
  cashAccountId: id, customerId: id, priceListId: id, salesJournalId: id,
});
const option = z.enum(['branches','locations','cash-accounts','customers','price-lists','journals']);
const options = z.strictObject({ search: z.string().trim().max(120).default(''), branchId: id.optional() });
const paging = z.strictObject({ page: z.coerce.number().int().min(1).max(10000).default(1) });
const search = z.string().trim().max(120).default('');
const quantity = z.string().regex(/^\d{1,15}(?:\.\d{1,6})?$/).refine((value) => /[1-9]/.test(value));
const discount = z.string().regex(/^\d{1,3}(?:\.\d{1,4})?$/).refine((value) => Number(value) <= 100).default('0');
const checkout = z.strictObject({
  idempotencyKey: id, lines: z.array(z.strictObject({
    productId: id, unitId: id, quantity, expectedPrice: cash, discountPercent: discount, traceInputs,
  })).min(1).max(100), payments: z.array(z.strictObject({
    channelId: id, amount: cash.refine((value) => /[1-9]/.test(value)), reference: z.string().trim().min(1).max(80).nullable().default(null),
  })).max(20), gatewayConnectionId: id.optional(),
});

@ApiTags('Point of sale')
@Controller('workspace/tenants/:tenantId/companies/:companyId/pos')
export class PosController {
  constructor(@Inject(authService) private readonly auth: AuthRuntime,@Inject(paymentRuntime) private readonly payment: PaymentRuntime) {}

  @Get('setup')
  setup(@Req() request: Request, @Param() params: unknown) {
    return this.run(request, params,async (store) => {
      const setup = await store.setup();
      return { ...setup,gateways: this.payment.live && this.payment.origin ? setup.gateways : [] };
    });
  }

  @Get('options/:resource')
  options(@Req() request: Request, @Param() params: unknown, @Param('resource') resource: unknown, @Query() query: unknown) {
    return this.run(request, params, (store) => {
      const { search, branchId } = validate(options, query);
      return store.options(validate(option, resource), search, branchId ?? null);
    });
  }

  @Post('terminals')
  create(@Req() request: Request, @Param() params: unknown, @Body() body: unknown) {
    return this.run(request, params, (store) => store.addTerminal(validate(terminal, body)));
  }

  @Patch('terminals/:id')
  edit(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown, @Body() body: unknown) {
    return this.run(request, params, (store) => store.editTerminal(validate(id, record), validate(z.strictObject({ name, active: z.boolean() }), body)));
  }

  @Get('terminals/:id/shifts')
  shifts(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown, @Query() input: unknown) {
    return this.run(request, params, (store) => store.shifts(validate(id, record), validate(paging, input).page));
  }

  @Post('terminals/:id/shifts')
  open(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown, @Body() body: unknown) {
    return this.run(request, params, (store) => store.openShift(validate(id, record),
      validate(z.strictObject({ openingCash: cash, idempotencyKey: id }), body)));
  }

  @Get('shifts/:id')
  shift(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown) {
    return this.run(request, params, (store) => store.shift(validate(id, record)));
  }

  @Patch('shifts/:id/close')
  close(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown, @Body() body: unknown) {
    return this.run(request, params, (store) => store.closeShift(validate(id, record), validate(z.strictObject({
      countedCash: cash, discrepancyNote: z.string().trim().min(1).max(250).nullable().default(null),
    }), body)));
  }

  @Get('terminals/:id/tender-options/:resource')
  tenderOptions(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown,
    @Param('resource') resource: unknown, @Query() input: unknown) {
    return this.run(request, params, (store) => store.tenderOptions(validate(id, record), validate(z.enum(['accounts','methods','journals']), resource),
      validate(z.strictObject({ search }), input).search));
  }

  @Get('terminals/:id/channels')
  channels(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown) {
    return this.run(request, params, (store) => store.channels(validate(id, record)));
  }

  @Post('terminals/:id/channels')
  channel(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown, @Body() body: unknown) {
    return this.run(request, params, (store) => store.addChannel(validate(id, record),
      validate(z.strictObject({ accountId: id, methodId: id, journalId: id }), body)));
  }

  @Patch('channels/:id')
  changeChannel(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown, @Body() body: unknown) {
    return this.run(request, params, (store) => store.updateChannel(validate(id, record), validate(z.strictObject({ active: z.boolean() }), body).active));
  }

  @Get('terminals/:id/products')
  catalog(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown, @Query() input: unknown) {
    return this.run(request, params, (store) => {
      const query = validate(z.strictObject({ search, barcode: z.string().trim().min(1).max(64).optional() }), input);
      return store.catalog(validate(id, record), query.search, query.barcode ?? null);
    });
  }

  @Get('terminals/:id/receipts')
  receipts(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown, @Query() input: unknown) {
    return this.run(request, params, (store) => store.receipts(validate(id, record), validate(paging, input).page));
  }

  @Get('receipts/:id')
  receipt(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown) {
    return this.run(request, params, (store) => store.receipt(validate(id, record)));
  }

  @Post('shifts/:id/checkout')
  checkout(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown, @Body() body: unknown) {
    return this.run(request, params, (store) => {
      const data = validate(checkout,body);
      if (data.gatewayConnectionId && (!this.payment.live || !this.payment.origin)) throw new ServiceUnavailableException();
      return store.checkout(validate(id,record),data);
    });
  }

  @Post('shifts/:id/refunds')
  refund(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown, @Body() body: unknown) {
    return this.run(request, params, (store) => {
      const input = validate(z.strictObject({ receiptId: id, idempotencyKey: id }), body);
      return store.refund(validate(id, record), input.receiptId, input.idempotencyKey);
    });
  }

  private async run<T>(request: Request, params: unknown, task: (store: ReturnType<typeof posStore>) => Promise<T>) {
    const origin = request.get('origin');
    const read = request.method === 'GET';
    if ((!read || origin) && origin !== this.auth.origins.company) throw new ForbiddenException();
    if (!read && !request.is('application/json')) throw new BadRequestException();
    const session = await this.auth.sessions.lookup('company', readCookie(request, 'company_access'));
    try {
      return await task(posStore(this.auth.database, session.identityId, validate(scope, params)));
    } catch (error) {
      if (error instanceof OrganizationError) {
        if (error.code === 'conflict') throw new ConflictException();
        throw new NotFoundException();
      }
      if (error instanceof Error && 'code' in error) {
        if (error.code === 'P2025') throw new NotFoundException();
        if (['P2002','P2003','P2004'].includes(String(error.code))) throw new ConflictException();
        if (error.code === 'P2010' && 'meta' in error && error.meta && typeof error.meta === 'object' && 'code' in error.meta &&
          ['23505','23514'].includes(String(error.meta.code))) throw new ConflictException();
        if (error.code === 'P2010' && 'meta' in error && error.meta && typeof error.meta === 'object' && 'code' in error.meta &&
          error.meta.code === '42501') throw new NotFoundException();
      }
      if (error instanceof Error && /code: "235(?:05|14)"/.test(error.message)) throw new ConflictException();
      throw error;
    }
  }
}
