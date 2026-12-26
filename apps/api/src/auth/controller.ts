import {
  BadRequestException, Body, Controller, ForbiddenException, Get, HttpException, HttpStatus,
  Inject, Param, Post, Req, Res, ServiceUnavailableException, UnauthorizedException,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { CookieOptions, Request, Response } from 'express';
import type { AuthRealm, PrismaClient } from '@erp/database';
import type { createOrganizationExportQueue, createRedis } from '@erp/queue';
import { createHmac } from 'node:crypto';
import { z } from 'zod';
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/server';
import { changePassword, provisionIdentity, requestChallenge, useChallenge } from './accounts.js';
import { emailInput, passwordInput, purposeKey, tokenInput } from './crypto.js';
import { accessSeconds, AuthSessions, hasCurrentPlatformKeyProof } from './sessions.js';
import { PlatformKeys } from './platform-keys.js';
import { PlatformRecovery } from './platform-recovery.js';

export const authService = Symbol('authService');
const realms = z.enum(['company', 'platform']);
const emailForm = z.strictObject({ email: emailInput });
const credentials = emailForm.extend({ password: z.string().min(1).max(256) });
const registration = emailForm.extend({ password: passwordInput });
const tokenForm = z.strictObject({ token: tokenInput });
const resetForm = tokenForm.extend({ password: passwordInput });
const changeForm = z.strictObject({ currentPassword: z.string().min(1).max(256), password: passwordInput });
const emptyForm = z.strictObject({});
const enrollmentForm = z.strictObject({ currentPassword: z.string().min(1).max(256) });
const keyResponse = z.looseObject({
  id: z.string().max(2048).regex(/^[A-Za-z0-9_-]+$/),
  rawId: z.string().max(2048).regex(/^[A-Za-z0-9_-]+$/),
  type: z.literal('public-key'),
  response: z.record(z.string(), z.unknown()),
  clientExtensionResults: z.record(z.string(), z.unknown()),
});
const keyProof = z.strictObject({ ticket: tokenInput, response: keyResponse });
const recoveryRequest = credentials.extend({ code: tokenInput });
const recoveryToken = z.strictObject({ token: tokenInput });
const recoveryReview = z.strictObject({ id: z.uuid(),
  caseReference: z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{2,63}$/).optional(),
});
function platformKeyOrigin(origin: string) {
  return origin.replace(/^http:\/\/(?:127\.0\.0\.1|\[::1\])(?=[:/]|$)/, 'http://localhost');
}

export function authOriginAllowed(auth: Pick<AuthRuntime, 'origins' | 'platformKeyOrigin'>, realm: AuthRealm, origin: string | undefined) {
  return origin !== undefined && (origin === auth.origins[realm]
    || (realm === 'platform' && origin === auth.platformKeyOrigin));
}

const rateLimitScript = `
local allowed = 1
for i, key in ipairs(KEYS) do
  local count = redis.call('INCR', key)
  if count == 1 then redis.call('EXPIRE', key, ARGV[1]) end
  if count > tonumber(ARGV[i + 1]) then allowed = 0 end
end
return allowed
`;

export function validate<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new BadRequestException();
  return result.data;
}

export function readCookie(request: Request, name: string) {
  const entries = request.headers.cookie?.split(';').map((entry) => entry.trim()).filter((entry) => entry.startsWith(name + '='));
  return entries?.length === 1 ? entries[0]?.slice(name.length + 1) : undefined;
}

export class AuthRuntime {
  readonly sessions: AuthSessions;
  readonly platformKeys: PlatformKeys;
  readonly platformRecovery: PlatformRecovery;
  readonly platformKeyOrigin: string;
  private readonly requirePlatformKeys: boolean;
  private readonly rateKey: Buffer;

  constructor(
    readonly database: PrismaClient,
    readonly secret: string,
    private readonly redis: ReturnType<typeof createRedis>,
    readonly origins: Readonly<Record<AuthRealm, string>>,
    readonly organizationExports?: ReturnType<typeof createOrganizationExportQueue>,
  ) {
    this.requirePlatformKeys = new URL(origins.platform).protocol === 'https:';
    this.sessions = new AuthSessions(database, secret, this.requirePlatformKeys);
    this.platformKeyOrigin = platformKeyOrigin(origins.platform);
    this.platformKeys = new PlatformKeys(database, this.platformKeyOrigin);
    this.platformRecovery = new PlatformRecovery(database);
    this.rateKey = purposeKey(secret, 'rate');
  }

  isEnrollmentOnly(session: Awaited<ReturnType<AuthSessions['lookup']>>) {
    return this.requirePlatformKeys && session.identity.realm === 'platform' && !hasCurrentPlatformKeyProof(session);
  }

  async operatorSession(request: Request) {
    const session = await this.sessions.lookup('platform', readCookie(request, 'platform_access'));
    if (this.isEnrollmentOnly(session)) throw new ForbiddenException();
    return session;
  }

