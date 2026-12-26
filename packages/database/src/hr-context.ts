import { createHash } from 'node:crypto';
import { Prisma, type PrismaClient } from '@prisma/client';
import { OrganizationError, organizationTransaction, type CompanyScope } from './organizations.js';

export type HrAction = 'view' | 'manage' | 'attendance' | 'payroll' | 'approve' | 'post' | 'pay';
export type HrPayment = { accountId: string; methodId: string; journalId: string; date: string; reference: string; idempotencyKey: string };

export const hrDate = (day: string) => new Date(day + 'T00:00:00Z');
export const hrDay = (date: Date) => date.toISOString().slice(0, 10);
export const hrTomorrow = (date: Date) => new Date(date.getTime() + 86_400_000);
export const hrFingerprint = (value: object) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const hrUnavailable = () => new OrganizationError('unavailable');
export const hrConflict = () => new OrganizationError('conflict');

export function hrToday(timeZone: string) {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

export function hrContext(database: PrismaClient, actorId: string, scope: CompanyScope) {
  const { tenantId, companyId } = scope;
  const key = (id: string) => ({ tenantId_companyId_id: { ...scope, id } });
  const replay = (idempotencyKey: string) => ({ tenantId_companyId_idempotencyKey: { ...scope, idempotencyKey } });
  const company = (tx: Prisma.TransactionClient) => tx.orgCompany.findUniqueOrThrow({ where: {
    tenantId_id: { tenantId, id: companyId },
  }, select: { baseCurrency: true, timeZone: true } });
  const employee = (tx: Prisma.TransactionClient, id: string) => tx.hrEmployee.findUniqueOrThrow({ where: key(id) });
  const allowed = async (tx: Prisma.TransactionClient, branchId: string | null, action: HrAction, discover = false) => {
    const [row] = await tx.$queryRaw<{ allowed: boolean }[]>`SELECT hr_scope(
      ${tenantId}::uuid,${companyId}::uuid,${branchId}::uuid,${action},${discover}) AS allowed`;
    return row?.allowed === true;
  };
  async function requireGrant(tx: Prisma.TransactionClient, branchId: string | null, action: HrAction, discover = false) {
    if (!await allowed(tx, branchId, action, discover)) throw hrUnavailable();
  }
  function run<T>(job: (tx: Prisma.TransactionClient) => Promise<T>, mutate = false) {
    return organizationTransaction(database, actorId, async (tx) => {
      await tx.$queryRaw`SELECT set_config('erp.tenant_id',${tenantId},true),set_config('erp.company_id',${companyId},true)`;
      await requireGrant(tx, null, 'view', true);
      if (mutate) await tx.$queryRaw`SELECT ledger_lock(${companyId}::uuid)::text`;
      return job(tx);
    });
  }

  async function disburse(tx: Prisma.TransactionClient, kind: 'payroll' | 'employeeLoan', branchId: string, offsetId: string,
    amount: Prisma.Decimal, payment: HrPayment, fingerprint: string) {
    const account = await tx.treasuryAccount.findFirstOrThrow({ where: { ...scope, id: payment.accountId, active: true,
      OR: [{ branchId }, { branchId: null }] }, select: { id: true } });
    const value = amount.toFixed(4);
    const [result] = await tx.$queryRaw<{ id: string | null }[]>`SELECT treasury_post_settlement(
      ${tenantId}::uuid,${companyId}::uuid,${kind}::"TreasurySettlementKind",${account.id}::uuid,${payment.methodId}::uuid,${payment.journalId}::uuid,
      ${offsetId}::uuid,NULL,${payment.date}::date,${payment.reference},${value}::numeric,${payment.idempotencyKey}::uuid,${fingerprint},'[]'::jsonb) AS id`;
    if (!result?.id) throw hrUnavailable();
    return result.id;
  }
  return { run, key, replay, company, employee, allowed, requireGrant, disburse };
}
