import type { Prisma, PrismaClient } from '@prisma/client';
import { organizationPermission, type OrganizationPermission } from './organization-permissions.js';
import { OrganizationError, organizationTransaction, type CompanyScope } from './organizations.js';

export const masterCollections = ['contacts', 'addresses', 'people', 'categories', 'units', 'products', 'product-families', 'conversions', 'price-lists', 'prices'] as const;
export type MasterCollection = typeof masterCollections[number];
type Module = 'contacts' | 'catalog';
type Action = 'view' | 'create' | 'update';
type Row = { id: string; active: boolean };
type Query = { page: number; active?: boolean; search?: string; parentId?: string };
type ContactImportInput = {
  code: string; name: string; customer: boolean; supplier: boolean;
  email: string | null; phone: string | null; taxNumber: string | null;
  paymentDays: number; creditLimit: string | null;
};
type ProductImportInput = {
  sku: string; name: string; kind: 'stockable' | 'service';
  categoryCode: string; unitCode: string; barcode: string | null;
};
type Input = {
  'contacts': Omit<Prisma.TradeContactUncheckedCreateInput, keyof CompanyScope | 'id'>;
  'addresses': Omit<Prisma.TradeAddressUncheckedCreateInput, keyof CompanyScope | 'id'>;
  'people': Omit<Prisma.TradeContactPersonUncheckedCreateInput, keyof CompanyScope | 'id'>;
  'categories': Omit<Prisma.CatalogCategoryUncheckedCreateInput, keyof CompanyScope | 'id'>;
  'units': Omit<Prisma.CatalogUnitUncheckedCreateInput, keyof CompanyScope | 'id'>;
  'products': Omit<Prisma.CatalogProductUncheckedCreateInput, keyof CompanyScope | 'id' | 'costMethod'>;
  'product-families': Omit<Prisma.CatalogProductFamilyUncheckedCreateInput, keyof CompanyScope | 'id'>;
  'conversions': Omit<Prisma.CatalogConversionUncheckedCreateInput, keyof CompanyScope | 'id'>;
  'price-lists': Omit<Prisma.CatalogPriceListUncheckedCreateInput, keyof CompanyScope | 'id'>;
  'prices': Omit<Prisma.CatalogPriceUncheckedCreateInput, keyof CompanyScope | 'id'>;
};

type Collection<T> = {
  module: Module;
  table: string;
  list(tx: Prisma.TransactionClient, scope: CompanyScope, query: Query): Promise<{ rows: Row[]; total: number; page: number; pageSize: number }>;
  detail(tx: Prisma.TransactionClient, scope: CompanyScope, id: string): Promise<Row>;
  create(tx: Prisma.TransactionClient, scope: CompanyScope, input: T): Promise<Row>;
  update(tx: Prisma.TransactionClient, scope: CompanyScope, id: string, input: Partial<T> & { active?: boolean }): Promise<Row>;
};

