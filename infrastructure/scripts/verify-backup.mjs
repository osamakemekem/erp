import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes,randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { PrismaClient,platformBackupStore } from '../../packages/database/dist/index.js';
import { backupSettings } from '../../apps/worker/dist/backup-config.js';
import { platformBackups } from '../../apps/worker/dist/platform-backups.js';
import { provisionIdentity } from '../../apps/api/dist/auth/accounts.js';

const source = new URL(process.env.DATABASE_URL);
if (source.hostname !== '127.0.0.1' || source.port !== '55432' || source.pathname !== '/erp') {
  throw new Error('The recovery drill requires the existing ERP Compose PostgreSQL endpoint.');
}
source.searchParams.set('schema','erp_auth_verify');
const target = new URL(source);
const targetName = 'erp_recovery_' + randomUUID().replaceAll('-','');
target.pathname = '/' + targetName;
const create = spawnSync('docker',['exec','erp-platform-local-postgres-1','psql','-X','--no-password',
  '--username=' + decodeURIComponent(source.username),'--dbname=erp','--set=ON_ERROR_STOP=1','--command=CREATE DATABASE ' + targetName],{
  stdio: ['ignore','pipe','pipe'],windowsHide: true,
});
if (create.status !== 0) throw new Error('Could not create the separate ERP recovery drill database.');

const objects = new Map();
const uploads = new Map();
let misreportUploadSize = false;
const prefix = '/erp-verification/erp-fixture/';
const server = createServer(async (request,response) => {
  const { pathname: key,searchParams } = new URL(request.url ?? '/','http://127.0.0.1');
  if (!key.startsWith(prefix) || !request.headers.authorization?.startsWith('AWS4-HMAC-SHA256 ')) {
    response.writeHead(403).end();return;
  }
  if (request.method === 'POST' && searchParams.has('uploads')) {
    const id = randomUUID();
    uploads.set(id,{ key,parts: new Map(),sha256: request.headers['x-amz-meta-sha256'] });
    response.writeHead(200,{ 'Content-Type': 'application/xml' }).end('<InitiateMultipartUploadResult><UploadId>' + id + '</UploadId></InitiateMultipartUploadResult>');
    return;
  }
  const upload = uploads.get(searchParams.get('uploadId'));
  if (request.method === 'PUT') {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    if (upload) upload.parts.set(Number(searchParams.get('partNumber')),Buffer.concat(chunks));
    else objects.set(key,{ body: Buffer.concat(chunks),sha256: request.headers['x-amz-meta-sha256'] });
    response.writeHead(200,{ ETag: '"erp-fixture"' }).end();return;
  }
  if (request.method === 'POST' && upload?.key === key) {
    request.resume();
    await new Promise((resolve) => request.once('end',resolve));
    const parts = [...upload.parts.entries()].sort(([left],[right]) => left - right).map(([, bytes]) => bytes);
    objects.set(key,{ body: Buffer.concat(parts),sha256: upload.sha256 });
    uploads.delete(searchParams.get('uploadId'));
    response.writeHead(200,{ 'Content-Type': 'application/xml' }).end('<CompleteMultipartUploadResult><ETag>"erp-fixture"</ETag></CompleteMultipartUploadResult>');
    return;
  }
  if (request.method === 'DELETE') { objects.delete(key);response.writeHead(204).end();return; }
  const current = objects.get(key);
  if (!current) { response.writeHead(404).end();return; }
  const reportedSize = current.body.length + (misreportUploadSize && request.method === 'HEAD' ? 1 : 0);
  response.writeHead(200,{ 'Content-Length': reportedSize,'x-amz-meta-sha256': current.sha256 });
  response.end(request.method === 'HEAD' ? undefined : current.body);
});
await new Promise((resolve) => server.listen(0,'127.0.0.1',resolve));
const database = new PrismaClient({ datasourceUrl: source.href,log: [] });
const settings = backupSettings({ NODE_ENV: 'development',ERP_BACKUP_ENABLED: 'true',ERP_BACKUP_POSTGRES_DRIVER: 'erpDocker',
  ERP_BACKUP_S3_ENDPOINT: 'http://127.0.0.1:' + server.address().port,ERP_BACKUP_S3_BUCKET: 'erp-verification',
  ERP_BACKUP_S3_PREFIX: 'erp-fixture',ERP_BACKUP_S3_ACCESS_KEY: 'fixture-key',ERP_BACKUP_S3_SECRET_KEY: 'fixture-only-key',
  ERP_BACKUP_ENCRYPTION_KEY: randomBytes(32).toString('base64url'),ERP_BACKUP_RESTORE_DATABASE_URL: target.href,
  ERP_BACKUP_UTC_HOUR: '23',ERP_BACKUP_MAX_BYTES: String(64 * 1024 * 1024),
},source.href);
const outcomes = [];
const worker = platformBackups(source.href,settings,(event) => outcomes.push(JSON.parse(JSON.stringify(event))));
const recovery = new PrismaClient({ datasourceUrl: target.href,log: [] });

