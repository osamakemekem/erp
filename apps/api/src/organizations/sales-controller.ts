import {
  BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Inject,
  NotFoundException, Param, Patch, Post, Query, Req,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import { OrganizationError, salesStore } from '@erp/database';
import { authService, readCookie, validate, type AuthRuntime } from '../auth/controller.js';
import { traceInputs } from './stock-trace-input.js';

const id = z.uuid();
const scope = z.object({ tenantId:id,companyId:id });
const kind = z.enum(['quote','order']);
const day = z.iso.date();
const nullableId = id.nullable().default(null);
const currency = z.string().trim().toUpperCase().refine((value) => Intl.supportedValuesOf('currency').includes(value));
const line = z.strictObject({
  productId:id,unitId:id,quantity:z.string().regex(/^\d{1,15}(?:\.\d{1,6})?$/).refine((value) => /[1-9]/.test(value)),
  unitPrice:z.string().regex(/^\d{1,15}(?:\.\d{1,4})?$/).optional(),
  discountPercent:z.string().regex(/^\d{1,3}(?:\.\d{1,4})?$/).refine((value) => Number(value) <= 100).default('0'),
});
const document = z.strictObject({
  kind,idempotencyKey:id,date:day,validThrough:day.nullable().default(null),customerId:nullableId,quoteId:nullableId,
  priceListId:nullableId,currency:currency.nullable().default(null),
  notes:z.string().trim().min(1).max(500).nullable().default(null),lines:z.array(line).max(100).default([]),
}).refine((data) => {
  if (data.validThrough && (data.kind !== 'quote' || data.validThrough < data.date)) return false;
  if (data.quoteId) return data.kind === 'order' && !data.priceListId && data.lines.length === 0;
  return Boolean(data.customerId && data.currency && data.lines.length);
});
const listing = z.strictObject({ kind,page:z.coerce.number().int().min(1).max(10000).default(1) });
const margin = z.strictObject({ from:day,to:day,customerId:id.optional(),page:listing.shape.page })
  .refine(({ from,to }) => from <= to);
const search = z.strictObject({ search:z.string().trim().max(120).default('') });
const options = z.enum(['customers','products','price-lists','commission-members']);
const decision = z.strictObject({ status:z.enum(['sent','accepted','submitted','cancelled']) });
const approval = z.strictObject({
  date:day,locations:z.record(id,id).refine((locations) => Object.keys(locations).length <= 100),
});
const action = z.strictObject({
  idempotencyKey:id,date:day,reference:z.string().trim().min(1).max(80),
  lines:z.array(z.strictObject({ lineId:id,quantity:line.shape.quantity })).min(1).max(100),
});
const shipment = action.extend({ lines: z.array(z.strictObject({ lineId:id,quantity:line.shape.quantity,traceInputs })).min(1).max(100) });
const invoice = action.extend({ journalId:id });

@ApiTags('Sales')
@Controller('workspace/tenants/:tenantId/companies/:companyId/sales')
export class SalesController {
  constructor(@Inject(authService) private readonly auth: AuthRuntime) {}

  @Get('setup')
  setup(@Req() request: Request, @Param() params: unknown) {
    return this.run(request,params,(store) => store.setup());
  }

  @Get('margin')
  margin(@Req() request: Request, @Param() params: unknown, @Query() query: unknown) {
    return this.run(request,params,(store) => store.margin(validate(margin,query)));
  }

  @Get('options/:resource')
  options(@Req() request: Request, @Param() params: unknown, @Param('resource') resource: unknown, @Query() query: unknown) {
    return this.run(request,params,(store) => store.options(validate(options,resource),validate(search,query).search));
  }

  @Get('documents')
  list(@Req() request: Request, @Param() params: unknown, @Query() query: unknown) {
    const input = validate(listing,query);
    return this.run(request,params,(store) => store.list(input.kind,input.page));
  }

  @Get('documents/:id')
  detail(@Req() request: Request, @Param() params: unknown, @Param('id') item: unknown) {
    return this.run(request,params,(store) => store.detail(validate(id,item)));
  }

  @Post('documents')
  create(@Req() request: Request, @Param() params: unknown, @Body() input: unknown) {
    return this.run(request,params,(store) => store.create(validate(document,input)));
  }

  @Patch('documents/:id/decision')
  decide(@Req() request: Request, @Param() params: unknown, @Param('id') item: unknown, @Body() input: unknown) {
    return this.run(request,params,(store) => store.decide(validate(id,item),validate(decision,input).status));
  }

  @Patch('documents/:id/approve')
  approve(@Req() request: Request, @Param() params: unknown, @Param('id') item: unknown, @Body() input: unknown) {
    return this.run(request,params,(store) => {
      const { date,locations } = validate(approval,input);
      return store.approve(validate(id,item),date,locations);
    });
  }

  @Patch('documents/:id/cancel-approval')
  cancelApproval(@Req() request: Request, @Param() params: unknown, @Param('id') item: unknown, @Body() input: unknown) {
    return this.run(request,params,(store) => {
      validate(z.strictObject({}),input);
      return store.cancelApproved(validate(id,item));
    });
  }

  @Post('documents/:id/deliveries')
  deliver(@Req() request: Request, @Param() params: unknown, @Param('id') item: unknown, @Body() input: unknown) {
    return this.run(request,params,(store) => store.ship(validate(id,item),'delivery',validate(shipment,input)));
  }

  @Post('documents/:id/returns')
  returnGoods(@Req() request: Request, @Param() params: unknown, @Param('id') item: unknown, @Body() input: unknown) {
    return this.run(request,params,(store) => store.ship(validate(id,item),'returnGoods',validate(shipment,input)));
  }

  @Post('documents/:id/invoices')
  invoice(@Req() request: Request, @Param() params: unknown, @Param('id') item: unknown, @Body() input: unknown) {
    return this.run(request,params,(store) => store.invoice(validate(id,item),null,validate(invoice,input)));
  }

  @Post('invoices/:id/credit-notes')
  credit(@Req() request: Request, @Param() params: unknown, @Param('id') item: unknown, @Body() input: unknown) {
    return this.run(request,params,(store) => store.invoice(null,validate(id,item),validate(invoice,input)));
  }

  @Patch('customers/:id/price-list')
  assignPriceList(@Req() request: Request, @Param() params: unknown, @Param('id') item: unknown, @Body() input: unknown) {
    return this.run(request,params,(store) => {
      const { priceListId } = validate(z.strictObject({ priceListId:id.nullable() }),input);
      return store.assignPriceList(validate(id,item),priceListId);
    });
  }

  @Patch('commission-members/:id/rate')
  setCommission(@Req() request: Request, @Param() params: unknown, @Param('id') item: unknown, @Body() input: unknown) {
    return this.run(request,params,(store) => {
      const { percent } = validate(z.strictObject({ percent:line.shape.discountPercent.unwrap() }),input);
      return store.setCommission(validate(id,item),percent);
    });
  }

  @Post('invoices/:id/e-invoices')
  queueEta(@Req() request: Request, @Param() params: unknown, @Param('id') item: unknown, @Body() input: unknown) {
    return this.run(request,params,(store) => {
      const data = validate(z.strictObject({ mode:z.enum(['preprod','production']),signedDocument:z.string().min(2).max(48000) }),input);
      return store.queueEta(validate(id,item),data.mode,data.signedDocument);
    });
  }

  private async run<T>(request: Request, params: unknown, operation: (store: ReturnType<typeof salesStore>) => Promise<T>) {
    const origin = request.get('origin');
    const read = request.method === 'GET';
    if ((!read || origin) && origin !== this.auth.origins.company) throw new ForbiddenException();
    if (!read && !request.is('application/json')) throw new BadRequestException();
    const session = await this.auth.sessions.lookup('company',readCookie(request,'company_access'));
    try {
      return await operation(salesStore(this.auth.database,session.identityId,validate(scope,params)));
    } catch (error) {
      if (error instanceof OrganizationError) throw new NotFoundException();
      if (error instanceof Error && 'code' in error) {
        if (error.code === 'P2025') throw new NotFoundException();
        if (['P2002','P2003','P2004'].includes(String(error.code))) throw new ConflictException();
        if (error.code === 'P2010' && 'meta' in error && error.meta && typeof error.meta === 'object' && 'code' in error.meta) {
          if (error.meta.code === '42501') throw new NotFoundException();
          if (['23514','23503','23505','23502','22003'].includes(String(error.meta.code))) throw new ConflictException();
        }
      }
      throw error;
    }
  }
}