  async rate(realm: AuthRealm, action: string, request: Request, limit: number, account?: string) {
    const bucket = (value: string) => createHmac('sha256', this.rateKey).update(value).digest('hex');
    const prefix = 'erp:auth:v1:' + realm + ':' + action + ':';
    const ip = bucket(request.ip ?? 'unknown');
    const keys = [prefix + 'ip:' + ip];
    const limits = [limit];
    if (account) {
      keys.push(prefix + 'email:' + bucket(account));
      limits.push(action === 'login' ? 8 : 4);
    }
    const allowed = await this.redis.eval(rateLimitScript, keys.length, ...keys, 900, ...limits)
      .catch(() => { throw new ServiceUnavailableException(); });
    if (allowed !== 1) throw new HttpException('Too many requests', HttpStatus.TOO_MANY_REQUESTS);
  }
}

@ApiTags('Authentication')
@Controller('auth/:realm')
export class AuthController {
  constructor(@Inject(authService) private readonly auth: AuthRuntime) {}

  @Get('session')
  async session(@Param('realm') input: string, @Req() request: Request) {
    const realm = validate(realms, input);
    const origin = request.get('origin');
    if (origin && !authOriginAllowed(this.auth, realm, origin)) throw new ForbiddenException();
    const session = await this.auth.sessions.lookup(realm, readCookie(request, realm + '_access'));
    return { email: session.identity.email, realm, ...(realm === 'platform' && this.auth.isEnrollmentOnly(session)
      ? { enrollmentRequired: true } : {}) };
  }

  @Get('platform-keys')
  async keyStatus(@Param('realm') input: string, @Req() request: Request) {
    if (input !== 'platform') throw new ForbiddenException();
    const origin = request.get('origin');
    if (origin && !authOriginAllowed(this.auth, 'platform', origin)) throw new ForbiddenException();
    const session = await this.auth.sessions.lookup('platform', readCookie(request, 'platform_access'));
    const enrolled = await this.auth.database.platformSecurityKey.count({
      where: { identityId: session.identityId, recoveryId: null, revokedAt: null },
    });
    return { enrolled, enabled: session.identity.platformKeysEnabledAt !== null, enrollmentOrigin: this.auth.platformKeyOrigin };
  }

