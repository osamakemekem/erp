import { PrismaClient, processCommerceEvent } from '@erp/database';

export function commerceEvents(databaseUrl: string, restricted: boolean) {
  const database = new PrismaClient({ datasourceUrl: databaseUrl, log: [] });
  let timer: NodeJS.Timeout | undefined;
  let inFlight: Promise<void> | undefined;

  async function poll() {
    const queued = await database.$queryRaw<{ id: string }[]>`SELECT id FROM commerce_queued_events()`;
    for (const event of queued) await processCommerceEvent(database, event.id);
  }

  function tick() {
    if (inFlight) return;
    inFlight = poll()
      .catch(() => console.error(JSON.stringify({ level: 'error', message: 'Commerce event processing failed' })))
      .finally(() => { inFlight = undefined; });
  }

  return {
    async ready() {
      if (!restricted) return;
      const [login] = await database.$queryRaw<{ allowed: boolean }[]>`
        SELECT NOT (r.rolsuper OR r.rolbypassrls OR r.rolcreaterole)
          AND pg_has_role(current_user, 'erp_commerce_worker', 'USAGE')
          AND pg_has_role(current_user, 'erp_platform_organization', 'SET')
          AND NOT pg_has_role(current_user, 'erp_platform_organization', 'USAGE')
          AND NOT pg_has_role(current_user, 'erp_platform_api', 'MEMBER')
          AND NOT pg_has_role(current_user, 'erp_platform_operator', 'MEMBER')
          AND NOT has_any_column_privilege(current_user, '"CommerceConnection"', 'SELECT')
          AND NOT has_any_column_privilege(current_user, '"CommerceEvent"', 'SELECT, INSERT, UPDATE')
          AND NOT has_table_privilege(current_user, '"CommerceEvent"', 'DELETE') AS allowed
        FROM pg_roles r WHERE r.rolname = current_user`;
      if (!login?.allowed) throw new Error('Commerce events require the restricted worker login');
    },
    start() {
      timer = setInterval(tick, 1500);
      tick();
    },
    async close() {
      clearInterval(timer);
      await inFlight;
      await database.$disconnect();
    },
  };
}
