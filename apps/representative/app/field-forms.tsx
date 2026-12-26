'use client';

import { useEffect, useId, useState, type FormEvent } from 'react';
import type { Text } from '@erp/i18n';
import { usePreferences } from '@erp/ui';

export type Branch = { id: string; name: string; admin: boolean; order: boolean; invoice: boolean; collect: boolean; visit: boolean; location: boolean };
export type Profile = { id: string; actorId: string; branchId: string; code: string; name: string; own: boolean; active: boolean;
  locationId: string; invoiceJournalId: string | null; cashAccountId: string | null; cashMethodId: string | null; cashJournalId: string | null };
export type Customer = { id: string; contactId: string; code: string; name: string; email: string | null; phone: string | null; active: boolean; priceListId: string };
export type Product = { id: string; unitId: string; sku: string; name: string; unit: string; price: string; available: string | null };
export type Billable = { id: string; number: string; product: string; quantity: string };
export type OpenInvoice = { id: string; number: string; date: string; balance: string };
export type Request = <T>(path: string, signal?: AbortSignal) => Promise<T>;
export type Save = (path: string, data: object, method?: 'POST' | 'PATCH', onSuccess?: () => void) => void;
export type Queue = (path: string, data: object, label: string, onSave: () => void) => void;
type Option = { id: string; code: string; name: string };

export const read = (data: FormData, field: string) => String(data.get(field) ?? '').trim();
export const form = (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); return new FormData(event.currentTarget); };
const valuePattern = '[0-9]{1,16}([.][0-9]{1,4})?';
const dateLabel: Text = ['التاريخ', 'Date'];
const referenceLabel: Text = ['المرجع', 'Reference'];

function Options({ request, branch, resource, name, label, current, required = true }: {
  request: Request; branch: string; resource: string; name: string; label: Text; current?: string | null; required?: boolean;
}) {
  const { t } = usePreferences();
  const fieldId = useId();
  const [search, setSearch] = useState('');
  const [value, setValue] = useState(current ?? '');
  const [chosen, setChosen] = useState<Option>();
  const [options, setOptions] = useState<Option[]>([]);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void request<Option[]>('/options/' + resource + '?' + new URLSearchParams({ branchId: branch, search }), controller.signal)
        .then((items) => { setOptions(items); setFailed(false); })
        .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    }, 160);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [branch, request, resource, search]);
  const list = chosen && !options.some((item) => item.id === chosen.id) ? [chosen, ...options] : options;
  return <div className="master-lookup">
    <label htmlFor={fieldId + '-search'}>{t(['بحث عن ', 'Find '])}{t(label)}</label>
    <input id={fieldId + '-search'} type="search" maxLength={120} value={search} onChange={(event) => setSearch(event.target.value)} />
    <label htmlFor={fieldId}>{t(label)}</label>
    <select id={fieldId} name={name} value={value} required={required} onChange={(event) => {
      const key = event.target.value;
      setValue(key); setChosen(list.find((item) => item.id === key));
    }}><option value="">—</option>
      {value && !list.some((item) => item.id === value) && <option value={value}>{value}</option>}
      {list.map((item) => <option key={item.id} value={item.id}>{[item.code,item.name].filter(Boolean).join(' · ')}</option>)}</select>
    {failed && <span role="alert">{t(['تعذر تحميل الخيارات.', 'The choices could not be loaded.'])}</span>}
  </div>;
}

function Buttons({ title, busy, cancel }: { title: Text; busy: boolean; cancel: () => void }) {
  const { t } = usePreferences();
  return <div className="enterprise-actions">
    <button className="button button-solid" disabled={busy}>{t(title)}</button>
    <button className="button button-subtle" type="button" onClick={cancel} disabled={busy}>{t(['إلغاء', 'Cancel'])}</button>
  </div>;
}

