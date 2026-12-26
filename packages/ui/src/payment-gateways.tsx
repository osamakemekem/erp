'use client';

import { useCallback, useEffect, useState } from 'react';
import type { Text } from '@erp/i18n';
import { usePreferences } from './index';
import { EnterpriseActionForm, type FormAction, type FormField, type FormOption } from './enterprise-action-form';

const providerNames = { stripe: 'Stripe', paymob: 'Paymob' } as const;
const modeNames = { test: ['اختبار','Test'], live: ['فعلي','Live'] } satisfies Record<string,Text>;
const states = { creating: ['جارٍ الإنشاء','Creating'], open: ['بانتظار الدفع','Awaiting payment'], paid: ['مدفوع','Paid'],
  review: ['قيد المراجعة','Needs review'], expired: ['منتهي الصلاحية','Expired'], rejected: ['مرفوض','Rejected'],
  submitting: ['جارٍ الإرسال','Submitting'], succeeded: ['ناجح','Succeeded'], failed: ['فشل','Failed'], pending: ['قيد الانتظار','Pending'] } satisfies Record<string,Text>;
const decisions = { matched: ['تمت المطابقة','Matched'], unmatched: ['غير مطابق','Unmatched'], ignored: ['لا تغيير','No change'],
  amountMismatch: ['المبلغ غير مطابق','Amount mismatch'], duplicatePayment: ['دفعة مكررة','Duplicate payment'] } satisfies Record<string,Text>;

type Connection = FormOption & { provider: keyof typeof providerNames; mode: keyof typeof modeNames; active: boolean; version: number };
type Setup = { connections: Connection[]; accounts: FormOption[]; methods: FormOption[]; journals: FormOption[];
  post: boolean; reverse: boolean; admin: boolean; liveEnabled: boolean; publicApiOrigin: string | null };
type Refund = { id: string; amountMinor: number; status: keyof typeof states; settlementId: string | null; providerRefund: string | null };
type Payment = { id: string; invoiceNumber: string; amountMinor: number; currency: string; fractionDigits: number;
  status: keyof typeof states; providerOrder: string | null; providerTransaction: string | null; settlementId: string | null;
  connection: Pick<Connection,'name' | 'provider' | 'mode'> };
type Detail = Payment & { refunds: Refund[]; url: string | null };
type Event = { id: string; providerEvent: string; providerState: keyof typeof states; decision: keyof typeof decisions; createdAt: string };
type Page<Row> = { rows: Row[]; total: number; pageSize: number };

const label = { connections: ['الاتصالات','Connections'], requests: ['طلبات الدفع','Payment requests'], amount: ['المبلغ','Amount'],
  status: ['الحالة','Status'], invoice: ['الفاتورة','Invoice'], date: ['التاريخ','Date'], name: ['الاسم','Name'], code: ['الرمز','Code'],
  account: ['حساب المقاصة','Clearing account'], method: ['طريقة الدفع','Payment method'], journal: ['دفتر اليومية','Journal'],
  mode: ['الوضع','Mode'], refunds: ['المبالغ المستردة','Refunds'], reference: ['مرجع المزود','Provider reference'],
  webhook: ['رابط إشعارات الدفع','Webhook URL'], events: ['أحداث المزود','Provider events'], active: ['نشط','Active'],
  inactive: ['غير نشط','Inactive'], posted: ['تم الترحيل','Posted'] } satisfies Record<string,Text>;

function select(name: string, title: Text, choices: FormOption[]): FormField {
  return { name,label: title,kind: 'select',choices };
}

function credentialFields(provider: Connection['provider']): FormField[] {
  const fields: FormField[] = [
    { name: 'secretKey',label: ['المفتاح السري','Secret key'],kind: 'password',min: 12,max: 256 },
    { name: 'webhookSecret',label: ['سر توقيع الإشعارات','Webhook signing secret'],kind: 'password',min: 12,max: 256 },
  ];
  return provider === 'stripe' ? fields : [...fields,
    { name: 'publicKey',label: ['المفتاح العام','Public key'],max: 256 },
    { name: 'apiKey',label: ['مفتاح واجهة المزود','Provider API key'],kind: 'password',min: 16,max: 512 },
    { name: 'integrationId',label: ['معرف التكامل','Integration ID'],kind: 'number',min: 1 },
    { name: 'ownerId',label: ['معرف مالك الحساب','Merchant owner ID'],kind: 'number',min: 1 },
  ];
}

function formatAmount(payment: Payment, amount = payment.amountMinor) {
  return (amount / 10 ** payment.fractionDigits).toFixed(payment.fractionDigits) + ' ' + payment.currency;
}

