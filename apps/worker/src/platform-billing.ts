import { PrismaClient,runAnalyticsSchedules,runPlatformBillingCycle } from '@erp/database';

export function platformBillingSchedule(billingUrl: string, analyticsUrl: string, restricted: { analytics: boolean; billing: boolean }) {
  const database = new PrismaClient({ datasourceUrl: billingUrl,log: [] });
  const analytics = billingUrl === analyticsUrl ? database : new PrismaClient({ datasourceUrl: analyticsUrl,log: [] });
  let timer: NodeJS.Timeout | undefined;
  let running: Promise<void> | undefined;

  function tick() {
    if (running) return;
    running = Promise.allSettled([runPlatformBillingCycle(database),runAnalyticsSchedules(analytics)])
      .then((results) => {
        if (results[0]?.status === 'rejected') console.error(JSON.stringify({ level: 'error',message: 'Platform billing cycle failed' }));
        if (results[1]?.status === 'rejected') console.error(JSON.stringify({ level: 'error',message: 'Analytics schedule failed' }));
      })
      .finally(() => { running = undefined; });
  }

  return {
    async ready() {
      if (restricted.billing) {
        const [login] = await database.$queryRaw<{ allowed: boolean }[]>`
          SELECT NOT (r.rolsuper OR r.rolbypassrls OR r.rolcreaterole)
            AND pg_has_role(current_user, 'erp_platform_billing_worker', 'USAGE')
            AND NOT pg_has_role(current_user, 'erp_platform_billing_provider', 'MEMBER')
            AND NOT pg_has_role(current_user, 'erp_platform_api', 'MEMBER')
            AND NOT pg_has_role(current_user, 'erp_platform_operator', 'MEMBER')
            AND NOT pg_has_role(current_user, 'erp_platform_organization', 'MEMBER')
            AND NOT has_any_column_privilege(current_user, '"PlatformSubscription"', 'SELECT, INSERT, UPDATE')
            AND NOT has_any_column_privilege(current_user, '"PlatformBillingInvoice"', 'SELECT, INSERT, UPDATE') AS allowed
          FROM pg_roles r WHERE r.rolname = current_user`;
        if (!login?.allowed) throw new Error('Subscription billing requires the restricted worker login');
      }
      if (!restricted.analytics) return;
      const [login] = await analytics.$queryRaw<{ allowed: boolean }[]>`
        SELECT NOT (r.rolsuper OR r.rolbypassrls OR r.rolcreaterole)
          AND pg_has_role(current_user, 'erp_analytics_scheduler', 'USAGE')
          AND pg_has_role(current_user, 'erp_platform_organization', 'SET')
          AND NOT pg_has_role(current_user, 'erp_platform_organization', 'USAGE')
          AND NOT pg_has_role(current_user, 'erp_platform_api', 'MEMBER')
          AND NOT pg_has_role(current_user, 'erp_platform_operator', 'MEMBER')
          AND NOT has_any_column_privilege(current_user, '"AnalyticsReport"', 'SELECT')
          AND NOT has_any_column_privilege(current_user, '"AnalyticsRun"', 'SELECT, INSERT, UPDATE')
          AND NOT has_table_privilege(current_user, '"AnalyticsRun"', 'DELETE') AS allowed
        FROM pg_roles r WHERE r.rolname = current_user`;
      if (!login?.allowed) throw new Error('Scheduled analytics require the restricted worker login');
    },
    start() { timer = setInterval(tick,60_000);tick(); },
    async close() {
      clearInterval(timer);
      await running;
      await Promise.all([database.$disconnect(), billingUrl === analyticsUrl ? undefined : analytics.$disconnect()]);
    },
  };
}
