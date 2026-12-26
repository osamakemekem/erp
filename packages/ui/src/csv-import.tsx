'use client';

import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { Text } from '@erp/i18n';
import { usePreferences } from './index';

const importStates = {
  ready: ['جاهز للاستيراد', 'Ready to import'],
  existing: ['موجود بالفعل', 'Already present'],
  duplicate: ['رمز مكرر في الملف', 'Duplicate code in file'],
  conflict: ['الرمز مستخدم ببيانات مختلفة', 'Code already has different data'],
  stockConflict: ['الأرصدة الافتتاحية غير متاحة لهذا الصنف والموقع', 'Opening stock is unavailable for this product and location'],
  invalid: ['حقول غير صالحة', 'Invalid fields'],
  duplicateBarcode: ['باركود مكرر في الملف', 'Duplicate barcode in file'],
  barcodeConflict: ['الباركود مستخدم لصنف آخر', 'Barcode already belongs to another product'],
  missingReference: ['مرجع غير متاح', 'Reference is unavailable'],
} satisfies Record<string, Text>;
type Column = 'name' | 'debit' | 'credit' | 'quantity' | 'value' | 'location' | 'traceCode' | 'kind' | 'sourceNumber' | 'sourceDate' | 'dueDate';
type ImportPreview = { canImport: boolean; problems?: string[]; totalDebit?: string; totalCredit?: string; totalValue?: string;
  receivables?: string; payables?: string;
  currency?: string; rows: (Partial<Record<Column, string>> & {
    row: number; code?: string; status: keyof typeof importStates; problems?: string[];
  })[] };
type ImportResult = { created: number; existing: number } | { id: string };
type ImportData = { csv: string } | { xlsx: string };
type DraftOptions = {
  controls: ReactNode;
  context: (form: FormData) => Record<string, string>;
  totals: (report: ImportPreview) => ReactNode;
  columns?: [Column, Text][];
  cellLabel?: (key: Column, value: string) => string;
  submitText?: Text;
  savedText?: Text;
};

class CsvImportError extends Error {
  constructor(readonly status: number) { super('CSV import request failed'); }
}

