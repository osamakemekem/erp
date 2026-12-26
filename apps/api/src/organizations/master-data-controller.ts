import {
  BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, Inject,
  NotFoundException, Param, Patch, Post, Query, Req,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import { masterCollections, masterStore, OrganizationError } from '@erp/database';
import { authService, readCookie, validate, type AuthRuntime } from '../auth/controller.js';
import { importRows, importTemplate } from './csv-import.js';

const id = z.uuid();
const collectionSchema = z.enum(masterCollections);
const scopeSchema = z.object({ tenantId: id, companyId: id });
const label = (size: number) => z.string().trim().min(1).max(size);
const optionalText = (size: number) => label(size).nullable().default(null);
const optionalId = id.nullable().default(null);
const code = (size: number) => label(size).toUpperCase().regex(/^[A-Z0-9][A-Z0-9_.-]*$/);
const name = label(120);
const money = z.string().regex(/^\d{1,15}(?:\.\d{1,4})?$/);
const active = z.boolean().default(true);
const email = z.email().max(254).nullable().default(null);
const currency = z.string().trim().toUpperCase().refine((value) => Intl.supportedValuesOf('currency').includes(value));

const schemas = {
  contacts: z.strictObject({
    name: label(160), code: code(32), email, phone: optionalText(32), taxNumber: optionalText(64),
    customer: z.boolean(), supplier: z.boolean(), paymentDays: z.number().int().min(0).max(365).default(0),
    creditLimit: money.nullable().default(null), receivableAccountId: optionalId, payableAccountId: optionalId, active,
  }).refine(({ customer, supplier, creditLimit, receivableAccountId, payableAccountId }) =>
    (customer || supplier) && (customer || (creditLimit === null && receivableAccountId === null)) &&
    (supplier || payableAccountId === null)),
  addresses: z.strictObject({
    contactId: id, label: label(80), line1: label(160), line2: optionalText(160), city: label(100),
    region: optionalText(100), postalCode: optionalText(20), country: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/), active,
  }),
  people: z.strictObject({ contactId: id, name, position: optionalText(100), email, phone: optionalText(32), active }),
  categories: z.strictObject({ code: code(32), name, active }),
  units: z.strictObject({ code: code(20), name, precision: z.number().int().min(0).max(6), active }),
  'product-families': z.strictObject({ code: code(32), name, active }),
  products: z.strictObject({
    name: label(160), sku: code(40), barcode: optionalText(64), kind: z.enum(['stockable', 'service']),
    categoryId: id, unitId: id, taxId: optionalId, revenueAccountId: optionalId, inventoryAccountId: optionalId, active,
    familyId: id.nullable().optional(),
    variantAttributes: z.record(z.string().regex(/^[a-z][a-z0-9_-]{0,31}$/), label(64)).optional(),
  }).refine(({ kind, inventoryAccountId }) => kind === 'stockable' || inventoryAccountId === null)
    .refine(({ familyId, variantAttributes }) => {
      if (familyId === undefined && variantAttributes === undefined) return true;
      const count = Object.keys(variantAttributes ?? {}).length;
      return familyId ? count > 0 && count <= 6 : count === 0;
    }),
  conversions: z.strictObject({
    productId: id, unitId: id, baseQuantity: z.string().regex(/^\d{1,13}(?:\.\d{1,6})?$/).refine((value) => /[1-9]/.test(value)), active,
  }),
  'price-lists': z.strictObject({ name, code: code(32), currency, active }),
  prices: z.strictObject({ listId: id, productId: id, amount: money, active }),
};
type WriteInput = z.output<(typeof schemas)[keyof typeof schemas]>;
const querySchema = z.strictObject({
  page: z.coerce.number().int().min(1).max(10000).default(1),
  search: label(120).optional(),
  status: z.enum(['active', 'archived', 'all']).default('active'),
  parentId: id.optional(),
});

