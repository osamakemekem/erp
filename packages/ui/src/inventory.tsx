'use client';

import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { Text } from '@erp/i18n';
import { usePreferences } from './index';
import { CsvImport } from './csv-import';
import { readTraceInputs, StockTraceFields } from './stock-trace-fields';

type Warehouse = { id: string; code: string; name: string; branchId: string | null; active: boolean; locations: Location[] };
type Location = { id: string; code: string; name: string; warehouseId: string; active: boolean };
type Setup = { company: { baseCurrency: string; timeZone: string }; warehouses: Warehouse[]; branches: { id: string; name: string }[];
  capabilities: { admin: boolean; create: boolean; update: boolean; post: boolean } };
type Product = { id: string; sku: string; name: string; unitId: string; units: { id: string; code: string; name: string }[] };
type CostMethod = 'weightedAverage' | 'fifo';
type Costing = { productId: string; method: CostMethod };
type TrackingMode = 'none' | 'lot' | 'serial';
type Tracking = { productId: string; mode: TrackingMode };
type Panel = 'documents' | 'balances' | 'movements' | 'valuation' | 'inactivity' | 'reservations' | 'counts' | 'reorder-rules' | 'low-stock-alerts'
  | 'tracking-balances' | 'tracking-history' | 'receipt-aging' | 'setup';
type ReceiptAgeBasis = 'trace' | 'fifo' | 'opening' | 'unknown';
type Kind = 'receipt' | 'delivery' | 'transfer' | 'adjustment' | 'receiptReturn' | 'deliveryReturn' | 'opening';
type Line = {
  id?: string; productId: string; unitId: string; quantity: string; baseQuantity?: string; sourceId: string | null;
  destinationId: string | null; originalLineId: string | null; reservationId: string | null; inboundValue: string | null;
  costAllocations?: { id: string; quantity: string; value: string; layer: { receivedAt: string; origin: { document: { reference: string } } } }[];
  traceMovements?: { id: string; quantity: string; traceCode: { code: string; expiresOn: string | null };
    origin: { document: { reference: string } } }[];
};
type DocumentRow = {
  id: string; kind: Kind; status: 'draft' | 'posted' | 'cancelled'; reference: string; date: string; notes: string | null; ledgerEntryId: string | null;
  lines: Line[]; purchaseLinked?: boolean;
};
type ReportRow = {
  id: string; productId?: string; locationId?: string; onHand?: string; reserved?: string; quantity?: string; value?: string; consumed?: string;
  inactiveDays?: number;
  recordedOn?: string | null; ageDays?: number | null; basis?: ReceiptAgeBasis;
  releasedAt?: string | null; lastDate?: string | null; date?: string; baseQuantity?: string; reference?: string; kind?: Kind; status?: DocumentRow['status'];
  counted?: string; expected?: string; variance?: string; available?: string; minimum?: string; target?: string; suggested?: string; active?: boolean;
  availableAtOpen?: string; openedAt?: string; resolvedAt?: string | null; readAt?: string | null;
  code?: string; expiresOn?: string | null; originReference?: string; sourceId?: string | null; destinationId?: string | null; documentId?: string;
  line?: Line & { document: { id: string; reference: string; kind: Kind } };
};
type Result = { rows: ReportRow[]; total: number; pageSize: number; asOf?: string };
type Draft = { idempotencyKey: string; kind: Kind; lines: (Line & { key: string })[]; prior?: DocumentRow };

const panels: Record<Panel, Text> = {
  documents: ['مستندات المخزون', 'Stock documents'], balances: ['الأرصدة', 'Stock availability'],
  movements: ['حركة الأصناف', 'Movement history'], valuation: ['تقييم المخزون', 'Valuation'],
  inactivity: ['المخزون بلا حركة', 'Stock inactivity'],
  'receipt-aging': ['عمر المخزون حسب الاستلام', 'Stock receipt aging'],
  reservations: ['الحجوزات', 'Reservations'], setup: ['إعداد المستودعات', 'Warehouses and locations'],
  counts: ['الجرد الفعلي', 'Physical counts'], 'reorder-rules': ['إعادة الطلب', 'Reordering rules'],
  'low-stock-alerts': ['تنبيهات نقص المخزون', 'Low-stock alerts'],
  'tracking-balances': ['أرصدة التشغيلات والأرقام التسلسلية', 'Lot and serial balances'],
  'tracking-history': ['سجل التتبع', 'Trace history'],
};
const receiptAgeBasis: Record<ReceiptAgeBasis, Text> = {
  trace: ['تتبع المنشأ', 'Trace origin'], fifo: ['طبقة الوارد أولاً يصرف أولاً', 'FIFO layer'],
  opening: ['رصيد افتتاحي', 'Opening stock'], unknown: ['مصدر الاستلام غير معروف', 'Receipt origin unavailable'],
};
const kinds: Record<Kind, Text> = {
  receipt: ['استلام', 'Receipt'], delivery: ['تسليم', 'Delivery'], transfer: ['تحويل', 'Transfer'],
  adjustment: ['تسوية', 'Adjustment'], receiptReturn: ['مرتجع استلام', 'Receipt return'], deliveryReturn: ['مرتجع تسليم', 'Delivery return'],
  opening: ['مخزون افتتاحي', 'Opening stock'],
};
const statuses: Record<DocumentRow['status'], Text> = {
  draft: ['مسودة', 'Draft'], posted: ['مُرحّل', 'Posted'], cancelled: ['ملغى', 'Cancelled'],
};
const errors: Record<number, Text> = {
  400: ['راجع البيانات المدخلة.', 'Review the entered values.'],
  401: ['انتهت الجلسة.', 'Your session has expired.'],
  404: ['السجل أو الصلاحية غير متاح.', 'The record or permission is unavailable.'],
  409: ['تعذر التنفيذ بسبب حالة السجل أو الرصيد أو إعدادات الترحيل.', 'The record state, stock availability or posting setup prevents this action.'],
};
const refLabel: Text = ['المرجع', 'Reference'];
const dateLabel: Text = ['التاريخ', 'Date'];
const qtyLabel: Text = ['الكمية', 'Quantity'];
const productLabel: Text = ['الصنف', 'Product'];
const locLabel: Text = ['الموقع', 'Location'];
const fromLabel: Text = ['الموقع المصدر', 'Source location'];
const toLabel: Text = ['الموقع الوجهة', 'Destination location'];
const traceLabel: Text = ['رقم التتبع', 'Trace code'];
const expiryLabel: Text = ['انتهاء الصلاحية', 'Expiry'];
const openingTitle: Text = ['استيراد المخزون الافتتاحي', 'Import opening stock'];
const openingFields = {
  sku: ['رمز الصنف', 'SKU'], warehouseCode: ['رمز المستودع', 'Warehouse code'], locationCode: ['رمز الموقع', 'Location code'],
  quantity: qtyLabel, inboundValue: ['قيمة المخزون الوارد', 'Inbound value'], traceCode: traceLabel, expiresOn: expiryLabel,
  traceConflict: ['تعارض رقم التتبع أو تاريخ الصلاحية', 'Conflicting trace code or expiry'],
  stockAccounts: ['حساب أصل المخزون أو حساب التسوية الافتتاحية غير متاح', 'Inventory asset or opening clearing account unavailable'],
} satisfies Record<string, Text>;
const openingProblems: Record<string, Text> = {
  period: ['اختر تاريخًا حاليًا أو سابقًا في فترة محاسبية مفتوحة.', 'Choose a current or past date in an open accounting period.'],
  journal: ['أعد دفتر يومية المخزون لترحيل الأرصدة ذات القيمة.', 'Configure an inventory journal for valued stock.'],
};
const originLabel: Text = ['مستند الاستلام الأصلي', 'Original receipt'];
const amount = '^[0-9]+([.][0-9]{1,6})?$';
const money = '^[0-9]+([.][0-9]{1,4})?$';
const dateOnly = (value?: string | null) => value?.slice(0, 10) ?? '—';
const read = (data: FormData, key: string) => String(data.get(key) ?? '').trim();
const blankLine = () => ({ key: crypto.randomUUID(), productId: '', unitId: '', quantity: '',
  sourceId: null, destinationId: null, originalLineId: null, reservationId: null, inboundValue: null });
