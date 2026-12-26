'use client';

import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { Text } from '@erp/i18n';
import { usePreferences } from './index';
import { CsvImport } from './csv-import';

type Group = 'contacts' | 'catalog';
type Resource = 'contacts' | 'addresses' | 'people' | 'categories' | 'units' | 'products' | 'product-families' | 'conversions' | 'price-lists' | 'prices';
type Reference = { id: string; name: string; code?: string; sku?: string; type?: string; active?: boolean; postable?: boolean };
type Cell = string | boolean | number | Reference | Record<string, string> | null | undefined;
type Row = Record<string, Cell> & { id: string; active: boolean };
type History = { action: string; at: string };
type Page = { rows: Row[]; total: number; page: number; pageSize: number; capabilities: { create: boolean; update: boolean } };
type LedgerOptions = { accounts: Reference[]; taxes: Reference[] };
type Field = {
  key: string; title: Text; kind?: 'flag' | 'integer' | 'decimal' | 'email' | 'lookup' | 'finance' | 'choice';
  optional?: boolean; max?: number; digits?: number; resource?: Resource;
  account?: 'asset' | 'liability' | 'revenue'; choices?: [string, Text][]; preset?: string | number;
};
type Section = { title: Text; fields: Field[]; columns: string[] };

const code: Field = { key: 'code', title: ['الرمز', 'Code'], max: 32 };
const name: Field = { key: 'name', title: ['الاسم', 'Name'], max: 120 };
const email: Field = { key: 'email', title: ['البريد الإلكتروني', 'Email'], kind: 'email', max: 254, optional: true };
const phone: Field = { key: 'phone', title: ['الهاتف', 'Phone'], optional: true, max: 32 };
const contact: Field = { key: 'contactId', title: ['جهة الاتصال', 'Contact'], resource: 'contacts', kind: 'lookup' };
const unit: Field = { key: 'unitId', title: ['الوحدة', 'Unit'], kind: 'lookup', resource: 'units' };
const product: Field = { key: 'productId', title: ['الصنف', 'Product'], kind: 'lookup', resource: 'products' };
const productKinds: [string, Text][] = [['stockable', ['مخزني', 'Stockable']], ['service', ['خدمة', 'Service']]];
const sections: Record<Resource, Section> = {
  contacts: { title: ['العملاء والموردون', 'Customers and suppliers'], columns: ['code', 'name', 'email', 'customer', 'supplier'], fields: [
    code, { ...name, max: 160 }, email, phone,
    { key: 'taxNumber', title: ['الرقم الضريبي', 'Tax number'], optional: true, max: 64 },
    { key: 'customer', title: ['عميل', 'Customer'], kind: 'flag' },
    { key: 'supplier', title: ['مورد', 'Supplier'], kind: 'flag' },
    { key: 'paymentDays', title: ['مهلة السداد بالأيام', 'Payment term in days'], kind: 'integer', max: 365, preset: 0 },
    { key: 'creditLimit', title: ['حد الائتمان', 'Credit limit'], kind: 'decimal', optional: true },
    { key: 'receivableAccountId', title: ['حساب الذمم المدينة', 'Receivables account'], kind: 'finance', account: 'asset', optional: true },
    { key: 'payableAccountId', title: ['حساب الذمم الدائنة', 'Payables account'], kind: 'finance', account: 'liability', optional: true },
  ] },
  addresses: { title: ['العناوين', 'Addresses'], columns: ['label', 'contact', 'city', 'country'], fields: [
    contact, { key: 'label', title: ['وصف العنوان', 'Address label'], max: 80 },
    { key: 'line1', title: ['العنوان', 'Address line 1'], max: 160 },
    { key: 'line2', title: ['تكملة العنوان', 'Address line 2'], max: 160, optional: true },
    { key: 'city', title: ['المدينة', 'City'], max: 100 },
    { key: 'region', title: ['المحافظة', 'Region'], max: 100, optional: true },
    { key: 'postalCode', title: ['الرمز البريدي', 'Postal code'], max: 20, optional: true },
    { key: 'country', title: ['رمز البلد', 'Country code'], max: 2, preset: 'EG' },
  ] },
  people: { title: ['الأشخاص', 'Contact people'], columns: ['name', 'contact', 'email', 'phone'], fields: [
    contact, name, { key: 'position', title: ['المنصب', 'Position'], max: 100, optional: true }, email, phone,
  ] },
  categories: { title: ['الفئات', 'Categories'], columns: ['code', 'name'], fields: [code, name] },
  units: { title: ['وحدات القياس', 'Units of measure'], columns: ['code', 'name', 'precision'], fields: [
    { ...code, max: 20 }, name, { key: 'precision', title: ['المنازل العشرية', 'Decimal places'], kind: 'integer', max: 6, preset: 0 },
  ] },
  'product-families': { title: ['عائلات الأصناف', 'Product families'], columns: ['code', 'name'], fields: [code, name] },
  products: { title: ['الأصناف', 'Products'], columns: ['sku', 'name', 'kind', 'category', 'unit', 'family'], fields: [
    { key: 'sku', title: ['رمز الصنف', 'SKU'], max: 40 }, { ...name, max: 160 },
    { key: 'barcode', title: ['الباركود', 'Barcode'], max: 64, optional: true },
    { key: 'kind', title: ['نوع الصنف', 'Product type'], kind: 'choice', choices: productKinds },
    { key: 'categoryId', title: ['الفئة', 'Category'], kind: 'lookup', resource: 'categories' },
    { ...unit, title: ['الوحدة الأساسية', 'Base unit'] },
    { key: 'familyId', title: ['عائلة الصنف', 'Product family'], kind: 'lookup', resource: 'product-families', optional: true },
    { key: 'taxId', title: ['الضريبة', 'Tax'], kind: 'finance', optional: true },
    { key: 'revenueAccountId', title: ['حساب الإيراد', 'Revenue account'], kind: 'finance', account: 'revenue', optional: true },
    { key: 'inventoryAccountId', title: ['حساب المخزون', 'Inventory account'], kind: 'finance', account: 'asset', optional: true },
  ] },
  conversions: { title: ['تحويلات الوحدات', 'Unit conversions'], columns: ['product', 'unit', 'baseQuantity'], fields: [
    product, unit, { key: 'baseQuantity', title: ['الكمية بالوحدة الأساسية', 'Quantity in base unit'], kind: 'decimal', digits: 6 },
  ] },
  'price-lists': { title: ['قوائم الأسعار', 'Price lists'], columns: ['code', 'name', 'currency'], fields: [
    code, name, { key: 'currency', title: ['العملة', 'Currency'], max: 3 },
  ] },
  prices: { title: ['الأسعار', 'Prices'], columns: ['list', 'product', 'amount'], fields: [
    { key: 'listId', title: ['قائمة الأسعار', 'Price list'], kind: 'lookup', resource: 'price-lists' }, product,
    { key: 'amount', title: ['السعر بالوحدة الأساسية', 'Price per base unit'], kind: 'decimal' },
  ] },
};

