import { z } from 'zod';

const settings = z.object({
  ERP_BACKUP_S3_ENDPOINT: z.url(),
  ERP_BACKUP_S3_BUCKET: z.string().regex(/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/),
  ERP_BACKUP_S3_PREFIX: z.string().regex(/^[a-z0-9][a-z0-9/_-]{1,100}[a-z0-9]$/)
    .refine((value) => !value.includes('//')),
  ERP_BACKUP_S3_REGION: z.string().regex(/^[a-z0-9-]{1,30}$/).default('us-east-1'),
  ERP_BACKUP_S3_ACCESS_KEY: z.string().min(4).max(256),
  ERP_BACKUP_S3_SECRET_KEY: z.string().min(12).max(512),
  ERP_BACKUP_S3_SESSION_TOKEN: z.string().min(1).max(8192).optional(),
  ERP_BACKUP_ENCRYPTION_KEY: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  ERP_BACKUP_UTC_HOUR: z.coerce.number().int().min(0).max(23).default(2),
  ERP_BACKUP_RETENTION_DAYS: z.coerce.number().int().min(1).max(3650).default(30),
  ERP_BACKUP_MAX_BYTES: z.coerce.number().int().min(1024 * 1024).max(50 * 1024 ** 3).default(5 * 1024 ** 3),
  ERP_BACKUP_POSTGRES_DRIVER: z.enum(['installed','erpDocker']).default('installed'),
  ERP_BACKUP_RESTORE_DATABASE_URL: z.url().optional(),
});

const local = new Set(['127.0.0.1','localhost','[::1]']);
const identifier = /^[a-z_][a-z0-9_]{0,62}$/;

export function backupSettings(input: NodeJS.ProcessEnv,databaseUrl: string) {
  if (input.ERP_BACKUP_ENABLED !== 'true') return undefined;
  const parsed = settings.safeParse(input);
  if (!parsed.success) throw new Error('Invalid ERP backup configuration: ' + parsed.error.issues.map((error) => error.path.join('.')).join(', '));
  const values = parsed.data;
  const source = new URL(databaseUrl);
  const schema = source.searchParams.get('schema') ?? 'public';
  const sourceDatabase = decodeURIComponent(source.pathname.slice(1));
  if (!identifier.test(schema) || !identifier.test(sourceDatabase)) throw new Error('Invalid ERP backup source namespace');
  const endpoint = new URL(values.ERP_BACKUP_S3_ENDPOINT);
  if ((endpoint.protocol !== 'https:' && !(endpoint.protocol === 'http:' && local.has(endpoint.hostname) && input.NODE_ENV === 'development')) ||
    endpoint.username || endpoint.password || endpoint.search || endpoint.hash || endpoint.pathname !== '/') {
    throw new Error('Invalid ERP backup storage origin');
  }
  const driver = values.ERP_BACKUP_POSTGRES_DRIVER;
  if (driver === 'erpDocker' && (!local.has(source.hostname) || source.port !== '55432' || sourceDatabase !== 'erp' ||
    input.NODE_ENV !== 'development')) throw new Error('ERP Docker backup driver requires the isolated local ERP database');
  const target = values.ERP_BACKUP_RESTORE_DATABASE_URL && new URL(values.ERP_BACKUP_RESTORE_DATABASE_URL);
  if (target) {
    const name = decodeURIComponent(target.pathname.slice(1));
    if (!['postgres:','postgresql:'].includes(target.protocol) || !/^erp_recovery_[a-z0-9_]{3,47}$/.test(name) || name === sourceDatabase ||
      (driver === 'erpDocker' && (!local.has(target.hostname) || target.port !== '55432'))) {
      throw new Error('ERP restore requires a separate recovery database');
    }
    target.searchParams.set('schema',schema);
  }
  return { source,sourceDatabase,schema,target,driver,endpoint: endpoint.origin,bucket: values.ERP_BACKUP_S3_BUCKET,
    prefix: values.ERP_BACKUP_S3_PREFIX + '/', region: values.ERP_BACKUP_S3_REGION,
    credentials: { accessKeyId: values.ERP_BACKUP_S3_ACCESS_KEY,secretAccessKey: values.ERP_BACKUP_S3_SECRET_KEY,
      sessionToken: values.ERP_BACKUP_S3_SESSION_TOKEN },key: Buffer.from(values.ERP_BACKUP_ENCRYPTION_KEY,'base64url'),
    utcHour: values.ERP_BACKUP_UTC_HOUR,retentionDays: values.ERP_BACKUP_RETENTION_DAYS,maxBytes: values.ERP_BACKUP_MAX_BYTES };
}

export type BackupSettings = NonNullable<ReturnType<typeof backupSettings>>;
