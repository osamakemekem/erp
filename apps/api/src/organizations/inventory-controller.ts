import {
  BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, Inject,
  NotFoundException, Param, Patch, Post, Query, Req,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import { inventoryStore, OrganizationError } from '@erp/database';
import { authService, readCookie, validate, type AuthRuntime } from '../auth/controller.js';
import { importRows, importTemplate, tabularImportBody } from './csv-import.js';
import { traceInputs } from './stock-trace-input.js';

const id = z.uuid();
const scopeSchema = z.object({ tenantId: id, companyId: id });
const optionalId = id.nullable().default(null);
const name = z.string().trim().min(1).max(120);
const code = z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9_-]{0,31}$/);
const quantity = z.string().regex(/^\d{1,15}(?:\.\d{1,6})?$/).refine((value) => /[1-9]/.test(value));
const onHand = z.string().regex(/^\d{1,15}(?:\.\d{1,6})?$/);
const value = z.string().regex(/^\d{1,16}(?:\.\d{1,4})?$/);
const active = z.boolean().default(true);
const warehouse = z.strictObject({ name, code, branchId: optionalId, active });
const location = z.strictObject({ name, code, warehouseId: id, active });
const page = z.coerce.number().int().min(1).max(10000).default(1);
const reportQuery = z.strictObject({ page, productId: id.optional(), locationId: id.optional() });
const documentQuery = z.strictObject({ page, status: z.enum(['draft','posted','cancelled']).optional() });
const line = z.strictObject({ productId: id, unitId: id, quantity, sourceId: optionalId, destinationId: optionalId,
  reservationId: optionalId, originalLineId: optionalId, inboundValue: value.nullable().default(null), traceInputs,
}).refine(({ sourceId, destinationId }) => Boolean(sourceId || destinationId) && (!sourceId || !destinationId || sourceId !== destinationId));
const header = z.strictObject({
  date: z.iso.date(), reference: z.string().trim().min(1).max(80), notes: z.string().trim().min(1).max(500).nullable().default(null),
});
const draft = header.extend({
  idempotencyKey: id, kind: z.enum(['receipt','delivery','transfer','adjustment','receiptReturn','deliveryReturn']),
  lines: z.array(line).min(1).max(100),
});
const openingColumns = ['sku', 'warehouseCode', 'locationCode', 'quantity', 'inboundValue', 'traceCode', 'expiresOn'];
const openingHeader = header.extend({ idempotencyKey: id });
const [openingCsv, openingXlsx] = tabularImportBody.options;
const openingBody = z.union([openingCsv.extend(openingHeader.shape), openingXlsx.extend(openingHeader.shape)]);
const openingLine = z.strictObject({
  sku: name.max(40).toUpperCase().regex(/^[A-Z0-9][A-Z0-9_.-]*$/),
  warehouseCode: code, locationCode: code, quantity, inboundValue: value,
  traceCode: name.max(64).nullable(), expiresOn: z.iso.date().nullable(),
}).refine(({ traceCode, expiresOn }) => traceCode !== null || expiresOn === null, { path: ['expiresOn'] });

async function openingRows(source: z.output<typeof tabularImportBody>, authorizeWorkbook: () => Promise<unknown>) {
  const rows = await importRows(source, openingColumns, authorizeWorkbook);
  return rows.map((columns, index) => {
    const row = index + 2;
    if (columns.length !== openingColumns.length) return { row, problems: ['columns'] };
    const [sku, warehouseCode, locationCode, quantity, inboundValue, traceCode, expiresOn] = columns.map((column) => column.trim());
    const result = openingLine.safeParse({ sku, warehouseCode, locationCode, quantity, inboundValue,
      traceCode: traceCode || null, expiresOn: expiresOn || null });
    if (!result.success) return { row, problems: [...new Set(result.error.issues.map((issue) => String(issue.path[0])))] };
    return { row, line: { row, ...result.data } };
  });
}
const reservation = z.strictObject({ idempotencyKey: id, productId: id, locationId: id, quantity });
const count = z.strictObject({ idempotencyKey: id, productId: id, locationId: id, date: z.iso.date(),
  reference: z.string().trim().min(1).max(80), expected: onHand, counted: onHand, inboundValue: value.nullable().default(null), traceInputs });
