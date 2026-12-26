import { randomUUID } from 'node:crypto';
import { organizationTransaction, PrismaClient, type Prisma } from '@erp/database';
import { etaProvider, type EInvoiceProvider, type EtaEnvironment } from './e-invoicing.js';

type Settings = { tenantId: string; companyId: string; mode: EtaEnvironment; issuerId: string };
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const idleMilliseconds = 15_000;
const leaseMilliseconds = 90_000;
const maxAttempts = 48;

async function databaseTime(tx: Prisma.TransactionClient) {
  const [clock] = await tx.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp() AS now`;
  if (!clock) throw new Error('E-invoice database time unavailable');
  return clock.now;
}

function configuration() {
  const mode = process.env.ERP_ETA_MODE;
  if (!mode) return;
  const tenantId = process.env.ERP_ETA_TENANT_ID;
  const companyId = process.env.ERP_ETA_COMPANY_ID;
  const issuerId = process.env.ERP_ETA_ISSUER_ID;
  const clientId = process.env.ERP_ETA_CLIENT_ID;
  const clientSecret = process.env.ERP_ETA_CLIENT_SECRET;
  if ((mode !== 'preprod' && mode !== 'production') || !tenantId || !uuid.test(tenantId) ||
      !companyId || !uuid.test(companyId) || !issuerId || !/^\d{9}$/.test(issuerId) || !clientId || !clientSecret) {
    throw new Error('Invalid e-invoicing worker configuration');
  }
  return { tenantId,companyId,mode,issuerId,clientId,clientSecret } satisfies Settings & { clientId: string; clientSecret: string };
}

export function eInvoiceJobs(databaseUrl: string, restricted: boolean) {
  const settings = configuration();
  if (!settings) return;
  const database = new PrismaClient({ datasourceUrl:databaseUrl,log:[] });
  const provider = etaProvider({ environment:settings.mode,clientId:settings.clientId,clientSecret:settings.clientSecret });
  let closing = false;
  let task: Promise<void> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const run = () => {
    task = processEInvoice(database,settings,provider)
      .catch(() => console.error(JSON.stringify({ level:'error',message:'E-invoice processing failed' })))
      .finally(() => { if (!closing) timer = setTimeout(run,idleMilliseconds); });
  };
  return {
    async ready() {
      if (!restricted) return;
      const [login] = await database.$queryRaw<{ allowed: boolean }[]>`
        SELECT NOT (r.rolsuper OR r.rolbypassrls OR r.rolcreaterole)
          AND pg_has_role(current_user, 'erp_eta_worker', 'USAGE')
          AND pg_has_role(current_user, 'erp_platform_organization', 'SET')
          AND NOT pg_has_role(current_user, 'erp_platform_organization', 'USAGE')
          AND NOT pg_has_role(current_user, 'erp_platform_api', 'MEMBER')
          AND NOT pg_has_role(current_user, 'erp_platform_operator', 'MEMBER')
          AND eta_worker_scope(${settings.tenantId}::uuid,${settings.companyId}::uuid,${settings.mode}) AS allowed
        FROM pg_roles r WHERE r.rolname = current_user`;
      if (!login?.allowed) throw new Error('ETA submission requires the registered company and environment login');
    },
    start: run,
    async close() {
      closing = true;
      clearTimeout(timer);
      await task;
      await database.$disconnect();
    },
  };
}

export async function processEInvoice(database: PrismaClient, settings: Settings, provider: EInvoiceProvider) {
  const { tenantId,companyId,mode,issuerId } = settings;
  const scope = { tenantId,companyId,provider:'eta',mode };
  const leaseToken = randomUUID();
  const job = await database.$transaction(async (tx) => {
    const now = await databaseTime(tx);
    await tx.salesEInvoiceSubmission.updateMany({
      where:{ ...scope,state:'sending',leaseUntil:{ lt:now } },
      data:{ state:'review',reason:'eta_submission_outcome_unknown',leaseToken:null,leaseUntil:null,updatedAt:now },
    });
    const [selected] = await tx.$queryRaw<{ id: string; state: 'queued' | 'submitted' }[]>`SELECT "id","state" FROM "SalesEInvoiceSubmission"
      WHERE "tenantId" = ${tenantId}::uuid AND "companyId" = ${companyId}::uuid AND "provider" = 'eta' AND "mode" = ${mode}
        AND "state" IN ('queued','submitted') AND "nextAttemptAt" <= ${now}
        AND ("leaseUntil" IS NULL OR "leaseUntil" < ${now})
      ORDER BY "nextAttemptAt","id" LIMIT 1 FOR UPDATE SKIP LOCKED`;
    if (!selected) return;
    return tx.salesEInvoiceSubmission.update({
      where:{ id:selected.id },
      data:{ state:selected.state === 'queued' ? 'sending' : 'submitted',leaseToken,
        leaseUntil:new Date(now.getTime() + leaseMilliseconds),attempts:{ increment:1 },updatedAt:now },
      select:{ id:true,state:true,attempts:true,submittedById:true,signedDocument:true,submissionId:true,documentId:true,
        invoice:{ select:{ number:true } } },
    });
  });
  if (!job) return;

  const persist = (data: Parameters<typeof database.salesEInvoiceSubmission.updateMany>[0]['data'], delaySeconds?: number) =>
    database.$transaction(async (tx) => {
      const now = await databaseTime(tx);
      return tx.salesEInvoiceSubmission.updateMany({
        where:{ ...scope,id:job.id,leaseToken },
        data:{ ...data,leaseToken:null,leaseUntil:null,updatedAt:now,
          ...(delaySeconds === undefined ? {} : { nextAttemptAt:new Date(now.getTime() + delaySeconds * 1000) }) },
      });
    });

  if (job.attempts > maxAttempts) {
    await persist({ state:'review',reason:'eta_retry_limit' });
    return;
  }
  const permitted = await organizationTransaction(database,job.submittedById,async (tx) => {
    await tx.$queryRaw`SELECT set_config('erp.tenant_id',${tenantId},true),set_config('erp.company_id',${companyId},true)`;
    const [result] = await tx.$queryRaw<{ allowed: boolean }[]>`SELECT
      sales_scope(${tenantId}::uuid,${companyId}::uuid,'admin') AND sales_scope(${tenantId}::uuid,${companyId}::uuid,'post')
      AND org_feature_permitted(${tenantId}::uuid,'accounting') AS allowed`;
    return result?.allowed === true;
  });
  if (!permitted) {
    await persist({ state:'review',reason:'eta_submission_permission_revoked' });
    return;
  }
  if (job.state === 'sending') {
    const parsed = JSON.parse(job.signedDocument) as { issuer?: { id?: string } };
    if (parsed.issuer?.id !== issuerId) {
      await persist({ state:'review',reason:'eta_issuer_mismatch' });
      return;
    }
    const result = await provider.submit(job.invoice.number,job.signedDocument);
    if (result.state === 'submitted') {
      await persist({ state:'submitted',...result.reference,reason:null },60);
    } else if (result.state === 'retry') {
      await persist({ state:'queued',reason:null },result.delaySeconds);
    } else {
      await persist(result);
    }
  } else {
    const result = await provider.status({ submissionId:job.submissionId ?? '',documentId:job.documentId ?? '' });
    if (result.state === 'processing' || result.state === 'retry') {
      await persist({ state:'submitted',reason:null },result.state === 'retry' ? result.delaySeconds : 60);
    } else if (result.state === 'valid') {
      await persist({ state:'valid',reason:null });
    } else {
      await persist({ state:result.state,reason:result.reason });
    }
  }
}
