'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { Text } from '@erp/i18n';
import { usePreferences } from '@erp/ui';
import { loadDrafts, removeDraft, saveDraft, type Draft } from './drafts';
import { CustomerForm, OperationForm, ProfileForm, VisitForm, form, read,
  type Billable, type Branch, type Customer, type OpenInvoice, type Product, type Profile, type Queue, type Save } from './field-forms';

type Company = { id: string; tenantId: string; name: string };
type Context = { tenants: { id: string; companies: Company[] }[]; selection: { tenantId: string; companyId: string } | null };
type Setup = { company: { name: string; baseCurrency: string; timeZone: string }; actorId: string; profiles: Profile[]; branches: Branch[] };
type Visit = { id: string; assignmentId: string; subject: string; notes: string | null; scheduledAt: string;
  finishedAt: string | null; latitude: string | null; longitude: string | null; status: keyof typeof visitStates };
type Operation = { id: string; assignmentId: string; name: string; kind: keyof typeof kinds; number: string; date: string; amount: string;
  currency: string; orderId: string | null; invoiceId: string | null; orderStatus: string | null; receiptReference: string | null };
type Page<T> = { rows: T[]; total: number; pageSize: number };
type Performance = { operations: { kind: keyof typeof kinds; currency: string; count: number; amount: string }[];
  visits: { status: keyof typeof visitStates; count: number }[] };
type Editor = 'profile' | 'profileEdit' | 'assignment' | 'visit' | 'orders' | 'invoices' | 'collections';

const tabs = {
  customers: ['العملاء', 'Customers'], visits: ['الزيارات', 'Visits'], history: ['السجل', 'History'],
  performance: ['الأداء', 'Performance'], settings: ['الإعدادات', 'Setup'],
} as const;
const visitStates = { scheduled: ['مجدولة', 'Scheduled'], completed: ['مكتملة', 'Completed'], cancelled: ['ملغاة', 'Cancelled'] } satisfies Record<string, Text>;
const kinds = { order: ['طلب بيع', 'Sales order'], invoice: ['فاتورة', 'Invoice'], collection: ['تحصيل', 'Collection'] } satisfies Record<string, Text>;
const emptyPage = { rows: [], total: 0, pageSize: 25 };

class FieldError extends Error {
  constructor(readonly status: number) { super('Field sales request failed'); }
}

