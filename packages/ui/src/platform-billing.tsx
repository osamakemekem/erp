'use client';

import { useCallback, useEffect, useState } from 'react';
import type { Text } from '@erp/i18n';
import { usePreferences } from './index';
import { EnterpriseActionForm, type FormAction } from './enterprise-action-form';

export type PublicPlanPrice = { id: string; code: string; planName: string; planNameArabic: string | null;
  currency: string; amountMinor: number; interval: 'monthly' | 'yearly'; trialDays: number;
  companyLimit: number; branchLimit: number; memberLimit: number };
type Price = Pick<PublicPlanPrice,'id' | 'code' | 'currency' | 'amountMinor' | 'interval' | 'trialDays'> & { active: boolean };
type Checkout = { id: string; mode: 'test' | 'live'; status: keyof typeof states; url: string | null; providerOrder: string | null };
type Invoice = { id: string; number: string; periodStart: string; periodEnd: string; status: keyof typeof states;
  currency: string; amountMinor: number; paidAt?: string | null; discountMinor: number; couponCode: string | null; checkouts?: Checkout[] };

function downloadBillingJson(filename: string, data: unknown) {
  const address = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = address;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(address), 1000);
}
type Subscription = { id: string; tenantId: string; tenantName: string; status: keyof typeof states; serviceUntil: string;
  graceUntil: string; cancelAtEnd: boolean; price: Price; nextPrice: Price | null; invoices?: Invoice[] };
type OwnerData = { subscriptions: Subscription[]; prices: PublicPlanPrice[]; checkoutAvailable: boolean;
  organizations: { id: string; name: string }[]; exportOrganizations: { id: string; name: string }[] };
type InvoiceHistory = { rows: Invoice[]; total: number; page: number; pageSize: number };
type AdminData = { prices: Price[]; plans: { id: string; code: string; name: string; active: boolean }[]; subscriptions: Subscription[];
  refundMode: 'test' | 'live' | null; refundRequests: { id: string; paymentEventId: string; amountMinor: number;
    status: 'submitting' | 'review' | 'pending'; providerRefund: string | null; createdAt: string;
    paymentEvent: { currency: string; mode: 'test' | 'live'; providerTransaction: string | null } }[];
  count: number; pageSize: number; events: { id: string; providerEvent: string; decision: string; createdAt: string;
    providerOrder: string; providerTransaction: string | null; mode: 'test' | 'live'; amountMinor: number; currency: string; refundable: boolean }[] };
const recordRefundLabel: Text = ['تسجيل استرداد من مزود الدفع','Record provider refund'];
const requestRefundLabel: Text = ['طلب استرداد','Request refund'];
const refundAmountLabel: Text = ['المبلغ المسترد','Refund amount'];
const refundReferenceLabel: Text = ['مرجع الاسترداد','Refund reference'];
const couponCodeLabel: Text = ['رمز القسيمة','Coupon code'];
const createCouponLabel: Text = ['إنشاء قسيمة اشتراك','Create subscription coupon'];
const refundRequestStatuses = {
  submitting: ['جارٍ الإرسال','Submitting'],review: ['قيد المراجعة','Needs review'],pending: ['قيد الانتظار','Pending'],
} satisfies Record<string, Text>;
function billingMinorUnits(amount: unknown) {
  const [whole,decimals = ''] = String(amount).split('.');
  return decimals.length <= 2 ? Number(whole) * 100 + Number(decimals.padEnd(2,'0')) : 0;
}
const billingDecisions: Record<string, Text> = {
  amountMismatch: ['المبلغ أو العملة غير مطابقين','Amount or currency mismatch'],
  duplicatePayment: ['الفاتورة مسددة بالفعل','Invoice already paid'],
  testPayment: ['دفعة اختبار','Test payment'],
  outsidePeriod: ['السداد بعد انتهاء فترة الفاتورة','Payment after invoice period ended'],
  planIneligible: ['المؤسسة لا تستوفي شروط الخطة','Organization exceeds plan limits'],
  activated: ['تم تفعيل الاشتراك','Subscription activated'],
  refundRecorded: ['تم تسجيل الاسترداد','Refund recorded'],
  matched: ['تم تحديث حالة الدفع','Payment status updated'],
  ignored: ['لم تتغير حالة الدفع','Payment status unchanged'],
};
const states = { pending: ['بانتظار الدفع','Pending payment'],trialing: ['فترة تجريبية','Trial'],active: ['نشط','Active'],
  pastDue: ['متأخر السداد','Past due'],canceled: ['ملغي','Canceled'],open: ['مفتوح','Open'],paid: ['مدفوع','Paid'],
  voided: ['ملغى','Voided'],creating: ['جارٍ الإنشاء','Creating'],review: ['قيد المراجعة','Needs review'],
  failed: ['فشل','Failed'],expired: ['منتهي الصلاحية','Expired'] } satisfies Record<string,Text>;
