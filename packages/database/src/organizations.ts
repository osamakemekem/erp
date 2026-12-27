import { createHash, randomUUID } from 'node:crypto';
import type { Prisma, PrismaClient } from '@prisma/client';
import { organizationPermission, seedOrganizationRoles, type OrganizationPermission } from './organization-permissions.js';

type AddressDetails = {
  addressStreet?: string | null;
  addressDistrict?: string | null;
  addressCity?: string | null;
  addressBuilding?: string | null;
  addressPostalCode?: string | null;
  addressAdditionalNumber?: string | null;
};

export type CompanySettings = AddressDetails & {
  name: string;
  code: string;
  baseCurrency: string;
  timeZone: string;
  fiscalStartMonth: number;
  commercialRegistration?: string | null;
  taxRegistration?: string | null;
};
export type BranchDetails = AddressDetails & { name: string; code: string };
export type CompanyScope = { tenantId: string; companyId: string };
export type WorkspaceScope = CompanyScope & { branchId: string | null };
export type Onboarding = {
  idempotencyKey: string;
  tenantName: string;
  company: CompanySettings;
  branch: BranchDetails;
  priceId?: string;
};

export class OrganizationError extends Error {
  constructor(readonly code: 'unavailable' | 'conflict') {
    super(code);
  }
}

const addressFields = {
  addressStreet: true,
  addressDistrict: true,
  addressCity: true,
  addressBuilding: true,
  addressPostalCode: true,
  addressAdditionalNumber: true,
} as const;

const companyFields = {
  ...addressFields,
  id: true, tenantId: true, name: true, code: true,
  baseCurrency: true, timeZone: true, fiscalStartMonth: true,
  commercialRegistration: true, taxRegistration: true,
} satisfies Prisma.OrgCompanySelect;
const branchFields = { ...addressFields, id: true, companyId: true, name: true, code: true } satisfies Prisma.OrgBranchSelect;

export async function organizationTransaction<T>(
  database: PrismaClient,
  actorId: string,
  operation: (tx: Prisma.TransactionClient) => Promise<T>,
  options?: { timeout: number },
) {
  return database.$transaction(async (tx) => {
    await tx.$executeRaw`SET LOCAL ROLE erp_platform_organization`;
    await tx.$queryRaw`SELECT set_config('erp.actor_id', ${actorId}, true),
      set_config('erp.tenant_id', '', true), set_config('erp.company_id', '', true),
      set_config('erp.bootstrap_id', '', true), set_config('erp.invite_id', '', true)`;
    return operation(tx);
  }, options);
}

async function setScope(tx: Prisma.TransactionClient, tenantId: string, companyId = '') {
  await tx.$queryRaw`SELECT set_config('erp.tenant_id', ${tenantId}, true),
    set_config('erp.company_id', ${companyId}, true)`;
}

async function requirePermission(
  tx: Prisma.TransactionClient, tenantId: string, permission: OrganizationPermission,
  companyId: string | null = null, branchId: string | null = null,
) {
  if (!await organizationPermission(tx, tenantId, permission, companyId, branchId)) {
    throw new OrganizationError('unavailable');
  }
}

async function companyBoundary(tx: Prisma.TransactionClient, scope: CompanyScope) {
  const { tenantId, companyId } = scope;
  const company = await tx.orgCompany.findUnique({ where: { tenantId_id: { tenantId, id: companyId } }, select: companyFields });
  if (!company) throw new OrganizationError('unavailable');
  await setScope(tx, tenantId, companyId);
  return company;
}

async function contextBoundary(tx: Prisma.TransactionClient, scope: WorkspaceScope) {
  const company = await companyBoundary(tx, scope);
  const { tenantId, companyId, branchId } = scope;
  if (branchId) {
    const branch = await tx.orgBranch.findUnique({ where: { tenantId_companyId_id: { tenantId, companyId, id: branchId } } });
    if (!branch) throw new OrganizationError('unavailable');
  }
  return company;
}

async function saveSelection(tx: Prisma.TransactionClient, actorId: string, scope: WorkspaceScope) {
  await tx.orgSelection.upsert({
    where: { actorId },
    create: { actorId, ...scope },
    update: scope,
  });
}

