import { BadGatewayException, BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get,
  HttpCode, Inject, NotFoundException, Param, Patch, Post, Query, Req, ServiceUnavailableException, type RawBodyRequest } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import { finishPlatformBillingCheckout, OrganizationError, platformBillingAdmin, platformBillingOwner, PlatformPolicyError,
  publicBillingPrices, recordPlatformBillingEvent } from '@erp/database';
import { authOriginAllowed, authService, readCookie, validate, type AuthRuntime } from '../auth/controller.js';
import { openPaymentCheckout, paymentCallback, PaymentProviderError, refreshPaymentRefund, refreshStripePayment,
  requestPaymentRefund } from '../organizations/payment-providers.js';

export const platformBillingRuntime = Symbol('platformBillingRuntime');
type BillingRuntime = { secretKey?: string; webhookSecret?: string; origin?: string; live: boolean; refundsEnabled: boolean; transport: typeof fetch };
const id = z.uuid();
const refundAmount = z.number().int().positive().max(99999999);
const refundRetryWindowMs = 23 * 60 * 60 * 1000;
const couponCode = z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9_-]{0,31}$/);
const page = z.coerce.number().int().min(1).max(10000).default(1);
const price = z.strictObject({ planId: id,code: z.string().trim().regex(/^[A-Z0-9][A-Z0-9_-]{0,31}$/),
  currency: z.enum(['EGP','USD','EUR','GBP','AED','SAR']),amountMinor: z.number().int().min(1).max(99999999),
  interval: z.enum(['monthly','yearly']),trialDays: z.number().int().min(0).max(90),graceDays: z.number().int().min(0).max(30) });

function credentials(runtime: BillingRuntime) {
  if (!runtime.secretKey || !runtime.webhookSecret || !runtime.origin) throw new ServiceUnavailableException('Billing provider is unavailable');
  const mode = runtime.secretKey.split('_')[1] === 'live' ? 'live' as const : 'test' as const;
  if (mode === 'live' && !runtime.live) throw new ServiceUnavailableException('Live payment operations are disabled');
  return { provider: 'stripe' as const,mode,secretKey: runtime.secretKey,webhookSecret: runtime.webhookSecret };
}