const resources: Record<Group, Resource[]> = {
  contacts: ['contacts', 'addresses', 'people'],
  catalog: ['products', 'product-families', 'categories', 'units', 'conversions', 'price-lists', 'prices'],
};
const archived: Text = ['مؤرشف', 'Archived'];
const enabled: Text = ['نشط', 'Active'];
const statusLabel: Text = ['الحالة', 'Status'];
const titles: Record<string, Text> = {
  contact: contact.title, unit: unit.title, product: product.title, category: ['الفئة', 'Category'], list: ['قائمة الأسعار', 'Price list'],
  family: ['عائلة الصنف', 'Product family'],
};
const errors: Record<number, Text> = {
  400: ['راجع البيانات المدخلة.', 'Review the entered values.'],
  401: ['انتهت جلسة الدخول.', 'Your session has expired.'],
  404: ['السجل أو الصلاحية غير متاح.', 'The record or permission is unavailable.'],
  409: ['يتعارض الطلب مع سجل أو مرجع موجود.', 'The request conflicts with an existing record or reference.'],
};
const auditEvents: Record<string, Text> = {
  created: ['أُنشئ', 'Created'], updated: ['حُدّث', 'Updated'], archived, restored: ['استُعيد', 'Restored'],
};
const token = (item: Reference) => [item.code ?? item.sku, item.name].filter(Boolean).join(' · ');
const isReference = (value: Cell): value is Reference => Boolean(value && typeof value === 'object' && 'id' in value && 'name' in value);
const attributes = (value: Cell) => value && typeof value === 'object'
  ? Object.entries(value).map(([key, attribute]) => [key, String(attribute)] as const) : [];
