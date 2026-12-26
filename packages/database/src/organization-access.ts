import type { Prisma, PrismaClient } from '@prisma/client';
import { OrganizationError, organizationTransaction } from './organizations.js';
import { organizationPermissions, type OrganizationPermission } from './organization-permissions.js';

export type GrantScope = { roleId: string; companyId: string | null; branchId: string | null };

const roleFields = { id: true, name: true, nameArabic: true, code: true, permissions: true } satisfies Prisma.OrgRoleSelect;
const invitationFields = {
  id: true, email: true, roleId: true, companyId: true, branchId: true,
  expiresAt: true, acceptedAt: true, revokedAt: true, createdAt: true,
} satisfies Prisma.OrgInvitationSelect;

async function ownerBoundary(tx: Prisma.TransactionClient, tenantId: string) {
  await tx.$queryRaw`SELECT set_config('erp.tenant_id', ${tenantId}, true)`;
  const [row] = await tx.$queryRaw<{ owner: boolean }[]>`SELECT org_is_owner(${tenantId}::uuid) AS owner`;
  if (!row?.owner) throw new OrganizationError('unavailable');
}

async function validateGrant(tx: Prisma.TransactionClient, tenantId: string, scope: GrantScope) {
  const { roleId, companyId, branchId } = scope;
  const role = await tx.orgRole.findUnique({ where: { tenantId_id: { tenantId, id: roleId } }, select: { id: true } });
  if (!role || (branchId && !companyId)) throw new OrganizationError('unavailable');
  if (!companyId) return;
  const company = await tx.orgCompany.findUnique({
    where: { tenantId_id: { tenantId, id: companyId } }, select: { id: true },
  });
  if (!company) throw new OrganizationError('unavailable');
  await tx.$queryRaw`SELECT set_config('erp.company_id', ${companyId}, true)`;
  if (branchId) {
    const branch = await tx.orgBranch.findUnique({
      where: { tenantId_companyId_id: { tenantId, companyId, id: branchId } }, select: { id: true },
    });
    if (!branch) throw new OrganizationError('unavailable');
  }
}

function audit(tx: Prisma.TransactionClient, tenantId: string, actorId: string, action: string, subjectId: string) {
  return tx.orgAccessAudit.createMany({ data: { tenantId, actorId, action, subjectId } });
}

function assignGrant(tx: Prisma.TransactionClient, tenantId: string, actorId: string, scope: GrantScope) {
  const scopeKey = scope.branchId ?? scope.companyId ?? 'tenant';
  return tx.orgGrant.upsert({
    where: { tenantId_actorId_roleId_scopeKey: { tenantId, actorId, roleId: scope.roleId, scopeKey } },
    create: { tenantId, actorId, ...scope, scopeKey },
    update: { revokedAt: null },
    select: { id: true },
  });
}