async function billingErrors<T>(task: () => Promise<T>) {
  try { return await task(); }
  catch (error) {
    if (error instanceof PaymentProviderError) throw new BadGatewayException();
    if (error instanceof OrganizationError || error instanceof PlatformPolicyError) {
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

async function access(auth: AuthRuntime,request: Request,realm: 'company' | 'platform') {
  const origin = request.get('origin');
  if ((origin || request.method !== 'GET') && !authOriginAllowed(auth,realm,origin)) throw new ForbiddenException();
  if (request.method !== 'GET' && !request.is('application/json')) throw new BadRequestException();
  return realm === 'platform' ? auth.operatorSession(request) : auth.sessions.lookup(realm,readCookie(request,realm + '_access'));
}

@ApiTags('Public subscription prices')
@Controller('public-billing')
export class PlatformBillingPublicController {
  constructor(@Inject(authService) private readonly auth: AuthRuntime) {}

  @Get('prices')
  prices() { return publicBillingPrices(this.auth.database); }
}

@ApiTags('Platform billing')
@Controller('platform/billing')
export class PlatformBillingAdminController {
  constructor(@Inject(authService) private readonly auth: AuthRuntime,@Inject(platformBillingRuntime) private readonly runtime: BillingRuntime) {}

  @Get()
  dashboard(@Req() request: Request,@Query() query: unknown) {
    return this.run(request,async (store) => {
      const result = await store.dashboard(validate(z.strictObject({ page }),query).page);
      const { secretKey,webhookSecret,origin,live,refundsEnabled } = this.runtime;
      const mode = secretKey?.split('_')[1] === 'live' ? 'live' : 'test';
      const refundMode = refundsEnabled && secretKey && webhookSecret && origin && (mode === 'test' || live) ? mode : null;
      return { ...result,refundMode };
    });
  }

  @Post('prices')
  setPrice(@Req() request: Request,@Body() input: unknown) {
    return this.run(request,(store) => store.addPrice(validate(price,input)));
  }

  @Post('coupons')
  addCoupon(@Req() request: Request,@Body() input: unknown) {
    return this.run(request,(store) => {
      const data = validate(z.strictObject({ tenantId: id,priceId: id,code: couponCode,amountMinor: refundAmount,
        expiresAt: z.iso.datetime() }),input);
      return store.addCoupon({ ...data,expiresAt: new Date(data.expiresAt) });
    });
  }

  @Post('events/:id/refunds')
  recordRefund(@Req() request: Request,@Param('id') record: unknown,@Body() input: unknown) {
    return this.run(request,async (store) => {
      const paymentId = validate(id,record);
      const { reference,amountMinor,requestId } = validate(z.strictObject({ reference: z.string().regex(/^re_[A-Za-z0-9_]{1,246}$/),
        amountMinor: refundAmount,requestId: id.optional() }),input);
      const payment = await store.refundPayment(paymentId);
      if (!payment.providerTransaction || amountMinor > payment.amountMinor) throw new ConflictException();
      const config = credentials(this.runtime);
      if (config.mode !== payment.mode) throw new ConflictException();
      const refund = await refreshPaymentRefund(config,reference,payment.providerTransaction,amountMinor,payment.currency,this.runtime.transport);
      if (refund.state !== 'succeeded') throw new ConflictException();
      return store.recordRefund(paymentId,refund.providerRefund,refund.amount,requestId);
    });
  }

  @Post('events/:id/refund-requests')
  requestRefund(@Req() request: Request,@Param('id') record: unknown,@Body() input: unknown) {
    return this.run(request,async (store) => {
      if (!this.runtime.refundsEnabled) throw new ServiceUnavailableException('Refund initiation is disabled');
      const paymentId = validate(id,record);
      const { idempotencyKey,amountMinor } = validate(z.strictObject({ idempotencyKey: id,amountMinor: refundAmount }),input);
      const payment = await store.refundPayment(paymentId);
      const config = credentials(this.runtime);
      if (!payment.providerTransaction || config.mode !== payment.mode) throw new ConflictException();
      const refundRequest = await store.reserveRefund(paymentId,idempotencyKey,amountMinor);
      if (refundRequest.status === 'succeeded' || refundRequest.status === 'failed') return refundRequest;
      if (!refundRequest.providerRefund && Date.now() - refundRequest.createdAt.getTime() >= refundRetryWindowMs) {
        throw new ConflictException('Refund request requires provider reconciliation');
      }
      const refund = refundRequest.providerRefund
        ? await refreshPaymentRefund(config,refundRequest.providerRefund,payment.providerTransaction,amountMinor,payment.currency,this.runtime.transport)
        : await requestPaymentRefund(config,refundRequest.id,payment.providerTransaction,amountMinor,payment.currency,this.runtime.transport);
      if (refund.state !== 'succeeded') return store.updateRefundRequest(paymentId,refundRequest.id,refund.providerRefund,refund.state);
      await store.recordRefund(paymentId,refund.providerRefund,refund.amount,refundRequest.id);
      return { ...refundRequest,providerRefund: refund.providerRefund,status: 'succeeded' };
    });
  }

  @Patch('prices/:id')
  publishPrice(@Req() request: Request,@Param('id') record: unknown,@Body() input: unknown) {
    return this.run(request,(store) => store.publishPrice(validate(id,record),validate(z.strictObject({ active: z.boolean() }),input).active));
  }

  private async run<T>(request: Request,task: (store: ReturnType<typeof platformBillingAdmin>) => Promise<T>) {
    const session = await access(this.auth,request,'platform');
    return billingErrors(() => task(platformBillingAdmin(this.auth.database,session.identityId)));
  }
}

@ApiTags('Tenant subscription billing')
@Controller('workspace/billing')
export class PlatformBillingOwnerController {
  constructor(@Inject(authService) private readonly auth: AuthRuntime,@Inject(platformBillingRuntime) private readonly runtime: BillingRuntime) {}

  @Get()
  detail(@Req() request: Request) {
    return this.run(request,async (store) => {
      const [subscriptions,organizations,exportOrganizations,prices] = await Promise.all([
        store.subscriptions(),store.enrollmentOrganizations(),store.exportOrganizations(),publicBillingPrices(this.auth.database),
      ]);
      return { subscriptions,organizations,exportOrganizations,prices,checkoutAvailable: Boolean(this.runtime.origin && this.runtime.secretKey &&
        this.runtime.webhookSecret && (this.runtime.live || this.runtime.secretKey.includes('_test_'))) };
    });
  }

  @Post(':tenantId/start')
  start(@Req() request: Request,@Param('tenantId') tenant: unknown,@Body() input: unknown) {
    return this.run(request,(store) => store.start(validate(id,tenant),validate(z.strictObject({ priceId: id }),input).priceId));
  }

  @Patch(':tenantId/subscription')
  manage(@Req() request: Request,@Param('tenantId') tenant: unknown,@Body() input: unknown) {
    return this.run(request,(store) => {
      const data = validate(z.discriminatedUnion('action',[
        z.strictObject({ action: z.literal('cancel') }),z.strictObject({ action: z.literal('resume') }),
        z.strictObject({ action: z.literal('schedule'),priceId: id }),
      ]),input);
      return store.manage(validate(id,tenant),data.action,data.action === 'schedule' ? data.priceId : null);
    });
  }

  @Get(':tenantId/invoices')
  invoices(@Req() request: Request,@Param('tenantId') tenant: unknown,@Query() query: unknown) {
    return this.run(request,(store) => store.invoices(validate(id,tenant),validate(z.strictObject({ page }),query).page));
  }

  @Get(':tenantId/organization-export')
  organizationExport(@Req() request: Request,@Param('tenantId') tenant: unknown) {
    return this.run(request,async (store) => {
      await this.auth.rate('company','billing-organization-export',request,30);
      return store.exportOrganization(validate(id,tenant));
    });
  }

  @Post(':tenantId/invoices')
  issue(@Req() request: Request,@Param('tenantId') tenant: unknown,@Body() input: unknown) {
    return this.run(request,(store) => {
      const { code } = validate(z.strictObject({ code: couponCode.optional() }),input);
      return store.prepare(validate(id,tenant),code);
    });
  }

  @Post(':tenantId/invoices/:invoiceId/checkout')
  checkout(@Req() request: Request,@Param('tenantId') tenant: unknown,@Param('invoiceId') invoice: unknown,@Body() input: unknown) {
    return this.run(request,async (store) => {
      const who = validate(id,tenant);
      const invoiceId = validate(id,invoice);
      const provider = credentials(this.runtime);
      const data = validate(z.strictObject({ idempotencyKey: id }),input);
      const attempt = await store.claim(who,invoiceId,data.idempotencyKey,provider);
      if (attempt.fresh) {
        const returnUrl = new URL('/billing',this.auth.origins.company).href;
        let outcome;
        try {
          outcome = await openPaymentCheckout(provider,{ id: attempt.id,amount: attempt.amount_minor,currency: attempt.currency_code,
            description: 'ERP subscription ' + attempt.number,successUrl: returnUrl,cancelUrl: returnUrl,
            notificationUrl: this.runtime.origin + '/api/v1/platform-billing-webhook' },this.runtime.transport);
        } catch (error) {
          const reason = error instanceof PaymentProviderError ? error.category : 'unconfirmed';
          outcome = { error: reason,definite: reason === 'rejected' };
        }
        await finishPlatformBillingCheckout(this.auth.database,this.auth.secret,who,attempt.id,outcome);
      }
      return store.checkout(who,attempt.id);
    });
  }

  @Post(':tenantId/checkouts/:checkoutId/refresh')
  @HttpCode(200)
  refresh(@Req() request: Request,@Param('tenantId') tenant: unknown,@Param('checkoutId') input: unknown,@Body() body: unknown) {
    return this.run(request,async (store) => {
      validate(z.strictObject({}),body);
      const who = validate(id,tenant);
      const record = validate(id,input);
      const row = await store.checkout(who,record);
      const provider = credentials(this.runtime);
      if (row.provider !== provider.provider || row.mode !== provider.mode || !row.providerOrder) throw new ConflictException();
      const notice = await refreshStripePayment(provider,row.providerOrder,this.runtime.transport);
      await recordPlatformBillingEvent(this.auth.database,provider,notice);
      return store.checkout(who,record);
    });
  }

  private async run<T>(request: Request,task: (store: ReturnType<typeof platformBillingOwner>) => Promise<T>) {
    const session = await access(this.auth,request,'company');
    return billingErrors(() => task(platformBillingOwner(this.auth.database,session.identityId,this.auth.secret)));
  }
}

@ApiTags('Platform billing webhook')
@Controller('platform-billing-webhook')
export class PlatformBillingWebhookController {
  constructor(@Inject(authService) private readonly auth: AuthRuntime,@Inject(platformBillingRuntime) private readonly runtime: BillingRuntime) {}

  @Post()
  @HttpCode(200)
  receive(@Req() request: RawBodyRequest<Request>) {
    return billingErrors(async () => {
      if (!request.is('application/json') || !request.rawBody) throw new BadRequestException();
      await this.auth.rate('platform','billing-webhook',request,18000);
      const config = credentials(this.runtime);
      const signature = request.get('stripe-signature');
      if (!signature || signature.length > 4096) throw new ForbiddenException();
      let notice;
      try { notice = paymentCallback(config,request.rawBody,signature); }
      catch { throw new ForbiddenException(); }
      if (notice) {
        const received = await recordPlatformBillingEvent(this.auth.database,config,notice);
        if (received.decision === 'unmatched') throw new ConflictException();
      }
      return { received: true };
    });
  }
}
