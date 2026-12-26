import {
  BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Inject,
  NotFoundException, Param, Patch, Post, Query, Req,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import { crmStore, OrganizationError } from '@erp/database';
import { authService, readCookie, validate, type AuthRuntime } from '../auth/controller.js';

const id = z.uuid();
const scope = z.object({ tenantId: id, companyId: id });
const label = (max: number) => z.string().trim().min(1).max(max);
const name = label(160);
const price = z.string().regex(/^\d{1,16}(?:\.\d{1,4})?$/);
const currency = z.string().trim().toUpperCase().refine((value) => Intl.supportedValuesOf('currency').includes(value));
const day = z.iso.date();
const moment = z.iso.datetime({ offset: true }).nullable().default(null);
const page = z.coerce.number().int().min(1).max(10000).default(1);
const search = z.string().trim().max(120).optional();
const leadStatus = z.enum(['new','qualified','disqualified']);
const reference = z.strictObject({ code: label(32).toUpperCase().regex(/^[A-Z0-9][A-Z0-9_-]*$/), name: label(120), active: z.boolean().default(true) });
const definition = z.enum(['sources','segments','pipelines']);
const stage = z.strictObject({ name: label(120), position: z.number().int().positive().max(1000), probability: price.refine((value) => Number(value) <= 100),
  outcome: z.enum(['open','won','lost']) });
const profile = {
  name, assignedToId: id.optional(), sourceId: id.nullable(), companyName: name.nullable(), email: z.email().max(254).nullable(),
  phone: label(32).nullable(), taxNumber: label(64).nullable(),
};
const lead = z.strictObject({ ...profile, branchId: id, sourceId: profile.sourceId.default(null), companyName: profile.companyName.default(null),
  email: profile.email.default(null), phone: profile.phone.default(null), taxNumber: profile.taxNumber.default(null) });
const editLead = z.strictObject({ ...profile, status: leadStatus }).partial();
const forecast = z.strictObject({ from: day, to: day, branchId: id.optional() }).refine(({ from, to }) => from <= to);
const opportunity = z.strictObject({ branchId: id, assignedToId: id.optional(), leadId: id.nullable().default(null), contactId: id.nullable().default(null),
  pipelineId: id, stageId: id, title: name, expectedAmount: price, currency, expectedClose: day,
}).refine(({ leadId, contactId }) => Boolean(leadId) !== Boolean(contactId));
const opportunityUpdate = z.strictObject({ assignedToId: id, stageId: id, title: name, expectedAmount: price, currency, expectedClose: day }).partial();
const activity = z.strictObject({ branchId: id, assignedToId: id.optional(), leadId: id.nullable().default(null), opportunityId: id.nullable().default(null),
  kind: z.enum(['call','meeting','task','note']), subject: name, body: label(2000).nullable().default(null), dueAt: moment, remindAt: moment,
}).refine((item) => Boolean(item.leadId) !== Boolean(item.opportunityId) &&
  (!['task','meeting'].includes(item.kind) || item.dueAt !== null) &&
  (!item.remindAt || Boolean(item.dueAt && Date.parse(item.remindAt) <= Date.parse(item.dueAt))));
const quote = z.strictObject({
  idempotencyKey: id, date: day, validThrough: day, priceListId: id.nullable().default(null), notes: label(500).nullable().default(null),
  lines: z.array(z.strictObject({ productId: id, unitId: id, unitPrice: price, discountPercent: price.refine((value) => Number(value) <= 100).default('0'),
    quantity: z.string().regex(/^\d{1,15}(?:\.\d{1,6})?$/).refine((value) => /[1-9]/.test(value)) })).min(1).max(100),
}).refine((item) => item.date <= item.validThrough);

@ApiTags('CRM')
@Controller('workspace/tenants/:tenantId/companies/:companyId/crm')
export class CrmController {
  constructor(@Inject(authService) private readonly auth: AuthRuntime) {}

  @Get('setup')
  setup(@Req() request: Request, @Param() params: unknown) {
    return this.run(request, params, (store) => store.setup());
  }

  @Post('configuration/:kind')
  definition(@Req() request: Request, @Param() params: unknown, @Param('kind') kind: unknown, @Body() body: unknown) {
    return this.run(request, params, (store) => store.definition(validate(definition, kind), validate(reference, body)));
  }

  @Patch('configuration/:kind/:id')
  updateDefinition(@Req() request: Request, @Param() params: unknown, @Param('kind') kind: unknown, @Param('id') record: unknown, @Body() body: unknown) {
    return this.run(request, params, (store) => store.definition(validate(definition, kind), validate(reference, body), validate(id, record)));
  }

  @Post('pipelines/:id/stages')
  stage(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown, @Body() body: unknown) {
    return this.run(request, params, (store) => store.stage(validate(id, record), validate(stage, body)));
  }

  @Get('members')
  members(@Req() request: Request, @Param() params: unknown, @Query() input: unknown) {
    return this.run(request, params, (store) => store.members(validate(z.strictObject({ branchId: id }), input).branchId));
  }

  @Get('options/:kind')
  options(@Req() request: Request, @Param() params: unknown, @Param('kind') kind: unknown, @Query() input: unknown) {
    return this.run(request, params, (store) => {
      const query = validate(z.strictObject({ branchId: id, search }), input);
      return validate(z.enum(['customers','products']), kind) === 'customers'
        ? store.customers(query.branchId, query.search ?? '') : store.products(query.branchId, query.search ?? '');
    });
  }

  @Get('leads')
  leads(@Req() request: Request, @Param() params: unknown, @Query() input: unknown) {
    return this.run(request, params, (store) => store.leads(validate(z.strictObject({
      page, branchId: id.optional(), segmentId: id.optional(), status: z.enum(['new','qualified','disqualified','converted']).optional(), search,
    }), input)));
  }

  @Get('leads/:id')
  lead(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown) {
    return this.run(request, params, (store) => store.lead(validate(id, record)));
  }

  @Post('leads')
  createLead(@Req() request: Request, @Param() params: unknown, @Body() body: unknown) {
    return this.run(request, params, (store) => store.addLead(validate(lead, body)));
  }

  @Patch('leads/:id')
  editLead(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown, @Body() body: unknown) {
    return this.run(request, params, (store) => store.updateLead(validate(id, record), validate(editLead, body)));
  }

  @Patch('leads/:id/segments/:segmentId')
  segment(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown, @Param('segmentId') member: unknown, @Body() body: unknown) {
    return this.run(request, params, (store) => store.segment(validate(id, record), validate(id, member),
      validate(z.strictObject({ included: z.boolean() }), body).included));
  }

  @Post('leads/:id/convert')
  convert(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown) {
    return this.run(request, params, (store) => store.convertLead(validate(id, record)));
  }

  @Get('opportunities')
  opportunities(@Req() request: Request, @Param() params: unknown, @Query() input: unknown) {
    return this.run(request, params, (store) => store.opportunities(validate(z.strictObject({
      page, branchId: id.optional(), pipelineId: id.optional(), stageId: id.optional(), search,
    }), input)));
  }

  @Get('opportunities/:id')
  opportunity(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown) {
    return this.run(request, params, (store) => store.opportunity(validate(id, record)));
  }

  @Post('opportunities')
  createOpportunity(@Req() request: Request, @Param() params: unknown, @Body() body: unknown) {
    return this.run(request, params, (store) => store.addOpportunity(validate(opportunity, body)));
  }

  @Patch('opportunities/:id')
  editOpportunity(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown, @Body() body: unknown) {
    return this.run(request, params, (store) => store.updateOpportunity(validate(id, record), validate(opportunityUpdate, body)));
  }

  @Post('opportunities/:id/quote')
  quote(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown, @Body() body: unknown) {
    return this.run(request, params, (store) => store.quote(validate(id, record), validate(quote, body)));
  }

  @Get('activities')
  activities(@Req() request: Request, @Param() params: unknown, @Query() input: unknown) {
    return this.run(request, params, (store) => {
      const { reminders, ...query } = validate(z.strictObject({ page, branchId: id.optional(), leadId: id.optional(),
        opportunityId: id.optional(), reminders: z.enum(['true','false']).default('false') }), input);
      return store.activities({ ...query, reminders: reminders === 'true' });
    });
  }

  @Post('activities')
  activity(@Req() request: Request, @Param() params: unknown, @Body() body: unknown) {
    return this.run(request, params, (store) => store.addActivity(validate(activity, body)));
  }

  @Patch('activities/:id/complete')
  complete(@Req() request: Request, @Param() params: unknown, @Param('id') record: unknown) {
    return this.run(request, params, (store) => store.completeActivity(validate(id, record)));
  }

  @Get('forecast')
  forecast(@Req() request: Request, @Param() params: unknown, @Query() input: unknown) {
    return this.run(request, params, async (store) => {
      const query = validate(forecast, input);
      const report = await store.forecast(query.from, query.to, query.branchId);
      return report.monthly;
    });
  }

  @Get('forecast/detail')
  forecastDetail(@Req() request: Request, @Param() params: unknown, @Query() input: unknown) {
    return this.run(request, params, (store) => {
      const query = validate(forecast, input);
      return store.forecast(query.from, query.to, query.branchId, true);
    });
  }

  private async run<T>(request: Request, params: unknown, task: (store: ReturnType<typeof crmStore>) => Promise<T>) {
    const origin = request.get('origin');
    const read = request.method === 'GET';
    if ((!read || origin) && origin !== this.auth.origins.company) throw new ForbiddenException();
    if (!read && !request.is('application/json')) throw new BadRequestException();
    const session = await this.auth.sessions.lookup('company', readCookie(request, 'company_access'));
    try {
      return await task(crmStore(this.auth.database, session.identityId, validate(scope, params)));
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
