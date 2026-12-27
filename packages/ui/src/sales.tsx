'use client';

import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { Text } from '@erp/i18n';
import { usePreferences } from './index';
import { readTraceInputs, StockTraceFields } from './stock-trace-fields';

type Kind = 'quote' | 'order';
type Status = 'draft' | 'sent' | 'accepted' | 'converted' | 'submitted' | 'cancelled' | 'approved';
type Unit = { id: string; code: string; name: string };
type Option = { id: string; code?: string; sku?: string; name: string; currency?: string; units?: Unit[]; defaultPriceList?: Option | null; percent?: string | null };
type Setup = { company: { baseCurrency: string; timeZone: string };
  capabilities: { create: boolean; update: boolean; approve: boolean; post: boolean; admin: boolean; margin: boolean };
  locations: { id: string; code: string; name: string; warehouse: string }[]; journals: Unit[] };
type Line = { id: string; snapshotSku: string; snapshotName: string; snapshotUnit: string; quantity: string;
  unitPrice: string; discountPercent: string; net: string; tax: string; total: string; snapshotKind: 'stockable' | 'service' };
type Row = { id: string; number: string; kind: Kind; status: Status; customerName: string; currency: string; date: string;
  validThrough: string | null; lines?: Line[] };
type Results = { rows: Row[]; total: number; pageSize: number };
type ShipmentKind = 'delivery' | 'returnGoods';
type ShipmentLine = { id: string; orderLineId: string; originalLineId: string | null; quantity: string };
type Shipment = { id: string; kind: ShipmentKind; number: string; date: string; reference: string; stockDocumentId: string | null; lines: ShipmentLine[] };
type InvoiceLine = { id: string; deliveryLineId: string; originalLineId: string | null; returnLineId: string | null;
  quantity: string; net: string; tax: string; stockBranchSnapshot?: { name: string; code: string; addressCity?: string } | null };
type EInvoiceStatus = { id: string; mode: 'preprod' | 'production'; state: 'queued' | 'sending' | 'submitted' | 'valid' | 'rejected' | 'review';
  documentId: string | null; reason: string | null };
type SellerSnapshot = { name: string; commercialRegistration?: string; taxRegistration?: string; addressStreet?: string;
  addressDistrict?: string; addressCity?: string; addressBuilding?: string; addressPostalCode?: string; addressAdditionalNumber?: string };
type Invoice = { id: string; kind: 'invoice' | 'creditNote'; number: string; date: string; currency: string;
  sellerSnapshot?: SellerSnapshot | null;
  buyerSnapshot?: { name: string; taxNumber?: string } | null;
  net: string; tax: string; total: string; originalInvoiceId: string | null; ledgerEntryId: string | null;
  lines: InvoiceLine[]; commission?: { amount: string; percent: string } | null; eInvoices: EInvoiceStatus[] };
type PostingKind = ShipmentKind | Invoice['kind'];
type Detail = { row: Row; events: { status: Status; occurredAt: string }[]; shipments: Shipment[]; invoices: Invoice[] };
type DraftLine = { key: string; product?: Option; unitId: string; quantity: string; unitPrice: string; discountPercent: string };
type Draft = { id: string; kind: Kind; quote?: Row };

const titles: Record<Kind,Text> = { quote:['عروض أسعار العملاء','Customer quotations'],order:['أوامر البيع','Sales orders'] };
const createTitles: Record<Kind,Text> = { quote:['عرض سعر جديد','New customer quotation'],order:['أمر بيع جديد','New sales order'] };
const states: Record<Status,Text> = {
  draft:['مسودة','Draft'], sent:['مرسل','Sent'], accepted:['مقبول','Accepted'], converted:['محول','Converted'],
  submitted:['مقدم','Submitted'], cancelled:['ملغى','Cancelled'], approved:['معتمد','Approved'],
};
const actions: Partial<Record<Status,Text>> = {
  sent:['تسجيل الإرسال','Mark as sent'], accepted:['تسجيل قبول العميل','Record customer acceptance'],
  submitted:['تقديم الأمر','Submit order'], cancelled:['إلغاء المستند','Cancel document'],
};
const customerLabel: Text = ['العميل','Customer'];
const dateLabel: Text = ['التاريخ','Date'];
const quantityLabel: Text = ['الكمية','Quantity'];
const priceLabel: Text = ['سعر الوحدة','Unit price'];
const discountLabel: Text = ['الخصم ٪','Discount %'];
const priceListLabel: Text = ['قائمة الأسعار','Price list'];
const salesSettingsLabel: Text = ['إعدادات المبيعات','Sales settings'];
const salesMarginLabel: Text = ['إجمالي هامش المبيعات','Sales gross margin'];
const postingLabel: Record<PostingKind,Text> = {
  delivery:['ترحيل التسليم','Post delivery'],returnGoods:['ترحيل المرتجع','Post sales return'],
  invoice:['ترحيل فاتورة مبيعات','Post sales invoice'],creditNote:['ترحيل إشعار دائن','Post credit note'],
};
const etaModes: Record<EInvoiceStatus['mode'],Text> = { preprod:['بيئة الاختبار','Test environment'],production:['بيئة الإنتاج','Production'] };
const etaStates: Record<EInvoiceStatus['state'],Text> = {
  queued:['في قائمة الانتظار','Queued'],sending:['جارٍ الإرسال','Sending'],submitted:['قيد التحقق','Awaiting validation'],
  valid:['صالح','Valid'],rejected:['مرفوض','Rejected'],review:['يتطلب المراجعة','Needs review'],
};
const etaLabel: Text = ['الإرسال إلى مصلحة الضرائب','Submit to ETA'];
const invoiceKindLabels: Record<Invoice['kind'], Text> = {
  invoice: ['فاتورة مبيعات', 'Sales invoice'], creditNote: ['إشعار دائن', 'Credit note'],
};
const decimal = '[0-9]+([.][0-9]{1,4})?';
const newLine = (): DraftLine => ({ key:crypto.randomUUID(),unitId:'',quantity:'1',unitPrice:'',discountPercent:'0' });

function businessDate(timeZone: string) {
  const fields = new Intl.DateTimeFormat('en',{ timeZone,year:'numeric',month:'2-digit',day:'2-digit' }).formatToParts();
  return ['year','month','day'].map((field) => fields.find((part) => part.type === field)?.value).join('-');
}

function scaled(value: string) {
  const [whole = '0', fraction = ''] = value.split('.');
  return BigInt(whole) * 1_000_000n + BigInt(fraction.padEnd(6,'0'));
}