export function ProfileForm({ profile, branch, request, save, cancel, busy }: {
  profile?: Profile; branch: Branch; request: Request; save: Save; cancel: () => void; busy: boolean;
}) {
  const { t } = usePreferences();
  return <form className="field-card enterprise-form" aria-label={t(['بيانات المندوب', 'Representative profile'])} onSubmit={(event) => {
    const data = form(event);
    const settings = {
      name: read(data, 'name'), locationId: read(data, 'locationId'), invoiceJournalId: read(data, 'invoiceJournalId') || null,
      cashAccountId: read(data, 'cashAccountId') || null, cashJournalId: read(data, 'cashJournalId') || null,
      cashMethodId: read(data, 'cashMethodId') || null, active: data.has('active'),
    };
    save(profile ? '/profiles/' + profile.id : '/profiles', profile ? settings : {
      ...settings, code: read(data, 'code'), actorId: read(data, 'actorId'), branchId: branch.id,
    }, profile ? 'PATCH' : 'POST', cancel);
  }}>
    <h2>{t(['بيانات المندوب', 'Representative profile'])}</h2>
    <div className="enterprise-fields">
      <label>{t(['الاسم', 'Name'])}<input name="name" required maxLength={120} defaultValue={profile?.name} /></label>
      {!profile && <>
        <label>{t(['الرمز', 'Code'])}<input name="code" maxLength={24} required /></label>
        <Options request={request} branch={branch.id} resource="members" name="actorId" label={['المستخدم', 'User']} />
      </>}
      <Options request={request} branch={branch.id} resource="locations" name="locationId" label={['موقع المخزون', 'Stock location']} current={profile?.locationId} />
      <Options request={request} branch={branch.id} resource="sales-journals" name="invoiceJournalId" label={['دفتر الفواتير', 'Invoice journal']} current={profile?.invoiceJournalId} required={false} />
      <Options request={request} branch={branch.id} resource="cash-accounts" name="cashAccountId" label={['صندوق التحصيل', 'Collection cash account']} current={profile?.cashAccountId} required={false} />
      <Options request={request} branch={branch.id} resource="cash-journals" name="cashJournalId" label={['دفتر التحصيل', 'Collection journal']} current={profile?.cashJournalId} required={false} />
      <Options request={request} branch={branch.id} resource="cash-methods" name="cashMethodId" label={['طريقة التحصيل', 'Collection method']} current={profile?.cashMethodId} required={false} />
      <label className="platform-check"><input type="checkbox" name="active" defaultChecked={profile?.active ?? true} />{t(['نشط', 'Active'])}</label>
    </div>
    <Buttons title={['حفظ المندوب', 'Save profile']} busy={busy} cancel={cancel} />
  </form>;
}

export function CustomerForm({ profile, branch, request, save, cancel, busy }: {
  profile: Profile; branch: Branch; request: Request; save: Save; cancel: () => void; busy: boolean;
}) {
  const { t } = usePreferences();
  return <form className="field-card enterprise-form" aria-label={t(['تعيين عميل', 'Assign customer'])} onSubmit={(event) => {
    const data = form(event);
    save('/profiles/' + profile.id + '/customers', { contactId: read(data, 'contactId'), priceListId: read(data, 'priceListId'), active: true }, 'POST', cancel);
  }}>
    <Options request={request} branch={branch.id} resource="customers" name="contactId" label={['العميل', 'Customer']} />
    <Options request={request} branch={branch.id} resource="price-lists" name="priceListId" label={['قائمة الأسعار', 'Price list']} />
    <Buttons title={['حفظ التعيين', 'Save assignment']} busy={busy} cancel={cancel} />
  </form>;
}

export function VisitForm({ customer, save, cancel, busy }: { customer: Customer; save: Save; cancel: () => void; busy: boolean }) {
  const { t } = usePreferences();
  return <form className="field-card enterprise-form" aria-label={t(['جدولة زيارة', 'Schedule visit'])} onSubmit={(event) => {
    const data = form(event);
    save('/customers/' + customer.id + '/visits', { subject: read(data, 'subject'), scheduledAt: new Date(read(data, 'scheduledAt')).toISOString(),
      notes: read(data, 'notes') || null }, 'POST', cancel);
  }}>
    <label>{t(['الموضوع', 'Subject'])}<input name="subject" required maxLength={160} /></label>
    <label>{t(['موعد الزيارة', 'Visit time'])}<input name="scheduledAt" type="datetime-local" required /></label>
    <label>{t(['ملاحظات', 'Notes'])}<textarea name="notes" maxLength={1000} /></label>
    <Buttons title={['جدولة زيارة', 'Schedule visit']} busy={busy} cancel={cancel} />
  </form>;
}

