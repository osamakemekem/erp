import { createHash } from 'node:crypto';
import type { Prisma, PrismaClient } from '@prisma/client';
import type { StockTraceInput } from './inventory.js';
import { OrganizationError, organizationTransaction, type CompanyScope } from './organizations.js';

type Terminal = { branchId: string; locationId: string; cashAccountId: string; customerId: string;
  priceListId: string; salesJournalId: string; code: string; name: string };
type PosOptions = 'branches' | 'locations' | 'cash-accounts' | 'customers' | 'price-lists' | 'journals';
type Option = { id: string; code: string; name: string };
type ScopeAction = 'view' | 'operate' | 'admin' | 'refund';
type Checkout = { idempotencyKey: string; lines: {
  productId: string; unitId: string; quantity: string; expectedPrice: string; discountPercent: string; traceInputs?: StockTraceInput[];
}[]; payments: { channelId: string; amount: string; reference: string | null }[]; gatewayConnectionId?: string };

export function posStore(database: PrismaClient, actorId: string, scope: CompanyScope) {
  const { tenantId, companyId } = scope;
  const key = (id: string) => ({ tenantId_companyId_id: { ...scope, id } });
  const scopeCheck = async (tx: Prisma.TransactionClient, action: ScopeAction, branchId: string | null = null) => {
    const [result] = await tx.$queryRaw<{ allowed: boolean }[]>`SELECT pos_scope(
      ${tenantId}::uuid,${companyId}::uuid,${branchId}::uuid,${action},${branchId === null}) AS allowed`;
    return result?.allowed === true;
  };
  function run<T>(action: ScopeAction, task: (tx: Prisma.TransactionClient) => Promise<T>, branchId: string | null = null) {
    return organizationTransaction(database, actorId, async (tx) => {
      await tx.$queryRaw`SELECT set_config('erp.tenant_id',${tenantId},true), set_config('erp.company_id',${companyId},true)`;
      if (!await scopeCheck(tx, action, branchId)) throw new OrganizationError('unavailable');
      return task(tx);
    });
  }

  const shift = async (tx: Prisma.TransactionClient, id: string) => {
    const row = await tx.posShift.findUniqueOrThrow({ where: key(id) });
    const [cash] = await tx.$queryRaw<{ expected: string | null }[]>`
      SELECT pos_shift_cash(${tenantId}::uuid,${companyId}::uuid,${id}::uuid) AS expected
    `;
    return { ...row, expectedCash: cash?.expected ?? row.expectedCash, own: row.openedById === actorId };
  };

  const receipt = async (tx: Prisma.TransactionClient, id: string) => {
    const [result] = await tx.$queryRaw<{ receipt: object | null }[]>`
      SELECT pos_receipt_detail(${tenantId}::uuid,${companyId}::uuid,${id}::uuid) AS receipt
    `;
    if (!result?.receipt) throw new OrganizationError('unavailable');
    return result.receipt;
  };

  const postReceipt = (shiftId: string, keyValue: string, checkout: Checkout | null, originalId: string | null) =>
    run(originalId ? 'refund' : 'operate', async (tx) => {
      const fingerprint = createHash('sha256').update(JSON.stringify({ shiftId, keyValue, checkout, originalId })).digest('hex');
      const [result] = await tx.$queryRaw<{ id: string | null }[]>`SELECT pos_post_gateway_receipt(
        ${tenantId}::uuid,${companyId}::uuid,${shiftId}::uuid,${keyValue}::uuid,${fingerprint},${originalId}::uuid,
        ${JSON.stringify(checkout?.lines ?? [])}::jsonb,${JSON.stringify(checkout?.payments ?? [])}::jsonb,
        ${checkout?.gatewayConnectionId ?? null}::uuid) AS id`;
      if (!result?.id) throw new OrganizationError('unavailable');
      return receipt(tx, result.id);
    });

  return {
    setup() {
      return run('view', async (tx) => {
        const [company, terminals, admin, permissions, gatewayPermission] = await Promise.all([
          tx.orgCompany.findUniqueOrThrow({ where: { tenantId_id: { tenantId, id: companyId } }, select: { baseCurrency: true, timeZone: true } }),
          tx.posTerminal.findMany({ where: scope, orderBy: { code: 'asc' }, include: {
            branch: { select: { name: true } },
            shifts: { where: { closedAt: null }, select: { id: true }, take: 1 },
          } }),
          scopeCheck(tx, 'admin'),
          tx.$queryRaw<{ id: string; administer: boolean; operate: boolean; refund: boolean }[]>`
            SELECT b.id,pos_scope(${tenantId}::uuid,${companyId}::uuid,b.id,'admin') AS administer,
              pos_scope(${tenantId}::uuid,${companyId}::uuid,b.id,'operate') AS operate,
              pos_scope(${tenantId}::uuid,${companyId}::uuid,b.id,'refund') AS refund
            FROM "OrgBranch" b WHERE b."tenantId" = ${tenantId}::uuid AND b."companyId" = ${companyId}::uuid
          `,
          tx.$queryRaw<{ allowed: boolean }[]>`SELECT treasury_scope(${tenantId}::uuid,${companyId}::uuid,NULL,'post',false) AS allowed`,
        ]);
        const gateways = gatewayPermission[0]?.allowed ? await tx.paymentConnection.findMany({ where: { ...scope,active: true,mode: 'live' },
          select: { id: true,code: true,name: true },orderBy: { code: 'asc' } }) : [];
        const byBranch = new Map(permissions.map((item) => [item.id, item]));
        return { company, admin, actorId, gateways, terminals: terminals.map(({ shifts, branch, ...terminal }) => ({
          ...terminal, branchName: branch.name, shiftId: shifts[0]?.id ?? null,
          canAdmin: byBranch.get(terminal.branchId)?.administer === true, canOperate: byBranch.get(terminal.branchId)?.operate === true,
          canRefund: byBranch.get(terminal.branchId)?.refund === true,
        })) };
      });
    },

    options(resource: PosOptions, search: string, branchId: string | null) {
      return run('admin', (tx) => tx.$queryRaw<Option[]>`
        SELECT * FROM pos_setup_options(${tenantId}::uuid,${companyId}::uuid,${resource},${search},${branchId}::uuid)
      `, branchId);
    },

    addTerminal(data: Terminal) {
      return run('admin', (tx) => tx.posTerminal.create({ data: { ...scope, ...data } }), data.branchId);
    },

    editTerminal(id: string, data: { name: string; active: boolean }) {
      return run('admin', (tx) => tx.posTerminal.update({ where: key(id), data }));
    },

    shifts(terminalId: string, page: number) {
      return run('view', async (tx) => {
        if (!await tx.posTerminal.findUnique({ where: key(terminalId), select: { id: true } })) throw new OrganizationError('unavailable');
        const where = { ...scope, terminalId };
        const pageSize = 25;
        const [rows, total] = await Promise.all([
          tx.posShift.findMany({ where, skip: (page - 1) * pageSize, take: pageSize, orderBy: [{ openedAt: 'desc' }, { id: 'asc' }] }),
          tx.posShift.count({ where }),
        ]);
        return { rows: rows.map((row) => ({ ...row, own: row.openedById === actorId })), page, pageSize, total };
      });
    },

    shift(id: string) {
      return run('view', (tx) => shift(tx, id));
    },

    openShift(terminalId: string, data: { openingCash: string; idempotencyKey: string }) {
      return run('operate', async (tx) => {
        const fingerprint = createHash('sha256').update(JSON.stringify({ terminalId, ...data })).digest('hex');
        const [result] = await tx.$queryRaw<{ id: string | null }[]>`SELECT pos_open_shift(
          ${tenantId}::uuid,${companyId}::uuid,${terminalId}::uuid,${data.openingCash}::numeric,${data.idempotencyKey}::uuid,${fingerprint}) AS id`;
        if (!result?.id) throw new OrganizationError('unavailable');
        return shift(tx, result.id);
      });
    },

    closeShift(id: string, data: { countedCash: string; discrepancyNote: string | null }) {
      return run('view', async (tx) => {
        const [result] = await tx.$queryRaw<{ id: string | null }[]>`SELECT pos_close_shift(
          ${tenantId}::uuid,${companyId}::uuid,${id}::uuid,${data.countedCash}::numeric,${data.discrepancyNote}) AS id`;
        if (!result?.id) throw new OrganizationError('unavailable');
        return shift(tx, result.id);
      });
    },

    tenderOptions(terminalId: string, resource: 'accounts' | 'methods' | 'journals', search: string) {
      return run('admin', (tx) => tx.$queryRaw<Option[]>`
        SELECT * FROM pos_tender_options(${tenantId}::uuid,${companyId}::uuid,${terminalId}::uuid,${resource},${search})
      `);
    },

    channels(terminalId: string) {
      return run('view', async (tx) => {
        if (!await tx.posTerminal.findUnique({ where: key(terminalId), select: { id: true } })) throw new OrganizationError('unavailable');
        return tx.$queryRaw<{ id: string; kind: string; name: string; active: boolean }[]>`
          SELECT * FROM pos_channels(${tenantId}::uuid,${companyId}::uuid,${terminalId}::uuid)
        `;
      });
    },

    addChannel(terminalId: string, data: { accountId: string; methodId: string; journalId: string }) {
      return run('admin', async (tx) => {
        const terminal = await tx.posTerminal.findUniqueOrThrow({ where: key(terminalId), select: { branchId: true } });
        if (!await scopeCheck(tx, 'admin', terminal.branchId)) throw new OrganizationError('unavailable');
        return tx.posTenderChannel.create({ data: { ...scope, terminalId, branchId: terminal.branchId, ...data } });
      });
    },

    updateChannel(id: string, active: boolean) {
      return run('admin', (tx) => tx.posTenderChannel.update({ where: key(id), data: { active } }));
    },

    catalog(terminalId: string, search: string, barcode: string | null) {
      return run('view', async (tx) => {
        if (!await tx.posTerminal.findUnique({ where: key(terminalId), select: { id: true } })) throw new OrganizationError('unavailable');
        return tx.$queryRaw<object[]>`
          SELECT * FROM pos_catalog(${tenantId}::uuid,${companyId}::uuid,${terminalId}::uuid,${search},${barcode}::text)
        `;
      });
    },

    receipts(terminalId: string, page: number) {
      return run('view', async (tx) => {
        if (!await tx.posTerminal.findUnique({ where: key(terminalId), select: { id: true } })) throw new OrganizationError('unavailable');
        const where = { ...scope, shift: { terminalId }, postedAt: { not: null } };
        const pageSize = 25;
        const [rows, total] = await Promise.all([
          tx.posReceipt.findMany({ where, skip: (page - 1) * pageSize, take: pageSize, orderBy: [{ postedAt: 'desc' }, { id: 'asc' }],
            select: { id: true, number: true, date: true, amount: true, currency: true, originalId: true, refund: { select: { id: true } } } }),
          tx.posReceipt.count({ where }),
        ]);
        return { rows, total, pageSize, page };
      });
    },

    receipt(id: string) {
      return run('view', (tx) => receipt(tx, id));
    },

    checkout(shiftId: string, data: Checkout) {
      return postReceipt(shiftId, data.idempotencyKey, data, null);
    },

    refund(shiftId: string, originalId: string, idempotencyKey: string) {
      return postReceipt(shiftId, idempotencyKey, null, originalId);
    },
  };
}
