import { Redis } from 'ioredis';
export { createOrganizationExportQueue, isOrganizationExportPayload, organizationExportJob, organizationExportQueueName } from './organization-exports.js';

export const foundationQueue = 'erp-foundation';

export function createRedis(url: string) {
  return new Redis(url, {
    lazyConnect: true,
    enableOfflineQueue: false,
    connectTimeout: 1500,
    commandTimeout: 1500,
    maxRetriesPerRequest: 0,
  });
}

export function workerRedisOptions(url: string) {
  const endpoint = new URL(url);
  return {
    host: endpoint.hostname.replace(/^\[|\]$/g, ''),
    port: Number(endpoint.port || 6379),
    username: decodeURIComponent(endpoint.username) || undefined,
    password: decodeURIComponent(endpoint.password) || undefined,
    db: Number(endpoint.pathname.slice(1) || 0),
    tls: endpoint.protocol === 'rediss:' ? {} : undefined,
    maxRetriesPerRequest: null,
  };
}
