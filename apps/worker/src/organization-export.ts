import { UnrecoverableError, Worker } from 'bullmq';
import { OrganizationError, organizationStore, PrismaClient } from '@erp/database';
import {
  isOrganizationExportPayload, organizationExportJob, organizationExportQueueName, workerRedisOptions,
} from '@erp/queue';

export function organizationExports(databaseUrl: string, redisUrl: string, restricted: boolean) {
  const database = new PrismaClient({ datasourceUrl: databaseUrl, log: [] });
  const worker = new Worker(organizationExportQueueName(databaseUrl), async (job) => {
    if (job.name !== organizationExportJob || !isOrganizationExportPayload(job.data)) {
      throw new UnrecoverableError('Unsupported organization export job.');
    }

    const { actorId, sessionId, tenantId, companyId } = job.data;
    const session = await database.authSession.findFirst({
      where: {
        id: sessionId, identityId: actorId, revokedAt: null, expiresAt: { gt: new Date() },
        identity: { realm: 'company', verifiedAt: { not: null } },
      },
      select: { id: true },
    });
    if (!session) throw new UnrecoverableError('Organization export is unavailable.');

    try {
      return await organizationStore(database, actorId).exportCompany({ tenantId, companyId });
    } catch (error) {
      if (error instanceof OrganizationError) throw new UnrecoverableError('Organization export is unavailable.');
      throw new Error('Organization export failed.');
    }
  }, { connection: workerRedisOptions(redisUrl), autorun: false });
  worker.on('error', () => console.error(JSON.stringify({ level: 'error', message: 'Organization worker connection error' })));

  return {
    async ready() {
      if (restricted) {
        const [login] = await database.$queryRaw<{ allowed: boolean }[]>`
          SELECT NOT (r.rolsuper OR r.rolbypassrls OR r.rolcreaterole)
            AND pg_has_role(current_user, 'erp_platform_export', 'USAGE')
            AND pg_has_role(current_user, 'erp_platform_organization', 'SET')
            AND NOT pg_has_role(current_user, 'erp_platform_organization', 'USAGE')
            AND NOT pg_has_role(current_user, 'erp_platform_api', 'MEMBER')
            AND NOT pg_has_role(current_user, 'erp_platform_operator', 'MEMBER')
            AND NOT has_column_privilege(current_user, '"AuthIdentity"', 'passwordHash', 'SELECT') AS allowed
          FROM pg_roles r WHERE r.rolname = current_user`;
        if (!login?.allowed) throw new Error('Organization exports require the restricted worker login');
      }
      await worker.waitUntilReady();
    },
    start() {
      void worker.run().catch(() => console.error(JSON.stringify({ level: 'error', message: 'Organization worker stopped' })));
    },
    async close() {
      try { await worker.close(); }
      finally { await database.$disconnect(); }
    },
  };
}
