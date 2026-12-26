import { randomBytes, randomUUID } from 'node:crypto';
import { expect, request as clients, test, type APIRequestContext } from '@playwright/test';
import { digestToken, openCapture } from '../apps/api/dist/auth/crypto.js';
import { acceptOrganizationInvitation, type Prisma, type PrismaClient } from '../packages/database/dist/index.js';
import { apiOrigin, browserOrigin, database, password, post, verifiedFixture } from './auth-fixtures';

const api = apiOrigin + '/api/v1/workspace';
const company = { name: 'Meridian Trading', code: 'MERIDIAN', baseCurrency: 'EGP', timeZone: 'Africa/Cairo', fiscalStartMonth: 1 };
const branch = { name: 'Main depot', code: 'MAIN' };
const body = (data: object = {}) => ({ headers: { Origin: browserOrigin.company }, data });
const tenantPath = (tenantId: string) => api + '/tenants/' + tenantId;
const signIn = (request: APIRequestContext, email: string, secret = password) => post(request, 'company', 'login', { email, password: secret });

async function owner(request: APIRequestContext) {
  const email = await verifiedFixture(request, 'company');
  expect((await signIn(request, email)).status()).toBe(204);
  const started = await request.post(api + '/onboarding', body({
    idempotencyKey: randomUUID(), tenantName: 'Regional trading', company, branch,
  }));
  expect(started.status()).toBe(201);
  return (await (await request.get(api)).json()).selection;
}

async function inviteLink(request: APIRequestContext, tenantId: string, input: {
  email: string; roleId: string; companyId: string | null; branchId: string | null;
}) {
  const invited = await request.post(tenantPath(tenantId) + '/invitations', body(input));
  expect(invited.status()).toBe(201);
  const { id, ...details } = await invited.json();
  expect(details.hash).toBeUndefined();
  expect(details.capture).toBeUndefined();
  const invitation = await database.orgInvitation.findUniqueOrThrow({ where: { id } });
  return { id, token: openCapture(process.env.AUTH_SECRET!, invitation.hash, invitation.capture) };
}

test.afterAll(async () => database.$disconnect());

test('an invitation grants only its selected branch and records role and membership changes', async () => {
  const administrator = await clients.newContext();
  const member = await clients.newContext();
  try {
    const scope = await owner(administrator);
    const path = tenantPath(scope.tenantId);
    const companyPath = path + '/companies/' + scope.companyId;
    expect((await administrator.post(companyPath + '/branches', body({ name: 'Other depot', code: 'OTHER' }))).status()).toBe(201);
    expect((await administrator.post(path + '/companies', body({ ...company, code: 'SECOND' }))).status()).toBe(201);
    const role = await administrator.post(path + '/roles', body({ name: 'Branch reviewer', permissions: ['workspace.read'] }));
    expect(role.status()).toBe(201);
    const { id: roleId } = await role.json();
    const email = randomUUID() + '@example.invalid';
    const link = await inviteLink(administrator, scope.tenantId, { email, roleId, companyId: scope.companyId, branchId: scope.branchId });
    const secret = randomBytes(24).toString('base64url');
    expect((await member.post(api + '/accept-invitation', body({ token: link.token, password: secret, owner: true }))).status()).toBe(400);
    expect((await member.post(api + '/accept-invitation', body({ token: link.token, password: secret }))).status()).toBe(200);
    expect((await member.post(api + '/accept-invitation', body({ token: link.token, password: secret }))).status()).toBe(404);
    expect((await signIn(member, email, secret)).status()).toBe(204);

    expect((await member.put(api + '/selection', body(scope))).status()).toBe(200);
    const visible = await (await member.get(api)).json();
    expect(visible.tenants[0].companies).toHaveLength(1);
    expect(visible.branches.map(({ name }) => name)).toEqual(['Main depot']);
    expect(visible.capabilities).toEqual({ addCompany: false, manageCompany: false, addBranch: false, exportCompany: false,
      manageTeam: false, accounting: false, contacts: false, catalog: false, inventory: false, purchases: false, sales: false, treasury: false, pos: false, crm: false, commerce: false, fixedAssets: false, hr: false, projects: false, manufacturing: false, paymentGateways: false, analytics: false });
    expect((await member.get(companyPath + '/pos/setup')).status()).toBe(404);
    expect((await member.get(companyPath + '/master/contacts')).status()).toBe(404);
    expect((await member.get(companyPath + '/master/products')).status()).toBe(404);
    expect((await member.get(path + '/team')).status()).toBe(404);
    expect((await member.patch(companyPath, body(company))).status()).toBe(404);
    expect((await member.get(companyPath + '/export')).status()).toBe(404);
    expect((await member.get(api + '/billing/' + scope.tenantId + '/organization-export')).status()).toBe(404);
    expect((await (await member.get(api + '/billing')).json()).exportOrganizations).toEqual([]);

    const { members } = await (await administrator.get(path + '/team')).json();
    const memberId = members.find((entry) => entry.email === email).actorId;
    expect((await member.post(path + '/members/' + memberId + '/ownership', body())).status()).toBe(404);
    expect((await administrator.post(path + '/members/' + memberId + '/revoke', body())).status()).toBe(204);
    expect((await member.get(companyPath)).status()).toBe(404);
    const after = await (await administrator.get(path + '/team')).json();
    expect(after.events.map(({ action }) => action)).toEqual(expect.arrayContaining([
      'role.created', 'invitation.created', 'invitation.accepted', 'membership.revoked',
    ]));
    const ownerId = after.members.find(({ owner }) => owner).actorId;
    expect((await administrator.post(path + '/members/' + ownerId + '/revoke', body())).status()).toBe(409);
    await expect(database.orgMembership.update({
      where: { tenantId_actorId: { tenantId: scope.tenantId, actorId: ownerId } }, data: { owner: false },
    })).rejects.toThrow('An organization must retain an active owner');
  } finally {
    await Promise.all([administrator.dispose(), member.dispose()]);
  }
});

