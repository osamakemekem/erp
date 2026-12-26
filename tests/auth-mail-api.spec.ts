import { randomUUID } from 'node:crypto';
import { expect, request as clients, test, type APIRequestContext } from '@playwright/test';
import { claimAuthMail, settleAuthMail, verifyAuthMailLogin, type AuthMailClaim } from '../packages/database/dist/index.js';
import { processAuthMail } from '../apps/worker/dist/auth-mail.js';
import { digestToken, hashPassword, openCapture, purposeKey, randomToken, sealCapture } from '../apps/api/dist/auth/crypto.js';
import { provisionIdentity } from '../apps/api/dist/auth/accounts.js';
import { apiOrigin, browserOrigin, database, fixture, password, post, verifiedFixture } from './auth-fixtures';

const due = new Date(0);
const mailSettings = {
  mailKey: purposeKey(process.env.AUTH_SECRET!, 'mail'),
  origins: { company: 'https://company.example.invalid', platform: 'https://platform.example.invalid' },
};
const workspace = apiOrigin + '/api/v1/workspace';
const body = (data: object) => ({ headers: { Origin: browserOrigin.company }, data });
test.afterAll(async () => database.$disconnect());

function deliveries(email: string, kind: 'verify' | 'reset') {
  return database.authMailDelivery.findMany({
    where: { capture: { challenge: { kind, identity: { email } } } },
    include: { capture: { include: { challenge: true } } },
    orderBy: { capture: { createdAt: 'asc' } },
  });
}

async function makeNextDelivery(id: string, attempts?: number) {
  const earliest = await database.authMailDelivery.findFirst({
    where: { status: 'pending' }, orderBy: { nextAttemptAt: 'asc' }, select: { nextAttemptAt: true },
  });
  // The verification schema can retain pending synthetic jobs from earlier runs with a different key.
  const nextAttemptAt = new Date(Math.min(0, earliest?.nextAttemptAt.getTime() ?? 0) - 1000);
  await database.authMailDelivery.update({
    where: { id }, data: { nextAttemptAt, attempts, ...(attempts ? { firstClaimedAt: new Date(Date.now() - 60_000) } : {}) },
  });
}

async function invitationOwner(client: APIRequestContext) {
  const email = await verifiedFixture(client, 'company');
  expect((await post(client, 'company', 'login', { email, password })).status()).toBe(204);
  const response = await client.post(workspace + '/onboarding', body({
    idempotencyKey: randomUUID(), tenantName: 'Invitation mail fixtures',
    company: { name: 'Mail fixtures', code: 'MAIL', baseCurrency: 'EGP', timeZone: 'Africa/Cairo', fiscalStartMonth: 1 },
    branch: { name: 'Main', code: 'MAIN' },
  }));
  expect(response.status()).toBe(201);
  const { tenantId } = await response.json();
  const path = workspace + '/tenants/' + tenantId;
  const { roles } = await (await client.get(path + '/team')).json();
  const roleId = roles.find(({ code }) => code === 'read-only').id;
  return {
    tenantId, path,
    async invite(email = randomUUID() + '@example.invalid') {
      const result = await client.post(path + '/invitations', body({ email, roleId, companyId: null, branchId: null }));
      expect(result.status()).toBe(201);
      const invite = await result.json();
      return database.orgInvitation.findUniqueOrThrow({ where: { id: invite.id }, include: { delivery: true } });
    },
  };
}

