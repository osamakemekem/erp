import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Inject,
  NotFoundException, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import { OrganizationError, productionPlanning, productionPosting } from '@erp/database';
import { authService, readCookie, validate, type AuthRuntime } from '../auth/controller.js';

const id = z.uuid();
const scope = z.object({ tenantId: id, companyId: id });
const name = (max: number) => z.string().trim().min(1).max(max);
const code = name(24).toUpperCase().regex(/^[A-Z0-9][A-Z0-9_-]{0,23}$/);
const label = { code, name: name(120) };
const date = z.iso.date();
const moment = z.iso.datetime({ offset: true });
const quantity = z.string().regex(/^\d{1,15}(?:\.\d{1,6})?$/).refine((value) => /[1-9]/.test(value));
const amount = z.string().regex(/^\d{1,15}(?:\.\d{1,4})?$/);
const profile = z.strictObject({ ...label, branchId: id, materialLocationId: id, outputLocationId: id, journalId: id,
  wipAccountId: id, laborAccountId: id, overheadAccountId: id, scrapAccountId: id });
const center = z.strictObject({ name: name(120), parallelSlots: z.number().int().min(1).max(50).default(1),
  hourlyLabor: amount, hourlyOverhead: amount, active: z.boolean().default(true) });
const bom = z.strictObject({ ...label, branchId: id, productId: id, version: z.number().int().min(1).max(2_147_483_646), batchQuantity: quantity });
const bomLine = z.strictObject({ productId: id, kind: z.enum(['material','byproduct']), quantity, allocationPercent: amount.default('0') });
const routing = z.strictObject({ centerId: id, name: name(120), sequence: z.number().int().min(1).max(1000),
  minutesPerBatch: z.number().int().min(1).max(100_800), setupMinutes: z.number().int().min(0).max(100_800).default(0) });
const order = z.strictObject({ ...label, bomId: id, profileId: id, scheduledStart: moment, target: quantity, idempotencyKey: id });
const list = z.strictObject({ branchId: id.optional(), page: z.coerce.number().int().min(1).max(10000).default(1) });
const header = z.strictObject({ date, reference: name(80), idempotencyKey: id });
const trace = z.array(z.strictObject({ code: name(64), quantity, expiresOn: date.optional() })).max(100).default([]);
const reserve = header.extend({ lines: z.array(z.strictObject({ materialId: id, quantity })).min(1).max(100) });
const move = header.extend({ lines: z.array(z.strictObject({ reservationId: id, quantity, traceInputs: trace })).min(1).max(100) });
const work = header.extend({ stepId: id, minutes: z.number().int().min(1).max(10_080) });
const inspection = z.strictObject({ date, reference: name(80), checkName: name(120), quantity, passed: z.boolean(),
  notes: name(500).nullable().default(null) });
const output = header.extend({ inspectionId: id, traceInputs: trace,
  byproducts: z.array(z.strictObject({ productId: id, quantity, traceInputs: trace })).max(100).default([]) })
  .refine(({ byproducts }) => new Set(byproducts.map((item) => item.productId)).size === byproducts.length);

@ApiTags('Manufacturing')
@Controller('workspace/tenants/:tenantId/companies/:companyId/manufacturing')
export class ManufacturingController {
  constructor(@Inject(authService) private readonly auth: AuthRuntime) {}

  @Get('setup')
  setup(@Req() request: Request, @Param() params: unknown) {
    return this.run(request, params, ({ planning }) => planning.setup());
  }

  @Post('profiles')
  addProfile(@Req() request: Request, @Param() params: unknown, @Body() input: unknown) {
    return this.run(request, params, ({ planning }) => planning.profile(validate(profile, input)));
  }

  @Post('centers')
  addCenter(@Req() request: Request, @Param() params: unknown, @Body() input: unknown) {
    return this.run(request, params, ({ planning }) => planning.center(validate(center.extend({ branchId: id, code }), input)));
  }

  @Patch('centers/:id')
  updateCenter(@Req() request: Request, @Param() params: unknown, @Param('id') target: unknown, @Body() input: unknown) {
    return this.run(request, params, ({ planning }) => planning.updateCenter(validate(id, target),validate(center, input)));
  }

  @Get('boms')
  boms(@Req() request: Request, @Param() params: unknown, @Query() input: unknown) {
    return this.run(request, params, ({ planning }) => planning.boms(validate(z.strictObject({ branchId: id.optional() }), input).branchId));
  }

  @Post('boms')
  addBom(@Req() request: Request, @Param() params: unknown, @Body() input: unknown) {
    return this.run(request, params, ({ planning }) => planning.bom(validate(bom, input)));
  }

  @Post('boms/:id/lines')
  line(@Req() request: Request, @Param() params: unknown, @Param('id') target: unknown, @Body() input: unknown) {
    return this.run(request, params, ({ planning }) => planning.line(validate(id, target),validate(bomLine, input)));
  }

  @Post('boms/:id/routing')
  route(@Req() request: Request, @Param() params: unknown, @Param('id') target: unknown, @Body() input: unknown) {
    return this.run(request, params, ({ planning }) => planning.routing(validate(id, target),validate(routing, input)));
  }

