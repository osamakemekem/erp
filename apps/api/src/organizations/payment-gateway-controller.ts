import { BadGatewayException, BadRequestException, Body, ConflictException, Controller, ForbiddenException,
  Get, HttpCode, Inject, NotFoundException, Param, Patch, Post, Query, Req, ServiceUnavailableException,
  type RawBodyRequest } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import { finishPaymentCheckout, finishPaymentRefund, OrganizationError, paymentCallbackCredential,
  paymentGatewayStore, recordPaymentNotice } from '@erp/database';
import { authService, readCookie, validate, type AuthRuntime } from '../auth/controller.js';
import { openPaymentCheckout, paymentCallback, paymentCredentials, PaymentProviderError, refreshPaymentRefund,
  refreshPaymobPayment, refreshStripePayment, requestPaymentRefund, verifyPaymobPayment, type PaymentCredentials } from './payment-providers.js';

export const paymentRuntime = Symbol('paymentRuntime');
export type PaymentRuntime = { origin?: string; live: boolean; transport: typeof fetch };
const id = z.uuid();
const scope = z.object({ tenantId: id,companyId: id });
type CompanyScope = z.infer<typeof scope>;
const page = z.coerce.number().int().min(1).max(10000).default(1);
const date = z.strictObject({ date: z.iso.date() });
const connectionInput = z.strictObject({ code: z.string().trim().regex(/^[A-Z0-9][A-Z0-9_-]{0,23}$/),
  name: z.string().trim().min(1).max(120),accountId: id,methodId: id,journalId: id,credentials: paymentCredentials });
const updateConnection = z.strictObject({ version: z.number().int().min(1).max(2147483646),active: z.boolean(),
  credentials: paymentCredentials.optional() });
const checkout = z.strictObject({ invoiceId: id,connectionId: id,idempotencyKey: id,
  customer: z.strictObject({ firstName: z.string().trim().min(1).max(60),lastName: z.string().trim().min(1).max(60),
    email: z.email().max(254),phone: z.string().regex(/^\+[1-9]\d{7,14}$/) }).optional() });
const refund = z.strictObject({ amount: z.string().regex(/^\d{1,8}(?:\.\d{1,3})?$/),idempotencyKey: id });

async function withPaymentErrors<T>(task: () => Promise<T>) {
  try {
    return await task();
  } catch (error) {
    if (error instanceof PaymentProviderError) throw new BadGatewayException();
    if (error instanceof z.ZodError || error instanceof SyntaxError) throw new BadRequestException();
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
    throw error;
  }
}

function attributes(value: string) {
  return paymentCredentials.parse(JSON.parse(value));
}

function assertLive(runtime: PaymentRuntime, mode: PaymentCredentials['mode']) {
  if (mode === 'live' && !runtime.live) throw new ServiceUnavailableException('Live payment operations are disabled');
}

function outcome(error: unknown) {
  if (error instanceof PaymentProviderError) return { error: error.category,definite: error.category === 'rejected' };
  return { error: 'unconfirmed',definite: false };
}

@ApiTags('Payment gateways')
@Controller('workspace/tenants/:tenantId/companies/:companyId/payment-gateways')
export class PaymentGatewayController {
  constructor(@Inject(authService) private readonly auth: AuthRuntime,@Inject(paymentRuntime) private readonly runtime: PaymentRuntime) {}

  @Get('setup')
  setup(@Req() request: Request,@Param() params: unknown) {
    return this.run(request,params,async (store) => ({ ...await store.setup(),liveEnabled: this.runtime.live,
      publicApiOrigin: this.runtime.origin ?? null }));
  }

  @Post('connections')
  connection(@Req() request: Request,@Param() params: unknown,@Body() body: unknown) {
    return this.run(request,params,(store) => {
      const { credentials,...data } = validate(connectionInput,body);
      assertLive(this.runtime,credentials.mode);
      return store.addConnection({ ...data,provider: credentials.provider,mode: credentials.mode,credential: JSON.stringify(credentials) });
    });
  }

