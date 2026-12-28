import { isIP } from 'node:net';
import { databaseUrl, originList, redisUrl } from '@erp/config';
import { hostedAuthOrigin } from '@erp/config/auth-mail';
import { z } from 'zod';

const browserOrigin = z.url().refine((value) => {
  const url = new URL(value);
  return url.origin === value && (url.protocol === 'http:' || url.protocol === 'https:');
});

export const localAuthOrigins = {
  company: 'http://127.0.0.1:3400',
  platform: 'http://127.0.0.1:3402',
} as const;

const schema = z.object({
  DATABASE_URL: databaseUrl,
  REDIS_URL: redisUrl,
  API_PORT: z.coerce.number().int().min(1).max(65535).default(3401),
  API_HOST: z.enum(['127.0.0.1', '0.0.0.0']).default('127.0.0.1'),
  CORS_ORIGINS: originList,
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  OPENAPI_ENABLED: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
  AUTH_SECRET: z.string().regex(/^[A-Za-z0-9_-]{43}$/).optional(),
  ERP_HOSTED_AUTH_ENABLED: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
  ERP_HOSTED_AUTH_SECRET: z.string().regex(/^[A-Za-z0-9_-]{43}$/).optional(),
  AUTH_TRUSTED_PROXY_IPS: z.string().transform((value) => value.split(',').map((entry) => entry.trim()))
    .refine((ips) => ips.every((ip) => isIP(ip) !== 0)).optional(),
  ERP_WORKSPACE_ORIGIN: browserOrigin.optional(),
  ERP_PLATFORM_ORIGIN: browserOrigin.optional(),
  PAYMENT_PUBLIC_API_ORIGIN: z.url().refine((value) => {
    const url = new URL(value);
    return url.protocol === 'https:' && url.origin === value;
  }).optional(),
  PAYMENT_LIVE_ENABLED: z.enum(['true','false']).default('false').transform((value) => value === 'true'),
  PLATFORM_BILLING_REFUNDS_ENABLED: z.enum(['true','false']).default('false').transform((value) => value === 'true'),
  PLATFORM_BILLING_STRIPE_KEY: z.string().regex(/^(sk|rk)_(test|live)_[a-zA-Z0-9]+$/).max(256).optional(),
  PLATFORM_BILLING_WEBHOOK_SECRET: z.string().regex(/^whsec_[a-zA-Z0-9]+$/).max(256).optional(),
  ERP_BACKUP_ENABLED: z.enum(['true','false']).default('false').transform((value) => value === 'true'),
  ERP_BACKUP_RESTORE_DATABASE_URL: z.url().optional(),
}).refine((value) => Boolean(value.PLATFORM_BILLING_STRIPE_KEY) === Boolean(value.PLATFORM_BILLING_WEBHOOK_SECRET), {
  path: ['PLATFORM_BILLING_WEBHOOK_SECRET'],message: 'Configure both billing credentials',
}).refine((value) => value.API_HOST === '127.0.0.1' || value.NODE_ENV === 'production', {
  path: ['API_HOST'], message: 'An external bind requires production mode',
}).refine((value) => value.AUTH_TRUSTED_PROXY_IPS === undefined || value.NODE_ENV === 'production', {
  path: ['AUTH_TRUSTED_PROXY_IPS'], message: 'Trusted ingress requires production mode',
}).superRefine((value, context) => {
  const keys = ['ERP_WORKSPACE_ORIGIN', 'ERP_PLATFORM_ORIGIN'] as const;
  for (const key of keys) {
    const origin = value[key];
    if (!origin || !URL.canParse(origin)) continue;
    const url = new URL(origin);
    const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
    if (value.NODE_ENV === 'development' ? !local || url.protocol !== 'http:' : !hostedAuthOrigin(origin)) {
      context.addIssue({ code: 'custom', path: [key], message: 'Invalid authentication origin for API mode' });
    }
  }
  const workspace = value.ERP_WORKSPACE_ORIGIN;
  const platform = value.ERP_PLATFORM_ORIGIN;
  if (value.ERP_HOSTED_AUTH_ENABLED) {
    if (value.NODE_ENV !== 'production') {
      context.addIssue({ code: 'custom', path: ['ERP_HOSTED_AUTH_ENABLED'], message: 'Hosted authentication requires production mode' });
    }
    for (const key of ['ERP_HOSTED_AUTH_SECRET', 'ERP_WORKSPACE_ORIGIN', 'ERP_PLATFORM_ORIGIN', 'AUTH_TRUSTED_PROXY_IPS'] as const) {
      if (!value[key]) context.addIssue({ code: 'custom', path: [key], message: 'Required for hosted authentication' });
    }
    if (value.AUTH_SECRET && value.AUTH_SECRET === value.ERP_HOSTED_AUTH_SECRET) {
      context.addIssue({ code: 'custom', path: ['ERP_HOSTED_AUTH_SECRET'], message: 'Hosted authentication requires a separate key' });
    }
  }
  if (value.NODE_ENV === 'production' && (workspace || platform)) {
    if (!workspace || !platform) {
      context.addIssue({ code: 'custom', path: [workspace ? 'ERP_PLATFORM_ORIGIN' : 'ERP_WORKSPACE_ORIGIN'],
        message: 'Configure both authentication realms' });
    } else if (URL.canParse(workspace) && URL.canParse(platform) &&
      new URL(workspace).hostname === new URL(platform).hostname) {
      context.addIssue({ code: 'custom', path: ['ERP_PLATFORM_ORIGIN'], message: 'Use a separate realm hostname' });
    }
  }
});

export type ApiEnv = z.infer<typeof schema>;

export function parseEnv(input: NodeJS.ProcessEnv): ApiEnv {
  const result = schema.safeParse(input);
  if (!result.success) {
    const keys = [...new Set(result.error.issues.map(({ path }) => path.join('.')))];
    throw new Error('Invalid API configuration: ' + keys.join(', '));
  }
  return result.data;
}
