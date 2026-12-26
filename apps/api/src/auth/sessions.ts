import { UnauthorizedException } from '@nestjs/common';
import { SignJWT, jwtVerify } from 'jose';
import { z } from 'zod';
import type { AuthIdentity, AuthRealm, AuthSession, Prisma, PrismaClient } from '@erp/database';
import { lockIdentity } from './accounts.js';
import { digestToken, hashPassword, matchesPassword, purposeKey, randomToken, tokenInput } from './crypto.js';

const issuer = 'erp-platform';
export const accessSeconds = 5 * 60;
const sessionMs = { company: 7 * 86_400_000, platform: 12 * 3_600_000 };
const enrollmentSessionMs = 15 * 60_000;
const sessionClaims = z.object({ sub: z.uuid(), sid: z.uuid() });
type SessionWithIdentity = AuthSession & { identity: AuthIdentity };

export function hasCurrentPlatformKeyProof(session: SessionWithIdentity) {
  const enabledAt = session.identity.platformKeysEnabledAt;
  const authenticatedAt = session.platformKeyAuthenticatedAt;
  return enabledAt !== null && authenticatedAt !== null && authenticatedAt >= enabledAt;
}

export class AuthSessions {
  private readonly key: Buffer;
  private readonly dummyPassword: Promise<string>;

  constructor(private readonly database: PrismaClient, secret: string, private readonly requirePlatformKeys: boolean) {
    this.key = purposeKey(secret, 'access-jwt');
    this.dummyPassword = hashPassword(randomToken());
  }

  async login(realm: AuthRealm, email: string, password: string) {
    return this.openPasswordSession(await this.verifyCredentials(realm, email, password));
  }

  async verifyCredentials(realm: AuthRealm, email: string, password: string) {
    const identity = await this.database.authIdentity.findUnique({ where: { realm_email: { realm, email } } });
    const accepted = await matchesPassword(password, identity?.passwordHash ?? await this.dummyPassword);
    if (!accepted || !identity?.verifiedAt) throw new UnauthorizedException();
    return identity;
  }

  openPasswordSession(identity: AuthIdentity) {
    return this.openSession(identity.realm, identity.id, false, async (tx, current) => {
      if (current.passwordHash !== identity.passwordHash || current.platformKeysEnabledAt) throw new UnauthorizedException();
      if (current.realm === 'platform' && this.requirePlatformKeys) {
        const authorization = await tx.platformBootstrapGrant.findUnique({
          where: { identityId: current.id }, select: { consumedAt: true },
        });
        if (!authorization?.consumedAt) throw new UnauthorizedException();
      }
    });
  }

  openPlatformKeySession(identityId: string, prove: (tx: Prisma.TransactionClient, identity: AuthIdentity) => Promise<void>) {
    return this.openSession('platform', identityId, true, async (tx, current) => {
      if (!current.platformKeysEnabledAt) throw new UnauthorizedException();
      await prove(tx, current);
    });
  }

  private async openSession(
    realm: AuthRealm, identityId: string, usingKey: boolean,
    prove: (tx: Prisma.TransactionClient, identity: AuthIdentity) => Promise<void>,
  ) {
    const token = randomToken();
    const session = await this.database.$transaction(async (tx) => {
      const current = await lockIdentity(tx, identityId);
      if (current.realm !== realm || !current.verifiedAt) throw new UnauthorizedException();
      await prove(tx, current);
      const now = new Date();
      const lifetime = realm === 'platform' && this.requirePlatformKeys && !usingKey ? enrollmentSessionMs : sessionMs[realm];
      return tx.authSession.create({
        data: {
          identityId,
          createdAt: now,
          expiresAt: new Date(now.getTime() + lifetime),
          platformKeyAuthenticatedAt: usingKey ? now : null,
          refreshes: { create: { hash: digestToken(token) } },
        },
      });
    });
    return this.issueCookies(realm, session, token);
  }