const part = (value = '0') => {
  const [whole = '0', fractional = ''] = value.split('.');
  return BigInt(whole) * 1_000_000n + BigInt(fractional.padEnd(6, '0'));
};
function remaining(total?: string, used?: string) {
  const result = part(total) - part(used);
  return (result / 1_000_000n).toString() + '.' + (result % 1_000_000n).toString().padStart(6, '0');
}
function localDate(timeZone: string) {
  const parts = new Intl.DateTimeFormat('en', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts();
  return ['year', 'month', 'day'].map((name) => parts.find((part) => part.type === name)?.value).join('-');
}
class StockRequestError extends Error {
  constructor(readonly status: number) { super('Stock request failed'); }
}
async function request<T>(base: string, path: string, options?: { signal?: AbortSignal; method?: string; data?: object }): Promise<T> {
  const response = await fetch('/workspace-api' + base + path, {
    cache: 'no-store', signal: options?.signal, method: options?.method,
    headers: options?.data ? { 'content-type': 'application/json' } : undefined,
    body: options?.data ? JSON.stringify(options.data) : undefined,
  });
  if (!response.ok) throw new StockRequestError(response.status);
  return response.json();
}

function ProductPicker({ base, selected, change, required, locked }: {
  base: string; selected: string; change: (product?: Product) => void; required?: boolean; locked?: boolean;
}) {
  const { t } = usePreferences();
  const id = useId();
  const [search, setSearch] = useState('');
  const [products, setProducts] = useState<Product[]>([]);
  const [chosen, setChosen] = useState<Product>();
  const [failed, setFailed] = useState(false);
  const [barcode, setBarcode] = useState('');
  const [scanning, setScanning] = useState(false);
  const [scanFailed, setScanFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => void request<Product[]>(base, '/products?search=' + encodeURIComponent(search), {
      signal: controller.signal,
    }).then((rows) => { setProducts(rows); setFailed(false); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); }), 180);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [base, search]);

  useEffect(() => {
    if (!selected || chosen?.id === selected || products.some((row) => row.id === selected)) return;
    const controller = new AbortController();
    void request<Product[]>(base, '/products?ids=' + selected, { signal: controller.signal })
      .then(([row]) => setChosen(row)).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [base, chosen?.id, products, selected]);

  const list = chosen && !products.some((row) => row.id === chosen.id) ? [chosen, ...products] : products;
  async function scan() {
    if (scanning || !barcode.trim()) return;
    setScanning(true);
    setScanFailed(false);
    try {
      const product = await request<Product>(base, '/products/by-barcode?' + new URLSearchParams({ code: barcode.trim() }));
      setChosen(product);
      setBarcode('');
      change(product);
    } catch { setScanFailed(true); }
    finally { setScanning(false); }
  }
  return <div className="master-lookup">
    {!locked && <><label htmlFor={id + '-search'}>{t(['بحث عن صنف', 'Find product'])}</label>
      <input id={id + '-search'} type="search" maxLength={120} value={search} onChange={(event) => setSearch(event.target.value)} /></>}
    <label htmlFor={id}>{t(productLabel)}</label>
    <select id={id} required={required} value={selected} disabled={locked} onChange={(event) => {
      const product = list.find((row) => row.id === event.target.value);
      setChosen(product); change(product);
    }}>
      <option value="">{t(required ? ['اختر صنفاً', 'Select a product'] : ['كل الأصناف', 'All products'])}</option>
      {list.map((row) => <option key={row.id} value={row.id}>{row.sku} · {row.name}</option>)}
    </select>
    {!locked && <div className="platform-inline">
      <label htmlFor={id + '-barcode'}>{t(['مسح الباركود', 'Scan barcode'])}</label>
      <input id={id + '-barcode'} maxLength={64} value={barcode} dir="ltr" disabled={scanning}
        onChange={(event) => { setBarcode(event.target.value); setScanFailed(false); }} onKeyDown={(event) => {
          if (event.key === 'Enter') { event.preventDefault(); void scan(); }
        }} />
      <button type="button" className="button button-subtle" disabled={scanning || !barcode.trim()}
        onClick={() => void scan()}>{t(['البحث بالباركود', 'Look up barcode'])}</button>
    </div>}
    {scanFailed && <span role="alert">{t(['تعذر العثور على صنف نشط بهذا الباركود.', 'No active stock item could be found for this barcode.'])}</span>}
    {failed && <span role="alert">{t(['تعذر تحميل الأصناف.', 'Products could not be loaded.'])}</span>}
  </div>;
}

function LocationPicker({ title, locations, current, change, required, locked }: {
  title: Text; locations: Location[]; current: string | null; change: (value: string | null) => void; required?: boolean; locked?: boolean;
}) {
  const { t } = usePreferences();
  const id = useId();
  return <div className="master-lookup"><label htmlFor={id}>{t(title)}</label>
    <select id={id} required={required} value={current ?? ''} disabled={locked} onChange={(event) => change(event.target.value || null)}>
      <option value="">{t(required ? ['اختر موقعاً', 'Select a location'] : ['كل المواقع', 'All locations'])}</option>
      {locations.map((item) => <option value={item.id} key={item.id}>{item.code} · {item.name}</option>)}
    </select></div>;
}

function DraftLine({ base, line, kind, locations, change }: {
  base: string; line: Line; kind: Kind; locations: Location[]; change: (patch: Partial<Line>) => void;
}) {
  const { t } = usePreferences();
  const [product, setProduct] = useState<Product>();
  const [reservations, setReservations] = useState<ReportRow[]>([]);
  const [reservationError, setReservationError] = useState(false);
  const [direction, setDirection] = useState<'in' | 'out'>('in');
  const source = ['delivery','transfer','receiptReturn'].includes(kind) || (kind === 'adjustment' && direction === 'out');
  const destination = ['receipt','transfer','deliveryReturn'].includes(kind) || (kind === 'adjustment' && direction === 'in');
  const cost = kind === 'receipt' || (kind === 'adjustment' && direction === 'in');
  const locked = Boolean(line.originalLineId);
  useEffect(() => {
    if (!line.productId || product?.id === line.productId) return;
    const controller = new AbortController();
    void request<Product[]>(base, '/products?ids=' + line.productId, { signal: controller.signal })
      .then(([row]) => setProduct(row)).catch(() => undefined);
    return () => controller.abort();
  }, [base, line.productId, product?.id]);
  useEffect(() => {
    if (kind !== 'delivery' || !line.productId || !line.sourceId) return;
    const controller = new AbortController();
    void request<Result>(base, '/reservations?productId=' + line.productId + '&locationId=' + line.sourceId, { signal: controller.signal })
      .then(({ rows }) => {
        setReservations(rows.filter((item) => !item.releasedAt && part(item.quantity) > part(item.consumed)));
        setReservationError(false);
      }).catch(() => { if (!controller.signal.aborted) setReservationError(true); });
    return () => controller.abort();
  }, [base, kind, line.productId, line.sourceId]);

  return <div className="enterprise-fields">
    <ProductPicker base={base} selected={line.productId} required locked={locked} change={(next) => {
      setProduct(next); setReservations([]); change({ productId: next?.id ?? '', unitId: next?.unitId ?? '', reservationId: null });
    }} />
    <label>{t(['الوحدة', 'Unit'])}<select aria-label={t(['الوحدة', 'Unit'])} required value={line.unitId}
      onChange={(event) => change({ unitId: event.target.value })}>
      <option value="">{t(['اختر وحدة', 'Select a unit'])}</option>
      {product?.units.map((option) => <option key={option.id} value={option.id}>{option.code} · {option.name}</option>)}
    </select></label>
    <label>{t(qtyLabel)}<input required inputMode="decimal" pattern={amount} value={line.quantity}
      onChange={(event) => change({ quantity: event.target.value })} /></label>
    {kind === 'adjustment' && <label>{t(['اتجاه التسوية', 'Adjustment direction'])}<select aria-label={t(['اتجاه التسوية', 'Adjustment direction'])}
      value={direction} onChange={(event) => {
        setDirection(event.target.value === 'in' ? 'in' : 'out');
        change({ sourceId: null, destinationId: null, inboundValue: null });
      }}><option value="in">{t(['زيادة', 'Increase'])}</option><option value="out">{t(['نقص', 'Decrease'])}</option></select></label>}
    {source && <LocationPicker title={fromLabel} locations={locations} current={line.sourceId} locked={locked} required
      change={(value) => { setReservations([]); change({ sourceId: value, reservationId: null }); }} />}
    {destination && <LocationPicker title={toLabel} locations={locations} current={line.destinationId} locked={locked} required
      change={(value) => change({ destinationId: value })} />}
    {cost && <label>{t(['إجمالي تكلفة الاستلام', 'Total inbound value'])}<input required inputMode="decimal" pattern={money}
      value={line.inboundValue ?? ''} onChange={(event) => change({ inboundValue: event.target.value })} /></label>}
    {kind === 'delivery' && line.productId && line.sourceId && <label>{t(['الحجز', 'Reservation'])}
      <select aria-label={t(['الحجز', 'Reservation'])} value={line.reservationId ?? ''}
        onChange={(event) => change({ reservationId: event.target.value || null })}>
        <option value="">{t(['من الرصيد المتاح', 'Use unreserved stock'])}</option>
        {reservations.map((item) => <option key={item.id} value={item.id}>
          {remaining(item.quantity, item.consumed)} · {item.id.slice(0, 8)}
        </option>)}
      </select>
      {reservationError && <small role="alert">{t(['تعذر تحميل الحجوزات.', 'Reservations could not be loaded.'])}</small>}
    </label>}
  </div>;
}