export const billingCadence = { monthly: ['شهري','Monthly'],yearly: ['سنوي','Yearly'] } satisfies Record<string,Text>;
const labels = { price: ['السعر','Price'],invoice: ['الفاتورة','Invoice'],invoices: ['فواتير الاشتراك','Subscription invoices'],
  status: ['الحالة','Status'],plan: ['الخطة','Plan'],code: ['الرمز','Code'],period: ['الفترة','Period'],organization: ['المؤسسة','Organization'],
  actions: ['الإجراءات','Actions'],prices: ['أسعار الاشتراك','Subscription prices'],publish: ['نشر سعر اشتراك','Publish subscription price'],
  error: ['تعذر إتمام طلب الفوترة.','The billing action could not be completed.'] } satisfies Record<string,Text>;

export function billingAmount(value: { amountMinor: number; currency: string }) {
  return (value.amountMinor / 100).toFixed(2) + ' ' + value.currency;
}

async function request<T>(path: string,command?: { method: 'POST' | 'PATCH'; body: object }): Promise<T> {
  const response = await fetch(path,{ cache: 'no-store',credentials: 'same-origin',
    ...(command && { method: command.method,headers: { 'Content-Type': 'application/json' },body: JSON.stringify(command.body) }) });
  if (!response.ok) throw new Error('Billing request failed');
  return response.json() as Promise<T>;
}

export function PublishedPlanPricing({ enrollmentUrl }: { enrollmentUrl: string }) {
  const { t,preferences } = usePreferences();
  const [prices,setPrices] = useState<PublicPlanPrice[]>();
  useEffect(() => { void request<PublicPlanPrice[]>('/public-billing-api/prices').then(setPrices).catch(() => setPrices([])); },[]);
  return <section aria-label={t(labels.prices)}>
    {prices?.length ? <div className="enterprise-table-wrap"><table className="enterprise-table">
      <thead><tr>{([labels.plan,labels.price,labels.period,['الفترة التجريبية','Trial days'],['الشركات / الفروع / الأعضاء','Companies / branches / members'],labels.actions] satisfies Text[]).map((title) =>
        <th key={title[1]} scope="col">{t(title)}</th>)}</tr></thead>
      <tbody>{prices.map((offer) => <tr key={offer.id}>
        <td>{preferences.locale === 'ar' ? offer.planNameArabic ?? offer.planName : offer.planName}</td>
        <td><bdi>{billingAmount(offer)}</bdi></td><td>{t(billingCadence[offer.interval])}</td><td>{offer.trialDays}</td>
        <td>{offer.companyLimit} / {offer.branchLimit} / {offer.memberLimit}</td>
        <td><a className="button button-solid" href={enrollmentUrl}>{t(['إنشاء حساب','Create account'])}</a></td>
      </tr>)}</tbody>
    </table></div> : prices && <p>{t(['لم تُنشر أسعار الاشتراك بعد.','Subscription prices have not been published yet.'])}</p>}
  </section>;
}