  async lookup(realm: AuthRealm, access: string | undefined): Promise<SessionWithIdentity> {
    if (!access) throw new UnauthorizedException();
    const result = await jwtVerify(access, this.key, {
      issuer, audience: realm, algorithms: ['HS256'], typ: 'JWT', requiredClaims: ['exp', 'sub', 'sid'],
    }).catch(() => undefined);
    const claims = sessionClaims.safeParse(result?.payload);
    if (!claims.success) throw new UnauthorizedException();
    const session = await this.database.authSession.findFirst({
      where: {
        id: claims.data.sid, identityId: claims.data.sub,
        revokedAt: null, expiresAt: { gt: new Date() }, identity: { realm, verifiedAt: { not: null } },
      },
      include: { identity: true },
    });
    if (!session || !this.permitsSession(realm, session, new Date())) throw new UnauthorizedException();
    return session;
  }

  async refresh(realm: AuthRealm, refresh: string | undefined) {
    if (!tokenInput.safeParse(refresh).success || !refresh) throw new UnauthorizedException();
    const hash = digestToken(refresh);
    const next = randomToken();
    const session = await this.database.$transaction(async (tx) => {
      const reference = await tx.authRefresh.findUnique({ where: { hash }, select: { sessionId: true } });
      if (!reference) return null;
      await tx.$queryRaw`SELECT "id" FROM "AuthSession" WHERE "id" = ${reference.sessionId}::uuid FOR UPDATE`;
      const current = await tx.authRefresh.findUniqueOrThrow({
        where: { hash }, include: { session: { include: { identity: true } } },
      });
      const { session } = current;
      const now = new Date();
      if (session.identity.realm !== realm || !session.identity.verifiedAt || session.revokedAt || session.expiresAt <= now) return null;
      if (current.usedAt) {
        await tx.authSession.update({ where: { id: session.id }, data: { revokedAt: now } });
        return null;
      }
      if (!this.permitsSession(realm, session, now)) return null;
      await tx.authRefresh.update({ where: { hash }, data: { usedAt: now } });
      await tx.authRefresh.create({ data: { sessionId: session.id, hash: digestToken(next) } });
      return session;
    });
    if (!session) throw new UnauthorizedException();
    return this.issueCookies(realm, session, next);
  }

  async logout(realm: AuthRealm, refresh: string | undefined, access: string | undefined) {
    if (tokenInput.safeParse(refresh).success && refresh) {
      const record = await this.database.authRefresh.findFirst({
        where: { hash: digestToken(refresh), session: { identity: { realm } } },
      });
      if (record) {
        await this.database.authSession.updateMany({ where: { id: record.sessionId, revokedAt: null }, data: { revokedAt: new Date() } });
        return;
      }
    }

    try {
      const session = await this.lookup(realm, access);
      await this.database.authSession.updateMany({ where: { id: session.id, revokedAt: null }, data: { revokedAt: new Date() } });
    } catch (error) {
      if (!(error instanceof UnauthorizedException)) throw error;
    }
  }

  async revokeAll(identityId: string) {
    await this.database.$transaction(async (tx) => {
      await lockIdentity(tx, identityId);
      await tx.authSession.updateMany({ where: { identityId, revokedAt: null }, data: { revokedAt: new Date() } });
    });
  }

  private permitsSession(realm: AuthRealm, session: SessionWithIdentity, now: Date) {
    if (realm !== 'platform' || !this.requirePlatformKeys) return true;
    if (session.identity.platformKeysEnabledAt) return hasCurrentPlatformKeyProof(session);
    return now.getTime() < session.createdAt.getTime() + enrollmentSessionMs &&
      session.expiresAt.getTime() <= session.createdAt.getTime() + enrollmentSessionMs;
  }

  private async issueCookies(realm: AuthRealm, session: AuthSession, refresh: string) {
    const access = await new SignJWT({ sid: session.id })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setIssuer(issuer)
      .setAudience(realm)
      .setSubject(session.identityId)
      .setIssuedAt()
      .setExpirationTime(Math.floor(Math.min(session.expiresAt.getTime(), Date.now() + accessSeconds * 1000) / 1000))
      .sign(this.key);
    return { access, refresh, expiresAt: session.expiresAt };
  }
}
