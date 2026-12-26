import { BadRequestException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { randomInt } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import type { AuthChallengeKind, AuthIdentity, AuthRealm, Prisma, PrismaClient } from '@erp/database';
import { digestToken, hashPassword, matchesPassword, randomToken, sealCapture } from './crypto.js';

export async function lockIdentity(db: Prisma.TransactionClient, id: string) {
  await db.$queryRaw`SELECT "id" FROM "AuthIdentity" WHERE "id" = ${id}::uuid FOR UPDATE`;
  return db.authIdentity.findUniqueOrThrow({ where: { id } });
}

async function issueChallenge(db: Prisma.TransactionClient, secret: string, identityId: string, kind: AuthChallengeKind) {
  const token = randomToken();
  const hash = digestToken(token);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + (kind === 'verify' ? 60 : 15) * 60_000);
  await db.authChallenge.updateMany({ where: { identityId, kind, usedAt: null }, data: { usedAt: now } });
  await db.authChallenge.create({
    data: {
      hash, kind, identityId, expiresAt,
      capture: { create: { envelope: sealCapture(secret, hash, token) } },
    },
  });
  const [queued] = await db.$queryRaw<{ accepted: boolean }[]>`SELECT auth_mail_enqueue_challenge(${hash}) AS accepted`;
  if (!queued?.accepted) throw new ServiceUnavailableException();
}

export async function provisionIdentity(db: PrismaClient, secret: string, realm: AuthRealm, email: string, password: string,publicRegistration = false) {
  const passwordHash = await hashPassword(password);
  await db.$transaction(async (tx) => {
    const identity = await tx.authIdentity.create({ data: { realm, email, passwordHash,publicRegistration } });
    await issueChallenge(tx, secret, identity.id, 'verify');
  });
}

export async function requestChallenge(db: PrismaClient, secret: string, realm: AuthRealm, email: string, kind: AuthChallengeKind) {
  const ready = delay(randomInt(130, 230));
  try {
    const identity = await db.authIdentity.findUnique({ where: { realm_email: { realm, email } } });
    if (!identity) return;
    await db.$transaction(async (tx) => {
      const current = await lockIdentity(tx, identity.id);
      if (Boolean(current.verifiedAt) === (kind === 'reset')) {
        await issueChallenge(tx, secret, current.id, kind);
      }
    });
  } finally {
    await ready;
  }
}

type ChallengeProof = { kind: 'verify'; token: string } | { kind: 'reset'; token: string; password: string };

export async function useChallenge(db: PrismaClient, realm: AuthRealm, proof: ChallengeProof) {
  const { kind, token } = proof;
  const hash = digestToken(token);
  const challenge = await db.authChallenge.findFirst({
    where: { hash, kind, usedAt: null, expiresAt: { gt: new Date() }, identity: { realm } },
    select: { identityId: true },
  });
  if (!challenge) throw new BadRequestException();

  const passwordHash = proof.kind === 'reset' ? await hashPassword(proof.password) : undefined;
  await db.$transaction(async (tx) => {
    await lockIdentity(tx, challenge.identityId);
    const now = new Date();
    const accepted = await tx.authChallenge.updateMany({
      where: { hash, usedAt: null, expiresAt: { gt: now } }, data: { usedAt: now },
    });
    if (accepted.count !== 1) throw new BadRequestException();
    if (passwordHash) {
      await replacePassword(tx, challenge.identityId, passwordHash, now);
    } else {
      await tx.authIdentity.update({ where: { id: challenge.identityId }, data: { verifiedAt: now } });
    }
  });
}

async function replacePassword(db: Prisma.TransactionClient, id: string, passwordHash: string, now: Date) {
  await db.authIdentity.update({ where: { id }, data: { passwordHash } });
  await db.authChallenge.updateMany({ where: { identityId: id, kind: 'reset', usedAt: null }, data: { usedAt: now } });
  await db.authSession.updateMany({ where: { identityId: id, revokedAt: null }, data: { revokedAt: now } });
}

export async function changePassword(db: PrismaClient, sessionId: string, identity: AuthIdentity, currentPassword: string, newPassword: string) {
  if (!await matchesPassword(currentPassword, identity.passwordHash)) throw new UnauthorizedException();
  const newHash = await hashPassword(newPassword);
  await db.$transaction(async (tx) => {
    const current = await lockIdentity(tx, identity.id);
    if (current.passwordHash !== identity.passwordHash) throw new UnauthorizedException();
    await tx.$queryRaw`SELECT "id" FROM "AuthSession" WHERE "id" = ${sessionId}::uuid FOR UPDATE`;
    const active = await tx.authSession.findFirst({
      where: { id: sessionId, identityId: identity.id, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { id: true },
    });
    if (!active) throw new UnauthorizedException();
    await replacePassword(tx, identity.id, newHash, new Date());
  });
}
