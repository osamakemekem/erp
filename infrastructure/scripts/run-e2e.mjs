import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { loadEnvFile } from 'node:process';

loadEnvFile();
const database = new URL(process.env.DATABASE_URL);
if (!['127.0.0.1', 'localhost', '[::1]'].includes(database.hostname) || database.port !== '55432' || database.pathname !== '/erp') {
  throw new Error('Authentication verification requires the isolated ERP Compose PostgreSQL database.');
}
database.searchParams.set('schema', 'erp_auth_verify');

const pnpm = process.env.npm_execpath;
if (!pnpm) throw new Error('Run this check through a pnpm script.');
const env = {
  ...process.env,
  NODE_ENV: 'development',
  DATABASE_URL: database.href,
  AUTH_SECRET: randomBytes(32).toString('base64url'),
  ERP_ETA_MODE: '',
  ERP_BACKUP_ENABLED: 'false',
};
delete env.ERP_VERIFY_API_DATABASE_URL;
delete env.ERP_ORGANIZATION_EXPORT_DATABASE_URL;
delete env.ERP_ANALYTICS_DATABASE_URL;
delete env.ERP_COMMERCE_DATABASE_URL;
delete env.ERP_PLATFORM_BILLING_DATABASE_URL;
delete env.ERP_ETA_DATABASE_URL;
const restrictedApi = process.argv.includes('--restricted-api');
const args = process.argv.slice(2).filter((argument) => argument !== '--restricted-api');
if (env.ERP_VERIFY_PORT_BASE !== undefined) {
  const base = Number(env.ERP_VERIFY_PORT_BASE);
  if (!Number.isInteger(base) || base < 1024 || base > 65531) {
    throw new Error('ERP_VERIFY_PORT_BASE requires room for five unprivileged loopback ports.');
  }
  const loopback = 'http://127.0.0.1:';
  env.API_PORT = String(base + 1);
  env.API_HOST = '127.0.0.1';
  env.ERP_API_ORIGIN = loopback + (base + 1);
  env.ERP_WORKSPACE_ORIGIN = loopback + base;
  env.ERP_PLATFORM_ORIGIN = loopback + (base + 2);
  env.REPRESENTATIVE_WEB_ORIGIN = loopback + (base + 4);
  env.CORS_ORIGINS = [env.ERP_WORKSPACE_ORIGIN, env.ERP_PLATFORM_ORIGIN, loopback + (base + 3)].join(',');
  if (!args.includes('--project=infra')) {
    const build = spawnSync(process.execPath, [pnpm, 'exec', 'turbo', 'build', '--env-mode=loose', '--force',
      '--concurrency=2', '--filter=@erp/web', '--filter=@erp/admin', '--filter=@erp/website',
      '--filter=@erp/representative'], { env: { ...env, NODE_ENV: 'production' }, stdio: 'inherit' });
    if (build.error) throw build.error;
    if (build.status !== 0) process.exit(build.status ?? 1);
  }
}
const migration = spawnSync(process.execPath, [pnpm, 'db:migrate'], { env, stdio: 'inherit' });
if (migration.error) throw migration.error;
if (migration.status !== 0) process.exit(migration.status ?? 1);

let fixtureAdmin;
const fixtures = [];
let worker;
let timer;
try {
  if (restrictedApi) {
    const { createDatabase } = await import('../../packages/database/dist/index.js');
    const admin = fixtureAdmin = createDatabase(database.href);
    async function fixtureLogin(group) {
      const role = 'erp_verify_' + randomBytes(12).toString('hex');
      const password = randomBytes(32).toString('hex');
      // Values in role statements are generated locally or fixed role names.
      await admin.query(`CREATE ROLE "${role}" LOGIN PASSWORD '${password}' VALID UNTIL '${new Date(Date.now() + 30 * 60_000).toISOString()}'`);
      fixtures.push({ role, group });
      await admin.query(`GRANT ${group} TO "${role}" WITH INHERIT TRUE, SET TRUE`);
      const url = new URL(database);
      url.username = role;
      url.password = password;
      return url.href;
    }
    env.ERP_VERIFY_API_DATABASE_URL = await fixtureLogin('erp_platform_api');
    env.ERP_ORGANIZATION_EXPORT_DATABASE_URL = await fixtureLogin('erp_platform_export');
    env.ERP_ANALYTICS_DATABASE_URL = await fixtureLogin('erp_analytics_scheduler');
    env.ERP_COMMERCE_DATABASE_URL = await fixtureLogin('erp_commerce_worker');
    env.ERP_PLATFORM_BILLING_DATABASE_URL = await fixtureLogin('erp_platform_billing_worker');
    env.ERP_ETA_DATABASE_URL = await fixtureLogin('erp_eta_worker');
  }
  worker = spawn(process.execPath, ['apps/worker/dist/main.js'], { env, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(new Error('ERP verification worker did not become ready.')), 15000);
    worker.once('error', reject);
    worker.once('exit', () => reject(new Error('ERP verification worker exited before readiness.')));
    let output = '';
    worker.stdout.on('data', (message) => {
      output = (output + message.toString()).slice(-2048);
      if (output.includes('BullMQ worker ready')) resolve();
    });
  });
  clearTimeout(timer);
  const result = spawnSync(process.execPath, [pnpm, 'exec', 'playwright', 'test', ...args], { env, stdio: 'inherit' });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  clearTimeout(timer);
  worker?.kill();
  if (fixtureAdmin) {
    try {
      const cleanup = await Promise.allSettled(fixtures.map(async ({ role, group }) => {
        await fixtureAdmin.query(`ALTER ROLE "${role}" NOLOGIN PASSWORD NULL`);
        await fixtureAdmin.query(`REVOKE ${group} FROM "${role}"`);
      }));
      if (cleanup.some((result) => result.status === 'rejected')) {
        console.error('A restricted ERP verification login could not be retired.');
        process.exitCode = 1;
      }
    } finally {
      await fixtureAdmin.end();
    }
  }
}
