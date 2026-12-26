import type { AuthChallengeKind, AuthRealm, Prisma, PrismaClient } from '@prisma/client';

export type AuthMailKind = AuthChallengeKind | 'invitation';

export type AuthMailClaim = {
  id: string;
  leaseToken: string;
  leaseUntil: Date;
  challengeHash: string;
  envelope: string;
  recipient: string;
  realm: AuthRealm;
  kind: AuthMailKind;
  expiresAt: Date;
};

export type AuthMailOutcome = 'accepted' | 'retry' | 'failed';

export async function verifyAuthMailLogin(tx: Prisma.TransactionClient) {
  const [login] = await tx.$queryRaw<{ allowed: boolean }[]>`
    SELECT NOT (r.rolsuper OR r.rolbypassrls OR r.rolcreaterole)
      AND pg_has_role(session_user, 'erp_platform_auth_mail', 'MEMBER')
      AND NOT pg_has_role(session_user, 'erp_platform_organization', 'MEMBER')
      AND NOT pg_has_role(session_user, 'erp_platform_operator', 'MEMBER')
      AND NOT EXISTS (
        SELECT 1 FROM unnest(ARRAY['"AuthIdentity"', '"AuthChallenge"', '"AuthMailCapture"',
          '"OrgInvitation"', '"OrgMembership"', '"OrgTenant"', '"AuthMailDelivery"', 'auth_mail_delivery_source']) AS protected(name)
        WHERE has_any_column_privilege(session_user, protected.name, 'SELECT,INSERT,UPDATE,REFERENCES')
          OR has_table_privilege(session_user, protected.name, 'DELETE,TRUNCATE,TRIGGER')
      ) AS allowed
    FROM pg_roles r WHERE r.rolname = session_user`;
  if (!login?.allowed) throw new Error('Identity mail requires a dedicated function-only database login');

  await tx.$executeRaw`SET LOCAL ROLE erp_platform_auth_mail`;
  const [role] = await tx.$queryRaw<{ allowed: boolean }[]>`
    SELECT has_function_privilege(current_user, 'auth_mail_claim()', 'EXECUTE')
      AND has_function_privilege(current_user, 'auth_mail_settle(uuid,uuid,text)', 'EXECUTE') AS allowed`;
  if (!role?.allowed) throw new Error('Identity mail delivery functions are unavailable');
}

export async function claimAuthMail(database: PrismaClient) {
  return database.$transaction(async (tx) => {
    await tx.$executeRaw`SET LOCAL ROLE erp_platform_auth_mail`;
    const [claim] = await tx.$queryRaw<Array<AuthMailClaim & { budgetMilliseconds: number }>>`
      SELECT mail.*, (1000 * extract(epoch FROM (mail."leaseUntil" - clock_timestamp())))::double precision AS "budgetMilliseconds"
      FROM auth_mail_claim() AS mail`;
    return claim;
  });
}

export async function settleAuthMail(
  database: PrismaClient,
  claim: Pick<AuthMailClaim, 'id' | 'leaseToken'>,
  outcome: AuthMailOutcome,
) {
  return database.$transaction(async (tx) => {
    await tx.$executeRaw`SET LOCAL ROLE erp_platform_auth_mail`;
    const [result] = await tx.$queryRaw<{ settled: boolean }[]>`
      SELECT auth_mail_settle(${claim.id}::uuid, ${claim.leaseToken}::uuid, ${outcome}) AS settled`;
    return result?.settled === true;
  });
}
