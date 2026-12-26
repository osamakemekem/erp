import {
  BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, Inject,
  NotFoundException, Param, Patch, Post, Query, Req,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import { ledgerStore, OrganizationError } from '@erp/database';
import { authService, readCookie, validate, type AuthRuntime } from '../auth/controller.js';
import { importRows, importTemplate, tabularImportBody } from './csv-import.js';

const id = z.uuid();
const scopeSchema = z.object({ tenantId: id, companyId: id });
const name = z.string().trim().min(1).max(120);
const code = z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9_-]{0,19}$/);
const date = z.iso.date();
const currency = z.string().trim().toUpperCase().refine((value) => Intl.supportedValuesOf('currency').includes(value));
const rateNumber = z.string().regex(/^\d{1,10}(?:\.\d{1,10})?$/).refine((value) => /[1-9]/.test(value));
const amount = z.string().regex(/^\d{1,16}(?:\.\d{1,4})?$/);
const tax = z.strictObject({ name, code,
  percent: z.string().regex(/^\d{1,3}(?:\.\d{1,6})?$/).refine((value) => Number(value) <= 100),
  inclusive: z.boolean(), active: z.boolean(),
});
const accountType = z.enum(['asset', 'liability', 'equity', 'revenue', 'expense']);
const account = z.strictObject({
  name, code, type: accountType,
  parentId: id.nullable(), postable: z.boolean(),
});
const journal = z.strictObject({ name, code, type: z.enum(['general', 'opening', 'sales', 'purchases', 'bank', 'cash', 'inventory']) });
const line = z.strictObject({ accountId: id, debit: amount, credit: amount, costCenterId: id.nullable().optional() })
  .refine(({ debit, credit }) => /[1-9]/.test(debit) !== /[1-9]/.test(credit));
const document = z.strictObject({
  journalId: id, date, currency,
  description: z.string().trim().min(1).max(250),
  lines: z.array(line).min(2).max(500),
});
const openingColumns = ['accountCode', 'debit', 'credit', 'costCenterCode'];
const openingHeader = document.pick({ journalId: true, date: true, description: true }).extend({ idempotencyKey: id });
const [openingCsv, openingXlsx] = tabularImportBody.options;
const openingBody = z.union([openingCsv.extend(openingHeader.shape), openingXlsx.extend(openingHeader.shape)]);
const openingLine = z.strictObject({ accountCode: code, debit: amount, credit: amount, costCenterCode: code.nullable() })
  .refine(({ debit, credit }) => /[1-9]/.test(debit) !== /[1-9]/.test(credit));

async function openingRows(source: z.output<typeof tabularImportBody>, authorizeWorkbook: () => Promise<unknown>) {
  return (await importRows(source, openingColumns, authorizeWorkbook)).map((columns, index) => {
    const row = index + 2;
    if (columns.length !== openingColumns.length) return { row, problems: ['columns'] };
    const [accountCode, debit, credit, costCenterCode] = columns.map((value) => value.trim());
    const result = openingLine.safeParse({ accountCode, debit: debit || '0', credit: credit || '0', costCenterCode: costCenterCode || null });
    if (!result.success) return { row, problems: [...new Set(result.error.issues.map((issue) => String(issue.path[0] ?? 'amount')))] };
    return { row, line: { row, ...result.data } };
  });
}
const range = z.strictObject({ from: date, to: date }).refine(({ from, to }) => from <= to);
const page = z.coerce.number().int().min(1).max(10000).default(1);
const postingPurpose = z.enum(['receivables','payables','salesRevenue','stockAsset','goodsReceived','costOfSales','inputTax','outputTax','cash','roundingGain','roundingLoss','stockAdjustmentGain','stockAdjustmentLoss','purchaseServiceExpense','purchaseVarianceGain','purchaseVarianceLoss','stockOpeningClearing']);

@ApiTags('Accounting')
@Controller('workspace/tenants/:tenantId/companies/:companyId/ledger')
export class LedgerController {
  constructor(@Inject(authService) private readonly auth: AuthRuntime) {}

  @Get('setup')
  setup(@Req() request: Request, @Param() params: unknown) {
    return this.run(request, params, (store) => store.setup());
  }

