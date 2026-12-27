'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Building2, Download, MapPin, Plus, Settings2 } from 'lucide-react';
import type { Text } from '@erp/i18n';
import { usePreferences } from './index';
import { OrganizationTeam } from './team';
import { CustomerSupport } from './customer-support';
import { OnboardingChecklist } from './onboarding-checklist';
import { LedgerWorkspace } from './ledger';
import { MasterWorkspace } from './master-data';
import { InventoryWorkspace } from './inventory';
import { PurchasingWorkspace } from './purchasing';
import { SalesWorkspace } from './sales';
import { TreasuryWorkspace } from './treasury';
import { PosWorkspace } from './pos';
import { CrmWorkspace } from './crm';
import { CommerceWorkspace } from './commerce';
import { FixedAssetWorkspace } from './fixed-assets';
import { HrWorkspace } from './hr';
import { ProjectWorkspace } from './projects';
import { ManufacturingWorkspace } from './manufacturing';
import { PaymentGatewayWorkspace } from './payment-gateways';
import { AnalyticsWorkspace } from './analytics';
import { billingAmount,billingCadence,type PublicPlanPrice } from './platform-billing';

const addressInputs = [
  ['addressStreet', ['الشارع', 'Street'], 160],
  ['addressDistrict', ['الحي', 'District'], 120],
  ['addressCity', ['المدينة', 'City'], 120],
  ['addressBuilding', ['رقم المبنى', 'Building number'], 24],
  ['addressPostalCode', ['الرمز البريدي', 'Postal code'], 24],
  ['addressAdditionalNumber', ['الرقم الإضافي', 'Additional number'], 24],
] as const;
type AddressDetails = Partial<Record<(typeof addressInputs)[number][0], string | null>>;
type Branch = AddressDetails & { id: string; name: string; code: string; canEdit?: boolean };
type Company = Branch & { tenantId: string; baseCurrency: string; timeZone: string; fiscalStartMonth: number;
  commercialRegistration?: string | null; taxRegistration?: string | null };
type Tenant = { id: string; name: string; companies: Company[] };
type Selection = { tenantId: string; companyId: string; branchId: string | null };
type Workspace = {
  tenants: Tenant[]; selection: Selection | null; branches: Branch[]; planRequired: boolean;
  capabilities: { addCompany: boolean; manageCompany: boolean; addBranch: boolean; exportCompany: boolean; manageTeam: boolean; accounting: boolean; contacts: boolean; catalog: boolean; inventory: boolean; purchases: boolean; sales: boolean; treasury: boolean; pos: boolean; crm: boolean; commerce: boolean; fixedAssets: boolean; hr: boolean; projects: boolean; manufacturing: boolean; paymentGateways: boolean; analytics: boolean } | null;
};
type Command = { path: string; method: 'POST' | 'PUT' | 'PATCH'; data: object };
type Translator = (value: Text) => string;
const sections = ['companies', 'branches', 'settings', 'onboarding', 'team', 'accounting', 'contacts', 'catalog', 'inventory', 'purchases', 'sales', 'treasury', 'payment-gateways', 'pos', 'crm', 'commerce', 'fixed-assets', 'hr', 'projects', 'manufacturing','analytics','setup-checklist','support'] as const;
type Section = typeof sections[number];

class WorkspaceRequestError extends Error {
  constructor(readonly status: number) { super('Workspace request failed'); }
}

async function workspaceRequest<T>(path = '', command?: Command, signal?: AbortSignal): Promise<T> {
  const response = await fetch('/workspace-api' + path, {
    method: command?.method ?? 'GET',
    headers: command ? { 'content-type': 'application/json' } : undefined,
    body: command ? JSON.stringify(command.data) : undefined,
    cache: 'no-store',
    signal,
  });
  if (!response.ok) throw new WorkspaceRequestError(response.status);
  return response.json();
}

const read = (fields: FormData, key: string) => String(fields.get(key) ?? '').trim();
const addressValues = (fields: FormData) => Object.fromEntries(
  addressInputs.filter(([name]) => fields.has(name)).map(([name]) => [name, read(fields, name) || null]),
);

