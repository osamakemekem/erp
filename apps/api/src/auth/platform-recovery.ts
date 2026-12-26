import { ConflictException, ForbiddenException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import type { AuthIdentity, Prisma, PrismaClient } from '@erp/database';
import { lockIdentity } from './accounts.js';
import { digestToken, matchesPassword, randomToken } from './crypto.js';
import type { AuthSessions } from './sessions.js';
import { platformSecurityAudit } from './platform-audit.js';

type Session = Awaited<ReturnType<AuthSessions['lookup']>>;
const approvalWindow = 15 * 60_000;
const requestWindow = 24 * 60 * 60_000;

export function activeRecovery(identityId: string, now = new Date()) {
  return { identityId, expiresAt: { gt: now }, completedAt: null };
}

export class PlatformRecovery {
  constructor(private readonly db: PrismaClient) {}

  async issueCodes(session: Session, password: string) {
    if (!await matchesPassword(password, session.identity.passwordHash)) throw new UnauthorizedException();
    const codes = Array.from({ length: 5 }, () => randomToken());
    await this.db.$transaction(async (tx) => {
      const identity = await lockIdentity(tx, session.identityId);
      await this.requireRecentSession(tx, session.id, identity);
      if (identity.passwordHash !== session.identity.passwordHash) throw new UnauthorizedException();
      if (await tx.platformRecovery.count({ where: activeRecovery(identity.id) })) throw new ConflictException();
      await tx.platformRecoveryCode.updateMany({ where: { identityId: identity.id, usedAt: null }, data: { usedAt: new Date() } });
      await tx.platformRecoveryCode.createMany({ data: codes.map((code) => ({ hash: digestToken(code), identityId: identity.id })) });
      await this.audit(tx, identity.id, 'security.recovery_codes_issued', identity.id, {});
    });
    return { codes };
  }

  async request(identity: AuthIdentity, code: string) {
    const token = randomToken();
    const now = new Date();
    const item = await this.db.$transaction(async (tx) => {
      const current = await lockIdentity(tx, identity.id);
      if (current.realm !== 'platform' || !current.verifiedAt || !current.platformKeysEnabledAt
        || current.passwordHash !== identity.passwordHash) throw new UnauthorizedException();
      if (await tx.platformRecovery.count({ where: activeRecovery(current.id, now) })) throw new ConflictException();
      const used = await tx.platformRecoveryCode.updateMany({
        where: { hash: digestToken(code), identityId: current.id, usedAt: null }, data: { usedAt: now },
      });
      if (!used.count) throw new UnauthorizedException();
      const record = await tx.platformRecovery.create({ data: {
        identityId: current.id, ticketHash: digestToken(token), passwordTag: digestToken(current.passwordHash),
        expiresAt: new Date(now.getTime() + requestWindow),
      } });
      await this.audit(tx, current.id, 'security.recovery_requested', current.id, { requestId: record.id });
      return record;
    });
    return { id: item.id, token, expiresAt: item.expiresAt };
  }

  review(session: Session, id: string, caseReference?: string) {
    return this.db.$transaction(async (tx) => {
      const target = await tx.platformRecovery.findUnique({ where: { id }, select: { identityId: true } });
      if (!target) throw new NotFoundException();
      if (session.identityId === target.identityId) throw new ForbiddenException();
      // Order identity locks consistently when operators review each other's requests.
      await tx.$queryRaw`SELECT id FROM "AuthIdentity" WHERE id IN (${target.identityId}::uuid, ${session.identityId}::uuid)
        ORDER BY id FOR UPDATE`;
      const actor = await tx.authIdentity.findUniqueOrThrow({ where: { id: session.identityId } });
      await this.requireRecentSession(tx, session.id, actor);
      const item = await tx.platformRecovery.findUniqueOrThrow({
        where: { id }, include: { identity: true, approvals: { select: { approverId: true } } },
      });
      const now = new Date();
      if (item.expiresAt <= now || item.completedAt || item.passwordTag !== digestToken(item.identity.passwordHash)) {
        throw new NotFoundException();
      }
      let approvals = item.approvals.length;
      let approved = item.approvedAt !== null;
      let reviewed = item.approvals.some(({ approverId }) => approverId === actor.id);
      if (caseReference && !reviewed && !approved) {
        await tx.platformRecoveryApproval.create({ data: { recoveryId: id, approverId: actor.id, caseReference } });
        reviewed = true;
        approvals++;
        approved = approvals === 2;
        if (approved) {
          await tx.platformRecovery.update({ where: { id }, data: { approvedAt: now } });
          await tx.authSession.updateMany({ where: { identityId: item.identityId, revokedAt: null }, data: { revokedAt: now } });
        }
        await this.audit(tx, actor.id, 'security.recovery_approved', item.identityId, { requestId: id, approvals });
      }
      return { id, email: item.identity.email, approvals, approved, reviewed, expiresAt: item.expiresAt };
    });
  }

  private async requireRecentSession(tx: Prisma.TransactionClient, sessionId: string, identity: AuthIdentity) {
    if (identity.realm !== 'platform' || !identity.verifiedAt || !identity.platformKeysEnabledAt) throw new ForbiddenException();
    await tx.$queryRaw`SELECT id FROM "AuthSession" WHERE id = ${sessionId}::uuid FOR UPDATE`;
    const now = new Date();
    const recent = new Date(Math.max(now.getTime() - approvalWindow, identity.platformKeysEnabledAt.getTime()));
    const session = await tx.authSession.count({
      where: { id: sessionId, identityId: identity.id, platformKeyAuthenticatedAt: { gte: recent }, expiresAt: { gt: now }, revokedAt: null },
    });
    if (!session) throw new ForbiddenException();
  }

  private audit(tx: Prisma.TransactionClient, actorId: string, action: string, subject: string, metadata: Prisma.InputJsonObject) {
    return platformSecurityAudit(tx, { actorId, action, subject, metadata });
  }
}
