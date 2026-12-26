'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { Text } from '@erp/i18n';
import { usePreferences } from './index';

type Tenant = {
  id: string; name: string; platformStatus: 'active' | 'suspended'; planId: string | null;
  usage: { companies: number; branches: number; members: number };
  entitlements: { featureCode: string; enabled: boolean }[];
};
type Feature = { code: string; name: string; nameArabic: string | null; active: boolean };
type Plan = Feature & { id: string; companyLimit: number; branchLimit: number; memberLimit: number };
type CaseStatus = 'open' | 'in_progress' | 'resolved' | 'closed';
type SupportCase = { id: string; tenantId: string; title: string; notes: string; status: CaseStatus; createdAt: string;
  customerMessage: string | null; customerCompanyId: string | null };
type PlatformData = {
  tenants: Tenant[]; active: number; suspended: number; filtered: number; page: number; pageSize: number;
  plans: Plan[]; features: Feature[]; tickets: SupportCase[]; onboardingEnabled: boolean;
  events: { id: string; action: string; subject: string; actorId: string; createdAt: string }[];
};
type Health = { status: string; checks: { postgres: string; redis: string } };
type Tab = 'tenants' | 'plans' | 'features' | 'support' | 'system';

const tabs: Record<Tab, Text> = {
  tenants: ['المؤسسات', 'Organizations'], plans: ['الخطط', 'Plans'], features: ['الخصائص', 'Features'],
  support: ['الدعم', 'Support'], system: ['حالة النظام والسجل', 'System and audit'],
};
const statusNames: Record<CaseStatus, Text> = {
  open: ['مفتوحة', 'Open'], in_progress: ['قيد المعالجة', 'In progress'], resolved: ['محلولة', 'Resolved'], closed: ['مغلقة', 'Closed'],
};
const nextStatus: Record<CaseStatus, readonly CaseStatus[]> = {
  open: ['in_progress', 'closed'], in_progress: ['resolved', 'closed'], resolved: ['open', 'closed'], closed: [],
};
const auditTitles: Record<string, Text> = {
  'tenant.status': ['تعديل حالة المؤسسة', 'Organization status changed'],
  'tenant.plan': ['تعيين خطة المؤسسة', 'Organization plan changed'],
  'onboarding.updated': ['تعديل إتاحة إنشاء المؤسسات', 'Onboarding setting changed'],
  'plan.saved': ['حفظ خطة', 'Plan saved'],
  'feature.saved': ['حفظ خاصية', 'Feature saved'],
  'tenant.entitlement': ['تعديل إتاحة خاصية', 'Feature access changed'],
  'support.opened': ['فتح طلب دعم', 'Support case opened'],
  'support.status': ['تعديل حالة طلب دعم', 'Support status changed'],
};
const input = (form: FormData, name: string) => String(form.get(name) ?? '').trim();

