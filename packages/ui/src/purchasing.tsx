'use client';

import { useCallback, useEffect, useId, useState, type FormEvent } from 'react';
import type { Text } from '@erp/i18n';
import { usePreferences } from './index';
import { readTraceInputs, StockTraceFields } from './stock-trace-fields';

type Tab = 'requests' | 'quotes' | 'orders' | 'receipts' | 'bills' | 'returns';
type Setup = { company: { baseCurrency: string; timeZone: string };
  locations: Option[]; journals: Option[]; capabilities: { create: boolean; update: boolean; approve: boolean; post: boolean } };
type Option = { id: string; name: string; code?: string; sku?: string; warehouse?: string;
  units?: { id: string; code: string; name: string }[] };
type Line = {
  id: string; productId?: string; unitId?: string; orderLineId?: string; receiptLineId?: string; returnLineId?: string | null;
  quantity: string; unitPrice?: string | null; snapshotName?: string; snapshotSku?: string; snapshotUnit?: string;
  snapshotKind?: 'stockable' | 'service'; net?: string; tax?: string; total?: string;
};
type Row = {
  id: string; number: string; date: string; status?: string; kind?: string; currency?: string;
  total?: string; net?: string; tax?: string; supplierName?: string; supplierId?: string; supplierReference?: string;
  reason?: string; reference?: string; quoteReference?: string; notes?: string | null; dueDate?: string;
  orderId?: string; originalBillId?: string | null; ledgerEntryId?: string | null; stockDocumentId?: string | null;
  lines?: Line[]; receipts?: Row[]; bills?: Row[]; returns?: Row[];
};
type Audit = { occurredAt: string; previousStatus: string | null; status: string };
type Detail = { row: Row; audit: Audit[]; tab: Tab; order?: Row };
type List = { rows: Row[]; total: number; pageSize: number };
type SupplierDeliveryRow = { supplierId: string; supplierName: string; orderCount: number; completedCount: number;
  onTimeCount: number; lateCount: number; overdueCount: number; undatedCount: number };
type SupplierDeliveryPage = { rows: SupplierDeliveryRow[]; total: number; page: number; pageSize: number };
type Mode = 'request' | 'quote' | 'order' | 'quoteResponse' | 'receipt' | 'bill' | 'return' | 'debitNote';
type FormMode = { mode: Mode; source?: Row; id: string };
type DraftLine = { key: string; productId: string; unitId: string; quantity: string; price: string; name?: string; unitName?: string };
type Candidate = { id: string; title: string; quantity: string; location?: boolean; price?: string; tracked?: boolean };

const tabs: Record<Tab, Text> = {
  requests: ['طلبات الشراء', 'Purchase requests'], quotes: ['طلبات عروض الأسعار', 'Requests for quotation'],
  orders: ['أوامر الشراء', 'Purchase orders'], receipts: ['استلامات المشتريات', 'Goods receipts'],
  bills: ['فواتير الموردين', 'Vendor bills'], returns: ['مرتجعات المشتريات', 'Supplier returns'],
};
const labels: Record<Mode, Text> = {
  request: ['طلب شراء جديد', 'New purchase request'], quote: ['طلب عرض سعر جديد', 'New request for quotation'],
  order: ['أمر شراء جديد', 'New purchase order'], quoteResponse: ['تسجيل عرض المورد', 'Record supplier quote'],
  receipt: ['ترحيل استلام', 'Post goods receipt'], bill: ['ترحيل فاتورة مورد', 'Post vendor bill'],
  return: ['ترحيل مرتجع مورد', 'Post supplier return'], debitNote: ['ترحيل إشعار مدين', 'Post supplier debit note'],
};
const statuses: Record<string, Text> = {
  draft: ['مسودة', 'Draft'], submitted: ['مقدم', 'Submitted'], approved: ['معتمد', 'Approved'],
  rejected: ['مرفوض', 'Rejected'], cancelled: ['ملغى', 'Cancelled'], closed: ['مغلق', 'Closed'],
  requested: ['مطلوب', 'Requested'], received: ['مستلم', 'Received'], selected: ['مختار', 'Selected'],
  declined: ['مستبعد', 'Declined'], posted: ['مرحل', 'Posted'], bill: ['فاتورة', 'Bill'], debitNote: ['إشعار مدين', 'Debit note'],
};
const errors: Record<number, Text> = {
  400: ['راجع البيانات والكميات المدخلة.', 'Review the entered information and quantities.'],
  401: ['انتهت جلسة الدخول.', 'Your session has expired.'],
  404: ['السجل أو الصلاحية غير متاح.', 'The record or permission is unavailable.'],
  409: ['تعارض مع الكميات المتبقية أو حالة المستند أو إعدادات الحسابات.', 'The remaining quantities, document state or accounting setup prevents this action.'],
};
const qtyPattern = '[0-9]+([.][0-9]{1,6})?';
const moneyPattern = '[0-9]+([.][0-9]{1,4})?';
const dateLabel: Text = ['التاريخ', 'Date'];
const quantityLabel: Text = ['الكمية', 'Quantity'];
const refLabel: Text = ['المرجع', 'Reference'];
const reasonLabel: Text = ['السبب', 'Reason'];
const supplierLabel: Text = ['المورد', 'Supplier'];
const productLabel: Text = ['الصنف', 'Product'];
const unitLabel: Text = ['الوحدة', 'Unit'];
const priceLabel: Text = ['سعر الوحدة', 'Unit price'];
const currencyLabel: Text = ['العملة', 'Currency'];
const supplierPriceLabel: Text = ['أسعار الموردين', 'Supplier prices'];
const supplierDeliveryLabel: Text = ['التزام الموردين بالتسليم', 'Supplier delivery performance'];
const effectiveFromLabel: Text = ['ساري من', 'Effective from'];
const effectiveThroughLabel: Text = ['ساري حتى', 'Effective through'];
const read = (input: FormData, key: string) => String(input.get(key) ?? '').trim();
const day = (value: string) => value.slice(0, 10);
const displayLine = (line: Line) => [line.snapshotSku,line.snapshotName,line.snapshotUnit].filter(Boolean).join(' · ');
const clean = (line: DraftLine) => ({ productId: line.productId, unitId: line.unitId, quantity: line.quantity });
const blank = (): DraftLine => ({ key: crypto.randomUUID(), productId: '', unitId: '', quantity: '', price: '' });
const six = (value: string) => { const [whole = '0', fraction = ''] = value.split('.'); return BigInt(whole) * 1_000_000n + BigInt(fraction.padEnd(6,'0')); };
const digits = (value: bigint) => (value / 1_000_000n).toString() + '.' + (value % 1_000_000n).toString().padStart(6,'0');
const totalOf = (lines: Line[]) => lines.reduce((sum,line) => sum + six(line.quantity),0n);
function localDate(timeZone: string) {
  const parts = new Intl.DateTimeFormat('en', { timeZone,year:'numeric',month:'2-digit',day:'2-digit' }).formatToParts();
  return ['year','month','day'].map((name) => parts.find((item) => item.type === name)?.value).join('-');
}
class PurchaseError extends Error {
  constructor(readonly status: number) { super('Purchase request failed'); }
}
async function request<T>(base: string, path: string, options?: { signal?: AbortSignal; method?: string; body?: object }): Promise<T> {
  const response = await fetch('/workspace-api' + base + path, {
    cache: 'no-store', signal: options?.signal, method: options?.method,
    headers: options?.body ? { 'content-type': 'application/json' } : undefined,
    body: options?.body ? JSON.stringify(options.body) : undefined,
  });
  if (!response.ok) throw new PurchaseError(response.status);
  return response.json();
}

