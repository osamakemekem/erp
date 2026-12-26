import { createHash } from 'node:crypto';
import type { Prisma, PrismaClient, TreasuryAccountKind, TreasuryMethodKind, TreasurySettlementKind } from '@prisma/client';
import { OrganizationError, organizationTransaction, type CompanyScope } from './organizations.js';

type Intent = 'view' | 'admin' | 'post' | 'reverse' | 'approve';
type Named = { code: string; name: string };
type AccountInput = Named & { kind: TreasuryAccountKind; ledgerAccountId: string; branchId: string | null };
type MethodInput = Named & { kind: TreasuryMethodKind };
type Reference = { date: string; reference: string; idempotencyKey: string };
type OpeningHeader = Reference & { journalId: string; clearingAccountId: string };
type OpeningItem = {
  row: number; kind: 'receivable' | 'payable'; contactCode: string; sourceNumber: string; sourceDate: string; dueDate: string; amount: string;
};
type OpeningPlan = { currency: string; problems: string[]; receivables: string; payables: string; rows: {
  kind: OpeningItem['kind']; code: string; name: string | null; amount: string; sourceNumber: string; sourceDate: string; dueDate: string;
  status: 'ready' | 'duplicate' | 'conflict' | 'invalid'; problems: string[];
}[] };
type TransferInput = Reference & { sourceId: string; destinationId: string; methodId: string; journalId: string; amount: string };
type SettlementInput = Reference & {
  kind: TreasurySettlementKind; accountId: string; methodId: string; journalId: string; offsetAccountId: string | null;
  amount: string; allocations: { documentId: string; amount: string }[];
};
type BankStatement = {
  accountId: string; start: string; end: string; opening: string; closing: string; reference: string; idempotencyKey: string;
  lines: { ledgerLineId: string; date: string; amount: string; reference: string }[];
};
type CashClose = { accountId: string; date: string; count: string; note: string; idempotencyKey: string };
const pageSize = 30;
const related = {
  source:{ select:{ id:true,code:true,name:true } },destination:{ select:{ id:true,code:true,name:true } },
  method:{ select:{ id:true,code:true,name:true } },reversal:{ select:{ id:true,number:true } },
} satisfies Prisma.TreasuryTransferInclude;
const settlementRelations = {
  account:{ select:{ id:true,code:true,name:true } },method:{ select:{ id:true,code:true,name:true } },
  reversal:{ select:{ id:true,number:true } },allocations:true,gatewayCollection:{ select:{ id:true } },
} satisfies Prisma.TreasurySettlementInclude;

