import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const { Workbook } = createRequire(resolve(__dirname, '../apps/api/package.json'))('exceljs');

type Cell = string | number | boolean | Date | null | { formula: string; result: string };

export async function fillWorkbook(template: Buffer, ...rows: Cell[][]) {
  const workbook = new Workbook();
  await workbook.xlsx.load(template);
  const sheet = workbook.worksheets[0];
  for (const values of rows) {
    const row = sheet.addRow(values);
    values.forEach((value, index) => {
      if (value instanceof Date) row.getCell(index + 1).numFmt = 'yyyy-mm-dd';
    });
  }
  return Buffer.from(await workbook.xlsx.writeBuffer());
}