export function organizationAccess(database: PrismaClient, actorId: string, tenantId: string) {
  const asOwner = <T>(task: (tx: Prisma.TransactionClient) => Promise<T>) => organizationTransaction(database, actorId, async (tx) => {
    await ownerBoundary(tx, tenantId);
    return task(tx);
  });

  return {
    team() {
      return asOwner(async (tx) => {
        const [roles, members, invitations, events] = await Promise.all([
          tx.orgRole.findMany({ where: { tenantId }, select: roleFields, orderBy: { name: 'asc' } }),
          tx.orgMembership.findMany({
            where: { tenantId },
            select: {
              actorId: true, email: true, owner: true, revokedAt: true,
              grants: { where: { revokedAt: null }, select: { id: true, roleId: true, companyId: true, branchId: true } },
            },
            orderBy: { email: 'asc' },
          }),
          tx.orgInvitation.findMany({ where: { tenantId }, select: invitationFields, orderBy: { createdAt: 'desc' }, take: 100 }),
          tx.orgAccessAudit.findMany({ where: { tenantId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 100 }),
        ]);
        return { actorId, permissions: organizationPermissions, roles, members, invitations, events };
      });
    },

    role(data: { name: string; permissions: OrganizationPermission[]; nameArabic?: string }, roleId?: string) {
      return asOwner(async (tx) => {
        const role = roleId
          ? await tx.orgRole.update({ where: { tenantId_id: { tenantId, id: roleId } }, data, select: roleFields })
          : await tx.orgRole.create({ data: { tenantId, code: 'custom-' + crypto.randomUUID().slice(0, 20), ...data }, select: roleFields });
        await audit(tx, tenantId, actorId, roleId ? 'role.updated' : 'role.created', role.id);
        return role;
      });
    },

    invite(data: GrantScope & { email: string; hash: string; capture: string }) {
      return asOwner(async (tx) => {
        await validateGrant(tx, tenantId, data);
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${tenantId + '/' + data.email}, 4))::text`;
        const existing = await tx.orgMembership.findFirst({ where: { tenantId, email: data.email, revokedAt: null } });
        if (existing) throw new OrganizationError('conflict');
        await tx.orgInvitation.updateMany({
          where: { tenantId, email: data.email, acceptedAt: null, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        const invitation = await tx.orgInvitation.create({
          data: { ...data, tenantId, inviterId: actorId, expiresAt: new Date(Date.now() + 48 * 3_600_000) },
          select: invitationFields,
        });
        await audit(tx, tenantId, actorId, 'invitation.created', invitation.id);
        return invitation;
      });
    },

    cancelInvitation(invitationId: string) {
      return asOwner(async (tx) => {
        const result = await tx.orgInvitation.updateMany({
          where: { tenantId, id: invitationId, acceptedAt: null, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        if (result.count !== 1) throw new OrganizationError('unavailable');
        await audit(tx, tenantId, actorId, 'invitation.revoked', invitationId);
      });
    },

    grant(member: string, scope: GrantScope) {
      return asOwner(async (tx) => {
        const membership = await tx.orgMembership.findFirst({ where: { tenantId, actorId: member, revokedAt: null } });
        if (!membership || membership.owner) throw new OrganizationError('unavailable');
        await validateGrant(tx, tenantId, scope);
        const grant = await assignGrant(tx, tenantId, member, scope);
        await audit(tx, tenantId, actorId, 'grant.assigned', grant.id);
        return grant;
      });
    },

    revokeGrant(grantId: string) {
      return asOwner(async (tx) => {
        const change = await tx.orgGrant.updateMany({
          where: { tenantId, id: grantId, revokedAt: null }, data: { revokedAt: new Date() },
        });
        if (change.count !== 1) throw new OrganizationError('unavailable');
        await audit(tx, tenantId, actorId, 'grant.revoked', grantId);
      });
    },

    revokeMember(member: string) {
      return asOwner(async (tx) => {
        if (actorId === member) throw new OrganizationError('conflict');
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${tenantId}, 4))::text`;
        const now = new Date();
        const change = await tx.orgMembership.updateMany({
          where: { tenantId, actorId: member, revokedAt: null }, data: { revokedAt: now, owner: false },
        });
        if (change.count !== 1) throw new OrganizationError('unavailable');
        await tx.orgGrant.updateMany({
          where: { tenantId, actorId: member, revokedAt: null }, data: { revokedAt: now },
        });
        await audit(tx, tenantId, actorId, 'membership.revoked', member);
      });
    },

    grantOwnership(member: string) {
      return asOwner(async (tx) => {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${tenantId}, 4))::text`;
        const change = await tx.orgMembership.updateMany({
          where: { tenantId, actorId: member, revokedAt: null, owner: false }, data: { owner: true },
        });
        if (change.count !== 1) throw new OrganizationError('unavailable');
        await audit(tx, tenantId, actorId, 'membership.owner-granted', member);
      });
    },
  };
}

export async function acceptOrganizationInvitation(
  database: PrismaClient,
  hash: string,
  signedInActor: string | undefined,
  getPasswordHash: () => Promise<string | undefined>,
) {
  return database.$transaction(async (tx) => {
    await tx.$executeRaw`SET LOCAL ROLE erp_platform_organization`;
    const [invite] = await tx.$queryRaw<Array<GrantScope & { id: string; tenantId: string; email: string }>>`
      SELECT * FROM org_invite_candidate(${hash})`;
    if (!invite) throw new OrganizationError('unavailable');
    await tx.$executeRaw`SET LOCAL ROLE NONE`;

    const existing = await tx.authIdentity.findUnique({ where: { realm_email: { realm: 'company', email: invite.email } } });
    if (existing && (existing.id !== signedInActor || !existing.verifiedAt)) throw new OrganizationError('conflict');
    if (!existing && signedInActor) throw new OrganizationError('conflict');
    const passwordHash = existing ? undefined : await getPasswordHash();
    if (!existing && !passwordHash) throw new OrganizationError('unavailable');

    const identity = existing ?? await tx.authIdentity.create({
      data: { realm: 'company', email: invite.email, passwordHash: passwordHash!, verifiedAt: new Date() },
      select: { id: true, email: true },
    });
    const { tenantId, roleId, companyId, branchId } = invite;
    await tx.$executeRaw`SET LOCAL ROLE erp_platform_organization`;
    await tx.$queryRaw`SELECT set_config('erp.actor_id', ${identity.id}, true), set_config('erp.tenant_id', ${tenantId}, true),
      set_config('erp.company_id', ${companyId ?? ''}, true), set_config('erp.invite_id', ${invite.id}, true)`;
    const [allowed] = await tx.$queryRaw<{ allowed: boolean }[]>`
      SELECT org_invite_authorizes(${tenantId}::uuid, ${identity.email}, ${roleId}::uuid, ${companyId}::uuid, ${branchId}::uuid) AS allowed
    `;
    if (!allowed?.allowed) throw new OrganizationError('unavailable');
    await tx.orgMembership.upsert({
      where: { tenantId_actorId: { tenantId, actorId: identity.id } },
      create: { tenantId, actorId: identity.id, email: identity.email },
      update: { revokedAt: null },
    });
    await assignGrant(tx, tenantId, identity.id, { roleId, companyId, branchId });
    await audit(tx, tenantId, identity.id, 'invitation.accepted', invite.id);
    const [completed] = await tx.$queryRaw<{ accepted: boolean }[]>`SELECT org_invite_finish() AS accepted`;
    if (!completed?.accepted) throw new OrganizationError('unavailable');
    return { requiresSignIn: !existing };
  });
}
