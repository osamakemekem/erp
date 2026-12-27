import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createConnection, createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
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

let forwarding = false;
const sockets = new Set();
let stalledConnections = 0;
const relay = createServer((socket) => {
  sockets.add(socket);
  socket.on('error', () => socket.destroy());
  socket.on('close', () => sockets.delete(socket));
  if (!forwarding) {
    stalledConnections += 1;
    return;
  }
  const upstream = createConnection({
    host: postgres.hostname.replace(/^\[|\]$/g, ''), port: Number(postgres.port || 5432),
  });
  upstream.on('error', () => socket.destroy());
  socket.on('close', () => upstream.destroy());
  upstream.on('close', () => socket.destroy());
  socket.pipe(upstream).pipe(socket);
});
relay.listen(0, '127.0.0.1');
await once(relay, 'listening');
try {
  const target = new URL(postgres);
  target.hostname = '127.0.0.1';
  target.port = String(relay.address().port);
  target.searchParams.set('connect_timeout', '10');
  const env = parseEnv({
    NODE_ENV: 'development', AUTH_SECRET: randomBytes(32).toString('base64url'),
    DATABASE_URL: target.href, REDIS_URL: redis.href,
    CORS_ORIGINS: 'http://127.0.0.1:3500',
  });
  const dependencies = createDependencies(env);
  const app = await createApp(env, dependencies.probe, dependencies);
  try {
    await app.listen(0, '127.0.0.1');
    const health = await app.getUrl() + '/api/v1/health';
    const readiness = async () => {
      const response = await fetch(health + '/ready', { signal: AbortSignal.timeout(4500) });
      return { status: response.status, body: await response.json() };
    };
    const stalled = { status: 503, body: { status: 'unavailable', checks: { postgres: 'unavailable', redis: 'ok' } } };
    const first = await Promise.all([readiness(), readiness(), readiness()]);
    assert.deepEqual(first, [stalled, stalled, stalled]);
    assert.equal(stalledConnections, 1);
    assert.deepEqual(await readiness(), stalled);
    assert.equal(stalledConnections, 1, 'Readiness started another connection while the original was pending');
    const live = await fetch(health + '/live', { signal: AbortSignal.timeout(1000) });
    assert.equal(live.status, 200);
    await live.text();

    forwarding = true;
    for (const socket of sockets) socket.destroy();
    const deadline = Date.now() + 6000;
    let recovered;
    do {
      recovered = await readiness();
      if (recovered.status === 200) break;
      await delay(100);
    } while (Date.now() < deadline);
    assert.deepEqual(recovered, {
      status: 200, body: { status: 'ok', checks: { postgres: 'ok', redis: 'ok' } },
    });
  } finally {
    for (const socket of sockets) socket.destroy();
    await app.close();
  }
} finally {
  await new Promise((resolve) => relay.close(resolve));
}