export function InventoryWorkspace({ companyPath }: { companyPath: string }) {
  const { t } = usePreferences();
  const base = companyPath + '/inventory';
  const [panel, setPanel] = useState<Panel>('documents');
  const [setup, setSetup] = useState<Setup>();
  const [result, setResult] = useState<Result>();
  const [page, setPage] = useState(1);
  const [productId, setProductId] = useState('');
  const [locationId, setLocationId] = useState<string | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const [detail, setDetail] = useState<DocumentRow>();
  const [editingHeader, setEditingHeader] = useState(false);
  const [draft, setDraft] = useState<Draft>();
  const openingId = useId();
  const openingButton = useRef<HTMLButtonElement>(null);
  const [openingCompany, setOpeningCompany] = useState<string>();
  const [reserve, setReserve] = useState<{ id: string; product: string; location: string | null }>();
  const [counting, setCounting] = useState(false);
  const [rule, setRule] = useState<ReportRow>();
  const [alertState, setAlertState] = useState('open');
  const [minimumDays, setMinimumDays] = useState(30);
  const [traceCode, setTraceCode] = useState('');
  const [traceExpiry, setTraceExpiry] = useState('all');
  const [warehouse, setWarehouse] = useState<Warehouse>();
  const [location, setLocation] = useState<Location>();
  const [error, setError] = useState<number>();
  const [pending, setPending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saved, setSaved] = useState(false);
  const activeLocations = setup?.warehouses.filter((item) => item.active).flatMap((item) => item.locations.filter((entry) => entry.active)) ?? [];
  const locNames = new Map(setup?.warehouses.flatMap((item) => item.locations.map((entry) => [entry.id, item.code + ' / ' + entry.name])));
  const locName = (id?: string | null) => id ? locNames.get(id) ?? id : '—';
  const itemName = (id?: string) => id ? names[id] ?? id : '—';
  const failed = (err: unknown) => setError(err instanceof StockRequestError ? err.status : 500);

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    try {
      if (panel === 'setup') {
        setSetup(await request<Setup>(base, '/setup', { signal }));
        return;
      }
      const query = new URLSearchParams({ page: String(page) });
      if (panel !== 'documents' && productId) query.set('productId', productId);
      if (panel !== 'documents' && panel !== 'valuation' && locationId) query.set('locationId', locationId);
      if (panel === 'low-stock-alerts') query.set('state', alertState);
      if (panel === 'inactivity') query.set('minimumDays', String(minimumDays));
      if (panel === 'tracking-balances') query.set('expiry', traceExpiry);
      if ((panel === 'tracking-balances' || panel === 'tracking-history') && traceCode) query.set('code', traceCode);
      const response = await request<Result>(base, '/' + panel + '?' + query, { signal });
      const ids = [...new Set(response.rows.map((row) => row.productId ?? row.line?.productId).filter(Boolean))];
      if (ids.length) {
        const products = await request<Product[]>(base, '/products?ids=' + ids.join(','), { signal });
        setNames((current) => ({ ...current, ...Object.fromEntries(products.map((item) => [item.id, item.sku + ' · ' + item.name])) }));
      }
      setResult(response);
    } catch (err) { if (!signal?.aborted) setError(err instanceof StockRequestError ? err.status : 500); }
    finally { if (!signal?.aborted) setLoading(false); }
  }, [base, panel, page, productId, locationId, alertState, minimumDays, traceCode, traceExpiry]);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);
  useEffect(() => {
    const controller = new AbortController();
    void request<Setup>(base, '/setup', { signal: controller.signal }).then(setSetup)
      .catch((err: unknown) => { if (!controller.signal.aborted) setError(err instanceof StockRequestError ? err.status : 500); });
    return () => controller.abort();
  }, [base]);

  function switchPanel(next: Panel) {
    setPanel(next); setPage(1); setProductId(''); setLocationId(null); setDetail(undefined); setDraft(undefined);
    setReserve(undefined); setResult(undefined); setWarehouse(undefined); setLocation(undefined); setEditingHeader(false); setError(undefined); setSaved(false);
    setCounting(false); setRule(undefined);
    setOpeningCompany(undefined);
    if (next !== 'tracking-balances' && next !== 'tracking-history') setTraceCode('');
  }

  async function send<T>(path: string, data: object, method: string, after?: (response: T) => void) {
    setPending(true); setError(undefined); setSaved(false);
    try {
      const response = await request<T>(base, path, { method, data });
      after?.(response); setSaved(true); await load();
    } catch (err) { failed(err); }
    finally { setPending(false); }
  }

  async function inspect(id: string) {
    setPending(true); setError(undefined);
    try {
      const document = await request<DocumentRow>(base, '/documents/' + id);
      const ids = [...new Set(document.lines.map((line) => line.productId))];
      const batches = Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) => ids.slice(i * 100, (i + 1) * 100));
      const products = (await Promise.all(batches.map((batch) => request<Product[]>(base, '/products?ids=' + batch.join(','))))).flat();
      setNames((current) => ({ ...current, ...Object.fromEntries(products.map((item) => [item.id, item.sku + ' · ' + item.name])) }));
      setDetail(document); setDraft(undefined); setEditingHeader(false);
    } catch (err) { failed(err); }
    finally { setPending(false); }
  }

  function saveDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft) return;
    const form = new FormData(event.currentTarget);
    void send<DocumentRow>('/documents', {
      idempotencyKey: draft.idempotencyKey, kind: draft.kind, date: read(form, 'date'),
      reference: read(form, 'reference'), notes: read(form, 'notes') || null,
      lines: draft.lines.map(({ key, productId, unitId, quantity, sourceId, destinationId, originalLineId, reservationId, inboundValue }) =>
        ({ productId, unitId, quantity, sourceId, destinationId, originalLineId, reservationId, inboundValue, traceInputs: readTraceInputs(form, key) })),
    }, 'POST', (document) => { setDraft(undefined); setDetail(document); });
  }

  function beginReturn(document: DocumentRow) {
    const returningReceipt = document.kind === 'receipt';
    setDraft({ idempotencyKey: crypto.randomUUID(), kind: returningReceipt ? 'receiptReturn' : 'deliveryReturn', prior: document,
      lines: document.lines.map((line) => ({
        ...blankLine(), originalLineId: line.id ?? null, productId: line.productId, unitId: line.unitId, quantity: line.quantity,
        sourceId: returningReceipt ? line.destinationId : null, destinationId: returningReceipt ? null : line.sourceId,
      })),
    });
  }

  function confirmDocument(action: 'post' | 'cancel', document: DocumentRow) {
    if (window.confirm(t(action === 'post' ? ['ترحيل المستند وتحديث الأرصدة؟', 'Post the document and update stock?']
      : ['إلغاء هذه المسودة؟', 'Cancel this draft?']))) {
      void send<DocumentRow>('/documents/' + document.id + '/' + action, {}, 'PATCH', setDetail);
    }
  }

  const columns: Record<Exclude<Panel,'setup'>, Text[]> = {
    documents: [refLabel, dateLabel, ['النوع', 'Type'], ['الحالة', 'Status'], ['عرض', 'View']],
    balances: [productLabel, locLabel, ['في المخزون', 'On hand'], ['محجوز', 'Reserved'], ['متاح', 'Available']],
    movements: [refLabel, dateLabel, productLabel, fromLabel, toLabel, qtyLabel, ['القيمة', 'Value']],
    valuation: [productLabel, qtyLabel, ['القيمة', 'Value'], ['آخر حركة', 'Last movement']],
    inactivity: [productLabel, locLabel, ['في المخزون', 'On hand'], ['محجوز', 'Reserved'], ['متاح', 'Available'],
      ['آخر حركة', 'Last movement'], ['أيام بلا حركة', 'Inactive days']],
    'receipt-aging': [productLabel, locLabel, qtyLabel, ['تاريخ التسجيل', 'Recorded date'], ['العمر بالأيام', 'Age in days'], ['مصدر العمر', 'Age basis']],
    reservations: [productLabel, locLabel, qtyLabel, ['متبقي', 'Remaining'], ['الحالة', 'Status'], ['الإجراء', 'Action']],
    counts: [refLabel, dateLabel, productLabel, locLabel, ['متوقع', 'Expected'], ['معدود', 'Counted'], ['الفرق', 'Variance']],
    'reorder-rules': [productLabel, locLabel, ['الحد الأدنى', 'Minimum'], ['الهدف', 'Target'], ['متاح', 'Available'],
      ['المقترح', 'Suggested replenishment'], ['الحالة', 'Status'], ['الإجراء', 'Action']],
    'low-stock-alerts': [productLabel, locLabel, ['تاريخ التنبيه', 'Opened'], ['الحد الأدنى', 'Minimum'],
      ['متاح عند التنبيه', 'Available when opened'], ['الحالة', 'Status'], ['الإجراء', 'Action']],
    'tracking-balances': [productLabel, traceLabel, locLabel, expiryLabel, qtyLabel],
    'tracking-history': [productLabel, traceLabel, dateLabel, refLabel, originLabel, fromLabel, toLabel, qtyLabel],
  };

  function cells(row: ReportRow) {
    switch (panel) {
      case 'documents': return <><td>{row.reference}</td><td><bdi>{dateOnly(row.date)}</bdi></td><td>{row.kind && t(kinds[row.kind])}</td>
        <td>{row.status && t(statuses[row.status])}</td><td><button type="button" className="enterprise-row-link" disabled={pending}
          onClick={() => void inspect(row.id)}>{t(['التفاصيل', 'Details'])}</button></td></>;
      case 'balances': return <><td>{itemName(row.productId)}</td><td>{locName(row.locationId)}</td><td><bdi>{row.onHand}</bdi></td>
        <td><bdi>{row.reserved}</bdi></td><td><bdi>{remaining(row.onHand, row.reserved)}</bdi></td></>;
      case 'movements': return <><td>{row.line?.document.reference}</td><td><bdi>{dateOnly(row.date)}</bdi></td><td>{itemName(row.line?.productId)}</td>
        <td>{locName(row.line?.sourceId)}</td><td>{locName(row.line?.destinationId)}</td><td><bdi>{row.baseQuantity}</bdi></td>
        <td><bdi>{row.value} {setup?.company.baseCurrency}</bdi></td></>;
      case 'valuation': return <><td>{itemName(row.productId)}</td><td><bdi>{row.quantity}</bdi></td><td><bdi>{row.value} {setup?.company.baseCurrency}</bdi></td>
        <td><bdi>{dateOnly(row.lastDate)}</bdi></td></>;
      case 'inactivity': return <><td>{itemName(row.productId)}</td><td>{locName(row.locationId)}</td>
        <td><bdi>{row.onHand}</bdi></td><td><bdi>{row.reserved}</bdi></td><td><bdi>{row.available}</bdi></td>
        <td><bdi>{dateOnly(row.lastDate)}</bdi></td><td><bdi>{row.inactiveDays}</bdi></td></>;
      case 'receipt-aging': return <><td>{itemName(row.productId)}</td><td>{locName(row.locationId)}</td>
        <td><bdi>{row.quantity}</bdi></td><td><bdi>{dateOnly(row.recordedOn)}</bdi></td><td><bdi>{row.ageDays ?? '—'}</bdi></td>
        <td>{row.basis && t(receiptAgeBasis[row.basis])}</td></>;
      case 'reservations': {
        const held = !row.releasedAt && part(row.quantity) > part(row.consumed);
        return <><td>{itemName(row.productId)}</td><td>{locName(row.locationId)}</td><td><bdi>{row.quantity}</bdi></td>
          <td><bdi>{held ? remaining(row.quantity, row.consumed) : '0'}</bdi></td>
          <td>{t(row.releasedAt ? ['محرر', 'Released'] : held ? ['محجوز', 'Reserved'] : ['مستهلك', 'Consumed'])}</td>
          <td>{held && setup?.capabilities.update && <button type="button" className="enterprise-row-link" disabled={pending}
            onClick={() => { if (window.confirm(t(['تحرير الكمية المتبقية؟', 'Release the remaining quantity?'])))
              void send('/reservations/' + row.id + '/release', {}, 'PATCH'); }}>{t(['تحرير', 'Release'])}</button>}</td></>;
      }
      case 'counts': return <><td>{row.reference}</td><td><bdi>{dateOnly(row.date)}</bdi></td><td>{itemName(row.productId)}</td>
        <td>{locName(row.locationId)}</td><td><bdi>{row.expected}</bdi></td><td><bdi>{row.counted}</bdi></td><td><bdi>{row.variance}</bdi></td></>;
      case 'reorder-rules': return <><td>{itemName(row.productId)}</td><td>{locName(row.locationId)}</td>
        <td><bdi>{row.minimum}</bdi></td><td><bdi>{row.target}</bdi></td><td><bdi>{row.available}</bdi></td><td><bdi>{row.suggested}</bdi></td>
        <td>{row.active ? t(['نشط', 'Active']) : t(['مؤرشف', 'Archived'])}</td>
        <td>{setup?.capabilities.admin && <button type="button" className="enterprise-row-link" disabled={pending}
          onClick={() => setRule(row)}>{t(['تعديل', 'Edit'])}</button>}</td></>;
      case 'low-stock-alerts': return <><td>{itemName(row.productId)}</td><td>{locName(row.locationId)}</td><td><bdi>{dateOnly(row.openedAt)}</bdi></td>
        <td><bdi>{row.minimum}</bdi></td><td><bdi>{row.availableAtOpen}</bdi></td>
        <td>{row.resolvedAt ? t(['مغلق', 'Resolved']) : t(['مفتوح', 'Open'])}</td>
        <td>{row.readAt ? t(['مقروء', 'Read']) : <button type="button" className="enterprise-row-link" disabled={pending}
          onClick={() => void send('/low-stock-alerts/' + row.id + '/read', {}, 'PATCH')}>{t(['تحديد كمقروء', 'Mark as read'])}</button>}</td></>;
      case 'tracking-balances': return <><td>{itemName(row.productId)}</td><td><bdi>{row.code}</bdi></td>
        <td>{locName(row.locationId)}</td><td><bdi>{dateOnly(row.expiresOn)}</bdi></td><td><bdi>{row.quantity}</bdi></td></>;
      case 'tracking-history': return <><td>{itemName(row.productId)}</td><td><bdi>{row.code}</bdi></td><td><bdi>{dateOnly(row.date)}</bdi></td>
        <td>{row.reference}</td><td>{row.originReference}</td><td>{locName(row.sourceId)}</td><td>{locName(row.destinationId)}</td>
        <td><bdi>{row.quantity}</bdi></td></>;
      case 'setup': return null;
    }
  }

  return <div className="enterprise-stack" aria-busy={pending || loading}>
    <div className="enterprise-tabs" aria-label={t(['أقسام المخزون', 'Inventory sections'])}>
      {(Object.entries(panels) as [Panel, Text][]).map(([key, label]) => <button key={key} type="button" className="enterprise-row-link"
        aria-pressed={panel === key} disabled={pending} onClick={() => switchPanel(key)}>{t(label)}</button>)}
    </div>
    {error !== undefined && <div className="enterprise-alert" role="alert">
      {t(errors[error] ?? ['تعذر إتمام عملية المخزون.', 'The stock operation could not be completed.'])}
      <button type="button" className="button button-subtle" onClick={() => { setError(undefined); void load(); }}>{t(['إعادة التحميل', 'Reload'])}</button>
    </div>}
    {saved && <p role="status">{t(['تم الحفظ.', 'Saved.'])}</p>}
    {panel === 'setup' && setup && <StockSetup setup={setup} pending={pending} warehouse={warehouse} location={location}
      editWarehouse={setWarehouse} editLocation={setLocation}
      onSave={(path, values, id) => void send(path + (id ? '/' + id : ''), values, id ? 'PATCH' : 'POST', () => {
        setWarehouse(undefined); setLocation(undefined);
      })} />}
    {panel === 'setup' && setup && <StockCosting base={base} admin={setup.capabilities.admin} pending={pending}
      save={(id, method, after) => void send<Costing>('/products/' + id + '/cost-method', { method }, 'PATCH', after)}
      saveTracking={(id, mode, after) => void send<Tracking>('/products/' + id + '/tracking-mode', { mode }, 'PATCH', after)} />}
    {panel !== 'setup' && setup && <>
      <div className="enterprise-panel-title"><h3>{t(panels[panel])}</h3>
        {setup.capabilities.create && panel === 'documents' && <div className="enterprise-actions">
          <button type="button" className="button button-solid" disabled={pending || activeLocations.length === 0} onClick={() => {
            setOpeningCompany(undefined); setDetail(undefined); setDraft({ idempotencyKey: crypto.randomUUID(), kind: 'receipt', lines: [blankLine()] });
          }}>{t(['مستند جديد', 'New stock document'])}</button>
          <button ref={openingButton} type="button" className="button button-subtle" aria-controls={openingId}
            aria-expanded={openingCompany === companyPath} disabled={pending || activeLocations.length === 0} onClick={() => {
              setDraft(undefined); setOpeningCompany(openingCompany === companyPath ? undefined : companyPath);
            }}>{t(openingTitle)}</button>
        </div>}
        {setup.capabilities.create && panel === 'reservations' && <button type="button" className="button button-solid" disabled={pending || activeLocations.length === 0}
          onClick={() => setReserve({ id: crypto.randomUUID(), product: '', location: null })}>{t(['حجز جديد', 'New reservation'])}</button>}
        {setup.capabilities.create && setup.capabilities.post && panel === 'counts' && <button type="button" className="button button-solid"
          disabled={pending || activeLocations.length === 0} onClick={() => setCounting(true)}>{t(['جرد جديد', 'New physical count'])}</button>}
        {setup.capabilities.admin && panel === 'reorder-rules' && <button type="button" className="button button-solid"
          disabled={pending || activeLocations.length === 0} onClick={() => setRule({ id: '', active: true })}>{t(['قاعدة جديدة', 'New reorder rule'])}</button>}
      </div>
      {panel === 'documents' && setup.capabilities.create && openingCompany === companyPath && <CsvImport key={companyPath}
        id={openingId} path={'/workspace-api' + base + '/opening-stock'} filename="opening-stock-template.csv" title={openingTitle}
        recordCode={openingFields.sku} fields={openingFields} refresh={() => page === 1 ? load() : setPage(1)}
        close={() => { setOpeningCompany(undefined); openingButton.current?.focus(); }}
        draft={{
          controls: <>
            <label>{t(dateLabel)}<input name="date" type="date" max={localDate(setup.company.timeZone)} required /></label>
            <label>{t(refLabel)}<input name="reference" maxLength={80} required /></label>
            <label>{t(['ملاحظات', 'Notes'])}<input name="notes" maxLength={500} /></label>
          </>,
          context: (form) => {
            const notes = read(form, 'notes');
            return { date: read(form, 'date'), reference: read(form, 'reference'), ...(notes ? { notes } : {}) };
          },
          columns: [['name', productLabel], ['location', locLabel], ['quantity', qtyLabel], ['value', openingFields.inboundValue], ['traceCode', traceLabel]],
          submitText: ['إنشاء مسودة مخزون افتتاحي', 'Create opening stock draft'],
          savedText: ['حُفظت مسودة المخزون الافتتاحي للمراجعة.', 'Opening stock draft saved for review.'],
          totals: ({ problems, totalValue, currency }) => <>
            <p>{t(['إجمالي قيمة المخزون الافتتاحي', 'Total opening value'])} <bdi>{totalValue} {currency}</bdi></p>
            {problems?.map((problem) => <p className="enterprise-alert" role="alert" key={problem}>{t(openingProblems[problem] ?? [problem, problem])}</p>)}
          </>,
        }} />}
      {(['documents', 'reservations', 'counts', 'reorder-rules'] as Panel[]).includes(panel) && activeLocations.length === 0 &&
        <p>{t(['أضف مستودعاً وموقعاً نشطاً قبل بدء العمليات.', 'An active warehouse and location are required for stock operations.'])}</p>}
      {panel !== 'documents' && <div className="enterprise-fields">
        <ProductPicker base={base} selected={productId} change={(item) => { setPage(1); setProductId(item?.id ?? ''); }} />
        {panel !== 'valuation' && <LocationPicker title={locLabel} locations={activeLocations} current={locationId}
          change={(item) => { setPage(1); setLocationId(item); }} />}
        {panel === 'low-stock-alerts' && <label>{t(['حالة التنبيه', 'Alert status'])}<select value={alertState}
          onChange={(event) => { setPage(1); setAlertState(event.target.value); }}>
          <option value="open">{t(['مفتوح', 'Open'])}</option><option value="resolved">{t(['مغلق', 'Resolved'])}</option>
          <option value="all">{t(['الكل', 'All'])}</option>
        </select></label>}
      </div>}
      {panel === 'inactivity' && <form className="platform-inline" onSubmit={(event) => {
        event.preventDefault(); setPage(1); setMinimumDays(Number(read(new FormData(event.currentTarget), 'minimumDays')));
      }}><label>{t(['الحد الأدنى للأيام بلا حركة', 'Minimum inactive days'])}
        <input type="number" name="minimumDays" min={0} max={36500} required defaultValue={minimumDays} />
      </label><button className="button button-subtle" disabled={pending}>{t(['تطبيق', 'Apply'])}</button>
        {result?.asOf && <span>{t(['حتى تاريخ', 'As of'])} <bdi>{result.asOf}</bdi></span>}
      </form>}
      {panel === 'receipt-aging' && result?.asOf && <p>{t(['حتى تاريخ', 'As of'])} <bdi>{result.asOf}</bdi></p>}
      {(panel === 'tracking-balances' || panel === 'tracking-history') && <form className="platform-inline" onSubmit={(event) => {
        event.preventDefault(); setPage(1); setTraceCode(read(new FormData(event.currentTarget), 'traceCode'));
      }}><label>{t(traceLabel)}<input name="traceCode" maxLength={64} key={traceCode} defaultValue={traceCode} /></label>
        {panel === 'tracking-balances' && <label>{t(expiryLabel)}<select value={traceExpiry} onChange={(event) => {
          setPage(1); setTraceExpiry(event.target.value);
        }}><option value="all">{t(['الكل', 'All'])}</option><option value="expired">{t(['منتهي الصلاحية', 'Expired'])}</option>
          <option value="expiring">{t(['ينتهي خلال ٣٠ يومًا', 'Expires within 30 days'])}</option></select></label>}
        <button className="button button-subtle" disabled={pending}>{t(['بحث', 'Search'])}</button>
      </form>}
      {reserve && <form className="enterprise-form" aria-label={t(['حجز جديد', 'New reservation'])} onSubmit={(event) => {
        event.preventDefault(); const data = new FormData(event.currentTarget);
        void send('/reservations', { idempotencyKey: reserve.id, productId: reserve.product, locationId: reserve.location, quantity: read(data, 'quantity') },
          'POST', () => setReserve(undefined));
      }}><div className="enterprise-fields">
        <ProductPicker base={base} required selected={reserve.product} change={(item) => setReserve({ ...reserve, product: item?.id ?? '' })} />
        <LocationPicker title={locLabel} locations={activeLocations} current={reserve.location} required
          change={(item) => setReserve({ ...reserve, location: item })} />
        <label>{t(['كمية بالوحدة الأساسية', 'Base unit quantity'])}<input name="quantity" required inputMode="decimal" pattern={amount} /></label>
      </div><button type="submit" className="button button-solid" disabled={pending}>{t(['حجز', 'Reserve'])}</button>
        <button type="button" className="button button-subtle" onClick={() => setReserve(undefined)} disabled={pending}>{t(['إغلاق', 'Close'])}</button>
      </form>}
      {counting && <CountForm base={base} locations={activeLocations} day={localDate(setup.company.timeZone)} pending={pending}
        close={() => setCounting(false)} save={(data) => void send('/counts', data, 'POST', () => setCounting(false))} />}
      {rule && <ReorderForm key={rule.id} base={base} row={rule} locations={activeLocations} pending={pending}
        close={() => setRule(undefined)} save={(data) => void send('/reorder-rules' + (rule.id ? '/' + rule.id : ''), data,
          rule.id ? 'PATCH' : 'POST', () => setRule(undefined))} />}
      {draft && <form className="enterprise-form" aria-label={t(['مستند مخزون', 'Stock document'])} onSubmit={saveDraft} key={draft.idempotencyKey}>
        <div className="enterprise-fields">
          <label>{t(['نوع المستند', 'Document type'])}<select aria-label={t(['نوع المستند', 'Document type'])}
            disabled={Boolean(draft.prior)} value={draft.kind} onChange={(event) => setDraft({
              ...draft, kind: event.target.value as Kind, lines: [blankLine()],
              })}>{(Object.entries(kinds) as [Kind, Text][]).filter(([key]) => draft.prior ? key === draft.kind : key !== 'opening' && !key.endsWith('Return'))
              .map(([key, label]) => <option key={key} value={key}>{t(label)}</option>)}</select></label>
          <label>{t(dateLabel)}<input required type="date" name="date" defaultValue={localDate(setup.company.timeZone)} /></label>
          <label>{t(refLabel)}<input required maxLength={80} name="reference" /></label>
          <label>{t(['ملاحظات', 'Notes'])}<input maxLength={500} name="notes" /></label>
        </div>
        {draft.lines.map((line, index) => <fieldset key={line.key}>
          <legend>{t(['البند', 'Line'])} {index + 1}</legend>
          <DraftLine base={base} line={line} kind={draft.kind} locations={activeLocations} change={(patch) => setDraft((current) =>
            current && { ...current, lines: current.lines.map((row) => row.key === line.key ? { ...row, ...patch } : row) })} />
          <StockTraceFields prefix={line.key} inbound={draft.kind === 'receipt' || (draft.kind === 'adjustment' && Boolean(line.destinationId))} />
          {draft.lines.length > 1 && <button type="button" className="button button-subtle" disabled={pending}
            onClick={() => setDraft({ ...draft, lines: draft.lines.filter((item) => item.key !== line.key) })}>{t(['حذف البند', 'Remove line'])}</button>}
        </fieldset>)}
        <div className="enterprise-actions">
          {!draft.prior && draft.lines.length < 100 && <button type="button" className="button button-subtle" disabled={pending}
            onClick={() => setDraft({ ...draft, lines: [...draft.lines, blankLine()] })}>{t(['إضافة بند', 'Add line'])}</button>}
          <button type="submit" className="button button-solid" disabled={pending}>{t(['حفظ المسودة', 'Save stock draft'])}</button>
          <button type="button" className="button button-subtle" disabled={pending} onClick={() => setDraft(undefined)}>{t(['إغلاق', 'Close'])}</button>
        </div>
      </form>}
      {detail && !draft && <section className="enterprise-form" aria-label={t(['تفاصيل مستند المخزون', 'Stock document details'])}>
        <h4>{detail.reference} · {t(kinds[detail.kind])} · {t(statuses[detail.status])}</h4>
        <p><bdi>{dateOnly(detail.date)}</bdi>{detail.notes ? ' · ' + detail.notes : ''}</p>
        {detail.ledgerEntryId && <p>{t(['مرتبط بقيد في دفتر المخزون', 'Posted to the inventory journal'])}</p>}
        <div className="enterprise-table-wrap"><table className="enterprise-table">
          <thead><tr>{[productLabel, fromLabel, toLabel, qtyLabel, ['كمية أساسية', 'Base quantity'] as Text].map((label) =>
            <th scope="col" key={label[1]}>{t(label)}</th>)}</tr></thead>
          <tbody>{detail.lines.map((line) => <tr key={line.id}><td>{itemName(line.productId)}</td><td>{locName(line.sourceId)}</td>
            <td>{locName(line.destinationId)}</td><td><bdi>{line.quantity}</bdi></td><td><bdi>{line.baseQuantity}</bdi></td></tr>)}</tbody>
        </table></div>
        {detail.lines.some((line) => line.costAllocations?.length) && <div className="enterprise-table-wrap"><table className="enterprise-table">
          <caption>{t(['طبقات تكلفة الوارد أولاً يصرف أولاً', 'FIFO cost allocations'])}</caption>
          <thead><tr>{[productLabel, ['مستند الوارد', 'Inbound document'] as Text, dateLabel, qtyLabel, ['القيمة', 'Value'] as Text]
            .map((label) => <th scope="col" key={label[1]}>{t(label)}</th>)}</tr></thead>
          <tbody>{detail.lines.flatMap((line) => (line.costAllocations ?? []).map((allocation) => <tr key={allocation.id}>
            <td>{itemName(line.productId)}</td><td>{allocation.layer.origin.document.reference}</td>
            <td><bdi>{dateOnly(allocation.layer.receivedAt)}</bdi></td><td><bdi>{allocation.quantity}</bdi></td>
            <td><bdi>{allocation.value} {setup.company.baseCurrency}</bdi></td>
          </tr>))}</tbody>
        </table></div>}
        {detail.lines.some((line) => line.traceMovements?.length) && <div className="enterprise-table-wrap"><table className="enterprise-table">
          <caption>{t(['التشغيلات والأرقام التسلسلية', 'Lots and serials'])}</caption>
          <thead><tr>{[productLabel, traceLabel, originLabel, expiryLabel, qtyLabel].map((label) => <th scope="col" key={label[1]}>{t(label)}</th>)}</tr></thead>
          <tbody>{detail.lines.flatMap((line) => (line.traceMovements ?? []).map((entry) => <tr key={entry.id}>
            <td>{itemName(line.productId)}</td><td><bdi>{entry.traceCode.code}</bdi></td><td>{entry.origin.document.reference}</td>
            <td><bdi>{dateOnly(entry.traceCode.expiresOn)}</bdi></td><td><bdi>{entry.quantity}</bdi></td>
          </tr>))}</tbody>
        </table></div>}
        {editingHeader && <form className="enterprise-fields" onSubmit={(event) => {
          event.preventDefault(); const values = new FormData(event.currentTarget);
          void send<DocumentRow>('/documents/' + detail.id, {
            date: read(values, 'date'), reference: read(values, 'reference'), notes: read(values, 'notes') || null,
          }, 'PATCH', (response) => { setDetail(response); setEditingHeader(false); });
        }}><label>{t(dateLabel)}<input type="date" name="date" required defaultValue={dateOnly(detail.date)} /></label>
          <label>{t(refLabel)}<input name="reference" maxLength={80} required defaultValue={detail.reference} /></label>
          <label>{t(['ملاحظات', 'Notes'])}<input name="notes" maxLength={500} defaultValue={detail.notes ?? ''} /></label>
          <button type="submit" className="button button-solid" disabled={pending}>{t(['حفظ التفاصيل', 'Save details'])}</button>
        </form>}
        <div className="enterprise-actions">
          {detail.status === 'draft' && setup.capabilities.post && <button type="button" className="button button-solid" disabled={pending}
            onClick={() => confirmDocument('post', detail)}>{t(['ترحيل المستند', 'Post stock document'])}</button>}
          {detail.status === 'draft' && setup.capabilities.update && <>
            {detail.kind !== 'opening' && <button type="button" className="button button-subtle" disabled={pending}
              onClick={() => setEditingHeader(!editingHeader)}>{t(['تعديل التفاصيل', 'Edit details'])}</button>}
            <button type="button" className="button button-subtle" disabled={pending} onClick={() => confirmDocument('cancel', detail)}>{t(['إلغاء المسودة', 'Cancel draft'])}</button></>}
          {detail.purchaseLinked && <span>{t(['إدارة المرتجعات في المشتريات', 'Manage returns in Purchasing'])}</span>}
          {detail.status === 'posted' && setup.capabilities.create && !detail.purchaseLinked && (detail.kind === 'receipt' || detail.kind === 'delivery') &&
            <button type="button" className="button button-subtle" disabled={pending} onClick={() => beginReturn(detail)}>{t(['إنشاء مرتجع', 'Create return'])}</button>}
          <button type="button" className="button button-subtle" disabled={pending}
            onClick={() => { setDetail(undefined); setEditingHeader(false); }}>{t(['إغلاق التفاصيل', 'Close details'])}</button>
        </div>
      </section>}
      {!loading && result && (result.rows.length === 0 ? <p>{t(['لا توجد سجلات مطابقة.', 'No matching stock records.'])}</p> :
        <div className="enterprise-table-wrap" role="region" aria-label={t(panels[panel])} tabIndex={0}>
          <table className="enterprise-table">
          <thead><tr>{columns[panel].map((label) => <th scope="col" key={label[1]}>{t(label)}</th>)}</tr></thead>
          <tbody>{result.rows.map((row) => <tr key={row.id}>{cells(row)}</tr>)}</tbody>
        </table></div>)}
      {!loading && result && result.total > result.pageSize && <div className="enterprise-actions">
        <button type="button" className="button button-subtle" disabled={page <= 1 || pending} onClick={() => setPage(page - 1)}>{t(['السابق', 'Previous'])}</button>
        <span>{page} / {Math.ceil(result.total / result.pageSize)}</span>
        <button type="button" className="button button-subtle" disabled={page * result.pageSize >= result.total || pending}
          onClick={() => setPage(page + 1)}>{t(['التالي', 'Next'])}</button>
      </div>}
    </>}
    {loading && <p role="status">{t(['جارٍ تحميل المخزون…', 'Loading inventory…'])}</p>}
  </div>;
}


