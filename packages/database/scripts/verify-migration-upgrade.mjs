import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ledgerStore, organizationStore, platformBillingOwner, PrismaClient } from '../dist/index.js';

const endpoint = new URL(process.env.DATABASE_URL ?? '');
if (process.env.NODE_ENV !== 'development' || endpoint.hostname !== '127.0.0.1'
  || endpoint.port !== '55432' || endpoint.pathname !== '/erp') {
  throw new Error('Run the migration rehearsal against the local ERP Compose database.');
}
const schema = 'erp_upgrade_' + randomUUID().replaceAll('-', '');
endpoint.searchParams.set('schema', schema);
const migrationRoot = fileURLToPath(new URL('../prisma/migrations/', import.meta.url));
const migrations = readdirSync(migrationRoot, { withFileTypes: true })
  .filter((item) => item.isDirectory()).map((item) => item.name).sort();
const firstUpgrade = migrations.indexOf('20261222008600_billing_owner_organization_export');
assert.ok(firstUpgrade > 0, 'The predecessor and upgrade migrations must both exist.');

const temporaryRoot = realpathSync(tmpdir());
const staging = mkdtempSync(join(temporaryRoot, 'erp-migration-'));
const stagedMigrations = join(staging, 'migrations');
const stagedSchema = join(staging, 'schema.prisma');
const database = new PrismaClient({ datasourceUrl: endpoint.href });
const require = createRequire(import.meta.url);

function deploy() {
  const result = spawnSync(process.execPath, [require.resolve('prisma/build/index.js'), 'migrate', 'deploy', '--schema', stagedSchema], {
    env: { ...process.env, DATABASE_URL: endpoint.href },
    stdio: 'inherit',
  });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, 'Isolated Prisma migration deployment failed.');
}

function stageMigrations(names) {
  for (const name of names) cpSync(join(migrationRoot, name), join(stagedMigrations, name), { recursive: true });
}

function readHistory() {
  return database.$queryRaw`
    SELECT migration_name AS name, checksum, finished_at IS NOT NULL AS finished,
      rolled_back_at IS NOT NULL AS "rolledBack"
    FROM "_prisma_migrations" ORDER BY migration_name
  `;
}

async function addOrganization(code) {
  const email = randomUUID() + '@example.invalid';
  const { id: actorId } = await database.authIdentity.create({
    data: { realm: 'company', email, passwordHash: 'local-fixture-no-login', verifiedAt: new Date() },
    select: { id: true },
  });
  const name = 'Upgrade ' + code;
  const { tenantId } = await organizationStore(database, actorId).onboard({
    idempotencyKey: randomUUID(), tenantName: name,
    company: { name, code, baseCurrency: 'SAR', timeZone: 'Asia/Riyadh', fiscalStartMonth: 1 },
    branch: { name: 'Main', code: 'MAIN' },
  }, email);
  const { id: companyId } = await database.orgCompany.findFirstOrThrow({
    where: { tenantId }, select: { id: true },
  });
  return { actorId, tenantId, companyId, name };
}

try {
  mkdirSync(stagedMigrations);
  copyFileSync(fileURLToPath(new URL('../prisma/schema.prisma', import.meta.url)), stagedSchema);
  copyFileSync(join(migrationRoot, 'migration_lock.toml'), join(stagedMigrations, 'migration_lock.toml'));
  const predecessor = migrations.slice(0, firstUpgrade);
  stageMigrations(predecessor);
  deploy();
  const beforeHistory = await readHistory();
  assert.deepEqual(beforeHistory.map(({ name }) => name), predecessor);
  assert.ok(beforeHistory.every(({ finished, rolledBack }) => finished && !rolledBack));

  const first = await addOrganization('BASE');
  const second = await addOrganization('OTHER');
  const ledger = ledgerStore(database, first.actorId, { tenantId: first.tenantId, companyId: first.companyId });
  const cash = await ledger.addAccount({ code: '1000', name: 'Cash', type: 'asset', parentId: null, postable: true });
  const equity = await ledger.addAccount({ code: '3000', name: 'Equity', type: 'equity', parentId: null, postable: true });
  const journal = await ledger.addJournal({ code: 'GEN', name: 'General journal', type: 'general' });
  await ledger.addYear({ name: 'Fiscal 2026', start: '2026-01-01' });
  const draft = await ledger.draft({
    idempotencyKey: randomUUID(), journalId: journal.id, date: '2026-01-15',
    currency: 'SAR', description: 'Isolated upgrade opening funds',
    lines: [{ accountId: cash.id, debit: '125.5000', credit: '0' }, { accountId: equity.id, debit: '0', credit: '125.5000' }],
  });
  const posted = await ledger.post(draft.id);
  assert.equal(posted.status, 'posted');
  const beforeLedger = await ledger.entries(1);
  assert.equal(beforeLedger.rows.length, 1);

  stageMigrations(migrations.slice(firstUpgrade));
  deploy();
  const afterHistory = await readHistory();
  assert.deepEqual(afterHistory.map(({ name }) => name), migrations);
  assert.ok(afterHistory.every(({ finished, rolledBack }) => finished && !rolledBack));
  assert.deepEqual(afterHistory.slice(0, firstUpgrade), beforeHistory);
  assert.deepEqual(await ledger.entries(1), beforeLedger);

  const owner = platformBillingOwner(database, first.actorId, 'local-upgrade-fixture');
  assert.deepEqual(await owner.exportOrganizations(), [{ id: first.tenantId, name: first.name }]);
  const snapshot = await owner.exportOrganization(first.tenantId);
  assert.equal(snapshot.companies[0].company.id, first.companyId);
  assert.equal(snapshot.companies[0].branches[0].code, 'MAIN');
  await assert.rejects(owner.exportOrganization(second.tenantId), { code: 'unavailable' });

  deploy();
  assert.deepEqual(await readHistory(), afterHistory);
  console.log(`Isolated migration upgrade passed: ${predecessor.length} predecessor migrations, ${migrations.length - firstUpgrade} forward migrations.`);
  console.log('Posted ledger and history preserved; owner export stayed tenant-scoped; repeat deploy applied no migration.');
} finally {
  await database.$disconnect();
  if (dirname(realpathSync(staging)) === temporaryRoot && basename(staging).startsWith('erp-migration-')) {
    rmSync(staging, { recursive: true, force: true });
  }
}
