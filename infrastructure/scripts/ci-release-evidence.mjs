import { execFileSync } from 'node:child_process';
import { appendFileSync, readdirSync, writeFileSync } from 'node:fs';
import { env, version } from 'node:process';

const checks = {
  frozenInstall: env.CHECK_DEPENDENCIES,
  productionAudit: env.CHECK_PRODUCTION_AUDIT,
  applyMigrations: env.CHECK_MIGRATIONS,
  retentionPreview: env.CHECK_RETENTION_PREVIEW,
  lint: env.CHECK_LINT,
  typecheck: env.CHECK_TYPECHECK,
  unit: env.CHECK_UNIT,
  build: env.CHECK_BUILD,
  migrationUpgrade: env.CHECK_MIGRATION_UPGRADE,
  standardIntegration: env.CHECK_STANDARD_INTEGRATION,
  restrictedApi: env.CHECK_RESTRICTED_API,
  restrictedBrowser: env.CHECK_RESTRICTED_BROWSER,
  isolatedRestore: env.CHECK_ISOLATED_RESTORE,
  teardown: env.CHECK_TEARDOWN,
};
const allowedOutcomes = new Set(['success', 'failure', 'skipped', 'cancelled']);
for (const [name, outcome] of Object.entries(checks)) {
  if (!allowedOutcomes.has(outcome)) throw new Error('Missing GitHub Actions outcome for ' + name);
}

const commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
if (commit !== env.GITHUB_SHA) throw new Error('The checked-out commit differs from the workflow commit.');
const migrationDirectories = readdirSync('packages/database/prisma/migrations', { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();
const evidence = {
  schemaVersion: 1,
  scope: 'isolated-ci',
  repository: env.GITHUB_REPOSITORY,
  commit,
  runId: env.GITHUB_RUN_ID,
  attempt: env.GITHUB_RUN_ATTEMPT,
  node: version,
  migrationDirectories,
  checks,
};
writeFileSync('isolated-release-checks.json', JSON.stringify(evidence, null, 2) + '\n');
if (env.GITHUB_STEP_SUMMARY) {
  const rows = Object.entries(checks).map(([name, outcome]) => `| ${name} | ${outcome} |`);
  appendFileSync(env.GITHUB_STEP_SUMMARY, [
    '## Isolated release checks', '', `Commit \`${commit}\``, '',
    '| Check | Outcome |', '| --- | --- |', ...rows, '',
  ].join('\n'));
}
