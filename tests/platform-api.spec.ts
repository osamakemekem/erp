import { randomUUID } from 'node:crypto';
import { expect, request as clients, test, type APIRequestContext } from '@playwright/test';
import { useChallenge } from '../apps/api/dist/auth/accounts.js';
import { openCapture } from '../apps/api/dist/auth/crypto.js';
import { organizationTransaction, platformTransaction } from '../packages/database/dist/index.js';
import { apiOrigin, browserOrigin, capturedToken, database, fixture, organizationFixture, password, post, verifiedFixture } from './auth-fixtures';

const base = apiOrigin + '/api/v1';
const workspace = base + '/workspace';
const platform = base + '/platform';
const send = (client: APIRequestContext, realm: 'platform' | 'company', path: string, data: object, method = 'POST') =>
  client.fetch(path, { method, data, headers: { Origin: browserOrigin[realm] } });
const settings = { name: 'Test company', code: 'COMPANY', baseCurrency: 'EGP', timeZone: 'Africa/Cairo', fiscalStartMonth: 1 };

async function signedIn(realm: 'company' | 'platform') {
  const client = await clients.newContext();
  const email = await verifiedFixture(client, realm);
  expect((await post(client, realm, 'login', { email, password })).status()).toBe(204);
  return client;
}

test.afterAll(async () => database.$disconnect());

