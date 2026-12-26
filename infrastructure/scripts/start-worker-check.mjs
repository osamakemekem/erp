import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { loadEnvFile } from 'node:process';
import { fileURLToPath } from 'node:url';

loadEnvFile();
const database = new URL(process.env.DATABASE_URL);
const redis = new URL(process.env.REDIS_URL);
const loopback = ['127.0.0.1', 'localhost', '[::1]'];
if (!loopback.includes(database.hostname) || database.port !== '55432' || database.pathname !== '/erp' ||
    !loopback.includes(redis.hostname)) {
  throw new Error('Worker verification requires the isolated ERP Compose PostgreSQL and Redis instances.');
}
database.searchParams.set('schema', 'erp_auth_verify');
const entry = new URL('../../apps/worker/dist/main.js', import.meta.url);
const worker = spawn(process.execPath, [fileURLToPath(entry)], {
  env: { ...process.env, DATABASE_URL: database.href, NODE_ENV: 'development', ERP_ETA_MODE: '', ERP_BACKUP_ENABLED: 'false' },
  stdio: ['ignore', 'pipe', 'inherit'],
});
const exited = once(worker, 'exit');
const timer = setTimeout(() => {
  console.error('BullMQ worker did not become ready in 15 seconds.');
  worker.kill();
  process.exitCode = 1;
}, 15000);
let output = '';
let ready = false;
worker.stdout.on('data', (chunk) => {
  output += chunk.toString();
  if (output.includes('BullMQ worker ready')) {
    ready = true;
    clearTimeout(timer);
    worker.kill();
  }
});
try {
  await exited;
  if (!ready) process.exitCode = 1;
  else console.log('BullMQ worker connected to Redis.');
} finally {
  clearTimeout(timer);
}