function scaledText(value: bigint) {
  const fraction = (value % 1_000_000n).toString().padStart(6,'0').replace(/0+$/,'');
  return String(value / 1_000_000n) + (fraction ? '.' + fraction : '');
}

function PostingForm({ detail, kind, invoice, setup, pending, save, close }: {
  detail: Detail; kind: PostingKind; invoice?: Invoice; setup: Setup; pending: boolean; save: (body: object) => void; close: () => void;
}) {
  const { t } = usePreferences();
  const [id] = useState(() => crypto.randomUUID());
  const orderLines = detail.row.lines ?? [];
  const deliveries = detail.shipments.filter((record) => record.kind === 'delivery');
  const returned = detail.shipments.filter((record) => record.kind === 'returnGoods')
    .flatMap((record) => record.lines.map((line) => ({ ...line,number:record.number })));
  const delivered = deliveries.flatMap((record) => record.lines.map((line) => ({ ...line,number:record.number })));
  const billed = detail.invoices.flatMap((record) => record.lines);
  const remaining = (value: string, used: { quantity: string }[]) => scaled(value) - used.reduce((sum,line) => sum + scaled(line.quantity),0n);
  const title = (entry: ShipmentLine & { number: string }) =>
    entry.number + ' · ' + (orderLines.find((item) => item.id === entry.orderLineId)?.snapshotName ?? '');
  const candidates: Record<PostingKind,{ id: string; title: string; available: bigint; traced?: boolean }[]> = {
    delivery:orderLines.map((line) => ({ id:line.id,title:line.snapshotSku + ' · ' + line.snapshotName,
      available:remaining(line.quantity,delivered.filter((item) => item.orderLineId === line.id)), traced:line.snapshotKind === 'stockable' })),
    returnGoods:delivered.map((line) => ({ id:line.id,title:title(line),
      available:remaining(line.quantity,returned.filter((item) => item.originalLineId === line.id)),
      traced:orderLines.some((item) => item.id === line.orderLineId && item.snapshotKind === 'stockable') })),
    invoice:delivered.map((line) => ({ id:line.id,title:title(line),
      available:remaining(line.quantity,returned.filter((item) => item.originalLineId === line.id))
        - billed.filter((item) => item.deliveryLineId === line.id)
          .reduce((sum,item) => sum + (item.originalLineId ? -scaled(item.quantity) : scaled(item.quantity)),0n) })),
    creditNote:returned.flatMap((line) => {
      const source = invoice?.lines.find((item) => item.deliveryLineId === line.originalLineId);
      if (!source) return [];
      const creditable = remaining(source.quantity,billed.filter((item) => item.originalLineId === source.id));
      const uncredited = remaining(line.quantity,billed.filter((item) => item.returnLineId === line.id));
      return [{ id:line.id,title:title(line),available:creditable < uncredited ? creditable : uncredited }];
    }),
  };
  const available = candidates[kind].filter((candidate) => candidate.available > 0n);
  const journalRequired = kind === 'invoice' || kind === 'creditNote';
  const [selected,setSelected] = useState<string[]>([]);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    save({ idempotencyKey:id,date:fields.get('date'),reference:String(fields.get('reference')).trim(),
      ...(journalRequired ? { journalId:fields.get('journalId') } : {}),
      lines:selected.map((lineId) => ({ lineId,quantity:fields.get(lineId),
        ...(journalRequired ? {} : { traceInputs:readTraceInputs(fields, lineId) }) })),
    });
  }
  return <form className="enterprise-form" aria-label={t(postingLabel[kind])} onSubmit={submit}>
    <h5>{t(postingLabel[kind])}{invoice && ' · ' + invoice.number}</h5>
    {available.length ? <>
      <div className="enterprise-fields">
        <label>{t(dateLabel)}<input name="date" type="date" required defaultValue={businessDate(setup.company.timeZone)} /></label>
        <label>{t(['المرجع','Reference'])}<input name="reference" maxLength={80} required /></label>
        {journalRequired && <label>{t(['دفتر المبيعات','Sales journal'])}<select name="journalId" required
          defaultValue={setup.journals.length === 1 ? setup.journals[0]?.id : ''}>
          <option value="">{t(['اختر دفتر المبيعات','Select a sales journal'])}</option>
          {setup.journals.map((journal) => <option key={journal.id} value={journal.id}>{journal.code} · {journal.name}</option>)}
        </select></label>}
      </div>
      {available.map((item) => <fieldset key={item.id}>
        <legend>{item.title}</legend>
        <label><input type="checkbox" checked={selected.includes(item.id)} onChange={(event) => {
          const checked = event.target.checked;
          setSelected((current) => checked ? [...current,item.id] : current.filter((lineId) => lineId !== item.id));
        }} /> {t(['تضمين البند','Include line'])}</label>
        {selected.includes(item.id) && <label>{t(quantityLabel)}<input name={item.id} inputMode="decimal" required
          pattern="[0-9]+([.][0-9]{1,6})?" defaultValue={scaledText(item.available)} /></label>}
        {selected.includes(item.id) && item.traced && <StockTraceFields prefix={item.id} />}
      </fieldset>)}
    </> : <p>{t(['لا توجد كميات متبقية.','No remaining quantities.'])}</p>}
    <div className="enterprise-actions">
      <button type="submit" className="button button-solid" disabled={pending || selected.length === 0}>{t(postingLabel[kind])}</button>
      <button type="button" className="button button-subtle" disabled={pending} onClick={close}>{t(['إغلاق','Close'])}</button>
    </div>
  </form>;
}

class SalesError extends Error {
  constructor(readonly status: number) { super('Sales request failed'); }
}

async function request<T>(base: string, path: string, options: { method?: string; body?: object; signal?: AbortSignal } = {}): Promise<T> {
  const response = await fetch('/workspace-api' + base + path,{
    cache:'no-store',method:options.method,signal:options.signal,
    headers:options.body ? { 'content-type':'application/json' } : undefined,
    body:options.body ? JSON.stringify(options.body) : undefined,
  });
  if (!response.ok) throw new SalesError(response.status);
  return response.json();
}