function Lookup({ base, resource, title, selection, choose, required = true }: {
  base: string; resource: 'products' | 'suppliers'; title: Text; selection?: Option; choose: (entry?: Option) => void; required?: boolean;
}) {
  const { t } = usePreferences();
  const id = useId();
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState<Option[]>([]);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => void request<Option[]>(base, '/' + resource + '?search=' + encodeURIComponent(search), {
      signal: controller.signal,
    }).then((list) => { setRows(list); setFailed(false); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); }), 180);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [base,resource,search]);
  return <div className="master-lookup">
    <label htmlFor={id + '-search'}>{t(['بحث عن', 'Find'])} {t(title)}</label>
    <input id={id + '-search'} type="search" maxLength={120} value={search} onChange={(event) => setSearch(event.target.value)} />
    <label htmlFor={id}>{t(title)}</label>
    <select id={id} required={required} value={selection?.id ?? ''} onChange={(event) => choose(rows.find((item) => item.id === event.target.value))}>
      <option value="">{t(required ? ['اختر سجلاً', 'Select a record'] : ['كل الموردين', 'All suppliers'])}</option>
      {selection && !rows.some((item) => item.id === selection.id) && <option value={selection.id}>{selection.name}</option>}
      {rows.map((item) => <option value={item.id} key={item.id}>{item.code ?? item.sku} · {item.name}</option>)}
    </select>
    {failed && <span role="alert">{t(['تعذر تحميل نتائج البحث.', 'Search results could not be loaded.'])}</span>}
  </div>;
}

type SupplierPrice = { id: string; effectiveFrom: string; effectiveThrough: string | null; unitPrice: string };
type SupplierPricePage = { rows: SupplierPrice[]; total: number; pageSize: number };

function SupplierPrices({ base, setup }: { base: string; setup: Setup }) {
  const { t } = usePreferences();
  const [supplier, setSupplier] = useState<Option>();
  const [product, setProduct] = useState<Option>();
  const [unitId, setUnitId] = useState('');
  const [currency, setCurrency] = useState(setup.company.baseCurrency);
  const [page, setPage] = useState(1);
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState<SupplierPricePage>();
  const [failure, setFailure] = useState<number>();
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);
  const supplierId = supplier?.id ?? '';
  const productId = product?.id ?? '';
  const ready = Boolean(supplierId && productId && unitId && /^[A-Za-z]{3}$/.test(currency));
  const query = new URLSearchParams({ supplierId, productId, unitId, currency, page: String(page) }).toString();

  useEffect(() => {
    if (!ready) return;
    const controller = new AbortController();
    void request<SupplierPricePage>(base, '/supplier-prices?' + query, { signal: controller.signal }).then(setResult)
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setFailure(error instanceof PurchaseError ? error.status : 500);
      });
    return () => controller.abort();
  }, [base,query,ready,version]);

  function resetList() {
    setPage(1); setResult(undefined); setFailure(undefined); setSaved(false);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setPending(true); setFailure(undefined); setSaved(false);
    try {
      await request<SupplierPrice>(base, '/supplier-prices', { method: 'POST', body: {
        supplierId, productId, unitId, currency, effectiveFrom: read(data,'effectiveFrom'),
        effectiveThrough: read(data,'effectiveThrough') || null, unitPrice: read(data,'unitPrice'),
      } });
      setSaved(true); setVersion((current) => current + 1);
    } catch (error) {
      setFailure(error instanceof PurchaseError ? error.status : 500);
    } finally {
      setPending(false);
    }
  }

  return <section className="enterprise-form" aria-label={t(supplierPriceLabel)}>
    <h3>{t(supplierPriceLabel)}</h3>
    <fieldset className="enterprise-fields" disabled={pending}>
      <legend>{t(['تصفية الأسعار', 'Filter prices'])}</legend>
      <Lookup base={base} resource="suppliers" title={supplierLabel} selection={supplier}
        choose={(entry) => { resetList(); setSupplier(entry); }} />
      <Lookup base={base} resource="products" title={productLabel} selection={product}
        choose={(entry) => { resetList(); setProduct(entry); setUnitId(entry?.units?.[0]?.id ?? ''); }} />
      <label>{t(unitLabel)}<select value={unitId} disabled={!product}
        onChange={(event) => { resetList(); setUnitId(event.target.value); }}>
        {product?.units?.map((unit) => <option value={unit.id} key={unit.id}>{unit.code} · {unit.name}</option>)}
      </select></label>
      <label>{t(currencyLabel)}<input value={currency} maxLength={3}
        onChange={(event) => { resetList(); setCurrency(event.target.value.toUpperCase()); }} /></label>
    </fieldset>
    {failure !== undefined && <p role="alert">{t(errors[failure] ?? ['تعذر تحميل الأسعار أو حفظها.', 'Supplier prices could not be loaded or saved.'])}</p>}
    {saved && <p role="status">{t(['تم حفظ السعر.', 'Supplier price saved.'])}</p>}
    {ready && setup.capabilities.update && <form className="enterprise-fields" aria-label={t(['حفظ سعر المورد', 'Save supplier price'])} onSubmit={(event) => void save(event)}>
      <label>{t(effectiveFromLabel)}<input type="date" name="effectiveFrom" defaultValue={localDate(setup.company.timeZone)} required /></label>
      <label>{t(effectiveThroughLabel)}<input type="date" name="effectiveThrough" /></label>
      <label>{t(priceLabel)}<input name="unitPrice" inputMode="decimal" pattern={moneyPattern} required /></label>
      <button type="submit" className="button button-solid" disabled={pending}>{t(['حفظ السعر', 'Save price'])}</button>
    </form>}
    {ready && result && (result.rows.length ? <div className="enterprise-table-wrap"><table className="enterprise-table">
      <thead><tr>{[effectiveFromLabel,effectiveThroughLabel,priceLabel].map((label) => <th scope="col" key={label[1]}>{t(label)}</th>)}</tr></thead>
      <tbody>{result.rows.map((row) => <tr key={row.id}>
        <td><bdi>{day(row.effectiveFrom)}</bdi></td><td><bdi>{row.effectiveThrough ? day(row.effectiveThrough) : '—'}</bdi></td>
        <td><bdi>{row.unitPrice} {currency}</bdi></td>
      </tr>)}</tbody>
    </table></div> : <p>{t(['لا توجد أسعار لهذا الاختيار.', 'No prices match this selection.'])}</p>)}
    {ready && result && result.total > result.pageSize && <div className="enterprise-actions">
      <button type="button" className="button button-subtle" disabled={page === 1}
        onClick={() => setPage(page - 1)}>{t(['السابق', 'Previous'])}</button>
      <button type="button" className="button button-subtle" disabled={page * result.pageSize >= result.total}
        onClick={() => setPage(page + 1)}>{t(['التالي', 'Next'])}</button>
    </div>}
  </section>;
}

