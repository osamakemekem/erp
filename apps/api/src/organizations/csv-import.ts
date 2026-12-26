import { Worker } from 'node:worker_threads';
import { BadRequestException, HttpException, HttpStatus, Logger, ServiceUnavailableException, StreamableFile } from '@nestjs/common';
import { parseString } from '@fast-csv/parse';
import ExcelJS from 'exceljs';
import { z } from 'zod';
import { validate } from '../auth/controller.js';

const csvBody = z.strictObject({ csv: z.string().min(1).max(65536) });
const xlsxBody = z.strictObject({ xlsx: z.base64().min(1).max(174764) });
export const tabularImportBody = z.union([csvBody, xlsxBody]);
const maxImportRows = 250;
const workbookStartupTimeoutMs = 15_000;
const workbookReadTimeoutMs = 5_000;
const workbookLogger = new Logger('WorkbookImport');
let activeWorkbookReaders = 0;

class WorkbookWorkerUnavailable extends ServiceUnavailableException {
  constructor(readonly reason: 'startup' | 'deadline' | 'worker') { super(); }
}

export async function importTemplate(columns: string[], name: string, input: unknown) {
  const format = validate(z.enum(['csv', 'xlsx']).default('csv'), input);
  if (format === 'csv') {
    return new StreamableFile(Buffer.from(columns.join(',') + '\r\n'), {
      type: 'text/csv; charset=utf-8', disposition: 'attachment; filename="' + name + '.csv"',
    });
  }
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('ERP import', { views: [{ state: 'frozen', ySplit: 1 }] });
  sheet.columns = columns.map((header) => ({ header, width: Math.max(20, header.length + 4), style: { numFmt: '@' } }));
  sheet.getRow(1).font = { bold: true };
  return new StreamableFile(Buffer.from(await workbook.xlsx.writeBuffer()), {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', disposition: 'attachment; filename="' + name + '.xlsx"',
  });
}

async function readCsv(csv: string) {
  if (Buffer.byteLength(csv) > 65536 || csv.includes('\0')) throw new BadRequestException();
  return new Promise<string[][]>((resolve, reject) => {
    const records: string[][] = [];
    parseString<string[], string[]>(csv.replace(/^\uFEFF/, ''), { maxRows: maxImportRows + 2, ignoreEmpty: true })
      .on('data', (values: string[]) => records.push(values))
      .on('end', () => resolve(records))
      .on('error', () => reject(new BadRequestException()));
  });
}

async function readWorkbook(encoded: string, width: number) {
  const bytes = Buffer.from(encoded, 'base64');
  if (bytes.length > 128 * 1024 || bytes.toString('base64') !== encoded) throw new BadRequestException();
  if (activeWorkbookReaders >= 3) throw new HttpException('Workbook readers are busy', HttpStatus.TOO_MANY_REQUESTS);
  activeWorkbookReaders += 1;
  const started = performance.now();
  try {
    const worker = new Worker(new URL('./xlsx-import-worker.js', import.meta.url), {
      workerData: { bytes, width }, env: {}, execArgv: [],
      resourceLimits: { maxOldGenerationSizeMb: 48, maxYoungGenerationSizeMb: 8 },
    });
    try {
      return await new Promise<string[][]>((resolve, reject) => {
        let deadline = setTimeout(() => reject(new WorkbookWorkerUnavailable('startup')), workbookStartupTimeoutMs);
        worker.on('message', (result: 'ready' | string[][] | null) => {
          clearTimeout(deadline);
          if (result === 'ready') {
            deadline = setTimeout(() => reject(new WorkbookWorkerUnavailable('deadline')), workbookReadTimeoutMs);
            worker.postMessage('read');
          } else if (result) resolve(result);
          else reject(new BadRequestException());
        });
        worker.once('error', () => { clearTimeout(deadline); reject(new WorkbookWorkerUnavailable('worker')); });
        worker.once('exit', () => { clearTimeout(deadline); reject(new WorkbookWorkerUnavailable('worker')); });
      });
    } finally {
      await worker.terminate();
    }
  } catch (error) {
    if (error instanceof BadRequestException) throw error;
    const unavailable = error instanceof WorkbookWorkerUnavailable ? error : new WorkbookWorkerUnavailable('worker');
    workbookLogger.warn({ event: 'import.workbook.unavailable', reason: unavailable.reason, durationMs: Math.round(performance.now() - started) });
    throw unavailable;
  } finally {
    activeWorkbookReaders -= 1;
  }
}

export async function importRows(input: unknown, expectedColumns: string[], authorizeWorkbook: () => Promise<unknown>) {
  const source = validate(tabularImportBody, input);
  if ('xlsx' in source) await authorizeWorkbook();
  const [header, ...rows] = 'csv' in source ? await readCsv(source.csv) : await readWorkbook(source.xlsx, expectedColumns.length);
  if (header?.length !== expectedColumns.length || !header.every((key, index) => key === expectedColumns[index])
    || rows.length === 0 || rows.length > maxImportRows) throw new BadRequestException();
  return rows;
}