function Lookup({ base, resource, title, selected, choose, required = false }: {
  base: string; resource: string; title: Text; selected?: Option; choose: (value?: Option) => void; required?: boolean;
}) {
  const { t } = usePreferences();
  const id = useId();
  const [search,setSearch] = useState('');
  const [options,setOptions] = useState<Option[]>([]);
  const [failed,setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void request<Option[]>(base,'/options/' + resource + '?search=' + encodeURIComponent(search),{ signal:controller.signal })
        .then((result) => { setOptions(result); setFailed(false); })
        .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    },180);
    return () => { clearTimeout(timer); controller.abort(); };
  },[base,resource,search]);
  const choices = selected && !options.some((value) => value.id === selected.id) ? [selected,...options] : options;
  return <div className="master-lookup">
    <label htmlFor={id + '-search'}>{t(['البحث عن','Find'])} {t(title)}</label>
    <input id={id + '-search'} type="search" maxLength={120} value={search} onChange={(event) => setSearch(event.target.value)} />
    <label htmlFor={id}>{t(title)}</label>
    <select id={id} required={required} value={selected?.id ?? ''}
      onChange={(event) => choose(choices.find(({ id }) => id === event.target.value))}>
      <option value="">{t(['اختر سجلاً','Select a record'])}</option>
      {choices.map((option) => <option key={option.id} value={option.id}>{[option.code ?? option.sku,option.name].filter(Boolean).join(' · ')}</option>)}
    </select>
    {failed && <span role="alert">{t(['تعذر تحميل نتائج البحث.','Search results could not be loaded.'])}</span>}
  </div>;
}

function SalesSettings({ base }: { base: string }) {
  const { t } = usePreferences();
  const [customer,setCustomer] = useState<Option>();
  const [priceList,setPriceList] = useState<Option>();
  const [member,setMember] = useState<Option>();
  const [percent,setPercent] = useState('0');
  const [pending,setPending] = useState(false);
  const [result,setResult] = useState<'saved' | 'failed'>();
  async function save(event: FormEvent<HTMLFormElement>, path: string, body: object) {
    event.preventDefault();
    setPending(true); setResult(undefined);
    try {
      await request(base,path,{ method:'PATCH',body });
      setResult('saved');
    } catch {
      setResult('failed');
    } finally {
      setPending(false);
    }
  }
  return <section className="enterprise-stack" aria-label={t(salesSettingsLabel)}>
    <h3>{t(salesSettingsLabel)}</h3>
    {result === 'saved' && <p role="status">{t(['تم حفظ الإعدادات.','Settings saved.'])}</p>}
    {result === 'failed' && <p role="alert">{t(['تعذر حفظ الإعدادات.','Sales settings could not be saved.'])}</p>}
    <form className="enterprise-form" aria-label={t(['قائمة أسعار العميل','Customer price list'])}
      onSubmit={(event) => { if (customer) void save(event,'/customers/' + customer.id + '/price-list',{ priceListId:priceList?.id ?? null }); }}>
      <h4>{t(['قائمة أسعار العميل','Customer price list'])}</h4>
      <fieldset className="enterprise-fields" disabled={pending}>
        <legend>{t(['تعيين قائمة أسعار','Assign a price list'])}</legend>
        <Lookup base={base} resource="customers" title={customerLabel} required selected={customer}
          choose={(entry) => { setCustomer(entry); setPriceList(entry?.defaultPriceList ?? undefined); setResult(undefined); }} />
        <Lookup base={base} resource="price-lists" title={priceListLabel} selected={priceList} choose={setPriceList} />
        <button type="submit" className="button button-solid" disabled={!customer}>{t(['حفظ قائمة الأسعار','Save price list'])}</button>
      </fieldset>
    </form>
    <form className="enterprise-form" aria-label={t(['نسبة العمولة','Commission rate'])}
      onSubmit={(event) => { if (member) void save(event,'/commission-members/' + member.id + '/rate',{ percent }); }}>
      <h4>{t(['نسبة العمولة','Commission rate'])}</h4>
      <fieldset className="enterprise-fields" disabled={pending}>
        <legend>{t(['العمولة على صافي الفاتورة','Commission on net invoice value'])}</legend>
        <Lookup base={base} resource="commission-members" title={['عضو الفريق','Team member']} required selected={member}
          choose={(entry) => { setMember(entry); setPercent(entry?.percent ?? '0'); setResult(undefined); }} />
        <label>{t(['النسبة ٪','Rate %'])}<input inputMode="decimal" pattern={decimal} required value={percent}
          onChange={(event) => setPercent(event.target.value)} /></label>
        <button type="submit" className="button button-solid" disabled={!member}>{t(['حفظ النسبة','Save rate'])}</button>
      </fieldset>
    </form>
  </section>;
}

function EtaForm({ invoice, pending, save, close }: {
  invoice: Invoice; pending: boolean; save: (body: object) => void; close: () => void;
}) {
  const { t } = usePreferences();
  const modes = (Object.keys(etaModes) as EInvoiceStatus['mode'][]).filter((mode) => !invoice.eInvoices.some((entry) => entry.mode === mode));
  return <form className="enterprise-form" aria-label={t(etaLabel)} onSubmit={(event) => {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    save({ mode:fields.get('mode'),signedDocument:fields.get('signedDocument') });
  }}>
    <h5>{t(etaLabel)} · {invoice.number}</h5>
    <label>{t(['بيئة الإرسال','Submission environment'])}<select name="mode" defaultValue="" required>
      <option value="">{t(['اختر بيئة الإرسال','Select a submission environment'])}</option>
      {modes.map((mode) => <option value={mode} key={mode}>{t(etaModes[mode])}</option>)}
    </select></label>
    <label>{t(['مستند JSON موقع','Signed JSON document'])}<textarea name="signedDocument" dir="ltr" rows={6} maxLength={48000} required /></label>
    <div className="enterprise-actions">
      <button type="submit" className="button button-solid" disabled={pending}>{t(['إضافة إلى قائمة الإرسال','Queue submission'])}</button>
      <button type="button" className="button button-subtle" disabled={pending} onClick={close}>{t(['إغلاق','Close'])}</button>
    </div>
  </form>;
}

