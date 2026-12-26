import { Worker, UnrecoverableError } from 'bullmq';
import { databaseUrl, loadProjectEnv, redisUrl } from '@erp/config';
import { foundationQueue, workerRedisOptions } from '@erp/queue';
import { organizationExports } from './organization-export.js';
import { eInvoiceJobs } from './e-invoice-jobs.js';
import { commerceEvents } from './commerce-events.js';
import { platformBillingSchedule } from './platform-billing.js';
import { backupSettings } from './backup-config.js';
import { platformBackups } from './platform-backups.js';
import { authMailSchedule } from './auth-mail-schedule.js';

function scopedDatabase(primaryUrl: string, configuredUrl: string | undefined, variable: string) {
  if (configuredUrl === undefined) return primaryUrl;
  const parsed = databaseUrl.safeParse(configuredUrl);
  if (!parsed.success) throw new Error('Invalid worker configuration: ' + variable);
  const primary = new URL(primaryUrl);
  const scoped = new URL(parsed.data);
  if (primary.hostname !== scoped.hostname || (primary.port || '5432') !== (scoped.port || '5432')
    || primary.pathname !== scoped.pathname || (primary.searchParams.get('schema') ?? 'public') !==
      (scoped.searchParams.get('schema') ?? 'public')) {
    throw new Error(variable + ' must use the ERP database and schema');
  }
  return parsed.data;
}

async function main() {
  loadProjectEnv();
  const result = redisUrl.safeParse(process.env.REDIS_URL);
  if (!result.success) throw new Error('Invalid worker configuration: REDIS_URL');
  const database = databaseUrl.safeParse(process.env.DATABASE_URL);
  if (!database.success) throw new Error('Invalid worker configuration: DATABASE_URL');
  const restrictedExport = process.env.ERP_ORGANIZATION_EXPORT_DATABASE_URL;
  const exportDatabase = scopedDatabase(database.data, restrictedExport, 'ERP_ORGANIZATION_EXPORT_DATABASE_URL');
  const restrictedAnalytics = process.env.ERP_ANALYTICS_DATABASE_URL;
  const analyticsDatabase = scopedDatabase(database.data, restrictedAnalytics, 'ERP_ANALYTICS_DATABASE_URL');
  const restrictedCommerce = process.env.ERP_COMMERCE_DATABASE_URL;
  const commerceDatabase = scopedDatabase(database.data, restrictedCommerce, 'ERP_COMMERCE_DATABASE_URL');
  const restrictedBilling = process.env.ERP_PLATFORM_BILLING_DATABASE_URL;
  const billingDatabase = scopedDatabase(database.data, restrictedBilling, 'ERP_PLATFORM_BILLING_DATABASE_URL');
  const restrictedEta = process.env.ERP_ETA_DATABASE_URL;
  const etaDatabase = scopedDatabase(database.data, restrictedEta, 'ERP_ETA_DATABASE_URL');
  const authMail = authMailSchedule(process.env);
  const organizations = organizationExports(exportDatabase, result.data, restrictedExport !== undefined);
  const eInvoicing = eInvoiceJobs(etaDatabase, restrictedEta !== undefined);
  const commerce = commerceEvents(commerceDatabase, restrictedCommerce !== undefined);
  const billing = platformBillingSchedule(billingDatabase, analyticsDatabase, {
    analytics: restrictedAnalytics !== undefined, billing: restrictedBilling !== undefined,
  });
  const settings = backupSettings(process.env,database.data);
  const backups = settings && platformBackups(database.data,settings);

  const worker = new Worker(foundationQueue, async () => {
    throw new UnrecoverableError('P01 has no registered jobs.');
  }, { connection: workerRedisOptions(result.data) });
  worker.on('error', () => console.error(JSON.stringify({ level: 'error', message: 'Worker connection error' })));

  let closing = false;
  async function stop() {
    if (closing) return;
    closing = true;
    await Promise.all([worker.close(), organizations.close(), eInvoicing?.close(), commerce.close(), billing.close(), backups?.close(), authMail?.close()])
      .catch(() => { process.exitCode = 1; });
  }
  process.once('SIGINT', () => void stop());
  process.once('SIGTERM', () => void stop());

  try {
    await Promise.all([worker.waitUntilReady(), organizations.ready(), billing.ready(), commerce.ready(), eInvoicing?.ready(), authMail?.ready()]);
    if (!closing) {
      organizations.start();
      eInvoicing?.start();
      commerce.start();
      billing.start();
      backups?.start();
      authMail?.start();
      console.log(JSON.stringify({ level: 'info', message: 'BullMQ worker ready' }));
    }
  } catch {
    if (!closing) {
      await stop();
      throw new Error('BullMQ worker could not initialize.');
    }
  }
}

main().catch((error: Error) => {
  console.error(JSON.stringify({ level: 'error', message: error.message }));
  process.exitCode = 1;
});