function LineInput({ base, row, price, change }: { base: string; row: DraftLine; price: boolean; change: (row: Partial<DraftLine>) => void }) {
  const { t } = usePreferences();
  const [product, setProduct] = useState<Option>();
  return <div className="enterprise-fields">
    {row.name && !product ? <p>{row.name} · {row.unitName}</p> :
      <Lookup base={base} resource="products" title={['الصنف', 'Product']} selection={product}
        choose={(entry) => { setProduct(entry); change({ productId: entry?.id ?? '', unitId: entry?.units?.[0]?.id ?? '' }); }} />}
    {product && <label>{t(['الوحدة', 'Unit'])}<select aria-label={t(['الوحدة', 'Unit'])} required value={row.unitId}
      onChange={(event) => change({ unitId: event.target.value })}>
      {product.units?.map((unit) => <option value={unit.id} key={unit.id}>{unit.code} · {unit.name}</option>)}
    </select></label>}
    <label>{t(quantityLabel)}<input required inputMode="decimal" pattern={qtyPattern} value={row.quantity}
      onChange={(event) => change({ quantity: event.target.value })} /></label>
    {price && <label>{t(priceLabel)}<input inputMode="decimal" pattern={moneyPattern} value={row.price}
      onChange={(event) => change({ price: event.target.value })} /></label>}
  </div>;
}

function DraftForm({ base, setup, form, pending, save, close }: {
  base: string; setup: Setup; form: FormMode; pending: boolean; save: (path: string, body: object, method?: string) => void; close: () => void;
}) {
  const { t } = usePreferences();
  const { mode, source } = form;
  const fromQuote = mode === 'order' && source?.status === 'received';
  const [supplier,setSupplier] = useState<Option>();
  const [lines,setLines] = useState<DraftLine[]>(() => source?.status === 'approved' ?
    (source.lines ?? []).map((line) => ({ key: line.id, productId: line.productId ?? '', unitId: line.unitId ?? '',
      quantity: line.quantity, price: '', name: line.snapshotName, unitName: line.snapshotUnit })) : [blank()]);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const common = { idempotencyKey: form.id, date: read(data,'date') };
    if (mode === 'request') save('/requests',{ ...common, neededBy: read(data,'neededBy') || null, reason: read(data,'reason'), lines: lines.map(clean) });
    if (mode === 'quote') save('/quotes',{ ...common, requestId: source?.id ?? null, supplierId: supplier?.id, currency: read(data,'currency'), notes: read(data,'notes') || null, lines: lines.map(clean) });
    if (mode === 'order') save('/orders',{ ...common, requestId: source?.status === 'approved' ? source.id : null, quoteId: fromQuote ? source.id : null,
      supplierId: fromQuote ? null : supplier?.id, currency: fromQuote ? null : read(data,'currency'), expectedDate: read(data,'neededBy') || null,
      notes: read(data,'notes') || null, lines: fromQuote ? [] : lines.map((line) => ({ ...clean(line), unitPrice: line.price || undefined })) });
    if (mode === 'quoteResponse' && source) save('/quotes/' + source.id + '/response',{
      reference: read(data,'reference'), expiration: read(data,'expiration') || null,
      lines: source.lines?.map((line) => ({ id: line.id, unitPrice: read(data,line.id) })) ?? [],
    },'PATCH');
  };
  return <form className="enterprise-form" aria-label={t(labels[mode])} onSubmit={submit}>
    <h4>{t(labels[mode])}{source ? ' · ' + source.number : ''}</h4>
    <div className="enterprise-fields">
      {mode === 'quoteResponse' ? <><label>{t(refLabel)}<input name="reference" required maxLength={100} /></label>
        <label>{t(['صالح حتى', 'Valid through'])}<input type="date" name="expiration" /></label></> :
        <label>{t(dateLabel)}<input type="date" name="date" defaultValue={localDate(setup.company.timeZone)} required /></label>}
      {(mode === 'request' || mode === 'order') && <label>{t(['تاريخ الطلب المتوقع', 'Required date'])}<input type="date" name="neededBy" /></label>}
      {mode === 'request' && <label>{t(reasonLabel)}<input name="reason" required maxLength={500} /></label>}
      {(mode === 'quote' || mode === 'order') && !fromQuote && <>
        <Lookup base={base} resource="suppliers" title={supplierLabel} selection={supplier} choose={setSupplier} />
        <label>{t(['العملة', 'Currency'])}<input name="currency" maxLength={3} required defaultValue={setup.company.baseCurrency} /></label>
      </>}
      {(mode === 'quote' || mode === 'order') && <label>{t(['ملاحظات', 'Notes'])}<input name="notes" maxLength={500} /></label>}
    </div>
    {mode === 'quoteResponse' && <div className="enterprise-fields">{source?.lines?.map((line) => <label key={line.id}>
      {displayLine(line)}<input name={line.id} inputMode="decimal" pattern={moneyPattern} required />
    </label>)}</div>}
    {mode === 'order' && !fromQuote && <p>{t(['اترك سعر الوحدة فارغًا لاستخدام سعر المورد الساري في تاريخ الطلب.', 'Leave the unit price blank to use the supplier price effective on the order date.'])}</p>}
    {!fromQuote && mode !== 'quoteResponse' && lines.map((row,index) => <fieldset key={row.key}>
      <legend>{t(['البند', 'Line'])} {index + 1}</legend>
      <LineInput base={base} row={row} price={mode === 'order'} change={(patch) =>
        setLines((current) => current.map((item) => item.key === row.key ? { ...item, ...patch } : item))} />
      {lines.length > 1 && <button type="button" className="button button-subtle" disabled={pending}
        onClick={() => setLines((current) => current.filter((item) => item.key !== row.key))}>{t(['حذف البند', 'Remove line'])}</button>}
    </fieldset>)}
    <div className="enterprise-actions">
      {!source && mode !== 'quoteResponse' && lines.length < 100 && <button type="button" className="button button-subtle"
        onClick={() => setLines((current) => [...current,blank()])} disabled={pending}>{t(['إضافة بند', 'Add line'])}</button>}
      <button type="submit" className="button button-solid" disabled={pending}>{t(['حفظ المستند', 'Save document'])}</button>
      <button type="button" className="button button-subtle" disabled={pending} onClick={close}>{t(['إغلاق', 'Close'])}</button>
    </div>
  </form>;
}

