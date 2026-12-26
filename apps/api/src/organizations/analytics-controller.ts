import { BadRequestException,Body,ConflictException,Controller,ForbiddenException,Get,Inject,NotFoundException,Param,
  Patch,Post,Query,Req,StreamableFile } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { analyticsDatasets,analyticsStore,OrganizationError } from '@erp/database';
import { renderAnalyticsExport } from '@erp/database/analytics-export';
import { authService,readCookie,validate,type AuthRuntime } from '../auth/controller.js';

const id = z.uuid();
const paging = z.coerce.number().int().min(1).max(10000).default(1);
const scope = z.object({ tenantId: id,companyId: id });
const format = z.enum(['csv','xlsx','pdf']);
const definition = z.strictObject({ dataset: z.enum(Object.keys(analyticsDatasets) as (keyof typeof analyticsDatasets)[]),
  branchId: id.nullable().default(null),from: z.iso.date().nullable().default(null),to: z.iso.date().nullable().default(null),
  search: z.string().trim().max(120).default(''),status: z.string().trim().max(120).default(''),
  group: z.enum(['none','code','status','month','branch']).default('none'),
  sort: z.enum(['date','code','amount','quantity','count']).default('date'),direction: z.enum(['asc','desc']).default('desc'),
  bucket: z.string().max(160).optional(),
}).refine((value) => (!value.from || !value.to || value.from <= value.to) && (value.bucket === undefined || value.group !== 'none'));
const save = z.strictObject({ name: z.string().trim().min(1).max(120),definition,pinned: z.boolean().default(false),
  scheduleHour: z.number().int().min(0).max(23).nullable().default(null) });

@Controller('workspace/tenants/:tenantId/companies/:companyId/analytics')
export class AnalyticsController {
  constructor(@Inject(authService) private readonly auth: AuthRuntime) {}

  @Get('setup') setup(@Req() request: Request,@Param() params: unknown) {
    return this.run(request,params,(store) => store.setup());
  }

  @Post('preview') preview(@Req() request: Request,@Param() params: unknown,@Body() body: unknown) {
    return this.run(request,params,(store) => {
      const input = validate(z.strictObject({ definition,page: paging }),body);
      return store.preview(input.definition,input.page);
    });
  }

  @Post('compare') compare(@Req() request: Request,@Param() params: unknown,@Body() body: unknown) {
    return this.run(request,params,(store) => {
      const input = validate(z.strictObject({
        definition: definition.safeExtend({ from: z.iso.date(),to: z.iso.date() }),
        comparison: z.strictObject({ from: z.iso.date(),to: z.iso.date(),branchId: id.optional() }).refine(({ from,to }) => from <= to),
      }),body);
      return store.compare(input.definition,input.comparison);
    });
  }

  @Post('export') export(@Req() request: Request,@Param() params: unknown,@Body() body: unknown) {
    return this.run(request,params,async (store) => {
      const input = validate(z.strictObject({ definition,format }),body);
      const result = await renderAnalyticsExport(await store.exportRows(input.definition),input.format);
      return new StreamableFile(result.body,{ type: result.contentType,disposition: 'attachment; filename="' + result.filename + '"' });
    });
  }

  @Post('saved') create(@Req() request: Request,@Param() params: unknown,@Body() body: unknown) {
    return this.run(request,params,(store) => store.save(validate(save,body)));
  }

  @Patch('saved/:id') update(@Req() request: Request,@Param() params: unknown,@Param('id') target: unknown,@Body() body: unknown) {
    return this.run(request,params,(store) => store.save(validate(save,body),validate(id,target)));
  }

  @Get('saved/:id/runs') history(@Req() request: Request,@Param() params: unknown,@Param('id') target: unknown) {
    return this.run(request,params,(store) => store.history(validate(id,target)));
  }

  @Get('runs/:id/export') runExport(@Req() request: Request,@Param() params: unknown,@Param('id') target: unknown,@Query() query: unknown) {
    return this.run(request,params,async (store) => {
      const input = validate(z.strictObject({ format }),query);
      const result = await renderAnalyticsExport(await store.exportRun(validate(id,target)),input.format);
      return new StreamableFile(result.body,{ type: result.contentType,disposition: 'attachment; filename="' + result.filename + '"' });
    });
  }

  private async run<T>(request: Request,params: unknown,task: (store: ReturnType<typeof analyticsStore>) => Promise<T>) {
    const origin = request.get('origin');
    if ((origin || request.method !== 'GET') && origin !== this.auth.origins.company) throw new ForbiddenException();
    if (request.method !== 'GET' && !request.is('application/json')) throw new BadRequestException();
    const session = await this.auth.sessions.lookup('company',readCookie(request,'company_access'));
    try { return await task(analyticsStore(this.auth.database,session.identityId,validate(scope,params))); }
    catch (error) {
      if (error instanceof OrganizationError) {
        if (error.code === 'conflict') throw new ConflictException();
        throw new NotFoundException();
      }
      if (error instanceof Error && 'code' in error) {
        if (error.code === 'P2025') throw new NotFoundException();
        if (error.code === 'P2002') throw new ConflictException();
      }
      throw error;
    }
  }
}