const reorder = z.strictObject({ productId: id, locationId: id, minimum: quantity, target: quantity, active });

@ApiTags('Inventory')
@Controller('workspace/tenants/:tenantId/companies/:companyId/inventory')
export class InventoryController {
  constructor(@Inject(authService) private readonly auth: AuthRuntime) {}

  @Get('setup')
  setup(@Req() request: Request, @Param() params: unknown) {
    return this.run(request, params, (store) => store.setup());
  }

  @Get('opening-stock/import-template')
  openingTemplate(@Req() request: Request, @Param() params: unknown, @Query('format') format: unknown) {
    return this.run(request, params, async (store) => {
      await store.openingImportTemplate();
      return importTemplate(openingColumns, 'opening-stock-template', format);
    });
  }

  @Post('opening-stock/import-preview')
  @HttpCode(200)
  previewOpening(@Req() request: Request, @Param() params: unknown, @Body() input: unknown) {
    return this.run(request, params, async (store) => {
      const { date, reference, notes, idempotencyKey, ...source } = validate(openingBody, input);
      const rows = await openingRows(source, () => store.openingImportTemplate());
      const plan = await store.previewOpeningImport({ date, reference, notes, idempotencyKey }, rows.flatMap(({ line }) => line ? [line] : []));
      let index = 0;
      return { ...plan, canImport: plan.canImport && rows.every(({ line }) => line), rows: rows.map(({ row, line, problems }) => (
        line ? plan.rows[index++] : { row, status: 'invalid', problems }
      )) };
    });
  }

  @Post('opening-stock/import')
  importOpening(@Req() request: Request, @Param() params: unknown, @Body() input: unknown) {
    return this.run(request, params, async (store) => {
      const { date, reference, notes, idempotencyKey, ...source } = validate(openingBody, input);
      const lines = (await openingRows(source, () => store.openingImportTemplate())).map(({ line }) => {
        if (!line) throw new BadRequestException();
        return line;
      });
      return store.commitOpeningImport({ date, reference, notes, idempotencyKey }, lines);
    });
  }

  @Get('products')
  products(@Req() request: Request, @Param() params: unknown, @Query() input: unknown) {
    return this.run(request, params, (store) => {
      const options = validate(z.strictObject({
        search: z.string().trim().max(120).default(''),
        ids: z.string().transform((value) => value.split(',')).pipe(z.array(id).min(1).max(100)).optional(),
      }), input);
      return store.products(options.search, options.ids ?? []);
    });
  }

  @Get('products/by-barcode')
  barcode(@Req() request: Request, @Param() params: unknown, @Query() input: unknown) {
    return this.run(request, params, (store) => store.productByBarcode(validate(z.strictObject({
      code: z.string().trim().min(1).max(64),
    }), input).code));
  }

  @Get('products/:id/cost-method')
  costMethod(@Req() request: Request, @Param() params: unknown, @Param('id') item: string) {
    return this.run(request, params, (store) => store.costMethod(validate(id, item)));
  }

  @Patch('products/:id/cost-method')
  updateCostMethod(@Req() request: Request, @Param() params: unknown, @Param('id') item: string, @Body() body: unknown) {
    return this.run(request, params, (store) => store.costMethod(validate(id, item),
      validate(z.strictObject({ method: z.enum(['weightedAverage','fifo']) }), body).method));
  }

  @Get('products/:id/tracking-mode')
  trackingMode(@Req() request: Request, @Param() params: unknown, @Param('id') item: string) {
    return this.run(request, params, (store) => store.trackingMode(validate(id, item)));
  }