const pageSize = 24;
const recordKey = (scope: CompanyScope, id: string) => ({ tenantId_companyId_id: { ...scope, id } });
const pageWindow = (page: number) => ({ skip: (page - 1) * pageSize, take: pageSize });
const contains = (search: string) => ({ contains: search.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' as const });

async function paginate<T>(page: number, rowsQuery: Promise<T[]>, countQuery: Promise<number>) {
  const [rows, total] = await Promise.all([rowsQuery, countQuery]);
  return { rows, total, page, pageSize };
}

const collections: { [Key in MasterCollection]: Collection<Input[Key]> } = {
  'contacts': {
    module: 'contacts',
    table: 'TradeContact',
    list(tx, scope, query) {
      const where: Prisma.TradeContactWhereInput = {
        ...scope, active: query.active,
        OR: query.search ? [{ name: contains(query.search) }, { code: contains(query.search) }, { taxNumber: contains(query.search) }] : undefined,
      };
      return paginate(query.page, tx.tradeContact.findMany({
        where, ...pageWindow(query.page), orderBy: [{ name: 'asc' }, { id: 'asc' }],
      }), tx.tradeContact.count({ where }));
    },
    detail: (tx, scope, id) => tx.tradeContact.findUniqueOrThrow({ where: recordKey(scope, id) }),
    create: (tx, scope, input) => tx.tradeContact.create({ data: { ...input, ...scope } }),
    update: (tx, scope, id, input) => tx.tradeContact.update({ where: recordKey(scope, id), data: input }),
  },
  'addresses': {
    module: 'contacts',
    table: 'TradeAddress',
    list(tx, scope, query) {
      const where: Prisma.TradeAddressWhereInput = {
        ...scope, active: query.active, contactId: query.parentId,
        OR: query.search ? [{ label: contains(query.search) }, { city: contains(query.search) }] : undefined,
      };
      return paginate(query.page, tx.tradeAddress.findMany({
        where, ...pageWindow(query.page), orderBy: [{ label: 'asc' }, { id: 'asc' }], include: { contact: { select: { id: true, name: true } } },
      }), tx.tradeAddress.count({ where }));
    },
    detail: (tx, scope, id) => tx.tradeAddress.findUniqueOrThrow({ where: recordKey(scope, id) }),
    create: (tx, scope, input) => tx.tradeAddress.create({ data: { ...input, ...scope } }),
    update: (tx, scope, id, input) => tx.tradeAddress.update({ where: recordKey(scope, id), data: input }),
  },
  'people': {
    module: 'contacts',
    table: 'TradeContactPerson',
    list(tx, scope, query) {
      const where: Prisma.TradeContactPersonWhereInput = {
        ...scope, active: query.active, contactId: query.parentId,
        OR: query.search ? [{ name: contains(query.search) }, { email: contains(query.search) }] : undefined,
      };
      return paginate(query.page, tx.tradeContactPerson.findMany({
        where, ...pageWindow(query.page), orderBy: [{ name: 'asc' }, { id: 'asc' }], include: { contact: { select: { id: true, name: true } } },
      }), tx.tradeContactPerson.count({ where }));
    },
    detail: (tx, scope, id) => tx.tradeContactPerson.findUniqueOrThrow({ where: recordKey(scope, id) }),
    create: (tx, scope, input) => tx.tradeContactPerson.create({ data: { ...input, ...scope } }),
    update: (tx, scope, id, input) => tx.tradeContactPerson.update({ where: recordKey(scope, id), data: input }),
  },
  'categories': {
    module: 'catalog',
    table: 'CatalogCategory',
    list(tx, scope, query) {
      const where: Prisma.CatalogCategoryWhereInput = {
        ...scope, active: query.active,
        OR: query.search ? [{ name: contains(query.search) }, { code: contains(query.search) }] : undefined,
      };
      return paginate(query.page, tx.catalogCategory.findMany({
        where, ...pageWindow(query.page), orderBy: [{ name: 'asc' }, { id: 'asc' }],
      }), tx.catalogCategory.count({ where }));
    },
    detail: (tx, scope, id) => tx.catalogCategory.findUniqueOrThrow({ where: recordKey(scope, id) }),
    create: (tx, scope, input) => tx.catalogCategory.create({ data: { ...input, ...scope } }),
    update: (tx, scope, id, input) => tx.catalogCategory.update({ where: recordKey(scope, id), data: input }),
  },
  'units': {
    module: 'catalog',
    table: 'CatalogUnit',
    list(tx, scope, query) {
      const where: Prisma.CatalogUnitWhereInput = {
        ...scope, active: query.active,
        OR: query.search ? [{ name: contains(query.search) }, { code: contains(query.search) }] : undefined,
      };
      return paginate(query.page, tx.catalogUnit.findMany({
        where, ...pageWindow(query.page), orderBy: [{ name: 'asc' }, { id: 'asc' }],
      }), tx.catalogUnit.count({ where }));
    },
    detail: (tx, scope, id) => tx.catalogUnit.findUniqueOrThrow({ where: recordKey(scope, id) }),
    create: (tx, scope, input) => tx.catalogUnit.create({ data: { ...input, ...scope } }),
    update: (tx, scope, id, input) => tx.catalogUnit.update({ where: recordKey(scope, id), data: input }),
  },
  'product-families': {
    module: 'catalog',
    table: 'CatalogProductFamily',
    list(tx, scope, query) {
      const where: Prisma.CatalogProductFamilyWhereInput = {
        ...scope, active: query.active,
        OR: query.search ? [{ name: contains(query.search) }, { code: contains(query.search) }] : undefined,
      };
      return paginate(query.page, tx.catalogProductFamily.findMany({
        where, ...pageWindow(query.page), orderBy: [{ name: 'asc' }, { id: 'asc' }],
      }), tx.catalogProductFamily.count({ where }));
    },
    detail: (tx, scope, id) => tx.catalogProductFamily.findUniqueOrThrow({ where: recordKey(scope, id) }),
    create: (tx, scope, input) => tx.catalogProductFamily.create({ data: { ...input, ...scope } }),
    update: (tx, scope, id, input) => tx.catalogProductFamily.update({ where: recordKey(scope, id), data: input }),
  },
  'products': {
    module: 'catalog',
    table: 'CatalogProduct',
    list(tx, scope, query) {
      const where: Prisma.CatalogProductWhereInput = {
        ...scope, active: query.active, familyId: query.parentId,
        OR: query.search ? [{ name: contains(query.search) }, { sku: contains(query.search) }, { barcode: contains(query.search) }] : undefined,
      };
      return paginate(query.page, tx.catalogProduct.findMany({
        where, ...pageWindow(query.page), orderBy: [{ name: 'asc' }, { id: 'asc' }],
        include: { category: { select: { id: true, name: true } }, unit: { select: { id: true, name: true } }, family: true },
      }), tx.catalogProduct.count({ where }));
    },
    detail: (tx, scope, id) => tx.catalogProduct.findUniqueOrThrow({ where: recordKey(scope, id), include: { family: true } }),
    create: (tx, scope, input) => tx.catalogProduct.create({ data: { ...input, ...scope } }),
    update: (tx, scope, id, input) => tx.catalogProduct.update({ where: recordKey(scope, id), data: input }),
  },
  'conversions': {
    module: 'catalog',
    table: 'CatalogConversion',
    list(tx, scope, query) {
      const where: Prisma.CatalogConversionWhereInput = {
        ...scope, active: query.active, productId: query.parentId,
      };
      return paginate(query.page, tx.catalogConversion.findMany({
        where, ...pageWindow(query.page), orderBy: [{ id: 'asc' }], include: { product: { select: { id: true, name: true } }, unit: { select: { id: true, name: true } } },
      }), tx.catalogConversion.count({ where }));
    },
    detail: (tx, scope, id) => tx.catalogConversion.findUniqueOrThrow({ where: recordKey(scope, id) }),
    create: (tx, scope, input) => tx.catalogConversion.create({ data: { ...input, ...scope } }),
    update: (tx, scope, id, input) => tx.catalogConversion.update({ where: recordKey(scope, id), data: input }),
  },
  'price-lists': {
    module: 'catalog',
    table: 'CatalogPriceList',
    list(tx, scope, query) {
      const where: Prisma.CatalogPriceListWhereInput = {
        ...scope, active: query.active,
        OR: query.search ? [{ name: contains(query.search) }, { code: contains(query.search) }, { currency: contains(query.search) }] : undefined,
      };
      return paginate(query.page, tx.catalogPriceList.findMany({
        where, ...pageWindow(query.page), orderBy: [{ name: 'asc' }, { id: 'asc' }],
      }), tx.catalogPriceList.count({ where }));
    },
    detail: (tx, scope, id) => tx.catalogPriceList.findUniqueOrThrow({ where: recordKey(scope, id) }),
    create: (tx, scope, input) => tx.catalogPriceList.create({ data: { ...input, ...scope } }),
    update: (tx, scope, id, input) => tx.catalogPriceList.update({ where: recordKey(scope, id), data: input }),
  },
  'prices': {
    module: 'catalog',
    table: 'CatalogPrice',
    list(tx, scope, query) {
      const where: Prisma.CatalogPriceWhereInput = {
        ...scope, active: query.active, listId: query.parentId,
      };
      return paginate(query.page, tx.catalogPrice.findMany({
        where, ...pageWindow(query.page), orderBy: [{ id: 'asc' }], include: { product: { select: { id: true, name: true } }, list: { select: { id: true, name: true, currency: true } } },
      }), tx.catalogPrice.count({ where }));
    },
    detail: (tx, scope, id) => tx.catalogPrice.findUniqueOrThrow({ where: recordKey(scope, id) }),
    create: (tx, scope, input) => tx.catalogPrice.create({ data: { ...input, ...scope } }),
    update: (tx, scope, id, input) => tx.catalogPrice.update({ where: recordKey(scope, id), data: input }),
  },
};

export function masterStore(database: PrismaClient, actorId: string, scope: CompanyScope) {
  const { tenantId, companyId } = scope;
  function run<T>(module: Module, action: Action, task: (tx: Prisma.TransactionClient) => Promise<T>, lock = action !== 'view') {
    return organizationTransaction(database, actorId, async (tx) => {
      const [view, permission, features] = await Promise.all([
        organizationPermission(tx, tenantId, `${module}.view`, companyId),
        action === 'view' ? Promise.resolve(true) : organizationPermission(tx, tenantId, `${module}.${action}`, companyId),
        tx.$queryRaw<{ allowed: boolean }[]>`SELECT org_feature_permitted(${tenantId}::uuid, ${module}) AS allowed`,
      ]);
      if (!view || !permission || !features[0]?.allowed) throw new OrganizationError('unavailable');
      await tx.$queryRaw`SELECT set_config('erp.tenant_id', ${tenantId}, true), set_config('erp.company_id', ${companyId}, true)`;
      if (lock) await tx.$queryRaw`SELECT ledger_lock(${companyId}::uuid)::text`;
      return task(tx);
    });
  }

  const permits = (tx: Prisma.TransactionClient, permission: OrganizationPermission) =>
    organizationPermission(tx, tenantId, permission, companyId);

  async function inspectContacts(tx: Prisma.TransactionClient, contacts: ContactImportInput[]) {
    const counts = new Map<string, number>();
    for (const { code } of contacts) counts.set(code, (counts.get(code) ?? 0) + 1);
    const rows = counts.size ? await tx.tradeContact.findMany({
      where: { ...scope, code: { in: [...counts.keys()] } },
      select: { code: true, name: true, customer: true, supplier: true, email: true, phone: true,
        taxNumber: true, paymentDays: true, creditLimit: true, active: true },
    }) : [];
    const existingByCode = new Map(rows.map((row) => [row.code, row]));
    return contacts.map((input) => {
      if ((counts.get(input.code) ?? 0) > 1) return 'duplicate';
      const existing = existingByCode.get(input.code);
      if (!existing) return 'ready';
      const sameLimit = input.creditLimit === null ? existing.creditLimit === null : existing.creditLimit?.equals(input.creditLimit);
      return existing.active && sameLimit && existing.name === input.name && existing.customer === input.customer
        && existing.supplier === input.supplier && existing.email === input.email && existing.phone === input.phone
        && existing.taxNumber === input.taxNumber && existing.paymentDays === input.paymentDays ? 'existing' : 'conflict';
    });
  }

  async function inspectProducts(tx: Prisma.TransactionClient, products: ProductImportInput[]) {
    if (!products.length) return [];
    const skuCounts = new Map<string, number>();
    const barcodeCounts = new Map<string, number>();
    for (const { sku, barcode } of products) {
      skuCounts.set(sku, (skuCounts.get(sku) ?? 0) + 1);
      if (barcode) barcodeCounts.set(barcode, (barcodeCounts.get(barcode) ?? 0) + 1);
    }
    const [categories, units, existing] = await Promise.all([
      tx.catalogCategory.findMany({ where: { ...scope, active: true, code: { in: products.map(({ categoryCode }) => categoryCode) } },
        select: { id: true, code: true } }),
      tx.catalogUnit.findMany({ where: { ...scope, active: true, code: { in: products.map(({ unitCode }) => unitCode) } },
        select: { id: true, code: true } }),
      tx.catalogProduct.findMany({ where: { ...scope, OR: [
        { sku: { in: [...skuCounts.keys()] } }, { barcode: { in: [...barcodeCounts.keys()] } },
      ] }, select: { sku: true, name: true, kind: true, categoryId: true, unitId: true, barcode: true, active: true } }),
    ]);
    const categoriesByCode = new Map(categories.map(({ id, code }) => [code, id]));
    const unitsByCode = new Map(units.map(({ id, code }) => [code, id]));
    const existingBySku = new Map(existing.map((item) => [item.sku, item]));
    const existingByBarcode = new Map(existing.map((item) => [item.barcode, item]));
    return products.map(({ sku, name, kind, categoryCode, unitCode, barcode }) => {
      if ((skuCounts.get(sku) ?? 0) > 1) return { status: 'duplicate' } as const;
      if (barcode && (barcodeCounts.get(barcode) ?? 0) > 1) return { status: 'duplicateBarcode' } as const;
      const categoryId = categoriesByCode.get(categoryCode);
      const unitId = unitsByCode.get(unitCode);
      if (!categoryId || !unitId) return { status: 'missingReference', problems: [
        ...(!categoryId ? ['categoryCode'] : []), ...(!unitId ? ['unitCode'] : []),
      ] } as const;
      const assignedBarcode = barcode && existingByBarcode.get(barcode);
      if (assignedBarcode && assignedBarcode.sku !== sku) return { status: 'barcodeConflict' } as const;
      const item = existingBySku.get(sku);
      if (item) {
        const same = item.active && item.name === name && item.kind === kind && item.barcode === barcode
          && item.categoryId === categoryId && item.unitId === unitId;
        return { status: same ? 'existing' : 'conflict' } as const;
      }
      return { status: 'ready', data: { ...scope, sku, name, kind, categoryId, unitId, barcode } } as const;
    });
  }

  return {
    previewProductImport(products: ProductImportInput[]) {
      return run('catalog', 'create', async (tx) => {
        const result = await inspectProducts(tx, products);
        return result.map(({ status, problems }) => ({ status, problems }));
      }, false);
    },
    commitProductImport(products: ProductImportInput[]) {
      return run('catalog', 'create', async (tx) => {
        const result = await inspectProducts(tx, products);
        if (result.some(({ status }) => status !== 'ready' && status !== 'existing')) throw new OrganizationError('conflict');
        const ready = result.flatMap(({ data }) => data ? [data] : []);
        if (ready.length) await tx.catalogProduct.createMany({ data: ready });
        return { created: ready.length, existing: products.length - ready.length };
      });
    },
    previewContactImport(contacts: ContactImportInput[]) {
      return run('contacts', 'create', (tx) => inspectContacts(tx, contacts), false);
    },
    commitContactImport(contacts: ContactImportInput[]) {
      return run('contacts', 'create', async (tx) => {
        const states = await inspectContacts(tx, contacts);
        if (states.some((state) => state === 'duplicate' || state === 'conflict')) throw new OrganizationError('conflict');
        const ready = contacts.filter((_, index) => states[index] === 'ready');
        if (ready.length) await tx.tradeContact.createMany({ data: ready.map((input) => ({ ...input, ...scope })) });
        return { created: ready.length, existing: contacts.length - ready.length };
      });
    },
    productByBarcode(barcode: string) {
      return run('catalog', 'view', (tx) => tx.catalogProduct.findFirstOrThrow({ where: { ...scope, active: true, barcode }, include: { family: true } }));
    },

    list(key: MasterCollection, query: Query) {
      const { module, list } = collections[key];
      return run(module, 'view', async (tx) => {
        const [page, create, update] = await Promise.all([
          list(tx, scope, query), permits(tx, `${module}.create`), permits(tx, `${module}.update`),
        ]);
        return { ...page, capabilities: { create, update } };
      });
    },
    detail(key: MasterCollection, id: string) {
      const { module, table, detail } = collections[key];
      return run(module, 'view', async (tx) => {
        const row = await detail(tx, scope, id);
        const history = await tx.masterDataAudit.findMany({
          where: { ...scope, collection: table, recordId: id }, orderBy: { id: 'desc' }, take: 30,
          select: { actorId: true, action: true, at: true },
        });
        return { row, history };
      });
    },
    create<Key extends MasterCollection>(key: Key, data: Input[Key]) {
      const collection = collections[key];
      return run(collection.module, 'create', (tx) => collection.create(tx, scope, data));
    },
    update<Key extends MasterCollection>(key: Key, id: string, data: Partial<Input[Key]> & { active?: boolean }) {
      const collection = collections[key];
      return run(collection.module, 'update', (tx) => collection.update(tx, scope, id, data));
    },
  };
}
