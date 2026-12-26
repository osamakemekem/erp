import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { createApp } from '../../apps/api/dist/app.js';
import { createDependencies } from '../../apps/api/dist/dependencies.js';
import { parseEnv } from '../../apps/api/dist/env.js';

const postgres = new URL(process.env.DATABASE_URL);
const redis = new URL(process.env.REDIS_URL);
const loopback = ['127.0.0.1', 'localhost', '[::1]'];
if (!loopback.includes(postgres.hostname) || postgres.searchParams.get('schema') !== 'erp_auth_verify'
    || !loopback.includes(redis.hostname)) {
  throw new Error('Dependency readiness verification requires the isolated ERP endpoints.');
}

const rejected = createServer((socket) => socket.destroy());
rejected.listen(0, '127.0.0.1');
await once(rejected, 'listening');
try {
  for (const offline of ['postgres', 'redis']) {
    const endpoints = { postgres: new URL(postgres), redis: new URL(redis) };
    endpoints[offline].hostname = '127.0.0.1';
    endpoints[offline].port = String(rejected.address().port);
    const env = parseEnv({
      NODE_ENV: 'development', DATABASE_URL: endpoints.postgres.href, REDIS_URL: endpoints.redis.href,
      CORS_ORIGINS: 'http://127.0.0.1:3500',
    });
    const dependencies = createDependencies(env);
    const app = await createApp(env, dependencies.probe, dependencies);
    try {
      await app.listen(0, '127.0.0.1');
      const health = await app.getUrl() + '/api/v1/health';
      const live = await fetch(health + '/live', { signal: AbortSignal.timeout(5000) });
      assert.equal(live.status, 200);
      await live.text();
      const ready = await fetch(health + '/ready', { signal: AbortSignal.timeout(5000) });
      assert.equal(ready.status, 503, offline);
      assert.deepEqual(await ready.json(), {
        status: 'unavailable',
        checks: { postgres: 'ok', redis: 'ok', [offline]: 'unavailable' },
      });
    } finally {
      await app.close();
    }
  }
} finally {
  await new Promise((resolve) => rejected.close(resolve));
}
