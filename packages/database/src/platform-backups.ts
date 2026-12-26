import { randomUUID } from 'node:crypto';
import type { PlatformBackupKind, Prisma, PrismaClient } from '@prisma/client';
import { PlatformPolicyError, platformTransaction } from './platform.js';

const history = { id: true,kind: true,status: true,sourceId: true,scheduledDay: true,errorCode: true,createdAt: true,
  capturedAt: true,startedAt: true,finishedAt: true,expiresAt: true,purgedAt: true,bytes: true,durationMs: true,
  recoveryAgeMs: true } satisfies Prisma.PlatformBackupJobSelect;

export function platformBackupStore(database: PrismaClient,actorId: string) {
  return {
    history(page: number) {
      return platformTransaction(database,async (tx) => {
        const [rows,total,lastBackup,lastRestore] = await Promise.all([
          tx.platformBackupJob.findMany({ select: history,orderBy: [{ createdAt: 'desc' },{ id: 'asc' }],take: 25,skip: 25 * (page - 1) }),
          tx.platformBackupJob.count(),
          tx.platformBackupJob.findFirst({ where: { kind: 'backup',status: 'complete',purgedAt: null,expiresAt: { gt: new Date() } },
            select: history,orderBy: { capturedAt: 'desc' } }),
          tx.platformBackupJob.findFirst({ where: { kind: 'restore',status: 'complete' },select: history,orderBy: { finishedAt: 'desc' } }),
        ]);
        const serialize = (row: Prisma.PlatformBackupJobGetPayload<{ select: typeof history }>) => ({ ...row,
          bytes: row.bytes?.toString() ?? null,recoveryAgeMs: row.recoveryAgeMs?.toString() ?? null });
        return { rows: rows.map(serialize),total,page,pageSize: 25,
          lastBackup: lastBackup && serialize(lastBackup),lastRestore: lastRestore && serialize(lastRestore) };
      });
    },
    request(kind: PlatformBackupKind,sourceId: string | null) {
      return platformTransaction(database,async (tx) => {
        if (kind === 'restore' && !await tx.platformBackupJob.findFirst({ where: { id: sourceId ?? undefined,
          kind: 'backup',status: 'complete',purgedAt: null,expiresAt: { gt: new Date() } },select: { id: true } })) {
          throw new PlatformPolicyError('unavailable');
        }
        const [job] = await tx.$queryRaw<{ id: string; kind: PlatformBackupKind; status: 'queued' }[]>`
          INSERT INTO "PlatformBackupJob" (id,kind,"requestedById","sourceId")
          VALUES (${randomUUID()}::uuid,${kind}::"PlatformBackupKind",${actorId}::uuid,${sourceId}::uuid)
          ON CONFLICT DO NOTHING RETURNING id,kind,status`;
        if (!job) throw new PlatformPolicyError('conflict');
        await tx.platformAudit.createMany({ data: { actorId,action: 'backup.' + kind + '.queued',subject: job.id,
          metadata: { sourceId } } });
        return job;
      });
    },
  };
}

export async function enqueueDailyBackup(database: PrismaClient,day: string) {
  await database.$executeRaw`INSERT INTO "PlatformBackupJob" (id,kind,"scheduledDay")
    VALUES (gen_random_uuid(),'backup',${day}::date) ON CONFLICT DO NOTHING`;
}

export async function claimBackupJob(database: PrismaClient,stopBefore: Date) {
  await database.platformBackupJob.updateMany({ where: { status: 'running',startedAt: { lt: stopBefore } },
    data: { status: 'failed',errorCode: 'interrupted',finishedAt: new Date() } });
  const [row] = await database.$queryRaw<{ id: string; kind: PlatformBackupKind; sourceId: string | null; startedAt: Date }[]>`
    WITH next AS (SELECT id FROM "PlatformBackupJob" WHERE status = 'queued' ORDER BY "createdAt",id LIMIT 1 FOR UPDATE SKIP LOCKED)
    UPDATE "PlatformBackupJob" j SET status = 'running',"startedAt" = clock_timestamp() FROM next WHERE j.id = next.id
    RETURNING j.id,j.kind,j."sourceId",j."startedAt"`;
  return row ?? null;
}