function AddressFields({ t, address }: { t: Translator; address?: AddressDetails }) {
  return <div className="enterprise-fields">
    {addressInputs.map(([name, label, maxLength]) => <label key={name}>{t([...label])}
      <input name={name} dir="auto" maxLength={maxLength} defaultValue={address?.[name] ?? ''} />
    </label>)}
  </div>;
}

const companyValues = (fields: FormData) => ({
  ...addressValues(fields),
  name: read(fields, 'name'),
  code: read(fields, 'code'),
  baseCurrency: read(fields, 'currency'),
  timeZone: read(fields, 'timeZone'),
  fiscalStartMonth: Number(fields.get('startMonth')),
  ...(fields.has('commercialRegistration') && {
    commercialRegistration: read(fields, 'commercialRegistration') || null,
    taxRegistration: read(fields, 'taxRegistration') || null,
  }),
});

function CompanyFields({ t, company }: { t: Translator; company?: Company }) {
  return <div className="enterprise-fields">
    <label>{t(['اسم الشركة', 'Company name'])}<input name="name" maxLength={120} defaultValue={company?.name} required /></label>
      <label>{t(['رمز الشركة', 'Company code'])}<input name="code" dir="ltr" maxLength={20} pattern={'[A-Za-z0-9][A-Za-z0-9_\\-]{0,19}'} defaultValue={company?.code} required /></label>
    <label>{t(['العملة الأساسية', 'Base currency'])}<input name="currency" dir="ltr" pattern="[A-Za-z]{3}" maxLength={3} defaultValue={company?.baseCurrency ?? 'EGP'} required /></label>
    <label>{t(['المنطقة الزمنية', 'Time zone'])}<input name="timeZone" dir="ltr" maxLength={64} defaultValue={company?.timeZone ?? 'Africa/Cairo'} required /></label>
    <label>{t(['بداية السنة المالية (الشهر)', 'Fiscal year start month'])}<input name="startMonth" type="number" min={1} max={12} step={1} defaultValue={company?.fiscalStartMonth ?? 1} required /></label>
  </div>;
}

function BranchFields({ t, branch }: { t: Translator; branch?: Branch }) {
  return <div className="enterprise-fields">
    <label>{t(['اسم الفرع', 'Branch name'])}<input name="branchName" maxLength={120} defaultValue={branch?.name} required /></label>
      <label>{t(['رمز الفرع', 'Branch code'])}<input name="branchCode" dir="ltr" maxLength={20} pattern={'[A-Za-z0-9][A-Za-z0-9_\\-]{0,19}'} defaultValue={branch?.code} required /></label>
  </div>;
}