function choices(order: Row, source: Row, mode: Mode): Candidate[] {
  const receipts = order.receipts ?? [];
  const bills = order.bills ?? [];
  const returns = order.returns ?? [];
  const orderLines = order.lines ?? [];
  const receiptLines = receipts.flatMap((row) => (row.lines ?? []).map((line) => ({ ...line, number: row.number })));
  const returned = returns.flatMap((row) => (row.lines ?? []).map((line) => ({ ...line, number: row.number })));
  const billed = bills.flatMap((row) => (row.lines ?? []).map((line) => ({ ...line, kind: row.kind })));
  const returnsFor = (id: string) => totalOf(returned.filter((line) => line.receiptLineId === id));
  if (mode === 'receipt') return orderLines.flatMap((line) => {
    const existing = receiptLines.filter((entry) => entry.orderLineId === line.id);
    const available = six(line.quantity) - totalOf(existing) + existing.reduce((sum,entry) => sum + returnsFor(entry.id),0n);
    return available <= 0 ? [] : [{ id: line.id, quantity: digits(available), title: displayLine(line),
      location: line.snapshotKind === 'stockable', tracked: line.snapshotKind === 'stockable' }];
  });
  if (mode === 'debitNote') return returned.flatMap((entry) => {
    const original = source.lines?.find((line) => line.receiptLineId === entry.receiptLineId);
    const receipt = receiptLines.find((line) => line.id === entry.receiptLineId);
    if (!original || !receipt) return [];
    const originalLine = orderLines.find((line) => line.id === receipt.orderLineId);
    const credited = bills.filter((bill) => bill.originalBillId === source.id).flatMap((bill) => bill.lines ?? []);
    const invoiceAvailable = six(original.quantity) - totalOf(credited.filter((line) => line.receiptLineId === original.receiptLineId));
    const returnAvailable = six(entry.quantity) - totalOf(billed.filter((line) => line.returnLineId === entry.id));
    const available = invoiceAvailable < returnAvailable ? invoiceAvailable : returnAvailable;
    return available <= 0 ? [] : [{ id: entry.id, title: [entry.number, originalLine && displayLine(originalLine)].filter(Boolean).join(' · '), quantity: digits(available) }];
  });
  return receiptLines.flatMap((entry) => {
    const original = orderLines.find((line) => line.id === entry.orderLineId);
    const matched = billed.filter((line) => line.receiptLineId === entry.id)
      .reduce((sum,line) => sum + (line.kind === 'debitNote' ? -six(line.quantity) : six(line.quantity)),0n);
    const available = six(entry.quantity) - returnsFor(entry.id) - (mode === 'bill' ? matched : 0n);
    return available <= 0 ? [] : [{ id: entry.id, quantity: digits(available), price: original?.unitPrice ?? undefined,
      tracked: mode === 'return' && original?.snapshotKind === 'stockable',
      title: [entry.number, original && displayLine(original)].filter(Boolean).join(' · ') }];
  });
}

