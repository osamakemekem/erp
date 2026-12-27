import { randomUUID } from 'node:crypto';
import { expect, request as clients, test, type APIRequestContext } from '@playwright/test';
import { organizationTransaction, PrismaClient, type Prisma } from '../packages/database/dist/index.js';
import { createOrganizationExportQueue, createRedis, organizationExportJob } from '../packages/queue/dist/index.js';
import { apiOrigin, browserOrigin, database, password, post, verifiedFixture } from './auth-fixtures';

const api = apiOrigin + '/api/v1/workspace';
const company = { name: 'Northern Trading', code: 'NORTH', baseCurrency: 'EGP', timeZone: 'Africa/Cairo', fiscalStartMonth: 1 };
const branch = { name: 'Main branch', code: 'MAIN' };

function send(context: APIRequestContext, path: string, data: object, method = 'POST') {
  return context.fetch(api + path, { method, headers: { Origin: browserOrigin.company }, data });
}

async function owner() {
  const client = await clients.newContext();
  const email = await verifiedFixture(client, 'company');
  expect((await post(client, 'company', 'login', { email, password })).status()).toBe(204);
  const { id: actorId } = await database.authIdentity.findUniqueOrThrow({
    where: { realm_email: { realm: 'company', email } }, select: { id: true },
  });
  return { client, actorId };
}

const initialSetup = () => ({ idempotencyKey: randomUUID(), tenantName: 'Regional distribution', company, branch });

async function onboarding(client: APIRequestContext) {
  const response = await send(client, '/onboarding', initialSetup());
  expect(response.status()).toBe(201);
  const context = await client.get(api);
  expect(context.status()).toBe(200);
  return (await context.json()).selection;
}

test.afterAll(async () => database.$disconnect());

test('onboarding is atomic and serialized for repeated requests', async () => {
  const { client, actorId } = await owner();
  try {
    const data = initialSetup();
    const outcomes = await Promise.all([send(client, '/onboarding', data), send(client, '/onboarding', data)]);
    expect(outcomes.map((response) => response.status())).toEqual([201, 201]);
    const [first, retry] = await Promise.all(outcomes.map((response) => response.json()));
    expect(first.tenantId).toBe(retry.tenantId);
    expect([first.created, retry.created].sort()).toEqual([false, true]);
    const conflict = await send(client, '/onboarding', { ...data, tenantName: 'Different payload' });
    expect(conflict.status()).toBe(409);

    const rows = await organizationTransaction(database, actorId, (tx) =>
      tx.orgTenant.findMany({ select: { id: true, memberships: true, companies: { select: { id: true } } } }));
    expect(rows).toHaveLength(1);
    expect(rows[0].memberships).toHaveLength(1);
    expect(rows[0].companies).toHaveLength(1);
    const result = await client.get(api);
    const workspace = await result.json();
    expect(workspace.branches).toHaveLength(1);
    expect(workspace.selection.branchId).toBe(workspace.branches[0].id);
  } finally {
    await client.dispose();
  }
});