test('existing invitees must sign in as the invited identity', async () => {
  const administrator = await clients.newContext();
  const invitee = await clients.newContext();
  try {
    const scope = await owner(administrator);
    const path = tenantPath(scope.tenantId);
    const email = await verifiedFixture(invitee, 'company');
    const { roles } = await (await administrator.get(path + '/team')).json();
    const roleId = roles.find(({ code }) => code === 'read-only').id;
    const link = await inviteLink(administrator, scope.tenantId, { email, roleId, companyId: scope.companyId, branchId: null });
    expect((await invitee.post(api + '/accept-invitation', body({ token: link.token }))).status()).toBe(409);
    expect((await administrator.post(api + '/accept-invitation', body({ token: link.token }))).status()).toBe(409);
    expect((await signIn(invitee, email)).status()).toBe(204);
    expect((await invitee.post(api + '/accept-invitation', body({ token: link.token }))).status()).toBe(200);
    const after = await (await administrator.get(path + '/team')).json();
    expect(after.members.find((member) => member.email === email)).toMatchObject({ owner: false, revokedAt: null });
  } finally {
    await Promise.all([administrator.dispose(), invitee.dispose()]);
  }
});

test('an invitee can accept on a non-owner connection without direct invitation table access', async () => {
  const administrator = await clients.newContext();
  const invitee = await clients.newContext();
  try {
    const scope = await owner(administrator);
    const email = await verifiedFixture(invitee, 'company');
    const { roles } = await (await administrator.get(tenantPath(scope.tenantId) + '/team')).json();
    const roleId = roles.find(({ code }) => code === 'read-only').id;
    const link = await inviteLink(administrator, scope.tenantId, { email, roleId, companyId: scope.companyId, branchId: null });
    const identity = await database.authIdentity.findUniqueOrThrow({ where: { realm_email: { realm: 'company', email } } });

    const rollback = new Error('Discard the restricted invite-session fixture');
    await expect(database.$transaction(async (tx) => {
      // The role and its grants are scoped to this fixture transaction.
      await tx.$executeRaw`CREATE ROLE erp_verify_invite_runtime NOLOGIN NOINHERIT`;
      await tx.$executeRaw`GRANT erp_platform_organization TO erp_verify_invite_runtime`;
      await tx.$executeRaw`GRANT USAGE ON SCHEMA erp_auth_verify TO erp_verify_invite_runtime`;
      await tx.$executeRaw`GRANT SELECT ON "AuthIdentity" TO erp_verify_invite_runtime`;
      await tx.$executeRaw`SET LOCAL SESSION AUTHORIZATION erp_verify_invite_runtime`;
      const [privileges] = await tx.$queryRaw<{ canReadInvitation: boolean; canUpdateInvitation: boolean }[]>`
        SELECT has_table_privilege(current_user, '"OrgInvitation"', 'SELECT') AS "canReadInvitation",
          has_table_privilege(current_user, '"OrgInvitation"', 'UPDATE') AS "canUpdateInvitation"`;
      expect(privileges).toEqual({ canReadInvitation: false, canUpdateInvitation: false });

      const scopedDatabase = { $transaction: (run: (client: Prisma.TransactionClient) => unknown) => run(tx) } as PrismaClient;
      const accepted = await acceptOrganizationInvitation(scopedDatabase, digestToken(link.token), identity.id, async () => undefined);
      expect(accepted).toEqual({ requiresSignIn: false });
      await tx.$executeRaw`SET LOCAL SESSION AUTHORIZATION DEFAULT`;
      const stored = await tx.orgInvitation.findUniqueOrThrow({ where: { id: link.id } });
      expect(stored.capture).toBe('');
      expect(stored.acceptedAt).toBeInstanceOf(Date);
      expect(await tx.orgGrant.count({ where: { tenantId: scope.tenantId, actorId: identity.id, roleId } })).toBe(1);
      throw rollback;
    })).rejects.toBe(rollback);
  } finally {
    await Promise.all([administrator.dispose(), invitee.dispose()]);
  }
});
