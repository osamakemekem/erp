import {
  BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, Inject,
  NotFoundException, Param, Post, Query, Req,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import { OrganizationError, treasuryStore } from '@erp/database';
import { authService, readCookie, validate, type AuthRuntime } from '../auth/controller.js';
import { importRows, importTemplate, tabularImportBody } from './csv-import.js';

const id = z.uuid();
const scope = z.object({ tenantId:id,companyId:id });
const name = z.string().trim().min(1).max(120);
const code = z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9_-]{0,23}$/);
const reference = z.strictObject({ idempotencyKey:id,date:z.iso.date(),reference:name });
const page = z.strictObject({ page:z.coerce.number().int().min(1).max(10000).default(1) });
const account = z.strictObject({ code,name,kind:z.enum(['cash','bank']),ledgerAccountId:id,branchId:id.nullable().default(null) });
const method = z.strictObject({ code,name,kind:z.enum(['cash','bankTransfer','cheque','card']) });
const amount = z.string().regex(/^\d{1,16}(?:\.\d{1,4})?$/).refine((value) => /[1-9]/.test(value));
const transfer = reference.extend({
  sourceId:id,destinationId:id,methodId:id,journalId:id,
  amount,
});
const settlement = reference.extend({
  kind:z.enum(['collection','payment','expense','receipt']),accountId:id,methodId:id,journalId:id,
  offsetAccountId:id.nullable().default(null),amount,
  allocations:z.array(z.strictObject({ documentId:id,amount })).max(100).default([]),
});
const open = page.extend({ kind:z.enum(['collection','payment']),date:z.iso.date(),search:z.string().trim().max(120).default('') });
const signedAmount = z.string().regex(/^-?\d{1,16}(?:\.\d{1,4})?$/);
const openingColumns = ['kind','contactCode','sourceNumber','sourceDate','dueDate','amount'];
const openingHeader = reference.extend({ journalId:id,clearingAccountId:id });
const [openingCsv,openingXlsx] = tabularImportBody.options;
const openingBody = z.union([openingCsv.extend(openingHeader.shape),openingXlsx.extend(openingHeader.shape)]);
const openingLine = z.strictObject({
  kind:z.enum(['receivable','payable']),contactCode:z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9_.-]{0,31}$/),
  sourceNumber:name.max(100),sourceDate:z.iso.date(),dueDate:z.iso.date(),amount:signedAmount.refine((value) => /[1-9]/.test(value)),
}).refine(({ sourceDate,dueDate }) => dueDate >= sourceDate,{ path:['dueDate'] });

async function openingRows(source: z.output<typeof tabularImportBody>, authorizeWorkbook: () => Promise<unknown>) {
  return (await importRows(source,openingColumns,authorizeWorkbook)).map((columns,index) => {
    const row = index + 2;
    if (columns.length !== openingColumns.length) return { row,problems:['columns'] };
    const [kind,contactCode,sourceNumber,sourceDate,dueDate,amount] = columns.map((column) => column.trim());
    const result = openingLine.safeParse({ kind,contactCode,sourceNumber,sourceDate,dueDate,amount });
    if (!result.success) return { row,problems:[...new Set(result.error.issues.map((issue) => String(issue.path[0])))] };
    return { row,line:{ row,...result.data } };
  });
}
const bank = z.strictObject({
  accountId:id,start:z.iso.date(),end:z.iso.date(),opening:signedAmount,closing:signedAmount,reference:name,idempotencyKey:id,
  lines:z.array(z.strictObject({ ledgerLineId:id,date:z.iso.date(),amount:signedAmount,reference:name })).max(200),
});
const closing = z.strictObject({
  accountId:id,date:z.iso.date(),count:z.string().regex(/^\d{1,16}(?:\.\d{1,4})?$/),note:name,idempotencyKey:id,
});
const cashOptions = page.extend({ accountId:id,date:z.iso.date(),search:z.string().trim().max(120).default('') });
const parties = z.strictObject({ kind:z.enum(['collection','payment']),search:z.string().trim().max(120).default('') });
const statement = page.extend({ kind:z.enum(['collection','payment']),contactId:id,from:z.iso.date(),to:z.iso.date() })
  .refine(({ from,to }) => from <= to);

