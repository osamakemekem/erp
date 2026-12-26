import { ConflictException, UnauthorizedException } from '@nestjs/common';
import {
  generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse,
  type AuthenticationResponseJSON, type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import type { AuthIdentity, PlatformKeyPurpose, PrismaClient } from '@erp/database';
import { lockIdentity } from './accounts.js';
import { digestToken, matchesPassword, randomToken } from './crypto.js';
import type { AuthSessions } from './sessions.js';
import { activeRecovery } from './platform-recovery.js';
import { platformSecurityAudit } from './platform-audit.js';

const challengeLifetime = 5 * 60_000;
type Session = Awaited<ReturnType<AuthSessions['lookup']>>;
const activeKeys = { revokedAt: null, recoveryId: null };

export class PlatformKeys {
  private readonly rpID: string;

  constructor(private readonly db: PrismaClient, private readonly origin: string) {
    this.rpID = new URL(origin).hostname;
  }

  async beginEnrollment(session: Session, password: string) {
    const identity = session.identity;
    if (!await matchesPassword(password, identity.passwordHash)) throw new UnauthorizedException();
    if (identity.platformKeysEnabledAt) throw new ConflictException();
    const options = await this.registrationOptions(identity);
    const ticket = await this.issue(identity, 'enroll', options.challenge, session.id);
    return { ticket, options };
  }

  async finishEnrollment(session: Session, ticket: string, response: RegistrationResponseJSON) {
    const challenge = await this.claim(ticket, 'enroll', session.id);
    const credential = await this.registrationProof(response, challenge.challenge);

    return this.db.$transaction(async (tx) => {
      const current = await lockIdentity(tx, session.identityId);
      if (current.id !== challenge.identityId || current.realm !== 'platform' || !current.verifiedAt
        || digestToken(current.passwordHash) !== challenge.passwordTag) throw new UnauthorizedException();
      if (current.platformKeysEnabledAt) throw new ConflictException();
      await tx.$queryRaw`SELECT id FROM "AuthSession" WHERE id = ${session.id}::uuid FOR UPDATE`;
      const now = new Date();
      const active = await tx.authSession.count({ where: { id: session.id, revokedAt: null, expiresAt: { gt: now } } });
      if (!active) throw new UnauthorizedException();
      const inserted = await tx.platformSecurityKey.createMany({
        data: { id: credential.id, identityId: current.id, publicKey: credential.publicKey, counter: BigInt(credential.counter) },
        skipDuplicates: true,
      });
      if (inserted.count !== 1) throw new ConflictException();
      const enrolled = await tx.platformSecurityKey.count({ where: { identityId: current.id } });
      const enabled = enrolled >= 2;
      if (enabled) {
        await tx.authIdentity.update({ where: { id: current.id }, data: { platformKeysEnabledAt: now } });
        await tx.authSession.updateMany({ where: { identityId: current.id, revokedAt: null }, data: { revokedAt: now } });
      }
      await platformSecurityAudit(tx, {
        actorId: current.id, action: 'security.key_enrolled', subject: current.id, metadata: { enrolled, enabled },
      });
      return { enrolled, enabled };
    });
  }

  async beginRecovery(token: string) {
    const recovery = await this.recovery(token);
    const options = await this.registrationOptions(recovery.identity, recovery.id);
    const ticket = await this.issue(recovery.identity, 'recover', options.challenge, null, recovery.id);
    return { ticket, options };
  }

  async finishRecovery(token: string, ticket: string, response: RegistrationResponseJSON) {
    const recovery = await this.recovery(token);
    const challenge = await this.claim(ticket, 'recover', null, recovery.id);
    const credential = await this.registrationProof(response, challenge.challenge);
    return this.db.$transaction(async (tx) => {
      const current = await lockIdentity(tx, recovery.identityId);
      const now = new Date();
      const active = await tx.platformRecovery.findFirst({
        where: { ...activeRecovery(current.id, now), id: recovery.id, approvedAt: { not: null } },
      });
      if (!active || !current.verifiedAt || !current.platformKeysEnabledAt
        || active.passwordTag !== digestToken(current.passwordHash) || challenge.passwordTag !== active.passwordTag) {
        throw new UnauthorizedException();
      }
      const added = await tx.platformSecurityKey.createMany({
        data: { id: credential.id, identityId: current.id, publicKey: credential.publicKey,
          counter: BigInt(credential.counter), recoveryId: recovery.id },
        skipDuplicates: true,
      });
      if (added.count !== 1) throw new ConflictException();
      const enrolled = await tx.platformSecurityKey.count({ where: { recoveryId: recovery.id, identityId: current.id } });
      const completed = enrolled === 2;
      if (completed) {
        await tx.platformSecurityKey.updateMany({ where: { identityId: current.id, ...activeKeys }, data: { revokedAt: now } });
        await tx.platformSecurityKey.updateMany({ where: { identityId: current.id, recoveryId: recovery.id }, data: { recoveryId: null } });
        await tx.platformRecoveryCode.updateMany({ where: { identityId: current.id, usedAt: null }, data: { usedAt: now } });
        await tx.authSession.updateMany({ where: { identityId: current.id, revokedAt: null }, data: { revokedAt: now } });
        await tx.authIdentity.update({ where: { id: current.id }, data: { platformKeysEnabledAt: now } });
        await tx.platformRecovery.update({ where: { id: recovery.id }, data: { completedAt: now } });
        await platformSecurityAudit(tx, {
          actorId: current.id, action: 'security.recovery_completed', subject: current.id, metadata: { requestId: recovery.id },
        });
      }
      return { enrolled, completed };
    });
  }

  async beginLogin(identity: AuthIdentity) {
    const keys = await this.db.platformSecurityKey.findMany({
      where: { identityId: identity.id, ...activeKeys }, select: { id: true },
    });
    if (await this.approvedRecovery(this.db, identity)) {
      throw new UnauthorizedException();
    }
    if (keys.length < 2) throw new UnauthorizedException();
    const options = await generateAuthenticationOptions({
      rpID: this.rpID, userVerification: 'required', timeout: challengeLifetime, allowCredentials: keys,
    });
    return { ticket: await this.issue(identity, 'sign_in', options.challenge, null), options };
  }

  async finishLogin(sessions: AuthSessions, ticket: string, response: AuthenticationResponseJSON) {
    const challenge = await this.claim(ticket, 'sign_in', null);
    return sessions.openPlatformKeySession(challenge.identityId, async (tx, identity) => {
      if (digestToken(identity.passwordHash) !== challenge.passwordTag) throw new UnauthorizedException();
      if (await this.approvedRecovery(tx, identity)) {
        throw new UnauthorizedException();
      }
      const key = await tx.platformSecurityKey.findUnique({ where: { id: response.id } });
      if (!key || key.identityId !== identity.id || key.revokedAt || key.recoveryId) throw new UnauthorizedException();
      const verification = await verifyAuthenticationResponse({
        response, expectedChallenge: challenge.challenge, expectedOrigin: this.origin, expectedRPID: this.rpID,
        requireUserVerification: true, credential: { id: key.id, publicKey: key.publicKey, counter: Number(key.counter) },
      }).catch(() => { throw new UnauthorizedException(); });
      if (!verification.verified || verification.authenticationInfo.credentialDeviceType !== 'singleDevice'
        || verification.authenticationInfo.credentialBackedUp) throw new UnauthorizedException();
      await tx.platformSecurityKey.update({
        where: { id: key.id }, data: { counter: BigInt(verification.authenticationInfo.newCounter) },
      });
    });
  }

  private approvedRecovery(db: Pick<PrismaClient, 'platformRecovery'>, identity: AuthIdentity) {
    return db.platformRecovery.count({
      where: { identityId: identity.id, approvedAt: { gt: identity.platformKeysEnabledAt ?? identity.createdAt }, completedAt: null },
    });
  }

  private async registrationOptions(identity: AuthIdentity, recoveryId?: string) {
    const keys = await this.db.platformSecurityKey.findMany({
      where: { identityId: identity.id, ...(recoveryId ? { OR: [activeKeys, { recoveryId }] } : activeKeys) },
      select: { id: true },
    });
    return generateRegistrationOptions({
      rpName: 'ERP Platform Administration', rpID: this.rpID,
      userName: identity.email, userID: Buffer.from(identity.id.replaceAll('-', ''), 'hex'),
      attestationType: 'none', timeout: challengeLifetime, excludeCredentials: keys,
      authenticatorSelection: { authenticatorAttachment: 'cross-platform', residentKey: 'discouraged', userVerification: 'required' },
    });
  }

  private async registrationProof(response: RegistrationResponseJSON, challenge: string) {
    const verification = await verifyRegistrationResponse({
      response, expectedChallenge: challenge, expectedOrigin: this.origin,
      expectedRPID: this.rpID, requireUserVerification: true,
    }).catch(() => { throw new UnauthorizedException(); });
    if (!verification.verified || verification.registrationInfo.credentialDeviceType !== 'singleDevice'
      || verification.registrationInfo.credentialBackedUp) throw new UnauthorizedException();
    return verification.registrationInfo.credential;
  }

  private async recovery(token: string) {
    const item = await this.db.platformRecovery.findUnique({
      where: { ticketHash: digestToken(token) }, include: { identity: true },
    });
    if (!item || !item.approvedAt || item.completedAt || item.expiresAt <= new Date()
      || item.passwordTag !== digestToken(item.identity.passwordHash)) throw new UnauthorizedException();
    return item;
  }

  private async issue(identity: AuthIdentity, purpose: PlatformKeyPurpose, challenge: string, sessionId: string | null, recoveryId: string | null = null) {
    const ticket = randomToken();
    await this.db.platformKeyChallenge.create({ data: {
      hash: digestToken(ticket), identityId: identity.id, sessionId, recoveryId, purpose, challenge,
      passwordTag: digestToken(identity.passwordHash), expiresAt: new Date(Date.now() + challengeLifetime),
    } });
    return ticket;
  }

  private async claim(ticket: string, purpose: PlatformKeyPurpose, sessionId: string | null, recoveryId: string | null = null) {
    const hash = digestToken(ticket);
    const now = new Date();
    const updated = await this.db.platformKeyChallenge.updateMany({
      where: { hash, purpose, sessionId, recoveryId, expiresAt: { gt: now }, usedAt: null }, data: { usedAt: now },
    });
    if (updated.count !== 1) throw new UnauthorizedException();
    return this.db.platformKeyChallenge.findUniqueOrThrow({ where: { hash } });
  }
}
