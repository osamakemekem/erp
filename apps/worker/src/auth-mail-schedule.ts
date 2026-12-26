import { databaseUrl } from '@erp/config';
import { hostedAuthOrigin } from '@erp/config/auth-mail';
import { PrismaClient, verifyAuthMailLogin } from '@erp/database';
import { z } from 'zod';
import { processAuthMail } from './auth-mail.js';
import { resendAuthMail } from './resend-auth-mail.js';

const keys = z.object({
  NODE_ENV: z.literal('production'),
  ERP_AUTH_MAIL_PROVIDER: z.literal('resend'),
  ERP_AUTH_MAIL_DATABASE_URL: databaseUrl,
  ERP_AUTH_MAIL_KEY: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  ERP_AUTH_MAIL_RESEND_KEY: z.string().regex(/^re_[A-Za-z0-9_-]+$/),
  ERP_AUTH_MAIL_FROM: z.email().max(254),
  ERP_WORKSPACE_ORIGIN: z.string().refine(hostedAuthOrigin),
  ERP_PLATFORM_ORIGIN: z.string().refine(hostedAuthOrigin),
});

export function authMailSettings(input: NodeJS.ProcessEnv) {
  if (input.ERP_AUTH_MAIL_PROVIDER === undefined) return;
  const parsed = keys.safeParse(input);
  if (!parsed.success) {
    throw new Error('Invalid identity mail configuration: ' + [...new Set(parsed.error.issues.map(({ path }) => path[0]))].join(', '));
  }
  const value = parsed.data;
  const company = value.ERP_WORKSPACE_ORIGIN;
  const platform = value.ERP_PLATFORM_ORIGIN;
  if (new URL(company).hostname === new URL(platform).hostname) {
    throw new Error('Identity mail requires distinct realm hostnames');
  }
  return {
    databaseUrl: value.ERP_AUTH_MAIL_DATABASE_URL,
    mailKey: Buffer.from(value.ERP_AUTH_MAIL_KEY, 'base64url'),
    origins: { company, platform },
    apiKey: value.ERP_AUTH_MAIL_RESEND_KEY,
    from: value.ERP_AUTH_MAIL_FROM,
  };
}

export function authMailSchedule(input: NodeJS.ProcessEnv) {
  const settings = authMailSettings(input);
  if (!settings) return;

  const database = new PrismaClient({ datasourceUrl: settings.databaseUrl, log: [] });
  const transport = resendAuthMail(settings);
  let closing = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let task: Promise<void> | undefined;
  const run = () => {
    task = processAuthMail(database, settings, transport)
      .catch(() => {
        console.error(JSON.stringify({ level: 'error', message: 'Identity mail processing failed' }));
        return false;
      })
      .then((processed) => { if (!closing) timer = setTimeout(run, processed ? 500 : 5000); });
  };

  return {
    ready: () => database.$transaction(verifyAuthMailLogin),
    start: run,
    async close() {
      closing = true;
      clearTimeout(timer);
      await task;
      await database.$disconnect();
    },
  };
}