const contactColumns = ['code', 'name', 'customer', 'supplier', 'email', 'phone', 'taxNumber', 'paymentDays', 'creditLimit'];
const productColumns = ['sku', 'name', 'kind', 'categoryCode', 'unitCode', 'barcode'];
const productImport = z.strictObject({
  sku: schemas.products.shape.sku, name: schemas.products.shape.name, kind: schemas.products.shape.kind,
  barcode: schemas.products.shape.barcode, categoryCode: code(32), unitCode: code(20),
});
function csvBoolean(value: string) {
  const normalized = value.toLowerCase();
  if (normalized === 'true') return true;
  if (normalized === 'false') return false;
}

async function contactImportRows(input: unknown, authorizeWorkbook: () => Promise<unknown>) {
  const rows = await importRows(input, contactColumns, authorizeWorkbook);
  return rows.map((columns, index) => {
    const row = index + 2;
    if (columns.length !== contactColumns.length) return { row, problems: ['columns'] };
    const [code, name, customer = '', supplier = '', email, phone, taxNumber, paymentDays = '', creditLimit] =
      columns.map((value) => value.trim());
    const parsed = schemas.contacts.safeParse({
      code, name, customer: csvBoolean(customer), supplier: csvBoolean(supplier),
      email: email || null, phone: phone || null, taxNumber: taxNumber || null,
      paymentDays: /^\d{1,3}$/.test(paymentDays) || !paymentDays ? Number(paymentDays) : NaN, creditLimit: creditLimit || null,
    });
    if (!parsed.success) return { row, problems: [...new Set(parsed.error.issues.map((issue) => String(issue.path[0] ?? 'roles')))] };
    return { row, contact: parsed.data };
  });
}

async function productImportRows(input: unknown, authorizeWorkbook: () => Promise<unknown>) {
  const rows = await importRows(input, productColumns, authorizeWorkbook);
  return rows.map((columns, index) => {
    const row = index + 2;
    if (columns.length !== productColumns.length) return { row, problems: ['columns'] };
    const [sku, name, kind, categoryCode, unitCode, barcode] = columns.map((value) => value.trim());
    const parsed = productImport.safeParse({ sku, name, kind, categoryCode, unitCode, barcode: barcode || null });
    if (!parsed.success) return { row, problems: [...new Set(parsed.error.issues.map((issue) => String(issue.path[0])))] };
    return { row, product: parsed.data };
  });
}

@ApiTags('Contacts and catalog')
@Controller('workspace/tenants/:tenantId/companies/:companyId/master')
export class MasterDataController {
  constructor(@Inject(authService) private readonly auth: AuthRuntime) {}

  @Get('products/by-barcode')
  barcode(@Req() request: Request, @Param() params: unknown, @Query() input: unknown) {
    return this.run(request, params, (store) => store.productByBarcode(validate(z.strictObject({ code: label(64) }), input).code));
  }

  @Get('contacts/import-template')
  contactImportTemplate(@Req() request: Request, @Param() params: unknown, @Query('format') format: unknown) {
    return this.run(request, params, async (store) => {
      await store.previewContactImport([]);
      return importTemplate(contactColumns, 'contacts-template', format);
    });
  }

  @Post('contacts/import-preview')
  @HttpCode(200)
  previewContacts(@Req() request: Request, @Param() params: unknown, @Body() input: unknown) {
    return this.run(request, params, async (store) => {
      const rows = await contactImportRows(input, () => store.previewContactImport([]));
      const states = await store.previewContactImport(rows.flatMap(({ contact }) => contact ? [contact] : []));
      let position = 0;
      const results = rows.map(({ row, contact, problems }) => contact
        ? { row, code: contact.code, name: contact.name, status: states[position++] }
        : { row, status: 'invalid', problems });
      return { rows: results, canImport: results.every(({ status }) => status === 'ready' || status === 'existing') };
    });
  }

  @Post('contacts/import')
  importContacts(@Req() request: Request, @Param() params: unknown, @Body() input: unknown) {
    return this.run(request, params, async (store) => {
      const rows = await contactImportRows(input, () => store.previewContactImport([]));
      const contacts = rows.map(({ contact }) => {
        if (!contact) throw new BadRequestException();
        return contact;
      });
      return store.commitContactImport(contacts);
    });
  }