export function treasuryStore(database: PrismaClient, actorId: string, scope: CompanyScope) {
  const { tenantId,companyId } = scope;
  const key = (id: string) => ({ tenantId_companyId_id:{ ...scope,id } });
  const permits = async (tx: Prisma.TransactionClient, intent: Intent, discover = true) => {
    const [result] = await tx.$queryRaw<{ allowed: boolean }[]>`SELECT treasury_scope(
      ${tenantId}::uuid,${companyId}::uuid,NULL,${intent},${discover}) AS allowed`;
    return result?.allowed === true;
  };
  const run = <T>(intent: Intent, operation: (tx: Prisma.TransactionClient) => Promise<T>) =>
    organizationTransaction(database,actorId,async (tx) => {
      await tx.$queryRaw`SELECT set_config('erp.tenant_id',${tenantId},true), set_config('erp.company_id',${companyId},true)`;
      if (!await permits(tx,intent)) throw new OrganizationError('unavailable');
      return operation(tx);
    });

  async function openingAccess(tx: Prisma.TransactionClient) {
    const [access] = await tx.$queryRaw<{ create: boolean; post: boolean; cancel: boolean; options: object | null }[]>`
      SELECT treasury_opening_allowed(${tenantId}::uuid,${companyId}::uuid,'create') AS "create",
        treasury_opening_allowed(${tenantId}::uuid,${companyId}::uuid,'post') AS post,
        treasury_opening_allowed(${tenantId}::uuid,${companyId}::uuid,'update') AS cancel,
        treasury_opening_options(${tenantId}::uuid,${companyId}::uuid) AS options`;
    return access!;
  }

  async function openingDetail(tx: Prisma.TransactionClient, id: string) {
    return tx.treasuryOpeningBatch.findUniqueOrThrow({ where:key(id),include:{ items:{ orderBy:{ position:'asc' } } } });
  }

  const post = (data: Reference, transfer: TransferInput | null, reverses: string | null) =>
    run(reverses ? 'reverse' : 'post',async (tx) => {
      const fingerprint = createHash('sha256').update(JSON.stringify({ data,transfer,reverses })).digest('hex');
      const [result] = await tx.$queryRaw<{ id: string | null }[]>`SELECT treasury_post_transfer(
        ${tenantId}::uuid,${companyId}::uuid,${transfer?.sourceId ?? null}::uuid,${transfer?.destinationId ?? null}::uuid,
        ${transfer?.methodId ?? null}::uuid,${transfer?.journalId ?? null}::uuid,${reverses}::uuid,${data.date}::date,
        ${data.reference},${transfer?.amount ?? null}::numeric,${data.idempotencyKey}::uuid,${fingerprint}) AS id`;
      if (!result?.id) throw new OrganizationError('unavailable');
      return tx.treasuryTransfer.findUniqueOrThrow({ where:key(result.id),include:related });
    });

  const settle = (data: Reference, settlement: SettlementInput | null, reverses: string | null) =>
    run(reverses ? 'reverse' : 'post',async (tx) => {
      const fingerprint = createHash('sha256').update(JSON.stringify({ data,settlement,reverses })).digest('hex');
      const [result] = await tx.$queryRaw<{ id: string | null }[]>`SELECT treasury_post_settlement(
        ${tenantId}::uuid,${companyId}::uuid,${settlement?.kind ?? null}::"TreasurySettlementKind",
        ${settlement?.accountId ?? null}::uuid,${settlement?.methodId ?? null}::uuid,${settlement?.journalId ?? null}::uuid,
        ${settlement?.offsetAccountId ?? null}::uuid,${reverses}::uuid,${data.date}::date,${data.reference},
        ${settlement?.amount ?? null}::numeric,${data.idempotencyKey}::uuid,${fingerprint},
        ${JSON.stringify(settlement?.allocations ?? [])}::jsonb) AS id`;
      if (!result?.id) throw new OrganizationError('unavailable');
      return tx.treasurySettlement.findUniqueOrThrow({ where:key(result.id),include:settlementRelations });
    });

  return {
    openingBatches(page: number) {
      return run('view',async (tx) => {
        if (!await permits(tx,'view',false)) throw new OrganizationError('unavailable');
        const [rows,total,access] = await Promise.all([
          tx.treasuryOpeningBatch.findMany({ where:scope,orderBy:[{ date:'desc' },{ createdAt:'desc' },{ id:'asc' }],
            skip:(page - 1) * pageSize,take:pageSize,include:{ _count:{ select:{ items:true } } } }),
          tx.treasuryOpeningBatch.count({ where:scope }),
          openingAccess(tx),
        ]);
        return { rows,total,page,pageSize,access };
      });
    },
    openingBatch(id: string) {
      return run('view', (tx) => openingDetail(tx,id));
    },
    openingImportTemplate() {
      return run('view',async (tx) => {
        if (!(await openingAccess(tx)).create) throw new OrganizationError('unavailable');
      });
    },
    previewOpening(data: OpeningHeader, records: OpeningItem[]) {
      return run('view',async (tx) => {
        const [result] = await tx.$queryRaw<{ plan: OpeningPlan | null }[]>`
          SELECT treasury_opening_plan(${tenantId}::uuid,${companyId}::uuid,${data.journalId}::uuid,${data.clearingAccountId}::uuid,
            ${data.date}::date,${JSON.stringify(records)}::jsonb) AS plan`;
        const plan = result?.plan;
        if (!plan) throw new OrganizationError('unavailable');
        return { ...plan,canImport: records.length > 0 && plan.problems.length === 0 && plan.rows.every(({ status }) => status === 'ready'),
          rows: plan.rows.map(({ kind,code,name,amount,sourceNumber,sourceDate,dueDate,status,problems },index) => ({
            row:records[index]!.row,kind,code,name,value:amount,sourceNumber,sourceDate,dueDate,status,problems,
          })) };
      });
    },
    stageOpening(data: OpeningHeader, items: OpeningItem[]) {
      return run('view',async (tx) => {
        const fingerprint = createHash('sha256').update(JSON.stringify({ data,items })).digest('hex');
        const [result] = await tx.$queryRaw<{ id: string | null }[]>`
          SELECT treasury_stage_opening(${tenantId}::uuid,${companyId}::uuid,${data.journalId}::uuid,${data.clearingAccountId}::uuid,
            ${data.date}::date,${data.reference},${data.idempotencyKey}::uuid,${fingerprint},${JSON.stringify(items)}::jsonb) AS id`;
        if (!result?.id) throw new OrganizationError('unavailable');
        return openingDetail(tx,result.id);
      });
    },
    finishOpening(id: string, cancel: boolean) {
      return run('view',async (tx) => {
        const [result] = await tx.$queryRaw<{ id: string | null }[]>`
          SELECT treasury_finish_opening(${tenantId}::uuid,${companyId}::uuid,${id}::uuid,${cancel}) AS id`;
        if (!result?.id) throw new OrganizationError('unavailable');
        return openingDetail(tx,result.id);
      });
    },
    setup() {
      return run('view',async (tx) => {
        const [company,branches,accounts,methods,balances,options,offsets,admin,post,reverse,aging,allocate,approve] = await Promise.all([
          tx.orgCompany.findUniqueOrThrow({
            where:{ tenantId_id:{ tenantId,id:companyId } },select:{ baseCurrency:true,timeZone:true },
          }),
          tx.orgBranch.findMany({ where:scope,orderBy:{ name:'asc' },select:{ id:true,code:true,name:true } }),
          tx.treasuryAccount.findMany({ where:scope,orderBy:{ code:'asc' } }),
          tx.treasuryMethod.findMany({ where:scope,orderBy:{ code:'asc' } }),
          tx.$queryRaw<{ id: string; balance: string }[]>`SELECT * FROM treasury_list_balances(${tenantId}::uuid,${companyId}::uuid)`,
          tx.$queryRaw<{ ledgers: object[]; journals: object[] }[]>`SELECT * FROM treasury_setup_options(${tenantId}::uuid,${companyId}::uuid)`,
          tx.$queryRaw<{ accounts: object[] }[]>`SELECT treasury_offset_accounts(${tenantId}::uuid,${companyId}::uuid) AS accounts`,
          permits(tx,'admin'),permits(tx,'post'),permits(tx,'reverse'),permits(tx,'view',false),permits(tx,'post',false),permits(tx,'approve'),
        ]);
        return { company,branches,methods,accounts:accounts.map((account) => ({
          ...account,balance:balances.find(({ id }) => id === account.id)?.balance ?? '0',
        })),...(options[0] ?? { ledgers:[],journals:[] }),offsets:offsets[0]?.accounts ?? [],
          capabilities:{ admin,post,reverse,aging,allocate,approve } };
      });
    },
    createAccount(data: AccountInput) {
      return run('admin',async (tx) => {
        const [result] = await tx.$queryRaw<{ id: string }[]>`SELECT treasury_create_account(
          ${tenantId}::uuid,${companyId}::uuid,${data.branchId}::uuid,${data.ledgerAccountId}::uuid,
          ${data.kind}::"TreasuryAccountKind",${data.code},${data.name}) AS id`;
        if (!result) throw new OrganizationError('unavailable');
        return tx.treasuryAccount.findUniqueOrThrow({ where:key(result.id) });
      });
    },
    createMethod(data: MethodInput) {
      return run('admin',async (tx) => {
        const [result] = await tx.$queryRaw<{ id: string }[]>`SELECT treasury_create_method(
          ${tenantId}::uuid,${companyId}::uuid,${data.kind}::"TreasuryMethodKind",${data.code},${data.name}) AS id`;
        if (!result) throw new OrganizationError('unavailable');
        return tx.treasuryMethod.findUniqueOrThrow({ where:key(result.id) });
      });
    },
    list(page: number) {
      return run('view',async (tx) => {
        const [rows,total] = await Promise.all([
          tx.treasuryTransfer.findMany({ where:scope,include:related,skip:(page - 1) * pageSize,take:pageSize,
            orderBy:[{ date:'desc' },{ id:'asc' }] }),
          tx.treasuryTransfer.count({ where:scope }),
        ]);
        return { rows,total,page,pageSize };
      });
    },
    transfer: (data: TransferInput) => post(data,data,null),
    reverse: (transferId: string,data: Reference) => post(data,null,transferId),
    settlements(page: number) {
      return run('view',async (tx) => {
        const [rows,total] = await Promise.all([
          tx.treasurySettlement.findMany({ where:scope,include:settlementRelations,skip:(page - 1) * pageSize,take:pageSize,
            orderBy:[{ date:'desc' },{ id:'asc' }] }),
          tx.treasurySettlement.count({ where:scope }),
        ]);
        return { rows,total,page,pageSize };
      });
    },
    open(kind: 'collection' | 'payment', date: string, search: string, page: number) {
      return run('view',async (tx) => {
        const [result] = await tx.$queryRaw<{ data: object | null }[]>`SELECT treasury_open_items(
          ${tenantId}::uuid,${companyId}::uuid,${kind},${date}::date,${search},${page}::integer) AS data`;
        if (!result?.data) throw new OrganizationError('unavailable');
        return { ...result.data,page,pageSize };
      });
    },
    settle: (data: SettlementInput) => settle(data,data,null),
    reverseSettlement: (settlementId: string,data: Reference) => settle(data,null,settlementId),
    cashControls() {
      return run('view',async (tx) => {
        const [banks,cash] = await Promise.all([
          tx.treasuryReconciliation.findMany({ where:scope,orderBy:[{ end:'desc' },{ id:'asc' }],take:30,
            include:{ account:{ select:{ id:true,code:true,name:true } },lines:true } }),
          tx.treasuryCashClose.findMany({ where:scope,orderBy:[{ date:'desc' },{ id:'asc' }],take:30,
            include:{ account:{ select:{ id:true,code:true,name:true } } } }),
        ]);
        return { banks,cash };
      });
    },
    cashOptions(accountId: string, date: string, search: string, page: number) {
      return run('approve',async (tx) => {
        const [result] = await tx.$queryRaw<{ data: object }[]>`SELECT treasury_cash_control_options(
          ${tenantId}::uuid,${companyId}::uuid,${accountId}::uuid,${date}::date,${search},${page}::integer) AS data`;
        return result?.data;
      });
    },
    reconcile(data: BankStatement) {
      return run('approve',async (tx) => {
        const fingerprint = createHash('sha256').update(JSON.stringify(data)).digest('hex');
        const [result] = await tx.$queryRaw<{ id: string }[]>`SELECT treasury_reconcile_bank(
          ${tenantId}::uuid,${companyId}::uuid,${data.accountId}::uuid,${data.start}::date,${data.end}::date,${data.opening}::numeric,
          ${data.closing}::numeric,${data.reference},${data.idempotencyKey}::uuid,${fingerprint},${JSON.stringify(data.lines)}::jsonb) AS id`;
        return tx.treasuryReconciliation.findUniqueOrThrow({ where:key(result!.id),include:{ lines:true } });
      });
    },
    closeCash(data: CashClose) {
      return run('approve',async (tx) => {
        const fingerprint = createHash('sha256').update(JSON.stringify(data)).digest('hex');
        const [result] = await tx.$queryRaw<{ id: string }[]>`SELECT treasury_close_cash(
          ${tenantId}::uuid,${companyId}::uuid,${data.accountId}::uuid,${data.date}::date,${data.count}::numeric,
          ${data.note},${data.idempotencyKey}::uuid,${fingerprint}) AS id`;
        return tx.treasuryCashClose.findUniqueOrThrow({ where:key(result!.id) });
      });
    },
    parties(kind: 'collection' | 'payment', search: string) {
      return run('view',async (tx) => {
        if (!await permits(tx,'view',false)) throw new OrganizationError('unavailable');
        const [result] = await tx.$queryRaw<{ data: object[] }[]>`SELECT treasury_statement_parties(
          ${tenantId}::uuid,${companyId}::uuid,${kind},${search}) AS data`;
        return result?.data ?? [];
      });
    },
    statement(kind: 'collection' | 'payment', contactId: string, from: string, to: string, page: number) {
      return run('view',async (tx) => {
        const [result] = await tx.$queryRaw<{ data: object | null }[]>`SELECT treasury_party_statement(
          ${tenantId}::uuid,${companyId}::uuid,${kind},${contactId}::uuid,${from}::date,${to}::date,${page}::integer) AS data`;
        if (!result?.data) throw new OrganizationError('unavailable');
        return { ...result.data,page,pageSize };
      });
    },
  };
}