test('customer support privately hands one case to operators and returns its current status', async () => {
  const sessions: APIRequestContext[] = [];
  async function login(realm: 'company' | 'platform') {
    const client = await clients.newContext();
    sessions.push(client);
    const email = await fixture(realm);
    await useChallenge(database, realm, { kind: 'verify', token: await capturedToken(realm, email, 'verify') });
    expect((await post(client, realm, 'login', { email, password })).status()).toBe(204);
    return { client, email };
  }
  try {
    const { client: owner, email } = await login('company');
    const { client: peer, email: peerEmail } = await login('company');
    const { client: operator } = await login('platform');
    const tenantName = 'Support test ' + randomUUID();
    await organizationFixture(email, { idempotencyKey: randomUUID(), tenantName, company: settings, branch: { name: 'Main', code: 'MAIN' } });
    const { selection: { tenantId, companyId, branchId } } = await (await owner.get(workspace)).json();
    const tenant = workspace + '/tenants/' + tenantId;
    const support = tenant + '/companies/' + companyId + '/support';
    const input = { title: 'Opening balance question', message: 'Synthetic case content for onboarding', idempotencyKey: randomUUID() };
    expect((await peer.get(support)).status()).toBe(404);
    expect((await send(peer, 'company', support, input)).status()).toBe(404);
    expect((await operator.get(support)).status()).toBe(401);
    const attempts = await Promise.all([send(owner, 'company', support, input), send(owner, 'company', support, input)]);
    expect(attempts.map((attempt) => attempt.status())).toEqual([201, 201]);
    const [saved, replay] = await Promise.all(attempts.map((attempt) => attempt.json()));
    expect(saved).toMatchObject({ id: replay.id, title: input.title, message: input.message, status: 'open' });
    expect((await send(owner, 'company', support, { ...input, message: 'Changed retry' })).status()).toBe(409);
    const actor = await database.authIdentity.findUniqueOrThrow({ where: { realm_email: { realm: 'company', email } } });
    await expect(organizationTransaction(database, actor.id, (tx) => tx.platformSupportCase.findMany())).rejects.toThrow();
    const role = await send(owner, 'company', tenant + '/roles', { name: 'Branch support reader', permissions: ['workspace.read'] });
    expect(role.status()).toBe(201);
    const invited = await send(owner, 'company', tenant + '/invitations', {
      email: peerEmail, roleId: (await role.json()).id, companyId, branchId,
    });
    expect(invited.status()).toBe(201);
    const invitation = await database.orgInvitation.findUniqueOrThrow({ where: { id: (await invited.json()).id } });
    expect((await send(peer, 'company', workspace + '/accept-invitation', {
      token: openCapture(process.env.AUTH_SECRET!, invitation.hash, invitation.capture),
    })).status()).toBe(200);
    const peerPage = await peer.get(support);
    expect(peerPage.status()).toBe(200);
    expect(await peerPage.json()).toMatchObject({ total: 0, rows: [] });

    const checkpoints = '/tenants/' + tenantId + '/companies/' + companyId + '/onboarding-checkpoints';
    expect((await peer.get(workspace + checkpoints)).status()).toBe(404);
    expect((await send(peer, 'company', workspace + checkpoints + '/stock', { reviewed: true }, 'PUT')).status()).toBe(404);
    expect(await (await owner.get(workspace + checkpoints)).json()).toEqual([]);
    const review = { reviewed: true, reference: 'Synthetic stock sign-off' };
    const reviews = await Promise.all([
      send(owner, 'company', workspace + checkpoints + '/stock', review, 'PUT'),
      send(owner, 'company', workspace + checkpoints + '/stock', review, 'PUT'),
    ]);
    expect(reviews.map((response) => response.status())).toEqual([200, 200]);
    expect(await (await owner.get(workspace + checkpoints)).json()).toMatchObject([{ code: 'stock', ...review }]);
    const checkpointRow = await database.orgOnboardingCheckpoint.findUniqueOrThrow({
      where: { tenantId_companyId_code: { tenantId, companyId, code: 'stock' } },
    });
    expect(checkpointRow.updatedById).toBe(actor.id);
    const second = await send(owner, 'company', tenant + '/companies', { ...settings, name: 'Second support company', code: 'SECOND' });
    expect(second.status()).toBe(201);
    const secondCompany = await second.json();
    expect(await (await owner.get(tenant + '/companies/' + secondCompany.id + '/onboarding-checkpoints')).json()).toEqual([]);
    expect((await send(owner, 'company', workspace + checkpoints + '/stock', { reviewed: false }, 'PUT')).status()).toBe(200);
    expect(await (await owner.get(workspace + checkpoints)).json()).toMatchObject([{ code: 'stock', reviewed: false, reference: null }]);
    const checkpointAudit = await database.orgAccessAudit.findMany({ where: { tenantId, subjectId: checkpointRow.id }, select: { action: true } });
    expect(checkpointAudit.map(({ action }) => action).sort()).toEqual(['onboarding.reopened', 'onboarding.reviewed']);

    const internalNote = 'Internal-only test note';
    await platformTransaction(database, (tx) => tx.platformSupportCase.update({ where: { id: saved.id }, data: { notes: internalNote } }));
    const operatorView = await (await operator.get(platform + '?q=' + encodeURIComponent(tenantName))).json();
    expect(operatorView.tickets).toContainEqual(expect.objectContaining({
      id: saved.id, customerCompanyId: companyId, customerMessage: input.message, notes: internalNote,
    }));
    const audit = operatorView.events.filter(({ subject, action }) => subject === saved.id && action === 'support.opened');
    expect(audit).toHaveLength(1);
    expect(audit[0].metadata).toEqual({ tenantId, companyId, origin: 'customer' });
    expect((await send(operator, 'platform', platform + '/support/' + saved.id + '/status', { status: 'in_progress' }, 'PATCH')).status()).toBe(200);
    const customerView = await (await owner.get(support)).json();
    expect(customerView).toMatchObject({ total: 1, rows: [{ id: saved.id, status: 'in_progress', message: input.message }] });
    expect(Object.keys(customerView.rows[0]).sort()).toEqual(['createdAt', 'id', 'message', 'status', 'title', 'updatedAt']);
    expect((await send(operator, 'platform', platform + '/tenants/' + tenantId + '/status', { status: 'suspended' }, 'PATCH')).status()).toBe(200);
    expect((await owner.get(support)).status()).toBe(404);
    expect((await send(owner, 'company', support, input)).status()).toBe(404);
  } finally {
    await Promise.all(sessions.map((client) => client.dispose()));
  }
});