@ApiTags('Treasury')
@Controller('workspace/tenants/:tenantId/companies/:companyId/treasury')
export class TreasuryController {
  constructor(@Inject(authService) private readonly auth: AuthRuntime) {}

  @Get('setup')
  setup(@Req() request: Request, @Param() params: unknown) {
    return this.run(request,params,(store) => store.setup());
  }

  @Get('transfers')
  transfers(@Req() request: Request, @Param() params: unknown, @Query() query: unknown) {
    return this.run(request,params,(store) => store.list(validate(page,query).page));
  }

  @Get('opening-items')
  openingBatches(@Req() request: Request, @Param() params: unknown, @Query() query: unknown) {
    return this.run(request,params,(store) => store.openingBatches(validate(page,query).page));
  }

  @Get('opening-items/import-template')
  openingTemplate(@Req() request: Request, @Param() params: unknown, @Query('format') format: unknown) {
    return this.run(request,params,async (store) => {
      await store.openingImportTemplate();
      return importTemplate(openingColumns,'opening-items-template',format);
    });
  }

  @Post('opening-items/import-preview')
  @HttpCode(200)
  previewOpening(@Req() request: Request, @Param() params: unknown, @Body() input: unknown) {
    return this.run(request,params,async (store) => {
      const { date,reference,idempotencyKey,journalId,clearingAccountId,...source } = validate(openingBody,input);
      const rows = await openingRows(source,() => store.openingImportTemplate());
      const plan = await store.previewOpening({ date,reference,idempotencyKey,journalId,clearingAccountId },rows.flatMap(({ line }) => line ? [line] : []));
      let index = 0;
      return { ...plan,canImport:plan.canImport && rows.every(({ line }) => line),rows: rows.map(({ row,line,problems }) => (
        line ? plan.rows[index++] : { row,status:'invalid',problems }
      )) };
    });
  }

  @Post('opening-items/import')
  stageOpening(@Req() request: Request, @Param() params: unknown, @Body() input: unknown) {
    return this.run(request,params,async (store) => {
      const { date,reference,idempotencyKey,journalId,clearingAccountId,...source } = validate(openingBody,input);
      const items = (await openingRows(source,() => store.openingImportTemplate())).map(({ line }) => {
        if (!line) throw new BadRequestException();
        return line;
      });
      return store.stageOpening({ date,reference,idempotencyKey,journalId,clearingAccountId },items);
    });
  }

  @Get('opening-items/:id')
  openingBatch(@Req() request: Request, @Param() params: unknown, @Param('id') item: unknown) {
    return this.run(request,params,(store) => store.openingBatch(validate(id,item)));
  }

  @Post('opening-items/:id/post')
  @HttpCode(200)
  postOpening(@Req() request: Request, @Param() params: unknown, @Param('id') item: unknown) {
    return this.run(request,params,(store) => store.finishOpening(validate(id,item),false));
  }

  @Post('opening-items/:id/cancel')
  @HttpCode(200)
  cancelOpening(@Req() request: Request, @Param() params: unknown, @Param('id') item: unknown) {
    return this.run(request,params,(store) => store.finishOpening(validate(id,item),true));
  }

  @Post('accounts')
  account(@Req() request: Request, @Param() params: unknown, @Body() input: unknown) {
    return this.run(request,params,(store) => store.createAccount(validate(account,input)));
  }

  @Post('methods')
  method(@Req() request: Request, @Param() params: unknown, @Body() input: unknown) {
    return this.run(request,params,(store) => store.createMethod(validate(method,input)));
  }