  @Patch('products/:id/tracking-mode')
  updateTrackingMode(@Req() request: Request, @Param() params: unknown, @Param('id') item: string, @Body() body: unknown) {
    return this.run(request, params, (store) => store.trackingMode(validate(id, item),
      validate(z.strictObject({ mode: z.enum(['none','lot','serial']) }), body).mode));
  }

  @Get('tracking-balances')
  trackingBalances(@Req() request: Request, @Param() params: unknown, @Query() input: unknown) {
    return this.run(request, params, (store) => store.trackingBalances(validate(reportQuery.extend({
      code: name.max(64).optional(), expiry: z.enum(['all','expired','expiring']).default('all'),
    }), input)));
  }

  @Get('tracking-history')
  trackingHistory(@Req() request: Request, @Param() params: unknown, @Query() input: unknown) {
    return this.run(request, params, (store) => store.trackingHistory(validate(reportQuery.extend({ code: name.max(64).optional() }), input)));
  }

  @Post('warehouses')
  warehouse(@Req() request: Request, @Param() params: unknown, @Body() body: unknown) {
    return this.run(request, params, (store) => store.warehouse(validate(warehouse, body)));
  }

  @Patch('warehouses/:id')
  editWarehouse(@Req() request: Request, @Param() params: unknown, @Param('id') item: string, @Body() body: unknown) {
    return this.run(request, params, (store) => store.warehouse(validate(warehouse, body), validate(id, item)));
  }

  @Post('locations')
  location(@Req() request: Request, @Param() params: unknown, @Body() body: unknown) {
    return this.run(request, params, (store) => store.location(validate(location, body)));
  }

  @Patch('locations/:id')
  editLocation(@Req() request: Request, @Param() params: unknown, @Param('id') item: string, @Body() body: unknown) {
    return this.run(request, params, (store) => store.location(validate(location, body), validate(id, item)));
  }

  @Get('balances')
  balances(@Req() request: Request, @Param() params: unknown, @Query() input: unknown) {
    return this.run(request, params, (store) => store.balances(validate(reportQuery, input)));
  }

  @Get('valuation')
  valuation(@Req() request: Request, @Param() params: unknown, @Query() input: unknown) {
    return this.run(request, params, (store) => store.valuation(validate(reportQuery.omit({ locationId: true }), input)));
  }

  @Get('receipt-aging')
  receiptAging(@Req() request: Request, @Param() params: unknown, @Query() input: unknown) {
    return this.run(request, params, (store) => store.receiptAging(validate(reportQuery, input)));
  }

  @Get('inactivity')
  inactivity(@Req() request: Request, @Param() params: unknown, @Query() input: unknown) {
    const query = reportQuery.extend({ minimumDays: z.coerce.number().int().min(0).max(36500).default(30) });
    return this.run(request, params, (store) => store.inactivity(validate(query, input)));
  }

  @Get('movements')
  movements(@Req() request: Request, @Param() params: unknown, @Query() input: unknown) {
    return this.run(request, params, (store) => store.movements(validate(reportQuery, input)));
  }

  @Get('counts')
  counts(@Req() request: Request, @Param() params: unknown, @Query() input: unknown) {
    return this.run(request, params, (store) => store.counts(validate(reportQuery, input)));
  }

  @Post('counts')
  count(@Req() request: Request, @Param() params: unknown, @Body() body: unknown) {
    return this.run(request, params, (store) => store.countStock(validate(count, body)));
  }

  @Get('reorder-rules')
  reorderRules(@Req() request: Request, @Param() params: unknown, @Query() input: unknown) {
    return this.run(request, params, (store) => store.reorderRules(validate(reportQuery, input)));
  }

  @Get('low-stock-alerts')
  lowAlerts(@Req() request: Request, @Param() params: unknown, @Query() input: unknown) {
    return this.run(request, params, (store) => store.lowAlerts(validate(reportQuery.extend({
      state: z.enum(['open','resolved','all']).default('open'),
    }), input)));
  }

