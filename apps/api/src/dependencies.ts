import { createDatabase, organizationTransaction, PrismaClient } from '@erp/database';
import { createOrganizationExportQueue, createRedis } from '@erp/queue';
import type { HealthStatus, Readiness } from '@erp/types';
import { localAuthOrigins, type ApiEnv } from './env.js';
import { AuthRuntime } from './auth/controller.js';

const readinessDeadlineMs = 2500;

function boundedCheck(operation: () => Promise<unknown>): () => Promise<HealthStatus> {
  let active: Promise<HealthStatus> | undefined;
  let pending = false;
  return async () => {
    if (active) return active;
    // A timed-out driver call can still be running. Keep at most one per dependency.
    if (pending) return 'unavailable';
    pending = true;
    const work = Promise.resolve().then(operation)
      .then<HealthStatus, HealthStatus>(() => 'ok', () => 'unavailable')
      .finally(() => { pending = false; });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<HealthStatus>((resolve) => {
      timer = setTimeout(() => resolve('unavailable'), readinessDeadlineMs);
    });
    active = Promise.race([work, deadline]).finally(() => {
      clearTimeout(timer);
      active = undefined;
    });
    return active;
  };
}

export function createDependencies(env: ApiEnv) {
  const localSecret = env.NODE_ENV === 'development' ? env.AUTH_SECRET : undefined;
  const secret = env.ERP_HOSTED_AUTH_ENABLED ? env.ERP_HOSTED_AUTH_SECRET : localSecret;
  const loopback = ['127.0.0.1', 'localhost', '[::1]'];
  if (localSecret && [env.DATABASE_URL, env.REDIS_URL].some((url) => !loopback.includes(new URL(url).hostname))) {
    throw new Error('Local authentication requires loopback PostgreSQL and Redis.');
  }
  const database = createDatabase(env.DATABASE_URL);
  const redis = createRedis(env.REDIS_URL);
  redis.on('error', () => undefined);
  const initialRedisConnection = redis.connect().catch(() => undefined);
  const authDatabase = secret ? new PrismaClient({ datasourceUrl: env.DATABASE_URL, log: [] }) : undefined;
  const exports = secret ? createOrganizationExportQueue(env.DATABASE_URL, redis) : undefined;
  exports?.on('error', () => undefined);
  const auth = secret && authDatabase ? new AuthRuntime(authDatabase, secret, redis, {
    company: env.ERP_HOSTED_AUTH_ENABLED ? env.ERP_WORKSPACE_ORIGIN! : env.ERP_WORKSPACE_ORIGIN ?? localAuthOrigins.company,
    platform: env.ERP_HOSTED_AUTH_ENABLED ? env.ERP_PLATFORM_ORIGIN! : env.ERP_PLATFORM_ORIGIN ?? localAuthOrigins.platform,
  }, exports) : undefined;

  const checkPostgres = boundedCheck(async () => {
    if (!authDatabase) return database.query('SELECT 1');
    await authDatabase.$queryRaw`SELECT 1 FROM "AuthIdentity" LIMIT 0`;
    if (env.ERP_HOSTED_AUTH_ENABLED) {
      const [login] = await authDatabase.$queryRaw<{ allowed: boolean }[]>`
        SELECT NOT (r.rolsuper OR r.rolbypassrls OR r.rolcreaterole)
          AND pg_has_role(current_user, 'erp_platform_api', 'USAGE')
          AND pg_has_role(current_user, 'erp_platform_organization', 'SET')
          AND pg_has_role(current_user, 'erp_platform_operator', 'SET')
          AND pg_has_role(current_user, 'erp_payment_provider', 'SET')
          AND pg_has_role(current_user, 'erp_platform_billing_provider', 'SET')
          AND NOT pg_has_role(current_user, 'erp_platform_organization', 'USAGE')
          AND NOT pg_has_role(current_user, 'erp_platform_operator', 'USAGE')
          AND NOT pg_has_role(current_user, 'erp_payment_provider', 'USAGE')
          AND NOT pg_has_role(current_user, 'erp_platform_billing_provider', 'USAGE')
          AND NOT pg_has_role(current_user, 'erp_platform_auth_mail', 'MEMBER')
          AND NOT pg_has_role(current_user, 'erp_platform_export', 'MEMBER')
          AND NOT pg_has_role(current_user, 'erp_analytics_scheduler', 'MEMBER')
          AND NOT pg_has_role(current_user, 'erp_commerce_worker', 'MEMBER')
          AND NOT pg_has_role(current_user, 'erp_platform_billing_worker', 'MEMBER')
          AND NOT pg_has_role(current_user, 'erp_eta_worker', 'MEMBER')
          AND NOT pg_has_role(current_user, 'erp_platform_bootstrap_approver', 'MEMBER')
          AND NOT pg_has_role(current_user, 'erp_platform_bootstrap_provisioner', 'MEMBER') AS allowed
        FROM pg_roles r WHERE r.rolname = current_user`;
      if (!login?.allowed) throw new Error('Hosted authentication requires a restricted API database login');
      await authDatabase.$queryRaw`SELECT "platformKeyAuthenticatedAt" FROM "AuthSession" LIMIT 0`;
      await authDatabase.$queryRaw`SELECT "id" FROM "PlatformBootstrapGrant" LIMIT 0`;
      await authDatabase.$queryRaw`SELECT "firstClaimedAt" FROM "AuthMailDelivery" LIMIT 0`;
    }
    return organizationTransaction(authDatabase, '', (tx) => tx.$queryRaw`SELECT 1 FROM "OrgTenant" LIMIT 0`);
  });
  const checkRedis = boundedCheck(async () => {
    await initialRedisConnection;
    return redis.ping();
  });
  async function runChecks(): Promise<Readiness> {
    const [postgres, redisStatus] = await Promise.all([checkPostgres(), checkRedis()]);
    return {
      status: postgres === 'ok' && redisStatus === 'ok' ? 'ok' : 'unavailable',
      checks: { postgres, redis: redisStatus },
    };
  }
  return {
    auth,
    probe: runChecks,
    async onApplicationShutdown() {
      try { await exports?.close(); }
      finally {
        redis.disconnect();
        await Promise.all([database.end(), authDatabase?.$disconnect()]);
      }
    },
  };
}
