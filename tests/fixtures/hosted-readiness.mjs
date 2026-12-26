import { randomBytes } from 'node:crypto';
import { createDependencies } from '../../apps/api/dist/dependencies.js';
import { parseEnv } from '../../apps/api/dist/env.js';

const loopback = ['127.0.0.1', 'localhost', '[::1]'];
const redisUrl = process.env.REDIS_URL;
if (!loopback.includes(new URL(redisUrl).hostname)) throw new Error('Hosted readiness verification requires isolated ERP Redis.');

const results = [];
for (const databaseUrl of [process.env.ERP_VERIFY_API_DATABASE_URL, process.env.DATABASE_URL]) {
  const target = new URL(databaseUrl);
  if (!loopback.includes(target.hostname) || target.port !== '55432' ||
      target.pathname !== '/erp' || target.searchParams.get('schema') !== 'erp_auth_verify') {
    throw new Error('Hosted readiness verification requires the isolated ERP database schema.');
  }
  const dependencies = createDependencies(parseEnv({
    DATABASE_URL: databaseUrl,
    REDIS_URL: redisUrl,
    CORS_ORIGINS: 'https://workspace.example.invalid,https://operator.example.invalid',
    NODE_ENV: 'production',
    ERP_HOSTED_AUTH_ENABLED: 'true',
    ERP_HOSTED_AUTH_SECRET: randomBytes(32).toString('base64url'),
    ERP_WORKSPACE_ORIGIN: 'https://workspace.example.invalid',
    ERP_PLATFORM_ORIGIN: 'https://operator.example.invalid',
    AUTH_TRUSTED_PROXY_IPS: '127.0.0.1',
  }));
  try {
    results.push(await dependencies.probe());
  } finally {
    await dependencies.onApplicationShutdown();
  }
}
console.log(JSON.stringify(results));