test('platform operations are isolated, audited and enforce tenant lifecycle and limits', async () => {
  const operator = await signedIn('platform');
  const owner = await signedIn('company');
  try {
    const tenantName = 'Test subscriber ' + randomUUID();
    const setup = await send(owner, 'company', workspace + '/onboarding', {
      idempotencyKey: randomUUID(), tenantName, company: settings, branch: { name: 'Main depot', code: 'MAIN' },
    });
    expect(setup.status()).toBe(201);
    const { tenantId } = await setup.json();
    const before = await (await owner.get(workspace)).json();
    const companyPath = '/tenants/' + tenantId + '/companies';
    expect((await owner.get(platform)).status()).toBe(401);
    expect((await operator.get(workspace + companyPath + '/' + before.selection.companyId)).status()).toBe(401);

    const info = await operator.get(platform + '?q=' + encodeURIComponent(tenantName));
    expect(info.status()).toBe(200);
    const directory = await info.json();
    expect(directory.tenants).toHaveLength(1);
    expect(directory.tenants[0]).toMatchObject({ id: tenantId, name: tenantName, platformStatus: 'active',
      usage: { companies: 1, branches: 1, members: 1 } });
    expect(directory.tenants[0].fingerprint).toBeUndefined();
    await expect(platformTransaction(database, (tx) => tx.orgCompany.findMany({ select: { name: true } }))).rejects.toThrow();
    await expect(platformTransaction(database, (tx) => tx.authIdentity.findMany({ select: { email: true } }))).rejects.toThrow();
    expect((await send(operator, 'platform', platform + '/onboarding', { enabled: true }, 'PATCH')).status()).toBe(200);
    const { actorId } = await database.orgMembership.findFirstOrThrow({ where: { tenantId, owner: true }, select: { actorId: true } });
    await expect(database.$transaction(async (tx) => {
      await tx.platformConfig.update({ where: { id: 1 }, data: { onboardingEnabled: false } });
      await tx.orgTenant.create({
        data: { name: 'Uncommitted disabled onboarding check', founderId: actorId,
          onboardingKey: randomUUID(), fingerprint: '0'.repeat(64) },
      });
    })).rejects.toThrow('Organization onboarding is unavailable');

    const plan = await send(operator, 'platform', platform + '/plans', {
      code: 'test-' + randomUUID().slice(0, 10), name: 'Test plan', active: true, companyLimit: 2, branchLimit: 1, memberLimit: 1,
    });
    expect(plan.status()).toBe(201);
    const { id: planId } = await plan.json();
    expect((await send(operator, 'platform', platform + '/tenants/' + tenantId + '/plan', { planId }, 'PATCH')).status()).toBe(200);
    const competing = await Promise.all(['EAST', 'WEST'].map((code) =>
      send(owner, 'company', workspace + companyPath, { ...settings, code })));
    expect(competing.map((item) => item.status()).sort()).toEqual([201, 409]);
    expect((await send(owner, 'company', workspace + companyPath + '/' + before.selection.companyId + '/branches',
      { name: 'Extra depot', code: 'EXTRA' })).status()).toBe(409);

    const featureCode = 'test-' + randomUUID().slice(0, 10);
    expect((await send(operator, 'platform', platform + '/features', { code: featureCode, name: 'Test feature', active: true })).status()).toBe(201);
    expect((await send(operator, 'platform', platform + '/tenants/' + tenantId + '/features/' + featureCode, { enabled: true }, 'PATCH')).status()).toBe(200);
    const enabledWorkspace = await (await owner.get(workspace)).json();
    expect(enabledWorkspace.entitlements).toContain(featureCode);

    const support = await send(operator, 'platform', platform + '/tenants/' + tenantId + '/support', {
      title: 'Trial support', notes: 'Internal test note',
    });
    expect(support.status()).toBe(201);
    const { id: caseId } = await support.json();
    expect((await send(operator, 'platform', platform + '/support/' + caseId + '/status', { status: 'resolved' }, 'PATCH')).status()).toBe(409);
    expect((await send(operator, 'platform', platform + '/support/' + caseId + '/status', { status: 'in_progress' }, 'PATCH')).status()).toBe(200);

    const statusPath = platform + '/tenants/' + tenantId + '/status';
    expect((await send(operator, 'platform', statusPath, { status: 'suspended' }, 'PATCH')).status()).toBe(200);
    expect((await owner.get(workspace + companyPath + '/' + before.selection.companyId)).status()).toBe(404);
    const exportPath = workspace + '/billing/' + tenantId + '/organization-export';
    expect((await operator.get(exportPath)).status()).toBe(401);
    const snapshot = await owner.get(exportPath);
    expect(snapshot.status()).toBe(200);
    expect(await snapshot.json()).toMatchObject({ tenantId,tenantName,companies: expect.arrayContaining([
      expect.objectContaining({ company: expect.objectContaining({ id: before.selection.companyId }),
        branches: expect.arrayContaining([expect.objectContaining({ code: 'MAIN' })]) }),
    ]) });
    expect((await send(operator, 'platform', statusPath, { status: 'active' }, 'PATCH')).status()).toBe(200);
    expect((await owner.get(workspace + companyPath + '/' + before.selection.companyId)).status()).toBe(200);

    const after = await (await operator.get(platform + '?q=' + encodeURIComponent(tenantName))).json();
    expect(after.tenants[0].usage.companies).toBe(2);
    expect(after.events.map(({ action }) => action)).toEqual(expect.arrayContaining([
      'tenant.status', 'tenant.plan', 'plan.saved', 'feature.saved', 'tenant.entitlement', 'support.opened', 'support.status',
    ]));
    expect(after.events.some(({ metadata }) => JSON.stringify(metadata).includes('Internal test note'))).toBe(false);
    expect((await operator.get(platform + '/health')).status()).toBe(200);
  } finally {
    await Promise.all([operator.dispose(), owner.dispose()]);
  }
});