const valueText = (value: Cell) => typeof value === 'string' || typeof value === 'number' ? String(value) : '';
class MasterError extends Error {
  constructor(readonly status: number) { super('Master data request failed'); }
}
async function request<T>(path: string, signal?: AbortSignal, data?: { method: string; body: object }): Promise<T> {
  const response = await fetch('/workspace-api' + path, {
    cache: 'no-store', signal, method: data?.method,
    headers: data ? { 'content-type': 'application/json' } : undefined,
    body: data ? JSON.stringify(data.body) : undefined,
  });
  if (!response.ok) throw new MasterError(response.status);
  return response.json();
}

const importTitles = {
  contacts: ['استيراد جهات الاتصال', 'Import contacts'],
  products: ['استيراد الأصناف', 'Import products'],
} satisfies Record<string, Text>;

function ReferencePicker({ id, field, base, initial, initialLabel }: {
  id: string; field: Field; base: string; initial: string; initialLabel: Cell;
}) {
  const { t } = usePreferences();
  const [query, setQuery] = useState('');
  const [value, setValue] = useState(initial);
  const [labels, setLabels] = useState<Reference[]>([]);
  const [problem, setProblem] = useState(false);
  const [chosen, setChosen] = useState(isReference(initialLabel) ? token(initialLabel) : initial);
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const search = query.trim() ? '?search=' + encodeURIComponent(query.trim()) : '';
      void request<Page>(base + '/' + field.resource + search, controller.signal).then(({ rows }) => {
        setLabels(rows.map((row) => ({ id: row.id, name: valueText(row.name), code: valueText(row.code), sku: valueText(row.sku) })));
        setProblem(false);
      }).catch(() => { if (!controller.signal.aborted) setProblem(true); });
    }, 200);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [base, field.resource, query]);
  return <div className="master-lookup">
    <label htmlFor={id + '-search'}>{t(['بحث', 'Find']) + ' ' + t(field.title)}</label>
    <input id={id + '-search'} type="search" value={query} maxLength={120} onChange={(event) => setQuery(event.target.value)} />
    <label htmlFor={id}>{t(field.title)}</label>
    <select name={field.key} id={id} required={!field.optional} value={value} onChange={(event) => {
      setValue(event.target.value); setChosen(event.target.selectedOptions[0]?.textContent ?? '');
    }}>
      <option value="">{t(['اختر سجلاً', 'Select a record'])}</option>
      {value && !labels.some((row) => row.id === value) && <option value={value}>{chosen}</option>}
      {labels.map((row) => <option key={row.id} value={row.id}>{token(row)}</option>)}
    </select>
    {problem && <small role="alert">{t(['تعذر البحث عن السجلات.', 'Could not search records.'])}</small>}
  </div>;
}

