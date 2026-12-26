import {
  BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode,
  Inject, NotFoundException, Param, Patch, Post, Req, UnauthorizedException,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import { acceptOrganizationInvitation, organizationAccess, organizationPermissions, OrganizationError } from '@erp/database';
import { authService, readCookie, validate, type AuthRuntime } from '../auth/controller.js';
import { digestToken, emailInput, hashPassword, passwordInput, randomToken, sealCapture, tokenInput } from '../auth/crypto.js';

const id = z.uuid();
const grant = z.strictObject({ roleId: id, companyId: id.nullable(), branchId: id.nullable() });
const role = z.strictObject({
  name: z.string().trim().min(1).max(120),
  nameArabic: z.string().trim().min(1).max(120).optional(),
  permissions: z.array(z.enum(organizationPermissions)).min(1).max(organizationPermissions.length)
    .transform((values) => [...new Set(values)]).refine((values) => values.includes('workspace.read')),
});
const invite = grant.extend({ email: emailInput });
const acceptance = z.strictObject({ token: tokenInput, password: passwordInput.optional() });

@ApiTags('Organization access')
@Controller('workspace')
export class OrganizationAccessController {
  constructor(@Inject(authService) private readonly auth: AuthRuntime) {}

  @Get('tenants/:tenantId/team')
  team(@Req() request: Request, @Param('tenantId') tenantId: string) {
    return this.owner(request, tenantId, (access) => access.team());
  }

  @Post('tenants/:tenantId/roles')
  createRole(@Req() request: Request, @Param('tenantId') tenantId: string, @Body() body: unknown) {
    return this.owner(request, tenantId, (access) => access.role(validate(role, body)));
  }

  @Patch('tenants/:tenantId/roles/:roleId')
  updateRole(@Req() request: Request, @Param('tenantId') tenantId: string, @Param('roleId') roleId: string, @Body() body: unknown) {
    return this.owner(request, tenantId, (access) => access.role(validate(role, body), validate(id, roleId)));
  }

  @Post('tenants/:tenantId/invitations')
  createInvitation(@Req() request: Request, @Param('tenantId') tenantId: string, @Body() body: unknown) {
    return this.owner(request, tenantId, async (access) => {
      await this.auth.rate('company', 'organization-invite', request, 25);
      const input = validate(invite, body);
      const token = randomToken();
      const hash = digestToken(token);
      return access.invite({ ...input, hash, capture: sealCapture(this.auth.secret, hash, token) });
    });
  }

  @Post('tenants/:tenantId/invitations/:invitationId/revoke')
  @HttpCode(204)
  cancelInvitation(@Req() request: Request, @Param('tenantId') tenantId: string, @Param('invitationId') invitationId: string) {
    return this.owner(request, tenantId, (access) => access.cancelInvitation(validate(id, invitationId)));
  }

  @Post('tenants/:tenantId/members/:memberId/grants')
  grant(@Req() request: Request, @Param('tenantId') tenantId: string, @Param('memberId') memberId: string, @Body() body: unknown) {
    return this.owner(request, tenantId, (access) => access.grant(validate(id, memberId), validate(grant, body)));
  }

  @Post('tenants/:tenantId/grants/:grantId/revoke')
  @HttpCode(204)
  removeGrant(@Req() request: Request, @Param('tenantId') tenantId: string, @Param('grantId') grantId: string) {
    return this.owner(request, tenantId, (access) => access.revokeGrant(validate(id, grantId)));
  }

  @Post('tenants/:tenantId/members/:memberId/revoke')
  @HttpCode(204)
  revokeMember(@Req() request: Request, @Param('tenantId') tenantId: string, @Param('memberId') memberId: string) {
    return this.owner(request, tenantId, (access) => access.revokeMember(validate(id, memberId)));
  }

  @Post('tenants/:tenantId/members/:memberId/ownership')
  @HttpCode(204)
  grantOwnership(@Req() request: Request, @Param('tenantId') tenantId: string, @Param('memberId') memberId: string) {
    return this.owner(request, tenantId, (access) => access.grantOwnership(validate(id, memberId)));
  }

  @Post('accept-invitation')
  @HttpCode(200)
  async accept(@Req() request: Request, @Body() body: unknown) {
    this.browser(request);
    const input = validate(acceptance, body);
    await this.auth.rate('company', 'organization-invite-accept', request, 30);
    const access = readCookie(request, 'company_access');
    let actor: string | undefined;
    if (access) {
      try {
        actor = (await this.auth.sessions.lookup('company', access)).identityId;
      } catch (error) {
        if (!(error instanceof UnauthorizedException)) throw error;
      }
    }

    return this.errors(() => acceptOrganizationInvitation(this.auth.database, digestToken(input.token), actor,
      async () => input.password ? hashPassword(input.password) : undefined));
  }

  private browser(request: Request) {
    const origin = request.get('origin');
    const read = request.method === 'GET';
    if ((!read || origin) && origin !== this.auth.origins.company) throw new ForbiddenException();
    if (!read && !request.is('application/json')) throw new BadRequestException();
  }

  private async owner<T>(request: Request, tenantId: string, task: (access: ReturnType<typeof organizationAccess>) => Promise<T>) {
    this.browser(request);
    const actor = await this.auth.sessions.lookup('company', readCookie(request, 'company_access'));
    return this.errors(() => task(organizationAccess(this.auth.database, actor.identityId, validate(id, tenantId))));
  }

  private async errors<T>(task: () => Promise<T>) {
    try {
      return await task();
    } catch (error) {
      if (error instanceof OrganizationError) {
        if (error.code === 'conflict') throw new ConflictException();
        throw new NotFoundException();
      }
      if (error instanceof Error && 'code' in error) {
        if (error.code === 'P2002' || error.code === 'P2004') throw new ConflictException();
        if (error.code === 'P2025') throw new NotFoundException();
      }
      if (error instanceof Error && error.message.includes('Organization plan usage limit reached')) {
        throw new ConflictException();
      }
      throw error;
    }
  }
}
