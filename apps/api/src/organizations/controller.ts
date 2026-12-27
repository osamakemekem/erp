import {
  BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get,
  Inject, NotFoundException, Param, Patch, Post, Put, Query, Req, ServiceUnavailableException,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { OrganizationError, organizationStore } from '@erp/database';
import { organizationExportJob } from '@erp/queue';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { authService, readCookie, validate, type AuthRuntime } from '../auth/controller.js';

const id = z.uuid();
const name = z.string().trim().min(1).max(120);
const code = z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9_-]{0,19}$/);
const currencies = new Set(Intl.supportedValuesOf('currency'));
const timeZone = z.string().trim().max(64).refine((value) => {
  if (!/^[A-Za-z]+(?:\/[A-Za-z0-9_+.-]+)*$/.test(value)) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
});
const branchForm = z.strictObject({ name, code });
const companyForm = branchForm.extend({
  baseCurrency: z.string().trim().toUpperCase().refine((value) => currencies.has(value)),
  timeZone,
  fiscalStartMonth: z.number().int().min(1).max(12),
});
const companyScope = z.object({ tenantId: id, companyId: id });
const tradingIdentifier = z.string().trim().min(1).max(64)
  .refine((value) => [...value].every((character) => character.charCodeAt(0) >= 32 && character.charCodeAt(0) !== 127))
  .nullable().optional();
const addressValue = (max: number) => z.string().trim().min(1).max(max)
  .refine((value) => [...value].every((character) => character.charCodeAt(0) >= 32 && character.charCodeAt(0) !== 127))
  .nullable().optional();
const addressForm = {
  addressStreet: addressValue(160),
  addressDistrict: addressValue(120),
  addressCity: addressValue(120),
  addressBuilding: addressValue(24),
  addressPostalCode: addressValue(24),
  addressAdditionalNumber: addressValue(24),
};
const branchUpdate = branchForm.extend(addressForm);
const companyUpdate = companyForm.extend({
  ...addressForm,
  commercialRegistration: tradingIdentifier,
  taxRegistration: tradingIdentifier,
});
const workspaceScope = companyScope.strict().extend({ branchId: id.nullable() });
const onboarding = z.strictObject({ idempotencyKey: id, tenantName: name, company: companyForm, branch: branchForm,priceId: id.optional() });
const supportQuery = z.strictObject({ page: z.coerce.number().int().min(1).max(10000).default(1) });
const supportBody = z.strictObject({
  idempotencyKey: id, title: z.string().trim().min(1).max(160),
  message: z.string().trim().min(1).max(2000),
}).refine(({ title, message }) => !title.includes('\0') && !message.includes('\0'));
const checkpointCode = z.enum(['company', 'access', 'masterData', 'ledger', 'stock', 'trade', 'reconciliation']);
const checkpointBody = z.strictObject({ reviewed: z.boolean(), reference: z.string().trim().max(160)
  .refine((value) => !value.includes('\0')).nullable().default(null) });

@ApiTags('Organizations')
@Controller('workspace')
export class OrganizationsController {
  constructor(@Inject(authService) private readonly auth: AuthRuntime) {}

  @Get()
  workspace(@Req() request: Request) {
    return this.run(request, (store) => store.workspace());
  }

  @Post('onboarding')
  onboard(@Req() request: Request, @Body() body: unknown) {
    return this.run(request, async (store, session) => {
      await this.auth.rate('company', 'tenant-onboarding', request, 20);
      return store.onboard(validate(onboarding, body), session.email);
    });
  }

  @Put('selection')
  selection(@Req() request: Request, @Body() body: unknown) {
    return this.run(request, (store) => store.select(validate(workspaceScope, body)));
  }

  @Get('tenants/:tenantId/companies/:companyId')
  company(@Req() request: Request, @Param() params: unknown) {
    return this.run(request, (store) => store.company(validate(companyScope, params)));
  }

  @Get('tenants/:tenantId/companies/:companyId/support')
  supportCases(@Req() request: Request, @Param() params: unknown, @Query() query: unknown) {
    return this.run(request, (store) => store.supportCases(validate(companyScope, params), validate(supportQuery, query).page));
  }

  @Get('tenants/:tenantId/companies/:companyId/onboarding-checkpoints')
  onboardingCheckpoints(@Req() request: Request, @Param() params: unknown) {
    return this.run(request, (store) => store.onboardingCheckpoints(validate(companyScope, params)));
  }

  @Put('tenants/:tenantId/companies/:companyId/onboarding-checkpoints/:code')
  reviewOnboarding(@Req() request: Request, @Param() params: unknown, @Param('code') key: string, @Body() body: unknown) {
    return this.run(request, (store) => {
      const { reviewed, reference } = validate(checkpointBody, body);
      return store.reviewOnboarding(validate(companyScope, params), validate(checkpointCode, key), reviewed, reference);
    });
  }