async function json<T>(path: string, signal?: AbortSignal, method?: string, body?: object): Promise<T> {
  const response = await fetch('/workspace-api' + path, {
    signal, method, cache: 'no-store', headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) throw new FieldError(response.status);
  return response.json();
}

export function FieldApp({ email }: { email: string }) {
  const { t, preferences, change } = usePreferences();
  const [context, setContext] = useState<Context>();
  const [companyId, setCompanyId] = useState('');
  const [setup, setSetup] = useState<Setup>();
  const [profileId, setProfileId] = useState('');
  const [branchId, setBranchId] = useState('');
  const [tab, setTab] = useState<keyof typeof tabs>('customers');
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [customerId, setCustomerId] = useState('');
  const [products, setProducts] = useState<Product[]>([]);
  const [productSearch, setProductSearch] = useState('');
  const [visits, setVisits] = useState<Page<Visit>>(emptyPage);
  const [history, setHistory] = useState<Page<Operation>>(emptyPage);
  const [performance, setPerformance] = useState<Performance>();
  const [billable, setBillable] = useState<Billable[]>([]);
  const [invoices, setInvoices] = useState<OpenInvoice[]>([]);
  const [orderId, setOrderId] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<Operation>();
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [editor, setEditor] = useState<Editor>();
  const [page, setPage] = useState(1);
  const [version, setVersion] = useState(0);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<number | 'location' | 'storage'>();
  const inFlight = useRef(false);

  const companies = context?.tenants.flatMap((tenant) => tenant.companies.map((company) => ({ ...company, tenantId: tenant.id }))) ?? [];
  const company = companies.find((item) => item.id === companyId) ?? companies[0];
  const base = company ? '/tenants/' + company.tenantId + '/companies/' + company.id + '/representatives' : '';
  const profile = setup?.profiles.find((item) => item.id === profileId) ?? setup?.profiles.find((item) => item.own) ?? setup?.profiles[0];
  const administrator = setup?.branches.find((item) => item.id === branchId && item.admin) ?? setup?.branches.find((item) => item.admin);
  const profileBranch = setup?.branches.find((item) => item.id === profile?.branchId);
  const customer = customers.find((item) => item.id === customerId);
  const queueScope = setup && profile?.own ? base + ':' + setup.actorId + ':' + profile.id : '';
  const date = setup ? new Intl.DateTimeFormat('en-CA', { timeZone: setup.company.timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format() : '';
  const api = useCallback(<T,>(path: string, signal?: AbortSignal) => json<T>(base + path, signal), [base]);
  const fail = useCallback((error: unknown) => setError(error instanceof FieldError ? error.status : 500), []);
  const refresh = () => setVersion((value) => value + 1);
  const cancel = () => setEditor(undefined);

  useEffect(() => {
    const controller = new AbortController();
    void json<Context>('/context', controller.signal).then((item) => {
      setContext(item); setCompanyId(item.selection?.companyId ?? '');
    }).catch((error: unknown) => { if (!controller.signal.aborted) fail(error); });
    if ('serviceWorker' in navigator) void navigator.serviceWorker.register('/worker.js').catch(() => undefined);
    return () => controller.abort();
  }, [fail]);

  useEffect(() => {
    if (!base) return;
    const controller = new AbortController();
    void api<Setup>('/setup', controller.signal).then(setSetup).catch((error: unknown) => {
      if (!controller.signal.aborted) { setSetup(undefined); fail(error); }
    });
    return () => controller.abort();
  }, [api, base, fail, version]);

  useEffect(() => {
    const id = profile?.id;
    if (!id) return;
    const controller = new AbortController();
    const requests = [api<Customer[]>('/profiles/' + id + '/customers', controller.signal).then(setCustomers)];
    if (tab === 'visits') requests.push(api<Page<Visit>>('/profiles/' + id + '/visits?page=' + page, controller.signal).then(setVisits));
    if (tab === 'history') requests.push(api<Page<Operation>>('/profiles/' + id + '/history?page=' + page, controller.signal).then(setHistory));
    void Promise.all(requests).catch((error: unknown) => { if (!controller.signal.aborted) fail(error); });
    return () => controller.abort();
  }, [api, fail, page, profile?.id, tab, version]);

  useEffect(() => {
    if (!customerId || tab !== 'customers') return;
    const controller = new AbortController();
    void api<Product[]>('/customers/' + customerId + '/products?' + new URLSearchParams({ search: productSearch }), controller.signal)
      .then(setProducts).catch((error: unknown) => { if (!controller.signal.aborted) fail(error); });
    return () => controller.abort();
  }, [api, customerId, fail, productSearch, tab]);

  const flush = useCallback(async () => {
    if (!queueScope || inFlight.current || !navigator.onLine) return;
    inFlight.current = true;
    setWorking(true);
    try {
      for (const draft of await loadDrafts(queueScope)) {
        if (draft.rejected) continue;
        try {
          const posted = await json<Operation>(base + draft.path, undefined, 'POST', draft.body);
          await removeDraft(draft);
          setReceipt(posted);
          setVersion((version) => version + 1);
        } catch (error) {
          if (!(error instanceof FieldError) || error.status >= 500 || error.status === 401 || error.status === 429) break;
          await saveDraft({ ...draft, rejected: true });
        }
      }
      setDrafts(await loadDrafts(queueScope));
    } catch { setError('storage'); }
    finally { inFlight.current = false; setWorking(false); }
  }, [base, queueScope]);

  useEffect(() => {
    if (!queueScope) return;
    void loadDrafts(queueScope).then(setDrafts).catch(() => setError('storage'));
    void flush();
    window.addEventListener('online', flush);
    return () => window.removeEventListener('online', flush);
  }, [flush, queueScope]);

  const save: Save = (path, data, method = 'POST', onSuccess) => {
    setWorking(true); setError(undefined);
    void json(base + path, undefined, method, data).then(() => {
      onSuccess?.(); refresh();
    }).catch(fail).finally(() => setWorking(false));
  };

  const enqueue: Queue = (path, data, label, after) => {
    if (!queueScope) return;
    const key = crypto.randomUUID();
    setWorking(true); setError(undefined);
    void saveDraft({ scope: queueScope, key, path, body: { ...data, idempotencyKey: key }, label, savedAt: Date.now() }).then(async () => {
      setDrafts(await loadDrafts(queueScope));
      after();
      await flush();
    }).catch(() => setError('storage')).finally(() => setWorking(false));
  };

  function switchTab(tab: keyof typeof tabs) {
    setTab(tab); setPage(1); cancel(); setError(undefined);
  }

  function chooseCompany(id: string) {
    setCompanyId(id); setSetup(undefined); setProfileId(''); setCustomerId(''); setCustomers([]); setProducts([]);
    setDrafts([]); setReceipt(undefined); setVisits(emptyPage); setHistory(emptyPage); setPerformance(undefined);
    switchTab('customers');
  }

  function chooseProfile(id: string) {
    setProfileId(id); setCustomerId(''); setCustomers([]); setProducts([]); setDrafts([]);
    setReceipt(undefined); setVisits(emptyPage); setHistory(emptyPage); setPerformance(undefined);
    switchTab('customers');
  }

  function chooseCustomer(id: string) {
    if (id !== customerId || productSearch !== '') setProducts([]);
    setCustomerId(id); setProductSearch(''); cancel(); setError(undefined);
  }

  async function changeDraft(draft: Draft, discard: boolean) {
    try {
      if (discard) await removeDraft(draft);
      else await saveDraft({ ...draft, rejected: false });
      setDrafts(await loadDrafts(queueScope));
      if (!discard) await flush();
    } catch { setError('storage'); }
  }

  function finishVisit(visit: Visit, status: 'completed' | 'cancelled', getLocation = false) {
    const post = (position: { latitude: number; longitude: number; accuracy: number } | null) =>
      save('/visits/' + visit.id + '/finish', { status, notes: visit.notes, position }, 'PATCH');
    if (!getLocation) { post(null); return; }
    if (!navigator.geolocation) { setError('location'); return; }
    navigator.geolocation.getCurrentPosition(({ coords }) => post({
      latitude: coords.latitude, longitude: coords.longitude, accuracy: coords.accuracy,
    }), () => setError('location'), { maximumAge: 0, timeout: 12000 });
  }

  function startInvoice(operation: Operation) {
    if (!operation.orderId) return;
    setCustomerId(operation.assignmentId); setOrderId(operation.orderId); setError(undefined);
    void api<Billable[]>('/customers/' + operation.assignmentId + '/orders/' + operation.orderId + '/billable')
      .then((items) => { setBillable(items); if (items.length) setEditor('invoices'); else setError(409); }).catch(fail);
  }

  function startCollection(assignmentId: string) {
    setError(undefined);
    void api<OpenInvoice[]>('/customers/' + assignmentId + '/open-invoices')
      .then((rows) => { setInvoices(rows); if (rows.length) setEditor('collections'); else setError(409); }).catch(fail);
  }

  function report(event: FormEvent<HTMLFormElement>) {
    if (!profile) return;
    const data = form(event);
    setError(undefined);
    void api<Performance>('/profiles/' + profile.id + '/performance?' + new URLSearchParams({ from: read(data, 'from'), to: read(data, 'to') }))
      .then(setPerformance).catch(fail);
  }

  const status = error === 'location' ? t(['تعذر الحصول على الموقع. يمكنك إكمال الزيارة دون موقع.', 'Location is unavailable. You can complete the visit without it.'])
    : error === 'storage' ? t(['تعذر الوصول إلى المسودات المحلية.', 'Local drafts could not be accessed.'])
      : error === 409 ? t(['راجع حالة السجل والكميات المتاحة والسعر الحالي.', 'Check record status, available quantities and current pricing.'])
        : error === 404 ? t(['لا تتوفر صلاحية المبيعات الميدانية في هذا النطاق.', 'Field sales is unavailable in this scope.'])
          : t(['تعذر إكمال طلب المبيعات الميدانية.', 'The field sales request could not be completed.']);
  const dateTime = (value: string) => new Intl.DateTimeFormat(preferences.locale, { timeZone: setup?.company.timeZone,
    dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
  const pager = tab === 'visits' ? visits : tab === 'history' ? history : null;

  return <main className="field-shell enterprise-stack" aria-busy={working}>
    <header className="field-header">
      <h1>{t(['المبيعات الميدانية', 'Field Sales'])}</h1>
      <div className="platform-inline">
        <button className="button button-subtle" type="button" aria-label={t(['تبديل اللغة', 'Switch language'])}
            onClick={() => change({ ...preferences, locale: preferences.locale === 'ar' ? 'en' : 'ar' })}>{preferences.locale === 'ar' ? 'English' : 'العربية'}</button>
        <a href="/account">{t(['الحساب', 'Account'])}</a>
      </div>
    </header>
    <p><bdi>{email}</bdi></p>
    {companies.length > 0 && <label>{t(['الشركة', 'Company'])}<select value={company?.id ?? ''} onChange={(event) => chooseCompany(event.target.value)}>
      {companies.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}
    {setup && setup.profiles.length > 0 && <label>{t(['المندوب', 'Representative'])}<select value={profile?.id ?? ''} onChange={(event) => chooseProfile(event.target.value)}>
      {setup.profiles.map((item) => <option key={item.id} value={item.id}>{item.code} · {item.name}</option>)}</select></label>}
    {error !== undefined && <p className="enterprise-alert" role="alert">{status}</p>}
    {setup && (!profile || !profile.active) && <p>{t(['لا يوجد ملف مندوب نشط.', 'No active representative profile is available.'])}</p>}
    {setup && <nav className="enterprise-tabs" aria-label={t(['أقسام المبيعات الميدانية', 'Field sales sections'])}>
      {(Object.keys(tabs) as (keyof typeof tabs)[]).filter((item) => item !== 'settings' || administrator)
        .map((item) => <button key={item} type="button" className="button button-subtle" aria-pressed={tab === item} disabled={working}
          onClick={() => switchTab(item)}>{t(tabs[item])}</button>)}
    </nav>}
    {tab === 'settings' && administrator && setup && <section className="enterprise-stack" aria-label={t(['الإعدادات', 'Setup'])}>
      <label>{t(['الفرع', 'Branch'])}<select value={administrator.id} onChange={(event) => { setBranchId(event.target.value); cancel(); }}>
        {setup.branches.filter((item) => item.admin).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <div className="platform-inline">
        <button className="button button-solid" type="button" disabled={working} onClick={() => setEditor('profile')}>{t(['إضافة مندوب', 'Add representative'])}</button>
        {profile && profileBranch?.admin && <>
          <button className="button button-subtle" type="button" disabled={working} onClick={() => setEditor('profileEdit')}>{t(['تعديل الملف', 'Edit profile'])}</button>
          <button className="button button-subtle" type="button" disabled={working} onClick={() => setEditor('assignment')}>{t(['تعيين عميل', 'Assign customer'])}</button>
        </>}
      </div>
      {(editor === 'profile' || editor === 'profileEdit') && <ProfileForm key={editor}
        profile={editor === 'profileEdit' ? profile : undefined} branch={editor === 'profileEdit' && profileBranch ? profileBranch : administrator}
        request={api} save={save} cancel={cancel} busy={working} />}
      {editor === 'assignment' && profile && profileBranch?.admin && <CustomerForm profile={profile} branch={profileBranch} request={api}
        save={save} cancel={cancel} busy={working} />}
      {profile && profileBranch?.admin && <ul>{customers.map((item) => <li key={item.id}>{item.name} · {t(item.active ? ['نشط', 'Active'] : ['غير نشط', 'Inactive'])}
        <button type="button" className="enterprise-row-link" disabled={working} onClick={() => save('/profiles/' + profile.id + '/customers',
          { contactId: item.contactId, priceListId: item.priceListId, active: !item.active })}>{t(item.active ? ['إيقاف', 'Deactivate'] : ['تفعيل', 'Activate'])}</button>
      </li>)}</ul>}
    </section>}
    {tab === 'customers' && profile?.active && <section className="enterprise-stack" aria-label={t(['العملاء المعيّنون', 'Assigned customers'])}>
      <h2>{t(['العملاء المعيّنون', 'Assigned customers'])}</h2>
      <ul>{customers.filter((item) => item.active).map((item) => <li key={item.id}><button type="button" className="enterprise-row-link"
        onClick={() => chooseCustomer(item.id)}>{item.code} · {item.name}</button></li>)}</ul>
      {customer?.active && <div className="field-card enterprise-stack">
        <h3>{customer.name}</h3>
        {customer.phone && <p><a href={'tel:' + customer.phone}>{customer.phone}</a></p>}
        {customer.email && <p><a href={'mailto:' + customer.email}>{customer.email}</a></p>}
        <div className="platform-inline">
          {profileBranch?.visit && <button className="button button-subtle" type="button" onClick={() => setEditor('visit')}>{t(['جدولة زيارة', 'Schedule visit'])}</button>}
          {profile.own && profileBranch?.order && <button className="button button-solid" type="button" disabled={products.length === 0}
            onClick={() => setEditor('orders')}>{t(['طلب جديد', 'New order'])}</button>}
          {profile.own && profileBranch?.collect && profile.cashAccountId && <button className="button button-subtle" type="button"
            onClick={() => startCollection(customer.id)}>{t(['تحصيل جديد', 'New collection'])}</button>}
        </div>
        <form className="platform-inline" onSubmit={(event) => setProductSearch(read(form(event), 'search'))}>
          <label>{t(['بحث في الأسعار والمخزون', 'Find prices and stock'])}<input name="search" maxLength={120} type="search" /></label>
          <button className="button button-subtle">{t(['بحث', 'Search'])}</button>
        </form>
        {products.length > 0 && <ul>{products.map((item) => <li key={item.id}>{item.sku} · {item.name}
          {' · '}<bdi>{item.price} {setup?.company.baseCurrency}</bdi>
          {item.available !== null && <> · {t(['متاح', 'Available'])} <bdi>{item.available}</bdi></>}
        </li>)}</ul>}
      </div>}
    </section>}
    {editor === 'visit' && customer && <VisitForm customer={customer} save={save} cancel={cancel} busy={working} />}
    {profile?.own && customer && setup && (editor === 'orders' || editor === 'invoices' || editor === 'collections') &&
      <OperationForm key={editor + customer.id + (orderId ?? '')} kind={editor} customer={customer} orderId={orderId} products={products}
        billable={billable} invoices={invoices} date={date} currency={setup.company.baseCurrency} queue={enqueue} cancel={cancel} busy={working} />}
    {tab === 'visits' && <section className="enterprise-stack" aria-label={t(['الزيارات', 'Visits'])}>
      {visits.rows.map((visit) => <article key={visit.id} className="field-card enterprise-stack">
        <h3>{visit.subject}</h3><p>{customers.find((item) => item.id === visit.assignmentId)?.name} · {dateTime(visit.scheduledAt)}</p>
        <p>{t(visitStates[visit.status])}</p>{visit.notes && <p>{visit.notes}</p>}
        {visit.latitude && visit.longitude && <p><bdi>{visit.latitude}, {visit.longitude}</bdi></p>}
        {visit.status === 'scheduled' && profileBranch?.visit && <div className="platform-inline">
          <button className="button button-solid" type="button" disabled={working} onClick={() => finishVisit(visit, 'completed')}>{t(['إكمال الزيارة', 'Complete visit'])}</button>
          {profileBranch.location && profile?.own && <button className="button button-subtle" type="button" disabled={working}
            onClick={() => finishVisit(visit, 'completed', true)}>{t(['الإكمال مع الموقع', 'Complete with location'])}</button>}
          <button className="button button-subtle" type="button" disabled={working} onClick={() => finishVisit(visit, 'cancelled')}>{t(['إلغاء الزيارة', 'Cancel visit'])}</button>
        </div>}
      </article>)}
    </section>}
    {tab === 'history' && <section className="enterprise-stack" aria-label={t(['سجل المندوب', 'Representative history'])}>
      {history.rows.map((item) => <article key={item.id} className="field-card enterprise-stack">
        <h3>{t(kinds[item.kind])} · <bdi>{item.number}</bdi></h3>
        <p>{item.name} · <bdi>{item.date.slice(0, 10)} · {item.amount} {item.currency}</bdi></p>
        {item.orderStatus && <p>{t(['حالة الطلب', 'Order status'])} · <bdi>{item.orderStatus}</bdi></p>}
        <div className="platform-inline">
          <button className="button button-subtle" type="button" onClick={() => setReceipt(item)}>{t(['عرض المستند', 'View record'])}</button>
          {profile?.own && profile.invoiceJournalId && profileBranch?.invoice && item.kind === 'order' && item.orderStatus === 'approved' &&
            <button className="button button-solid" type="button" onClick={() => startInvoice(item)}>{t(['ترحيل فاتورة', 'Post invoice'])}</button>}
        </div>
      </article>)}
    </section>}
    {pager && pager.total > pager.pageSize && <div className="platform-inline">
      <button className="button button-subtle" type="button" disabled={page === 1} onClick={() => setPage(page - 1)}>{t(['السابق', 'Previous'])}</button>
      <button className="button button-subtle" type="button" disabled={page * pager.pageSize >= pager.total} onClick={() => setPage(page + 1)}>{t(['التالي', 'Next'])}</button>
    </div>}
    {tab === 'performance' && profile && <section className="enterprise-stack" aria-label={t(['الأداء', 'Performance'])}>
      <form className="enterprise-fields" onSubmit={report}>
        <label>{t(['من تاريخ', 'From date'])}<input name="from" type="date" required defaultValue={date.slice(0,7) + '-01'} /></label>
        <label>{t(['إلى تاريخ', 'To date'])}<input name="to" type="date" required defaultValue={date} /></label>
        <button className="button button-solid">{t(['عرض الأداء', 'Run performance report'])}</button>
      </form>
      {performance && <ul>{performance.operations.map((item) => <li key={item.kind + item.currency}>{t(kinds[item.kind])}
        {' · '}<bdi>{item.count} · {item.amount} {item.currency}</bdi></li>)}
      {performance.visits.map((item) => <li key={item.status}>{t(['زيارات', 'Visits'])} · {t(visitStates[item.status])} · <bdi>{item.count}</bdi></li>)}</ul>}
    </section>}
    {drafts.length > 0 && <section className="field-card enterprise-stack" aria-label={t(['المسودات المحلية', 'Local drafts'])}>
      <h3>{t(['المسودات المحلية', 'Local drafts'])}</h3>
      <ul>{drafts.map((draft) => <li key={draft.key}>{draft.label} · {t(draft.rejected ? ['تحتاج مراجعة', 'Needs review'] : ['بانتظار المزامنة', 'Waiting to sync'])}
        <button className="enterprise-row-link" type="button" disabled={working} onClick={() => void changeDraft(draft, false)}>{t(['إعادة المحاولة', 'Retry'])}</button>
        {draft.rejected && <button className="enterprise-row-link" type="button" disabled={working} onClick={() => {
          if (window.confirm(t(['حذف المسودة المرفوضة؟', 'Discard the rejected draft?']))) void changeDraft(draft, true);
        }}>{t(['حذف المسودة', 'Discard draft'])}</button>}
      </li>)}</ul>
    </section>}
    {receipt && <section className="field-card enterprise-stack" data-field-receipt aria-label={t(['المستند المرحل', 'Posted record'])}>
      <h3>{t(receipt.kind === 'collection' ? ['إيصال تحصيل', 'Collection receipt'] : kinds[receipt.kind])} · <bdi>{receipt.number}</bdi></h3>
      <p>{receipt.name} · <bdi>{receipt.date.slice(0,10)} · {receipt.amount} {receipt.currency}</bdi></p>
      {receipt.receiptReference && <p>{receipt.receiptReference}</p>}
      <div className="platform-inline">
        <button className="button button-subtle" type="button" onClick={() => window.print()}>{t(['طباعة', 'Print'])}</button>
        <button className="button button-subtle" type="button" onClick={() => setReceipt(undefined)}>{t(['إغلاق', 'Close'])}</button>
      </div>
    </section>}
  </main>;
}
