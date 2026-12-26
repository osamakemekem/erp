import type { Prisma, PrismaClient, PlatformSupportStatus, PlatformTenantStatus } from '@prisma/client';

const tenantFields = { id: true, name: true, platformStatus: true, planId: true, createdAt: true } satisfies Prisma.OrgTenantSelect;
const supportFields = {
  id: true, tenantId: true, title: true, notes: true, status: true, createdAt: true, updatedAt: true,
  customerMessage: true, customerCompanyId: true,
} satisfies Prisma.PlatformSupportCaseSelect;
const transitions: Record<PlatformSupportStatus, readonly PlatformSupportStatus[]> = {
  open: ['in_progress', 'closed'], in_progress: ['resolved', 'closed'], resolved: ['open', 'closed'], closed: [],
};

export class PlatformPolicyError extends Error {
  constructor(readonly code: 'unavailable' | 'conflict') { super(code); }
}

type Plan = { code: string; name: string; nameArabic?: string; companyLimit: number; branchLimit: number; memberLimit: number; active: boolean };
type Feature = { code: string; name: string; nameArabic?: string; active: boolean };

export async function platformTransaction<T>(
  database: PrismaClient,
  operation: (tx: Prisma.TransactionClient) => Promise<T>,
) {
  return database.$transaction(async (tx) => {
    await tx.$executeRaw`SET LOCAL ROLE erp_platform_operator`;
    return operation(tx);
  });
}

