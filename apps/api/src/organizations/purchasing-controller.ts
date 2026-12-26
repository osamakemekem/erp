import {
  BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Inject,
  NotFoundException, Param, Patch, Post, Query, Req,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import { OrganizationError, purchasingCollections, purchasingStore } from '@erp/database';
import { authService, readCookie, validate, type AuthRuntime } from '../auth/controller.js';
import { traceInputs } from './stock-trace-input.js';

const id = z.uuid();
const scoped = z.object({ tenantId: id, companyId: id });
const field = (limit: number) => z.string().trim().min(1).max(limit);
const optional = (limit: number) => field(limit).nullable().default(null);
const optionalId = id.nullable().default(null);
const optionalDate = z.iso.date().nullable().default(null);
const quantity = z.string().regex(/^\d{1,15}(?:\.\d{1,6})?$/).refine((value) => /[1-9]/.test(value));
const amount = z.string().regex(/^\d{1,16}(?:\.\d{1,4})?$/);
const currency = z.string().trim().toUpperCase().refine((value) => Intl.supportedValuesOf('currency').includes(value));
const line = z.strictObject({ productId: id, unitId: id, quantity });
const document = z.strictObject({ idempotencyKey: id, date: z.iso.date(), reference: field(100) });
const requestSchema = z.strictObject({
  idempotencyKey: id, date: z.iso.date(), neededBy: optionalDate, reason: field(500), lines: z.array(line).min(1).max(100),
});
const quote = z.strictObject({
  idempotencyKey: id, requestId: optionalId, supplierId: id, date: z.iso.date(), currency, notes: optional(500), lines: z.array(line).min(1).max(100),
});
const quoteResponse = z.strictObject({
  reference: field(100), expiration: optionalDate, lines: z.array(z.strictObject({ id, unitPrice: amount })).min(1).max(100),
});
const order = z.strictObject({
  idempotencyKey: id, date: z.iso.date(), expectedDate: optionalDate, requestId: optionalId, quoteId: optionalId, supplierId: optionalId,
  currency: currency.nullable().default(null), notes: optional(500), lines: z.array(line.extend({ unitPrice: amount.optional() })).max(100).default([]),
}).refine(({ quoteId, supplierId, currency, lines }) => quoteId ? lines.length === 0 : Boolean(supplierId && currency && lines.length));
const priceKey = z.strictObject({ supplierId: id, productId: id, unitId: id, currency });
const price = priceKey.extend({
  effectiveFrom: z.iso.date(), effectiveThrough: optionalDate, unitPrice: z.string().regex(/^\d{1,15}(?:\.\d{1,4})?$/),
}).refine(({ effectiveFrom, effectiveThrough }) => effectiveThrough === null || effectiveThrough >= effectiveFrom);
const decision = z.strictObject({ status: z.enum(['submitted','approved','rejected','cancelled','closed']), reason: optional(500) });
const receipt = document.extend({
  lines: z.array(z.strictObject({ orderLineId: id, quantity, locationId: optionalId, traceInputs })).min(1).max(100),
});
const bill = document.extend({
  journalId: id, varianceReason: optional(500),
  lines: z.array(z.strictObject({ receiptLineId: id, quantity, unitPrice: amount.nullable().default(null) })).min(1).max(100),
});
const goodsReturn = document.extend({
  journalId: optionalId, reason: field(500), lines: z.array(z.strictObject({ receiptLineId: id, quantity, traceInputs })).min(1).max(100),
});
const debitNote = document.extend({
  journalId: id, lines: z.array(z.strictObject({ returnLineId: id, quantity })).min(1).max(100),
});
const search = z.strictObject({ search: z.string().trim().max(120).default('') });
const list = search.extend({ page: z.coerce.number().int().min(1).max(10000).default(1) });
const supplierDelivery = z.strictObject({ from: z.iso.date(), to: z.iso.date(), supplierId: id.optional(), page: list.shape.page })
  .refine(({ from, to }) => from <= to);

@ApiTags('Purchasing')
@Controller('workspace/tenants/:tenantId/companies/:companyId/purchases')
export class PurchasingController {
  constructor(@Inject(authService) private readonly auth: AuthRuntime) {}

  @Get('setup')
  setup(@Req() request: Request, @Param() params: unknown) {
    return this.run(request, params, (store) => store.setup());
  }

  @Get('products')
  products(@Req() request: Request, @Param() params: unknown, @Query() input: unknown) {
    return this.run(request, params, (store) => store.products(validate(search, input).search));
  }

  @Get('suppliers')
  suppliers(@Req() request: Request, @Param() params: unknown, @Query() input: unknown) {
    return this.run(request, params, (store) => store.suppliers(validate(search, input).search));
  }

  @Get('supplier-delivery')
  supplierDelivery(@Req() request: Request, @Param() params: unknown, @Query() input: unknown) {
    return this.run(request, params, (store) => store.supplierDelivery(validate(supplierDelivery, input)));
  }

  @Get('supplier-prices')
  supplierPrices(@Req() request: Request, @Param() params: unknown, @Query() input: unknown) {
    return this.run(request, params, (store) => {
      const { page, ...pricing } = validate(priceKey.extend({ page: list.shape.page }), input);
      return store.prices(pricing, page);
    });
  }

  @Post('supplier-prices')
  saveSupplierPrice(@Req() request: Request, @Param() params: unknown, @Body() input: unknown) {
    return this.run(request, params, (store) => store.savePrice(validate(price, input)));
  }

  @Get(':collection')
  list(@Req() request: Request, @Param() params: unknown, @Param('collection') resource: string, @Query() input: unknown) {
    return this.run(request, params, (store) => store.list(validate(z.enum(purchasingCollections), resource), validate(list, input)));
  }

  @Get(':collection/:id')
  detail(@Req() request: Request, @Param() params: unknown, @Param('collection') resource: string, @Param('id') item: string) {
    return this.run(request, params, (store) => store.detail(validate(z.enum(purchasingCollections), resource), validate(id, item)));
  }

  @Post('requests')
  request(@Req() request: Request, @Param() params: unknown, @Body() data: unknown) {
    return this.run(request, params, (store) => store.newRequest(validate(requestSchema, data)));
  }

  @Patch('requests/:id/decision')
  decideRequest(@Req() request: Request, @Param() params: unknown, @Param('id') item: string, @Body() body: unknown) {
    return this.run(request, params, (store) => {
      const data = validate(decision, body);
      return store.decide('requests', validate(id, item), data.status, data.reason);
    });
  }

  @Post('quotes')
  newQuote(@Req() request: Request, @Param() params: unknown, @Body() body: unknown) {
    return this.run(request, params, (store) => store.newQuote(validate(quote, body)));
  }

  @Patch('quotes/:id/response')
  captureQuote(@Req() request: Request, @Param() params: unknown, @Param('id') item: string, @Body() body: unknown) {
    return this.run(request, params, (store) => store.receiveQuote(validate(id, item), validate(quoteResponse, body)));
  }

  @Patch('quotes/:id/close')
  closeQuote(@Req() request: Request, @Param() params: unknown, @Param('id') item: string, @Body() body: unknown) {
    return this.run(request, params, (store) =>
      store.closeQuote(validate(id, item), validate(z.strictObject({ status: z.enum(['cancelled','declined']) }), body).status));
  }

  @Post('orders')
  createOrder(@Req() request: Request, @Param() params: unknown, @Body() body: unknown) {
    return this.run(request, params, (store) => store.newOrder(validate(order, body)));
  }

  @Patch('orders/:id/decision')
  decideOrder(@Req() request: Request, @Param() params: unknown, @Param('id') item: string, @Body() body: unknown) {
    return this.run(request, params, (store) => {
      const data = validate(decision, body);
      return store.decide('orders', validate(id, item), data.status, data.reason);
    });
  }

  @Post('orders/:id/receipts')
  receive(@Req() request: Request, @Param() params: unknown, @Param('id') item: string, @Body() body: unknown) {
    return this.run(request, params, (store) => store.receive(validate(id, item), validate(receipt, body)));
  }

  @Post('orders/:id/bills')
  bill(@Req() request: Request, @Param() params: unknown, @Param('id') item: string, @Body() body: unknown) {
    return this.run(request, params, (store) => store.bill(validate(id, item), validate(bill, body)));
  }

  @Post('orders/:id/returns')
  returnGoods(@Req() request: Request, @Param() params: unknown, @Param('id') item: string, @Body() body: unknown) {
    return this.run(request, params, (store) => store.returnGoods(validate(id, item), validate(goodsReturn, body)));
  }

  @Post('bills/:id/debit-notes')
  credit(@Req() request: Request, @Param() params: unknown, @Param('id') item: string, @Body() body: unknown) {
    return this.run(request, params, (store) => store.debitNote(validate(id, item), validate(debitNote, body)));
  }

  private async run<T>(request: Request, params: unknown, task: (store: ReturnType<typeof purchasingStore>) => Promise<T>) {
    const origin = request.get('origin');
    const read = request.method === 'GET';
    if ((!read || origin) && origin !== this.auth.origins.company) throw new ForbiddenException();
    if (!read && !request.is('application/json')) throw new BadRequestException();
    const session = await this.auth.sessions.lookup('company', readCookie(request, 'company_access'));
    const scope = validate(scoped, params);
    try {
      return await task(purchasingStore(this.auth.database, session.identityId, scope));
    } catch (error) {
      if (error instanceof OrganizationError) {
        if (error.code === 'conflict') throw new ConflictException();
        throw new NotFoundException();
      }
      if (error instanceof Error && 'code' in error) {
        if (error.code === 'P2025') throw new NotFoundException();
        if (['P2002','P2003','P2004'].includes(String(error.code))) throw new ConflictException();
        if (error.code === 'P2010' && 'meta' in error && error.meta && typeof error.meta === 'object' && 'code' in error.meta) {
          if (error.meta.code === '42501') throw new NotFoundException();
          if (['23514','23503','23505','23502','22003'].includes(String(error.meta.code))) throw new ConflictException();
        }
      }
      if (error instanceof Error && /code: "23514"/.test(error.message)) throw new ConflictException();
      throw error;
    }
  }
}
