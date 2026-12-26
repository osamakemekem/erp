import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

if (process.env.NODE_ENV !== 'development' || !process.env.DATABASE_URL) {
  throw new Error('Use a configured development database.');
}
const endpoint = new URL(process.env.DATABASE_URL);
if (!['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname)) {
  throw new Error('The development migration command requires PostgreSQL on loopback.');
}
const require = createRequire(import.meta.url);
const result = spawnSync(process.execPath, [require.resolve('prisma/build/index.js'), 'migrate', 'deploy'], { stdio: 'inherit' });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
