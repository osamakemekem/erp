import { Controller, Get, Inject, Res } from '@nestjs/common';
import { ApiOkResponse, ApiServiceUnavailableResponse, ApiTags } from '@nestjs/swagger';
import type { Readiness } from '@erp/types';
import type { Response } from 'express';

export const readiness = Symbol('readiness');
export type ReadinessProbe = () => Promise<Readiness>;

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(@Inject(readiness) private readonly probe: ReadinessProbe) {}

  @Get(['', 'live'])
  @ApiOkResponse({ schema: { example: { status: 'ok' } } })
  live() {
    return { status: 'ok' };
  }

  @Get('ready')
  @ApiOkResponse({ description: 'Both dependency checks succeeded' })
  @ApiServiceUnavailableResponse({ description: 'At least one dependency is unavailable' })
  async ready(@Res({ passthrough: true }) response: Response) {
    const result = await this.probe();
    if (result.status === 'unavailable') response.status(503);
    return result;
  }
}