test('two tenants and multiple companies keep reads, writes, selections and exports isolated', async () => {
  const left = await owner();
  const right = await owner();
  try {
    const first = await onboarding(left.client);
    const other = await onboarding(right.client);
    const firstPath = '/tenants/' + first.tenantId + '/companies/' + first.companyId;
    const otherPath = '/tenants/' + other.tenantId + '/companies/' + other.companyId;

    const tradingProfile = { commercialRegistration: '00012345', taxRegistration: 'TEST-9876',
      addressCity: 'الرياض', addressPostalCode: '01111' };
    const saved = await send(left.client, firstPath, { ...company, ...tradingProfile }, 'PATCH');
    expect(saved.status()).toBe(200);
    expect(await saved.json()).toMatchObject(tradingProfile);
    expect((await send(right.client, firstPath, { ...company, taxRegistration: null }, 'PATCH')).status()).toBe(404);
    const legacyUpdate = await send(left.client, firstPath, company, 'PATCH');
    expect(legacyUpdate.status()).toBe(200);
    expect(await legacyUpdate.json()).toMatchObject(tradingProfile);
    const cleared = await send(left.client, firstPath, { ...company, taxRegistration: null }, 'PATCH');
    expect(cleared.status()).toBe(200);
    expect(await cleared.json()).toMatchObject({ commercialRegistration: '00012345', taxRegistration: null });
    const branchPath = firstPath + '/branches/' + first.branchId;
    const branchAddress = { addressCity: 'جدة', addressBuilding: '0042', addressDistrict: 'حي تجريبي' };
    const branchUpdate = await send(left.client, branchPath, { ...branch, ...branchAddress }, 'PATCH');
    expect(branchUpdate.status()).toBe(200);
    expect(await branchUpdate.json()).toMatchObject(branchAddress);
    expect((await send(right.client, branchPath, { ...branch, addressCity: null }, 'PATCH')).status()).toBe(404);
    const branchClear = await send(left.client, branchPath, { ...branch, addressDistrict: null }, 'PATCH');
    expect(branchClear.status()).toBe(200);
    expect(await branchClear.json()).toMatchObject({ ...branchAddress, addressDistrict: null });

    const extra = await send(left.client, '/tenants/' + first.tenantId + '/companies', { ...company, code: 'SOUTH', name: 'Southern Trading' });
    expect(extra.status()).toBe(201);
    const extraCompany = await extra.json();
    const second = { tenantId: first.tenantId, companyId: extraCompany.id, branchId: null };
    expect((await send(left.client, '/selection', second, 'PUT')).status()).toBe(200);
    const state = await left.client.get(api);
    const workspace = await state.json();
    expect(workspace.selection).toEqual(second);
    expect(workspace.tenants.map((entry) => entry.id)).toEqual([first.tenantId]);
    expect(workspace.tenants[0].companies).toHaveLength(2);
    expect(workspace.branches).toEqual([]);

    expect((await left.client.get(api + otherPath)).status()).toBe(404);
    expect((await send(left.client, otherPath, company, 'PATCH')).status()).toBe(404);
    expect((await send(left.client, otherPath + '/branches', branch)).status()).toBe(404);
    expect((await left.client.get(api + otherPath + '/export')).status()).toBe(404);
    expect((await left.client.get(api + otherPath + '/sales/margin?from=2026-01-01&to=2026-01-31')).status()).toBe(404);
    expect((await left.client.get(api + '/billing/' + other.tenantId + '/organization-export')).status()).toBe(404);
    expect((await (await left.client.get(api + '/billing')).json()).exportOrganizations).toMatchObject([{ id: first.tenantId }]);
    expect((await send(left.client, '/selection', other, 'PUT')).status()).toBe(404);
    expect((await send(left.client, '/selection', { ...second, branchId: first.branchId }, 'PUT')).status()).toBe(404);
    const crossOrigin = await left.client.post(api + firstPath + '/branches', { headers: { Origin: browserOrigin.platform }, data: branch });
    expect(crossOrigin.status()).toBe(403);
    const ownExport = await left.client.get(api + firstPath + '/export');
    expect(ownExport.status()).toBe(200);
    expect((await ownExport.json()).branches).toMatchObject([
      { id: first.branchId, ...branchAddress, addressDistrict: null },
    ]);

    const direct = await organizationTransaction(database, left.actorId, async (tx) => {
      await tx.$queryRaw`SELECT set_config('erp.tenant_id', ${other.tenantId}, true), set_config('erp.company_id', ${other.companyId}, true)`;
      const [row] = await tx.$queryRaw`SELECT current_user AS role, rolbypassrls AS bypass, rolsuper AS superuser FROM pg_roles WHERE rolname = current_user`;
      return { row, tenant: await tx.orgTenant.findUnique({ where: { id: other.tenantId } }),
        company: await tx.orgCompany.findUnique({ where: { id: other.companyId } }),
        branches: await tx.orgBranch.findMany() };
    });
    expect(direct.row).toEqual({ role: 'erp_platform_organization', bypass: false, superuser: false });
    expect(direct.tenant).toBeNull();
    expect(direct.company).toBeNull();
    expect(direct.branches).toEqual([]);
    const next = await organizationTransaction(database, right.actorId, (tx) =>
      tx.orgCompany.findMany({ select: { id: true } }));
    expect(next).toEqual([{ id: other.companyId }]);

    await expect(database.orgBranch.create({
      data: { tenantId: first.tenantId, companyId: other.companyId, code: 'INVALID', name: 'Invalid reference' },
    })).rejects.toMatchObject({ code: 'P2003' });
  } finally {
    await Promise.all([left.client.dispose(), right.client.dispose()]);
  }
});