  @Patch('low-stock-alerts/:id/read')
  readLowAlert(@Req() request: Request, @Param() params: unknown, @Param('id') item: string) {
    return this.run(request, params, (store) => store.readLowAlert(validate(id, item)));
  }

  @Post('reorder-rules')
  reorderRule(@Req() request: Request, @Param() params: unknown, @Body() body: unknown) {
    return this.run(request, params, (store) => store.reorderRule(validate(reorder, body)));
  }

  @Patch('reorder-rules/:id')
  editReorderRule(@Req() request: Request, @Param() params: unknown, @Param('id') item: string, @Body() body: unknown) {
    return this.run(request, params, (store) => store.reorderRule(validate(reorder, body), validate(id, item)));
  }

  @Get('reservations')
  reservations(@Req() request: Request, @Param() params: unknown, @Query() input: unknown) {
    return this.run(request, params, (store) => store.reservations(validate(reportQuery, input)));
  }

  @Post('reservations')
  reserve(@Req() request: Request, @Param() params: unknown, @Body() body: unknown) {
    return this.run(request, params, (store) => store.reserve(validate(reservation, body)));
  }

  @Patch('reservations/:id/release')
  release(@Req() request: Request, @Param() params: unknown, @Param('id') item: string) {
    return this.run(request, params, (store) => store.release(validate(id, item)));
  }

  @Get('documents')
  documents(@Req() request: Request, @Param() params: unknown, @Query() input: unknown) {
    return this.run(request, params, (store) => {
      const options = validate(documentQuery, input);
      return store.documents(options.page, options.status);
    });
  }

  @Get('documents/:id')
  document(@Req() request: Request, @Param() params: unknown, @Param('id') item: string) {
    return this.run(request, params, (store) => store.document(validate(id, item)));
  }

  @Post('documents')
  draft(@Req() request: Request, @Param() params: unknown, @Body() body: unknown) {
    return this.run(request, params, (store) => store.draft(validate(draft, body)));
  }

  @Patch('documents/:id')
  edit(@Req() request: Request, @Param() params: unknown, @Param('id') item: string, @Body() body: unknown) {
    return this.run(request, params, (store) => store.edit(validate(id, item), validate(header, body)));
  }

  @Patch('documents/:id/post')
  post(@Req() request: Request, @Param() params: unknown, @Param('id') item: string) {
    return this.run(request, params, (store) => store.post(validate(id, item)));
  }

  @Patch('documents/:id/cancel')
  cancel(@Req() request: Request, @Param() params: unknown, @Param('id') item: string) {
    return this.run(request, params, (store) => store.cancel(validate(id, item)));
  }

  private async run<T>(request: Request, params: unknown, task: (store: ReturnType<typeof inventoryStore>) => Promise<T>) {
    const origin = request.get('origin');
    const read = request.method === 'GET';
    if ((!read || origin) && origin !== this.auth.origins.company) throw new ForbiddenException();
    if (!read && !request.is('application/json')) throw new BadRequestException();
    const session = await this.auth.sessions.lookup('company', readCookie(request, 'company_access'));
    const scope = validate(scopeSchema, params);
    try {
      return await task(inventoryStore(this.auth.database, session.identityId, scope));
    } catch (error) {
      if (error instanceof OrganizationError) {
        if (error.code === 'conflict') throw new ConflictException();
        throw new NotFoundException();
      }
      if (error instanceof Error && 'code' in error) {
        if (error.code === 'P2025') throw new NotFoundException();
        if (['P2002', 'P2003', 'P2004'].includes(String(error.code))) throw new ConflictException();
        if (error.code === 'P2010' && 'meta' in error && error.meta && typeof error.meta === 'object' && 'code' in error.meta) {
          if (error.meta.code === '42501') throw new NotFoundException();
          if (['23514', '23503', '23505', '22003'].includes(String(error.meta.code))) throw new ConflictException();
        }
      }
      if (error instanceof Error && /code: "23514"/.test(error.message)) throw new ConflictException();
      throw error;
    }
  }
}