  @Post(':action')
  async action(
    @Param('realm') input: string, @Param('action') action: string, @Body() body: unknown,
    @Req() request: Request, @Res() response: Response,
  ) {
    const realm = validate(realms, input);
    const origin = request.get('origin');
    if (!authOriginAllowed(this.auth, realm, origin)) throw new ForbiddenException();
    if (!request.is('application/json')) throw new BadRequestException();
    if (action.startsWith('platform-recovery-') && (realm !== 'platform' || origin !== this.auth.platformKeyOrigin)) {
      throw new ForbiddenException();
    }

    const access = () => readCookie(request, realm + '_access');
    const refresh = () => readCookie(request, realm + '_refresh');
    const cookieOptions: CookieOptions = {
      httpOnly: true, sameSite: 'strict', path: '/',
      secure: new URL(this.auth.origins[realm]).protocol === 'https:',
    };
    const clear = () => {
      response.clearCookie(realm + '_access', cookieOptions);
      response.clearCookie(realm + '_refresh', cookieOptions);
    };
    const set = (tokens: Awaited<ReturnType<AuthSessions['login']>>) => {
      const remaining = Math.max(0, tokens.expiresAt.getTime() - Date.now());
      response.cookie(realm + '_access', tokens.access, { ...cookieOptions, maxAge: Math.min(remaining, accessSeconds * 1000) });
      response.cookie(realm + '_refresh', tokens.refresh, { ...cookieOptions, maxAge: remaining });
    };

    switch (action) {
      case 'sign-up': {
        if (realm !== 'company') throw new ForbiddenException();
        const { email,password } = validate(registration,body);
        await this.auth.rate(realm,action,request,30,email);
        const [status] = await this.auth.database.$queryRaw<{ enabled: boolean }[]>`
          SELECT auth_public_signup_available() AS enabled`;
        if (!status?.enabled) throw new ServiceUnavailableException('Public registration is unavailable');
        try { await provisionIdentity(this.auth.database,this.auth.secret,'company',email,password,true); }
        catch (error) {
          if (!(error instanceof Error && 'code' in error && error.code === 'P2002')) throw error;
        }
        break;
      }
      case 'login': {
        const { email, password } = validate(credentials, body);
        await this.auth.rate(realm, action, request, 60, email);
        if (realm === 'platform') {
          const identity = await this.auth.sessions.verifyCredentials(realm, email, password);
          if (identity.platformKeysEnabledAt) {
            const next = origin === this.auth.platformKeyOrigin ? await this.auth.platformKeys.beginLogin(identity)
              : { signInOrigin: this.auth.platformKeyOrigin };
            response.status(202).json(next);
            return;
          }
          set(await this.auth.sessions.openPasswordSession(identity));
          break;
        }
        set(await this.auth.sessions.login(realm, email, password));
        break;
      }
      case 'platform-key-login': {
        if (realm !== 'platform' || origin !== this.auth.platformKeyOrigin) throw new ForbiddenException();
        await this.auth.rate(realm, action, request, 60);
        const proof = validate(keyProof, body);
        set(await this.auth.platformKeys.finishLogin(this.auth.sessions, proof.ticket, proof.response as unknown as AuthenticationResponseJSON));
        break;
      }
      case 'platform-key-enroll': {
        if (realm !== 'platform' || origin !== this.auth.platformKeyOrigin) throw new ForbiddenException();
        const { currentPassword } = validate(enrollmentForm, body);
        const session = await this.auth.sessions.lookup(realm, access());
        await this.auth.rate(realm, action, request, 30, session.identity.email);
        response.status(200).json(await this.auth.platformKeys.beginEnrollment(session, currentPassword));
        return;
      }
      case 'platform-key-register': {
        if (realm !== 'platform' || origin !== this.auth.platformKeyOrigin) throw new ForbiddenException();
        await this.auth.rate(realm, action, request, 60);
        const proof = validate(keyProof, body);
        const session = await this.auth.sessions.lookup(realm, access());
        const state = await this.auth.platformKeys.finishEnrollment(session, proof.ticket, proof.response as unknown as RegistrationResponseJSON);
        if (state.enabled) clear();
        response.status(200).json(state);
        return;
      }
      case 'platform-recovery-codes': {
        const { currentPassword } = validate(enrollmentForm, body);
        const session = await this.auth.operatorSession(request);
        await this.auth.rate(realm, action, request, 12, session.identity.email);
        response.status(200).json(await this.auth.platformRecovery.issueCodes(session, currentPassword));
        return;
      }
      case 'platform-recovery-request': {
        const { email, password, code } = validate(recoveryRequest, body);
        await this.auth.rate(realm, action, request, 12, email);
        const identity = await this.auth.sessions.verifyCredentials('platform', email, password);
        response.status(201).json(await this.auth.platformRecovery.request(identity, code));
        return;
      }
      case 'platform-recovery-review': {
        const { id, caseReference } = validate(recoveryReview, body);
        const session = await this.auth.operatorSession(request);
        await this.auth.rate(realm, action, request, 45);
        response.status(200).json(await this.auth.platformRecovery.review(session, id, caseReference));
        return;
      }
      case 'platform-recovery-enroll': {
        const { token } = validate(recoveryToken, body);
        await this.auth.rate(realm, action, request, 25);
        response.status(200).json(await this.auth.platformKeys.beginRecovery(token));
        return;
      }
      case 'platform-recovery-register': {
        const { token, ticket, response: proof } = validate(keyProof.extend({ token: tokenInput }), body);
        await this.auth.rate(realm, action, request, 25);
        const state = await this.auth.platformKeys.finishRecovery(token, ticket, proof as unknown as RegistrationResponseJSON);
        response.status(200).json(state);
        return;
      }
      case 'refresh': {
        validate(emptyForm, body);
        await this.auth.rate(realm, action, request, 90);
        try {
          set(await this.auth.sessions.refresh(realm, refresh()));
        } catch (error) {
          if (error instanceof UnauthorizedException) clear();
          throw error;
        }
        break;
      }
      case 'logout': {
        validate(emptyForm, body);
        await this.auth.rate(realm, action, request, 90);
        await this.auth.sessions.logout(realm, refresh(), access());
        clear();
        break;
      }
      case 'logout-all': {
        validate(emptyForm, body);
        await this.auth.rate(realm, action, request, 30);
        const session = await this.auth.sessions.lookup(realm, access());
        await this.auth.sessions.revokeAll(session.identityId);
        clear();
        break;
      }
      case 'request-reset':
      case 'request-verification': {
        const { email } = validate(emailForm, body);
        await this.auth.rate(realm, action, request, 30, email);
        await requestChallenge(this.auth.database, this.auth.secret, realm, email, action === 'request-reset' ? 'reset' : 'verify');
        break;
      }
      case 'verify-email': {
        const { token } = validate(tokenForm, body);
        await this.auth.rate(realm, action, request, 40);
        await useChallenge(this.auth.database, realm, { kind: 'verify', token });
        break;
      }
      case 'reset-password': {
        const { token, password } = validate(resetForm, body);
        await this.auth.rate(realm, action, request, 40);
        await useChallenge(this.auth.database, realm, { kind: 'reset', token, password });
        clear();
        break;
      }
      case 'change-password': {
        const { currentPassword, password } = validate(changeForm, body);
        const session = await this.auth.sessions.lookup(realm, access());
        if (this.auth.isEnrollmentOnly(session)) throw new ForbiddenException();
        await this.auth.rate(realm, action, request, 30, session.identity.email);
        await changePassword(this.auth.database, session.id, session.identity, currentPassword, password);
        clear();
        break;
      }
      default:
        throw new BadRequestException();
    }
    response.status(204).end();
  }
}