function DraftForm({ base, setup, draft, pending, save, close }: {
  base: string; setup: Setup; draft: Draft; pending: boolean; save: (input: object) => void; close: () => void;
}) {
  const { t } = usePreferences();
  const [customer,setCustomer] = useState<Option>();
  const [priceList,setPriceList] = useState<Option>();
  const [currency,setCurrency] = useState(setup.company.baseCurrency);
  const [lines,setLines] = useState<DraftLine[]>(() => [newLine()]);
  const changeLine = (key: string, fields: Partial<DraftLine>) =>
    setLines((current) => current.map((line) => line.key === key ? { ...line,...fields } : line));
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    save({
      kind:draft.kind,idempotencyKey:draft.id,date:fields.get('date'),validThrough:fields.get('validThrough') || null,
      quoteId:draft.quote?.id ?? null,customerId:customer?.id ?? null,priceListId:priceList?.id ?? null,
      currency:draft.quote ? null : currency,notes:String(fields.get('notes')).trim() || null,
      lines:draft.quote ? [] : lines.map(({ product,unitId,quantity,unitPrice,discountPercent }) => ({
        productId:product?.id,unitId,quantity,unitPrice:unitPrice || undefined,discountPercent,
      })),
    });
  }
  return <form className="enterprise-form" aria-label={t(createTitles[draft.kind])} onSubmit={submit}>
    <h4>{t(createTitles[draft.kind])}</h4>
    {draft.quote && <p>{draft.quote.number} · {draft.quote.customerName}</p>}
    <div className="enterprise-fields">
      <label>{t(dateLabel)}<input type="date" name="date" defaultValue={draft.quote?.date.slice(0,10) ?? businessDate(setup.company.timeZone)} required /></label>
      {draft.kind === 'quote' && <label>{t(['صالح حتى','Valid through'])}<input type="date" name="validThrough" /></label>}
      {!draft.quote && <>
        <Lookup base={base} resource="customers" title={customerLabel} selected={customer} required choose={(option) => {
          const defaultList = option?.defaultPriceList ?? undefined;
          setCustomer(option); setPriceList(defaultList); setCurrency(defaultList?.currency ?? setup.company.baseCurrency);
        }} />
        <Lookup base={base} resource="price-lists" title={priceListLabel} selected={priceList}
          choose={(option) => { setPriceList(option); if (option?.currency) setCurrency(option.currency); }} />
        <label>{t(['العملة','Currency'])}<input value={currency} maxLength={3} pattern="[A-Za-z]{3}" required readOnly={Boolean(priceList)}
          onChange={(event) => setCurrency(event.target.value.toUpperCase())} /></label>
      </>}
      <label>{t(['ملاحظات','Notes'])}<input name="notes" maxLength={500} /></label>
    </div>
    {!draft.quote && lines.map((line,index) => <fieldset key={line.key}>
      <legend>{t(['البند','Line'])} {index + 1}</legend>
      <div className="enterprise-fields">
        <Lookup base={base} resource="products" title={['الصنف','Product']} selected={line.product} required
          choose={(product) => changeLine(line.key,{ product,unitId:product?.units?.[0]?.id ?? '' })} />
        <label>{t(['الوحدة','Unit'])}<select value={line.unitId} required onChange={(event) => changeLine(line.key,{ unitId:event.target.value })}>
          <option value="">{t(['اختر الوحدة','Select a unit'])}</option>
          {line.product?.units?.map((unit) => <option value={unit.id} key={unit.id}>{unit.code} · {unit.name}</option>)}
        </select></label>
        <label>{t(quantityLabel)}<input inputMode="decimal" pattern="[0-9]+([.][0-9]{1,6})?" required value={line.quantity}
          onChange={(event) => changeLine(line.key,{ quantity:event.target.value })} /></label>
        <label>{t(priceLabel)}<input inputMode="decimal" pattern={decimal} required={!priceList} value={line.unitPrice}
          onChange={(event) => changeLine(line.key,{ unitPrice:event.target.value })} /></label>
        <label>{t(discountLabel)}<input inputMode="decimal" pattern={decimal} required value={line.discountPercent}
          onChange={(event) => changeLine(line.key,{ discountPercent:event.target.value })} /></label>
      </div>
      {lines.length > 1 && <button type="button" className="button button-subtle"
        onClick={() => setLines((current) => current.filter((row) => row.key !== line.key))}>{t(['حذف البند','Remove line'])}</button>}
    </fieldset>)}
    <div className="enterprise-actions">
      {!draft.quote && lines.length < 100 && <button type="button" className="button button-subtle"
        onClick={() => setLines((current) => [...current,newLine()])}>{t(['إضافة بند','Add line'])}</button>}
      <button type="submit" className="button button-solid" disabled={pending}>{t(['حفظ المستند','Save document'])}</button>
      <button type="button" className="button button-subtle" disabled={pending} onClick={close}>{t(['إغلاق','Close'])}</button>
    </div>
  </form>;
}

type MarginAmounts = { revenue: string; cost: string; grossMargin: string };
type MarginPage = { currency: string; rows: (MarginAmounts & { orderId: string; orderNumber: string; customerName: string })[];
  total: number; totals: MarginAmounts; page: number; pageSize: number };

function SalesMargin({ base, today }: { base: string; today: string }) {
  const { t } = usePreferences();
  const [customer, setCustomer] = useState<Option>();
  const [report, setReport] = useState<MarginPage>();
  const [filter, setFilter] = useState({ from: today.slice(0,7) + '-01',to: today,customerId: '' });
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const columns: [keyof MarginAmounts, Text][] = [
    ['revenue', ['صافي الإيراد','Net revenue']], ['cost', ['تكلفة المبيعات','Cost of sales']], ['grossMargin', salesMarginLabel],
  ];

  async function load(next: typeof filter, page = 1) {
    const query = new URLSearchParams({ from: next.from,to: next.to,page: String(page) });
    if (next.customerId) query.set('customerId', next.customerId);
    setLoading(true); setFailed(false); setReport(undefined); setFilter(next);
    try { setReport(await request<MarginPage>(base, '/margin?' + query)); }
    catch { setFailed(true); }
    finally { setLoading(false); }
  }

  return <section className="enterprise-stack" aria-label={t(salesMarginLabel)} aria-busy={loading}>
    <p>{t(['يعتمد الإيراد على تاريخ الفاتورة وتعتمد التكلفة على تاريخ حركة المخزون.','Revenue follows invoice dates. Cost follows stock movement dates.'])}</p>
    <form className="enterprise-fields" onSubmit={(event) => {
      event.preventDefault();
      const fields = new FormData(event.currentTarget);
      void load({ from: String(fields.get('from')),to: String(fields.get('to')),customerId: customer?.id ?? '' });
    }}>
      <label>{t(['من تاريخ','From date'])}<input name="from" type="date" defaultValue={filter.from} required /></label>
      <label>{t(['إلى تاريخ','Through date'])}<input name="to" type="date" defaultValue={filter.to} required /></label>
      <Lookup base={base} resource="customers" title={customerLabel} selected={customer} choose={setCustomer} />
      <button type="submit" className="button button-subtle" disabled={loading}>{t(['عرض التقرير','Run report'])}</button>
    </form>
    {failed && <p role="alert">{t(['تعذر تحميل هامش المبيعات.','The sales margin report could not be loaded.'])}</p>}
    {loading && <p role="status">{t(['جارٍ تحميل التقرير…','Loading report…'])}</p>}
    {report && (report.rows.length ? <div className="enterprise-table-wrap">
      <table className="enterprise-table" aria-label={t(salesMarginLabel)}>
        <thead><tr><th scope="col">{t(['أمر البيع','Sales order'])}</th><th scope="col">{t(customerLabel)}</th>
          {columns.map(([key, label]) => <th key={key} scope="col">{t(label)}</th>)}
        </tr></thead>
        <tbody>{report.rows.map((row) => <tr key={row.orderId}>
          <th scope="row"><bdi>{row.orderNumber}</bdi></th><td>{row.customerName}</td>
          {columns.map(([key]) => <td key={key}><bdi>{row[key]} {report.currency}</bdi></td>)}
        </tr>)}</tbody>
        <tfoot><tr><th scope="row" colSpan={2}>{t(['إجمالي الفترة','Period total'])}</th>
          {columns.map(([key]) => <td key={key}><bdi>{report.totals[key]} {report.currency}</bdi></td>)}
        </tr></tfoot>
      </table>
    </div> : <p>{t(['لا توجد حركات مبيعات مطابقة.','No matching sales activity.'])}</p>)}
    {report && report.total > report.pageSize && <div className="enterprise-actions">
      <button type="button" className="button button-subtle" disabled={report.page === 1}
        onClick={() => void load(filter, report.page - 1)}>{t(['السابق','Previous'])}</button>
      <span>{report.page} / {Math.ceil(report.total / report.pageSize)}</span>
      <button type="button" className="button button-subtle" disabled={report.page * report.pageSize >= report.total}
        onClick={() => void load(filter, report.page + 1)}>{t(['التالي','Next'])}</button>
    </div>}
  </section>;
}