export function platformStore(database: PrismaClient, actorId: string) {
  const run = <T>(operation: (tx: Prisma.TransactionClient) => Promise<T>) => platformTransaction(database, operation);
  const audit = (tx: Prisma.TransactionClient, action: string, subject: string, metadata: Prisma.InputJsonObject) =>
    tx.platformAudit.createMany({ data: { actorId, action, subject, metadata } });

  async function tenant(tx: Prisma.TransactionClient, id: string) {
    const record = await tx.orgTenant.findUnique({ where: { id }, select: tenantFields });
    if (!record) throw new PlatformPolicyError('unavailable');
    return record;
  }

  return {
    dashboard(q: string, page: number) {
      return run(async (tx) => {
        const match = q ? { name: { contains: q, mode: 'insensitive' as const } } : {};
        const pageSize = 30;
        const [tenants, filtered, active, suspended, plans, features, tickets, events, config] = await Promise.all([
          tx.orgTenant.findMany({ where: match, take: pageSize, skip: (page - 1) * pageSize,
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: tenantFields }),
          tx.orgTenant.count({ where: match }),
          tx.orgTenant.count({ where: { platformStatus: 'active' } }),
          tx.orgTenant.count({ where: { platformStatus: 'suspended' } }),
          tx.platformPlan.findMany({ orderBy: { name: 'asc' } }),
          tx.platformFeature.findMany({ orderBy: { name: 'asc' } }),
          tx.platformSupportCase.findMany({ select: supportFields, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 100 }),
          tx.platformAudit.findMany({ orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 100 }),
          tx.platformConfig.findUniqueOrThrow({ where: { id: 1 }, select: { onboardingEnabled: true } }),
        ]);
        const ids = tenants.map(({ id }) => id);
        const [companies, branches, members, entitlements] = await Promise.all([
          tx.orgCompany.groupBy({ by: ['tenantId'], where: { tenantId: { in: ids } }, _count: { id: true } }),
          tx.orgBranch.groupBy({ by: ['tenantId'], where: { tenantId: { in: ids } }, _count: { id: true } }),
          tx.orgMembership.groupBy({ by: ['tenantId'], where: { tenantId: { in: ids }, revokedAt: null }, _count: { actorId: true } }),
          tx.platformTenantFeature.findMany({ where: { tenantId: { in: ids } }, select: { tenantId: true, featureCode: true, enabled: true } }),
        ]);
        return {
          tenants: tenants.map((item) => ({
            ...item,
            usage: {
              companies: companies.find(({ tenantId }) => item.id === tenantId)?._count.id ?? 0,
              branches: branches.find(({ tenantId }) => item.id === tenantId)?._count.id ?? 0,
              members: members.find(({ tenantId }) => item.id === tenantId)?._count.actorId ?? 0,
            },
            entitlements: entitlements.filter(({ tenantId }) => tenantId === item.id).map(({ featureCode, enabled }) => ({ featureCode, enabled })),
          })),
          page, pageSize, filtered, active, suspended, plans, features, tickets, events,
          onboardingEnabled: config.onboardingEnabled,
        };
      });
    },

    status(id: string, status: PlatformTenantStatus) {
      return run(async (tx) => {
        const existing = await tenant(tx, id);
        if (existing.platformStatus === status) return existing;
        const change = await tx.orgTenant.updateMany({
          where: { id, platformStatus: existing.platformStatus }, data: { platformStatus: status },
        });
        if (change.count !== 1) throw new PlatformPolicyError('conflict');
        await audit(tx, 'tenant.status', id, { previous: existing.platformStatus, status });
        return { ...existing, platformStatus: status };
      });
    },

    onboarding(enabled: boolean) {
      return run(async (tx) => {
        const settings = await tx.platformConfig.update({ where: { id: 1 }, data: { onboardingEnabled: enabled } });
        await audit(tx, 'onboarding.updated', 'onboarding', { enabled });
        return { enabled: settings.onboardingEnabled };
      });
    },

    plan(value: Plan) {
      return run(async (tx) => {
        const plan = await tx.platformPlan.upsert({
          where: { code: value.code }, create: value, update: value,
        });
        await audit(tx, 'plan.saved', plan.id, { code: plan.code, active: plan.active });
        return plan;
      });
    },

    assignPlan(id: string, planId: string | null) {
      return run(async (tx) => {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${id}, 9))::text`;
        const existing = await tenant(tx, id);
        if (existing.planId !== planId && await tx.platformSubscription.findUnique({ where: { tenantId: id },select: { id: true } })) {
          throw new PlatformPolicyError('conflict');
        }
        if (planId) {
          const plan = await tx.platformPlan.findFirst({ where: { id: planId, active: true } });
          if (!plan) throw new PlatformPolicyError('unavailable');
        }
        await tx.orgTenant.update({ where: { id }, data: { planId }, select: tenantFields });
        await audit(tx, 'tenant.plan', id, { previous: existing.planId, planId });
        return { planId };
      });
    },

    feature(value: Feature) {
      return run(async (tx) => {
        const feature = await tx.platformFeature.upsert({ where: { code: value.code }, create: value, update: value });
        await audit(tx, 'feature.saved', feature.code, { active: feature.active });
        return feature;
      });
    },

    entitlement(id: string, featureCode: string, enabled: boolean) {
      return run(async (tx) => {
        await tenant(tx, id);
        const feature = await tx.platformFeature.findUnique({ where: { code: featureCode }, select: { active: true } });
        if (!feature || (enabled && !feature.active)) throw new PlatformPolicyError('unavailable');
        const result = await tx.platformTenantFeature.upsert({
          where: { tenantId_featureCode: { tenantId: id, featureCode } },
          create: { tenantId: id, featureCode, enabled }, update: { enabled },
        });
        await audit(tx, 'tenant.entitlement', id, { featureCode, enabled });
        return result;
      });
    },

    openSupport(id: string, title: string, notes: string) {
      return run(async (tx) => {
        await tenant(tx, id);
        const support = await tx.platformSupportCase.create({
          data: { tenantId: id, openedById: actorId, title, notes }, select: supportFields,
        });
        await audit(tx, 'support.opened', support.id, { tenantId: id });
        return support;
      });
    },

    moveSupport(id: string, status: PlatformSupportStatus) {
      return run(async (tx) => {
        const ticket = await tx.platformSupportCase.findUnique({ where: { id }, select: supportFields });
        if (!ticket) throw new PlatformPolicyError('unavailable');
        if (!transitions[ticket.status].includes(status)) throw new PlatformPolicyError('conflict');
        const change = await tx.platformSupportCase.updateMany({ where: { id, status: ticket.status }, data: { status } });
        if (change.count !== 1) throw new PlatformPolicyError('conflict');
        await audit(tx, 'support.status', id, { previous: ticket.status, status });
        return { status };
      });
    },
  };
}