export function OrganizationWorkspace() {
  const { t, preferences } = usePreferences();
  const [workspace, setWorkspace] = useState<Workspace>();
  const [prices,setPrices] = useState<PublicPlanPrice[]>([]);
  const [section, setSection] = useState<Section>('companies');
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState<number>();
  const [query, setQuery] = useState('');
  const [descending, setDescending] = useState(false);
  const [editingBranch, setEditingBranch] = useState<Branch>();
  const onboardingKey = useRef('');
  useEffect(() => {
    const controller = new AbortController();
    void fetch('/public-billing-api/prices',{ cache: 'no-store',signal: controller.signal })
      .then((response) => response.ok ? response.json() as Promise<PublicPlanPrice[]> : [])
      .then(setPrices).catch(() => undefined);
    return () => controller.abort();
  },[]);
  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      setWorkspace(await workspaceRequest<Workspace>('', undefined, signal));
      setError(undefined);
    } catch (error) {
      if (!signal?.aborted) setError(error instanceof WorkspaceRequestError ? error.status : 500);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  useEffect(() => {
    const navigate = () => {
      const route = location.hash.slice(1);
      const next = sections.find((item) => item === route);
      if (next) setSection(next);
      else if (!route || route === 'main') setSection('companies');
    };
    navigate();
    window.addEventListener('hashchange', navigate);
    return () => window.removeEventListener('hashchange', navigate);
  }, []);

  async function change(command: Command) {
    setPending(true);
    setError(undefined);
    setStatus('');
    try {
      await workspaceRequest(command.path, command);
      setStatus('saved');
      await load();
      return true;
    } catch (error) {
      setError(error instanceof WorkspaceRequestError ? error.status : 500);
      return false;
    } finally {
      setPending(false);
    }
  }

  const tenant = workspace?.tenants.find((entry) => entry.id === workspace.selection?.tenantId);
  const capabilities = workspace?.capabilities;
  const company = tenant?.companies.find((entry) => entry.id === workspace?.selection?.companyId);
  const endpoint = company ? '/tenants/' + company.tenantId + '/companies/' + company.id : '';
  const branches = workspace?.branches ?? [];
  const visibleBranches = branches
    .filter((branch) => [branch.name, branch.code].some((value) => value.toLocaleLowerCase(preferences.locale).includes(query.toLocaleLowerCase(preferences.locale).trim())))
    .sort((first, second) => (descending ? -1 : 1) * first.name.localeCompare(second.name, preferences.locale));

  function switchContext(tenantId: string, companyId?: string, branchId: string | null = null) {
    const nextTenant = workspace?.tenants.find((entry) => entry.id === tenantId);
    const nextCompany = companyId ?? nextTenant?.companies[0]?.id;
    if (!nextCompany) return;
    setQuery('');
    setEditingBranch(undefined);
    void change({ path: '/selection', method: 'PUT', data: { tenantId, companyId: nextCompany, branchId } });
  }

  function onboard(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    onboardingKey.current ||= crypto.randomUUID();
    const company = companyValues(fields);
    const tenantName = read(fields, 'tenant');
    const branch = { name: read(fields, 'branchName'), code: read(fields, 'branchCode') };
    const priceId = read(fields,'priceId');
    void change({ path: '/onboarding', method: 'POST', data: { idempotencyKey: onboardingKey.current, tenantName, company, branch,
      ...(priceId && { priceId }) } })
      .then((saved) => {
        if (saved) {
          onboardingKey.current = '';
          if (priceId) { location.assign('/billing');return; }
          setSection('companies');
          location.hash = 'companies';
        }
      });
  }

  function saveCompany(event: FormEvent<HTMLFormElement>, update: boolean) {
    event.preventDefault();
    if (!tenant || (update && !company)) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const path = update ? endpoint : '/tenants/' + tenant.id + '/companies';
    void change({ path, method: update ? 'PATCH' : 'POST', data: companyValues(fields) })
      .then((saved) => { if (saved && !update) form.reset(); });
  }

  function saveBranch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!company) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    void change({
      path: endpoint + '/branches' + (editingBranch ? '/' + editingBranch.id : ''),
      method: editingBranch ? 'PATCH' : 'POST',
      data: { ...addressValues(fields), name: read(fields, 'branchName'), code: read(fields, 'branchCode') },
    }).then((saved) => {
      if (saved) {
        form.reset();
        setEditingBranch(undefined);
      }
    });
  }

  async function exportCompany() {
    setPending(true);
    setError(undefined);
    try {
      const path = endpoint + '/export-jobs';
      const { jobId } = await workspaceRequest<{ jobId: string }>(path, { path, method: 'POST', data: {} });
      let data: unknown;
      for (let attempt = 0; attempt < 30; attempt += 1) {
        const result = await workspaceRequest<{ status: 'pending' | 'ready' | 'unavailable'; result?: unknown }>(path + '/' + jobId);
        if (result.status === 'unavailable') throw new WorkspaceRequestError(503);
        if (result.status === 'ready') { data = result.result; break; }
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
      if (!data) throw new WorkspaceRequestError(503);
      const address = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = address;
      link.download = 'organization-' + company?.code + '.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(address), 1000);
    } catch (error) {
      setError(error instanceof WorkspaceRequestError ? error.status : 500);
    } finally {
      setPending(false);
    }
  }

  const sectionNames = {
    companies: ['الشركات', 'Companies'],
    branches: ['الفروع', 'Branches'],
    settings: ['إعدادات الشركة', 'Company settings'],
    onboarding: ['إنشاء مؤسسة', 'Create organization'],
    team: ['الفريق والصلاحيات', 'Team and permissions'],
    accounting: ['المحاسبة', 'Accounting'],
    contacts: ['جهات الاتصال', 'Contacts'],
    catalog: ['دليل الأصناف', 'Product catalog'],
    inventory: ['المخزون', 'Inventory'],
    purchases: ['المشتريات', 'Purchasing'],
    sales: ['المبيعات', 'Sales'],
    treasury: ['الخزينة', 'Treasury'],
    'payment-gateways': ['بوابات الدفع', 'Payment gateways'],
    pos: ['نقطة البيع', 'Point of sale'],
    crm: ['إدارة العملاء', 'CRM'],
    commerce: ['التجارة الإلكترونية', 'E-commerce'],
    'fixed-assets': ['الأصول الثابتة', 'Fixed assets'],
    hr: ['الموارد البشرية والرواتب', 'HR and payroll'],
    projects: ['المشروعات', 'Projects'],
    manufacturing: ['التصنيع', 'Manufacturing'],
    analytics: ['التقارير','Reports'],
    support: ['الدعم','Support'],
    'setup-checklist': ['قائمة الإعداد','Setup checklist'],
  } as const;
  const errors: Record<number, Text> = {
    400: ['راجع القيم المدخلة وحاول مرة أخرى.', 'Review the entered values and try again.'],
    401: ['انتهت جلسة الدخول.', 'Your sign-in session has expired.'],
    404: ['هذا النطاق غير متاح لحسابك.', 'This organization context is unavailable to your account.'],
    409: ['الطلب يتعارض مع سجل موجود أو سياسة المؤسسة.', 'The request conflicts with an existing record or organization policy.'],
  };
  const onboarding = workspace?.tenants.length === 0 || section === 'onboarding';

  return <div className="enterprise" id="organizations">
    {error && <div className="enterprise-alert" role="alert">
      {t(errors[error] ?? ['تعذر تحميل بيانات المؤسسة.', 'Organization data could not be loaded.'])}
      {error === 401 ? <a href="/">{t(['استئناف الجلسة', 'Resume your session'])}</a>
        : <button className="button button-subtle" type="button" onClick={() => void load()}>{t(['إعادة التحميل', 'Reload'])}</button>}
    </div>}
    {!workspace ? !error && <p role="status">{t(['جارٍ تحميل المؤسسات…', 'Loading organizations…'])}</p> : <>
      {workspace.tenants.length > 0 && <section className="enterprise-context" aria-label={t(['نطاق العمل', 'Workspace context'])}>
        <label>{t(['المؤسسة', 'Organization'])}<select value={tenant?.id ?? ''} disabled={pending}
          onChange={(event) => switchContext(event.target.value)}>
          <option value="" disabled>{t(['اختر مؤسسة', 'Select an organization'])}</option>
          {workspace.tenants.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>
        <label>{t(['الشركة', 'Company'])}<select value={company?.id ?? ''} disabled={!tenant || pending}
          onChange={(event) => { if (tenant) switchContext(tenant.id, event.target.value); }}>
          <option value="" disabled>{t(['اختر شركة', 'Select a company'])}</option>
          {tenant?.companies.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>
        <label>{t(['الفرع', 'Branch'])}<select value={workspace.selection?.branchId ?? ''} disabled={!company || pending}
          onChange={(event) => { if (company) switchContext(company.tenantId, company.id, event.target.value || null); }}>
          <option value="">{t(['كل الفروع', 'All branches'])}</option>
          {branches.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>
      </section>}
      <section className="enterprise-panel" aria-labelledby="organization-heading">
        {workspace.tenants.length > 0 && <nav className="enterprise-tabs" aria-label={t(['أقسام المؤسسة', 'Organization sections'])}>
          {(Object.entries(sectionNames) as [Section, Text][]).filter(([key]) => (key !== 'team' || capabilities?.manageTeam)
            && (key !== 'accounting' || capabilities?.accounting) && (key !== 'contacts' || capabilities?.contacts)
            && (key !== 'catalog' || capabilities?.catalog) && (key !== 'inventory' || capabilities?.inventory)
            && (key !== 'purchases' || capabilities?.purchases)
            && (key !== 'sales' || capabilities?.sales)
            && (key !== 'treasury' || capabilities?.treasury) && (key !== 'pos' || capabilities?.pos)
            && (key !== 'payment-gateways' || capabilities?.paymentGateways)
            && (key !== 'crm' || capabilities?.crm) && (key !== 'commerce' || capabilities?.commerce)
            && (key !== 'fixed-assets' || capabilities?.fixedAssets) && (key !== 'hr' || capabilities?.hr)
            && (key !== 'projects' || capabilities?.projects) && (key !== 'manufacturing' || capabilities?.manufacturing)
            && (key !== 'analytics' || capabilities?.analytics) && (key !== 'setup-checklist' || capabilities?.manageCompany))
            .map(([key, title]) => <a key={key} href={'#' + key} aria-current={section === key ? 'location' : undefined}>{t(title)}</a>)}
        </nav>}
        <div className="enterprise-panel-body" aria-busy={pending}>
          <div className="enterprise-panel-title">
            <h2 id="organization-heading">{t(sectionNames[onboarding ? 'onboarding' : section])}</h2>
            {company && capabilities?.exportCompany && !onboarding && <button type="button" className="button button-subtle" disabled={pending} onClick={() => void exportCompany()}>
              <Download size={16} aria-hidden="true" />{t(['تصدير بيانات الشركة', 'Export company data'])}
            </button>}
          </div>
          {status === 'saved' && <p role="status" className="enterprise-status">{t(['تم الحفظ.', 'Saved.'])}</p>}
          {onboarding ? <form id="onboarding" onSubmit={onboard} className="enterprise-form">
            <p>{t(['أنشئ المؤسسة وأول شركة وفرع لها.', 'Set up the organization, its first company, and its first branch.'])}</p>
            <label>{t(['اسم المؤسسة', 'Organization name'])}<input name="tenant" maxLength={120} required /></label>
            <CompanyFields t={t} />
            <BranchFields t={t} branch={{ id: '', name: '', code: 'MAIN' }} />
            {!!prices.length && <label>{t(['خطة الاشتراك','Subscription plan'])}<select name="priceId" required={workspace?.planRequired}>
              <option value="">—</option>{prices.map((offer) => <option value={offer.id} key={offer.id}>
                {preferences.locale === 'ar' ? offer.planNameArabic ?? offer.planName : offer.planName} · {billingAmount(offer)} · {t(billingCadence[offer.interval])}
              </option>)}
            </select></label>}
            <button type="submit" className="button button-solid" disabled={pending}><Plus size={16} aria-hidden="true" />{t(sectionNames.onboarding)}</button>
          </form> : !tenant || !company ? <p>{t(['اختر مؤسسة وشركة للمتابعة.', 'Select an organization and company to continue.'])}</p>
            : section === 'companies' ? <div id="companies" className="enterprise-stack">
              <div className="enterprise-table-wrap"><table className="enterprise-table">
                <thead><tr><th scope="col">{t(['الشركة', 'Company'])}</th><th scope="col">{t(['الرمز', 'Code'])}</th><th scope="col">{t(['العملة', 'Currency'])}</th><th scope="col">{t(['المنطقة الزمنية', 'Time zone'])}</th></tr></thead>
                <tbody>{tenant.companies.map((item) => <tr key={item.id} data-current={company.id === item.id}>
                  <td><button className="enterprise-row-link" type="button" disabled={pending} onClick={() => switchContext(tenant.id, item.id)}>
                    <Building2 size={15} aria-hidden="true" />{item.name}
                  </button></td><td dir="ltr">{item.code}</td><td dir="ltr">{item.baseCurrency}</td><td dir="ltr">{item.timeZone}</td>
                </tr>)}</tbody>
              </table></div>
              {capabilities?.addCompany && <details><summary>{t(['إضافة شركة', 'Add company'])}</summary>
                <form className="enterprise-form" onSubmit={(event) => saveCompany(event, false)}>
                  <CompanyFields t={t} /><button type="submit" className="button button-solid" disabled={pending}>{t(['إنشاء الشركة', 'Create company'])}</button>
                </form>
              </details>}
            </div> : section === 'accounting' ? capabilities?.accounting
              ? <LedgerWorkspace companyPath={endpoint} timeZone={company.timeZone} key={company.id} />
              : <p>{t(['المحاسبة غير متاحة لهذا الحساب.', 'Accounting is unavailable to this account.'])}</p>
            : section === 'contacts' || section === 'catalog' ? capabilities?.[section]
              ? <MasterWorkspace key={company.id + section} group={section} companyPath={endpoint}
                accounting={Boolean(capabilities.accounting)} currency={company.baseCurrency} />
              : <p>{t(['هذا القسم غير متاح لهذا الحساب.', 'This section is unavailable to this account.'])}</p>
            : section === 'inventory' ? capabilities?.inventory
              ? <InventoryWorkspace key={company.id} companyPath={endpoint} />
              : <p>{t(['المخزون غير متاح لهذا الحساب.', 'Inventory is unavailable to this account.'])}</p>
            : section === 'purchases' ? capabilities?.purchases
              ? <PurchasingWorkspace key={company.id} companyPath={endpoint} />
              : <p>{t(['المشتريات غير متاحة لهذا الحساب.', 'Purchasing is unavailable to this account.'])}</p>
            : section === 'sales' ? capabilities?.sales
              ? <SalesWorkspace key={company.id} companyPath={endpoint} />
              : <p>{t(['المبيعات غير متاحة لهذا الحساب.', 'Sales is unavailable to this account.'])}</p>
            : section === 'treasury' ? capabilities?.treasury
              ? <TreasuryWorkspace key={company.id} companyPath={endpoint} />
              : <p>{t(['الخزينة غير متاحة لهذا الحساب.', 'Treasury is unavailable to this account.'])}</p>
            : section === 'payment-gateways' ? capabilities?.paymentGateways
              ? <PaymentGatewayWorkspace key={company.id} companyPath={endpoint} timeZone={company.timeZone} />
              : <p>{t(['بوابات الدفع غير متاحة لهذا الحساب.', 'Payment gateways are unavailable to this account.'])}</p>
              : section === 'pos' ? capabilities?.pos
                ? <PosWorkspace key={company.id + (workspace.selection?.branchId ?? '')} companyPath={endpoint} selectedBranch={workspace.selection?.branchId ?? null} />
                : <p>{t(['نقطة البيع غير متاحة لهذا الحساب.', 'Point of sale is unavailable to this account.'])}</p>
              : section === 'crm' ? capabilities?.crm
                ? <CrmWorkspace key={company.id + (workspace.selection?.branchId ?? '')} companyPath={endpoint} selectedBranch={workspace.selection?.branchId ?? null} />
                : <p>{t(['إدارة العملاء غير متاحة لهذا الحساب.', 'CRM is unavailable to this account.'])}</p>
            : section === 'commerce' ? capabilities?.commerce
                ? <CommerceWorkspace key={company.id + (workspace.selection?.branchId ?? '')} companyPath={endpoint} selectedBranch={workspace.selection?.branchId ?? null} />
                : <p>{t(['التجارة الإلكترونية غير متاحة لهذا الحساب.', 'E-commerce is unavailable to this account.'])}</p>
            : section === 'fixed-assets' ? capabilities?.fixedAssets
                ? <FixedAssetWorkspace key={company.id} companyPath={endpoint} />
                : <p>{t(['الأصول الثابتة غير متاحة لهذا الحساب.', 'Fixed assets are unavailable to this account.'])}</p>
            : section === 'hr' ? capabilities?.hr
                ? <HrWorkspace key={company.id + (workspace.selection?.branchId ?? '')} companyPath={endpoint} selectedBranch={workspace.selection?.branchId ?? null} />
                : <p>{t(['الموارد البشرية غير متاحة لهذا الحساب.', 'HR and payroll are unavailable to this account.'])}</p>
            : section === 'projects' ? capabilities?.projects
                ? <ProjectWorkspace key={company.id + (workspace.selection?.branchId ?? '')} companyPath={endpoint} selectedBranch={workspace.selection?.branchId ?? null} />
                : <p>{t(['المشروعات غير متاحة لهذا الحساب.', 'Projects are unavailable to this account.'])}</p>
            : section === 'manufacturing' ? capabilities?.manufacturing
                ? <ManufacturingWorkspace key={company.id + (workspace.selection?.branchId ?? '')} companyPath={endpoint} selectedBranch={workspace.selection?.branchId ?? null} />
                : <p>{t(['التصنيع غير متاح لهذا الحساب.', 'Manufacturing is unavailable to this account.'])}</p>
            : section === 'analytics' ? capabilities?.analytics
                ? <AnalyticsWorkspace key={company.id} companyPath={endpoint} />
                : <p>{t(['التقارير غير متاحة لهذا الحساب.','Reports are unavailable to this account.'])}</p>
            : section === 'support' ? <CustomerSupport key={company.id} companyPath={endpoint} />
            : section === 'setup-checklist' ? capabilities?.manageCompany
              ? <OnboardingChecklist key={company.id} companyPath={endpoint} />
              : <p>{t(['قائمة الإعداد متاحة لمديري الشركة.', 'Company managers can review the setup checklist.'])}</p>
            : section === 'team' ? capabilities?.manageTeam
              ? <OrganizationTeam key={tenant.id + company.id} tenantId={tenant.id} company={company} branches={branches} />
              : <p>{t(['إدارة الفريق متاحة لمالكي المؤسسة.', 'Organization owners can manage the team.'])}</p>
            : section === 'settings' ? capabilities?.manageCompany
              ? <form id="settings" className="enterprise-form" key={company.id} onSubmit={(event) => saveCompany(event, true)}>
                <CompanyFields t={t} company={company} />
                <AddressFields t={t} address={company} />
                <div className="enterprise-fields">
                  <label>{t(['السجل التجاري', 'Commercial registration'])}
                    <input name="commercialRegistration" dir="ltr" maxLength={64} defaultValue={company.commercialRegistration ?? ''} />
                  </label>
                  <label>{t(['التسجيل الضريبي', 'Tax registration'])}
                    <input name="taxRegistration" dir="ltr" maxLength={64} defaultValue={company.taxRegistration ?? ''} />
                  </label>
                </div>
                <button type="submit" className="button button-solid" disabled={pending}><Settings2 size={16} aria-hidden="true" />{t(['حفظ الإعدادات', 'Save settings'])}</button>
              </form>
              : <dl id="settings" className="enterprise-fields">
                <div><dt>{t(['الشركة', 'Company'])}</dt><dd>{company.name}</dd></div>
                <div><dt>{t(['العملة الأساسية', 'Base currency'])}</dt><dd>{company.baseCurrency}</dd></div>
                <div><dt>{t(['المنطقة الزمنية', 'Time zone'])}</dt><dd>{company.timeZone}</dd></div>
                <div><dt>{t(['بداية السنة المالية (الشهر)', 'Fiscal year start month'])}</dt><dd>{company.fiscalStartMonth}</dd></div>
              </dl>
            : <div id="branches" className="enterprise-stack">
              <label className="enterprise-search">{t(['بحث الفروع', 'Search branches'])}<input type="search" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
              {visibleBranches.length > 0 ? <div className="enterprise-table-wrap"><table className="enterprise-table">
                <thead><tr><th scope="col" aria-sort={descending ? 'descending' : 'ascending'}><button className="enterprise-row-link" type="button" onClick={() => setDescending(!descending)}>{t(['اسم الفرع', 'Branch name'])}</button></th><th scope="col">{t(['الرمز', 'Code'])}</th><th scope="col">{t(['الإجراءات', 'Actions'])}</th></tr></thead>
                <tbody>{visibleBranches.map((branch) => <tr key={branch.id}>
                  <td>{branch.name}</td><td dir="ltr">{branch.code}</td><td>{branch.canEdit && <button type="button" className="enterprise-row-link" onClick={() => setEditingBranch(branch)}>{t(['تعديل', 'Edit'])}<span className="sr-only"> {branch.name}</span></button>}</td>
                </tr>)}</tbody>
              </table></div> : <p>{t(query ? ['لا توجد فروع مطابقة.', 'No branches match your search.'] : ['لا توجد فروع لهذه الشركة.', 'This company has no branches.'])}</p>}
              {(capabilities?.addBranch || editingBranch) && <form className="enterprise-form" key={editingBranch?.id ?? company.id} onSubmit={saveBranch}>
                <h3>{t(editingBranch ? ['تعديل الفرع', 'Edit branch'] : ['إضافة فرع', 'Add branch'])}</h3>
                <BranchFields t={t} branch={editingBranch} />
                  <AddressFields t={t} address={editingBranch} />
                <div className="enterprise-actions">
                  <button type="submit" className="button button-solid" disabled={pending}><MapPin size={16} aria-hidden="true" />{t(editingBranch ? ['حفظ الفرع', 'Save branch'] : ['إنشاء الفرع', 'Create branch'])}</button>
                  {editingBranch && <button type="button" className="button button-subtle" onClick={() => setEditingBranch(undefined)}>{t(['إلغاء', 'Cancel'])}</button>}
                </div>
              </form>}
            </div>}
        </div>
      </section>
    </>}
  </div>;
}
