import { afterAll, beforeAll, describe, expect, jest, test } from '@jest/globals';
import { ConsoleLogger, UnauthorizedException } from '@nestjs/common';
import { randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import { createApp } from '../dist/app.js';
import { authLink } from '../dist/auth/links.js';
import { AuthRuntime } from '../dist/auth/controller.js';
import { hashPassword } from '../dist/auth/crypto.js';
import { parseEnv } from '../dist/env.js';

const values = {
  DATABASE_URL: 'postgresql://localhost/erp',
  REDIS_URL: 'redis://localhost:6379',
  CORS_ORIGINS: 'http://localhost:3400',
  NODE_ENV: 'test',
};
const hostedValues = {
  ...values, NODE_ENV: 'production', ERP_HOSTED_AUTH_ENABLED: 'true',
  ERP_HOSTED_AUTH_SECRET: randomBytes(32).toString('base64url'),
  ERP_WORKSPACE_ORIGIN: 'https://workspace.example.invalid',
  ERP_PLATFORM_ORIGIN: 'https://ops.example.invalid',
  AUTH_TRUSTED_PROXY_IPS: '192.0.2.10',
};

test('configuration rejects invalid protocols and origins and omits their values', () => {
  expect(() => parseEnv({ ...values, DATABASE_URL: 'https://secret.example', CORS_ORIGINS: '*' }))
    .toThrow(/^Invalid API configuration: DATABASE_URL, CORS_ORIGINS$/);
});

test('the API uses loopback by default and only permits an external bind in production', () => {
  expect(parseEnv(values).API_HOST).toBe('127.0.0.1');
  expect(() => parseEnv({ ...values, API_HOST: '0.0.0.0' })).toThrow('Invalid API configuration: API_HOST');
  expect(parseEnv({ ...values, API_HOST: '0.0.0.0', NODE_ENV: 'production' }).API_HOST).toBe('0.0.0.0');
});

test('hosted authentication origins are paired, exact HTTPS and on distinct DNS hosts', () => {
  const production = { ...values, NODE_ENV: 'production', ERP_WORKSPACE_ORIGIN: 'https://workspace.example.invalid' };
  const platform = 'https://ops.example.invalid';
  expect(parseEnv({ ...production, ERP_PLATFORM_ORIGIN: platform }).ERP_PLATFORM_ORIGIN).toBe(platform);
  for (const origin of [undefined, 'http://ops.example.invalid', 'https://workspace.example.invalid:8443',
    'https://ops.example.invalid/private', 'https://secret@ops.example.invalid',
    'https://127.0.0.1', 'https://192.0.2.1']) {
    expect(() => parseEnv({ ...production, ERP_PLATFORM_ORIGIN: origin }))
      .toThrow(/^Invalid API configuration: ERP_PLATFORM_ORIGIN$/);
  }
});

test('development origin overrides preserve loopback and do not permit hosted origins', () => {
  const development = { ...values, NODE_ENV: 'development', ERP_PLATFORM_ORIGIN: 'http://127.0.0.1:3502' };
  expect(parseEnv(development).ERP_PLATFORM_ORIGIN).toBe(development.ERP_PLATFORM_ORIGIN);
  expect(() => parseEnv({ ...development, ERP_PLATFORM_ORIGIN: 'https://ops.example.invalid' }))
    .toThrow(/^Invalid API configuration: ERP_PLATFORM_ORIGIN$/);
});

test('hosted authentication is off by default and requires its own complete production settings', () => {
  expect(parseEnv({ ...values, NODE_ENV: 'production', AUTH_SECRET: hostedValues.ERP_HOSTED_AUTH_SECRET })
    .ERP_HOSTED_AUTH_ENABLED).toBe(false);
  expect(parseEnv(hostedValues).ERP_HOSTED_AUTH_ENABLED).toBe(true);
  for (const key of ['ERP_HOSTED_AUTH_SECRET', 'ERP_WORKSPACE_ORIGIN', 'ERP_PLATFORM_ORIGIN', 'AUTH_TRUSTED_PROXY_IPS']) {
    expect(() => parseEnv({ ...hostedValues, [key]: undefined, AUTH_SECRET: hostedValues.ERP_HOSTED_AUTH_SECRET }))
      .toThrow(new RegExp(key));
  }
  expect(() => parseEnv({ ...hostedValues, AUTH_SECRET: hostedValues.ERP_HOSTED_AUTH_SECRET }))
    .toThrow(/ERP_HOSTED_AUTH_SECRET/);
  expect(() => parseEnv({ ...hostedValues, NODE_ENV: 'development' })).toThrow(/ERP_HOSTED_AUTH_ENABLED/);
});

test.each([false, true])('hosted authentication requires HTTPS from the configured immediate ingress (%s)', async (trusted) => {
  const origins = { company: hostedValues.ERP_WORKSPACE_ORIGIN, platform: hostedValues.ERP_PLATFORM_ORIGIN };
  const environment = parseEnv({ ...hostedValues, ...(trusted ? { AUTH_TRUSTED_PROXY_IPS: '127.0.0.1, ::1' } : {}) });
  const logout = jest.fn(async () => {});
  const app = await createApp(environment, async () => ({ status: 'ok' }), { onApplicationShutdown() {} }, {
    origins, async rate() {}, sessions: { logout },
  });
  try {
    await app.init();
    const server = request(app.getHttpServer());
    const signOut = () => server.post('/api/v1/auth/company/logout').set('Origin', origins.company).send({});
    await signOut().expect(403).expect('Cache-Control', 'no-store');
    await signOut().set('X-Forwarded-Proto', 'http').expect(403);
    await signOut().set('X-Forwarded-Proto', 'https, http').expect(403);
    await signOut().set('X-Forwarded-Proto', 'https').expect(trusted ? 204 : 403);
    await server.get('/api/v1/health/live').expect(200);
    expect(logout).toHaveBeenCalledTimes(trusted ? 1 : 0);
  } finally {
    await app.close();
  }
});

test('only production may configure an exact list of trusted ingress addresses', () => {
  const ingress = { ...values, NODE_ENV: 'production', AUTH_TRUSTED_PROXY_IPS: '192.0.2.10, 2001:db8::1' };
  expect(parseEnv(ingress).AUTH_TRUSTED_PROXY_IPS).toEqual(['192.0.2.10', '2001:db8::1']);
  for (const value of ['', 'true', '1', 'loopback', '192.0.2.0/24', '192.0.2.10,']) {
    expect(() => parseEnv({ ...ingress, AUTH_TRUSTED_PROXY_IPS: value }))
      .toThrow(/^Invalid API configuration: AUTH_TRUSTED_PROXY_IPS$/);
  }
  expect(() => parseEnv({ ...ingress, NODE_ENV: 'development' }))
    .toThrow(/^Invalid API configuration: AUTH_TRUSTED_PROXY_IPS$/);
});

test.each([undefined, '127.0.0.1, ::1, 192.0.2.10'])(
  'authentication rate limiting resolves the client only through configured ingress (%s)', async (proxies) => {
    const observed = [];
    const app = await createApp(parseEnv({ ...values, NODE_ENV: 'production', AUTH_TRUSTED_PROXY_IPS: proxies }),
      async () => ({ status: 'ok' }), { onApplicationShutdown() {} }, {
        origins: { company: values.CORS_ORIGINS },
        async rate(_realm, _action, req) { observed.push({ client: req.ip, peer: req.socket.remoteAddress }); },
        sessions: { async logout() {} },
      });
    try {
      await app.init();
      await request(app.getHttpServer()).post('/api/v1/auth/company/logout')
        .set('Origin', values.CORS_ORIGINS)
        .set('X-Forwarded-For', '198.51.100.4, 198.51.100.7, 192.0.2.10').send({}).expect(204);
      expect(observed).toHaveLength(1);
      expect(observed[0].client).toBe(proxies ? '198.51.100.7' : observed[0].peer);
    } finally {
      await app.close();
    }
  },
);

test.each([
  ['verify', '/verify-email'],
  ['reset', '/reset-password'],
  ['invitation', '/accept-invitation'],
])('identity %s links keep the token in the configured origin fragment', (kind, path) => {
  const origin = 'https://workspace.example.invalid';
  const link = new URL(authLink(origin, kind, 'fixture&next=https://other.invalid'));
  expect(link.origin).toBe(origin);
  expect(link.pathname).toBe(path);
  expect(link.search).toBe('');
  expect(new URLSearchParams(link.hash.slice(1)).get('token')).toBe('fixture&next=https://other.invalid');
});

test('auth outcomes emit allowlisted events without credentials or internal errors', async () => {
  const email = 'log-fixture@example.invalid';
  const password = 'private log fixture password';
  const unexpected = 'private infrastructure error detail';
  const logger = jest.spyOn(ConsoleLogger.prototype, 'log').mockImplementation(() => {});
  const warnings = jest.spyOn(ConsoleLogger.prototype, 'warn').mockImplementation(() => {});
  const errors = jest.spyOn(ConsoleLogger.prototype, 'error').mockImplementation(() => {});
  let app;
  try {
    app = await createApp(parseEnv(values), async () => ({ status: 'ok' }), { onApplicationShutdown() {} }, {
      origins: { company: values.CORS_ORIGINS },
      async rate() {},
      sessions: {
        async logout() {},
        async login(_realm, _email, input) {
          if (input === password) throw new Error(unexpected);
          throw new UnauthorizedException();
        },
      },
    });
    await app.init();
    const response = await request(app.getHttpServer()).post('/api/v1/auth/company/login')
      .set('Origin', values.CORS_ORIGINS).send({ email, password }).expect(500);
    expect(response.body.error).toEqual({ code: 'HTTP_500', message: 'Request failed' });
    const entry = logger.mock.calls.find(([, context]) => context === 'HTTP')?.[0];
    expect(entry).toEqual({ requestId: response.body.requestId, method: 'POST', status: 500, durationMs: expect.any(Number) });
    expect(errors).toHaveBeenCalledWith(
      { requestId: response.body.requestId, realm: 'company', action: 'login', status: 500 }, 'Authentication',
    );
    const server = request(app.getHttpServer());
    const denied = await server.post('/api/v1/auth/company/login')
      .set('Origin', values.CORS_ORIGINS).send({ email, password: 'incorrect' }).expect(401);
    expect(warnings).toHaveBeenCalledWith(
      { requestId: denied.body.requestId, realm: 'company', action: 'login', status: 401 }, 'Authentication',
    );
    const logout = await server.post('/api/v1/auth/company/logout')
      .set('Origin', values.CORS_ORIGINS).send({}).expect(204);
    expect(logger).toHaveBeenCalledWith(
      { requestId: logout.headers['x-request-id'], realm: 'company', action: 'logout', status: 204 }, 'Authentication',
    );
    await server.post('/api/v1/auth/company/private-path-value')
      .set('Origin', values.CORS_ORIGINS).send({}).expect(400);
    expect(warnings.mock.calls.filter(([, context]) => context === 'Authentication')).toHaveLength(1);
    const output = JSON.stringify([logger.mock.calls, warnings.mock.calls, errors.mock.calls, response.body]);
    for (const secret of [email, password, unexpected]) expect(output.includes(secret)).toBe(false);
    expect(output.includes('private-path-value')).toBe(false);
  } finally {
    await app?.close();
    logger.mockRestore();
    warnings.mockRestore();
    errors.mockRestore();
  }
});

test.each([
  ['http://127.0.0.1:3400', false],
  ['https://workspace.example.invalid', true],
])('auth cookies match their configured realm transport at %s', async (origin, secure) => {
  const app = await createApp(parseEnv(values), async () => ({ status: 'ok' }), { onApplicationShutdown() {} }, {
    origins: { company: origin },
    async rate() {},
    sessions: {
      async login() {
        return { access: 'access-fixture', refresh: 'refresh-fixture', expiresAt: new Date(Date.now() + 60000) };
      },
      async logout() {},
    },
  });
  try {
    await app.init();
    const server = request(app.getHttpServer());
    const login = await server.post('/api/v1/auth/company/login').set('Origin', origin)
      .send({ email: 'cookie@example.invalid', password: 'fixture' }).expect(204);
    const logout = await server.post('/api/v1/auth/company/logout').set('Origin', origin).send({}).expect(204);
    for (const response of [login, logout]) {
      const cookies = response.headers['set-cookie'];
      expect(cookies).toHaveLength(2);
      expect(cookies[0]).toMatch(/^company_access=/);
      expect(cookies[1]).toMatch(/^company_refresh=/);
      for (const cookie of cookies) {
        expect(cookie).toContain('; HttpOnly');
        expect(cookie).toContain('; SameSite=Strict');
        expect(cookie).toContain('; Path=/');
        expect(cookie).not.toContain('; Domain=');
        expect(cookie.includes('; Secure')).toBe(secure);
      }
    }
  } finally {
    await app.close();
  }
});

test('a hosted platform password session can enroll but cannot use operator routes', async () => {
  const password = 'synthetic platform password';
  const identity = {
    id: randomUUID(), realm: 'platform', email: 'operator@example.invalid',
    verifiedAt: new Date(), platformKeysEnabledAt: null, passwordHash: await hashPassword(password),
  };
  const sessions = new Map();
  const challenges = jest.fn();
  let bootstrapApproved = false;
  const database = {
    $transaction: async (run) => run(database),
    $queryRaw: async () => [],
    authIdentity: { findUnique: async () => identity, findUniqueOrThrow: async () => identity },
    authSession: {
      async create({ data }) {
        const session = { ...data, id: randomUUID(), revokedAt: null, identity };
        sessions.set(session.id, session);
        return session;
      },
      async findFirst({ where }) {
        const session = sessions.get(where.id);
        return session && session.revokedAt === null && session.expiresAt > where.expiresAt.gt
          && session.identity.realm === where.identity.realm ? session : null;
      },
    },
    platformSecurityKey: { count: async () => 0, findMany: async () => [] },
    platformKeyChallenge: { create: challenges },
    platformBootstrapGrant: { findUnique: async () => bootstrapApproved ? { consumedAt: new Date() } : null },
  };
  const origins = { company: 'https://workspace.example.invalid', platform: 'https://ops.example.invalid' };
  const auth = new AuthRuntime(database, randomBytes(32).toString('base64url'), { eval: async () => 1 }, origins);
  const app = await createApp(parseEnv({ ...values, NODE_ENV: 'production' }),
    async () => ({ status: 'ok' }), { onApplicationShutdown() {} }, auth);
  try {
    await app.init();
    const server = request(app.getHttpServer());
    const authPath = '/api/v1/auth/platform';
    await server.post(authPath + '/login').set('Origin', origins.platform)
      .send({ email: identity.email, password }).expect(401);
    expect(sessions.size).toBe(0);
    bootstrapApproved = true;
    const login = await server.post(authPath + '/login').set('Origin', origins.platform)
      .send({ email: identity.email, password }).expect(204);
    const access = login.headers['set-cookie'].find((cookie) => cookie.startsWith('platform_access=')).split(';')[0];
    expect((await server.get(authPath + '/session').set('Cookie', access).expect(200)).body)
      .toEqual({ email: identity.email, realm: 'platform', enrollmentRequired: true });
    expect((await server.get(authPath + '/platform-keys').set('Cookie', access).expect(200)).body)
      .toMatchObject({ enrolled: 0, enabled: false });
    await server.post(authPath + '/platform-key-enroll').set('Origin', origins.platform).set('Cookie', access)
      .send({ currentPassword: password }).expect(200);
    expect(challenges).toHaveBeenCalledTimes(1);
    expect(challenges.mock.calls[0][0].data).toMatchObject({ purpose: 'enroll', sessionId: [...sessions.keys()][0] });

    for (const route of ['platform', 'platform/health', 'platform/backups', 'platform/billing']) {
      await server.get('/api/v1/' + route).set('Cookie', access).expect(403);
    }
    for (const route of ['platform/support', 'platform/backups', 'platform/billing/prices']) {
      // These routes cover separate controller authorization paths.
      const path = route === 'platform/support' ? 'platform/tenants/' + randomUUID() + '/support' : route;
      await server.post('/api/v1/' + path).set('Origin', origins.platform).set('Cookie', access).send({}).expect(403);
    }
    await server.post(authPath + '/platform-recovery-codes').set('Origin', origins.platform).set('Cookie', access)
      .send({ currentPassword: password }).expect(403);
    await server.post(authPath + '/change-password').set('Origin', origins.platform).set('Cookie', access)
      .send({ currentPassword: password, password: 'synthetic renewed password' }).expect(403);

    const [enrollment] = sessions.values();
    expect(enrollment.expiresAt - enrollment.createdAt).toBe(15 * 60_000);
    expect(enrollment.platformKeyAuthenticatedAt).toBeNull();
    identity.platformKeysEnabledAt = new Date();
    await server.get(authPath + '/session').set('Cookie', access).expect(401);
    const authenticated = await auth.sessions.openPlatformKeySession(identity.id, async () => {});
    const cookie = 'platform_access=' + authenticated.access;
    const accepted = await auth.operatorSession({ headers: { cookie } });
    expect(accepted.platformKeyAuthenticatedAt).toBeInstanceOf(Date);
    expect((await server.get(authPath + '/session').set('Cookie', cookie).expect(200)).body)
      .toEqual({ email: identity.email, realm: 'platform' });
    identity.platformKeysEnabledAt = new Date(accepted.platformKeyAuthenticatedAt.getTime() + 1);
    await server.get(authPath + '/session').set('Cookie', cookie).expect(401);
  } finally {
    await app.close();
  }
});

describe('foundation routes', () => {
  let app;
  beforeAll(async () => {
    app = await createApp(parseEnv(values), async () => ({
      status: 'unavailable', checks: { postgres: 'unavailable', redis: 'ok' },
    }), { onApplicationShutdown() {} });
    await app.init();
  });
  afterAll(async () => { await app?.close(); });

  test('reports liveness with a generated request ID and security headers', async () => {
    for (const path of ['/api/v1/health', '/api/v1/health/live']) {
      const response = await request(app.getHttpServer()).get(path)
        .set('X-Request-ID', 'untrusted').expect(200);
      expect(response.body).toEqual({ status: 'ok' });
      expect(response.headers['x-request-id']).toMatch(/^[\da-f-]{36}$/);
      expect(response.headers['x-content-type-options']).toBe('nosniff');
    }
  });

  test('returns 503 when a dependency is down', async () => {
    const response = await request(app.getHttpServer()).get('/api/v1/health/ready').expect(503);
    expect(response.body).toEqual({ status: 'unavailable', checks: { postgres: 'unavailable', redis: 'ok' } });
  });

  test('allows only listed CORS origins', async () => {
    const server = request(app.getHttpServer());
    await server.get('/api/v1/health').set('Origin', values.CORS_ORIGINS)
      .expect('Access-Control-Allow-Origin', values.CORS_ORIGINS);
    const denied = await server.get('/api/v1/health').set('Origin', 'https://other.example');
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();
  });

  test('sanitizes route errors and rejects bodies above the limit', async () => {
    const server = request(app.getHttpServer());
    const failed = await server.get('/hidden').expect(404);
    expect(failed.body.error).toEqual({ code: 'HTTP_404', message: 'Resource unavailable' });
    await server.post('/api/v1/health').send({ text: 'a'.repeat(300_000) }).expect(413);
    await server.post('/api/v1/health').set('Content-Type', 'application/json').send('{').expect(400);
  });
});