  @Post('transfers')
  transfer(@Req() request: Request, @Param() params: unknown, @Body() input: unknown) {
    return this.run(request,params,(store) => store.transfer(validate(transfer,input)));
  }

  @Post('transfers/:id/reverse')
  reverse(@Req() request: Request, @Param() params: unknown, @Param('id') item: unknown, @Body() input: unknown) {
    return this.run(request,params,(store) => store.reverse(validate(id,item),validate(reference,input)));
  }

  @Get('open')
  open(@Req() request: Request, @Param() params: unknown, @Query() query: unknown) {
    return this.run(request,params,(store) => {
      const data = validate(open,query);
      return store.open(data.kind,data.date,data.search,data.page);
    });
  }

  @Get('settlements')
  settlements(@Req() request: Request, @Param() params: unknown, @Query() query: unknown) {
    return this.run(request,params,(store) => store.settlements(validate(page,query).page));
  }

  @Post('settlements')
  settle(@Req() request: Request, @Param() params: unknown, @Body() input: unknown) {
    return this.run(request,params,(store) => store.settle(validate(settlement,input)));
  }

  @Post('settlements/:id/reverse')
  reverseSettlement(@Req() request: Request, @Param() params: unknown, @Param('id') item: unknown, @Body() input: unknown) {
    return this.run(request,params,(store) => store.reverseSettlement(validate(id,item),validate(reference,input)));
  }

  @Get('cash-controls')
  cashControls(@Req() request: Request, @Param() params: unknown) {
    return this.run(request,params,(store) => store.cashControls());
  }

  @Get('cash-control-options')
  cashOptions(@Req() request: Request, @Param() params: unknown, @Query() input: unknown) {
    return this.run(request,params,(store) => {
      const data = validate(cashOptions,input);
      return store.cashOptions(data.accountId,data.date,data.search,data.page);
    });
  }

  @Post('reconciliations')
  reconcile(@Req() request: Request, @Param() params: unknown, @Body() input: unknown) {
    return this.run(request,params,(store) => store.reconcile(validate(bank,input)));
  }

  @Post('cash-closings')
  cashClose(@Req() request: Request, @Param() params: unknown, @Body() input: unknown) {
    return this.run(request,params,(store) => store.closeCash(validate(closing,input)));
  }

  @Get('statement-parties')
  parties(@Req() request: Request, @Param() params: unknown, @Query() input: unknown) {
    return this.run(request,params,(store) => {
      const data = validate(parties,input);
      return store.parties(data.kind,data.search);
    });
  }

  @Get('statements')
  statement(@Req() request: Request, @Param() params: unknown, @Query() input: unknown) {
    return this.run(request,params,(store) => {
      const data = validate(statement,input);
      return store.statement(data.kind,data.contactId,data.from,data.to,data.page);
    });
  }

  private async run<T>(request: Request, params: unknown, operation: (store: ReturnType<typeof treasuryStore>) => Promise<T>) {
    const origin = request.get('origin');
    const read = request.method === 'GET';
    if ((!read || origin) && origin !== this.auth.origins.company) throw new ForbiddenException();
    if (!read && !request.is('application/json')) throw new BadRequestException();
    const session = await this.auth.sessions.lookup('company',readCookie(request,'company_access'));
    try {
      return await operation(treasuryStore(this.auth.database,session.identityId,validate(scope,params)));
    } catch (error) {
      if (error instanceof OrganizationError) throw new NotFoundException();
      if (error instanceof Error && 'code' in error) {
        if (error.code === 'P2025') throw new NotFoundException();
        if (['P2002','P2003','P2004'].includes(String(error.code))) throw new ConflictException();
        if (error.code === 'P2010' && 'meta' in error && error.meta && typeof error.meta === 'object' && 'code' in error.meta) {
          if (error.meta.code === '42501') throw new NotFoundException();
          if (['23514','23503','23505','23502','22003'].includes(String(error.meta.code))) throw new ConflictException();
        }
      }
      throw error;
    }
  }
}
