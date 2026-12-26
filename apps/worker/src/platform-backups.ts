import { createReadStream,createWriteStream } from 'node:fs';
import { mkdtemp,rmdir,unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { DeleteObjectCommand,GetObjectCommand,HeadObjectCommand,S3Client } from '@aws-sdk/client-s3';
import { Upload } from '@aws-sdk/lib-storage';
import { claimBackupJob,enqueueDailyBackup,PrismaClient,type Prisma } from '@erp/database';
import { BackupJobError,decryptArchive,limitStream } from './backup-archive.js';
import type { BackupSettings } from './backup-config.js';
import { createSnapshot,restoreSnapshot,type BackupEvidence } from './backup-postgres.js';

const hour = 3600000;
const day = 24 * hour;

type BackupOutcome = {
  level: 'info' | 'error';
  event: 'platform.backup.job';
  kind: 'backup' | 'restore';
  status: 'complete' | 'failed';
  durationMs: number;
  recoveryAgeMs?: number;
  errorCode?: string;
};

function logOutcome(event: BackupOutcome) {
  const message = JSON.stringify(event);
  if (event.level === 'error') console.error(message);
  else console.log(message);
}

export function platformBackups(databaseUrl: string,config: BackupSettings,emit = logOutcome) {
  const database = new PrismaClient({ datasourceUrl: databaseUrl,log: [] });
  const client = new S3Client({ endpoint: config.endpoint,region: config.region,forcePathStyle: true,
    credentials: config.credentials,requestChecksumCalculation: 'WHEN_REQUIRED',responseChecksumValidation: 'WHEN_REQUIRED' });
  const keyFor = (id: string) => config.prefix + id + '.pgdump.enc';
  const deadline = () => AbortSignal.timeout(30 * 60 * 1000);
  let timer: NodeJS.Timeout | undefined;
  let running: Promise<void> | undefined;

  async function expire() {
    const expired = await database.platformBackupJob.findMany({ where: { kind: 'backup',status: 'complete',purgedAt: null,
      expiresAt: { lte: new Date(Date.now() - hour) } },select: { id: true,objectKey: true },take: 10 });
    for (const row of expired) {
      if (row.objectKey !== keyFor(row.id)) continue;
      await client.send(new DeleteObjectCommand({ Bucket: config.bucket,Key: row.objectKey }),{ abortSignal: deadline() });
      await database.platformBackupJob.update({ where: { id: row.id },data: { purgedAt: new Date() } });
    }
  }

  async function runOnce(now = new Date()) {
    if (now.getUTCHours() >= config.utcHour) await enqueueDailyBackup(database,now.toISOString().slice(0,10));
    const job = await claimBackupJob(database,new Date(Date.now() - 2 * hour));
    if (!job) { await expire();return; }
    const { id,kind,startedAt } = job;
    const began = performance.now();
    async function finish(data: Prisma.PlatformBackupJobUpdateManyMutationInput & {
      status: BackupOutcome['status']; recoveryAgeMs?: bigint; errorCode?: string;
    }) {
      const durationMs = Math.round(performance.now() - began);
      const { count } = await database.platformBackupJob.updateMany({ where: { id,status: 'running' },data: {
        ...data,finishedAt: new Date(Math.max(Date.now(),startedAt.getTime())),durationMs,
      } });
      if (count === 1) emit({
        level: data.status === 'failed' ? 'error' : 'info',event: 'platform.backup.job',kind,status: data.status,
        durationMs,errorCode: data.errorCode,recoveryAgeMs: data.recoveryAgeMs === undefined ? undefined : Number(data.recoveryAgeMs),
      });
    }
    let directory: string | undefined;
    let encrypted: string | undefined;
    let archive: string | undefined;
    try {
      directory = await mkdtemp(join(tmpdir(),'erp-backup-'));
      encrypted = join(directory,'archive.enc');
      archive = join(directory,'archive.pgdump');
      if (job.kind === 'backup') {
        const snapshot = await createSnapshot(database,config,encrypted);
        const key = keyFor(job.id);
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(),30 * 60 * 1000);
        try {
          await new Upload({ client,abortController: controller,params: { Bucket: config.bucket,Key: key,
            Body: createReadStream(encrypted),ContentLength: snapshot.bytes,ContentType: 'application/octet-stream',
            Metadata: { sha256: snapshot.sha256 } } }).done();
        } finally { clearTimeout(timeout); }
        const remote = await client.send(new HeadObjectCommand({ Bucket: config.bucket,Key: key }),{ abortSignal: deadline() });
        if (remote.ContentLength !== snapshot.bytes || remote.Metadata?.sha256 !== snapshot.sha256) throw new BackupJobError('uploadIntegrity');
        await finish({
          status: 'complete',objectKey: key,sha256: snapshot.sha256,bytes: BigInt(snapshot.bytes),manifest: snapshot.manifest,
          capturedAt: snapshot.capturedAt,expiresAt: new Date(Date.now() + config.retentionDays * day),
        });
      } else {
        const source = await database.platformBackupJob.findFirst({ where: { id: job.sourceId ?? undefined,kind: 'backup',
          status: 'complete',purgedAt: null,expiresAt: { gt: new Date() } } });
        if (!source || source.objectKey !== keyFor(source.id) || !source.bytes || !source.sha256 || !source.manifest || !source.capturedAt) {
          throw new BackupJobError('sourceUnavailable');
        }
        const object = await client.send(new GetObjectCommand({ Bucket: config.bucket,Key: source.objectKey }),{ abortSignal: deadline() });
        if (!(object.Body instanceof Readable)) throw new BackupJobError('downloadFailed');
        await pipeline(object.Body,limitStream(config.maxBytes),createWriteStream(encrypted,{ flags: 'wx',mode: 0o600 }),{ signal: deadline() });
        await decryptArchive(encrypted,archive,config.key,source.sha256,source.bytes);
        const manifest = await restoreSnapshot(config,archive,source.manifest as unknown as BackupEvidence);
        await finish({
          status: 'complete',manifest,
          recoveryAgeMs: BigInt(Math.max(0,job.startedAt.getTime() - source.capturedAt.getTime())),
        });
      }
    } catch (error) {
      await finish({
        status: 'failed',errorCode: error instanceof BackupJobError ? error.code : 'backupOperationFailed',
      });
    } finally {
      for (const path of [archive,encrypted]) if (path) await unlink(path).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error;
      });
      if (directory) await rmdir(directory);
    }
  }

  function tick() {
    if (running) return;
    running = runOnce().catch(() => console.error(JSON.stringify({ level: 'error',message: 'Platform backup worker failed' })))
      .finally(() => { running = undefined; });
  }

  return { runOnce,start() { timer = setInterval(tick,60_000);tick(); },
    async close() { clearInterval(timer);await running;client.destroy();await database.$disconnect(); } };
}
