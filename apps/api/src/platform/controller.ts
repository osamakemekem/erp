import {
  BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get,
  Inject, NotFoundException, Param, Patch, Post, Query, Req,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import { PlatformPolicyError, platformStore } from '@erp/database';
import { authOriginAllowed, authService, validate, type AuthRuntime } from '../auth/controller.js';
import { readiness, type ReadinessProbe } from '../health.js';

const id = z.uuid();
const code = z.string().trim().regex(/^[a-z][a-z0-9-]{1,31}$/);
const name = z.string().trim().min(1).max(120);
const limit = z.number().int().min(1).max(100_000);
const feature = z.strictObject({ code, name, nameArabic: name.optional(), active: z.boolean() });
const plan = feature.extend({ companyLimit: limit, branchLimit: limit, memberLimit: limit });
const tenantStatus = z.strictObject({ status: z.enum(['active', 'suspended']) });
const planAssignment = z.strictObject({ planId: id.nullable() });
const enabled = z.strictObject({ enabled: z.boolean() });
const supportInput = z.strictObject({ title: z.string().trim().min(1).max(160), notes: z.string().trim().max(2000) });
const supportStatus = z.strictObject({ status: z.enum(['open', 'in_progress', 'resolved', 'closed']) });
const directoryQuery = z.strictObject({
  q: z.string().trim().max(120).default(''), page: z.coerce.number().int().min(1).max(10_000).default(1),
});

@ApiTags('Platform operations')
@Controller('platform')
export class PlatformController {
  constructor(
    @Inject(authService) private readonly auth: AuthRuntime,
    @Inject(readiness) private readonly probe: ReadinessProbe,
  ) {}

  @Get()
  dashboard(@Req() request: Request, @Query() query: unknown) {
    return this.run(request, (store) => {
      const filters = validate(directoryQuery, query);
      return store.dashboard(filters.q, filters.page);
    });
  }

  @Get('health')
  health(@Req() request: Request) {
    return this.run(request, () => this.probe());
  }

  @Patch('tenants/:tenantId/status')
  status(@Req() request: Request, @Param('tenantId') tenant: string, @Body() body: unknown) {
    return this.run(request, (store) => store.status(validate(id, tenant), validate(tenantStatus, body).status));
  }

  @Patch('onboarding')
  onboarding(@Req() request: Request, @Body() body: unknown) {
    return this.run(request, (store) => store.onboarding(validate(enabled, body).enabled));
  }

  @Post('plans')
  plan(@Req() request: Request, @Body() body: unknown) {
    return this.run(request, (store) => store.plan(validate(plan, body)));
  }

  @Patch('tenants/:tenantId/plan')
  assignPlan(@Req() request: Request, @Param('tenantId') tenant: string, @Body() body: unknown) {
    return this.run(request, (store) => store.assignPlan(validate(id, tenant), validate(planAssignment, body).planId));
  }

  @Post('features')
  feature(@Req() request: Request, @Body() body: unknown) {
    return this.run(request, (store) => store.feature(validate(feature, body)));
  }

  @Patch('tenants/:tenantId/features/:featureCode')
  entitlement(@Req() request: Request, @Param('tenantId') tenant: string, @Param('featureCode') featureCode: string, @Body() body: unknown) {
    return this.run(request, (store) => store.entitlement(validate(id, tenant), validate(code, featureCode), validate(enabled, body).enabled));
  }

  @Post('tenants/:tenantId/support')
  support(@Req() request: Request, @Param('tenantId') tenant: string, @Body() body: unknown) {
    return this.run(request, (store) => {
      const { title, notes } = validate(supportInput, body);
      return store.openSupport(validate(id, tenant), title, notes);
    });
  }

  @Patch('support/:caseId/status')
  moveSupport(@Req() request: Request, @Param('caseId') caseId: string, @Body() body: unknown) {
    return this.run(request, (store) => store.moveSupport(validate(id, caseId), validate(supportStatus, body).status));
  }

  private async run<T>(request: Request, task: (store: ReturnType<typeof platformStore>) => Promise<T>) {
    const origin = request.get('origin');
    const read = request.method === 'GET';
    if ((!read || origin) && !authOriginAllowed(this.auth, 'platform', origin)) throw new ForbiddenException();
    if (!read && !request.is('application/json')) throw new BadRequestException();
    const auth = await this.auth.operatorSession(request);
    if (!read) await this.auth.rate('platform', 'platform-operation', request, 80);

    try {
      return await task(platformStore(this.auth.database, auth.identityId));
    } catch (error) {
      if (error instanceof PlatformPolicyError) {
        if (error.code === 'conflict') throw new ConflictException();
        throw new NotFoundException();
      }
      throw error;
    }
  }
}