test('anonymous and platform sessions cannot use company organization routes', async () => {
  const client = await clients.newContext();
  try {
    expect((await client.get(api)).status()).toBe(401);
    const email = await verifiedFixture(client, 'platform');
    expect((await post(client, 'platform', 'login', { email, password })).status()).toBe(204);
    expect((await client.get(api)).status()).toBe(401);
    expect((await send(client, '/onboarding', initialSetup())).status()).toBe(401);
  } finally {
    await client.dispose();
  }
});

test('a reused PostgreSQL connection clears the organization role and context after commit and rollback', async () => {
  const url = new URL(process.env.DATABASE_URL!);
  url.searchParams.set('connection_limit', '1');
  const pooled = new PrismaClient({ datasourceUrl: url.href, log: [] });
  const actor = randomUUID();
  const inspect = async (client: Prisma.TransactionClient) => {
    const [state] = await client.$queryRaw<Array<{ pid: number; role: string; actor: string | null }>>`
      SELECT pg_backend_pid() AS pid, current_user::text AS role,
        nullif(current_setting('erp.actor_id', true), '') AS actor`;
    return state;
  };
  try {
    const baseline = await inspect(pooled);
    expect(baseline).toMatchObject({ actor: null });
    const scoped = await organizationTransaction(pooled, actor, inspect);
    expect(scoped).toEqual({ pid: baseline.pid, role: 'erp_platform_organization', actor });
    expect(await inspect(pooled)).toEqual(baseline);

    const aborted = new Error('Synthetic transaction rollback');
    await expect(organizationTransaction(pooled, actor, async (tx) => {
      expect(await inspect(tx)).toEqual(scoped);
      throw aborted;
    })).rejects.toBe(aborted);
    expect(await inspect(pooled)).toEqual(baseline);
  } finally {
    await pooled.$disconnect();
  }
});

test('export jobs revalidate the requesting session and tenant in the worker', async () => {
  const left = await owner();
  const right = await owner();
  const redis = createRedis(process.env.REDIS_URL!);
  await redis.connect();
  const queue = createOrganizationExportQueue(process.env.DATABASE_URL!, redis);
  try {
    const first = await onboarding(left.client);
    const other = await onboarding(right.client);
    const path = (scope) => '/tenants/' + scope.tenantId + '/companies/' + scope.companyId + '/export-jobs';
    expect((await send(left.client, path(other), {})).status()).toBe(404);

    const result = await send(left.client, path(first), {});
    expect(result.status()).toBe(201);
    const { jobId } = await result.json();
    await expect.poll(async () => {
      const response = await left.client.get(api + path(first) + '/' + jobId);
      return { code: response.status(), state: await response.json() };
    }).toEqual({
      code: 200,
      state: { status: 'ready', result: {
        company: expect.objectContaining({ id: first.companyId }),
        branches: [expect.objectContaining({ id: first.branchId })],
      } },
    });
    expect((await right.client.get(api + path(other) + '/' + jobId)).status()).toBe(404);

    const session = await database.authSession.findFirstOrThrow({
      where: { identityId: left.actorId, revokedAt: null },
    });
    const foreign = await queue.add(organizationExportJob, {
      actorId: left.actorId, sessionId: session.id, tenantId: other.tenantId, companyId: other.companyId,
    });
    await expect.poll(() => foreign.getState()).toBe('failed');
    const foreignRecord = await queue.getJob(foreign.id!);
    expect(foreignRecord?.returnvalue).toBeNull();

    expect((await post(left.client, 'company', 'logout')).status()).toBe(204);
    const revoked = await queue.add(organizationExportJob, {
      actorId: left.actorId, sessionId: session.id, tenantId: first.tenantId, companyId: first.companyId,
    });
    await expect.poll(() => revoked.getState()).toBe('failed');
    const revokedRecord = await queue.getJob(revoked.id!);
    expect(revokedRecord?.returnvalue).toBeNull();
  } finally {
    await queue.close();
    redis.disconnect();
    await Promise.all([left.client.dispose(), right.client.dispose()]);
  }
});