export function BillingOwnerWorkspace() {
  const { t } = usePreferences();
  const base = '/workspace-api/billing';
  const [data,setData] = useState<OwnerData>();
  const [selected,setSelected] = useState<string>();
  const [exportSelection,setExportSelection] = useState('');
  const [invoicePage,setInvoicePage] = useState(1);
  const [invoiceRevision,refreshInvoices] = useState(0);
  const [history,setHistory] = useState<InvoiceHistory & { tenantId: string }>();
  const [offer,setOffer] = useState('');
  const [couponCode,setCouponCode] = useState('');
  const [enrollment,setEnrollment] = useState(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState(false);
  const load = useCallback(async () => {
    const result = await request<OwnerData>(base);
    setData(result);setSelected((current) => current ?? result.subscriptions[0]?.tenantId);
  },[]);
  useEffect(() => { void load().catch(() => setError(true)); },[load]);
  useEffect(() => {
    if (!selected) return;
    let current = true;
    void request<InvoiceHistory>(base + '/' + selected + '/invoices?page=' + invoicePage).then((result) => {
      if (current) setHistory({ ...result,tenantId: selected });
    }).catch(() => { if (current) setError(true); });
    return () => { current = false; };
  },[selected,invoicePage,invoiceRevision]);
  const selectedHistory = history?.tenantId === selected ? history : undefined;
  const invoices = selectedHistory?.page === invoicePage ? selectedHistory.rows : [];
  const subscription = data?.subscriptions.find((item) => item.tenantId === selected);
  const exportOptions = data?.exportOrganizations ?? [];
  const exportOrganization = exportOptions.find((item) => item.id === exportSelection) ?? exportOptions[0];

  async function save(path: string, method: 'POST' | 'PATCH', body: object) {
    if (!selected) return;
    setBusy(true);setError(false);
    try {
      await request(base + '/' + selected + path,{ method,body });
      refreshInvoices((revision) => revision + 1);
      await load();
    }
    catch { setError(true); }
    finally { setBusy(false); }
  }

  async function downloadOrganization(tenantId: string) {
    setBusy(true);setError(false);
    try {
      const snapshot = await request<unknown>(base + '/' + tenantId + '/organization-export');
      downloadBillingJson('organization-' + tenantId + '.json', snapshot);
    } catch { setError(true); }
    finally { setBusy(false); }
  }

  return <section className="enterprise-panel-body enterprise-stack" aria-label={t(['الاشتراك','Subscription'])}>
    <div className="enterprise-panel-title"><h2>{t(['الاشتراك','Subscription'])}</h2>
      <a href="/" className="button button-subtle">{t(['مساحة الشركة','Company workspace'])}</a></div>
    {error && <p role="alert">{t(labels.error)}</p>}
    {exportOrganization && <div className="platform-inline">
      <label>{t(['المؤسسة للتصدير','Organization to export'])}
        <select value={exportOrganization.id} onChange={(event) => setExportSelection(event.target.value)}>
          {exportOptions.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>
      <button type="button" className="button button-subtle" disabled={busy} onClick={() => void downloadOrganization(exportOrganization.id)}>
        {t(['تنزيل بيانات الشركات والفروع','Download company and branch details'])}
      </button>
    </div>}
    {data && !data.subscriptions.length && <p>{t(['لا توجد اشتراكات لهذه الهوية.','This account has no subscriptions.'])}</p>}
    {data && data.organizations.length > 0 && data.prices.length > 0 && <>
      {!enrollment && <button type="button" className="button button-subtle" onClick={() => setEnrollment(true)}>{t(['بدء اشتراك','Start subscription'])}</button>}
      {enrollment && <EnterpriseActionForm editor={{ title: ['بدء اشتراك','Start subscription'],path: '/start',fields: [
        { name: 'tenantId',label: labels.organization,kind: 'select',choices: data.organizations },
        { name: 'priceId',label: labels.plan,kind: 'select',choices: data.prices.map((item) => ({ id: item.id,code: item.code,name: item.planName + ' · ' + billingAmount(item) })) },
      ] }} busy={busy} cancel={() => setEnrollment(false)} save={(_path,_method,body) => {
        const { tenantId,priceId } = body as { tenantId: string; priceId: string };
        setBusy(true);setError(false);
        void request(base + '/' + tenantId + '/start',{ method: 'POST',body: { priceId } })
          .then(async () => { setSelected(tenantId);setInvoicePage(1);setEnrollment(false);await load(); })
          .catch(() => setError(true)).finally(() => setBusy(false));
      }} />}
    </>}
    {data && subscription && <>
      <label>{t(labels.organization)}<select value={selected} onChange={(event) => { setSelected(event.target.value);setInvoicePage(1);setOffer('');setCouponCode(''); }}>
        {data.subscriptions.map((row) => <option key={row.tenantId} value={row.tenantId}>{row.tenantName}</option>)}
      </select></label>
      <dl className="enterprise-fields">
        <div><dt>{t(labels.plan)}</dt><dd>{subscription.price.code} · <bdi>{billingAmount(subscription.price)}</bdi> · {t(billingCadence[subscription.price.interval])}</dd></div>
        <div><dt>{t(labels.status)}</dt><dd>{t(states[subscription.status])}</dd></div>
        <div><dt>{t(['نهاية الفترة الحالية','Current period ends'])}</dt><dd><bdi>{subscription.serviceUntil.slice(0,10)}</bdi></dd></div>
        {subscription.nextPrice && <div><dt>{t(['الخطة القادمة','Next plan'])}</dt><dd>{subscription.nextPrice.code}</dd></div>}
      </dl>
      <div className="platform-inline">
        {!subscription.cancelAtEnd && subscription.status !== 'canceled' && <>
            <label>{t(couponCodeLabel)}<input value={couponCode} maxLength={32}
              onChange={(event) => setCouponCode(event.target.value)} /></label>
            <button type="button" disabled={busy} className="button button-solid"
              onClick={() => void save('/invoices','POST',couponCode.trim() ? { code: couponCode.trim() } : {})}>
            {t(['تجهيز فاتورة الاشتراك','Prepare subscription invoice'])}</button>
          <button type="button" disabled={busy} className="button button-subtle" onClick={() => void save('/subscription','PATCH',{ action: 'cancel' })}>
            {t(['إلغاء التجديد','Cancel renewal'])}</button>
        </>}
        {(subscription.cancelAtEnd || subscription.status === 'canceled') && <button type="button" disabled={busy} className="button button-subtle"
          onClick={() => void save('/subscription','PATCH',{ action: 'resume' })}>{t(['استئناف الاشتراك','Resume subscription'])}</button>}
      </div>
      {!subscription.cancelAtEnd && subscription.status !== 'canceled' && !!data.prices.length && <div className="platform-inline">
        <label>{t(['الخطة القادمة','Next plan'])}<select value={offer} onChange={(event) => setOffer(event.target.value)}>
          <option value="">—</option>{data.prices.map((item) => <option key={item.id} value={item.id}>{item.planName} · {billingAmount(item)} · {t(billingCadence[item.interval])}</option>)}
        </select></label>
        <button type="button" className="button button-subtle" disabled={busy || !offer} onClick={() => void save('/subscription','PATCH',{ action: 'schedule',priceId: offer })}>
          {t(['جدولة تغيير الخطة','Schedule plan change'])}</button>
      </div>}
      <div className="enterprise-table-wrap"><table className="enterprise-table" aria-label={t(labels.invoices)}>
        <thead><tr>{[labels.invoice,labels.period,labels.price,labels.status,labels.actions].map((title) => <th key={title[1]} scope="col">{t(title)}</th>)}</tr></thead>
        <tbody>{invoices.map((invoice) => {
          const payable = invoice.status === 'open';
          const attempt = invoice.checkouts?.[0];
          const paidAt = invoice.status === 'paid' ? invoice.paidAt : null;
          return <tr key={invoice.id}><td><bdi>{invoice.number}</bdi></td>
          <td><bdi>{invoice.periodStart.slice(0,10)} – {invoice.periodEnd.slice(0,10)}</bdi></td><td><bdi>{billingAmount(invoice)}</bdi>
            {invoice.couponCode && <div>{t(['خصم القسيمة','Coupon discount'])}{' '}<bdi>{invoice.couponCode} · {billingAmount({
              amountMinor: invoice.discountMinor,currency: invoice.currency,
            })}</bdi></div>}</td>
            <td>{t(states[invoice.status])}{attempt?.mode === 'test' && ' · ' + t(['دفع تجريبي','Test payment'])}</td>
            <td>{payable && attempt?.url && <a href={attempt.url} target="_blank" rel="noreferrer">{t(['فتح الدفع','Open checkout'])}</a>}
              {payable && attempt?.providerOrder && attempt.status === 'open' && <button type="button" className="button button-subtle" disabled={busy}
                onClick={() => void save('/checkouts/' + attempt.id + '/refresh','POST',{})}>{t(['تحديث حالة الدفع','Refresh payment status'])}</button>}
              {payable && data.checkoutAvailable && (!attempt || !['creating','review','open'].includes(attempt.status)) &&
                <button type="button" className="button button-solid" disabled={busy} onClick={() => void save('/invoices/' + invoice.id + '/checkout','POST',{
                  idempotencyKey: crypto.randomUUID(),
                })}>{t(['إنشاء رابط الدفع','Create checkout link'])}</button>}
              {attempt?.status === 'review' && <span>{t(states.review)}</span>}
              {paidAt && <button type="button" className="button button-subtle" onClick={() => downloadBillingJson(
                invoice.number.replace(/[^A-Za-z0-9_-]/g, '_') + '-payment-record.json',
                { formatVersion: 1, purpose: 'subscription-payment-record', number: invoice.number,
                  periodStart: invoice.periodStart, periodEnd: invoice.periodEnd, currency: invoice.currency,
                  amountMinor: invoice.amountMinor, status: 'paid', paidAt },
              )}>{t(['تنزيل سجل الدفع', 'Download payment record'])}</button>}</td>
          </tr>;
        })}</tbody>
      </table></div>
      {selectedHistory && selectedHistory.total > selectedHistory.pageSize &&
        <nav className="platform-inline" aria-label={t(['صفحات فواتير الاشتراك','Subscription invoice pages'])}>
          <button type="button" disabled={invoicePage === 1} onClick={() => { setError(false);setInvoicePage(invoicePage - 1); }}>
            {t(['السابق','Previous'])}</button>
          <button type="button" disabled={invoicePage >= 10000 || invoicePage * selectedHistory.pageSize >= selectedHistory.total}
            onClick={() => { setError(false);setInvoicePage(invoicePage + 1); }}>{t(['التالي','Next'])}</button>
        </nav>}
    </>}
  </section>;
}

export function BillingAdminWorkspace() {
  const { t } = usePreferences();
  const base = '/platform-api/billing';
  const [data,setData] = useState<AdminData>();
  const [editor,setEditor] = useState<FormAction>();
  const [page,setPage] = useState(1);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState(false);
  const load = useCallback(async () => setData(await request<AdminData>(base + '?page=' + page)),[page]);
  useEffect(() => { void load().catch(() => setError(true)); },[load]);
  async function save(path: string,method: 'POST' | 'PATCH',body: object) {
    setBusy(true);setError(false);
    try { await request(base + path,{ method,body });setEditor(undefined);await load(); }
    catch {
      setError(true);
      if (path.endsWith('/refund-requests')) await load().catch(() => undefined);
    }
    finally { setBusy(false); }
  }
  function openPrice() {
    if (!data) return;
    setEditor({ title: labels.publish,path: '/prices',fields: [
      { name: 'planId',label: labels.plan,kind: 'select',choices: data.plans.filter((item) => item.active) },
      { name: 'code',label: labels.code,max: 32 },
      { name: 'currency',label: ['العملة','Currency'],kind: 'select',choices: ['EGP','USD','EUR','GBP','AED','SAR'].map((currency) => ({ id: currency,name: currency })) },
      { name: 'amount',label: labels.price,kind: 'money' },
      { name: 'interval',label: labels.period,kind: 'select',choices: (['monthly','yearly'] as const).map((id) => ({ id,name: t(billingCadence[id]) })) },
      { name: 'trialDays',label: ['أيام التجربة','Trial days'],kind: 'number',min: 0,max: 90,initial: '0' },
      { name: 'graceDays',label: ['أيام السماح','Grace days'],kind: 'number',min: 0,max: 30,initial: '0' },
    ],transform: ({ amount,...body }) => ({ ...body,code: String(body.code).toUpperCase(),amountMinor: billingMinorUnits(amount) }) });
  }
  function openCoupon() {
    if (!data) return;
    setEditor({ title: createCouponLabel,path: '/coupons',fields: [
      { name: 'tenantId',label: labels.organization,kind: 'select',choices: data.subscriptions.map((subscription) => ({
        id: subscription.tenantId,name: subscription.tenantName,
      })) },
      { name: 'priceId',label: labels.price,kind: 'select',choices: data.prices.map((price) => ({
        id: price.id,name: price.code + ' · ' + billingAmount(price),
      })) },
      { name: 'code',label: couponCodeLabel,max: 32 },
      { name: 'amount',label: ['الخصم','Discount'],kind: 'money' },
      { name: 'expiresAt',label: ['انتهاء الصلاحية','Expires at'],kind: 'datetime-local' },
    ],transform: ({ amount,...body }) => ({ ...body,amountMinor: billingMinorUnits(amount) }) });
  }
  return <section className="enterprise-panel-body enterprise-stack" aria-label={t(['فوترة المنصة','Platform billing'])}>
    <div className="enterprise-panel-title"><h2>{t(['فوترة المنصة','Platform billing'])}</h2>
      <a href="/" className="button button-subtle">{t(['إدارة المنصة','Platform operations'])}</a></div>
    {error && <p role="alert">{t(labels.error)}</p>}
    {data && <>
      <button type="button" className="button button-solid" onClick={openPrice}>{t(labels.publish)}</button>
      {data.subscriptions.length > 0 && data.prices.length > 0 &&
        <button type="button" className="button button-subtle" onClick={openCoupon}>{t(createCouponLabel)}</button>}
      {editor && <EnterpriseActionForm key={editor.path} editor={editor} save={(...args) => void save(...args)} cancel={() => setEditor(undefined)} busy={busy} />}
      <div className="enterprise-table-wrap"><table className="enterprise-table" aria-label={t(labels.prices)}><thead><tr>
        {[labels.code,labels.price,labels.period,labels.actions].map((title) => <th key={title[1]} scope="col">{t(title)}</th>)}
      </tr></thead><tbody>{data.prices.map((item) => <tr key={item.id}>
        <td>{item.code}</td><td><bdi>{billingAmount(item)}</bdi></td><td>{t(billingCadence[item.interval])}</td>
        <td><button className="button button-subtle" type="button" disabled={busy} onClick={() => void save('/prices/' + item.id,'PATCH',{ active: !item.active })}>
          {t(item.active ? ['إيقاف النشر','Unpublish'] : ['نشر','Publish'])} · {item.code}</button></td>
      </tr>)}</tbody></table></div>
      <div className="enterprise-table-wrap"><table className="enterprise-table" aria-label={t(['اشتراكات المؤسسات','Organization subscriptions'])}>
        <thead><tr>{[labels.organization,labels.plan,labels.status,labels.invoices].map((title) => <th key={title[1]} scope="col">{t(title)}</th>)}</tr></thead>
        <tbody>{data.subscriptions.map((item) => <tr key={item.id}><td>{item.tenantName}</td><td>{item.price.code}</td>
          <td>{t(states[item.status])} · <bdi>{item.serviceUntil.slice(0,10)}</bdi></td>
          <td>{item.invoices?.map((invoice) => <div key={invoice.id}><bdi>{invoice.number} · {billingAmount(invoice)}</bdi> · {t(states[invoice.status])}</div>)}</td>
        </tr>)}</tbody>
      </table></div>
      {data.count > data.pageSize && <div className="platform-inline">
        <button type="button" disabled={page === 1} onClick={() => setPage(page - 1)}>{t(['السابق','Previous'])}</button>
        <button type="button" disabled={page * data.pageSize >= data.count} onClick={() => setPage(page + 1)}>{t(['التالي','Next'])}</button>
      </div>}
      <details><summary>{t(['أحداث فوترة المنصة','Platform billing events'])}</summary>
        <ul>{data.events.map((event) => <li key={event.id}>
          <bdi>{event.createdAt.slice(0,10)} · {event.providerEvent} · {billingAmount(event)}</bdi>{' · '}
          {t(event.mode === 'test' ? ['اختبار','Test'] : ['فعلي','Live'])}{' · '}
          {t(billingDecisions[event.decision] ?? [event.decision,event.decision])}
          <div>{t(['مرجع جلسة الدفع','Checkout reference'])}{' '}<bdi>{event.providerOrder}</bdi></div>
          {event.providerTransaction && <div>{t(['مرجع العملية','Transaction reference'])}{' '}<bdi>{event.providerTransaction}</bdi></div>}
          {event.refundable && <button type="button" className="button button-subtle" disabled={busy} onClick={() => setEditor({
            title: recordRefundLabel,path: '/events/' + event.id + '/refunds',fields: [
              { name: 'reference',label: refundReferenceLabel,max: 249 },
              { name: 'amount',label: refundAmountLabel,kind: 'money' },
            ],transform: ({ reference,amount }) => ({ reference,amountMinor: billingMinorUnits(amount) }),
          })}>{t(recordRefundLabel)}</button>}
          {event.refundable && event.mode === data.refundMode && <button type="button" className="button button-subtle" disabled={busy}
            onClick={() => setEditor({ title: requestRefundLabel,path: '/events/' + event.id + '/refund-requests',requestKey: true,
              fields: [{ name: 'amount',label: refundAmountLabel,kind: 'money' }],
              transform: ({ idempotencyKey,amount }) => ({ idempotencyKey,amountMinor: billingMinorUnits(amount) }),
            })}>{t(requestRefundLabel)}</button>}
        </li>)}</ul>
      </details>
      {data.refundRequests.length > 0 && <section aria-label={t(['طلبات الاسترداد المفتوحة','Open refund requests'])}>
        <h3>{t(['طلبات الاسترداد المفتوحة','Open refund requests'])}</h3>
        <ul>{data.refundRequests.map((item) => <li key={item.id}>
          <bdi>{item.createdAt.slice(0,10)} · {item.paymentEvent.providerTransaction} · {billingAmount({
            amountMinor: item.amountMinor,currency: item.paymentEvent.currency,
          })}</bdi>{' · '}{t(refundRequestStatuses[item.status])}
          {item.providerRefund && <div><bdi>{item.providerRefund}</bdi></div>}
          {item.paymentEvent.mode === data.refundMode && <button type="button" className="button button-subtle" disabled={busy}
            onClick={() => void save('/events/' + item.paymentEventId + '/refund-requests','POST',{
              idempotencyKey: item.id,amountMinor: item.amountMinor,
            })}>{t(['متابعة الاسترداد','Continue refund'])}</button>}
          <button type="button" className="button button-subtle" disabled={busy} onClick={() => setEditor({
            title: recordRefundLabel,path: '/events/' + item.paymentEventId + '/refunds',fields: [
              { name: 'reference',label: refundReferenceLabel,max: 249,initial: item.providerRefund ?? '' },
            ],transform: ({ reference }) => ({ reference,amountMinor: item.amountMinor,requestId: item.id }),
          })}>{t(recordRefundLabel)}</button>
        </li>)}</ul>
      </section>}
    </>}
  </section>;
}