export function PlatformWorkspace() {
  const { preferences, t } = usePreferences();
  const [section, setSection] = useState<Tab>('tenants');
  const [data, setData] = useState<PlatformData>();
  const [health, setHealth] = useState<Health>();
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState({ q: '', page: 1 });
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<'saved' | 'error' | 'conflict' | 'session'>();
  const [selectedTenant, setSelectedTenant] = useState('');
  const [editingPlan, setEditingPlan] = useState<Plan>();
  const [editingFeature, setEditingFeature] = useState<Feature>();
  const locale = preferences.locale;
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });
  const number = new Intl.NumberFormat(locale);
  const title = (item: Feature) => (locale === 'ar' ? item.nameArabic : null) ?? item.name;

  const load = useCallback(async (signal?: AbortSignal) => {
    const info = await fetch('/platform-api?q=' + encodeURIComponent(filters.q) + '&page=' + filters.page, { cache: 'no-store', signal });
    if (!info.ok) {
      if (!signal?.aborted) setNotice(info.status === 401 ? 'session' : 'error');
      return;
    }
    setData(await info.json());
  }, [filters]);
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal).catch(() => { if (!controller.signal.aborted) setNotice('error'); });
    return () => controller.abort();
  }, [load]);
  useEffect(() => {
    const change = () => {
      const value = location.hash.slice(1);
      if (Object.hasOwn(tabs, value)) setSection(value as Tab);
      else if (!value || value === 'main') setSection('tenants');
    };
    change();
    window.addEventListener('hashchange', change);
    return () => window.removeEventListener('hashchange', change);
  }, []);

  const readHealth = useCallback(async (signal?: AbortSignal) => {
    const response = await fetch('/platform-api/health', { cache: 'no-store', signal });
    if (!response.ok) throw new Error('Health request failed');
    setHealth(await response.json());
  }, []);
  useEffect(() => {
    if (section !== 'system') return;
    const controller = new AbortController();
    void readHealth(controller.signal).catch(() => { if (!controller.signal.aborted) setNotice('error'); });
    return () => controller.abort();
  }, [readHealth, section]);

  async function save(path: string, method: 'POST' | 'PATCH', payload: object) {
    setPending(true);
    setNotice(undefined);
    try {
      const result = await fetch('/platform-api' + path, {
        method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
      });
      if (!result.ok) {
        setNotice(result.status === 401 ? 'session' : result.status === 409 ? 'conflict' : 'error');
        return false;
      }
      await load();
      setNotice('saved');
      return true;
    } catch {
      setNotice('error');
      return false;
    } finally {
      setPending(false);
    }
  }

  function submitCatalog(event: FormEvent<HTMLFormElement>, kind: 'plans' | 'features') {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const nameArabic = input(values, 'nameArabic');
    const fields = { name: input(values, 'name'), ...(nameArabic ? { nameArabic } : {}),
      code: input(values, 'code'), active: values.has('active') };
    const limits = kind === 'plans' ? { companyLimit: Number(values.get('companyLimit')),
      branchLimit: Number(values.get('branchLimit')), memberLimit: Number(values.get('memberLimit')) } : {};
    void save('/' + kind, 'POST', { ...fields, ...limits }).then((ok) => {
      if (ok) {
        if (kind === 'plans') setEditingPlan(undefined);
        else setEditingFeature(undefined);
      }
    });
  }

  const current = data?.tenants.find(({ id }) => id === selectedTenant);
  const messages: Record<NonNullable<typeof notice>, Text> = {
    saved: ['تم الحفظ.', 'Saved.'], error: ['تعذر إكمال طلب المنصة.', 'The platform request could not be completed.'],
    conflict: ['تغيرت الحالة. أعد التحميل وحاول مرة أخرى.', 'The state changed. Reload and try again.'],
    session: ['انتهت جلسة الدخول.', 'Your sign-in session has expired.'],
  };

  return <div className="enterprise">
    {notice && <div className="enterprise-alert" role={notice === 'saved' ? 'status' : 'alert'}>{t(messages[notice])}
      {notice === 'session' && <a href="/">{t(['استئناف الجلسة', 'Resume session'])}</a>}
    </div>}
    {!data ? !notice && <p role="status">{t(['جارٍ تحميل بيانات المنصة…', 'Loading platform data…'])}</p> :
      <section className="enterprise-panel">
        <nav className="enterprise-tabs" aria-label={t(['أقسام المنصة', 'Platform sections'])}>
          {(Object.entries(tabs) as [Tab, Text][]).map(([key, label]) => <a key={key} href={'#' + key} aria-current={section === key ? 'location' : undefined}>{t(label)}</a>)}
        </nav>
        <div className="enterprise-panel-body enterprise-stack" aria-busy={pending}>
          <h2 className="platform-section-heading">{t(tabs[section])}</h2>
          {section === 'tenants' && <>
            <div className="enterprise-actions">
              <p>{t(['نشطة', 'Active'])} <strong>{number.format(data.active)}</strong> · {t(['موقوفة', 'Suspended'])} <strong>{number.format(data.suspended)}</strong></p>
              <form className="platform-inline" onSubmit={(event) => { event.preventDefault(); setFilters({ q: query.trim(), page: 1 }); }}>
                <label>{t(['بحث المؤسسات', 'Find organizations'])}<input type="search" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
                <button type="submit" className="button button-subtle">{t(['بحث', 'Search'])}</button>
              </form>
            </div>
            <div className="enterprise-table-wrap"><table className="enterprise-table">
              <thead><tr><th scope="col">{t(['المؤسسة', 'Organization'])}</th><th scope="col">{t(['الحالة', 'Status'])}</th>
                <th scope="col">{t(['الشركات', 'Companies'])}</th><th scope="col">{t(['الفروع', 'Branches'])}</th>
                <th scope="col">{t(['الأعضاء', 'Members'])}</th><th scope="col">{t(['الخطة', 'Plan'])}</th></tr></thead>
              <tbody>{data.tenants.map((tenant) => <tr key={tenant.id} data-current={selectedTenant === tenant.id}>
                <td><button className="enterprise-row-link" type="button" onClick={() => setSelectedTenant(tenant.id)}>{tenant.name}</button></td>
                <td>{t(tenant.platformStatus === 'active' ? ['نشطة', 'Active'] : ['موقوفة', 'Suspended'])}</td>
                <td>{number.format(tenant.usage.companies)}</td><td>{number.format(tenant.usage.branches)}</td><td>{number.format(tenant.usage.members)}</td>
                <td>{data.plans.find(({ id }) => id === tenant.planId)?.name ?? t(['بدون خطة', 'No plan'])}</td>
              </tr>)}
              {data.tenants.length === 0 && <tr><td colSpan={6}>{t(['لا توجد مؤسسات مطابقة.', 'No matching organizations.'])}</td></tr>}</tbody>
            </table></div>
            <div className="platform-inline">
              <button className="button button-subtle" type="button" disabled={filters.page === 1} onClick={() => setFilters({ ...filters, page: filters.page - 1 })}>{t(['السابق', 'Previous'])}</button>
              <span>{t(['صفحة', 'Page'])} {number.format(data.page)} · {number.format(data.filtered)} {t(['مؤسسة', 'organizations'])}</span>
              <button className="button button-subtle" type="button" disabled={data.page * data.pageSize >= data.filtered} onClick={() => setFilters({ ...filters, page: filters.page + 1 })}>{t(['التالي', 'Next'])}</button>
            </div>
            {current && <div className="enterprise-stack platform-detail">
              <div className="enterprise-actions"><h3>{current.name}</h3><button type="button" disabled={pending} className="button button-subtle" onClick={() => {
                const active = current.platformStatus === 'active';
                if (window.confirm(t(active ? ['إيقاف وصول المؤسسة؟', 'Suspend access for this organization?'] : ['استعادة وصول المؤسسة؟', 'Restore access for this organization?']))) {
                  void save('/tenants/' + current.id + '/status', 'PATCH', { status: active ? 'suspended' : 'active' });
                }
              }}>{t(current.platformStatus === 'active' ? ['إيقاف الوصول', 'Suspend access'] : ['استعادة الوصول', 'Restore access'])}</button></div>
              <form className="platform-inline" key={current.id + String(current.planId)} onSubmit={(event) => {
                event.preventDefault(); void save('/tenants/' + current.id + '/plan', 'PATCH', { planId: input(new FormData(event.currentTarget), 'planId') || null });
              }}>
                <label>{t(['الخطة المعينة', 'Assigned plan'])}<select name="planId" defaultValue={current.planId ?? ''}>
                  <option value="">{t(['بدون خطة', 'No plan'])}</option>{data.plans.filter((item) => item.active || item.id === current.planId).map((item) => <option key={item.id} value={item.id}>{title(item)}</option>)}
                </select></label><button className="button button-solid" type="submit" disabled={pending}>{t(['حفظ الخطة', 'Save plan assignment'])}</button>
              </form>
              {data.features.length > 0 && <section className="enterprise-stack"><h3>{t(['إتاحة الخصائص', 'Feature access'])}</h3>
                {data.features.map((item) => {
                  const granted = current.entitlements.some((entry) => entry.featureCode === item.code && entry.enabled);
                  return <div className="enterprise-actions" key={item.code}><span>{title(item)}</span>
                    <button type="button" className="button button-subtle" disabled={pending || (!item.active && !granted)}
                      onClick={() => void save('/tenants/' + current.id + '/features/' + item.code, 'PATCH', { enabled: !granted })}>
                      {t(granted ? ['إلغاء الإتاحة', 'Revoke access'] : item.active ? ['منح الإتاحة', 'Grant access'] : ['الخاصية متوقفة', 'Feature inactive'])}
                    </button></div>;
                })}
              </section>}
            </div>}
          </>}
          {(section === 'plans' || section === 'features') && (() => {
            const planning = section === 'plans';
            const editing = planning ? editingPlan : editingFeature;
            const catalog = planning ? data.plans : data.features;
            return <>
              {catalog.length === 0 ? <p>{t(['لا توجد عناصر في الدليل.', 'The catalog is empty.'])}</p> :
                <ul className="platform-catalog">{catalog.map((item) => <li key={item.code}>
                  <button type="button" className="enterprise-row-link" onClick={() => planning ? setEditingPlan(item as Plan) : setEditingFeature(item)}>{title(item)}</button>
                  <span dir="ltr">{item.code}</span><span>{t(item.active ? ['نشطة', 'Active'] : ['غير نشطة', 'Inactive'])}</span>
                </li>)}</ul>}
              <form key={section + (editing?.code ?? 'new')} className="enterprise-form" onSubmit={(event) => submitCatalog(event, section)}>
                <h3>{t(editing ? ['تعديل العنصر', 'Edit item'] : planning ? ['إنشاء خطة', 'Create plan'] : ['إنشاء خاصية', 'Create feature'])}</h3>
                <div className="enterprise-fields">
                  <label>{t(['الرمز', 'Code'])}<input name="code" dir="ltr" pattern="[a-z][a-z0-9\\-]{1,31}" defaultValue={editing?.code} readOnly={Boolean(editing)} required /></label>
                  <label>{t(['الاسم', 'Name'])}<input name="name" maxLength={120} required defaultValue={editing?.name} /></label>
                  <label>{t(['الاسم بالعربية', 'Arabic name'])}<input name="nameArabic" maxLength={120} defaultValue={editing?.nameArabic ?? ''} /></label>
                  {planning && <>
                    <label>{t(['حد الشركات', 'Company limit'])}<input name="companyLimit" type="number" min={1} max={100000} defaultValue={editingPlan?.companyLimit} required /></label>
                    <label>{t(['حد الفروع', 'Branch limit'])}<input name="branchLimit" type="number" min={1} max={100000} defaultValue={editingPlan?.branchLimit} required /></label>
                    <label>{t(['حد الأعضاء', 'Member limit'])}<input name="memberLimit" type="number" min={1} max={100000} defaultValue={editingPlan?.memberLimit} required /></label>
                  </>}
                </div>
                <label className="platform-check"><input name="active" type="checkbox" defaultChecked={editing?.active ?? true} />{t(['نشطة', 'Active'])}</label>
                <div className="platform-inline"><button type="submit" className="button button-solid" disabled={pending}>{t(['حفظ', 'Save'])}</button>
                  {editing && <button type="button" className="button button-subtle" onClick={() => planning ? setEditingPlan(undefined) : setEditingFeature(undefined)}>{t(['إلغاء', 'Cancel'])}</button>}
                </div>
              </form>
            </>;
          })()}
          {section === 'support' && <>
            {data.tenants.length > 0 && <form className="enterprise-form" onSubmit={(event) => {
              event.preventDefault(); const form = event.currentTarget; const values = new FormData(form);
              void save('/tenants/' + input(values, 'tenantId') + '/support', 'POST', { title: input(values, 'title'), notes: input(values, 'notes') })
                .then((ok) => { if (ok) form.reset(); });
            }}>
              <h3>{t(['فتح طلب دعم', 'Open a support case'])}</h3>
              <label>{t(['المؤسسة', 'Organization'])}<select name="tenantId" required defaultValue={selectedTenant}>
                <option value="">{t(['اختر مؤسسة', 'Select an organization'])}</option>{data.tenants.map((tenant) => <option key={tenant.id} value={tenant.id}>{tenant.name}</option>)}
              </select></label>
              <label>{t(['الموضوع', 'Subject'])}<input name="title" maxLength={160} required /></label>
              <label>{t(['ملاحظات الدعم', 'Support notes'])}<textarea name="notes" maxLength={2000} rows={3} /></label>
              <button type="submit" className="button button-solid" disabled={pending}>{t(['إنشاء الطلب', 'Create case'])}</button>
            </form>}
            {data.tickets.length === 0 ? <p>{t(['لا توجد طلبات دعم.', 'No support cases.'])}</p> :
              <div className="enterprise-table-wrap"><table className="enterprise-table">
                <thead><tr><th scope="col">{t(['الطلب', 'Case'])}</th><th scope="col">{t(['الحالة', 'Status'])}</th><th scope="col">{t(['الإجراءات', 'Actions'])}</th></tr></thead>
                <tbody>{data.tickets.map((ticket) => <tr key={ticket.id}><td><details><summary>{ticket.title}</summary>
                  {ticket.customerCompanyId && <p>{t(['معرّف الشركة', 'Company ID'])} <bdi>{ticket.customerCompanyId}</bdi></p>}
                  {ticket.customerMessage && <p dir="auto">{ticket.customerMessage}</p>}
                  {ticket.notes && <p dir="auto">{ticket.notes}</p>}
                </details></td>
                  <td>{t(statusNames[ticket.status])}</td><td>{nextStatus[ticket.status].map((status) =>
                    <button key={status} type="button" className="enterprise-row-link" disabled={pending}
                      onClick={() => void save('/support/' + ticket.id + '/status', 'PATCH', { status })}>{t(statusNames[status])}</button>)}</td></tr>)}</tbody>
              </table></div>}
          </>}
          {section === 'system' && <>
            <div className="enterprise-actions"><p>{t(['إنشاء المؤسسات', 'Organization onboarding'])} · {t(data.onboardingEnabled ? ['متاح', 'Enabled'] : ['متوقف', 'Disabled'])}</p>
              <button className="button button-subtle" type="button" disabled={pending} onClick={() => {
                if (window.confirm(t(['تغيير إتاحة إنشاء المؤسسات؟', 'Change organization onboarding availability?']))) void save('/onboarding', 'PATCH', { enabled: !data.onboardingEnabled });
              }}>{t(data.onboardingEnabled ? ['إيقاف إنشاء المؤسسات', 'Disable onboarding'] : ['تفعيل إنشاء المؤسسات', 'Enable onboarding'])}</button></div>
            <div className="enterprise-actions"><p>{health
              ? 'PostgreSQL · ' + t(health.checks.postgres === 'ok' ? ['يعمل', 'Available'] : ['غير متاح', 'Unavailable']) + ' / Redis · '
                + t(health.checks.redis === 'ok' ? ['يعمل', 'Available'] : ['غير متاح', 'Unavailable'])
              : t(['جارٍ التحقق من الحالة…', 'Checking system health…'])}</p>
              <button className="button button-subtle" type="button" onClick={() => void readHealth().catch(() => setNotice('error'))}>{t(['تحديث الحالة', 'Refresh health'])}</button></div>
            <div className="enterprise-table-wrap"><table className="enterprise-table">
              <caption>{t(['سجل المنصة', 'Platform audit'])}</caption>
              <thead><tr><th scope="col">{t(['الإجراء', 'Action'])}</th><th scope="col">{t(['المرجع', 'Reference'])}</th><th scope="col">{t(['الوقت', 'Time'])}</th></tr></thead>
              <tbody>{data.events.map((event) => <tr key={event.id}>
                <td>{t(auditTitles[event.action] ?? [event.action, event.action])}</td><td dir="ltr">{event.subject}</td><td>{date.format(new Date(event.createdAt))}</td></tr>)}
                {data.events.length === 0 && <tr><td colSpan={3}>{t(['لا توجد أحداث بعد.', 'No platform events yet.'])}</td></tr>}</tbody>
            </table></div>
          </>}
        </div>
      </section>}
  </div>;
}
