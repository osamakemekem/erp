import { spawnSync } from 'node:child_process';
import { constants, copyFileSync, existsSync } from 'node:fs';

const root = new URL('../../', import.meta.url);
const pnpm = process.env.npm_execpath;
if (!pnpm) throw new Error('Run this check through pnpm verify.');

try {
  copyFileSync(new URL('.env.example', root), new URL('.env', root), constants.COPYFILE_EXCL);
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
}

const install = ['install'];
if (existsSync(new URL('pnpm-lock.yaml', root))) install.push('--frozen-lockfile');

const steps = [
  install,
  ['lint'],
  ['typecheck'],
  ['test'],
  ['build'],
  ['exec', 'playwright', 'install', 'chromium'],
  ['infra:up'],
  ['db:migrate'],
  ['db:seed'],
  ['test:e2e'],
];

for (const step of steps) {
  console.log(`\n> pnpm ${step.join(' ')}`);
  const result = spawnSync(process.execPath, [pnpm, ...step], { cwd: root, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    console.error(`Verification stopped at pnpm ${step.join(' ')}.`);
    process.exit(result.status ?? 1);
  }
}