async function submitImport<T>(path: string, body: ImportData): Promise<T> {
  const response = await fetch(path, {
    cache: 'no-store', method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  if (!response.ok) throw new CsvImportError(response.status);
  return response.json();
}

async function importData(file: File): Promise<ImportData> {
  const isWorkbook = file.name.toLowerCase().endsWith('.xlsx');
  if (file.size > (isWorkbook ? 128 : 64) * 1024) throw new CsvImportError(400);
  const bytes = await file.arrayBuffer();
  if (isWorkbook) return { xlsx: btoa(Array.from(new Uint8Array(bytes), (byte) => String.fromCharCode(byte)).join('')) };
  try { return { csv: new TextDecoder('utf-8', { fatal: true }).decode(bytes) }; }
  catch { throw new CsvImportError(400); }
}

export function CsvImport({ id, path, filename, title, recordCode, fields, refresh, close, draft }: {
  id: string; path: string; filename: string; title: Text; recordCode: Text; fields: Record<string, Text>;
  refresh: () => void | Promise<void>; close: () => void; draft?: DraftOptions;
}) {
  const { t } = usePreferences();
  const [file, setFile] = useState<File>();
  const [preview, setPreview] = useState<{ body: ImportData; report: ImportPreview }>();
  const [saved, setSaved] = useState<ImportResult>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<number>();
  const draftRequest = useRef<{ contents: string; key: string }>(undefined);
  const columns: [Column, Text][] = draft?.columns ?? (draft
    ? [['debit', ['مدين', 'Debit']], ['credit', ['دائن', 'Credit']]]
    : [['name', ['الاسم', 'Name']]]);

  async function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || busy) return;
    const context = draft?.context(new FormData(event.currentTarget));
    setBusy(true); setError(undefined); setSaved(undefined); setPreview(undefined);
    try {
      const input = { ...context, ...await importData(file) };
      let body: ImportData & { idempotencyKey?: string } = input;
      if (draft) {
        const contents = JSON.stringify(input);
        if (draftRequest.current?.contents !== contents) draftRequest.current = { contents, key: crypto.randomUUID() };
        body = { ...input, idempotencyKey: draftRequest.current.key };
      }
      const report = await submitImport<ImportPreview>(path + '/import-preview', body);
      setPreview({ body, report });
    } catch (error) { setError(error instanceof CsvImportError ? error.status : 500); }
    finally { setBusy(false); }
  }

  async function commit() {
    if (!preview?.report.canImport || busy) return;
    setBusy(true); setError(undefined);
    try {
      const result = await submitImport<ImportResult>(path + '/import', preview.body);
      setSaved(result); setPreview(undefined);
      await refresh();
    } catch (error) {
      const status = error instanceof CsvImportError ? error.status : 500;
      setError(status);
      if (status === 409) setPreview(undefined);
    } finally { setBusy(false); }
  }

  function problemLabel(key: string) {
    if (key === 'columns') return t(['عدد الأعمدة', 'Column count']);
    return t(fields[key] ?? [key, key]);
  }

  return <section id={id} className="enterprise-form" aria-label={t(title)} aria-busy={busy}>
    <div className="enterprise-panel-title"><h4>{t(title)}</h4>
      <button type="button" className="button button-subtle" disabled={busy} onClick={close}>{t(['إغلاق', 'Close import'])}</button>
    </div>
    <form className="enterprise-stack" onSubmit={(event) => void review(event)}>
      {draft && <fieldset className="enterprise-fields" disabled={busy} onChange={() => {
        setPreview(undefined); setSaved(undefined); setError(undefined);
      }}>{draft.controls}</fieldset>}
      <div className="enterprise-actions">
        <a className="button button-subtle" href={path + '/import-template'} download={filename}>
          {t(['تنزيل قالب CSV', 'Download CSV template'])}
        </a>
        <a className="button button-subtle" href={path + '/import-template?format=xlsx'} download={filename.replace(/\.csv$/, '.xlsx')}>
          {t(['تنزيل قالب Excel', 'Download Excel template'])}
        </a>
        <label>{t(['ملف CSV أو Excel', 'CSV or Excel file'])}<input type="file" accept=".csv,text/csv,.xlsx" required disabled={busy} onChange={(event) => {
          setFile(event.currentTarget.files?.[0]); setPreview(undefined); setSaved(undefined); setError(undefined);
        }} /></label>
        <button type="submit" className="button button-subtle" disabled={!file || busy}>{t(['معاينة الملف', 'Preview file'])}</button>
      </div>
      <p>{t(['حتى 250 سجلاً. الحد 64 كيلوبايت لملف CSV بترميز UTF-8 و128 كيلوبايت لملف Excel بورقة واحدة.',
        'Up to 250 records. UTF-8 CSV files may be up to 64 KiB and single-sheet Excel files up to 128 KiB.'])}</p>
    </form>
    {error !== undefined && <div className="enterprise-alert" role="alert">{t(error === 400
      ? ['تحقق من القالب وترميز الملف وحجمه.', 'Check the template, file encoding, and size.']
      : error === 409 ? ['تغيرت السجلات. عاين الملف مرة أخرى.', 'The records have changed. Preview the file again.']
      : error === 429 ? ['معالجة ملفات Excel مشغولة. أعد المحاولة.', 'Excel import is busy. Try again.']
      : ['تعذر إتمام الاستيراد.', 'The import could not be completed.'])}</div>}
    {saved && <p role="status">{t('created' in saved ? [
      `تمت إضافة ${saved.created} وتجاوز ${saved.existing} من السجلات الموجودة.`,
      `Added ${saved.created}. Already present ${saved.existing}.`,
    ] : draft?.savedText ?? ['حُفظ قيد افتتاحي مسودة للمراجعة.', 'Opening journal draft saved for review.'])}</p>}
    {preview && <>
      {draft?.totals(preview.report)}
      <div className="enterprise-table-wrap"><table className="enterprise-table" aria-label={t(['معاينة الاستيراد', 'Import preview'])}>
        <thead><tr><th scope="col">{t(['السجل', 'Record'])}</th><th scope="col">{t(recordCode)}</th>
          {columns.map(([key, label]) => <th scope="col" key={key}>{t(label)}</th>)}<th scope="col">{t(['الحالة', 'Status'])}</th></tr></thead>
        <tbody>{preview.report.rows.map((row) => <tr key={row.row}>
          <td>{row.row}</td><td dir="ltr">{row.code ?? '—'}</td>
          {columns.map(([key]) => <td dir="auto" key={key}>{row[key] ? draft?.cellLabel?.(key,row[key]) ?? row[key] : '—'}</td>)}
          <td>{t(importStates[row.status])}{row.problems?.length ? <small> · {row.problems.map(problemLabel).join(t(['، ', ', ']))}</small> : null}</td>
        </tr>)}</tbody>
      </table></div>
      <div className="enterprise-actions"><button type="button" className="button button-solid"
        disabled={busy || !preview.report.canImport} onClick={() => void commit()}>{t(draft
          ? draft.submitText ?? ['إنشاء قيد مسودة', 'Create journal draft'] : ['تأكيد الاستيراد', 'Confirm import'])}</button></div>
    </>}
  </section>;
}