function CountForm({ base, locations, day, pending, close, save }: {
  base: string; locations: Location[]; day: string; pending: boolean; close: () => void; save: (data: object) => void;
}) {
  const { t } = usePreferences();
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [productId, setProductId] = useState('');
  const [locationId, setLocationId] = useState<string | null>(null);
  const [counted, setCounted] = useState('');
  const [basis, setBasis] = useState<{ productId: string; locationId: string; quantity: string }>();
  const [failed, setFailed] = useState(false);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    if (!productId || !locationId) return;
    const controller = new AbortController();
    void request<Result>(base, '/balances?productId=' + productId + '&locationId=' + locationId, { signal: controller.signal })
      .then(({ rows }) => {
        setBasis({ productId, locationId, quantity: rows[0]?.onHand ?? '0' }); setFailed(false);
      }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [base, productId, locationId, refresh]);
  const expected = basis?.productId === productId && basis.locationId === locationId ? basis.quantity : undefined;
  const increase = expected !== undefined && new RegExp(amount).test(counted) && part(counted) > part(expected);
  return <form className="enterprise-form" aria-label={t(['الجرد الفعلي', 'Physical count'])} onSubmit={(event) => {
    event.preventDefault();
    if (expected === undefined) return;
    const values = new FormData(event.currentTarget);
    save({ idempotencyKey, productId, locationId, expected, counted, date: read(values, 'date'), reference: read(values, 'reference'),
      inboundValue: increase ? read(values, 'inboundValue') : null, traceInputs: readTraceInputs(values, 'count') });
  }}>
    <div className="enterprise-fields">
      <ProductPicker base={base} selected={productId} required change={(item) => {
        const nextProductId = item?.id ?? '';
        if (nextProductId === productId) return;
        setBasis(undefined);
        setProductId(nextProductId);
      }} />
      <LocationPicker title={locLabel} locations={locations} current={locationId} required change={(item) => { setBasis(undefined); setLocationId(item); }} />
      <label>{t(dateLabel)}<input type="date" name="date" required defaultValue={day} /></label>
      <label>{t(refLabel)}<input name="reference" maxLength={80} required /></label>
      <label>{t(['الكمية المتوقعة', 'Expected quantity'])}<output><bdi>{expected ?? '—'}</bdi></output></label>
      <label>{t(['الكمية المعدودة', 'Counted quantity'])}<input value={counted} onChange={(event) => setCounted(event.target.value)}
        pattern={amount} inputMode="decimal" required /></label>
      {increase && <label>{t(['قيمة الزيادة', 'Value of additional stock'])}<input name="inboundValue" pattern={money} inputMode="decimal" required /></label>}
    </div>
    {expected !== undefined && new RegExp(amount).test(counted) && part(counted) !== part(expected) && <StockTraceFields prefix="count" inbound={increase} />}
    {failed && <p role="alert">{t(['تعذر تحميل الرصيد المتوقع.', 'The expected balance could not be loaded.'])}</p>}
    <div className="enterprise-actions">
      <button type="submit" className="button button-solid" disabled={pending || expected === undefined}>{t(['ترحيل الجرد', 'Post count'])}</button>
      <button type="button" className="button button-subtle" disabled={pending || !productId || !locationId}
        onClick={() => { setBasis(undefined); setRefresh(refresh + 1); }}>{t(['تحديث الرصيد المتوقع', 'Refresh expected quantity'])}</button>
      <button type="button" className="button button-subtle" disabled={pending} onClick={close}>{t(['إغلاق', 'Close'])}</button>
    </div>
  </form>;
}

