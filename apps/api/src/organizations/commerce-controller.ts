import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, Inject,
  NotFoundException, Param, Patch, Post, Query, Req, type RawBodyRequest } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import { acceptCommerceWebhook, authenticateCommerce, commerceStore, OrganizationError, readCommerceFeed } from '@erp/database';
import { authService, readCookie, validate, type AuthRuntime } from '../auth/controller.js';

const id = z.uuid();
const scope = z.object({ tenantId: id, companyId: id });
const recordId = z.string().trim().min(1).max(96);
const name = (max: number) => z.string().trim().min(1).max(max);
const quantity = z.string().regex(/^\d{1,15}(?:\.\d{1,6})?$/).refine((value) => /[1-9]/.test(value));
const money = z.string().regex(/^\d{1,16}(?:\.\d{1,4})?$/);
const page = z.strictObject({ page: z.coerce.number().int().min(1).max(10_000).default(1) });
const settings = z.strictObject({ name: name(120), locationId: id, priceListId: id, active: z.boolean().default(true) });
const signingKey = z.string().regex(/^[A-Za-z0-9_-]{43,128}$/);
const create = settings.extend({ branchId: id, code: z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9_-]{0,23}$/),
  provider: z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9-]{0,31}$/), signingKey });
const update = settings.extend({ version: z.number().int().min(1).max(2_147_483_646), signingKey: signingKey.optional() });
const webhook = z.discriminatedUnion('topic', [
  z.strictObject({ topic: z.literal('order.created'), data: z.strictObject({ externalId: recordId, date: z.iso.date(),
    currency: z.string().regex(/^[A-Z]{3}$/), customer: z.strictObject({ externalId: recordId, name: name(160),
      email: z.email().max(254).nullable().default(null), phone: name(32).nullable().default(null) }),
    lines: z.array(z.strictObject({ sku: name(48), quantity, unitPrice: money })).min(1).max(100) }) }),
  z.strictObject({ topic: z.literal('refund.created'), data: z.strictObject({ externalId: recordId, orderExternalId: recordId,
    invoiceId: id, date: z.iso.date(), amount: money, lines: z.array(z.strictObject({ lineId: id, quantity })).min(1).max(100) }) }),
]);
const feed = z.discriminatedUnion('topic', [
  z.strictObject({ topic: z.literal('catalog.snapshot'), requestId: id, after: name(48).nullable().default(null) }),
  z.strictObject({ topic: z.literal('order.status'), requestId: id, externalId: recordId }),
]);

async function withCommerceErrors<T>(task: () => Promise<T>) {
  try {
    return await task();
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

@ApiTags('E-commerce connections')
@Controller('workspace/tenants/:tenantId/companies/:companyId/commerce')
export class CommerceController {
  constructor(@Inject(authService) private readonly auth: AuthRuntime) {}

  @Get('setup')
  setup(@Req() request: Request, @Param() params: unknown) {
    return this.run(request, params, (store) => store.setup());
  }

  @Get('options')
  options(@Req() request: Request, @Param() params: unknown, @Query() input: unknown) {
    return this.run(request, params, (store) => store.options(validate(z.strictObject({ branchId: id }), input).branchId));
  }

  @Post('connections')
  create(@Req() request: Request, @Param() params: unknown, @Body() input: unknown) {
    return this.run(request, params, (store) => store.create(validate(create, input)));
  }

  @Patch('connections/:id')
  update(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown, @Body() input: unknown) {
    return this.run(request, params, (store) => store.update(validate(id, record), validate(update, input)));
  }

  @Get('connections/:id/events')
  events(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown, @Query() query: unknown) {
    return this.run(request, params, (store) => store.events(validate(id, record), validate(page, query).page));
  }

  @Patch('connections/:id/events/:eventId/retry')
  retry(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown, @Param('eventId') event: unknown, @Body() input: unknown) {
    return this.run(request, params, (store) => {
      validate(z.strictObject({}), input);
      return store.retry(validate(id, record), validate(id, event));
    });
  }

  private async run<T>(request: Request, params: unknown, operation: (store: ReturnType<typeof commerceStore>) => Promise<T>) {
    const origin = request.get('origin');
    if ((request.method !== 'GET' || origin) && origin !== this.auth.origins.company) throw new ForbiddenException();
    if (request.method !== 'GET' && !request.is('application/json')) throw new BadRequestException();
    const session = await this.auth.sessions.lookup('company', readCookie(request, 'company_access'));
    return withCommerceErrors(() => operation(commerceStore(this.auth.database, session.identityId, validate(scope, params), this.auth.secret)));
  }
}

@ApiTags('E-commerce provider protocol')
@Controller('commerce/:connectionId')
export class CommerceProviderController {
  constructor(@Inject(authService) private readonly auth: AuthRuntime) {}

  @Post('webhook')
  @HttpCode(202)
  receive(@Req() request: RawBodyRequest<Request>, @Param('connectionId') input: unknown, @Body() body: unknown) {
    return withCommerceErrors(async () => {
      const connection = await this.authenticate(request, input);
      return acceptCommerceWebhook(this.auth.database, connection, validate(webhook, body));
    });
  }

  @Post('feed')
  @HttpCode(200)
  feed(@Req() request: RawBodyRequest<Request>, @Param('connectionId') input: unknown, @Body() body: unknown) {
    return withCommerceErrors(async () => {
      const connection = await this.authenticate(request, input);
      return readCommerceFeed(this.auth.database, connection, validate(feed, body));
    });
  }

  private authenticate(request: RawBodyRequest<Request>, input: unknown) {
    if (!request.is('application/json') || !request.rawBody) throw new BadRequestException();
    return authenticateCommerce(this.auth.database, this.auth.secret, validate(id, input),
      request.get('x-erp-timestamp') ?? '', request.get('x-erp-signature') ?? '', request.rawBody);
  }
}
