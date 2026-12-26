import { createHash } from 'node:crypto';
import type { Prisma, PrismaClient, RepresentativeOperationKind, RepresentativeVisitStatus } from '@prisma/client';
import { OrganizationError, organizationTransaction, type CompanyScope } from './organizations.js';

type Action = 'view' | 'admin' | 'visit' | 'location' | 'order' | 'invoice' | 'collect';
type ProfileSettings = { name: string; locationId: string; invoiceJournalId: string | null; cashAccountId: string | null;
  cashMethodId: string | null; cashJournalId: string | null; active: boolean };
type AdminResource = 'members' | 'locations' | 'customers' | 'price-lists' | 'sales-journals' | 'cash-journals' | 'cash-accounts' | 'cash-methods';
type Location = { latitude: number; longitude: number; accuracy: number };
type Operation = { date: string; idempotencyKey: string; reference: string };
type Order = Operation & { lines: { productId: string; unitId: string; quantity: string; expectedPrice: string }[] };
type Invoice = Operation & { orderId: string; lines: { lineId: string; quantity: string }[] };
type Collection = Operation & { invoiceId: string; amount: string };
const pageSize = 25;

export function representativeStore(database: PrismaClient, actorId: string, scope: CompanyScope) {
  const { tenantId, companyId } = scope;
  const key = (id: string) => ({ tenantId_companyId_id: { ...scope, id } });
  const allowed = async (tx: Prisma.TransactionClient, action: Action, branchId: string | null = null) => {
    const [row] = await tx.$queryRaw<{ allowed: boolean }[]>`SELECT rep_scope(
      ${tenantId}::uuid,${companyId}::uuid,${branchId}::uuid,${action},${branchId === null}) AS allowed`;
    return row?.allowed === true;
  };
  function run<T>(action: Action, task: (tx: Prisma.TransactionClient) => Promise<T>, branchId: string | null = null) {
    return organizationTransaction(database, actorId, async (tx) => {
      await tx.$queryRaw`SELECT set_config('erp.tenant_id',${tenantId},true), set_config('erp.company_id',${companyId},true)`;
      if (!await allowed(tx, action, branchId)) throw new OrganizationError('unavailable');
      if (action !== 'view') await tx.$queryRaw`SELECT ledger_lock(${companyId}::uuid)::text`;
      return task(tx);
    });
  }
  const profile = (tx: Prisma.TransactionClient, id: string) => tx.representativeProfile.findUniqueOrThrow({ where: key(id) });
  const assignment = (tx: Prisma.TransactionClient, id: string) => tx.representativeCustomer.findUniqueOrThrow({ where: key(id) });
  async function operationInfo(tx: Prisma.TransactionClient, id: string) {
    const [result] = await tx.$queryRaw<{ record: object | null }[]>`
      SELECT rep_operation_info(${tenantId}::uuid,${companyId}::uuid,${id}::uuid) AS record
    `;
    if (!result?.record) throw new OrganizationError('unavailable');
    return result.record;
  }

  const post = (assignmentId: string, kind: RepresentativeOperationKind, data: Operation, target: string | null, amount: string | null, lines: object[]) =>
    run(kind === 'collection' ? 'collect' : kind, async (tx) => {
      const fingerprint = createHash('sha256').update(JSON.stringify({ assignmentId, kind, data })).digest('hex');
      const [result] = await tx.$queryRaw<{ id: string | null }[]>`SELECT rep_post_operation(
        ${tenantId}::uuid,${companyId}::uuid,${assignmentId}::uuid,${kind}::"RepresentativeOperationKind",${data.date}::date,
        ${data.idempotencyKey}::uuid,${fingerprint},${target}::uuid,${amount}::numeric,${data.reference},${JSON.stringify(lines)}::jsonb) AS id`;
      if (!result?.id) throw new OrganizationError('unavailable');
      return operationInfo(tx, result.id);
    });

  return {
    setup() {
      return run('view', async (tx) => {
        const [company, profiles, branches] = await Promise.all([
          tx.orgCompany.findUniqueOrThrow({ where: { tenantId_id: { tenantId, id: companyId } }, select: { name: true, baseCurrency: true, timeZone: true } }),
          tx.representativeProfile.findMany({ where: scope, orderBy: { code: 'asc' } }),
          tx.$queryRaw<{ id: string; name: string; admin: boolean; order: boolean; invoice: boolean; collect: boolean; visit: boolean; location: boolean }[]>`
            SELECT b.id,b.name,rep_scope(${tenantId}::uuid,${companyId}::uuid,b.id,'admin') AS admin,
              rep_scope(${tenantId}::uuid,${companyId}::uuid,b.id,'order') AS "order",
              rep_scope(${tenantId}::uuid,${companyId}::uuid,b.id,'invoice') AS invoice,
              rep_scope(${tenantId}::uuid,${companyId}::uuid,b.id,'collect') AS collect,
              rep_scope(${tenantId}::uuid,${companyId}::uuid,b.id,'visit') AS visit,
              rep_scope(${tenantId}::uuid,${companyId}::uuid,b.id,'location') AS location
            FROM "OrgBranch" b WHERE b."tenantId" = ${tenantId}::uuid AND b."companyId" = ${companyId}::uuid
              AND rep_scope(${tenantId}::uuid,${companyId}::uuid,b.id,'view') ORDER BY b.name,b.id
          `,
        ]);
        return { company, actorId, branches, profiles: profiles.map((row) => ({ ...row, own: row.actorId === actorId })) };
      });
    },

    options(branchId: string, resource: AdminResource, search: string) {
      return run('admin', (tx) => tx.$queryRaw<{ id: string; code: string; name: string }[]>`
        SELECT * FROM rep_admin_options(${tenantId}::uuid,${companyId}::uuid,${branchId}::uuid,${resource},${search})
      `, branchId);
    },

    createProfile(data: ProfileSettings & { actorId: string; branchId: string; code: string }) {
      return run('admin', (tx) => tx.representativeProfile.create({ data: { ...scope, ...data } }), data.branchId);
    },

    updateProfile(id: string, data: ProfileSettings) {
      return run('admin', async (tx) => {
        const row = await profile(tx, id);
        if (!await allowed(tx, 'admin', row.branchId)) throw new OrganizationError('unavailable');
        return tx.representativeProfile.update({ where: key(id), data });
      });
    },

    customers(profileId: string) {
      return run('view', async (tx) => {
        await profile(tx, profileId);
        return tx.$queryRaw<object[]>`SELECT * FROM rep_customer_cards(${tenantId}::uuid,${companyId}::uuid,${profileId}::uuid)`;
      });
    },

    assign(profileId: string, data: { contactId: string; priceListId: string; active: boolean }) {
      return run('admin', async (tx) => {
        const row = await profile(tx, profileId);
        if (!await allowed(tx, 'admin', row.branchId)) throw new OrganizationError('unavailable');
        return tx.representativeCustomer.upsert({ where: { tenantId_companyId_profileId_contactId: { ...scope, profileId, contactId: data.contactId } },
          create: { ...scope, profileId, ...data }, update: { active: data.active, priceListId: data.priceListId } });
      });
    },

    visits(profileId: string, page: number) {
      return run('view', async (tx) => {
        await profile(tx, profileId);
        const where = { ...scope, assignment: { profileId } };
        const [rows, total] = await Promise.all([
          tx.representativeVisit.findMany({ where, orderBy: [{ scheduledAt: 'desc' }, { id: 'asc' }], skip: (page - 1) * pageSize, take: pageSize }),
          tx.representativeVisit.count({ where }),
        ]);
        return { rows, total, pageSize, page };
      });
    },

    scheduleVisit(assignmentId: string, data: { subject: string; scheduledAt: string; notes: string | null }) {
      return run('visit', async (tx) => {
        const customer = await assignment(tx, assignmentId);
        const row = await profile(tx, customer.profileId);
        if (!customer.active || !row.active || !await allowed(tx, 'visit', row.branchId)) throw new OrganizationError('unavailable');
        return tx.representativeVisit.create({ data: { ...scope, assignmentId, ...data, scheduledAt: new Date(data.scheduledAt) } });
      });
    },

    finishVisit(id: string, status: Exclude<RepresentativeVisitStatus, 'scheduled'>, notes: string | null, position: Location | null) {
      return run('visit', async (tx) => {
        const visit = await tx.representativeVisit.findUniqueOrThrow({ where: key(id) });
        const customer = await assignment(tx, visit.assignmentId);
        const row = await profile(tx, customer.profileId);
        if (!customer.active || !row.active || !await allowed(tx, 'visit', row.branchId) ||
          (position && !await allowed(tx, 'location', row.branchId))) throw new OrganizationError('unavailable');
        const latitude = position?.latitude.toFixed(6) ?? null;
        const longitude = position?.longitude.toFixed(6) ?? null;
        const accuracy = position?.accuracy.toFixed(2) ?? null;
        if (visit.status !== 'scheduled') {
          if (visit.status !== status || visit.notes !== notes || visit.latitude?.toFixed(6) !== (latitude ?? undefined) ||
            visit.longitude?.toFixed(6) !== (longitude ?? undefined) || visit.accuracy?.toFixed(2) !== (accuracy ?? undefined)) throw new OrganizationError('conflict');
          return visit;
        }
        return tx.representativeVisit.update({ where: key(id), data: { status, notes, latitude, longitude, accuracy, finishedAt: new Date() } });
      });
    },

    products(assignmentId: string, search: string) {
      return run('view', async (tx) => {
        await assignment(tx, assignmentId);
        return tx.$queryRaw<object[]>`SELECT * FROM rep_catalog(${tenantId}::uuid,${companyId}::uuid,${assignmentId}::uuid,${search})`;
      });
    },

    billable(assignmentId: string, orderId: string) {
      return run('invoice', async (tx) => {
        await assignment(tx, assignmentId);
        return tx.$queryRaw<object[]>`SELECT * FROM rep_billable(${tenantId}::uuid,${companyId}::uuid,${assignmentId}::uuid,${orderId}::uuid)`;
      });
    },

    openInvoices(assignmentId: string) {
      return run('collect', async (tx) => {
        await assignment(tx, assignmentId);
        return tx.$queryRaw<object[]>`SELECT * FROM rep_open_invoices(${tenantId}::uuid,${companyId}::uuid,${assignmentId}::uuid)`;
      });
    },

    history(profileId: string, page: number) {
      return run('view', async (tx) => {
        await profile(tx, profileId);
        const where = { ...scope, assignment: { profileId }, postedAt: { not: null } };
        const [items, total] = await Promise.all([
          tx.representativeOperation.findMany({ where, select: { id: true }, orderBy: [{ postedAt: 'desc' }, { id: 'asc' }],
            skip: (page - 1) * pageSize, take: pageSize }),
          tx.representativeOperation.count({ where }),
        ]);
        return { rows: await Promise.all(items.map((item) => operationInfo(tx, item.id))), total, pageSize, page };
      });
    },

    performance(profileId: string, from: string, to: string) {
      return run('view', async (tx) => {
        await profile(tx, profileId);
        const [operations, visits] = await Promise.all([
          tx.$queryRaw<object[]>`SELECT r.kind::text,r.currency,count(*)::integer AS count,coalesce(sum(r.amount),0)::text AS amount
            FROM "RepresentativeOperation" r JOIN "RepresentativeCustomer" a ON a."tenantId" = r."tenantId" AND a."companyId" = r."companyId" AND a.id = r."assignmentId"
            WHERE r."tenantId" = ${tenantId}::uuid AND r."companyId" = ${companyId}::uuid AND a."profileId" = ${profileId}::uuid
              AND r."postedAt" IS NOT NULL AND r.date BETWEEN ${from}::date AND ${to}::date GROUP BY r.kind,r.currency ORDER BY r.kind`,
          tx.$queryRaw<object[]>`SELECT v.status::text,count(*)::integer AS count FROM "RepresentativeVisit" v JOIN "RepresentativeCustomer" a
            ON a."tenantId" = v."tenantId" AND a."companyId" = v."companyId" AND a.id = v."assignmentId"
            JOIN "OrgCompany" c ON c."tenantId" = a."tenantId" AND c.id = a."companyId"
            WHERE v."tenantId" = ${tenantId}::uuid AND v."companyId" = ${companyId}::uuid AND a."profileId" = ${profileId}::uuid
              AND (v."scheduledAt" AT TIME ZONE c."timeZone")::date BETWEEN ${from}::date AND ${to}::date GROUP BY v.status ORDER BY v.status`,
        ]);
        return { operations, visits };
      });
    },

    order(assignmentId: string, data: Order) {
      return post(assignmentId, 'order', data, null, null, data.lines);
    },
    invoice(assignmentId: string, data: Invoice) {
      return post(assignmentId, 'invoice', data, data.orderId, null, data.lines);
    },
    collection(assignmentId: string, data: Collection) {
      return post(assignmentId, 'collection', data, data.invoiceId, data.amount, []);
    },
  };
}