function ReorderForm({ base, row, locations, pending, close, save }: {
  base: string; row: ReportRow; locations: Location[]; pending: boolean; close: () => void; save: (data: object) => void;
}) {
  const { t } = usePreferences();
  const [productId, setProductId] = useState(row.productId ?? '');
  const [locationId, setLocationId] = useState<string | null>(row.locationId ?? null);
  return <form className="enterprise-form" aria-label={t(['قاعدة إعادة الطلب', 'Reorder rule'])} onSubmit={(event) => {
    event.preventDefault(); const values = new FormData(event.currentTarget);
    save({ productId, locationId, minimum: read(values, 'minimum'), target: read(values, 'target'), active: values.has('active') });
  }}><div className="enterprise-fields">
    <ProductPicker base={base} selected={productId} required change={(item) => setProductId(item?.id ?? '')} />
    <LocationPicker title={locLabel} locations={locations} current={locationId} required change={setLocationId} />
    <label>{t(['الحد الأدنى', 'Minimum'])}<input name="minimum" pattern={amount} inputMode="decimal" defaultValue={row.minimum} required /></label>
    <label>{t(['الهدف', 'Target'])}<input name="target" pattern={amount} inputMode="decimal" defaultValue={row.target} required /></label>
    <label className="platform-check"><input type="checkbox" name="active" defaultChecked={row.active} />{t(['نشط', 'Active'])}</label>
  </div><div className="enterprise-actions">
    <button type="submit" className="button button-solid" disabled={pending}>{t(['حفظ القاعدة', 'Save reorder rule'])}</button>
    <button type="button" className="button button-subtle" disabled={pending} onClick={close}>{t(['إغلاق', 'Close'])}</button>
  </div></form>;
}