  @Get('products/import-template')
  productImportTemplate(@Req() request: Request, @Param() params: unknown, @Query('format') format: unknown) {
    return this.run(request, params, async (store) => {
      await store.previewProductImport([]);
      return importTemplate(productColumns, 'products-template', format);
    });
  }

  @Post('products/import-preview')
  @HttpCode(200)
  previewProducts(@Req() request: Request, @Param() params: unknown, @Body() input: unknown) {
    return this.run(request, params, async (store) => {
      const rows = await productImportRows(input, () => store.previewProductImport([]));
      const states = await store.previewProductImport(rows.flatMap(({ product }) => product ? [product] : []));
      let position = 0;
      const results = rows.map(({ row, product, problems }) => product
        ? { row, code: product.sku, name: product.name, ...states[position++] }
        : { row, status: 'invalid', problems });
      return { rows: results, canImport: results.every(({ status }) => status === 'ready' || status === 'existing') };
    });
  }

  @Post('products/import')
  importProducts(@Req() request: Request, @Param() params: unknown, @Body() input: unknown) {
    return this.run(request, params, async (store) => {
      const rows = await productImportRows(input, () => store.previewProductImport([]));
      const products = rows.map(({ product }) => {
        if (!product) throw new BadRequestException();
        return product;
      });
      return store.commitProductImport(products);
    });
  }

  @Get(':collection')
  list(@Req() request: Request, @Param() params: unknown, @Param('collection') resource: string, @Query() input: unknown) {
    return this.run(request, params, (store) => {
      const { status, ...query } = validate(querySchema, input);
      return store.list(validate(collectionSchema, resource), { ...query, active: status === 'all' ? undefined : status === 'active' });
    });
  }

  @Get(':collection/:recordId')
  detail(@Req() request: Request, @Param() params: unknown, @Param('collection') resource: string, @Param('recordId') recordId: string) {
    return this.run(request, params, (store) => store.detail(validate(collectionSchema, resource), validate(id, recordId)));
  }

  @Post(':collection')
  create(@Req() request: Request, @Param() params: unknown, @Param('collection') resource: string, @Body() body: unknown) {
    return this.run(request, params, (store) => {
      const collection = validate(collectionSchema, resource);
      return store.create(collection, validate<WriteInput>(schemas[collection], body));
    });
  }

  @Patch(':collection/:recordId')
  edit(@Req() request: Request, @Param() params: unknown, @Param('collection') resource: string, @Param('recordId') recordId: string, @Body() body: unknown) {
    return this.run(request, params, (store) => {
      const collection = validate(collectionSchema, resource);
      return store.update(collection, validate(id, recordId), validate<WriteInput>(schemas[collection], body));
    });
  }

  @Patch(':collection/:recordId/status')
  status(@Req() request: Request, @Param() params: unknown, @Param('collection') resource: string, @Param('recordId') recordId: string, @Body() body: unknown) {
    return this.run(request, params, (store) =>
      store.update(validate(collectionSchema, resource), validate(id, recordId), validate(z.strictObject({ active: z.boolean() }), body)));
  }

  private async run<T>(request: Request, params: unknown, task: (store: ReturnType<typeof masterStore>) => Promise<T>) {
    const origin = request.get('origin');
    const read = request.method === 'GET';
    if ((!read || origin) && origin !== this.auth.origins.company) throw new ForbiddenException();
    if (!read && !request.is('application/json')) throw new BadRequestException();
    const session = await this.auth.sessions.lookup('company', readCookie(request, 'company_access'));
    const scope = validate(scopeSchema, params);
    try {
      return await task(masterStore(this.auth.database, session.identityId, scope));
    } catch (error) {
      if (error instanceof OrganizationError) {
        if (error.code === 'conflict') throw new ConflictException();
        throw new NotFoundException();
      }
      if (error instanceof Error && 'code' in error) {
        if (error.code === 'P2025') throw new NotFoundException();
        if (['P2002', 'P2003', 'P2004'].includes(String(error.code))) throw new ConflictException();
      }
      if (error instanceof Error && /code: "23514"/.test(error.message)) throw new ConflictException();
      throw error;
    }
  }
}
