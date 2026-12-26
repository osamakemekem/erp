import { stdin, stdout } from 'node:process';
import { databaseUrl } from '@erp/config';
import { sealAuthMailCapture } from '@erp/config/auth-mail';
import { PrismaClient } from '@erp/database';
import { digestToken, emailInput, hashPassword, randomToken, tokenInput } from '../dist/auth/crypto.js';
import { readHidden, readPassword } from './auth-prompts.mjs';

async function main() {
  const [action] = process.argv.slice(2);
  const approving = action === 'approve';
  const database = databaseUrl.safeParse(approving
    ? process.env.ERP_OPERATOR_APPROVAL_DATABASE_URL : process.env.ERP_OPERATOR_BOOTSTRAP_DATABASE_URL);
  const mailKey = process.env.ERP_AUTH_MAIL_KEY;
  if (process.env.NODE_ENV !== 'production' || !stdin.isTTY || !stdout.isTTY || process.argv.length !== 3
    || (!approving && action !== 'provision') || !database.success || (!approving && !tokenInput.safeParse(mailKey).success)) {
    throw new Error('Use auth:bootstrap approve or auth:bootstrap provision in an interactive hosted terminal with the matching database login.');
  }

  const email = emailInput.safeParse(await readHidden('Approved operator email address: '));
  const approval = tokenInput.safeParse(await readHidden('One-time bootstrap approval: '));
  if (!email.success || !approval.success) throw new Error('Invalid bootstrap details.');
  if (approving) {
    const caseReference = await readHidden('Approved operator case reference: ');
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{2,63}$/.test(caseReference)) throw new Error('Invalid operator case reference.');
    const db = new PrismaClient({ datasourceUrl: database.data, log: [] });
    try {
      await db.$transaction(async (tx) => {
        await tx.$executeRaw`SET LOCAL ROLE erp_platform_bootstrap_approver`;
        await tx.$queryRaw`SELECT platform_bootstrap_authorize(${email.data}, ${caseReference}, ${digestToken(approval.data)})`;
      });
      console.log('Operator bootstrap authorized for one hour.');
    } finally {
      await db.$disconnect();
    }
    return;
  }

  const password = await readPassword();
  if (!password) throw new Error('Password is too short or confirmation differs.');

  const verification = randomToken();
  const digest = digestToken(verification);
  const passwordHash = await hashPassword(password);
  const envelope = sealAuthMailCapture(Buffer.from(mailKey, 'base64url'), digest, verification);
  const db = new PrismaClient({ datasourceUrl: database.data, log: [] });
  try {
    const provisioned = await db.$transaction(async (tx) => {
      await tx.$executeRaw`SET LOCAL ROLE erp_platform_bootstrap_provisioner`;
      const [result] = await tx.$queryRaw`
        SELECT platform_bootstrap_consume(${email.data}, ${digestToken(approval.data)}, ${passwordHash}, ${digest}, ${envelope}) AS accepted`;
      return result?.accepted === true;
    });
    if (!provisioned) throw new Error('The bootstrap approval is unavailable.');
    console.log('Operator provisioned. Verification mail queued.');
  } finally {
    await db.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error && error.constructor === Error ? error.message : 'Operator provisioning failed.');
  process.exitCode = 1;
});