function MasterField({ field, row, base, finance, currency }: {
  field: Field; row?: Row; base: string; finance?: LedgerOptions; currency: string;
}) {
  const { t } = usePreferences();
  const id = useId();
  const value = valueText(row?.[field.key] ?? field.preset ?? (field.key === 'currency' ? currency : ''));
  if (field.kind === 'lookup') return <ReferencePicker id={id} field={field} base={base} initial={value}
    initialLabel={row?.[field.key.slice(0, -2)]} />;
  if (field.kind === 'flag') return <label className="platform-check" htmlFor={id}>
    <input name={field.key} id={id} type="checkbox" defaultChecked={row?.[field.key] === true} />{t(field.title)}
  </label>;
  if (field.kind === 'finance' && !finance) return value
    ? <input type="hidden" name={field.key} value={value} />
    : null;
  if (field.kind === 'finance' || field.kind === 'choice') {
    const options: [string, string][] = field.kind === 'choice' ? field.choices!.map(([key, title]) => [key, t(title)]) :
      (field.account ? finance!.accounts.filter((account) => account.active && account.postable && account.type === field.account) : finance!.taxes.filter((tax) => tax.active))
        .map((option) => [option.id, token(option)]);
    return <div className="master-lookup"><label htmlFor={id}>{t(field.title)}</label>
      <select id={id} name={field.key} defaultValue={value} required={!field.optional}>
        <option value="">{t(field.optional ? ['بدون', 'None'] : ['اختر قيمة', 'Select a value'])}</option>
        {value && !options.some(([key]) => key === value) && <option value={value}>{value}</option>}
        {options.map(([key, title]) => <option key={key} value={key}>{title}</option>)}
      </select></div>;
  }
  return <div className="master-lookup"><label htmlFor={id}>{t(field.title)}</label>
    <input id={id} name={field.key} defaultValue={value} required={!field.optional}
      type={field.kind === 'integer' ? 'number' : field.kind === 'email' ? 'email' : 'text'}
      min={field.kind === 'integer' ? 0 : undefined} max={field.kind === 'integer' ? field.max : undefined}
      inputMode={field.kind === 'decimal' ? 'decimal' : undefined} maxLength={field.kind === 'integer' ? undefined : field.max}
      pattern={field.kind === 'decimal' ? '[0-9]+([.][0-9]{1,' + (field.digits ?? 4) + '})?' : undefined} /></div>;
}

function VariantFields({ row, disabled }: { row?: Row; disabled: boolean }) {
  const { t } = usePreferences();
  const [fields, setFields] = useState(() => attributes(row?.variantAttributes).map(([key, value]) => ({ id: key, key, value })));
  return <fieldset className="enterprise-form">
    <legend>{t(['خصائص الصنف المتغير', 'Variant attributes'])}</legend>
    {fields.map((field) => <div className="enterprise-fields" key={field.id}>
      <label>{t(['رمز الخاصية', 'Attribute key'])}<input name="variantKey" defaultValue={field.key}
        required pattern="[a-z][a-z0-9_\-]{0,31}" maxLength={32} dir="ltr" /></label>
      <label>{t(['قيمة الخاصية', 'Attribute value'])}<input name="variantValue" defaultValue={field.value} required maxLength={64} /></label>
      <button type="button" className="button button-subtle" disabled={disabled} onClick={() =>
        setFields((current) => current.filter((item) => item.id !== field.id))}>{t(['إزالة الخاصية', 'Remove attribute'])}</button>
    </div>)}
    <button type="button" className="button button-subtle" disabled={disabled || fields.length >= 6}
      onClick={() => setFields((current) => [...current, { id: crypto.randomUUID(), key: '', value: '' }])}>{t(['إضافة خاصية', 'Add attribute'])}</button>
  </fieldset>;
}