function PostingForm({ setup, form, detail, pending, save, close }: {
  setup: Setup; form: FormMode; detail: Detail; pending: boolean;
  save: (path: string, body: object, method?: string) => void; close: () => void;
}) {
  const { t } = usePreferences();
  const order = detail.order ?? detail.row;
  const { mode } = form;
  const candidates = choices(order, detail.row, mode);
  const ledger = mode === 'bill' || mode === 'debitNote' || mode === 'return';
  const requiresJournal = mode === 'bill' || mode === 'debitNote';
  const [selected,setSelected] = useState<string[]>([]);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const common = { idempotencyKey: form.id, date: read(data,'date'), reference: read(data,'reference') };
    const items = selected.map((id) => ({ id, quantity: read(data,id + '-quantity') }));
    if (!items.length) return;
    if (mode === 'receipt') save('/orders/' + order.id + '/receipts',{ ...common, lines: items.map(({ id,quantity }) =>
      ({ orderLineId: id, quantity, locationId: read(data,id + '-location') || null, traceInputs: readTraceInputs(data, id) })) });
    if (mode === 'bill') save('/orders/' + order.id + '/bills',{ ...common, journalId: read(data,'journalId'), varianceReason: read(data,'variance') || null,
      lines: items.map(({ id,quantity }) => ({ receiptLineId: id, quantity, unitPrice: read(data,id + '-price') || null })) });
    if (mode === 'return') save('/orders/' + order.id + '/returns',{ ...common, journalId: read(data,'journalId') || null, reason: read(data,'reason'),
      lines: items.map(({ id,quantity }) => ({ receiptLineId: id, quantity, traceInputs: readTraceInputs(data, id) })) });
    if (mode === 'debitNote') save('/bills/' + detail.row.id + '/debit-notes',{ ...common, journalId: read(data,'journalId'),
      lines: items.map(({ id,quantity }) => ({ returnLineId: id, quantity })) });
  };
  return <form className="enterprise-form" aria-label={t(labels[mode])} onSubmit={submit}>
    <h4>{t(labels[mode])} · {detail.row.number}</h4>
    {candidates.length === 0 ? <p>{t(['لا توجد كميات متبقية لهذه العملية.', 'There are no remaining quantities for this operation.'])}</p> : <>
      <div className="enterprise-fields">
        <label>{t(dateLabel)}<input name="date" type="date" defaultValue={localDate(setup.company.timeZone)} required /></label>
        <label>{t(refLabel)}<input name="reference" maxLength={100} required /></label>
        {ledger && <label>{t(['دفتر المشتريات', 'Purchases journal'])}<select aria-label={t(['دفتر المشتريات', 'Purchases journal'])}
          name="journalId" required={requiresJournal} defaultValue={setup.journals.length === 1 ? setup.journals[0]?.id : ''}>
          <option value="">{t(requiresJournal ? ['اختر دفترًا', 'Select journal'] : ['اختر عند وجود فرق قيمة', 'Select when there is a value difference'])}</option>
          {setup.journals.map((journal) => <option key={journal.id} value={journal.id}>{journal.code} · {journal.name}</option>)}
        </select></label>}
        {mode === 'return' && <label>{t(reasonLabel)}<input name="reason" maxLength={500} required /></label>}
        {mode === 'bill' && <label>{t(['سبب فرق السعر', 'Price variance reason'])}<input name="variance" maxLength={500} /></label>}
      </div>
      {requiresJournal && setup.journals.length === 0 && <p>{t(['اضبط دفتر مشتريات في المحاسبة قبل الترحيل.', 'Configure a purchases journal in Accounting to post this document.'])}</p>}
      {candidates.map((item) => {
        const included = selected.includes(item.id);
        return <fieldset key={item.id}><legend>{item.title}</legend>
          <label className="platform-check"><input type="checkbox" checked={included} onChange={(event) => setSelected(event.target.checked
            ? [...selected,item.id] : selected.filter((id) => id !== item.id))} />{t(['تضمين البند', 'Include line'])}</label>
          <p>{t(['الكمية المتبقية', 'Remaining quantity'])} <bdi>{item.quantity}</bdi></p>
          {included && <div className="enterprise-fields">
            <label>{t(quantityLabel)}<input name={item.id + '-quantity'} required inputMode="decimal" pattern={qtyPattern} defaultValue={item.quantity} /></label>
            {mode === 'receipt' && item.location && <label>{t(['موقع الاستلام', 'Receiving location'])}
              <select aria-label={t(['موقع الاستلام', 'Receiving location'])} name={item.id + '-location'} required defaultValue="">
                <option value="">{t(['اختر موقعاً', 'Select location'])}</option>
                {setup.locations.map((location) => <option key={location.id} value={location.id}>{location.warehouse} / {location.code} · {location.name}</option>)}
              </select></label>}
            {mode === 'bill' && <label>{t(['سعر الفاتورة للوحدة', 'Invoice unit price'])}
              <input name={item.id + '-price'} pattern={moneyPattern} inputMode="decimal" defaultValue={item.price} /></label>}
          </div>}
          {included && item.tracked && <StockTraceFields prefix={item.id} inbound={mode === 'receipt'} />}
          {included && item.location && setup.locations.length === 0 && <p>{t(['أضف موقع استلام في المخزون.', 'Configure an active receiving location in Inventory.'])}</p>}
        </fieldset>;
      })}
    </>}
    <div className="enterprise-actions">
      <button className="button button-solid" type="submit" disabled={pending || selected.length === 0 || (requiresJournal && setup.journals.length === 0)}>
        {t(labels[mode])}
      </button>
      <button className="button button-subtle" type="button" disabled={pending} onClick={close}>{t(['إغلاق', 'Close'])}</button>
    </div>
  </form>;
}