test('a committed challenge queues one encrypted delivery and a retry reuses the provider id', async ({ request }) => {
  const email = await fixture('company');
  await expect(provisionIdentity(database, process.env.AUTH_SECRET!, 'company', email, password))
    .rejects.toMatchObject({ code: 'P2002' });
  const rows = await deliveries(email, 'verify');
  expect(rows).toHaveLength(1);
  const [row] = rows;
  expect(row.status).toBe('pending');
  await makeNextDelivery(row.id);

  const rollback = new Error('Discard the competing claim probe');
  const claim = await database.$transaction(async (tx) => {
    await tx.$executeRaw`SET LOCAL ROLE erp_platform_auth_mail`;
    const [owned] = await tx.$queryRaw<AuthMailClaim[]>`SELECT * FROM auth_mail_claim()`;
    // Run a competing consumer while the first lease holds the row lock.
    await expect(database.$transaction(async (otherTx) => {
      await otherTx.$executeRaw`SET LOCAL ROLE erp_platform_auth_mail`;
      const [other] = await otherTx.$queryRaw<{ id: string }[]>`SELECT id FROM auth_mail_claim()`;
      expect(other?.id).not.toBe(row.id);
      throw rollback;
    })).rejects.toBe(rollback);
    return owned;
  });
  expect(claim).toMatchObject({ id: row.id, recipient: email, kind: 'verify', realm: 'company' });
  expect(claim?.envelope === row.capture?.envelope).toBe(true);
  if (!claim) throw new Error('Expected a claimed delivery.');
  expect(await settleAuthMail(database, { id: claim.id, leaseToken: randomUUID() }, 'accepted')).toBe(false);
  expect(await settleAuthMail(database, claim, 'retry')).toBe(true);
  const [afterRetry] = await deliveries(email, 'verify');
  expect(afterRetry.attempts).toBe(1);
  expect(afterRetry.nextAttemptAt.getTime()).toBeGreaterThan(afterRetry.updatedAt.getTime());
  expect(afterRetry.leaseToken).toBeNull();
  await makeNextDelivery(row.id);

  let verificationToken: string | null = null;
  expect(await processAuthMail(database, mailSettings, async (message) => {
    expect(message.id).toBe(row.id);
    const link = new URL(message.link);
    expect(link.origin).toBe(mailSettings.origins.company);
    expect(link.pathname).toBe('/verify-email');
    expect(link.search).toBe('');
    verificationToken = new URLSearchParams(link.hash.slice(1)).get('token');
    expect(Object.keys(message).sort()).toEqual(['deadline', 'id', 'kind', 'link', 'realm', 'recipient']);
    return 'accepted';
  })).toBe(true);
  const [accepted] = await deliveries(email, 'verify');
  expect(accepted).toMatchObject({ status: 'accepted', attempts: 2, leaseToken: null });
  expect(await settleAuthMail(database, claim, 'retry')).toBe(false);
  expect((await post(request, 'company', 'verify-email', { token: verificationToken })).status()).toBe(204);
});

test('superseded and expired challenges are cancelled before the worker can receive the payload', async ({ request }) => {
  const email = await verifiedFixture(request, 'platform');
  expect((await post(request, 'platform', 'request-reset', { email })).status()).toBe(204);
  expect((await post(request, 'platform', 'request-reset', { email })).status()).toBe(204);
  const [superseded, expired] = await deliveries(email, 'reset');
  expect(superseded.capture?.challenge.usedAt).toBeInstanceOf(Date);
  if (!expired.challengeHash) throw new Error('Expected an authentication challenge.');
  await database.authChallenge.update({
    where: { hash: expired.challengeHash }, data: { expiresAt: due },
  });
  for (const row of [superseded, expired]) {
    await database.authMailDelivery.update({ where: { id: row.id }, data: { nextAttemptAt: due } });
  }

  expect((await post(request, 'platform', 'request-reset', { email })).status()).toBe(204);
  const [, , active] = await deliveries(email, 'reset');
  await makeNextDelivery(active.id, 4);
  expect(await processAuthMail(database, mailSettings, async (message) => {
    expect(message.id).toBe(active.id);
    expect(new URL(message.link).origin).toBe(mailSettings.origins.platform);
    expect(new URL(message.link).pathname).toBe('/reset-password');
    return 'retry';
  })).toBe(true);
  expect((await deliveries(email, 'reset')).map(({ status, attempts }) => ({ status, attempts })))
    .toEqual([{ status: 'cancelled', attempts: 0 }, { status: 'cancelled', attempts: 0 }, { status: 'failed', attempts: 5 }]);
});

