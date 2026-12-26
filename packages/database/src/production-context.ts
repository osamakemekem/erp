import { createHash } from 'node:crypto';
import type { Prisma, PrismaClient } from '@prisma/client';
import { OrganizationError, organizationTransaction, type CompanyScope } from './organizations.js';

export type ProductionAction = 'view' | 'admin' | 'plan' | 'operate';
export const productionOptions = { id: true, code: true, name: true } as const;
export const productionDate = (value: string) => new Date(value + 'T00:00:00Z');
export const productionFingerprint = (value: object) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const productionConflict = () => new OrganizationError('conflict');
export const productionUnavailable = () => new OrganizationError('unavailable');
export const productionToday = (timeZone: string) => new Intl.DateTimeFormat('en-CA', {
  timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date());

export function productionContext(database: PrismaClient, actorId: string, scope: CompanyScope) {
  const { tenantId, companyId } = scope;
  const key = (id: string) => ({ tenantId_companyId_id: { ...scope, id } });
  const replay = (idempotencyKey: string) => ({ tenantId_companyId_idempotencyKey: { ...scope, idempotencyKey } });
  const company = (tx: Prisma.TransactionClient) => tx.orgCompany.findUniqueOrThrow({
    where: { tenantId_id: { tenantId, id: companyId } }, select: { timeZone: true, baseCurrency: true },
  });
  const order = (tx: Prisma.TransactionClient, id: string) => tx.productionOrder.findUniqueOrThrow({ where: key(id),
    include: { profile: true, bom: { include: { lines: true } } },
  });
  async function requireGrant(tx: Prisma.TransactionClient, branchId: string | null, action: ProductionAction, discover = false) {
    const [row] = await tx.$queryRaw<{ allowed: boolean }[]>`SELECT production_scope(
      ${tenantId}::uuid,${companyId}::uuid,${branchId}::uuid,${action},${discover}) AS allowed`;
    if (!row?.allowed) throw productionUnavailable();
  }
  function run<T>(work: (tx: Prisma.TransactionClient) => Promise<T>, mutate = false) {
    return organizationTransaction(database, actorId, async (tx) => {
      await tx.$queryRaw`SELECT set_config('erp.tenant_id',${tenantId},true),set_config('erp.company_id',${companyId},true)`;
      await requireGrant(tx, null, 'view', true);
      if (mutate) await tx.$queryRaw`SELECT ledger_lock(${companyId}::uuid)::text`;
      return work(tx);
    });
  }
  return { run, key, replay, company, order, requireGrant };
}
