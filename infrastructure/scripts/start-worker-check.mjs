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
const startupTimer = setTimeout(() => {
  console.error('BullMQ worker did not become ready in 15 seconds.');
  worker.kill('SIGKILL');
  process.exitCode = 1;
}, 15000);
let shutdownTimer;
let output = '';
let ready = false;
worker.stdout.on('data', (chunk) => {
  if (ready) return;
  output += chunk.toString();
  if (output.includes('BullMQ worker ready')) {
    ready = true;
    clearTimeout(startupTimer);
    worker.kill('SIGTERM');
    shutdownTimer = setTimeout(() => {
      console.error('BullMQ worker did not stop in 15 seconds.');
      worker.kill('SIGKILL');
      process.exitCode = 1;
    }, 15000);
  }
});
try {
  const [code, signal] = await exited;
  if (!ready) process.exitCode = 1;
  else if (process.platform !== 'win32' && (code !== 0 || signal !== null)) {
    console.error('BullMQ worker did not complete its SIGTERM shutdown.');
    process.exitCode = 1;
  } else if (!process.exitCode) {
    console.log(process.platform === 'win32'
      ? 'BullMQ worker connected to Redis.'
      : 'BullMQ worker connected to Redis and completed its SIGTERM shutdown.');
  }
} finally {
  clearTimeout(startupTimer);
  clearTimeout(shutdownTimer);
}