export function OperationForm({ kind, customer, orderId, products, billable, invoices, date, currency, queue, cancel, busy }: {
  kind: 'orders' | 'invoices' | 'collections'; customer: Customer; orderId: string | null; products: Product[];
  billable: Billable[]; invoices: OpenInvoice[]; date: string; currency: string; queue: Queue; cancel: () => void; busy: boolean;
}) {
  const { t } = usePreferences();
  const invoiceField = useId();
  const [choices, setChoices] = useState<string[]>([]);
  const [productsBySearch, setProductSearch] = useState('');
  const orderMode = kind === 'orders';
  const invoiceMode = kind === 'invoices';
  const title: Text = orderMode ? ['طلب جديد', 'New order'] : invoiceMode ? ['فاتورة جديدة', 'New invoice'] : ['تحصيل جديد', 'New collection'];
  const submit = (event: FormEvent<HTMLFormElement>) => {
    const data = form(event);
    const header = { date: read(data, 'date'), reference: read(data, 'reference') };
    const fields = orderMode ? { lines: products.filter((item) => choices.includes(item.id)).map((item) => ({
      productId: item.id, unitId: item.unitId, expectedPrice: item.price, quantity: read(data, item.id),
    })) } : invoiceMode ? { orderId, lines: billable.filter((item) => choices.includes(item.id)).map((item) => ({
      lineId: item.id, quantity: read(data, item.id),
    })) } : { invoiceId: read(data, 'invoiceId'), amount: read(data, 'amount') };
    queue('/customers/' + customer.id + '/' + kind, { ...header, ...fields }, customer.name, cancel);
  };
  const choicesForOrder = products.filter((item) => choices.includes(item.id) ||
    (item.sku + ' ' + item.name).toLowerCase().includes(productsBySearch.trim().toLowerCase()));
  const lines = orderMode ? choicesForOrder.map((item) => ({ id: item.id, label: item.sku + ' · ' + item.name,
    summary: [item.price + ' ' + currency, item.available ? t(['المتاح', 'Available']) + ' ' + item.available : null].filter(Boolean).join(' · '), default: '1' }))
    : billable.map((item) => ({ id: item.id, label: item.number + ' · ' + item.product, summary: item.quantity, default: item.quantity }));
  return <form className="field-card enterprise-form" aria-label={t(title)} onSubmit={submit}>
    <h2>{t(title)} · {customer.name}</h2>
    <div className="enterprise-fields">
      <label>{t(dateLabel)}<input name="date" type="date" required defaultValue={date} /></label>
      <label>{t(referenceLabel)}<input name="reference" maxLength={80} required /></label>
    </div>
    {orderMode && <label>{t(['بحث عن صنف', 'Find product'])}<input type="search" value={productsBySearch} onChange={(event) => setProductSearch(event.target.value)} /></label>}
    {(orderMode || invoiceMode) && lines.map((item) => <fieldset key={item.id} className="enterprise-fields">
      <legend>{item.label}</legend>
      <label className="platform-check"><input type="checkbox" checked={choices.includes(item.id)}
        onChange={(event) => setChoices((current) => event.target.checked ? [...current,item.id] : current.filter((id) => id !== item.id))} />
      {t(['تضمين البند', 'Include line'])}</label>
      <bdi>{item.summary}</bdi>
      {choices.includes(item.id) && <label>{t(['الكمية', 'Quantity'])}<input name={item.id} inputMode="decimal"
        pattern="[0-9]+([.][0-9]{1,6})?" required defaultValue={item.default} /></label>}
    </fieldset>)}
    {kind === 'collections' && <div className="enterprise-fields">
      <div className="enterprise-stack">
        <label htmlFor={invoiceField}>{t(['الفاتورة', 'Invoice'])}</label>
        <select id={invoiceField} name="invoiceId" required><option value="">—</option>
          {invoices.map((item) => <option value={item.id} key={item.id}>{item.number} · {item.balance} {currency}</option>)}
        </select>
      </div>
      <label>{t(['المبلغ', 'Amount'])}<input name="amount" inputMode="decimal" pattern={valuePattern} required /></label>
    </div>}
    <Buttons title={['حفظ وإرسال', 'Save and sync']} busy={busy || ((orderMode || invoiceMode) && choices.length === 0)} cancel={cancel} />
  </form>;
}
