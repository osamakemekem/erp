import { spawn, type ChildProcess } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { PrismaClient, type Prisma } from '@erp/database';
import { BackupJobError, encryptArchive } from './backup-archive.js';
import type { BackupSettings } from './backup-config.js';

const evidenceTables = ['_prisma_migrations','OrgTenant','OrgCompany','LedgerEntry','SalesInvoice','StockBalance'] as const;
const processLimit = 30 * 60 * 1000;

async function evidence(reader: Prisma.TransactionClient,schema: string) {
  const schemaName = '"' + schema + '"';
  const sql = evidenceTables.map((table) => `SELECT '${table}' AS name,count(*)::text AS count FROM ${schemaName}."${table}"`).join(' UNION ALL ');
  const counts = await reader.$queryRawUnsafe<{ name: string; count: string }[]>(sql);
  const [schemaHistory] = await reader.$queryRawUnsafe<{ digest: string }[]>(
    `SELECT md5(coalesce(string_agg(migration_name || ':' || checksum,',' ORDER BY migration_name),'')) AS digest
     FROM ${schemaName}."_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`);
  return { schema,counts: Object.fromEntries(counts.map(({ name,count }) => [name,count])),migrations: schemaHistory?.digest ?? '' };
}

export type BackupEvidence = Awaited<ReturnType<typeof evidence>>;

function processFor(config: BackupSettings, endpoint: URL, command: 'pg_dump' | 'pg_restore', args: string[]) {
  const database = decodeURIComponent(endpoint.pathname.slice(1));
  const username = decodeURIComponent(endpoint.username);
  const cli = [...args,'--dbname=' + database,'--username=' + username,'--no-password'];
  const local = config.driver === 'erpDocker';
  return local ? spawn('docker',['exec','-i','erp-platform-local-postgres-1',command,...cli],{
    stdio: ['pipe','pipe','pipe'],windowsHide: true,signal: AbortSignal.timeout(processLimit),
  }) : spawn(command,[...cli,'--host=' + endpoint.hostname.replace(/^\[|\]$/g,''),'--port=' + (endpoint.port || '5432')],{
    env: { ...process.env,PGPASSWORD: decodeURIComponent(endpoint.password),PGSSLMODE: endpoint.searchParams.get('sslmode') ?? 'verify-full' },
    stdio: ['pipe','pipe','pipe'],windowsHide: true,signal: AbortSignal.timeout(processLimit),
  });
}

function completion(process: ChildProcess,code: string) {
  process.stderr?.resume();
  return new Promise<void>((resolve,reject) => {
    process.once('error',() => reject(new BackupJobError(code)));
    process.once('close',(status) => status === 0 ? resolve() : reject(new BackupJobError(code)));
  });
}

export async function createSnapshot(database: PrismaClient,config: BackupSettings,path: string) {
  return database.$transaction(async (tx) => {
    const [record] = await tx.$queryRaw<{ snapshot: string; captured: Date }[]>`
      SELECT pg_export_snapshot() AS snapshot,transaction_timestamp() AS captured`;
    if (!record) throw new BackupJobError('snapshotUnavailable');
    const manifest = await evidence(tx,config.schema);
    const process = processFor(config,config.source,'pg_dump',[
      '--format=custom','--schema=' + config.schema,'--snapshot=' + record.snapshot,'--lock-wait-timeout=10000',
    ]);
    process.stdin.end();
    const exited = completion(process,'dumpFailed');
    try {
      const [archive] = await Promise.all([encryptArchive(process.stdout,path,config.key,config.maxBytes),exited]);
      return { ...archive,manifest,capturedAt: record.captured };
    } catch (error) {
      process.kill();await exited.catch(() => undefined);throw error;
    }
  },{ isolationLevel: 'RepeatableRead',timeout: processLimit + 60_000 });
}

export async function restoreSnapshot(config: BackupSettings,path: string,manifest: BackupEvidence) {
  if (!config.target) throw new BackupJobError('restoreUnavailable');
  if (manifest.schema !== config.schema) throw new BackupJobError('restoreSchema');
  const target = new PrismaClient({ datasourceUrl: config.target.href,log: [] });
  try {
    const [state] = await target.$queryRaw<{ name: string; empty: boolean }[]>`SELECT current_database() AS name,
      NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname !~ '^pg_')
      AND NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname !~ '^pg_') AS empty`;
    if (!state?.empty || state.name !== decodeURIComponent(config.target.pathname.slice(1)) || state.name === config.sourceDatabase) {
      throw new BackupJobError('restoreTargetNotEmpty');
    }
    const process = processFor(config,config.target,'pg_restore',['--single-transaction','--exit-on-error','--no-owner']);
    process.stdout.resume();
    const exited = completion(process,'restoreFailed');
    try { await Promise.all([pipeline(createReadStream(path),process.stdin),exited]); }
    catch (error) { process.kill();await exited.catch(() => undefined);throw error; }
    const current = await evidence(target,config.schema);
    if (current.migrations !== manifest.migrations || evidenceTables.some((table) => current.counts[table] !== manifest.counts[table])) {
      throw new BackupJobError('restoreEvidence');
    }
    return current;
  } finally { await target.$disconnect(); }
}