  @Patch('connections/:id')
  update(@Req() request: Request,@Param() params: unknown,@Param('id') value: unknown,@Body() body: unknown) {
    return this.run(request,params,async (store) => {
      const record = validate(id,value);
      const { credentials,...data } = validate(updateConnection,body);
      if (credentials) {
        const connection = await store.connection(record);
        if (connection.provider !== credentials.provider || connection.mode !== credentials.mode) throw new ConflictException();
      }
      return store.changeConnection(record,{ ...data,credential: credentials && JSON.stringify(credentials) });
    });
  }

  @Get('connections/:id/events')
  events(@Req() request: Request,@Param() params: unknown,@Param('id') value: unknown,@Query() query: unknown) {
    return this.run(request,params,(store) => store.events(validate(id,value),validate(z.strictObject({ page }),query).page));
  }

  @Get('requests')
  requests(@Req() request: Request,@Param() params: unknown,@Query() query: unknown) {
    return this.run(request,params,(store) => {
      const options = validate(z.strictObject({ page,invoiceId: id.optional() }),query);
      return store.requests(options.page,options.invoiceId);
    });
  }

  @Get('requests/:id')
  detail(@Req() request: Request,@Param() params: unknown,@Param('id') value: unknown) {
    return this.run(request,params,(store) => store.detail(validate(id,value)));
  }

  @Post('requests')
  create(@Req() request: Request,@Param() params: unknown,@Body() body: unknown) {
    return this.run(request,params,async (store,scope) => {
      const { customer,...data } = validate(checkout,body);
      const { provider,mode } = await store.connection(data.connectionId);
      assertLive(this.runtime,mode);
      const origin = this.runtime.origin;
      if (!origin) throw new ServiceUnavailableException('A public HTTPS API origin is required');
      if (provider === 'paymob' && !customer) throw new BadRequestException('Paymob requires billing contact details');
      const row = await store.beginRequest(data);
      if (row.checkout) {
        const fields = row.checkout;
        const url = new URL('/#payment-gateways',this.auth.origins.company).href;
        let result;
        try {
          result = await openPaymentCheckout(attributes(fields.credential),{ id: row.id,amount: fields.amount,currency: fields.currency,
            description: 'Invoice ' + fields.invoiceNumber,successUrl: url,cancelUrl: url,
            notificationUrl: origin + '/api/v1/payment-webhooks/' + data.connectionId,customer },this.runtime.transport);
        } catch (error) {
          result = outcome(error);
        }
        await finishPaymentCheckout(this.auth.database,this.auth.secret,scope,row.id,result);
      }
      return store.detail(row.id);
    });
  }

  @Post('requests/:id/refresh')
  @HttpCode(200)
  refresh(@Req() request: Request,@Param() params: unknown,@Param('id') value: unknown,@Body() body: unknown) {
    return this.run(request,params,async (store) => {
      validate(z.strictObject({}),body);
      const record = validate(id,value);
      const target = await store.lookupRequest(record);
      const connection = await paymentCallbackCredential(this.auth.database,this.auth.secret,target.connectionId);
      assertLive(this.runtime,connection.mode);
      const credential = attributes(connection.credential);
      const signal = credential.provider === 'stripe' ? await refreshStripePayment(credential,target.providerOrder,this.runtime.transport)
        : await refreshPaymobPayment(credential,target.providerOrder,this.runtime.transport);
      await recordPaymentNotice(this.auth.database,connection,signal,'inquiry');
      return store.detail(record);
    });
  }

  @Post('requests/:id/reconcile')
  @HttpCode(200)
  reconcile(@Req() request: Request,@Param() params: unknown,@Param('id') value: unknown,@Body() body: unknown) {
    return this.run(request,params,(store) => store.reconcile(validate(id,value),null,validate(date,body).date));
  }

