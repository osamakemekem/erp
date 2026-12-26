import { stdin, stdout } from 'node:process';
import { loadProjectEnv } from '@erp/config';
import { PrismaClient } from '@erp/database';
import { provisionIdentity } from '../dist/auth/accounts.js';
import { emailInput, openCapture } from '../dist/auth/crypto.js';
import { authLink } from '../dist/auth/links.js';
import { localAuthOrigins, parseEnv } from '../dist/env.js';
import { readPassword } from './auth-prompts.mjs';

async function main() {
  loadProjectEnv({ localAuth: true });
  const env = parseEnv(process.env);
  const [command, realm, emailValue, kind] = process.argv.slice(2);
  const email = emailInput.safeParse(emailValue);
  if (!['provision', 'mail'].includes(command) || !['company', 'platform'].includes(realm) || !email.success ||
      (command === 'mail' && !['verify', 'reset', 'invitation'].includes(kind)) || (command === 'provision' && kind) ||
      (kind === 'invitation' && realm !== 'company')) {
    throw new Error('Usage: pnpm auth:local provision <company|platform> <email> or pnpm auth:local mail <company|platform> <email> <verify|reset|invitation>.');
  }
  if (env.NODE_ENV !== 'development' || !env.AUTH_SECRET || !stdin.isTTY || !stdout.isTTY || !isLoopback(env.DATABASE_URL)) {
    throw new Error('Use an interactive shell with configured ERP loopback development authentication.');
  }
  const database = new PrismaClient({ datasourceUrl: env.DATABASE_URL, log: [] });
  const origin = realm === 'company' ? env.ERP_WORKSPACE_ORIGIN ?? localAuthOrigins.company
    : env.ERP_PLATFORM_ORIGIN ?? localAuthOrigins.platform;

  try {
    if (command === 'provision') {
      const password = await readPassword();
      if (!password) throw new Error('Password is too short or confirmation differs.');
      try {
        await provisionIdentity(database, env.AUTH_SECRET, realm, email.data, password);
      } catch (error) {
        if (error.code === 'P2002') throw new Error('An identity already exists in this realm.');
        throw new Error('Could not provision the identity. Check the ERP database and migrations.');
      }
      console.log('Identity created. Retrieve its verification link through the local mailbox.');
    } else if (kind === 'invitation') {
      const invitation = await database.orgInvitation.findFirst({
        where: { email: email.data, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
        orderBy: { createdAt: 'desc' },
      });
      if (!invitation) throw new Error('No active invitation is available in the local mailbox.');
      const token = openCapture(env.AUTH_SECRET, invitation.hash, invitation.capture);
      stdout.write(authLink(origin, kind, token) + '\n');
    } else {
      const mail = await database.authMailCapture.findFirst({
        where: { challenge: { kind, usedAt: null, expiresAt: { gt: new Date() }, identity: { realm, email: email.data } } },
        orderBy: { createdAt: 'desc' },
      });
      if (!mail) throw new Error('No active link is available in the local mailbox.');
      const token = openCapture(env.AUTH_SECRET, mail.challengeHash, mail.envelope);
      stdout.write(authLink(origin, kind, token) + '\n');
    }
  } finally {
    await database.$disconnect();
  }
}

function isLoopback(url) {
  return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname);
}

main().catch((error) => {
  console.error(error instanceof Error && error.constructor === Error ? error.message : 'Local authentication operation failed.');
  process.exitCode = 1;
});