function SupplierDelivery({ base, today }: { base: string; today: string }) {
  const { t } = usePreferences();
  const [supplier, setSupplier] = useState<Option>();
  const [result, setResult] = useState<SupplierDeliveryPage>();
  const [filter, setFilter] = useState({ from: today.slice(0, 7) + '-01', to: today, supplierId: '' });
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const columns: [keyof SupplierDeliveryRow, Text][] = [
    ['supplierName', supplierLabel], ['orderCount', ['الأوامر', 'Orders']], ['completedCount', ['مستلمة بالكامل', 'Fully received']],
    ['onTimeCount', ['في الموعد', 'On time']], ['lateCount', ['مستلمة بعد الموعد', 'Received late']],
    ['overdueCount', ['متأخرة وغير مكتملة', 'Overdue and incomplete']], ['undatedCount', ['بلا موعد متوقع', 'No expected date']],
  ];

  async function load(next: typeof filter, page = 1) {
    const query = new URLSearchParams({ from: next.from, to: next.to, page: String(page) });
    if (next.supplierId) query.set('supplierId', next.supplierId);
    setLoading(true); setFailed(false); setResult(undefined); setFilter(next);
    try { setResult(await request<SupplierDeliveryPage>(base, '/supplier-delivery?' + query)); }
    catch { setFailed(true); }
    finally { setLoading(false); }
  }

  return <section className="enterprise-stack" aria-label={t(supplierDeliveryLabel)} aria-busy={loading}>
    <form className="enterprise-fields" onSubmit={(event) => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      void load({ from: read(data, 'from'), to: read(data, 'to'), supplierId: supplier?.id ?? '' });
    }}>
      <label>{t(['تاريخ الطلب من', 'Order date from'])}<input name="from" type="date" defaultValue={filter.from} required /></label>
      <label>{t(['تاريخ التقرير حتى', 'Report through'])}<input name="to" type="date" defaultValue={filter.to} required /></label>
      <Lookup base={base} resource="suppliers" title={supplierLabel} selection={supplier} choose={setSupplier} required={false} />
      <button type="submit" className="button button-subtle" disabled={loading}>{t(['عرض التقرير', 'Run report'])}</button>
    </form>
    {failed && <p role="alert">{t(['تعذر تحميل أداء الموردين.', 'Supplier delivery performance could not be loaded.'])}</p>}
    {loading && <p role="status">{t(['جارٍ تحميل التقرير…', 'Loading report…'])}</p>}
    {result && (result.rows.length === 0 ? <p>{t(['لا توجد أوامر شراء مطابقة.', 'No matching purchase orders.'])}</p> :
      <div className="enterprise-table-wrap"><table className="enterprise-table" aria-label={t(supplierDeliveryLabel)}>
        <thead><tr>{columns.map(([key, label]) => <th key={key} scope="col">{t(label)}</th>)}</tr></thead>
        <tbody>{result.rows.map((row) => <tr key={row.supplierId}>
          {columns.map(([key]) => <td key={key}><bdi>{row[key]}</bdi></td>)}
        </tr>)}</tbody>
      </table></div>)}
    {result && result.total > result.pageSize && <div className="enterprise-actions">
      <button type="button" className="button button-subtle" disabled={result.page === 1}
        onClick={() => void load(filter, result.page - 1)}>{t(['السابق', 'Previous'])}</button>
      <span>{result.page} / {Math.ceil(result.total / result.pageSize)}</span>
      <button type="button" className="button button-subtle" disabled={result.page * result.pageSize >= result.total}
        onClick={() => void load(filter, result.page + 1)}>{t(['التالي', 'Next'])}</button>
    </div>}
  </section>;
}