function InvoiceBreakdown({ invoice, originalNumber, linesByDelivery }: {
  invoice: Invoice;
  originalNumber?: string;
  linesByDelivery: ReadonlyMap<string, Line | undefined>;
}) {
  const { t } = usePreferences();
  const title = t(['المبالغ المرحلة', 'Posted amounts']);
  const label = title + ' · ' + invoice.number;
  const seller = invoice.sellerSnapshot;
  const buyer = invoice.buyerSnapshot;
  const reviewContent = useRef<HTMLDivElement>(null);
  const [printBlocked, setPrintBlocked] = useState(false);
  function openPrintReview() {
    if (!reviewContent.current) return;
    const preview = window.open('', '_blank', 'popup');
    setPrintBlocked(!preview);
    if (!preview) return;
    preview.opener = null;
    const doc = preview.document;
    doc.documentElement.lang = document.documentElement.lang;
    doc.documentElement.dir = document.documentElement.dir;
    const heading = t(['نسخة للمراجعة الداخلية', 'Internal review copy']);
    doc.title = heading + ' · ' + invoice.number;
    const style = doc.createElement('style');
    style.textContent = `
      body { margin: 2rem auto; padding-inline: 1rem; max-width: 52rem; font: 16px/1.5 system-ui, sans-serif; color: #171717; }
      dt { font-weight: 600; } dd { margin-inline-start: 0; margin-block-end: .5rem; }
      table { width: 100%; border-collapse: collapse; }
      th, td { padding: .35rem; border-block-end: 1px solid #aaa; text-align: start; overflow-wrap: anywhere; }
      tr { break-inside: avoid; }
      @page { margin: 15mm; }
      @media print { button { display: none; } body { margin: 0; padding: 0; max-width: none; } }
    `;
    doc.head.append(style);
    const title = doc.createElement('h1');
    title.textContent = heading;
    const documentLabel = doc.createElement('p');
    const number = doc.createElement('bdi');
    number.textContent = invoice.number;
    documentLabel.append(t(invoiceKindLabels[invoice.kind]) + ' · ', number);
    const print = doc.createElement('button');
    print.type = 'button';
    print.textContent = t(['طباعة', 'Print']);
    print.onclick = () => preview.print();
    doc.body.append(title, documentLabel, doc.importNode(reviewContent.current, true), print);
  }
  function downloadReview() {
    const data = {
      formatVersion: 1,
      purpose: 'internal-review',
      kind: invoice.kind,
      number: invoice.number,
      date: invoice.date.slice(0, 10),
      originalInvoice: originalNumber ?? null,
      currency: invoice.currency,
      net: invoice.net,
      tax: invoice.tax,
      total: invoice.total,
      seller: seller ?? null,
      buyer: buyer ?? null,
      lines: invoice.lines.map(({ deliveryLineId, quantity, net, tax, stockBranchSnapshot }) => {
        const item = linesByDelivery.get(deliveryLineId);
        return { sku: item?.snapshotSku ?? null, name: item?.snapshotName ?? null,
          unit: item?.snapshotUnit ?? null, quantity, net, tax, stockBranch: stockBranchSnapshot ?? null };
      }),
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = invoice.number.replace(/[^A-Za-z0-9_-]/g, '_') + '-internal-review.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <details>
    <summary>{title} · <bdi>{invoice.number}</bdi></summary>
    <div ref={reviewContent}>
      <p>{t(dateLabel)} · <bdi>{invoice.date.slice(0, 10)}</bdi>
        {originalNumber && <> · {t(['الفاتورة الأصلية', 'Original invoice'])} · <bdi>{originalNumber}</bdi></>}
      </p>
      {seller && <dl>
        <dt>{t(['البائع وقت الترحيل', 'Seller at posting'])}</dt><dd>{seller.name}</dd>
        {seller.commercialRegistration && <>
          <dt>{t(['السجل التجاري', 'Commercial registration'])}</dt><dd><bdi>{seller.commercialRegistration}</bdi></dd>
        </>}
        {seller.taxRegistration && <>
          <dt>{t(['التسجيل الضريبي', 'Tax registration'])}</dt><dd><bdi>{seller.taxRegistration}</bdi></dd>
        </>}
        {(seller.addressStreet || seller.addressDistrict || seller.addressCity || seller.addressBuilding ||
          seller.addressPostalCode || seller.addressAdditionalNumber) && <>
          <dt>{t(['عنوان البائع', 'Seller address'])}</dt>
          <dd>{[seller.addressBuilding, seller.addressStreet, seller.addressDistrict, seller.addressCity,
            seller.addressPostalCode, seller.addressAdditionalNumber].filter(Boolean).join(' · ')}</dd>
        </>}
      </dl>}
      {buyer && <dl>
        <dt>{t(['المشتري المسجل', 'Recorded buyer'])}</dt><dd>{buyer.name}</dd>
        {buyer.taxNumber && <>
          <dt>{t(['الرقم الضريبي للمشتري', 'Buyer tax number'])}</dt><dd><bdi>{buyer.taxNumber}</bdi></dd>
        </>}
      </dl>}
      <div className="enterprise-table-wrap" role="region" aria-label={label} tabIndex={0}>
        <table className="enterprise-table">
          <thead><tr>
            <th scope="col">{t(['البند', 'Item'])}</th><th scope="col">{t(quantityLabel)}</th>
            <th scope="col">{t(['الصافي', 'Net'])}</th><th scope="col">{t(['الضريبة', 'Tax'])}</th>
          </tr></thead>
          <tbody>{invoice.lines.map((line) => {
            const item = linesByDelivery.get(line.deliveryLineId);
            return <tr key={line.id}>
              <th scope="row">{item ? <><bdi>{item.snapshotSku}</bdi> · {item.snapshotName}</> : t(['البند غير متاح', 'Item unavailable'])}
                {line.stockBranchSnapshot && <div>
                  {t(invoice.kind === 'creditNote' ? ['فرع المرتجع', 'Return branch'] : ['فرع التسليم', 'Dispatch branch'])}
                  {' · '}{line.stockBranchSnapshot.name} · <bdi>{line.stockBranchSnapshot.code}</bdi>
                  {line.stockBranchSnapshot.addressCity && <> · {line.stockBranchSnapshot.addressCity}</>}
                </div>}
              </th>
              <td><bdi>{line.quantity} {item?.snapshotUnit}</bdi></td>
              <td><bdi>{line.net} {invoice.currency}</bdi></td>
              <td><bdi>{line.tax} {invoice.currency}</bdi></td>
            </tr>;
          })}</tbody>
          <tfoot><tr>
            <th scope="row" colSpan={2}>{t(['إجمالي المستند', 'Document totals'])}</th>
            <td><bdi>{invoice.net} {invoice.currency}</bdi></td>
            <td><bdi>{invoice.tax} {invoice.currency}</bdi></td>
          </tr></tfoot>
        </table>
      </div>
      <p>{t(['المبلغ الإجمالي', 'Total amount'])} · <bdi>{invoice.total} {invoice.currency}</bdi></p>
    </div>
    <button type="button" className="button button-subtle" onClick={downloadReview}>
      {t(['تنزيل للمراجعة الداخلية', 'Download for internal review'])}
    </button>
    <button type="button" className="button button-subtle" onClick={openPrintReview}>
      {t(['فتح نسخة للطباعة', 'Open printable copy'])}
    </button>
    {printBlocked && <p role="alert">{t(['اسمح بالنوافذ المنبثقة لفتح نسخة الطباعة.', 'Allow pop-ups to open the printable copy.'])}</p>}
  </details>;
}

export function SalesWorkspace({ companyPath }: { companyPath: string }) {
  const { t } = usePreferences();
  const base = companyPath + '/sales';
  const [setup,setSetup] = useState<Setup>();
  const [kind,setKind] = useState<Kind>('quote');
  const [page,setPage] = useState(1);
  const [version,setVersion] = useState(0);
  const [results,setResults] = useState<Results>();
  const [detail,setDetail] = useState<Detail>();
  const detailRegion = useRef<HTMLElement>(null);
  const focusDetailsOnOpen = useRef(false);
  const [draft,setDraft] = useState<Draft>();
  const [approving,setApproving] = useState(false);
  const [posting,setPosting] = useState<{ kind: PostingKind; invoice?: Invoice }>();
  const [etaInvoice,setEtaInvoice] = useState<Invoice>();
  const [tool,setTool] = useState<'settings' | 'margin'>();
  const [pending,setPending] = useState(false);
  const [failure,setFailure] = useState<number>();
  useEffect(() => {
    const controller = new AbortController();
    void request<Setup>(base,'/setup',{ signal:controller.signal }).then(setSetup)
      .catch((error: unknown) => { if (!controller.signal.aborted) setFailure(error instanceof SalesError ? error.status : 500); });
    return () => controller.abort();
  },[base]);
  useEffect(() => {
    const controller = new AbortController();
    void request<Results>(base,'/documents?kind=' + kind + '&page=' + page,{ signal:controller.signal }).then(setResults)
      .catch((error: unknown) => { if (!controller.signal.aborted) setFailure(error instanceof SalesError ? error.status : 500); });
    return () => controller.abort();
  },[base,kind,page,version]);

  useEffect(() => {
    if (focusDetailsOnOpen.current) {
      focusDetailsOnOpen.current = false;
      detailRegion.current?.focus();
    }
  }, [detail]);

  async function open(path: string, { method, body, focusDetails = false }: {
    method?: string; body?: object; focusDetails?: boolean;
  } = {}) {
    setPending(true); setFailure(undefined);
    try {
      if (method) {
        const saved = await request<Row>(base,path,{ method,body });
        setDraft(undefined);
        setApproving(false);
        setEtaInvoice(undefined);
        setKind(saved.kind); setPage(1); setVersion((previous) => previous + 1);
        path = '/documents/' + saved.id;
      }
      const loaded = await request<Detail>(base,path);
      focusDetailsOnOpen.current = focusDetails;
      setDetail(loaded);
    } catch (error) {
      setFailure(error instanceof SalesError ? error.status : 500);
    } finally {
      setPending(false);
    }
  }
  async function postDocument(orderId: string, form: NonNullable<typeof posting>, body: object) {
    setPending(true); setFailure(undefined);
    try {
      const paths = { delivery:'/deliveries',returnGoods:'/returns',invoice:'/invoices' };
      const path = form.kind === 'creditNote' ? '/invoices/' + form.invoice?.id + '/credit-notes' : '/documents/' + orderId + paths[form.kind];
      await request<Shipment | Invoice>(base,path,{ method:'POST',body });
      setDetail(await request<Detail>(base,'/documents/' + orderId));
      setPosting(undefined);
    } catch (error) {
      setFailure(error instanceof SalesError ? error.status : 500);
    } finally {
      setPending(false);
    }
  }
  async function queueEta(orderId: string, invoice: Invoice, body: object) {
    setPending(true); setFailure(undefined);
    try {
      await request(base,'/invoices/' + invoice.id + '/e-invoices',{ method:'POST',body });
      setEtaInvoice(undefined);
      setDetail(await request<Detail>(base,'/documents/' + orderId));
    } catch (error) {
      setFailure(error instanceof SalesError ? error.status : 500);
    } finally {
      setPending(false);
    }
  }
  const record = detail?.row;
  const orderLines = new Map(record?.lines?.map((line) => [line.id, line]));
  const linesByDelivery = new Map(detail?.shipments.flatMap(({ lines }) =>
    lines.map((line) => [line.id, orderLines.get(line.orderLineId)] as const)));
  const invoiceNumbers = new Map(detail?.invoices.map((invoice) => [invoice.id, invoice.number]));
  const stockLines = record?.lines?.filter((line) => line.snapshotKind === 'stockable') ?? [];
  const transitions: Status[] = [];
  if (record?.status === 'draft') transitions.push(record.kind === 'quote' ? 'sent' : 'submitted');
  if (record?.status === 'sent') transitions.push('accepted');
  if (record && ['draft','sent','accepted','submitted'].includes(record.status)) transitions.push('cancelled');
  const newDocument = (next: Kind, quote?: Row) => {
    setFailure(undefined); setApproving(false); setPosting(undefined); setEtaInvoice(undefined); setDraft({ id:crypto.randomUUID(),kind:next,quote });
  };

  return <section className="enterprise-stack" aria-busy={pending}>
    <div className="enterprise-tabs" aria-label={t(['أقسام المبيعات','Sales sections'])}>
      {(Object.keys(titles) as Kind[]).map((next) => <button key={next} type="button" className="enterprise-row-link"
        aria-pressed={!tool && kind === next} disabled={pending} onClick={() => {
          if (kind !== next) setResults(undefined);
          setTool(undefined);
          setKind(next); setPage(1); setDetail(undefined); setDraft(undefined); setFailure(undefined); setApproving(false);
          setPosting(undefined); setEtaInvoice(undefined);
        }}>{t(titles[next])}</button>)}
      {setup?.capabilities.admin && <button type="button" className="enterprise-row-link" aria-pressed={tool === 'settings'}
        disabled={pending} onClick={() => setTool('settings')}>{t(salesSettingsLabel)}</button>}
      {setup?.capabilities.margin && <button type="button" className="enterprise-row-link" aria-pressed={tool === 'margin'}
        disabled={pending} onClick={() => setTool('margin')}>{t(salesMarginLabel)}</button>}
    </div>
    {tool === 'settings' ? <SalesSettings base={base} /> : tool === 'margin' && setup ?
      <SalesMargin base={base} today={businessDate(setup.company.timeZone)} /> : <>
    <div className="enterprise-panel-title"><h3>{t(titles[kind])}</h3>
      {setup?.capabilities.create && <button type="button" className="button button-solid" disabled={pending}
        onClick={() => newDocument(kind)}>{t(createTitles[kind])}</button>}
    </div>
    {failure !== undefined && <p role="alert">{t(failure === 409
      ? ['راجع حالة المستند والأسعار والتواريخ والائتمان والمخزون.','Check document state, prices, dates, customer credit and available stock.']
      : ['تعذر إتمام عملية المبيعات.','The sales operation could not be completed.'])}</p>}
    {draft && setup && <DraftForm key={draft.id} base={base} setup={setup} draft={draft} pending={pending}
      save={(input) => void open('/documents',{ method:'POST',body:input })} close={() => setDraft(undefined)} />}
    {!draft && record && detail && <section ref={detailRegion} tabIndex={-1} className="enterprise-form"
      aria-label={t(['تفاصيل المبيعات','Sales document details'])}>
      <h4>{record.number} · {t(states[record.status])}</h4>
      <p>{record.customerName} · <bdi>{record.date.slice(0,10)} · {record.currency}</bdi></p>
      {record.validThrough && <p>{t(['صالح حتى','Valid through'])} <bdi>{record.validThrough.slice(0,10)}</bdi></p>}
      <div className="enterprise-table-wrap"><table className="enterprise-table">
        <thead><tr>{([['البند','Item'],quantityLabel,priceLabel,discountLabel,['الصافي','Net'],['الضريبة','Tax'],['الإجمالي','Total']] as Text[])
          .map((label) => <th scope="col" key={label[1]}>{t(label)}</th>)}</tr></thead>
        <tbody>{record.lines?.map((line) => <tr key={line.id}>
          <td>{line.snapshotSku} · {line.snapshotName} · {line.snapshotUnit}</td>
          {[line.quantity,line.unitPrice,line.discountPercent,line.net,line.tax,line.total].map((value,index) => <td key={index}><bdi>{value}</bdi></td>)}
        </tr>)}</tbody>
      </table></div>
      {approving && setup && record.status === 'submitted' && <form className="enterprise-fields"
        aria-label={t(['اعتماد أمر البيع','Approve sales order'])} onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          const locations = Object.fromEntries(stockLines.map(({ id }) => [id,data.get(id)]));
          void open('/documents/' + record.id + '/approve',{ method:'PATCH',body:{ date:data.get('date'),locations } });
        }}>
        <label>{t(['تاريخ الاعتماد','Approval date'])}<input name="date" type="date" min={record.date.slice(0,10)}
          defaultValue={businessDate(setup.company.timeZone)} required /></label>
        {stockLines.map((line) => <label key={line.id}>
          {t(['موقع المخزون','Stock location'])} · {line.snapshotSku}
          <select name={line.id} required defaultValue="">
            <option value="">{t(['اختر الموقع','Select location'])}</option>
            {setup.locations.map((location) => <option key={location.id} value={location.id}>
              {location.warehouse} / {location.code} · {location.name}
            </option>)}
          </select>
        </label>)}
        <button type="submit" className="button button-solid" disabled={pending}>{t(['اعتماد','Approve'])}</button>
        <button type="button" className="button button-subtle" disabled={pending}
          onClick={() => setApproving(false)}>{t(['إغلاق','Close'])}</button>
      </form>}
      <div className="enterprise-actions">
        {setup?.capabilities.update && transitions.map((status) => <button key={status} type="button" className="button button-subtle"
          disabled={pending} onClick={() => void open('/documents/' + record.id + '/decision',{ method:'PATCH',body:{ status } })}>
          {t(actions[status] ?? states[status])}</button>)}
        {setup?.capabilities.create && record.kind === 'quote' && record.status === 'accepted' && <button type="button"
          className="button button-solid" disabled={pending} onClick={() => newDocument('order',record)}>{t(['تحويل إلى أمر بيع','Create order from quotation'])}</button>}
        {setup?.capabilities.approve && record.status === 'submitted' && !approving && <button type="button"
          className="button button-solid" disabled={pending} onClick={() => setApproving(true)}>{t(['اعتماد أمر البيع','Approve sales order'])}</button>}
        {setup?.capabilities.approve && record.status === 'approved' && <button type="button" className="button button-subtle" disabled={pending}
          onClick={() => {
            if (window.confirm(t(['إلغاء أمر البيع المعتمد؟','Cancel the approved sales order?']))) {
              void open('/documents/' + record.id + '/cancel-approval',{ method:'PATCH',body:{} });
            }
          }}>{t(['إلغاء أمر البيع المعتمد','Cancel approved order'])}</button>}
        {setup?.capabilities.post && (record.status === 'approved' || record.status === 'cancelled') && !posting && <>
          {record.status === 'approved' && <button type="button" className="button button-subtle" disabled={pending}
            onClick={() => setPosting({ kind:'delivery' })}>{t(postingLabel.delivery)}</button>}
          {detail.shipments.some((item) => item.kind === 'delivery') && <>
            <button type="button" className="button button-subtle" disabled={pending} onClick={() => setPosting({ kind:'returnGoods' })}>{t(postingLabel.returnGoods)}</button>
            <button type="button" className="button button-subtle" disabled={pending} onClick={() => setPosting({ kind:'invoice' })}>{t(postingLabel.invoice)}</button>
          </>}
        </>}
      </div>
      {posting && setup && <PostingForm key={record.id + posting.kind + (posting.invoice?.id ?? '')} detail={detail}
        setup={setup} kind={posting.kind} invoice={posting.invoice} pending={pending}
        save={(body) => void postDocument(record.id,posting,body)} close={() => setPosting(undefined)} />}
      {detail.shipments.length > 0 && <section aria-label={t(['التسليم والمرتجعات','Deliveries and returns'])}>
        <h5>{t(['التسليم والمرتجعات','Deliveries and returns'])}</h5>
        <ul>{detail.shipments.map((item) => <li key={item.id}>
          {item.number} · {item.reference} · <bdi>{item.date.slice(0,10)}</bdi>
          {item.stockDocumentId && <> · {t(['تم ربط حركة المخزون','Inventory movement linked'])}</>}
        </li>)}</ul>
      </section>}
      {detail.invoices.length > 0 && <section aria-label={t(['الفواتير والإشعارات الدائنة','Invoices and credit notes'])}>
        <h5>{t(['الفواتير والإشعارات الدائنة','Invoices and credit notes'])}</h5>
        <ul>{detail.invoices.map((item) => <li key={item.id}>
          {t(invoiceKindLabels[item.kind])} · <bdi>{item.number}</bdi> · <bdi>{item.total} {item.currency}</bdi>
          {item.ledgerEntryId && <> · {t(['تم الترحيل إلى دفتر المبيعات','Posted to the sales journal'])}</>}
          {item.commission && <> · {t(['العمولة','Commission'])} <bdi>{item.commission.amount} {setup?.company.baseCurrency}</bdi></>}
          {item.ledgerEntryId && <InvoiceBreakdown invoice={item} linesByDelivery={linesByDelivery}
            originalNumber={item.originalInvoiceId ? invoiceNumbers.get(item.originalInvoiceId) : undefined} />}
          {item.eInvoices.map((entry) => <p key={entry.id}>{t(etaModes[entry.mode])} · {t(etaStates[entry.state])}
            {entry.documentId && <> · <bdi>{entry.documentId}</bdi></>}
            {entry.reason && <> · <bdi>{entry.reason}</bdi></>}
          </p>)}
          {!etaInvoice && !posting && setup?.capabilities.admin && setup.capabilities.post && item.eInvoices.length < 2 &&
            <button type="button" className="button button-subtle" disabled={pending}
              onClick={() => setEtaInvoice(item)}>{t(etaLabel)} · {item.number}</button>}
          {!posting && setup?.capabilities.post && item.kind === 'invoice' && detail.shipments.some((entry) => entry.kind === 'returnGoods') &&
            <button type="button" className="button button-subtle" disabled={pending}
              onClick={() => setPosting({ kind:'creditNote',invoice:item })}>{t(postingLabel.creditNote)} · {item.number}</button>}
        </li>)}</ul>
        {etaInvoice && <EtaForm key={etaInvoice.id} invoice={etaInvoice} pending={pending}
          save={(body) => void queueEta(record.id,etaInvoice,body)} close={() => setEtaInvoice(undefined)} />}
        {detail.invoices.some((item) => item.eInvoices.length > 0) && <button type="button" className="button button-subtle"
          disabled={pending} onClick={() => void open('/documents/' + record.id)}>{t(['تحديث حالة الإرسال','Refresh submission status'])}</button>}
      </section>}
      <h5>{t(['النشاط','Activity'])}</h5>
      <ul>{detail.events.map((event,index) => <li key={index}>{t(states[event.status])} · <bdi>{event.occurredAt.slice(0,10)}</bdi></li>)}</ul>
    </section>}
    {results?.rows.length ? <div className="enterprise-table-wrap"><table className="enterprise-table">
      <thead><tr>{([['المستند','Document'],customerLabel,dateLabel,['الحالة','Status']] as Text[])
        .map((label) => <th scope="col" key={label[1]}>{t(label)}</th>)}</tr></thead>
      <tbody>{results.rows.map((row) => <tr key={row.id}><td><button type="button" className="enterprise-row-link"
        disabled={pending} onClick={() => { setDraft(undefined); setApproving(false); setPosting(undefined); setEtaInvoice(undefined);
          void open('/documents/' + row.id,{ focusDetails:true }); }}>{row.number}</button></td>
        <td>{row.customerName}</td><td><bdi>{row.date.slice(0,10)}</bdi></td><td>{t(states[row.status])}</td></tr>)}</tbody>
    </table></div> : results && <p>{t(['لا توجد مستندات مبيعات.','No sales documents.'])}</p>}
    {results && results.total > results.pageSize && <div className="enterprise-actions">
      <button type="button" className="button button-subtle" disabled={page === 1} onClick={() => setPage(page - 1)}>{t(['السابق','Previous'])}</button>
      <button type="button" className="button button-subtle" disabled={page * results.pageSize >= results.total}
        onClick={() => setPage(page + 1)}>{t(['التالي','Next'])}</button>
    </div>}
    </>}
  </section>;
}