  @Post('tenants/:tenantId/companies/:companyId/support')
  openSupport(@Req() request: Request, @Param() params: unknown, @Body() body: unknown) {
    return this.run(request, (store) => store.openSupport(validate(companyScope, params), validate(supportBody, body)));
  }

  @Get('tenants/:tenantId/companies/:companyId/export')
  async exportCompany(@Req() request: Request, @Param() params: unknown) {
    return this.run(request, (store) => store.exportCompany(validate(companyScope, params)));
  }

  @Post('tenants/:tenantId/companies/:companyId/export-jobs')
  queueExport(@Req() request: Request, @Param() params: unknown, @Body() body: unknown) {
    return this.run(request, async (store, session) => {
      validate(z.strictObject({}), body);
      const scope = validate(companyScope, params);
      await this.auth.rate('company', 'organization-export', request, 30);
      await store.exportCompany(scope);
      const queue = this.auth.organizationExports;
      if (!queue) throw new ServiceUnavailableException();
      const jobId = randomUUID();
      await queue.add(organizationExportJob, { actorId: session.actorId, sessionId: session.sessionId, ...scope }, { jobId })
        .catch(() => { throw new ServiceUnavailableException(); });
      return { jobId };
    });
  }

  @Get('tenants/:tenantId/companies/:companyId/export-jobs/:jobId')
  exportStatus(@Req() request: Request, @Param() params: unknown, @Param('jobId') input: string) {
    return this.run(request, async (store, session) => {
      const scope = validate(companyScope, params);
      const jobId = validate(id, input);
      await store.exportCompany(scope);
      const queue = this.auth.organizationExports;
      if (!queue) throw new ServiceUnavailableException();
      const job = await queue.getJob(jobId).catch(() => { throw new ServiceUnavailableException(); });
      if (!job || Date.now() - job.timestamp > 900_000 || job.data.actorId !== session.actorId
        || job.data.sessionId !== session.sessionId || job.data.tenantId !== scope.tenantId || job.data.companyId !== scope.companyId) {
        throw new NotFoundException();
      }
      const state = await job.getState().catch(() => { throw new ServiceUnavailableException(); });
      if (state === 'failed') return { status: 'unavailable' };
      if (state === 'completed') return { status: 'ready', result: job.returnvalue };
      return { status: 'pending' };
    });
  }

  @Post('tenants/:tenantId/companies')
  addCompany(@Req() request: Request, @Param('tenantId') tenantId: string, @Body() body: unknown) {
    return this.run(request, (store) => store.addCompany(validate(id, tenantId), validate(companyForm, body)));
  }

  @Patch('tenants/:tenantId/companies/:companyId')
  updateCompany(@Req() request: Request, @Param() params: unknown, @Body() body: unknown) {
    return this.run(request, (store) => store.updateCompany(validate(companyScope, params), validate(companyUpdate, body)));
  }

  @Post('tenants/:tenantId/companies/:companyId/branches')
  addBranch(@Req() request: Request, @Param() params: unknown, @Body() body: unknown) {
    return this.run(request, (store) => store.addBranch(validate(companyScope, params), validate(branchUpdate, body)));
  }

  @Patch('tenants/:tenantId/companies/:companyId/branches/:branchId')
  updateBranch(@Req() request: Request, @Param() params: unknown, @Param('branchId') branchId: string, @Body() body: unknown) {
    return this.run(request, (store) => store.updateBranch(validate(companyScope, params), validate(id, branchId), validate(branchUpdate, body)));
  }

  private async run<T>(request: Request, task: (
    store: ReturnType<typeof organizationStore>,
    session: { actorId: string; sessionId: string; email: string },
  ) => Promise<T>) {
    const origin = request.get('origin');
    const read = request.method === 'GET';
    if ((!read || origin) && origin !== this.auth.origins.company) throw new ForbiddenException();
    if (!read && !request.is('application/json')) throw new BadRequestException();
    const session = await this.auth.sessions.lookup('company', readCookie(request, 'company_access'));

    try {
      return await task(organizationStore(this.auth.database, session.identityId), {
        actorId: session.identityId, sessionId: session.id, email: session.identity.email,
      });
    } catch (error) {
      if (error instanceof OrganizationError) {
        if (error.code === 'conflict') throw new ConflictException();
        throw new NotFoundException();
      }
      if (error instanceof Error && 'code' in error && error.code === 'P2002') throw new ConflictException();
      if (error instanceof Error && (error.message.includes('Organization plan usage limit reached')
        || error.message.includes('Organization onboarding is unavailable')
        || error.message.includes('Base currency is fixed after ledger activity'))) throw new ConflictException();
      throw error;
    }
  }
}