  @Post('groups')
  group(@Req() request: Request, @Param() params: unknown, @Body() body: unknown) {
    return this.run(request, params, (store) => store.addGroup(validate(z.strictObject({ name, code, type: accountType }), body)));
  }

  @Post('cost-centers')
  center(@Req() request: Request, @Param() params: unknown, @Body() body: unknown) {
    return this.run(request, params, (store) => store.addCenter(validate(z.strictObject({ name, code }), body)));
  }

  @Patch('accounts/:recordId/classification')
  classification(@Req() request: Request, @Param() params: unknown, @Param('recordId') item: string, @Body() body: unknown) {
    return this.run(request, params, (store) => store.classifyAccount(validate(id, item), validate(z.strictObject({
      groupId: id.nullable(), cashFlowClass: z.enum(['operating', 'investing', 'financing']).nullable(),
    }), body)));
  }

  @Post('budgets')
  budget(@Req() request: Request, @Param() params: unknown, @Body() body: unknown) {
    return this.run(request, params, (store) => store.saveBudget(validate(z.strictObject({
      periodId: id, ledgerAccountId: id, costCenterId: id.nullable(), amount,
    }), body)));
  }

  @Get('budgets')
  budgets(@Req() request: Request, @Param() params: unknown, @Query() input: unknown) {
    return this.run(request, params, (store) => store.budgetReport(validate(z.strictObject({ periodId: id }), input).periodId));
  }

  @Get('cash-flow')
  cashFlow(@Req() request: Request, @Param() params: unknown, @Query() input: unknown) {
    return this.run(request, params, (store) => {
      const { from, to } = validate(range, input);
      return store.cashFlow(from, to);
    });
  }

  @Post('accounts')
  account(@Req() request: Request, @Param() params: unknown, @Body() body: unknown) {
    return this.run(request, params, (store) => store.addAccount(validate(account, body)));
  }

  @Patch('accounts/:recordId')
  editAccount(@Req() request: Request, @Param() params: unknown, @Param('recordId') item: string, @Body() body: unknown) {
    return this.run(request, params, (store) => store.changeAccount(validate(id, item), validate(z.strictObject({ name, active: z.boolean() }), body)));
  }

  @Post('journals')
  journal(@Req() request: Request, @Param() params: unknown, @Body() body: unknown) {
    return this.run(request, params, (store) => store.addJournal(validate(journal, body)));
  }

  @Post('years')
  year(@Req() request: Request, @Param() params: unknown, @Body() body: unknown) {
    return this.run(request, params, (store) => store.addYear(validate(z.strictObject({ name, start: date }), body)));
  }

  @Post('years/:recordId/close')
  closeYear(@Req() request: Request, @Param() params: unknown, @Param('recordId') item: string, @Body() body: unknown) {
    const config = z.strictObject({ journalId: id.optional(), retainedEarningsId: id.optional() })
      .refine(({ journalId, retainedEarningsId }) => Boolean(journalId) === Boolean(retainedEarningsId));
    return this.run(request, params, (store) => {
      const { journalId, retainedEarningsId } = validate(config, body ?? {});
      return store.closeYear(validate(id, item), journalId && retainedEarningsId ? { journalId, retainedEarningsId } : undefined);
    });
  }

  @Get('years/:recordId/close-preview')
  yearClosePreview(@Req() request: Request, @Param() params: unknown, @Param('recordId') item: string) {
    return this.run(request, params, (store) => store.yearClosePreview(validate(id, item)));
  }

  @Post('periods/:recordId/close')
  closePeriod(@Req() request: Request, @Param() params: unknown, @Param('recordId') item: string) {
    return this.run(request, params, (store) => store.closePeriod(validate(id, item)));
  }

  @Post('rates')
  rate(@Req() request: Request, @Param() params: unknown, @Body() body: unknown) {
    return this.run(request, params, (store) => store.rate(validate(z.strictObject({
      currency, date, rate: rateNumber, source: z.string().trim().min(1).max(80),
    }), body)));
  }

  @Post('taxes')
  tax(@Req() request: Request, @Param() params: unknown, @Body() body: unknown) {
    return this.run(request, params, (store) => store.tax(validate(tax, body)));
  }