async function controlBalances(client) {
  const ledger = await client.ledgerLine.groupBy({
    by: ['tenantId','companyId','accountId'],
    where: { entry: { status: 'posted' } },
    orderBy: [{ tenantId: 'asc' },{ companyId: 'asc' },{ accountId: 'asc' }],
    _sum: { baseDebit: true,baseCredit: true },
  });
  const stock = await client.stockBalance.findMany({
    select: { tenantId: true,companyId: true,locationId: true,productId: true,onHand: true,reserved: true },
    orderBy: [{ tenantId: 'asc' },{ companyId: 'asc' },{ locationId: 'asc' },{ productId: 'asc' }],
  });
  const valuation = await client.stockValuation.findMany({
    select: { tenantId: true,companyId: true,productId: true,quantity: true,value: true },
    orderBy: [{ tenantId: 'asc' },{ companyId: 'asc' },{ productId: 'asc' }],
  });
  const invoices = await client.salesInvoice.findMany({
    where: { ledgerEntry: { status: 'posted' } },
    select: { id: true,tenantId: true,companyId: true,orderId: true,originalInvoiceId: true,kind: true,
      ledgerEntryId: true,receivableAccountId: true,currency: true,rate: true,total: true,baseTotal: true,dueDate: true,
      sellerSnapshot: true, buyerSnapshot: true,
      lines: { orderBy: { id: 'asc' }, select: { id: true, stockBranchSnapshot: true } } },
    orderBy: { id: 'asc' },
  });
  const bills = await client.vendorBill.findMany({
    where: { ledgerEntry: { status: 'posted' } },
    select: { id: true,tenantId: true,companyId: true,supplierId: true,originalBillId: true,kind: true,
      ledgerEntryId: true,currency: true,rate: true,total: true,dueDate: true },
    orderBy: { id: 'asc' },
  });
  const openingItems = await client.treasuryOpeningItem.findMany({
    where: { batch: { status: 'posted' } },
    select: { id: true,tenantId: true,companyId: true,contactId: true,controlAccountId: true,kind: true,
      amount: true,dueDate: true,batch: { select: { currency: true,ledgerEntryId: true } } },
    orderBy: { id: 'asc' },
  });
  const allocations = await client.treasuryAllocation.findMany({
    select: { id: true,tenantId: true,companyId: true,invoiceId: true,billId: true,openingItemId: true,amount: true,
      settlement: { select: { id: true,ledgerEntryId: true,reversesId: true,kind: true,currency: true,date: true } } },
    orderBy: { id: 'asc' },
  });
  return { ledger,stock,valuation,invoices,bills,openingItems,allocations };
}

