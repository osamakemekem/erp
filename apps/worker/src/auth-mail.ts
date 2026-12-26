import { authLink, openAuthMailCapture } from '@erp/config/auth-mail';
import { claimAuthMail, settleAuthMail, type AuthMailKind, type AuthMailOutcome, type AuthRealm, type PrismaClient } from '@erp/database';

type AuthMailSettings = { mailKey: Buffer; origins: Readonly<Record<AuthRealm, string>> };
type AuthMailMessage = {
  id: string;
  recipient: string;
  realm: AuthRealm;
  kind: AuthMailKind;
  link: string;
  deadline: Date;
};

// Use message.id as the provider idempotency key across all attempts. Bound each attempt by deadline.
export type AuthMailTransport = (message: AuthMailMessage) => Promise<AuthMailOutcome>;

export async function processAuthMail(database: PrismaClient, settings: AuthMailSettings, transport: AuthMailTransport) {
  const started = performance.now();
  const claim = await claimAuthMail(database);
  if (!claim) return false;

  const { id, recipient, realm, kind } = claim;
  const token = openAuthMailCapture(settings.mailKey, claim.challengeHash, claim.envelope);
  const link = authLink(settings.origins[realm], kind, token);
  const remaining = Math.floor(claim.budgetMilliseconds - (performance.now() - started));
  if (remaining <= 0) return false;
  const outcome = await transport({ id, recipient, realm, kind, link, deadline: new Date(Date.now() + remaining) });
  return settleAuthMail(database, claim, outcome);
}