test('a lost worker lease can be reclaimed and its former owner cannot settle', async () => {
  const email = await fixture('company');
  const [row] = await deliveries(email, 'verify');
  await makeNextDelivery(row.id);
  const interrupted = new Error('Synthetic transport interruption');
  await expect(processAuthMail(database, mailSettings, async (message) => {
    expect(message.id).toBe(row.id);
    throw interrupted;
  })).rejects.toBe(interrupted);
  const [first] = await deliveries(email, 'verify');
  expect(first.attempts).toBe(1);
  const leaseToken = first.leaseToken;
  if (!leaseToken) throw new Error('Expected the original mail lease.');
  await database.authMailDelivery.update({ where: { id: row.id }, data: { leaseUntil: due } });

  const reclaimed = await claimAuthMail(database);
  expect(reclaimed?.id).toBe(row.id);
  if (!reclaimed) throw new Error('Expected a replacement mail lease.');
  expect(reclaimed.leaseToken !== leaseToken).toBe(true);
  expect(await settleAuthMail(database, { id: first.id, leaseToken }, 'accepted')).toBe(false);
  expect(await settleAuthMail(database, reclaimed, 'failed')).toBe(true);
  const [final] = await deliveries(email, 'verify');
  expect(final).toMatchObject({ status: 'failed', attempts: 2, leaseUntil: null });
});

test('the delivery role can run queue functions without reading auth or organization tables', async () => {
  const [permissions] = await database.$queryRaw<Array<{ queue: boolean; tableRead: boolean; tenantWorker: boolean }>>`
    SELECT has_function_privilege('erp_platform_auth_mail', 'auth_mail_claim()', 'EXECUTE') AS queue,
      (has_table_privilege('erp_platform_auth_mail', '"AuthIdentity"', 'SELECT') OR
       has_table_privilege('erp_platform_auth_mail', '"AuthMailCapture"', 'SELECT') OR
       has_table_privilege('erp_platform_auth_mail', '"AuthMailDelivery"', 'SELECT') OR
       has_table_privilege('erp_platform_auth_mail', '"OrgInvitation"', 'SELECT') OR
       has_table_privilege('erp_platform_auth_mail', 'auth_mail_delivery_source', 'SELECT')) AS "tableRead",
      has_function_privilege('erp_platform_organization', 'auth_mail_claim()', 'EXECUTE') AS "tenantWorker"`;
  expect(permissions).toEqual({ queue: true, tableRead: false, tenantWorker: false });
  await expect(database.$transaction(verifyAuthMailLogin))
    .rejects.toThrow('Identity mail requires a dedicated function-only database login');
  await database.$transaction(async (tx) => {
    await tx.$executeRaw`SET LOCAL SESSION AUTHORIZATION erp_platform_auth_mail`;
    await verifyAuthMailLogin(tx);
  });
});

test('the API role serves published prices without inheriting organization or platform table access', async ({ request }) => {
  const [policy] = await database.$queryRaw<Array<{ scoped: boolean; sensitive: boolean }>>`
    SELECT pg_has_role('erp_platform_api', 'erp_platform_organization', 'SET')
      AND pg_has_role('erp_platform_api', 'erp_platform_operator', 'SET')
      AND NOT pg_has_role('erp_platform_api', 'erp_platform_organization', 'USAGE')
      AND NOT pg_has_role('erp_platform_api', 'erp_platform_operator', 'USAGE') AS scoped,
      (has_table_privilege('erp_platform_api', '"OrgTenant"', 'SELECT') OR
       has_table_privilege('erp_platform_api', '"PlatformConfig"', 'SELECT') OR
       has_column_privilege('erp_platform_api', '"AuthMailCapture"', 'envelope', 'SELECT') OR
       has_column_privilege('erp_platform_api', '"PlatformBootstrapGrant"', 'tokenHash', 'SELECT')) AS sensitive`;
  expect(policy).toEqual({ scoped: true, sensitive: false });
  expect((await request.get(apiOrigin + '/api/v1/public-billing/prices')).status()).toBe(200);
});