function StockSetup({ setup, pending, warehouse, location, editWarehouse, editLocation, onSave }: {
  setup: Setup; pending: boolean; warehouse?: Warehouse; location?: Location;
  editWarehouse: (warehouse?: Warehouse) => void; editLocation: (location?: Location) => void;
  onSave: (path: string, data: object, id?: string) => void;
}) {
  const { t } = usePreferences();
  const code: Text = ['الرمز', 'Code'];
  const name: Text = ['الاسم', 'Name'];
  const active: Text = ['نشط', 'Active'];
  const warehouseName: Text = ['المستودع', 'Warehouse'];
  const warehouseForm = t(['بيانات المستودع', 'Warehouse form']);
  const locationForm = t(['بيانات الموقع', 'Location form']);
  function submit(event: FormEvent<HTMLFormElement>, kind: 'warehouse' | 'location') {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const data = { code: read(values, 'code'), name: read(values, 'name'), active: values.has('active') };
    if (kind === 'warehouse') onSave('/warehouses', { ...data, branchId: read(values, 'branchId') || null }, warehouse?.id);
    else onSave('/locations', { ...data, warehouseId: read(values, 'warehouseId') }, location?.id);
  }
  return <>
    {setup.warehouses.length === 0 && <p>{t(['لا توجد مستودعات.', 'No warehouses.'])}</p>}
    {setup.warehouses.map((item) => <details key={item.id} open>
      <summary>{item.code} · {item.name} {item.active ? '' : t(['(مؤرشف)', '(Archived)'])}</summary>
      {setup.capabilities.admin && <button type="button" className="enterprise-row-link" disabled={pending} onClick={() => editWarehouse(item)}>{t(['تعديل المستودع', 'Edit warehouse'])}</button>}
      <ul>{item.locations.map((entry) => <li key={entry.id}>{entry.code} · {entry.name} {entry.active ? '' : t(['(مؤرشف)', '(Archived)'])}
        {setup.capabilities.admin && <button type="button" className="enterprise-row-link" disabled={pending} onClick={() => editLocation(entry)}>{t(['تعديل الموقع', 'Edit location'])}</button>}
      </li>)}</ul>
    </details>)}
    {setup.capabilities.admin && <div className="enterprise-stack">
      <form className="enterprise-form" aria-label={warehouseForm} key={warehouse?.id ?? 'warehouse'} onSubmit={(event) => submit(event, 'warehouse')}>
        <h4>{t(warehouse ? ['تعديل المستودع', 'Edit warehouse'] : ['إضافة مستودع', 'Add warehouse'])}</h4>
        <div className="enterprise-fields">
          <label>{t(code)}<input name="code" maxLength={32} required defaultValue={warehouse?.code} /></label>
          <label>{t(name)}<input name="name" maxLength={120} required defaultValue={warehouse?.name} /></label>
          <label>{t(['الفرع', 'Branch'])}<select name="branchId" aria-label={t(['الفرع', 'Branch'])} defaultValue={warehouse?.branchId ?? ''}>
            <option value="">{t(['كل الفروع', 'Company-wide'])}</option>
            {setup.branches.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
          </select></label>
          <label className="platform-check"><input type="checkbox" name="active" defaultChecked={warehouse?.active ?? true} />{t(active)}</label>
        </div><button type="submit" className="button button-solid" disabled={pending}>{t(['حفظ المستودع', 'Save warehouse'])}</button>
        {warehouse && <button type="button" className="button button-subtle" disabled={pending} onClick={() => editWarehouse(undefined)}>{t(['إلغاء التعديل', 'Cancel edit'])}</button>}
      </form>
      {setup.warehouses.some((item) => item.active) && <form className="enterprise-form" aria-label={locationForm}
        key={location?.id ?? 'location'} onSubmit={(event) => submit(event, 'location')}>
        <h4>{t(location ? ['تعديل الموقع', 'Edit location'] : ['إضافة موقع', 'Add location'])}</h4>
        <div className="enterprise-fields">
          <label>{t(warehouseName)}<select aria-label={t(warehouseName)} name="warehouseId" required defaultValue={location?.warehouseId ?? ''}>
            <option value="">{t(['اختر مستودعاً', 'Select warehouse'])}</option>
            {setup.warehouses.filter((item) => item.active || item.id === location?.warehouseId)
              .map((item) => <option key={item.id} value={item.id}>{item.code} · {item.name}</option>)}
          </select></label>
          <label>{t(code)}<input name="code" maxLength={32} required defaultValue={location?.code} /></label>
          <label>{t(name)}<input name="name" maxLength={120} required defaultValue={location?.name} /></label>
          <label className="platform-check"><input type="checkbox" name="active" defaultChecked={location?.active ?? true} />{t(active)}</label>
        </div><button type="submit" className="button button-solid" disabled={pending}>{t(['حفظ الموقع', 'Save location'])}</button>
        {location && <button type="button" className="button button-subtle" disabled={pending} onClick={() => editLocation(undefined)}>{t(['إلغاء التعديل', 'Cancel edit'])}</button>}
      </form>}
    </div>}
  </>;
}

function StockCosting({ base, admin, pending, save, saveTracking }: {
  base: string; admin: boolean; pending: boolean; save: (id: string, method: CostMethod, after: (costing: Costing) => void) => void;
  saveTracking: (id: string, mode: TrackingMode, after: (tracking: Tracking) => void) => void;
}) {
  const { t } = usePreferences();
  const [productId, setProductId] = useState('');
  const [costing, setCosting] = useState<Costing>();
  const [method, setMethod] = useState<CostMethod>('weightedAverage');
  const [tracking, setTracking] = useState<Tracking>();
  const [mode, setMode] = useState<TrackingMode>('none');
  const [failed, setFailed] = useState(false);
  const labels = { weightedAverage: ['المتوسط المرجح المتحرك', 'Moving weighted average'], fifo: ['الوارد أولاً يصرف أولاً', 'FIFO'] } satisfies Record<CostMethod, Text>;
  useEffect(() => {
    if (!productId) return;
    const controller = new AbortController();
    const path = '/products/' + productId;
    void Promise.all([request<Costing>(base, path + '/cost-method', { signal: controller.signal }),
      request<Tracking>(base, path + '/tracking-mode', { signal: controller.signal })])
      .then(([cost, trace]) => { setCosting(cost); setMethod(cost.method); setTracking(trace); setMode(trace.mode); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [base, productId]);
  return <form className="enterprise-form" aria-label={t(['تقييم تكلفة الصنف', 'Product costing'])} onSubmit={(event) => {
    event.preventDefault();
    if (admin && costing?.productId === productId) save(productId, method, setCosting);
  }}>
    <h4>{t(['تقييم تكلفة الصنف', 'Product costing'])}</h4>
    <ProductPicker base={base} required selected={productId} change={(item) => {
      setProductId(item?.id ?? ''); setCosting(undefined); setTracking(undefined); setFailed(false);
    }} />
    {failed && <p role="alert">{t(['تعذر تحميل طريقة التكلفة.', 'The costing method could not be loaded.'])}</p>}
    {costing?.productId === productId && <>
      <label>{t(['طريقة التكلفة', 'Costing method'])}<select disabled={!admin || pending} value={method}
        onChange={(event) => setMethod(event.target.value as CostMethod)}>
        {(Object.keys(labels) as CostMethod[]).map((key) => <option key={key} value={key}>{t(labels[key])}</option>)}</select></label>
      {admin && <button type="submit" className="button button-solid" disabled={pending || method === costing.method}>
        {t(['حفظ طريقة التكلفة', 'Save costing method'])}</button>}
    </>}
    {tracking?.productId === productId && <>
      <label>{t(['طريقة التتبع', 'Tracking mode'])}<select disabled={!admin || pending} value={mode}
        onChange={(event) => setMode(event.target.value as TrackingMode)}>
        <option value="none">{t(['بدون تتبع', 'None'])}</option><option value="lot">{t(['التشغيلة', 'Lot'])}</option>
        <option value="serial">{t(['الرقم التسلسلي', 'Serial'])}</option>
      </select></label>
      {admin && <button type="button" className="button button-solid" disabled={pending || mode === tracking.mode}
        onClick={() => saveTracking(productId, mode, setTracking)}>{t(['حفظ طريقة التتبع', 'Save tracking mode'])}</button>}
    </>}
  </form>;
}