export function PaymentGatewayWorkspace({ companyPath,timeZone }: { companyPath: string; timeZone: string }) {
  const { t } = usePreferences();
  const base = '/workspace-api' + companyPath + '/payment-gateways';
  const [setup,setSetup] = useState<Setup>();
  const [requests,setRequests] = useState<Page<Payment>>();
  const [detail,setDetail] = useState<Detail>();
  const [view,setView] = useState<'requests' | 'connections'>('requests');
  const [page,setPage] = useState(1);
  const [fromRegister,setFromRegister] = useState<{ invoice: string; connection: string; number: string }>();
  const [eventLog,setEventLog] = useState<{ connection: Connection; page: number; result: Page<Event> }>();
  const [editor,setEditor] = useState<FormAction>();
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState(false);
  const day = new Intl.DateTimeFormat('sv-SE',{ timeZone,year: 'numeric',month: '2-digit',day: '2-digit' }).format(new Date());
  const call = useCallback(async <T,>(path: string, command?: { method: 'POST' | 'PATCH'; body: object }): Promise<T> => {
    const response = await fetch(base + path,{ credentials: 'same-origin', cache: 'no-store',
      ...(command && { method: command.method,headers: { 'Content-Type': 'application/json' },body: JSON.stringify(command.body) }) });
    if (!response.ok) throw new Error('Payment gateway request failed');
    return response.json() as Promise<T>;
  },[base]);
  const reload = useCallback(async () => {
    const query = new URLSearchParams({ page: String(page),...(fromRegister && { invoiceId: fromRegister.invoice }) });
    const [nextSetup,nextRequests] = await Promise.all([call<Setup>('/setup'),call<Page<Payment>>('/requests?' + query)]);
    setSetup(nextSetup);
    setRequests(nextRequests);
  },[call,page,fromRegister]);
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const invoice = query.get('gatewayInvoice');
    const connection = query.get('gatewayConnection');
    const number = query.get('invoiceNumber');
    if (invoice && connection && number) setFromRegister({ invoice,connection,number });
  },[]);
  useEffect(() => { void reload().catch(() => setError(true)); },[reload]);

  const loadDetail = (id: string) => { setError(false); void call<Detail>('/requests/' + id).then(setDetail).catch(() => setError(true)); };
  const loadEvents = (connection: Connection,index: number) => {
    setError(false);
    void call<Page<Event>>('/connections/' + connection.id + '/events?page=' + index)
      .then((result) => setEventLog({ connection,page: index,result })).catch(() => setError(true));
  };
  async function save(path: string,method: 'POST' | 'PATCH',body: object) {
    setBusy(true);
    setError(false);
    try {
      const result = await call<Partial<Detail>>(path,{ method,body });
      if (path === '/requests' && result.id) await call<Detail>('/requests/' + result.id).then(setDetail);
      else if (detail && path.startsWith('/requests/' + detail.id)) await call<Detail>('/requests/' + detail.id).then(setDetail);
      setEditor(undefined);
      await reload();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  function editConnection(provider: Connection['provider'],current?: Connection) {
    if (!setup) return;
    const mode = current ? [] : [select('mode',label.mode,
      (setup.liveEnabled ? ['test','live'] as const : ['test'] as const).map((id) => ({ id,name: t(modeNames[id]) })))];
    const fields = credentialFields(provider);
    setEditor({ title: current ? ['تدوير بيانات الاعتماد','Rotate credentials'] : ['ربط مزود الدفع','Connect payment provider'],
      path: current ? '/connections/' + current.id : '/connections',method: current ? 'PATCH' : 'POST',
      fields: [...(current ? [] : [{ name: 'code',label: label.code,max: 24 },{ name: 'name',label: label.name,max: 120 },
        select('accountId',label.account,setup.accounts),select('methodId',label.method,setup.methods),select('journalId',label.journal,setup.journals),...mode]),...fields],
      transform: (body) => {
        const values = { ...body };
        const credentials = { provider,mode: current?.mode ?? values.mode,...Object.fromEntries(fields.map(({ name }) => [name,values[name]])) };
        for (const field of fields) delete values[field.name];
        delete values.mode;
        return current ? { credentials,version: current.version,active: current.active } : { ...values,credentials };
      },
    });
  }

  async function newRequest(connection: Connection) {
    setError(false);
    try {
      let invoiceOptions: FormOption[];
      if (fromRegister) invoiceOptions = [{ id: fromRegister.invoice,name: fromRegister.number }];
      else {
        const response = await fetch('/workspace-api' + companyPath + '/treasury/open?kind=collection&date=' + day,{ cache: 'no-store' });
        if (!response.ok) throw new Error('Invoice list unavailable');
        const invoices = await response.json() as Page<{ id: string; number: string; contactName: string; balance: string }>;
        invoiceOptions = invoices.rows.filter(({ balance }) => Number(balance) > 0)
          .map(({ id,number,contactName,balance }) => ({ id,code: number,name: contactName + ' · ' + balance }));
      }
      const contact: FormField[] = connection.provider === 'paymob' ? [
        { name: 'firstName',label: ['الاسم الأول','First name'],max: 60 },{ name: 'lastName',label: ['اسم العائلة','Last name'],max: 60 },
        { name: 'email',label: ['البريد الإلكتروني','Email'],kind: 'email',max: 254 },
        { name: 'phone',label: ['رقم الهاتف الدولي','International phone number'],max: 16 },
      ] : [];
      setEditor({ title: ['إنشاء رابط دفع','Create payment link'],path: '/requests',requestKey: true,
        fields: [{ ...select('invoiceId',label.invoice,invoiceOptions),initial: fromRegister?.invoice },...contact],
        transform: ({ invoiceId,idempotencyKey,...customer }) => ({ invoiceId,idempotencyKey,connectionId: connection.id,
          ...(contact.length ? { customer } : {}) }),
      });
    } catch {
      setError(true);
    }
  }

  const openPosting = (path: string) => setEditor({ title: ['مطابقة وترحيل','Reconcile and post'],path,
    fields: [{ name: 'date',label: label.date,kind: 'date',initial: day }] });

  return <div className="enterprise-stack">
    <nav className="platform-inline" aria-label={t(['طرق عرض الدفع','Payment gateway views'])}>
      {(['requests','connections'] as const).map((item) => <button type="button" key={item} aria-pressed={item === view}
        className="button button-subtle" onClick={() => { setView(item);setEditor(undefined); }}>{t(label[item])}</button>)}
    </nav>
    {error && <p role="alert">{t(['تعذر تنفيذ طلب بوابة الدفع.','The payment gateway action could not be completed.'])}</p>}
    {setup && !setup.publicApiOrigin && <p role="status">{t(['إنشاء روابط الدفع يتطلب عنوان HTTPS عاماً لواجهة النظام.',
      'Creating payment links requires a public HTTPS API origin.'])}</p>}
    {view === 'connections' && setup && <>
      {setup.admin && <div className="platform-inline">{(['stripe','paymob'] as const).map((provider) =>
        <button className="button button-solid" type="button" key={provider} onClick={() => editConnection(provider)}>
          {t(['ربط','Connect'])} {providerNames[provider]}</button>)}</div>}
      {setup.connections.map((connection) => <section className="enterprise-stack" key={connection.id}>
        <h3>{connection.name} · {providerNames[connection.provider]}</h3>
        <p>{t(modeNames[connection.mode])} · {t(connection.active ? label.active : label.inactive)}</p>
        {setup.publicApiOrigin && <label>{t(label.webhook)}<input readOnly value={setup.publicApiOrigin + '/api/v1/payment-webhooks/' + connection.id} /></label>}
        <div className="platform-inline">
          <button type="button" className="button button-subtle" onClick={() => loadEvents(connection,1)}>{t(label.events)}</button>
          {setup.admin && <><button type="button" className="button button-subtle" onClick={() => editConnection(connection.provider,connection)}>
            {t(['تدوير بيانات الاعتماد','Rotate credentials'])}</button>
          <button type="button" className="button button-subtle" disabled={busy} onClick={() => void save('/connections/' + connection.id,'PATCH',{
            version: connection.version,active: !connection.active })}>{t(connection.active ? ['إيقاف','Deactivate'] : ['تنشيط','Activate'])}</button></>}
        </div>
      </section>)}
      {eventLog && <><h3>{eventLog.connection.name} · {t(label.events)}</h3>
        <table className="enterprise-table" aria-label={t(label.events)}><thead><tr>
          <th>{t(label.date)}</th><th>{t(label.reference)}</th><th>{t(label.status)}</th></tr></thead>
          <tbody>{eventLog.result.rows.map((event) => <tr key={event.id}><td>{event.createdAt.slice(0,10)}</td>
            <td>{event.providerEvent}</td><td>{t(states[event.providerState])} · {t(decisions[event.decision])}</td></tr>)}</tbody>
        </table>
        <div className="platform-inline"><button type="button" disabled={eventLog.page <= 1} onClick={() => loadEvents(eventLog.connection,eventLog.page - 1)}>{t(['السابق','Previous'])}</button>
          <button type="button" disabled={eventLog.page * eventLog.result.pageSize >= eventLog.result.total}
            onClick={() => loadEvents(eventLog.connection,eventLog.page + 1)}>{t(['التالي','Next'])}</button></div></>}
    </>}
    {view === 'requests' && setup && requests && <>
      {fromRegister && <div className="platform-inline"><strong>{t(label.invoice)} {fromRegister.number}</strong>
        <a href="/#payment-gateways">{t(['عرض كل الطلبات','Show all requests'])}</a></div>}
      {setup.post && setup.publicApiOrigin && <div className="platform-inline">{setup.connections.filter((connection) => connection.active &&
        (!fromRegister || connection.id === fromRegister.connection))
        .map((connection) => <button type="button" className="button button-solid" key={connection.id} onClick={() => void newRequest(connection)}>
          {t(['رابط دفع','Payment link'])} · {connection.name}</button>)}</div>}
      <table className="enterprise-table" aria-label={t(label.requests)}><thead><tr><th>{t(label.invoice)}</th>
        <th>{t(label.amount)}</th><th>{t(label.status)}</th></tr></thead>
        <tbody>{requests.rows.map((payment) => <tr key={payment.id}><td><button type="button" className="button button-subtle" onClick={() => loadDetail(payment.id)}>
          {payment.invoiceNumber}</button></td><td>{formatAmount(payment)}</td><td>{t(states[payment.status])}</td></tr>)}</tbody>
      </table>
      <div className="platform-inline"><button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>{t(['السابق','Previous'])}</button>
        <button type="button" disabled={page * requests.pageSize >= requests.total} onClick={() => setPage(page + 1)}>{t(['التالي','Next'])}</button></div>
      {detail && <section className="enterprise-stack">
        <h3>{detail.invoiceNumber} · {detail.connection.name}</h3>
        <p>{formatAmount(detail)} · {t(states[detail.status])}{detail.settlementId && ' · ' + t(label.posted)}</p>
        {detail.providerTransaction && <p>{t(label.reference)} {detail.providerTransaction}</p>}
        {detail.url && <><label>{t(['رابط الدفع','Payment link'])}<input type="url" readOnly value={detail.url} /></label>
          <a href={detail.url} target="_blank" rel="noreferrer">{t(['فتح صفحة الدفع','Open hosted checkout'])}</a></>}
        <div className="platform-inline">
          {setup.post && detail.providerOrder && <button type="button" className="button button-subtle" disabled={busy}
            onClick={() => void save('/requests/' + detail.id + '/refresh','POST',{})}>{t(['تحديث حالة المزود','Refresh provider status'])}</button>}
          {setup.post && detail.status === 'paid' && detail.connection.mode === 'live' && !detail.settlementId &&
            <button type="button" className="button button-solid" onClick={() => openPosting('/requests/' + detail.id + '/reconcile')}>
              {t(['مطابقة وترحيل','Reconcile and post'])}</button>}
          {setup.reverse && detail.status === 'paid' && (detail.connection.mode === 'test' || detail.settlementId) &&
            <button type="button" className="button button-subtle" onClick={() => setEditor({ title: ['طلب استرداد','Request refund'],
              path: '/requests/' + detail.id + '/refunds',requestKey: true,fields: [{ name: 'amount',label: label.amount,kind: 'money' }] })}>
              {t(['طلب استرداد','Request refund'])}</button>}
        </div>
        {!!detail.refunds.length && <table className="enterprise-table" aria-label={t(label.refunds)}>
          <thead><tr><th>{t(label.reference)}</th><th>{t(label.amount)}</th><th>{t(label.status)}</th><th>{t(['الإجراءات','Actions'])}</th></tr></thead>
          <tbody>{detail.refunds.map((refund) => {
            const path = '/requests/' + detail.id + '/refunds/' + refund.id;
            return <tr key={refund.id}><td>{refund.providerRefund ?? '—'}</td><td>{formatAmount(detail,refund.amountMinor)}</td>
              <td>{t(states[refund.status])}{refund.settlementId && ' · ' + t(label.posted)}</td>
              <td>{setup.reverse && refund.status === 'pending' && <button type="button" disabled={busy} onClick={() => void save(path + '/refresh','POST',{})}>{t(['تحديث','Refresh'])}</button>}
                {setup.reverse && setup.post && detail.connection.mode === 'live' && refund.status === 'succeeded' && !refund.settlementId &&
                  <button type="button" onClick={() => openPosting(path + '/reconcile')}>{t(['مطابقة وترحيل','Reconcile and post'])}</button>}</td></tr>;
          })}</tbody>
        </table>}
      </section>}
    </>}
    {editor && <EnterpriseActionForm key={editor.path + editor.title[1]} editor={editor} save={(...args) => void save(...args)}
      cancel={() => setEditor(undefined)} busy={busy} />}
  </div>;
}