test('platform bootstrap requires a distinct approver and atomically consumes a named grant once', async ({ request }) => {
  const email = randomUUID() + '@example.invalid';
  const approval = digestToken(randomToken());
  const secret = process.env.AUTH_SECRET!;
  const verification = randomToken();
  const verificationHash = digestToken(verification);
  const envelope = sealCapture(secret, verificationHash, verification);
  const passwordHash = await hashPassword(password);
  // The fixture's administrative login can exercise both database paths. The grant still demands a different login.
  const [grant] = await database.$queryRaw<{ id: string }[]>`
    SELECT platform_bootstrap_authorize(${email}, 'OPS-123', ${approval}) AS id`;
  const [privileges] = await database.$queryRaw<Array<{ approverCanConsume: boolean; provisionerCanApprove: boolean }>>`
    SELECT has_function_privilege('erp_platform_bootstrap_approver',
      'platform_bootstrap_consume(text,text,text,text,text)', 'EXECUTE') AS "approverCanConsume",
      has_function_privilege('erp_platform_bootstrap_provisioner',
      'platform_bootstrap_authorize(text,text,text)', 'EXECUTE') AS "provisionerCanApprove"`;
  expect(privileges).toEqual({ approverCanConsume: false, provisionerCanApprove: false });
  const consume = (tx: Pick<typeof database, '$queryRaw'>, candidate: string) => tx.$queryRaw<{ accepted: boolean }[]>`
    SELECT platform_bootstrap_consume(${candidate}, ${approval}, ${passwordHash}, ${verificationHash}, ${envelope}) AS accepted`;
  expect(await consume(database, email)).toEqual([{ accepted: false }]);
  const asProvisioner = (candidate: string) => database.$transaction(async (tx) => {
    await tx.$executeRaw`SET LOCAL SESSION AUTHORIZATION erp_platform_bootstrap_provisioner`;
    return consume(tx, candidate);
  });
  expect(await asProvisioner('other@example.invalid')).toEqual([{ accepted: false }]);
  const concurrent = await Promise.all([asProvisioner(email), asProvisioner(email)]);
  expect(concurrent.flat().map(({ accepted }) => accepted).sort()).toEqual([false, true]);

  const approved = await database.platformBootstrapGrant.findUniqueOrThrow({ where: { id: grant.id }, include: { identity: true } });
  expect(approved).toMatchObject({
    caseReference: 'OPS-123', provisionedBy: 'erp_platform_bootstrap_provisioner',
    identity: { realm: 'platform', email, verifiedAt: null, publicRegistration: false, platformKeysEnabledAt: null },
  });
  expect(approved.authorizedBy).not.toBe(approved.provisionedBy);
  expect(approved.consumedAt).toBeInstanceOf(Date);
  expect(approved.expiresAt.getTime() - approved.createdAt.getTime()).toBe(60 * 60_000);
  const [delivery] = await deliveries(email, 'verify');
  await makeNextDelivery(delivery.id);
  let deliveryToken: string | null = null;
  expect(await processAuthMail(database, mailSettings, async (message) => {
    expect(message).toMatchObject({ id: delivery.id, recipient: email, realm: 'platform', kind: 'verify' });
    const link = new URL(message.link);
    expect(link.origin).toBe(mailSettings.origins.platform);
    deliveryToken = new URLSearchParams(link.hash.slice(1)).get('token');
    return 'accepted';
  })).toBe(true);
  expect((await post(request, 'platform', 'verify-email', { token: deliveryToken })).status()).toBe(204);
  expect(await asProvisioner(email)).toEqual([{ accepted: false }]);
});

test('a tenant invitation queues in the owner transaction and the synthetic mail link can be accepted', async ({ request }) => {
  const tenant = await invitationOwner(request);
  const invitation = await tenant.invite();
  expect(invitation.delivery).toMatchObject({ status: 'pending', attempts: 0, challengeHash: null });
  if (!invitation.delivery) throw new Error('Expected an invitation delivery.');
  await makeNextDelivery(invitation.delivery.id);

  let token: string | null = null;
  expect(await processAuthMail(database, mailSettings, async (message) => {
    expect(message).toMatchObject({ id: invitation.delivery?.id, recipient: invitation.email, realm: 'company', kind: 'invitation' });
    const link = new URL(message.link);
    expect(link.origin).toBe(mailSettings.origins.company);
    expect(link.pathname).toBe('/accept-invitation');
    expect(link.search).toBe('');
    token = new URLSearchParams(link.hash.slice(1)).get('token');
    return 'accepted';
  })).toBe(true);

  const invitee = await clients.newContext();
  try {
    const accepted = await invitee.post(workspace + '/accept-invitation', body({ token, password }));
    expect(accepted.status()).toBe(200);
    const stored = await database.orgInvitation.findUniqueOrThrow({ where: { id: invitation.id }, include: { delivery: true } });
    expect(stored.capture).toBe('');
    expect(stored.delivery).toMatchObject({ status: 'accepted', attempts: 1 });
  } finally {
    await invitee.dispose();
  }
});

