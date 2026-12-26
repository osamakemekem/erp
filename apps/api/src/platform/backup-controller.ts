import { BadRequestException,Body,ConflictException,Controller,ForbiddenException,Get,Inject,NotFoundException,
  Post,Query,Req,ServiceUnavailableException } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { PlatformPolicyError,platformBackupStore } from '@erp/database';
import { authOriginAllowed,authService,validate,type AuthRuntime } from '../auth/controller.js';

export const backupPolicy = Symbol('backupPolicy');
const requestSchema = z.discriminatedUnion('kind',[
  z.strictObject({ kind: z.literal('backup') }),z.strictObject({ kind: z.literal('restore'),sourceId: z.uuid() }),
]);

@Controller('platform/backups')
export class PlatformBackupController {
  constructor(@Inject(authService) private readonly auth: AuthRuntime,
    @Inject(backupPolicy) private readonly policy: { enabled: boolean; restore: boolean }) {}

  @Get()
  history(@Req() request: Request,@Query() query: unknown) {
    return this.run(request,async (store) => {
      const { page } = validate(z.strictObject({ page: z.coerce.number().int().min(1).max(10000).default(1) }),query);
      const result = await store.history(page);
      return { ...result,...this.policy,stale: this.policy.enabled && (!result.lastBackup?.capturedAt ||
        Date.now() - result.lastBackup.capturedAt.getTime() > 25 * 3600000) };
    });
  }

  @Post()
  enqueue(@Req() request: Request,@Body() body: unknown) {
    return this.run(request,(store) => {
      const input = validate(requestSchema,body);
      if (!this.policy.enabled || (input.kind === 'restore' && !this.policy.restore)) throw new ServiceUnavailableException();
      return store.request(input.kind,input.kind === 'restore' ? input.sourceId : null);
    });
  }

  private async run<T>(request: Request,task: (store: ReturnType<typeof platformBackupStore>) => Promise<T>) {
    const origin = request.get('origin');
    if ((origin || request.method !== 'GET') && !authOriginAllowed(this.auth,'platform',origin)) throw new ForbiddenException();
    if (request.method !== 'GET' && !request.is('application/json')) throw new BadRequestException();
    const session = await this.auth.operatorSession(request);
    try { return await task(platformBackupStore(this.auth.database,session.identityId)); }
    catch (error) {
      if (error instanceof PlatformPolicyError) {
        if (error.code === 'conflict') throw new ConflictException();
        throw new NotFoundException();
      }
      if (error instanceof Error && 'code' in error && error.code === 'P2002') throw new ConflictException();
      throw error;
    }
  }
}