  @Patch('posting-accounts/:purpose')
  mapping(@Req() request: Request, @Param() params: unknown, @Param('purpose') purpose: string, @Body() body: unknown) {
    return this.run(request, params, (store) => store.setPostingAccount(validate(postingPurpose, purpose),
      validate(z.strictObject({ accountId: id }), body).accountId));
  }

  @Get('entries')
  entries(@Req() request: Request, @Param() params: unknown, @Query('page') input: unknown) {
    return this.run(request, params, (store) => store.entries(validate(page, input)));
  }

  @Get('opening-balances/import-template')
  openingTemplate(@Req() request: Request, @Param() params: unknown, @Query('format') format: unknown) {
    return this.run(request, params, async (store) => {
      await store.openingImportTemplate();
      return importTemplate(openingColumns, 'opening-balances-template', format);
    });
  }

  @Post('opening-balances/import-preview')
  @HttpCode(200)
  previewOpening(@Req() request: Request, @Param() params: unknown, @Body() input: unknown) {
    return this.run(request, params, async (store) => {
      const { journalId, date, description, idempotencyKey, ...source } = validate(openingBody, input);
      const header = { journalId, date, description, idempotencyKey };
      const rows = await openingRows(source, () => store.openingImportTemplate());
      const plan = await store.previewOpeningImport(header, rows.flatMap(({ line }) => line ? [line] : []));
      let index = 0;
      return { ...plan, canImport: plan.canImport && rows.every(({ line }) => line), rows: rows.map(({ row, line, problems }) => (
        line ? plan.rows[index++] : { row, status: 'invalid', problems }
      )) };
    });
  }

  @Post('opening-balances/import')
  importOpening(@Req() request: Request, @Param() params: unknown, @Body() input: unknown) {
    return this.run(request, params, async (store) => {
      const { journalId, date, description, idempotencyKey, ...source } = validate(openingBody, input);
      const header = { journalId, date, description, idempotencyKey };
      const lines = (await openingRows(source, () => store.openingImportTemplate())).map(({ line }) => {
        if (!line) throw new BadRequestException();
        return line;
      });
      return store.commitOpeningImport(header, lines);
    });
  }

  @Post('entries')
  draft(@Req() request: Request, @Param() params: unknown, @Body() body: unknown) {
    return this.run(request, params, (store) => store.draft(validate(document.extend({ idempotencyKey: id }), body)));
  }

  @Patch('entries/:recordId')
  edit(@Req() request: Request, @Param() params: unknown, @Param('recordId') item: string, @Body() body: unknown) {
    return this.run(request, params, (store) => store.editDraft(validate(id, item), validate(document, body)));
  }

  @Post('entries/:recordId/post')
  post(@Req() request: Request, @Param() params: unknown, @Param('recordId') item: string) {
    return this.run(request, params, (store) => store.post(validate(id, item)));
  }

  @Post('entries/:recordId/reverse')
  reverse(@Req() request: Request, @Param() params: unknown, @Param('recordId') item: string, @Body() body: unknown) {
    return this.run(request, params, (store) => store.reverse(validate(id, item), validate(z.strictObject({ date, idempotencyKey: id }), body)));
  }

  @Get('reports')
  reports(@Req() request: Request, @Param() params: unknown, @Query() input: unknown) {
    return this.run(request, params, (store) => {
      const { from, to } = validate(range, input);
      return store.report(from, to);
    });
  }

  @Get('accounts/:recordId/activity')
  activity(@Req() request: Request, @Param() params: unknown, @Param('recordId') item: string, @Query() input: unknown) {
    return this.run(request, params, (store) => {
      const query = validate(range.safeExtend({ page }), input);
      return store.accountActivity(validate(id, item), query.from, query.to, query.page);
    });
  }

  private async run<T>(request: Request, params: unknown, task: (store: ReturnType<typeof ledgerStore>) => Promise<T>) {
    const origin = request.get('origin');
    const read = request.method === 'GET';
    if ((!read || origin) && origin !== this.auth.origins.company) throw new ForbiddenException();
    if (!read && !request.is('application/json')) throw new BadRequestException();
    const session = await this.auth.sessions.lookup('company', readCookie(request, 'company_access'));
    const scope = validate(scopeSchema, params);
    try {
      return await task(ledgerStore(this.auth.database, session.identityId, scope));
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