test('the worker skips invitations that are no longer eligible at claim time', async () => {
  const primary = await clients.newContext();
  const suspended = await clients.newContext();
  const formerOwner = await clients.newContext();
  const invitee = await clients.newContext();
  try {
    const tenant = await invitationOwner(primary);
    const superseded = await tenant.invite();
    const revoked = await tenant.invite(superseded.email);
    expect((await primary.post(tenant.path + '/invitations/' + revoked.id + '/revoke', body({}))).status()).toBe(204);
    const expired = await tenant.invite();
    await database.orgInvitation.update({ where: { id: expired.id }, data: { expiresAt: due } });
    const alreadyAccepted = await tenant.invite();
    const token = openCapture(process.env.AUTH_SECRET!, alreadyAccepted.hash, alreadyAccepted.capture);
    expect((await invitee.post(workspace + '/accept-invitation', body({ token, password }))).status()).toBe(200);

    const offboarded = await invitationOwner(suspended);
    const suspendedInvite = await offboarded.invite();
    await database.orgTenant.update({ where: { id: offboarded.tenantId }, data: { platformStatus: 'suspended' } });

    const transferred = await invitationOwner(formerOwner);
    const formerOwnerInvite = await transferred.invite();
    const substituteEmail = await fixture('company');
    const substitute = await database.authIdentity.findUniqueOrThrow({ where: { realm_email: { realm: 'company', email: substituteEmail } } });
    await database.$transaction([
      database.orgMembership.create({ data: {
        tenantId: transferred.tenantId, actorId: substitute.id, owner: true, email: substituteEmail,
      } }),
      database.orgMembership.update({
        where: { tenantId_actorId: { tenantId: transferred.tenantId, actorId: formerOwnerInvite.inviterId } },
        data: { owner: false },
      }),
    ]);

    const staleIds = [superseded, revoked, expired, alreadyAccepted, suspendedInvite, formerOwnerInvite].map(({ id }) => id);
    await database.authMailDelivery.updateMany({
      where: { invitationId: { in: staleIds } },
      data: { nextAttemptAt: new Date('1900-01-01T00:00:00Z') },
    });
    const active = await tenant.invite();
    if (!active.delivery) throw new Error('Expected a claimable invitation.');
    const tooOldToRetry = await tenant.invite();
    if (!tooOldToRetry.delivery) throw new Error('Expected a delivery fixture.');
    await database.authMailDelivery.update({
      where: { id: tooOldToRetry.delivery.id },
      data: { firstClaimedAt: new Date(Date.now() - 25 * 3_600_000), attempts: 1, nextAttemptAt: due },
    });
    await makeNextDelivery(active.delivery.id);
    expect(await processAuthMail(database, mailSettings, async (message) => {
      expect(message.recipient).toBe(active.email);
      return 'retry';
    })).toBe(true);
    const stale = await database.authMailDelivery.findMany({ where: { invitationId: { in: staleIds } } });
    expect(stale).toHaveLength(6);
    for (const record of stale) expect(record).toMatchObject({ status: 'cancelled', attempts: 0 });
    expect(await database.authMailDelivery.findUnique({ where: { id: tooOldToRetry.delivery.id } }))
      .toMatchObject({ status: 'failed', attempts: 1 });
  } finally {
    await Promise.all([primary.dispose(), suspended.dispose(), formerOwner.dispose(), invitee.dispose()]);
  }
});