  @Patch('boms/:id/:resource/:record/remove')
  remove(@Req() request: Request, @Param() params: unknown, @Param('id') target: unknown, @Param('resource') resource: unknown, @Param('record') record: unknown) {
    return this.run(request, params, ({ planning }) => planning.remove(validate(id, target),validate(id, record),validate(z.enum(['line','routing']), resource)));
  }

  @Patch('boms/:id/activate')
  activate(@Req() request: Request, @Param() params: unknown, @Param('id') target: unknown) {
    return this.run(request, params, ({ planning }) => planning.activate(validate(id, target)));
  }

  @Get('boms/:id/plan')
  materialPlan(@Req() request: Request, @Param() params: unknown, @Param('id') target: unknown, @Query() input: unknown) {
    return this.run(request, params, ({ planning }) => {
      const fields = validate(z.strictObject({ profileId: id, target: quantity }), input);
      return planning.plan(validate(id, target),fields.profileId,fields.target);
    });
  }

  @Get('orders')
  orders(@Req() request: Request, @Param() params: unknown, @Query() input: unknown) {
    return this.run(request, params, ({ planning }) => {
      const fields = validate(list,input);
      return planning.orders(fields.page,fields.branchId);
    });
  }

  @Post('orders')
  createOrder(@Req() request: Request, @Param() params: unknown, @Body() input: unknown) {
    return this.run(request, params, ({ planning }) => planning.create(validate(order, input)));
  }

  @Get('orders/:id')
  detail(@Req() request: Request, @Param() params: unknown, @Param('id') target: unknown) {
    return this.run(request, params, ({ planning }) => planning.detail(validate(id, target)));
  }

  @Patch('orders/:id/schedule')
  schedule(@Req() request: Request, @Param() params: unknown, @Param('id') target: unknown, @Body() input: unknown) {
    return this.run(request, params, ({ planning }) => planning.reschedule(validate(id, target),validate(z.strictObject({ scheduledStart: moment }), input).scheduledStart));
  }

  @Patch('orders/:id/release')
  release(@Req() request: Request, @Param() params: unknown, @Param('id') target: unknown) {
    return this.run(request, params, ({ planning }) => planning.release(validate(id, target)));
  }

  @Post('orders/:id/reservations')
  reserve(@Req() request: Request, @Param() params: unknown, @Param('id') target: unknown, @Body() input: unknown) {
    return this.run(request, params, ({ posting }) => posting.reserve(validate(id, target),validate(reserve, input)));
  }

  @Post('orders/:id/consumption')
  consume(@Req() request: Request, @Param() params: unknown, @Param('id') target: unknown, @Body() input: unknown) {
    return this.run(request, params, ({ posting }) => posting.move(validate(id, target),'consume',validate(move, input)));
  }

  @Post('orders/:id/waste')
  waste(@Req() request: Request, @Param() params: unknown, @Param('id') target: unknown, @Body() input: unknown) {
    return this.run(request, params, ({ posting }) => posting.move(validate(id, target),'waste',validate(move, input)));
  }

  @Post('orders/:id/work')
  work(@Req() request: Request, @Param() params: unknown, @Param('id') target: unknown, @Body() input: unknown) {
    return this.run(request, params, ({ posting }) => posting.time(validate(id, target),validate(work, input)));
  }

  @Post('orders/:id/inspections')
  inspect(@Req() request: Request, @Param() params: unknown, @Param('id') target: unknown, @Body() input: unknown) {
    return this.run(request, params, ({ posting }) => posting.inspect(validate(id, target),validate(inspection, input)));
  }

  @Post('orders/:id/output')
  output(@Req() request: Request, @Param() params: unknown, @Param('id') target: unknown, @Body() input: unknown) {
    return this.run(request, params, ({ posting }) => posting.output(validate(id, target),validate(output, input)));
  }

  @Patch('orders/:id/close')
  close(@Req() request: Request, @Param() params: unknown, @Param('id') target: unknown, @Body() input: unknown) {
    return this.run(request, params, ({ posting }) => posting.close(validate(id, target),'close',validate(header, input)));
  }

  @Patch('orders/:id/cancel')
  cancel(@Req() request: Request, @Param() params: unknown, @Param('id') target: unknown, @Body() input: unknown) {
    return this.run(request, params, ({ posting }) => posting.close(validate(id, target),'cancel',validate(header, input)));
  }

  private async run<T>(request: Request, params: unknown, operation: (services: {
    planning: ReturnType<typeof productionPlanning>; posting: ReturnType<typeof productionPosting>;
  }) => Promise<T>) {
    const origin = request.get('origin');
    if ((request.method !== 'GET' || origin) && origin !== this.auth.origins.company) throw new ForbiddenException();
    if (request.method !== 'GET' && !request.is('application/json')) throw new BadRequestException();
    const session = await this.auth.sessions.lookup('company', readCookie(request, 'company_access'));
    const context = validate(scope, params);
    try {
      return await operation({ planning: productionPlanning(this.auth.database,session.identityId,context),
        posting: productionPosting(this.auth.database,session.identityId,context) });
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
