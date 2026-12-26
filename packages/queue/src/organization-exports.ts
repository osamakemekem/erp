import { Queue } from 'bullmq';
import type { Redis } from 'ioredis';

export const organizationExportJob = 'organization-export';

export type OrganizationExportPayload = {
  actorId: string;
  sessionId: string;
  tenantId: string;
  companyId: string;
};

export function organizationExportQueueName(databaseUrl: string) {
  const schema = new URL(databaseUrl).searchParams.get('schema') ?? 'public';
  if (!/^[a-z_][a-z0-9_]*$/.test(schema)) throw new Error('Invalid ERP organization schema');
  return 'erp-organization-exports-' + schema;
}

export function createOrganizationExportQueue(databaseUrl: string, connection: Redis) {
  return new Queue<OrganizationExportPayload>(organizationExportQueueName(databaseUrl), {
    connection,
    defaultJobOptions: {
      removeOnComplete: { age: 900, count: 500 },
      removeOnFail: { age: 900, count: 500 },
    },
  });
}

export function isOrganizationExportPayload(value: unknown): value is OrganizationExportPayload {
  if (!value || typeof value !== 'object') return false;
  const fields = value as Record<string, unknown>;
  return ['actorId', 'sessionId', 'tenantId', 'companyId'].every((key) =>
    typeof fields[key] === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(fields[key]));
}