export function PurchasingWorkspace({ companyPath }: { companyPath: string }) {
  const { t } = usePreferences();
  const base = companyPath + '/purchases';
  const [setup,setSetup] = useState<Setup>();
  const [tab,setTab] = useState<Tab>('orders');
  const [tool,setTool] = useState<'prices' | 'delivery'>();
  const [result,setResult] = useState<List>();
  const [detail,setDetail] = useState<Detail>();
  const [page,setPage] = useState(1);
  const [search,setSearch] = useState('');
  const [form,setForm] = useState<FormMode>();
  const [failure,setFailure] = useState<number>();
  const [loading,setLoading] = useState(true);
  const [pending,setPending] = useState(false);
  const [saved,setSaved] = useState(false);
  const [decision,setDecision] = useState<'cancelled' | 'rejected' | 'closed'>();
  const fmt = new Intl.DateTimeFormat(t(['ar','en']), { dateStyle:'medium',timeStyle:'short' });
  const reportFailure = (error: unknown) => setFailure(error instanceof PurchaseError ? error.status : 500);
  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    try { setResult(await request<List>(base,'/' + tab + '?page=' + page + '&search=' + encodeURIComponent(search),{ signal })); }
    catch (error) { if (!signal?.aborted) setFailure(error instanceof PurchaseError ? error.status : 500); }
    finally { if (!signal?.aborted) setLoading(false); }
  },[base,page,search,tab]);
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  },[load]);
  useEffect(() => {
    const controller = new AbortController();
    void request<Setup>(base,'/setup',{ signal: controller.signal }).then(setSetup)
      .catch((error: unknown) => { if (!controller.signal.aborted) setFailure(error instanceof PurchaseError ? error.status : 500); });
    return () => controller.abort();
  },[base]);

  async function readDetail(resource: Tab,id: string) {
    const data = await request<Omit<Detail,'tab'|'order'>>(base,'/' + resource + '/' + id);
    const parent = data.row.orderId ? await request<{ row: Row }>(base,'/orders/' + data.row.orderId) : undefined;
    setDetail({ ...data, tab: resource, order: parent?.row });
  }
  async function inspect(resource: Tab,id: string) {
    setPending(true); setFailure(undefined); setForm(undefined); setDecision(undefined);
    try { await readDetail(resource,id); }
    catch (error) { reportFailure(error); }
    finally { setPending(false); }
  }
  function start(mode: Mode, source?: Row) {
    setFailure(undefined); setSaved(false); setDecision(undefined); setForm({ mode,source,id: crypto.randomUUID() });
  }
  async function save(path: string,body: object,method = 'POST') {
    setPending(true); setFailure(undefined); setSaved(false);
    try {
      const response = await request<Row>(base,path,{ method,body });
      const resource = path.endsWith('/debit-notes') ? 'bills' : path.endsWith('/receipts') ? 'receipts'
        : path.endsWith('/returns') ? 'returns' : path.endsWith('/bills') ? 'bills' : path.split('/')[1] as Tab;
      setForm(undefined); setDecision(undefined); setSaved(true);
      await readDetail(resource,response.id);
      await load();
    } catch (error) { reportFailure(error); }
    finally { setPending(false); }
  }
  function decide(status: string, reason: string | null = null) {
    if (detail) void save('/' + detail.tab + '/' + detail.row.id + '/decision',{ status,reason },'PATCH');
  }
  const caps = setup?.capabilities;
  const draftMode = tab === 'requests' ? 'request' : tab === 'quotes' ? 'quote' : tab === 'orders' ? 'order' : null;
  const state = (row: Row) => t(statuses[row.status ?? row.kind ?? 'posted'] ?? statuses.posted!);
  const standardForm = form && ['request','quote','order','quoteResponse'].includes(form.mode);
  const detailRow = detail?.row;
  const order = detail?.order ?? (detail?.tab === 'orders' ? detail.row : undefined);

  return <section className="enterprise-stack" aria-busy={pending || loading}>
    <div className="enterprise-tabs" aria-label={t(['أقسام المشتريات', 'Purchasing sections'])}>
      {(Object.entries(tabs) as [Tab,Text][]).map(([key,label]) => <button key={key} type="button" className="enterprise-row-link"
        aria-pressed={!tool && tab === key} disabled={pending} onClick={() => {
          setTool(undefined);
          setTab(key); setPage(1); setSearch(''); setDetail(undefined); setForm(undefined); setDecision(undefined);
          setResult(undefined); setFailure(undefined); setSaved(false);
        }}>{t(label)}</button>)}
      {setup && <>
        <button type="button" className="enterprise-row-link" aria-pressed={tool === 'prices'} disabled={pending}
          onClick={() => setTool('prices')}>{t(supplierPriceLabel)}</button>
        <button type="button" className="enterprise-row-link" aria-pressed={tool === 'delivery'} disabled={pending}
          onClick={() => setTool('delivery')}>{t(supplierDeliveryLabel)}</button>
      </>}
    </div>
    {tool === 'prices' && setup ? <SupplierPrices base={base} setup={setup} /> :
      tool === 'delivery' && setup ? <SupplierDelivery base={base} today={localDate(setup.company.timeZone)} /> : <>
    <div className="enterprise-panel-title"><h3>{t(tabs[tab])}</h3>
      {caps?.create && draftMode && <button type="button" className="button button-solid" disabled={pending}
        onClick={() => { setDetail(undefined); start(draftMode); }}>{t(labels[draftMode])}</button>}
    </div>
    <form className="enterprise-fields" role="search" key={tab} onSubmit={(event) => {
      event.preventDefault(); setFailure(undefined); const value = read(new FormData(event.currentTarget),'search'); setPage(1);
      if (value === search && page === 1) void load(); else setSearch(value);
    }}>
      <label>{t(['البحث في المشتريات', 'Search purchasing records'])}<input type="search" maxLength={120} name="search" defaultValue={search} /></label>
      <button className="button button-subtle" type="submit" disabled={pending}>{t(['بحث', 'Search'])}</button>
    </form>
    {failure !== undefined && <div role="alert" className="enterprise-alert">
      {t(errors[failure] ?? ['تعذر إتمام عملية المشتريات.', 'The purchase operation could not be completed.'])}
      <button className="button button-subtle" type="button" onClick={() => { setFailure(undefined); void load(); }}>{t(['إعادة التحميل','Reload'])}</button>
    </div>}
    {saved && <p role="status">{t(['تم الحفظ.', 'Saved.'])}</p>}
    {setup && form && (standardForm ? <DraftForm key={form.id} base={base} setup={setup} form={form} pending={pending}
      save={(path,body,method) => void save(path,body,method)} close={() => setForm(undefined)} /> : detail &&
      <PostingForm key={form.id} setup={setup} form={form} detail={detail} pending={pending}
        save={(path,body,method) => void save(path,body,method)} close={() => setForm(undefined)} />)}
    {detail && detailRow && !form && <section className="enterprise-form" aria-label={t(['تفاصيل المشتريات', 'Purchasing record details'])}>
      <h4>{detailRow.number} · {state(detailRow)}</h4>
      <p><bdi>{day(detailRow.date)}</bdi> {detailRow.supplierName ?? detailRow.reference ?? detailRow.supplierReference}</p>
      {detailRow.reason && <p>{detailRow.reason}</p>}
      {detailRow.total !== undefined && <dl className="enterprise-fields">
        <div><dt>{t(['الصافي','Net'])}</dt><dd><bdi>{detailRow.net} {detailRow.currency}</bdi></dd></div>
        <div><dt>{t(['الضريبة','Tax'])}</dt><dd><bdi>{detailRow.tax} {detailRow.currency}</bdi></dd></div>
        <div><dt>{t(['الإجمالي','Total'])}</dt><dd><bdi>{detailRow.total} {detailRow.currency}</bdi></dd></div>
        <div><dt>{t(['الاستحقاق','Due date'])}</dt><dd><bdi>{detailRow.dueDate && day(detailRow.dueDate)}</bdi></dd></div>
      </dl>}
      {detail.order && <button className="enterprise-row-link" type="button" disabled={pending}
        onClick={() => void inspect('orders',detail.order!.id)}>{t(['فتح أمر الشراء', 'Open purchase order'])} · {detail.order.number}</button>}
      {(detailRow.ledgerEntryId || detailRow.stockDocumentId) && <p>{t(detailRow.stockDocumentId
        ? ['تم ربط حركة المخزون', 'Inventory movement linked'] : ['تم الترحيل إلى دفتر المشتريات', 'Posted to the purchases journal'])}</p>}
      {Boolean(detailRow.lines?.length) && <div className="enterprise-table-wrap"><table className="enterprise-table">
        <thead><tr>{([['البند','Line'],quantityLabel,['سعر الوحدة','Unit price'],['متبقي للاستلام','Remaining to receive']] as Text[])
          .map((label) => <th scope="col" key={label[1]}>{t(label)}</th>)}</tr></thead>
        <tbody>{detailRow.lines?.map((line) => {
          const orderLine = order?.lines?.find((entry) => entry.id === line.orderLineId) ??
            order?.lines?.find((entry) => entry.id === order.receipts?.flatMap((parent) => parent.lines ?? []).find((receipt) => receipt.id === line.receiptLineId)?.orderLineId);
          const remaining = detail.tab === 'orders' ? choices(detailRow,detailRow,'receipt').find((entry) => entry.id === line.id)?.quantity ?? '0' : '—';
          return <tr key={line.id}><td>{displayLine(line) || (orderLine ? displayLine(orderLine) : '—')}</td>
            <td><bdi>{line.quantity}</bdi></td><td><bdi>{line.unitPrice ?? '—'}</bdi></td><td><bdi>{remaining}</bdi></td></tr>;
        })}</tbody>
      </table></div>}
      {detail.tab === 'orders' && <div className="enterprise-fields">
        {(['receipts','bills','returns'] as const).map((kind) => <section key={kind}><h5>{t(tabs[kind])}</h5>
          {detailRow[kind]?.length ? <ul>{detailRow[kind]?.map((row) => <li key={row.id}><button type="button" className="enterprise-row-link"
            disabled={pending} onClick={() => void inspect(kind,row.id)}>{row.number} · {state(row)}</button></li>)}</ul>
            : <p>{t(['لا توجد مستندات مرتبطة.', 'No linked documents.'])}</p>}
        </section>)}
      </div>}
      {decision && <form className="enterprise-fields" aria-label={t(['سبب القرار','Decision reason'])} onSubmit={(event) => {
        event.preventDefault(); decide(decision,read(new FormData(event.currentTarget),'reason'));
      }}><label>{t(reasonLabel)}<input name="reason" required maxLength={500} /></label>
        <button type="submit" className="button button-solid" disabled={pending}>{t(['حفظ القرار','Save decision'])}</button>
      </form>}
      <div className="enterprise-actions">
        {(detail.tab === 'requests' || detail.tab === 'orders') && <>
          {caps?.update && detailRow.status === 'draft' && <button type="button" className="button button-solid" disabled={pending}
            onClick={() => decide('submitted')}>{t(['تقديم','Submit'])}</button>}
          {caps?.approve && detailRow.status === 'submitted' && <>
            <button type="button" className="button button-solid" disabled={pending} onClick={() => decide('approved')}>{t(['اعتماد','Approve'])}</button>
            <button type="button" className="button button-subtle" disabled={pending} onClick={() => setDecision('rejected')}>{t(['رفض','Reject'])}</button>
          </>}
          {caps?.update && ['draft','submitted','approved'].includes(detailRow.status ?? '') && <button type="button" className="button button-subtle"
            disabled={pending} onClick={() => setDecision('cancelled')}>{t(['إلغاء المستند','Cancel document'])}</button>}
          {caps?.approve && detailRow.status === 'approved' && <button type="button" className="button button-subtle" disabled={pending}
            onClick={() => setDecision('closed')}>{t(['إغلاق المستند','Close document'])}</button>}
          {caps?.create && detail.tab === 'requests' && detailRow.status === 'approved' &&
            <button type="button" className="button button-subtle" disabled={pending} onClick={() => start('quote',detailRow)}>{t(labels.quote)}</button>}
        </>}
        {detail.tab === 'quotes' && <>
          {caps?.update && detailRow.status === 'requested' && <button type="button" className="button button-solid" disabled={pending}
            onClick={() => start('quoteResponse',detailRow)}>{t(labels.quoteResponse)}</button>}
          {caps?.create && detailRow.status === 'received' && <button type="button" className="button button-solid" disabled={pending}
            onClick={() => start('order',detailRow)}>{t(['تحويل إلى أمر شراء','Create order from quote'])}</button>}
          {caps?.update && (detailRow.status === 'requested' || detailRow.status === 'received') &&
            <button type="button" className="button button-subtle" disabled={pending} onClick={() => {
              const status = detailRow.status === 'requested' ? 'cancelled' : 'declined';
              if (window.confirm(t(['تأكيد إغلاق عرض السعر؟','Close this quotation?']))) void save('/quotes/' + detailRow.id + '/close',{ status },'PATCH');
            }}>{t(detailRow.status === 'requested' ? ['إلغاء الطلب','Cancel request'] : ['استبعاد العرض','Decline quote'])}</button>}
        </>}
        {caps?.post && detail.tab === 'orders' && detailRow.status === 'approved' &&
          (['receipt','bill','return'] as const).map((mode) => <button key={mode} type="button" className="button button-subtle"
            disabled={pending} onClick={() => start(mode,detailRow)}>{t(labels[mode])}</button>)}
        {caps?.post && detail.tab === 'bills' && detailRow.kind === 'bill' && <button type="button" className="button button-subtle"
          disabled={pending} onClick={() => start('debitNote',detailRow)}>{t(labels.debitNote)}</button>}
        <button type="button" className="button button-subtle" disabled={pending}
          onClick={() => { setDetail(undefined); setDecision(undefined); }}>{t(['إغلاق التفاصيل','Close details'])}</button>
      </div>
      <h5>{t(['النشاط','Activity'])}</h5>
      <ul>{detail.audit.map((event,index) => <li key={event.occurredAt + index}>{t(statuses[event.status] ?? [event.status,event.status])}
        {' · '}<time dateTime={event.occurredAt}>{fmt.format(new Date(event.occurredAt))}</time></li>)}</ul>
    </section>}
    {loading ? <p role="status">{t(['جارٍ تحميل المشتريات…','Loading purchasing records…'])}</p> : result && (result.rows.length === 0 ?
      <p>{t(['لا توجد مستندات مطابقة.','No matching purchase documents.'])}</p> : <div className="enterprise-table-wrap">
        <table className="enterprise-table"><thead><tr>
          {([['المستند','Document'],dateLabel,['المرجع أو المورد','Reference or supplier'],['الحالة','Status'],['عرض','View']] as Text[])
            .map((label) => <th scope="col" key={label[1]}>{t(label)}</th>)}
        </tr></thead><tbody>{result.rows.map((row) => <tr key={row.id}>
          <td><bdi>{row.number}</bdi></td><td><bdi>{day(row.date)}</bdi></td>
          <td>{row.supplierName ?? row.reference ?? row.supplierReference ?? row.reason ?? '—'}</td><td>{state(row)}</td>
          <td><button type="button" className="enterprise-row-link" disabled={pending} onClick={() => void inspect(tab,row.id)}>{t(['التفاصيل','Details'])}</button></td>
        </tr>)}</tbody></table>
      </div>)}
    {!loading && result && result.total > result.pageSize && <div className="enterprise-actions">
      <button type="button" className="button button-subtle" disabled={page === 1 || pending} onClick={() => setPage(page - 1)}>{t(['السابق','Previous'])}</button>
      <span>{page} / {Math.ceil(result.total / result.pageSize)}</span>
      <button type="button" className="button button-subtle" disabled={page * result.pageSize >= result.total || pending}
        onClick={() => setPage(page + 1)}>{t(['التالي','Next'])}</button>
    </div>}
    </>}
  </section>;
}
