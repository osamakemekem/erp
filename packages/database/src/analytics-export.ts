import { createRequire } from 'node:module';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import type { AnalyticsResult } from './analytics.js';

type Format = 'csv' | 'xlsx' | 'pdf';
const contentTypes: Record<Format,string> = { csv: 'text/csv; charset=utf-8',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',pdf: 'application/pdf' };
const columns = { date: 'Date',code: 'Code',label: 'Description',status: 'Status',branch: 'Branch ID',
  bucket: 'Group',count: 'Count',amount: 'Amount',quantity: 'Quantity' } as const;
type Column = keyof typeof columns;
const balance: Column[] = ['amount','quantity'];
const require = createRequire(import.meta.url);

function csvCell(value: unknown,field: Column) {
  let text = value == null ? '' : String(value);
  // Spreadsheet imports may ignore leading whitespace and ASCII control characters.
  let start = 0;
  while (start < text.length && (text.charCodeAt(start) < 32 || /\s/.test(text.charAt(start)))) start++;
  if (!balance.includes(field) && /^[=+\-@]/.test(text.slice(start))) text = "'" + text;
  return '"' + text.replaceAll('"','""') + '"';
}

function excelCell(value: unknown,field: Column) {
  if (value == null) return null;
  const text = String(value);
  if ((balance.includes(field) || field === 'count') && /^-?\d+(?:\.\d+)?$/.test(text) && text.replace(/[^0-9]/g,'').length <= 15) {
    return Number(text);
  }
  return text;
}

export async function renderAnalyticsExport(result: AnalyticsResult,format: Format) {
  const grouped = result.rows.some((row) => row.bucket !== undefined);
  const fields: Column[] = grouped ? ['bucket','count','amount','quantity'] : ['date','code','label','status','branch','amount','quantity'];
  const headings = fields.map((key) => key === 'amount' ? 'Amount ' + result.currency : columns[key]);
  let body: Buffer;
  if (format === 'csv') {
    const records = result.rows.map((row) => fields.map((key) => csvCell(row[key],key)).join(','));
    body = Buffer.from('\uFEFF' + [headings.join(','),...records].join('\r\n') + '\r\n');
  } else if (format === 'xlsx') {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('ERP report',{ views: [{ state: 'frozen',ySplit: 1 }] });
    sheet.columns = headings.map((header,index) => ({ header,width: fields[index] === 'label' ? 42 : 21 }));
    sheet.getRow(1).font = { bold: true };
    for (const row of result.rows) sheet.addRow(fields.map((field) => excelCell(row[field],field)));
    body = Buffer.from(await workbook.xlsx.writeBuffer());
  } else {
    const pdf = new PDFDocument({ size: 'A4',margin: 45,info: { Title: 'ERP report' } });
    const chunks: Buffer[] = [];
    const done = new Promise<Buffer>((resolve,reject) => {
      pdf.on('data',(chunk: Buffer) => chunks.push(chunk));
      pdf.on('end',() => resolve(Buffer.concat(chunks)));
      pdf.on('error',reject);
    });
    pdf.registerFont('Arabic',require.resolve('@fontsource/ibm-plex-sans-arabic/files/ibm-plex-sans-arabic-arabic-400-normal.woff'));
    pdf.font('Helvetica-Bold').fontSize(17).text('ERP report');
    pdf.font('Helvetica').fontSize(10).text(`${result.rows.length} of ${result.total} rows · ${result.currency}`).moveDown();
    for (const row of result.rows) {
      const line = fields.map((field) => String(row[field] ?? '')).join('   |   ');
      if (/[\u0600-\u06ff]/.test(line)) {
        // Keep Latin values in their own runs so both font subsets retain their glyphs.
        const spans = line.split(/([\u0600-\u06ff]+(?:[ \u0600-\u06ff]*[\u0600-\u06ff])?)/u).filter(Boolean);
        spans.forEach((span,index) => pdf.font(/[\u0600-\u06ff]/.test(span) ? 'Arabic' : 'Helvetica')
          .fontSize(9).text(span,{ continued: index < spans.length - 1 }));
      } else pdf.font('Helvetica').fontSize(9).text(line);
      pdf.moveDown(0.4);
    }
    pdf.end();
    body = await done;
  }
  return { body,contentType: contentTypes[format],filename: 'erp-report.' + format };
}