export function MasterWorkspace({ companyPath, group, accounting, currency }: {
  companyPath: string; group: Group; accounting: boolean; currency: string;
}) {
  const { t } = usePreferences();
  const base = companyPath + '/master';
  const [resource, setResource] = useState<Resource>(group === 'contacts' ? 'contacts' : 'products');
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('active');
  const [result, setResult] = useState<Page>();
  const [detail, setDetail] = useState<{ row: Row; history: History[] }>();
  const [editor, setEditor] = useState<'create' | 'edit'>();
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<number>();
  const [finance, setFinance] = useState<LedgerOptions>();
  const [saved, setSaved] = useState(false);
  const [importing, setImporting] = useState(false);
  const importId = useId();
  const importButton = useRef<HTMLButtonElement>(null);
  const section = sections[resource];
  const importResource = resource === 'contacts' || resource === 'products' ? resource : undefined;
  const dateFormat = new Intl.DateTimeFormat(t(['ar', 'en']), { dateStyle: 'medium', timeStyle: 'short' });

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    const query = new URLSearchParams({ page: String(page), status: filter });
    if (search) query.set('search', search);
    try { setResult(await request<Page>(base + '/' + resource + '?' + query, signal)); }
    catch (err) { if (!signal?.aborted) setError(err instanceof MasterError ? err.status : 500); }
    finally { if (!signal?.aborted) setLoading(false); }
  }, [base, resource, page, filter, search]);
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);
  useEffect(() => {
    if (!accounting) return;
    const controller = new AbortController();
    void request<LedgerOptions>(companyPath + '/ledger/setup', controller.signal).then(setFinance)
      .catch(() => { if (!controller.signal.aborted) setFinance(undefined); });
    return () => controller.abort();
  }, [accounting, companyPath]);

  function changeResource(next: Resource) {
    setResource(next); setPage(1); setSearch(''); setDetail(undefined); setEditor(undefined);
    setError(undefined); setSaved(false); setResult(undefined);
    setImporting(false);
  }

  async function open(id: string) {
    setPending(true); setError(undefined); setSaved(false);
    try {
      setDetail(await request(base + '/' + resource + '/' + id));
      setEditor(undefined);
    } catch (err) { setError(err instanceof MasterError ? err.status : 500); }
    finally { setPending(false); }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true); setError(undefined); setSaved(false);
    const input = new FormData(event.currentTarget);
    const row = editor === 'edit' ? detail?.row : undefined;
    const values = Object.fromEntries(section.fields.map((field) => {
      const text = String(input.get(field.key) ?? '').trim();
      return [field.key, field.kind === 'flag' ? input.has(field.key) : field.kind === 'integer' ? Number(text) : text || (field.optional ? null : '')];
    }));
    try {
      const keys = input.getAll('variantKey').map((key) => String(key).trim());
      if (keys.length !== new Set(keys).size) throw new MasterError(400);
      const variants = Object.fromEntries(input.getAll('variantValue').map((value, index) => [keys[index], String(value).trim()]));
      await request(base + '/' + resource + (row ? '/' + row.id : ''), undefined, {
        method: row ? 'PATCH' : 'POST', body: { ...values, active: row?.active ?? true, ...(resource === 'products' ? { variantAttributes: variants } : {}) },
      });
      setEditor(undefined); setDetail(undefined); setSaved(true);
      await load();
    } catch (err) { setError(err instanceof MasterError ? err.status : 500); }
    finally { setPending(false); }
  }

  async function changeStatus(row: Row) {
    if (!window.confirm(t(row.active ? ['أرشفة هذا السجل؟', 'Archive this record?'] : ['استعادة هذا السجل؟', 'Restore this record?']))) return;
    setPending(true); setError(undefined); setSaved(false);
    try {
      await request(base + '/' + resource + '/' + row.id + '/status', undefined, { method: 'PATCH', body: { active: !row.active } });
      setDetail(undefined); setEditor(undefined); setSaved(true);
      if (page > 1 && result?.rows.length === 1 && filter !== 'all') setPage(page - 1);
      else await load();
    } catch (err) { setError(err instanceof MasterError ? err.status : 500); }
    finally { setPending(false); }
  }

  const display = (row: Row, key: string) => {
    const value = row[key];
    if (typeof value === 'boolean') return t(value ? ['نعم', 'Yes'] : ['لا', 'No']);
    if (isReference(value)) return token(value);
    if (key === 'familyId' && isReference(row.family)) return token(row.family);
    const kind = key === 'kind' && productKinds.find(([id]) => id === value)?.[1];
    return kind ? t(kind) : valueText(value) || '—';
  };

  return <div className="enterprise-stack" aria-busy={pending || loading}>
    <div className="enterprise-tabs" aria-label={t(['أقسام البيانات', 'Master data sections'])}>
      {resources[group].map((item) => <button key={item} type="button" className="enterprise-row-link"
        aria-pressed={resource === item} disabled={pending} onClick={() => changeResource(item)}>{t(sections[item].title)}</button>)}
    </div>
    <div className="enterprise-panel-title"><h3>{t(section.title)}</h3>
      {result?.capabilities.create && <div className="enterprise-actions">
        {importResource && <button ref={importButton} type="button" className="button button-subtle" disabled={pending}
          aria-expanded={importing} aria-controls={importing ? importId : undefined}
          onClick={() => { setImporting(!importing); setEditor(undefined); setDetail(undefined); }}>
          {t(importTitles[importResource])}
        </button>}
        <button type="button" className="button button-solid" disabled={pending}
          onClick={() => { setImporting(false); setDetail(undefined); setEditor('create'); setSaved(false); setError(undefined); }}>
          {t(['إضافة سجل', 'Add record'])}
        </button>
      </div>}
    </div>
    {importResource && importing && result?.capabilities.create &&
      <CsvImport key={base + '/' + importResource} id={importId} path={'/workspace-api' + base + '/' + importResource}
        filename={importResource + '-template.csv'} title={importTitles[importResource]}
        recordCode={importResource === 'products' ? ['SKU', 'SKU'] : code.title}
        fields={{ ...Object.fromEntries(sections[importResource].fields.map(({ key, title }) => [key, title])),
          roles: ['دور العميل أو المورد', 'Customer or supplier role'], categoryCode: ['رمز الفئة', 'Category code'],
          unitCode: ['رمز الوحدة الأساسية', 'Base unit code'],
        }}
        refresh={load} close={() => { setImporting(false); importButton.current?.focus(); }} />}
    <form className="enterprise-fields" role="search" onSubmit={(event) => {
      event.preventDefault(); setError(undefined); setPage(1);
      const next = String(new FormData(event.currentTarget).get('search') ?? '').trim();
      if (next === search && page === 1) void load();
      else setSearch(next);
    }} key={resource}>
      {resource !== 'prices' && resource !== 'conversions' && <label>{t(['البحث في السجلات', 'Search records'])}
        <input name="search" type="search" maxLength={120} defaultValue={search} /></label>}
      <label>{t(statusLabel)}<select aria-label={t(statusLabel)} value={filter} onChange={(event) => {
        setPage(1); setFilter(event.target.value); setError(undefined);
      }}>
        <option value="active">{t(enabled)}</option><option value="archived">{t(archived)}</option>
        <option value="all">{t(['الكل', 'All'])}</option>
      </select></label>
      {resource !== 'prices' && resource !== 'conversions' && <button type="submit" className="button button-subtle">{t(['بحث', 'Search'])}</button>}
    </form>
    {error !== undefined && <div role="alert" className="enterprise-alert">
      {t(errors[error] ?? ['تعذر إتمام الطلب.', 'The request could not be completed.'])}
      <button type="button" className="button button-subtle" onClick={() => { setError(undefined); void load(); }}>{t(['إعادة التحميل', 'Reload'])}</button>
    </div>}
    {saved && <p role="status">{t(['تم الحفظ.', 'Saved.'])}</p>}
    {editor && <form className="enterprise-form" key={editor + (detail?.row.id ?? '')} aria-label={t(editor === 'create' ? ['سجل جديد', 'New record'] : ['تعديل السجل', 'Edit record'])} onSubmit={(event) => void save(event)}>
      <div className="enterprise-fields">{section.fields.map((field) =>
        <MasterField key={field.key} field={field} row={detail?.row} base={base} finance={finance} currency={currency} />)}</div>
      {resource === 'products' && <VariantFields row={detail?.row} disabled={pending} />}
      <div className="enterprise-actions">
        <button type="submit" className="button button-solid" disabled={pending}>{t(['حفظ السجل', 'Save record'])}</button>
        <button type="button" className="button button-subtle" disabled={pending} onClick={() => setEditor(undefined)}>{t(['إلغاء', 'Cancel'])}</button>
      </div>
    </form>}
    {detail && !editor && <section className="enterprise-form" aria-label={t(['تفاصيل السجل', 'Record details'])}>
      <dl className="enterprise-fields">{section.fields.map((field) =>
        <div key={field.key}><dt>{t(field.title)}</dt><dd>{display(detail.row, field.key)}</dd></div>)}</dl>
      {attributes(detail.row.variantAttributes).length > 0 && <dl className="enterprise-fields" aria-label={t(['خصائص الصنف المتغير', 'Variant attributes'])}>
        {attributes(detail.row.variantAttributes).map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{String(value)}</dd></div>)}
      </dl>}
      <div className="enterprise-actions">
        {result?.capabilities.update && <><button type="button" className="button button-subtle" disabled={pending}
          onClick={() => setEditor('edit')}>{t(['تعديل', 'Edit'])}</button>
          <button type="button" className="button button-subtle" disabled={pending}
            onClick={() => void changeStatus(detail.row)}>{t(detail.row.active ? ['أرشفة', 'Archive'] : ['استعادة', 'Restore'])}</button></>}
        <button type="button" className="button button-subtle" onClick={() => setDetail(undefined)} disabled={pending}>{t(['إغلاق التفاصيل', 'Close details'])}</button>
      </div>
      <h4>{t(['سجل النشاط', 'Activity history'])}</h4>
      <ul>{detail.history.map((event, index) => <li key={event.at + index}>
        {t(auditEvents[event.action] ?? [event.action, event.action])} · <time dateTime={event.at}>{dateFormat.format(new Date(event.at))}</time>
      </li>)}</ul>
    </section>}
    {loading ? <p role="status">{t(['جارٍ تحميل السجلات…', 'Loading records…'])}</p> : result && (result.rows.length === 0
      ? <p>{t(['لا توجد سجلات مطابقة.', 'No matching records.'])}</p>
      : <div className="enterprise-table-wrap"><table className="enterprise-table">
        <thead><tr>{section.columns.map((key) => <th key={key} scope="col">{t(section.fields.find((field) => field.key === key)?.title ?? titles[key] ?? [key, key])}</th>)}
          <th scope="col">{t(statusLabel)}</th><th scope="col">{t(['عرض', 'View'])}</th></tr></thead>
        <tbody>{result.rows.map((row) => <tr key={row.id}>
          {section.columns.map((key) => <td key={key}>{display(row, key)}</td>)}<td>{t(row.active ? enabled : archived)}</td>
          <td><button className="enterprise-row-link" type="button" disabled={pending} onClick={() => void open(row.id)}>{t(['التفاصيل', 'Details'])}</button></td>
        </tr>)}</tbody>
      </table></div>)}
    {!loading && result && result.total > result.pageSize && <div className="enterprise-actions">
      <button className="button button-subtle" type="button" disabled={page <= 1 || pending} onClick={() => setPage(page - 1)}>{t(['السابق', 'Previous'])}</button>
      <span>{page} / {Math.ceil(result.total / result.pageSize)}</span>
      <button className="button button-subtle" type="button" disabled={page * result.pageSize >= result.total || pending} onClick={() => setPage(page + 1)}>{t(['التالي', 'Next'])}</button>
    </div>}
  </div>;
}
