import { parentPort, workerData } from 'node:worker_threads';
import ExcelJS from 'exceljs';
import { fromBufferPromise } from 'yauzl';

const allowedPart = /^(?:\[Content_Types\]\.xml|_rels\/\.rels|docProps\/(?:app|core|custom)\.xml|xl\/(?:workbook\.xml|_rels\/workbook\.xml\.rels|styles\.xml|sharedStrings\.xml|theme\/theme\d+\.xml|worksheets\/sheet\d+\.xml))$/;
const expandedLimit = 2 * 1024 * 1024;

async function validateArchive(buffer: Buffer) {
  const archive = await fromBufferPromise(buffer, { strictFileNames: true, validateEntrySizes: true });
  try {
    if (archive.entryCount > 48) throw new Error('Workbook has too many parts');
    const parts = new Set<string>();
    let expanded = 0;
    for await (const entry of archive.eachEntry()) {
      const name = entry.fileName;
      if (name.endsWith('/') && entry.uncompressedSize === 0) continue;
      if (!allowedPart.test(name) || parts.has(name) || expanded + entry.uncompressedSize > expandedLimit) {
        throw new Error('Unsupported workbook parts');
      }
      parts.add(name);
      const stream = await archive.openReadStreamPromise(entry);
      for await (const chunk of stream) {
        expanded += (chunk as Buffer).length;
        if (expanded > expandedLimit) throw new Error('Workbook is too large');
      }
    }
    if (Array.from(parts).filter((name) => name.startsWith('xl/worksheets/')).length !== 1) {
      throw new Error('Workbook must contain a single worksheet');
    }
  } finally {
    archive.close();
  }
}

function cellText(cell: ExcelJS.Cell) {
  if (cell.isMerged) throw new Error('Merged import cell');
  const value = cell.value;
  if (value === null || value === undefined) return '';
  if (typeof value === 'string' || typeof value === 'boolean') return String(value);
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (value instanceof Date && Number.isFinite(value.getTime()) && value.getTime() % 86_400_000 === 0) {
    return value.toISOString().slice(0, 10);
  }
  if (typeof value === 'object' && 'richText' in value) return value.richText.map(({ text }) => text).join('');
  throw new Error('Unsupported workbook cell');
}

async function workbookRows(bytes: Uint8Array, width: number) {
  const buffer = Buffer.from(bytes);
  await validateArchive(buffer);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Uint8Array.from(bytes).buffer);
  const [sheet] = workbook.worksheets;
  if (workbook.worksheets.length !== 1 || !sheet || sheet.state !== 'visible' || sheet.rowCount > 251) {
    throw new Error('Unsupported worksheet');
  }
  const rows: string[][] = [];
  sheet.eachRow((row) => {
    if (row.hidden || row.cellCount > width) throw new Error('Unsupported workbook row');
    const values = Array.from({ length: width }, (_, index) => cellText(row.getCell(index + 1)));
    if (values.some((value) => value.includes('\0'))) throw new Error('Invalid control character');
    if (values.some((value) => value.trim())) rows.push(values);
  });
  if (rows.length < 2 || Buffer.byteLength(JSON.stringify(rows)) > 65536) throw new Error('Workbook data is out of bounds');
  return rows;
}

const input = workerData as { bytes: Uint8Array; width: number };
parentPort?.once('message', () => {
  void workbookRows(input.bytes, input.width).then(
    (rows) => parentPort?.postMessage(rows),
    () => parentPort?.postMessage(null),
  );
});
parentPort?.postMessage('ready');