try {
  const email = randomUUID() + '@example.invalid';
  await provisionIdentity(database,randomBytes(32).toString('base64url'),'platform',email,randomBytes(24).toString('base64url'));
  const actor = await database.authIdentity.findUniqueOrThrow({ where: { realm_email: { realm: 'platform',email } },select: { id: true } });
  const store = platformBackupStore(database,actor.id);
  const midday = new Date('2000-01-01T12:00:00Z');
  const run = () => worker.runOnce(midday);
  const completed = (id) => database.platformBackupJob.findUniqueOrThrow({ where: { id } });
  const expectedBalances = await controlBalances(database);
  if (process.argv.includes('--require-control-balances')) {
    assert.ok(expectedBalances.ledger.length > 0,'Expected posted account totals in the source fixture.');
    assert.ok(expectedBalances.stock.length > 0,'Expected stock balances in the source fixture.');
    assert.ok(expectedBalances.valuation.length > 0,'Expected inventory valuations in the source fixture.');
    assert.ok(expectedBalances.invoices.length > 0,'Expected posted sales invoices or credits in the source fixture.');
    const invoicesById = new Map(expectedBalances.invoices.map((invoice) => [invoice.id, invoice]));
    assert.ok(expectedBalances.invoices.some(({ kind, originalInvoiceId, sellerSnapshot, lines }) => {
      const original = invoicesById.get(originalInvoiceId);
      const seller = original?.sellerSnapshot;
      return kind === 'creditNote' && seller?.taxRegistration && sellerSnapshot?.taxRegistration
        && seller.addressCity && sellerSnapshot.addressCity && seller.addressCity !== sellerSnapshot.addressCity
        && original.lines.some(({ stockBranchSnapshot: dispatch }) => lines.some(({ stockBranchSnapshot: returned }) =>
          dispatch?.id && dispatch.id === returned?.id && dispatch.addressCity && returned.addressCity
          && dispatch.addressCity !== returned.addressCity));
    }), 'Expected a posted invoice and linked credit with distinct historical seller and stock branch addresses.');
    assert.ok(expectedBalances.bills.length > 0,'Expected posted vendor bills or debits in the source fixture.');
    assert.ok(expectedBalances.openingItems.length > 0,'Expected posted opening trade items in the source fixture.');
    assert.ok(expectedBalances.allocations.some(({ invoiceId }) => invoiceId),'Expected an invoice settlement allocation.');
    assert.ok(expectedBalances.allocations.some(({ billId }) => billId),'Expected a vendor bill settlement allocation.');
    assert.ok(expectedBalances.allocations.some(({ openingItemId }) => openingItemId),'Expected an opening item settlement allocation.');
  }
  const backup = await store.request('backup',null);
  await assert.rejects(store.request('backup',null),(error) => error.code === 'conflict');
  await run();
  const saved = await completed(backup.id);
  assert.equal(saved.status,'complete',saved.errorCode ?? 'backup incomplete');
  assert.deepEqual(outcomes[0],{ level:'info',event:'platform.backup.job',kind:'backup',status:'complete',durationMs:saved.durationMs });
  assert.ok(saved.manifest.counts.OrgTenant);
  const key = '/' + settings.bucket + '/' + saved.objectKey;
  const remote = objects.get(key);
  assert.ok(remote.body.subarray(0,8).equals(Buffer.from('ERPBAK01')));
  assert.equal(remote.sha256,saved.sha256);

  remote.body[30] ^= 1;
  const altered = await store.request('restore',backup.id);
  await run();
  const refused = await completed(altered.id);
  assert.equal(refused.errorCode,'archiveIntegrity');
  assert.deepEqual(outcomes[1],{ level:'error',event:'platform.backup.job',kind:'restore',status:'failed',
    durationMs:refused.durationMs,errorCode:'archiveIntegrity' });
  remote.body[30] ^= 1;
  const request = await store.request('restore',backup.id);
  await run();
  const restored = await completed(request.id);
  assert.equal(restored.status,'complete',restored.errorCode ?? 'restore incomplete');
  assert.deepEqual(outcomes[2],{ level:'info',event:'platform.backup.job',kind:'restore',status:'complete',
    durationMs:restored.durationMs,recoveryAgeMs:Number(restored.recoveryAgeMs) });
  assert.deepEqual(restored.manifest,saved.manifest);
  const restoredBalances = await controlBalances(recovery);
  for (const [name,rows] of Object.entries(expectedBalances)) {
    assert.ok(JSON.stringify(restoredBalances[name]) === JSON.stringify(rows),
      'Restored ' + name + ' differs from the source fixture.');
  }
  const duplicate = await store.request('restore',backup.id);
  await run();
  assert.equal((await completed(duplicate.id)).errorCode,'restoreTargetNotEmpty');

  await database.platformBackupJob.update({ where: { id: backup.id },data: { expiresAt: new Date(Date.now() - 7200000) } });
  await run();
  assert.equal(objects.has(key),false);
  assert.ok((await completed(backup.id)).purgedAt);
  await assert.rejects(store.request('restore',backup.id));
  const history = await store.history(1);
  assert.equal(history.lastRestore.id,restored.id);
  const uploadFailure = await store.request('backup',null);
  misreportUploadSize = true;
  await run();
  misreportUploadSize = false;
  const uploadRejected = await completed(uploadFailure.id);
  assert.equal(uploadRejected.status,'failed');
  assert.deepEqual(outcomes.at(-1),{ level:'error',event:'platform.backup.job',kind:'backup',status:'failed',
    durationMs:uploadRejected.durationMs,errorCode:'uploadIntegrity' });
  const evening = new Date();
  evening.setUTCHours(23,30,0,0);
  await worker.runOnce(evening);
  await worker.runOnce(evening);
  const scheduled = await database.platformBackupJob.findMany({ where: { scheduledDay: new Date(evening.toISOString().slice(0,10)) } });
  assert.equal(scheduled.length,1);
  assert.equal(scheduled[0].status,'complete',scheduled[0].errorCode ?? 'scheduled backup incomplete');
  console.log(`ERP backup restored into ${targetName}. Restore ${restored.durationMs} ms. Snapshot age ${restored.recoveryAgeMs} ms.`);
  console.log(`Compared ${restoredBalances.ledger.length} posted account totals, ${restoredBalances.stock.length} stock balances and ${restoredBalances.valuation.length} valuations.`);
  console.log(`Compared ${restoredBalances.invoices.length} posted sales documents, ${restoredBalances.bills.length} posted vendor documents, ${restoredBalances.openingItems.length} posted opening trade items and ${restoredBalances.allocations.length} settlement allocations.`);
  console.log(`Compared ${restoredBalances.invoices.filter(({ sellerSnapshot }) => sellerSnapshot !== null).length} historical seller snapshots.`);
  console.log(`Compared ${restoredBalances.invoices.flatMap(({ lines }) => lines).filter(({ stockBranchSnapshot }) => stockBranchSnapshot !== null).length} historical stock branch snapshots.`);
} finally {
  await worker.close();
  await recovery.$disconnect();
  await database.$disconnect();
  await new Promise((resolve) => server.close(resolve));
}