  @Post('requests/:id/refunds')
  refund(@Req() request: Request,@Param() params: unknown,@Param('id') value: unknown,@Body() body: unknown) {
    return this.run(request,params,async (store,scope) => {
      const record = validate(id,value);
      const data = validate(refund,body);
      assertLive(this.runtime,(await store.detail(record)).connection.mode);
      const row = await store.beginRefund(record,data.amount,data.idempotencyKey);
      if (row.submission) {
        const fields = row.submission;
        let result;
        try {
          result = await requestPaymentRefund(attributes(fields.credential),row.id,fields.transaction,
            fields.amount,fields.currency,this.runtime.transport);
        } catch (error) {
          result = outcome(error);
        }
        await finishPaymentRefund(this.auth.database,scope,row.id,result);
      }
      return store.detail(record);
    });
  }

  @Post('requests/:id/refunds/:refundId/refresh')
  @HttpCode(200)
  refreshRefund(@Req() request: Request,@Param() params: unknown,@Param('id') value: unknown,
    @Param('refundId') refundId: unknown,@Body() body: unknown) {
    return this.run(request,params,async (store,scope) => {
      validate(z.strictObject({}),body);
      const record = validate(id,value);
      const target = validate(id,refundId);
      const row = await store.lookupRefund(record,target);
      if (row.status === 'pending') {
        const connection = await paymentCallbackCredential(this.auth.database,this.auth.secret,row.request.connectionId);
        assertLive(this.runtime,connection.mode);
        const result = await refreshPaymentRefund(attributes(connection.credential),row.providerRefund,row.transaction,
          row.amountMinor,row.request.currency,this.runtime.transport);
        await finishPaymentRefund(this.auth.database,scope,target,result);
      }
      return store.detail(record);
    });
  }

  @Post('requests/:id/refunds/:refundId/reconcile')
  @HttpCode(200)
  reconcileRefund(@Req() request: Request,@Param() params: unknown,@Param('id') value: unknown,
    @Param('refundId') refundId: unknown,@Body() body: unknown) {
    return this.run(request,params,(store) => store.reconcile(validate(id,value),validate(id,refundId),validate(date,body).date));
  }

  private async run<T>(request: Request, params: unknown, task: (store: ReturnType<typeof paymentGatewayStore>,scope: CompanyScope) => Promise<T>) {
    const origin = request.get('origin');
    if ((request.method !== 'GET' || origin) && origin !== this.auth.origins.company) throw new ForbiddenException();
    if (request.method !== 'GET' && !request.is('application/json')) throw new BadRequestException();
    const session = await this.auth.sessions.lookup('company',readCookie(request,'company_access'));
    const context = validate(scope,params);
    return withPaymentErrors(() => task(paymentGatewayStore(this.auth.database,session.identityId,context,this.auth.secret),context));
  }
}

@ApiTags('Payment provider webhooks')
@Controller('payment-webhooks/:connectionId')
export class PaymentWebhookController {
  constructor(@Inject(authService) private readonly auth: AuthRuntime,@Inject(paymentRuntime) private readonly runtime: PaymentRuntime) {}

  @Post()
  @HttpCode(200)
  receive(@Req() request: RawBodyRequest<Request>,@Param('connectionId') input: unknown) {
    return withPaymentErrors(async () => {
      if (!request.is('application/json') || !request.rawBody) throw new BadRequestException();
      const idValue = validate(id,input);
      await this.auth.rate('company','payment-webhook',request,18000);
      const connection = await paymentCallbackCredential(this.auth.database,this.auth.secret,idValue);
      assertLive(this.runtime,connection.mode);
      const credential = attributes(connection.credential);
      const signature = credential.provider === 'stripe' ? request.get('stripe-signature') : request.query.hmac;
      if (typeof signature !== 'string' || signature.length > 4096) throw new ForbiddenException();
      let notice;
      try {
        notice = paymentCallback(credential,request.rawBody,signature);
      } catch {
        throw new ForbiddenException();
      }
      if (notice) {
        if (credential.provider === 'paymob' && notice.state === 'paid') {
          await verifyPaymobPayment(credential,notice,this.runtime.transport);
        }
        const receipt = await recordPaymentNotice(this.auth.database,connection,notice,'callback');
        if (receipt.decision === 'unmatched') throw new ConflictException();
      }
      return { received: true };
    });
  }
}