export function organizationStore(database: PrismaClient, actorId: string) {
  const run = <T>(operation: (tx: Prisma.TransactionClient) => Promise<T>) =>
    organizationTransaction(database, actorId, operation);

  async function snapshot(tx: Prisma.TransactionClient, scope: CompanyScope) {
    const company = await companyBoundary(tx, scope);
    const branches = await tx.orgBranch.findMany({
      where: scope, select: branchFields, orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
    return { company, branches };
  }

  return {
    onboardingCheckpoints({ tenantId, companyId }: CompanyScope) {
      return run(async (tx) => {
        const [row] = await tx.$queryRaw<{ checkpoints: unknown[] | null }[]>`
          SELECT company_onboarding_checkpoints(${tenantId}::uuid,${companyId}::uuid) AS checkpoints`;
        if (!row?.checkpoints) throw new OrganizationError('unavailable');
        return row.checkpoints;
      });
    },
    reviewOnboarding({ tenantId, companyId }: CompanyScope, code: string, reviewed: boolean, reference: string | null) {
      return run(async (tx) => {
        const [row] = await tx.$queryRaw<{ checkpoints: unknown[] | null }[]>`
          SELECT company_onboarding_review(${tenantId}::uuid,${companyId}::uuid,${code},${reviewed},${reference}) AS checkpoints`;
        if (!row?.checkpoints) throw new OrganizationError('unavailable');
        return row.checkpoints;
      });
    },
    supportCases({ tenantId, companyId }: CompanyScope, page: number) {
      return run(async (tx) => {
        const [row] = await tx.$queryRaw<{ cases: { rows: unknown[]; total: number } | null }[]>`
          SELECT customer_support_cases(${tenantId}::uuid,${companyId}::uuid,${page}::integer) AS cases`;
        if (!row?.cases) throw new OrganizationError('unavailable');
        return { ...row.cases, page, pageSize: 30 };
      });
    },
    openSupport({ tenantId, companyId }: CompanyScope, { idempotencyKey, title, message }: {
      idempotencyKey: string; title: string; message: string;
    }) {
      return run(async (tx) => {
        const [row] = await tx.$queryRaw<{ result: { id?: string; conflict?: boolean } | null }[]>`
          SELECT customer_support_open(${tenantId}::uuid,${companyId}::uuid,${idempotencyKey}::uuid,${title},${message}) AS result`;
        if (row?.result?.conflict) throw new OrganizationError('conflict');
        if (!row?.result?.id) throw new OrganizationError('unavailable');
        return row.result;
      });
    },
    workspace() {
      return run(async (tx) => {
        const tenants = await tx.orgTenant.findMany({
          where: { memberships: { some: { actorId, revokedAt: null } } },
          select: { id: true, name: true, companies: { select: companyFields, orderBy: [{ name: 'asc' }, { id: 'asc' }] } },
          orderBy: [{ name: 'asc' }, { id: 'asc' }],
        });
        const selection = await tx.orgSelection.findUnique({
          where: { actorId }, select: { tenantId: true, companyId: true, branchId: true },
        });
        const [registration] = await tx.$queryRaw<{ planRequired: boolean }[]>`SELECT billing_registration_requires_plan() AS "planRequired"`;
        const planRequired = registration?.planRequired === true;
        const empty = { tenants, selection: null, branches: [], capabilities: null, entitlements: [],planRequired };
        if (!selection) return empty;
        try {
          await contextBoundary(tx, selection);
        } catch (error) {
          if (error instanceof OrganizationError) return empty;
          throw error;
        }
        const branches = await tx.orgBranch.findMany({
          where: { tenantId: selection.tenantId, companyId: selection.companyId },
          select: branchFields, orderBy: [{ name: 'asc' }, { id: 'asc' }],
        });
        const { tenantId, companyId } = selection;
        const [addCompany, manageCompany, addBranch, exportCompany, member, branchAccess, features, accounting, contacts, catalog, inventory, purchases, sales, treasury, pos, crm, commerce, fixedAssets, hr, projects, manufacturing, paymentGateways, analytics, modules] = await Promise.all([
          organizationPermission(tx, tenantId, 'company.manage'),
          organizationPermission(tx, tenantId, 'company.manage', companyId),
          organizationPermission(tx, tenantId, 'branch.manage', companyId),
          organizationPermission(tx, tenantId, 'organization.export', companyId),
          tx.orgMembership.findUnique({ where: { tenantId_actorId: { tenantId, actorId } }, select: { owner: true, revokedAt: true } }),
          tx.$queryRaw<{ id: string; canEdit: boolean }[]>`SELECT "id",
            org_can("tenantId", 'branch.manage', "companyId", "id", false) AS "canEdit"
            FROM "OrgBranch" WHERE "tenantId" = ${tenantId}::uuid AND "companyId" = ${companyId}::uuid`,
          tx.$queryRaw<{ feature_code: string }[]>`SELECT feature_code FROM org_effective_features(${tenantId}::uuid)`,
          organizationPermission(tx, tenantId, 'accounting.view', companyId),
          organizationPermission(tx, tenantId, 'contacts.view', companyId),
          organizationPermission(tx, tenantId, 'catalog.view', companyId),
          organizationPermission(tx, tenantId, 'inventory.view', companyId),
          organizationPermission(tx, tenantId, 'purchases.view', companyId),
          organizationPermission(tx, tenantId, 'sales.view', companyId),
          organizationPermission(tx, tenantId, 'payments.view', companyId, null, true),
          organizationPermission(tx, tenantId, 'pos.view', companyId, null, true),
          organizationPermission(tx, tenantId, 'crm.view', companyId, null, true),
          organizationPermission(tx, tenantId, 'commerce.view', companyId, null, true),
          organizationPermission(tx, tenantId, 'fixed-assets.view', companyId, null, true),
          organizationPermission(tx, tenantId, 'hr.view', companyId, null, true),
          organizationPermission(tx, tenantId, 'projects.view', companyId, null, true),
          organizationPermission(tx, tenantId, 'manufacturing.view', companyId, null, true),
          organizationPermission(tx, tenantId, 'payments.view', companyId, null, false),
          organizationPermission(tx, tenantId, 'analytics.view', companyId, null, true),
          tx.$queryRaw<{ accounting: boolean; contacts: boolean; catalog: boolean; inventory: boolean; purchases: boolean; sales: boolean; treasury: boolean; pos: boolean; crm: boolean; commerce: boolean; fixedAssets: boolean; hr: boolean; projects: boolean; manufacturing: boolean; analytics: boolean }[]>`SELECT
            org_feature_permitted(${tenantId}::uuid, 'accounting') AS accounting,
            org_feature_permitted(${tenantId}::uuid, 'contacts') AS contacts,
            org_feature_permitted(${tenantId}::uuid, 'catalog') AS catalog,
            org_feature_permitted(${tenantId}::uuid, 'inventory') AS inventory,
            org_feature_permitted(${tenantId}::uuid, 'purchases') AS purchases,
            org_feature_permitted(${tenantId}::uuid, 'sales') AS sales,
            org_feature_permitted(${tenantId}::uuid, 'payments') AS treasury,
            org_feature_permitted(${tenantId}::uuid, 'pos') AS pos,
            org_feature_permitted(${tenantId}::uuid, 'crm') AS crm,
            org_feature_permitted(${tenantId}::uuid, 'commerce') AS commerce,
            org_feature_permitted(${tenantId}::uuid, 'fixed-assets') AS "fixedAssets",
            org_feature_permitted(${tenantId}::uuid, 'hr') AS hr,
            org_feature_permitted(${tenantId}::uuid, 'projects') AS projects,
            org_feature_permitted(${tenantId}::uuid, 'manufacturing') AS manufacturing,
            org_analytics_permitted(${tenantId}::uuid) AS analytics`,
        ]);
        const editable = new Set(branchAccess.filter(({ canEdit }) => canEdit).map(({ id }) => id));
        return { tenants, selection,planRequired,entitlements: features.map(({ feature_code }) => feature_code),
          branches: branches.map((branch) => ({ ...branch, canEdit: editable.has(branch.id) })), capabilities: {
          addCompany, manageCompany, addBranch, exportCompany, manageTeam: Boolean(member?.owner && !member.revokedAt),
          accounting: accounting && Boolean(modules[0]?.accounting),
          contacts: contacts && Boolean(modules[0]?.contacts),
          catalog: catalog && Boolean(modules[0]?.catalog),
          inventory: inventory && Boolean(modules[0]?.inventory),
          purchases: purchases && Boolean(modules[0]?.purchases),
          sales: sales && Boolean(modules[0]?.sales),
          treasury: treasury && Boolean(modules[0]?.treasury && modules[0]?.accounting),
          pos: pos && Boolean(modules[0]?.pos),
          crm: crm && Boolean(modules[0]?.crm),
          commerce: commerce && Boolean(modules[0]?.commerce),
          fixedAssets: fixedAssets && Boolean(modules[0]?.fixedAssets),
          hr: hr && Boolean(modules[0]?.hr),
          projects: projects && Boolean(modules[0]?.projects),
          manufacturing: manufacturing && Boolean(modules[0]?.manufacturing),
          paymentGateways: paymentGateways && Boolean(modules[0]?.treasury && modules[0]?.accounting),
          analytics: analytics && Boolean(modules[0]?.analytics),
        } };
      });
    },

    onboard(input: Onboarding, email: string) {
      return run(async (tx) => {
        const { idempotencyKey, tenantName, company, branch, priceId } = input;
        const fingerprint = createHash('sha256').update(JSON.stringify([tenantName, company, branch, ...(priceId ? [priceId] : [])])).digest('hex');
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${actorId}, 0))::text`;
        const [existing] = await tx.$queryRaw<{ id: string; fingerprint: string }[]>`
          SELECT * FROM billing_find_registration(${idempotencyKey}::uuid)`;
        if (existing) {
          if (existing.fingerprint !== fingerprint) throw new OrganizationError('conflict');
          return { tenantId: existing.id, created: false };
        }
        if (!priceId) {
          const [registration] = await tx.$queryRaw<{ required: boolean }[]>`SELECT billing_registration_requires_plan() AS required`;
          if (registration?.required) throw new OrganizationError('conflict');
        }
        const tenantId = randomUUID();
        await tx.$queryRaw`SELECT set_config('erp.bootstrap_id', ${tenantId}, true)`;
        await tx.orgTenant.create({ data: { id: tenantId, name: tenantName, founderId: actorId, onboardingKey: idempotencyKey, fingerprint } });
        await tx.orgMembership.create({ data: { tenantId, actorId, email, owner: true } });
        await setScope(tx, tenantId);
        await seedOrganizationRoles(tx, tenantId);
        const firstCompany = await tx.orgCompany.create({ data: { ...company, tenantId }, select: { id: true } });
        await setScope(tx, tenantId, firstCompany.id);
        const firstBranch = await tx.orgBranch.create({
          data: { ...branch, tenantId, companyId: firstCompany.id }, select: { id: true },
        });
        await saveSelection(tx, actorId, { tenantId, companyId: firstCompany.id, branchId: firstBranch.id });
        if (priceId) {
          const [subscription] = await tx.$queryRaw<{ id: string | null }[]>`SELECT billing_start_subscription(${tenantId}::uuid,${priceId}::uuid) AS id`;
          if (!subscription?.id) throw new OrganizationError('unavailable');
        }
        return { tenantId, created: true };
      });
    },

    select(scope: WorkspaceScope) {
      return run(async (tx) => {
        await contextBoundary(tx, scope);
        await saveSelection(tx, actorId, scope);
        return scope;
      });
    },

    company(scope: CompanyScope) {
      return run((tx) => snapshot(tx, scope));
    },

    exportCompany(scope: CompanyScope) {
      return run(async (tx) => {
        await requirePermission(tx, scope.tenantId, 'organization.export', scope.companyId);
        return snapshot(tx, scope);
      });
    },

    addCompany(tenantId: string, settings: CompanySettings) {
      return run(async (tx) => {
        await requirePermission(tx, tenantId, 'company.manage');
        await setScope(tx, tenantId);
        return tx.orgCompany.create({ data: { ...settings, tenantId }, select: companyFields });
      });
    },

    updateCompany(scope: CompanyScope, settings: CompanySettings) {
      return run(async (tx) => {
        await requirePermission(tx, scope.tenantId, 'company.manage', scope.companyId);
        await companyBoundary(tx, scope);
        return tx.orgCompany.update({
          where: { tenantId_id: { tenantId: scope.tenantId, id: scope.companyId } },
          data: settings, select: companyFields,
        });
      });
    },

    addBranch(scope: CompanyScope, branch: BranchDetails) {
      return run(async (tx) => {
        await requirePermission(tx, scope.tenantId, 'branch.manage', scope.companyId);
        await companyBoundary(tx, scope);
        return tx.orgBranch.create({ data: { ...scope, ...branch }, select: branchFields });
      });
    },

    updateBranch(scope: CompanyScope, branchId: string, branch: BranchDetails) {
      return run(async (tx) => {
        await requirePermission(tx, scope.tenantId, 'branch.manage', scope.companyId, branchId);
        await contextBoundary(tx, { ...scope, branchId });
        return tx.orgBranch.update({
          where: { tenantId_companyId_id: { ...scope, id: branchId } }, data: branch, select: branchFields,
        });
      });
    },
  };
}
