'use client';

import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { Text } from '@erp/i18n';
import { usePreferences } from './index';
import { CsvImport } from './csv-import';

type NamedCode = { id: string; code: string; name: string };
type Account = NamedCode & { type: string; active: boolean; postable: boolean; parentId: string | null; groupId: string | null; cashFlowClass: string | null };
type Journal = { id: string; code: string; name: string; type: string };
type Period = { id: string; start: string; end: string; closedAt: string | null };
type Year = Period & { name: string; periods: Period[] };
type Rate = { id: string; from: string; to: string; rate: string; date: string; source: string };
type Tax = { id: string; code: string; name: string; percent: string; inclusive: boolean; active: boolean };
type Setup = { baseCurrency: string; accounts: Account[]; journals: Journal[]; years: Year[]; rates: Rate[]; taxes: Tax[];
  mappings: { purpose: string; accountId: string }[];
  groups: (NamedCode & { type: string })[]; centers: NamedCode[];
  capabilities: { admin: boolean; create: boolean; update: boolean; post: boolean; reverse: boolean } };
type Line = { position: number; accountId: string; debit: string; credit: string; costCenterId: string | null };
type Entry = { id: string; journalId: string; date: string; number: string | null; currency: string;
  description: string; status: 'draft' | 'posted'; reversesId: string | null; reversal: { id: string } | null; sourceType: string | null; lines: Line[] };
type Report = { currency: string; rows: { code: string; name: string; debit: string; credit: string; opening: string; closing: string }[];
  trial: { debit: string; credit: string }; profit: { revenue: string; expenses: string; net: string };
  balance: { assets: string; liabilities: string; equity: string; earnings: string } };
type Activity = { account: Account; total: number; page: number; pageSize: number; rows: { id: string; baseDebit: string; baseCredit: string;
  entry: { date: string; number: string; description: string } }[] };
const sections = { entries: ['القيود', 'Journal entries'], setup: ['الإعدادات', 'Accounting setup'], reports: ['التقارير', 'Financial reports'],
  planning: ['التخطيط المالي', 'Financial planning'] } as const;
const cashFlowLabels = {
  opening: ['الرصيد الافتتاحي', 'Opening balance'], operating: ['التشغيل', 'Operating'], investing: ['الاستثمار', 'Investing'],
  financing: ['التمويل', 'Financing'], unclassified: ['غير مصنف', 'Unclassified'], net: ['صافي التدفق', 'Net cash flow'],
  closing: ['الرصيد الختامي', 'Closing balance'],
} satisfies Record<string, Text>;
type CashFlow = { currency: string } & Record<keyof typeof cashFlowLabels, string>;
type BudgetReport = { currency: string; rows: { id: string; code: string; name: string; center: string | null; budget: string; actual: string; variance: string }[] };
type ClosingPreview = { currency: string; yearId: string; closedAt: string | null; netIncome: string; priorPeriodsOpen: number;
  finalPeriodOpen: boolean; rows: { accountId: string; costCenterId: string | null; balance: string }[]; entry: { id: string; number: string } | null };
const accountTypes: Record<string, Text> = {
  asset: ['أصل', 'Asset'], liability: ['التزام', 'Liability'], equity: ['حقوق ملكية', 'Equity'],
  revenue: ['إيراد', 'Revenue'], expense: ['مصروف', 'Expense'],
};
const journalTypes: Record<string, Text> = {
  general: ['عام', 'General'], opening: ['افتتاحي', 'Opening'], sales: ['مبيعات', 'Sales'],
  purchases: ['مشتريات', 'Purchases'], bank: ['بنك', 'Bank'], cash: ['نقدية', 'Cash'],
  inventory: ['المخزون', 'Inventory'],
};
const openingImportTitle: Text = ['استيراد الأرصدة الافتتاحية', 'Import opening balances'];
const openingImportFields = {
  accountCode: ['رمز الحساب', 'Account code'], costCenterCode: ['رمز مركز التكلفة', 'Cost center code'],
  debit: ['مدين', 'Debit'], credit: ['دائن', 'Credit'], amount: ['مبلغ مدين أو دائن واحد', 'One debit or credit amount'],
} satisfies Record<string, Text>;
const openingProblems: Record<string, Text> = {
  journal: ['اختر دفتر يومية افتتاحيًا.', 'Select an opening journal.'],
  period: ['اختر تاريخًا في فترة محاسبية مفتوحة.', 'Choose a date in an open accounting period.'],
  balance: ['يلزم سطران على الأقل ويجب أن يتساوى المدين والدائن.', 'Use at least two lines and balance debits with credits.'],
};
const postingPurposes: Record<string, { label: Text; type: string }> = {
  receivables: { label: ['حساب العملاء', 'Receivables'], type: 'asset' },
  payables: { label: ['حساب الموردين', 'Payables'], type: 'liability' },
  salesRevenue: { label: ['إيراد المبيعات', 'Sales revenue'], type: 'revenue' },
  stockAsset: { label: ['أصل المخزون', 'Inventory asset'], type: 'asset' },
  goodsReceived: { label: ['بضاعة مستلمة غير مفوترة', 'Goods received not invoiced'], type: 'liability' },
  costOfSales: { label: ['تكلفة المبيعات', 'Cost of sales'], type: 'expense' },
  inputTax: { label: ['ضريبة المدخلات', 'Input tax'], type: 'asset' },
  outputTax: { label: ['ضريبة المخرجات', 'Output tax'], type: 'liability' },
  cash: { label: ['النقدية', 'Cash'], type: 'asset' },
  roundingGain: { label: ['مكاسب التقريب', 'Rounding gains'], type: 'revenue' },
  roundingLoss: { label: ['خسائر التقريب', 'Rounding losses'], type: 'expense' },
  stockAdjustmentGain: { label: ['مكاسب تسوية المخزون', 'Inventory adjustment gains'], type: 'revenue' },
  stockOpeningClearing: { label: ['حساب تسوية المخزون الافتتاحي', 'Opening stock clearing'], type: 'equity' },
  stockAdjustmentLoss: { label: ['خسائر تسوية المخزون', 'Inventory adjustment losses'], type: 'expense' },
  purchaseServiceExpense: { label: ['مصروف الخدمات المشتراة', 'Purchased service expense'], type: 'expense' },
  purchaseVarianceGain: { label: ['مكاسب فروق المشتريات', 'Purchase variance gains'], type: 'revenue' },
  purchaseVarianceLoss: { label: ['خسائر فروق المشتريات', 'Purchase variance losses'], type: 'expense' },
};
const shortDate = (value: string) => value.slice(0, 10);
const text = (form: FormData, key: string) => String(form.get(key) ?? '').trim();
const newLines = [1, 2];
class LedgerRequestError extends Error {
  constructor(readonly status: number) { super('Accounting request failed'); }
}

async function request<T>(prefix: string, path: string, init?: RequestInit): Promise<T> {
  const response = await fetch('/workspace-api' + prefix + '/ledger' + path, { ...init, cache: 'no-store' });
  if (!response.ok) throw new LedgerRequestError(response.status);
  return response.json();
}

export function LedgerWorkspace({ companyPath, timeZone }: { companyPath: string; timeZone: string }) {
  const { t, preferences } = usePreferences();
  const [section, setSection] = useState<keyof typeof sections>('entries');
  const [setup, setSetup] = useState<Setup>();
  const [entries, setEntries] = useState<{ rows: Entry[]; total: number; pageSize: number }>();
  const [page, setPage] = useState(1);
  const [report, setReport] = useState<Report>();
  const [closing, setClosing] = useState<ClosingPreview>();
  const [activity, setActivity] = useState<Activity>();
  const [range, setRange] = useState({ from: '', to: '' });
  const [edit, setEdit] = useState<Entry>();
  const journalField = useRef<HTMLSelectElement>(null);
  const editTrigger = useRef<HTMLButtonElement>(null);
  const [lineKeys, setLineKeys] = useState(newLines);
  const nextLine = useRef(3);
  const idempotency = useRef('');
  const reversals = useRef(new Map<string, string>());
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<'saved' | number>();
  const [purpose, setPurpose] = useState('receivables');
  const openingImportId = useId();
  const openingImportButton = useRef<HTMLButtonElement>(null);
  const [openingImportCompany, setOpeningImportCompany] = useState<string>();
  const openingJournals = setup?.journals.filter(({ type }) => type === 'opening') ?? [];

  const load = useCallback(async (signal?: AbortSignal) => {
    const [configuration, documents] = await Promise.all([
      request<Setup>(companyPath, '/setup', { signal }),
      request<{ rows: Entry[]; total: number; pageSize: number }>(companyPath, '/entries?page=' + page, { signal }),
    ]);
    setSetup(configuration);
    setEntries(documents);
  }, [companyPath, page]);
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal).catch((error: unknown) => {
      if (!controller.signal.aborted) setNotice(error instanceof LedgerRequestError ? error.status : 500);
    });
    return () => controller.abort();
  }, [load]);

  useEffect(() => {
    const trigger = editTrigger.current;
    if (!trigger) return;
    if (edit) {
      journalField.current?.focus();
    } else {
      editTrigger.current = null;
      const target = trigger.isConnected ? trigger : journalField.current;
      target?.focus();
    }
  }, [edit]);

  async function send(path: string, data: object, method = 'POST') {
    setBusy(true);
    setNotice(undefined);
    try {
      await request(companyPath, path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
      await load();
      setNotice('saved');
      return true;
    } catch (error) {
      setNotice(error instanceof LedgerRequestError ? error.status : 500);
      return false;
    } finally { setBusy(false); }
  }

  function setupForm(path: string, map: (form: FormData) => object) {
    return (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const form = event.currentTarget;
      void send(path, map(new FormData(form))).then((saved) => { if (saved) form.reset(); });
    };
  }

  function begin(entry?: Entry) {
    setEdit(entry);
    const count = entry?.lines.length ?? 2;
    setLineKeys(Array.from({ length: count }, (_, index) => index + 1));
    nextLine.current = count + 1;
    idempotency.current = '';
  }

  function saveDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const draft = { journalId: text(values, 'journalId'), date: text(values, 'date'), currency: text(values, 'currency'),
      description: text(values, 'description'), lines: lineKeys.map((key) => {
        const costCenterId = text(values, 'center-' + key);
        return { accountId: text(values, 'account-' + key), debit: text(values, 'debit-' + key) || '0',
          credit: text(values, 'credit-' + key) || '0', ...(costCenterId ? { costCenterId } : {}) };
      }) };
    idempotency.current ||= crypto.randomUUID();
    void send(edit ? '/entries/' + edit.id : '/entries', edit ? draft : { ...draft, idempotencyKey: idempotency.current },
      edit ? 'PATCH' : 'POST').then((saved) => {
      if (saved) { form.reset(); begin(); }
    });
  }

  async function getReport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const next = { from: text(form, 'from'), to: text(form, 'to') };
    setBusy(true);
    setNotice(undefined);
    try {
      setReport(await request(companyPath, '/reports?' + new URLSearchParams(next)));
      setRange(next);
      setActivity(undefined);
    } catch (error) {
      setNotice(error instanceof LedgerRequestError ? error.status : 500);
    } finally { setBusy(false); }
  }

  async function getActivity(accountId: string, targetPage: number) {
    setBusy(true);
    setNotice(undefined);
    try {
      setActivity(await request(companyPath, '/accounts/' + accountId + '/activity?' + new URLSearchParams({ ...range, page: String(targetPage) })));
    } catch (error) {
      setNotice(error instanceof LedgerRequestError ? error.status : 500);
    } finally { setBusy(false); }
  }

  async function previewClosing(yearId: string) {
    setBusy(true);
    setNotice(undefined);
    try {
      setClosing(await request(companyPath, '/years/' + yearId + '/close-preview'));
    } catch (error) {
      setNotice(error instanceof LedgerRequestError ? error.status : 500);
    } finally { setBusy(false); }
  }

  const admin = setup?.capabilities.admin;
  const day = () => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format();
  const number = new Intl.NumberFormat(preferences.locale);
  const err: Text = notice === 401 ? ['انتهت الجلسة.', 'Your session has expired.']
    : notice === 409 ? ['راجع توازن القيد والصلاحية والفترة أو تعارض الإعدادات.', 'Check entry balance, the fiscal period, and conflicting settings.']
    : ['تعذر إكمال طلب المحاسبة.', 'The accounting request could not be completed.'];

  return <div className="enterprise-stack" id="accounting" aria-busy={busy}>
    <nav className="enterprise-tabs" aria-label={t(['أقسام المحاسبة', 'Accounting sections'])}>
      {(Object.keys(sections) as (keyof typeof sections)[]).map((item) =>
        <button className="button button-subtle" type="button" key={item} aria-pressed={item === section} onClick={() => setSection(item)}>{t(sections[item])}</button>)}
    </nav>
    {notice && <p className="enterprise-status" role={notice === 'saved' ? 'status' : 'alert'}>
      {t(notice === 'saved' ? ['تم الحفظ.', 'Saved.'] : err)}
    </p>}
    {!setup ? !notice && <p role="status">{t(['جارٍ تحميل المحاسبة…', 'Loading accounting…'])}</p> : <>
      {section === 'setup' && <div className="enterprise-stack">
        <section className="enterprise-stack">
          <h3>{t(['دليل الحسابات', 'Chart of accounts'])}</h3>
          <div className="enterprise-table-wrap"><table className="enterprise-table"><thead><tr>
            <th scope="col">{t(['الرمز', 'Code'])}</th><th scope="col">{t(['الحساب', 'Account'])}</th>
            <th scope="col">{t(['النوع', 'Type'])}</th><th scope="col">{t(['الحالة', 'Status'])}</th>
          </tr></thead><tbody>{setup.accounts.map((account) => <tr key={account.id}><td><bdi>{account.code}</bdi></td>
            <td>{account.name}{account.parentId ? ' / ' + (setup.accounts.find((item) => item.id === account.parentId)?.code ?? '') : ''}</td>
            <td>{t(accountTypes[account.type] ?? [account.type, account.type])}
              {account.groupId && <span> · {setup.groups.find((group) => group.id === account.groupId)?.name}</span>}</td>
            <td>{t(account.active ? ['نشط', 'Active'] : ['غير نشط', 'Inactive'])} · {t(account.postable ? ['قابل للترحيل', 'Postable'] : ['تجميعي', 'Summary'])}
              {admin && <button className="enterprise-row-link" type="button" disabled={busy} onClick={() =>
                void send('/accounts/' + account.id, { name: account.name, active: !account.active }, 'PATCH')}>
                {t(account.active ? ['تعطيل', 'Deactivate'] : ['تفعيل', 'Activate'])}</button>}</td></tr>)}
            {setup.accounts.length === 0 && <tr><td colSpan={4}>{t(['لا توجد حسابات.', 'No ledger accounts.'])}</td></tr>}
          </tbody></table></div>
          {admin && <form className="enterprise-form" aria-label={t(['إنشاء حساب', 'Create account'])} onSubmit={setupForm('/accounts', (form) => ({
            code: text(form, 'code'), name: text(form, 'name'), type: text(form, 'type'),
            parentId: text(form, 'parentId') || null, postable: form.has('postable'),
          }))}><div className="enterprise-fields">
            <label>{t(['رمز الحساب', 'Account code'])}<input name="code" maxLength={20} required /></label>
            <label>{t(['اسم الحساب', 'Account name'])}<input name="name" maxLength={120} required /></label>
            <label>{t(['نوع الحساب', 'Account type'])}<select name="type">{Object.entries(accountTypes).map(([key, name]) => <option value={key} key={key}>{t(name)}</option>)}</select></label>
            <label>{t(['الحساب الأصل', 'Parent account'])}<select name="parentId"><option value="">{t(['بدون', 'None'])}</option>
              {setup.accounts.filter((item) => !item.postable).map((item) => <option key={item.id} value={item.id}>{item.code} · {item.name}</option>)}</select></label>
            <label className="platform-check"><input name="postable" type="checkbox" defaultChecked />{t(['قابل للترحيل', 'Postable'])}</label>
          </div><button type="submit" className="button button-solid" disabled={busy}>{t(['إنشاء حساب', 'Create account'])}</button></form>}
        </section>
        <details className="enterprise-stack" open><summary>{t(['دفاتر اليومية', 'Journals'])}</summary>
          <ul>{setup.journals.map((item) => <li key={item.id}><bdi>{item.code}</bdi> · {item.name} · {t(journalTypes[item.type] ?? [item.type, item.type])}</li>)}</ul>
          {admin && <form className="enterprise-form" aria-label={t(['إنشاء دفتر', 'Create journal'])} onSubmit={setupForm('/journals', (form) => ({
            name: text(form, 'name'), code: text(form, 'code'), type: text(form, 'type'),
          }))}><div className="enterprise-fields">
            <label>{t(['رمز الدفتر', 'Journal code'])}<input name="code" maxLength={20} required /></label>
            <label>{t(['اسم الدفتر', 'Journal name'])}<input name="name" maxLength={120} required /></label>
            <label>{t(['نوع الدفتر', 'Journal type'])}<select name="type">{Object.entries(journalTypes).map(([key, name]) => <option value={key} key={key}>{t(name)}</option>)}</select></label>
          </div><button type="submit" className="button button-solid" disabled={busy}>{t(['إنشاء دفتر', 'Create journal'])}</button></form>}
        </details>
        <details><summary>{t(['حسابات الترحيل', 'Posting accounts'])}</summary>
          <ul>{setup.mappings.map((mapping) => {
            const account = setup.accounts.find(({ id }) => id === mapping.accountId);
            const option = postingPurposes[mapping.purpose];
            return <li key={mapping.purpose}>{option ? t(option.label) : mapping.purpose} · <bdi>{account?.code}</bdi> {account?.name}</li>;
          })}</ul>
          {admin && <form className="enterprise-form" onSubmit={(event) => {
            event.preventDefault();
            void send('/posting-accounts/' + purpose, { accountId: text(new FormData(event.currentTarget), 'accountId') }, 'PATCH');
          }}>
            <div className="enterprise-fields">
              <label>{t(['غرض الترحيل', 'Posting purpose'])}<select aria-label={t(['غرض الترحيل', 'Posting purpose'])} value={purpose} onChange={(event) => setPurpose(event.target.value)}>
                {Object.entries(postingPurposes).map(([code, entry]) => <option value={code} key={code}>{t(entry.label)}</option>)}
              </select></label>
              <label>{t(['حساب الترحيل', 'Posting account'])}<select aria-label={t(['حساب الترحيل', 'Posting account'])} name="accountId" required key={purpose}
                defaultValue={setup.mappings.find((mapping) => mapping.purpose === purpose)?.accountId ?? ''}>
                <option value="">{t(['اختر حسابًا', 'Select account'])}</option>
                {setup.accounts.filter((account) => account.active && account.postable && account.type === postingPurposes[purpose]?.type)
                  .map((account) => <option value={account.id} key={account.id}>{account.code} · {account.name}</option>)}
              </select></label>
            </div>
            <button type="submit" className="button button-solid" disabled={busy}>{t(['حفظ حساب الترحيل', 'Save posting account'])}</button>
          </form>}
        </details>
        <details className="enterprise-stack" open><summary>{t(['السنوات والفترات المالية', 'Fiscal years and periods'])}</summary>
          {setup.years.map((year) => <details key={year.id}><summary>{year.name} · <bdi>{shortDate(year.start)} – {shortDate(year.end)}</bdi></summary>
            <div className="enterprise-table-wrap"><table className="enterprise-table"><tbody>{year.periods.map((period) => <tr key={period.id}>
              <td><bdi>{shortDate(period.start)} – {shortDate(period.end)}</bdi></td><td>{t(period.closedAt ? ['مغلقة', 'Closed'] : ['مفتوحة', 'Open'])}</td>
              <td>{admin && !period.closedAt && <button className="enterprise-row-link" type="button" disabled={busy}
                onClick={() => { if (window.confirm(t(['إغلاق هذه الفترة؟', 'Close this fiscal period?']))) void send('/periods/' + period.id + '/close', {}); }}>
                {t(['إغلاق الفترة', 'Close period'])}</button>}</td></tr>)}</tbody></table></div>
            <button className="button button-subtle" type="button" disabled={busy} onClick={() => void previewClosing(year.id)}>
              {t(['عرض إغلاق السنة', 'Review fiscal close'])}</button>
            {closing?.yearId === year.id && <div className="enterprise-stack">
              {closing.closedAt && <p>{t(['السنة مغلقة', 'Fiscal year closed'])}{closing.entry && <> · <bdi>{closing.entry.number}</bdi></>}</p>}
              {!closing.closedAt && <p>{t(['صافي الدخل قبل الإغلاق', 'Net income before closing'])} · <bdi>{closing.netIncome} {closing.currency}</bdi></p>}
              {closing.priorPeriodsOpen > 0 && <p>{t(['الفترات السابقة المفتوحة', 'Open prior periods'])} · {number.format(closing.priorPeriodsOpen)}</p>}
              {closing.rows.length > 0 && <div className="enterprise-table-wrap"><table className="enterprise-table">
                <caption>{t(['الأرصدة المطلوب إغلاقها', 'Balances to close'])}</caption>
                <thead><tr><th scope="col">{t(['الحساب', 'Account'])}</th><th scope="col">{t(['مركز التكلفة', 'Cost center'])}</th>
                  <th scope="col">{t(['الرصيد', 'Balance'])}</th></tr></thead>
                <tbody>{closing.rows.map((item) => <tr key={item.accountId + ':' + item.costCenterId}>
                  <td>{setup.accounts.find((account) => account.id === item.accountId)?.name}</td>
                  <td>{setup.centers.find((center) => center.id === item.costCenterId)?.code ?? '—'}</td><td><bdi>{item.balance}</bdi></td>
                </tr>)}</tbody>
              </table></div>}
              {admin && !closing.closedAt && closing.priorPeriodsOpen === 0 && (closing.rows.length === 0 && !closing.finalPeriodOpen
                ? <button className="button button-solid" type="button" disabled={busy} onClick={() => {
                  if (window.confirm(t(['إغلاق هذه السنة؟', 'Close this fiscal year?']))) {
                    void send('/years/' + year.id + '/close', {}).then((saved) => { if (saved) void previewClosing(year.id); });
                  }
                }}>{t(['إغلاق السنة', 'Close fiscal year'])}</button>
                : <form className="enterprise-form" aria-label={t(['إغلاق السنة', 'Close fiscal year'])} onSubmit={(event) => {
                  event.preventDefault();
                  const values = new FormData(event.currentTarget);
                  if (window.confirm(t(['إغلاق هذه السنة؟', 'Close this fiscal year?']))) {
                    void send('/years/' + year.id + '/close', { journalId: text(values, 'journalId'), retainedEarningsId: text(values, 'retainedEarningsId') })
                      .then((saved) => { if (saved) void previewClosing(year.id); });
                  }
                }}><div className="enterprise-fields">
                  <label>{t(['دفتر إغلاق السنة', 'Closing journal'])}<select name="journalId" required>
                    <option value="">—</option>{setup.journals.filter((item) => item.type === 'general').map((item) =>
                      <option key={item.id} value={item.id}>{item.code} · {item.name}</option>)}</select></label>
                  <label>{t(['حساب الأرباح المرحلة', 'Retained earnings account'])}<select name="retainedEarningsId" required>
                    <option value="">—</option>{setup.accounts.filter((item) => item.active && item.postable && item.type === 'equity').map((item) =>
                      <option key={item.id} value={item.id}>{item.code} · {item.name}</option>)}</select></label>
                </div><button className="button button-solid" disabled={busy || !closing.finalPeriodOpen}>{t(['إغلاق السنة', 'Close fiscal year'])}</button></form>)}
            </div>}
          </details>)}
          {admin && <form className="enterprise-form" aria-label={t(['إنشاء سنة مالية', 'Create fiscal year'])} onSubmit={setupForm('/years', (form) => ({
            name: text(form, 'name'), start: text(form, 'start'),
          }))}><div className="enterprise-fields">
            <label>{t(['اسم السنة', 'Fiscal year name'])}<input name="name" maxLength={120} required /></label>
            <label>{t(['بداية السنة', 'Fiscal year start'])}<input type="date" name="start" required /></label>
          </div><button type="submit" className="button button-solid" disabled={busy}>{t(['إنشاء سنة مالية', 'Create fiscal year'])}</button></form>}
        </details>
        <details><summary>{t(['أسعار الصرف', 'Exchange rates'])}</summary>
          <ul>{setup.rates.map((item) => <li key={item.id}><bdi>{item.from} → {item.to} · {item.rate} · {shortDate(item.date)}</bdi> · {item.source}</li>)}</ul>
          {admin && <form className="enterprise-form" onSubmit={setupForm('/rates', (form) => ({
            currency: text(form, 'currency'), date: text(form, 'date'), rate: text(form, 'rate'), source: text(form, 'source'),
          }))}><div className="enterprise-fields">
            <label>{t(['العملة', 'Currency'])}<input name="currency" dir="ltr" maxLength={3} required /></label>
            <label>{t(['التاريخ', 'Date'])}<input name="date" type="date" required /></label>
            <label>{t(['سعر الصرف', 'Exchange rate'])}<input name="rate" inputMode="decimal" required /></label>
            <label>{t(['المصدر', 'Source'])}<input name="source" maxLength={80} required /></label>
          </div><button className="button button-solid" disabled={busy}>{t(['حفظ سعر الصرف', 'Save exchange rate'])}</button></form>}
        </details>
        <details><summary>{t(['إعدادات الضرائب', 'Tax configuration'])}</summary>
          <ul>{setup.taxes.map((item) => <li key={item.id}><bdi>{item.code} · {item.percent}%</bdi> · {item.name} · {t(item.inclusive ? ['شاملة', 'Inclusive'] : ['غير شاملة', 'Exclusive'])}</li>)}</ul>
          {admin && <form className="enterprise-form" onSubmit={setupForm('/taxes', (form) => ({
            code: text(form, 'code'), name: text(form, 'name'), percent: text(form, 'percent'),
            active: form.has('active'), inclusive: form.has('inclusive'),
          }))}><div className="enterprise-fields">
            <label>{t(['رمز الضريبة', 'Tax code'])}<input name="code" maxLength={20} required /></label>
            <label>{t(['اسم الضريبة', 'Tax name'])}<input name="name" maxLength={120} required /></label>
            <label>{t(['النسبة المئوية', 'Percent'])}<input name="percent" inputMode="decimal" required /></label>
            <label className="platform-check"><input name="inclusive" type="checkbox" />{t(['شاملة', 'Inclusive'])}</label>
            <label className="platform-check"><input name="active" type="checkbox" defaultChecked />{t(['نشطة', 'Active'])}</label>
          </div><button className="button button-solid" disabled={busy}>{t(['حفظ الضريبة', 'Save tax'])}</button></form>}
        </details>
      </div>}
      {section === 'entries' && <>
        {setup.capabilities.create && openingJournals.length > 0 && <>
          <div className="enterprise-actions"><button ref={openingImportButton} type="button" className="button button-subtle"
            aria-controls={openingImportId} aria-expanded={openingImportCompany === companyPath} disabled={busy}
            onClick={() => setOpeningImportCompany(openingImportCompany === companyPath ? undefined : companyPath)}>
            {t(openingImportTitle)}</button></div>
          {openingImportCompany === companyPath && <CsvImport key={companyPath} id={openingImportId}
            path={'/workspace-api' + companyPath + '/ledger/opening-balances'} filename="opening-balances-template.csv"
            title={openingImportTitle} recordCode={openingImportFields.accountCode} fields={openingImportFields}
            refresh={() => page === 1 ? load() : setPage(1)} close={() => {
              setOpeningImportCompany(undefined); openingImportButton.current?.focus();
            }}
            draft={{
              controls: <>
                <label>{t(['دفتر اليومية الافتتاحي', 'Opening journal'])}<select name="journalId" required>
                  {openingJournals.map(({ id, code, name }) => <option key={id} value={id}>{code} · {name}</option>)}
                </select></label>
                <label>{t(['تاريخ الرصيد الافتتاحي', 'Opening balance date'])}<input name="date" type="date" required /></label>
                <label>{t(['الوصف', 'Description'])}<input name="description" maxLength={250} required /></label>
              </>,
              context: (form) => ({ journalId: text(form, 'journalId'), date: text(form, 'date'), description: text(form, 'description') }),
              totals: ({ problems, totalDebit, totalCredit, currency }) => <>
                <p>{t(['إجمالي المدين', 'Total debit'])} <bdi>{totalDebit} {currency}</bdi> · {t(['إجمالي الدائن', 'Total credit'])} <bdi>{totalCredit} {currency}</bdi></p>
                {problems?.map((problem) => <p className="enterprise-alert" role="alert" key={problem}>{t(openingProblems[problem] ?? [problem, problem])}</p>)}
              </>,
            }} />}
        </>}
        {entries && <div className="enterprise-table-wrap"><table className="enterprise-table">
          <thead><tr><th scope="col">{t(['القيد', 'Entry'])}</th><th scope="col">{t(['الحالة', 'Status'])}</th>
            <th scope="col">{t(['التاريخ', 'Date'])}</th><th scope="col">{t(['الإجراءات', 'Actions'])}</th></tr></thead>
          <tbody>{entries.rows.map((entry) => <tr key={entry.id}>
            <td><details><summary>{entry.number ? entry.number + ' · ' : ''}{entry.description}</summary>
                <ul>{entry.lines.map((line) => <li key={line.position}><bdi>{setup.accounts.find((item) => item.id === line.accountId)?.code ?? ''}</bdi>
                  {line.costCenterId && <span> · <bdi>{setup.centers.find((item) => item.id === line.costCenterId)?.code}</bdi></span>}
                {' · ' + t(['مدين', 'Debit']) + ' '}<bdi>{line.debit}</bdi>{' · ' + t(['دائن', 'Credit']) + ' '}<bdi>{line.credit}</bdi></li>)}</ul>
            </details></td><td>{t(entry.status === 'posted' ? ['مرحل', 'Posted'] : ['مسودة', 'Draft'])}</td><td><bdi>{shortDate(entry.date)}</bdi></td>
            <td className="team-grant">{entry.status === 'draft' ? <>
              {setup.capabilities.update && <button className="enterprise-row-link" type="button" disabled={busy} onClick={(event) => {
                editTrigger.current = event.currentTarget;
                if (edit?.id === entry.id) journalField.current?.focus();
                else begin(entry);
              }}>{t(['تعديل المسودة', 'Edit draft'])}</button>}
              {setup.capabilities.post && <button className="enterprise-row-link" type="button" disabled={busy} onClick={() => {
                if (window.confirm(t(['ترحيل هذا القيد؟', 'Post this ledger entry?']))) void send('/entries/' + entry.id + '/post', {});
              }}>{t(['ترحيل القيد', 'Post entry'])}</button>}
            </> : entry.sourceType === 'inventory' ? <span>{t(['تصحيح القيد من المخزون', 'Correct through Inventory'])}</span>
              : entry.sourceType === 'vendorBill' || entry.sourceType === 'purchaseReturn' ? <span>{t(['تصحيح القيد من المشتريات', 'Correct through Purchasing'])}</span>
              : setup.capabilities.reverse && !entry.reversesId && !entry.reversal && <details><summary>{t(['عكس القيد', 'Reverse entry'])}</summary>
              <form className="enterprise-form" onSubmit={(event) => {
                event.preventDefault();
                const when = text(new FormData(event.currentTarget), 'date');
                if (window.confirm(t(['إنشاء قيد عكسي؟', 'Post a reversing entry?']))) {
                  const requestKey = entry.id + '/' + when;
                  const idempotencyKey = reversals.current.get(requestKey) ?? crypto.randomUUID();
                  reversals.current.set(requestKey, idempotencyKey);
                  void send('/entries/' + entry.id + '/reverse', { date: when, idempotencyKey });
                }
              }}><label>{t(['تاريخ العكس', 'Reversal date'])}<input name="date" type="date" defaultValue={day()} required /></label>
                <button className="button button-subtle" disabled={busy}>{t(['ترحيل العكس', 'Post reversal'])}</button></form>
            </details>}</td>
          </tr>)}
          {entries.rows.length === 0 && <tr><td colSpan={4}>{t(['لا توجد قيود يومية.', 'No journal entries.'])}</td></tr>}
          </tbody>
        </table></div>}
        {entries && entries.total > entries.pageSize && <div className="platform-inline">
          <button type="button" className="button button-subtle" disabled={page === 1} onClick={() => setPage(page - 1)}>{t(['السابق', 'Previous'])}</button>
          <span>{number.format(page)} / {number.format(Math.ceil(entries.total / entries.pageSize))}</span>
          <button type="button" className="button button-subtle" disabled={page * entries.pageSize >= entries.total} onClick={() => setPage(page + 1)}>{t(['التالي', 'Next'])}</button>
        </div>}
        {(setup.capabilities.create || edit) && (setup.journals.length > 0 && setup.accounts.filter((item) => item.active && item.postable).length >= 2
          ? <form className="enterprise-form" aria-label={t(['مسودة قيد', 'Journal draft'])} key={edit?.id ?? 'new'} onSubmit={saveDraft}>
            <h3>{t(edit ? ['تعديل مسودة', 'Edit draft'] : ['قيد جديد', 'New journal entry'])}</h3>
            <div className="enterprise-fields">
              <label>{t(['دفتر اليومية', 'Journal'])}<select ref={journalField} name="journalId" defaultValue={edit?.journalId} required>
                {setup.journals.map((item) => <option value={item.id} key={item.id}>{item.code} · {item.name}</option>)}</select></label>
              <label>{t(['تاريخ القيد', 'Entry date'])}<input type="date" name="date" defaultValue={edit ? shortDate(edit.date) : day()} required /></label>
              <label>{t(['عملة القيد', 'Entry currency'])}<input name="currency" maxLength={3} dir="ltr" defaultValue={edit?.currency ?? setup.baseCurrency} required /></label>
            </div>
            <label>{t(['وصف القيد', 'Entry description'])}<input name="description" defaultValue={edit?.description} maxLength={250} required /></label>
            {lineKeys.map((key, index) => <fieldset className="enterprise-fields ledger-line" key={key}>
              <legend>{t(['البند', 'Line'])} {number.format(index + 1)}</legend>
              <label>{t(['الحساب', 'Account'])}<select name={'account-' + key} defaultValue={edit?.lines[key - 1]?.accountId ?? ''} required>
                <option value="">{t(['اختر حسابًا', 'Select account'])}</option>
                {setup.accounts.filter((item) => item.postable && item.active).map((item) => <option key={item.id} value={item.id}>{item.code} · {item.name}</option>)}
              </select></label>
              <label>{t(['مدين', 'Debit'])}<input name={'debit-' + key} inputMode="decimal" dir="ltr" defaultValue={edit?.lines[key - 1]?.debit} /></label>
              <label>{t(['دائن', 'Credit'])}<input name={'credit-' + key} inputMode="decimal" dir="ltr" defaultValue={edit?.lines[key - 1]?.credit} /></label>
              {setup.centers.length > 0 && <label>{t(['مركز التكلفة', 'Cost center'])}<select name={'center-' + key} defaultValue={edit?.lines[key - 1]?.costCenterId ?? ''}>
                <option value="">—</option>{setup.centers.map((item) => <option key={item.id} value={item.id}>{item.code} · {item.name}</option>)}
              </select></label>}
              {lineKeys.length > 2 && <button className="enterprise-row-link" type="button" onClick={() => setLineKeys((current) => current.filter((item) => item !== key))}>{t(['إزالة البند', 'Remove line'])}</button>}
            </fieldset>)}
            <div className="platform-inline"><button type="button" className="button button-subtle" disabled={lineKeys.length >= 500}
              onClick={() => { const key = nextLine.current++; setLineKeys((current) => [...current, key]); }}>{t(['إضافة بند', 'Add line'])}</button>
              <button type="submit" className="button button-solid" disabled={busy}>{t(['حفظ المسودة', 'Save draft'])}</button>
              {edit && <button type="button" className="button button-subtle" onClick={() => begin()}>{t(['إلغاء', 'Cancel'])}</button>}
            </div>
          </form> : <p>{t(['أضف دفتر يومية وحسابين قابلين للترحيل في الإعدادات أولًا.', 'Add a journal and two postable accounts in Accounting setup first.'])}</p>)}
      </>}
      {section === 'planning' && <FinancialPlanning companyPath={companyPath} setup={setup} busy={busy} send={send} setupForm={setupForm} setNotice={setNotice} />}
      {section === 'reports' && <>
        <form className="platform-inline" onSubmit={(event) => void getReport(event)}>
          <label>{t(['من تاريخ', 'From date'])}<input name="from" type="date" required /></label>
          <label>{t(['إلى تاريخ', 'To date'])}<input name="to" type="date" required /></label>
          <button className="button button-solid" disabled={busy}>{t(['عرض التقارير', 'Run reports'])}</button>
        </form>
        {report && <>
          <h3>{t(['ميزان المراجعة', 'Trial balance'])} · <bdi>{report.currency}</bdi></h3>
          <div className="enterprise-table-wrap"><table className="enterprise-table">
            <thead><tr><th scope="col">{t(['الحساب', 'Account'])}</th><th scope="col">{t(['افتتاحي', 'Opening'])}</th>
              <th scope="col">{t(['مدين', 'Debit'])}</th><th scope="col">{t(['دائن', 'Credit'])}</th><th scope="col">{t(['ختامي', 'Closing'])}</th></tr></thead>
            <tbody>{report.rows.map((row) => <tr key={row.code}><td><bdi>{row.code}</bdi> · {row.name}</td>
              <td><bdi>{row.opening}</bdi></td><td><bdi>{row.debit}</bdi></td><td><bdi>{row.credit}</bdi></td><td><bdi>{row.closing}</bdi></td></tr>)}
              {report.rows.length === 0 && <tr><td colSpan={5}>{t(['لا توجد قيود مرحلة في النطاق.', 'No posted entries in scope.'])}</td></tr>}</tbody>
            <tfoot><tr><th scope="row">{t(['إجمالي الحركة', 'Movement totals'])}</th><td></td><td><bdi>{report.trial.debit}</bdi></td><td><bdi>{report.trial.credit}</bdi></td><td></td></tr></tfoot>
          </table></div>
          <h3>{t(['الأرباح والخسائر', 'Profit and loss'])}</h3>
          <dl className="enterprise-fields"><div><dt>{t(['الإيراد', 'Revenue'])}</dt><dd><bdi>{report.profit.revenue}</bdi></dd></div>
            <div><dt>{t(['المصروفات', 'Expenses'])}</dt><dd><bdi>{report.profit.expenses}</bdi></dd></div>
            <div><dt>{t(['صافي الدخل', 'Net income'])}</dt><dd><bdi>{report.profit.net}</bdi></dd></div></dl>
          <h3>{t(['الميزانية العمومية', 'Balance sheet'])}</h3>
          <dl className="enterprise-fields"><div><dt>{t(['الأصول', 'Assets'])}</dt><dd><bdi>{report.balance.assets}</bdi></dd></div>
            <div><dt>{t(['الالتزامات', 'Liabilities'])}</dt><dd><bdi>{report.balance.liabilities}</bdi></dd></div>
            <div><dt>{t(['حقوق الملكية', 'Equity'])}</dt><dd><bdi>{report.balance.equity}</bdi></dd></div>
            <div><dt>{t(['الأرباح غير المرحلة', 'Unclosed earnings'])}</dt><dd><bdi>{report.balance.earnings}</bdi></dd></div></dl>
          {setup.accounts.length > 0 && <form className="platform-inline" onSubmit={(event) => {
            event.preventDefault(); void getActivity(text(new FormData(event.currentTarget), 'accountId'), 1);
          }}><label>{t(['حساب الأستاذ العام', 'General ledger account'])}<select name="accountId">
            {setup.accounts.map((item) => <option value={item.id} key={item.id}>{item.code} · {item.name}</option>)}
          </select></label><button type="submit" className="button button-subtle" disabled={busy}>{t(['عرض حركة الحساب', 'Show account activity'])}</button></form>}
          {activity && <div className="enterprise-table-wrap"><table className="enterprise-table">
            <caption>{activity.account.name}</caption><thead><tr><th scope="col">{t(['القيد', 'Entry'])}</th>
              <th scope="col">{t(['مدين', 'Debit'])}</th><th scope="col">{t(['دائن', 'Credit'])}</th></tr></thead>
            <tbody>{activity.rows.map((row) => <tr key={row.id}><td><bdi>{shortDate(row.entry.date)} · {row.entry.number}</bdi> · {row.entry.description}</td>
              <td><bdi>{row.baseDebit}</bdi></td><td><bdi>{row.baseCredit}</bdi></td></tr>)}
              {!activity.rows.length && <tr><td colSpan={3}>{t(['لا توجد حركات مرحلة لهذا الحساب.', 'No posted movements for this account.'])}</td></tr>}</tbody>
          </table></div>}
          {activity && activity.total > activity.pageSize && <div className="platform-inline">
            <button type="button" className="button button-subtle" disabled={busy || activity.page === 1} onClick={() => void getActivity(activity.account.id, activity.page - 1)}>{t(['السابق', 'Previous'])}</button>
            <button type="button" className="button button-subtle" disabled={busy || activity.page * activity.pageSize >= activity.total} onClick={() => void getActivity(activity.account.id, activity.page + 1)}>{t(['التالي', 'Next'])}</button>
          </div>}
        </>}
      </>}
    </>}
  </div>;
}

function FinancialPlanning({ companyPath, setup, busy, send, setupForm, setNotice }: {
  companyPath: string; setup: Setup; busy: boolean;
  send: (path: string, data: object, method?: string) => Promise<boolean>;
  setupForm: (path: string, map: (form: FormData) => object) => (event: FormEvent<HTMLFormElement>) => void;
  setNotice: (notice?: 'saved' | number) => void;
}) {
  const { t } = usePreferences();
  const [accountId, setAccountId] = useState('');
  const [budget, setBudget] = useState<BudgetReport>();
  const [cashFlow, setCashFlow] = useState<CashFlow>();
  const [loading, setLoading] = useState(false);
  const selected = setup.accounts.find((item) => item.id === accountId);
  const periods = setup.years.flatMap((year) => year.periods.map((period) => ({ ...period, closed: Boolean(year.closedAt || period.closedAt) })));
  const budgetAccounts = setup.accounts.filter((item) => item.active && item.postable && ['expense', 'revenue'].includes(item.type));
  const options = (items: NamedCode[]) => items.map((item) => <option key={item.id} value={item.id}>{item.code} · {item.name}</option>);
  const periodOptions = (items: Period[]) => items.map((item) => <option key={item.id} value={item.id}>{shortDate(item.start)} – {shortDate(item.end)}</option>);
  const disabled = busy || loading;

  async function get<T>(path: string, params: Record<string, string>, update: (value?: T) => void) {
    setLoading(true);
    setNotice();
    update();
    try {
      update(await request<T>(companyPath, path + '?' + new URLSearchParams(params)));
    } catch (error) {
      setNotice(error instanceof LedgerRequestError ? error.status : 500);
    } finally { setLoading(false); }
  }

  return <div className="enterprise-stack">
    <section className="enterprise-stack">
      <h3>{t(['مجموعات الحسابات ومراكز التكلفة', 'Account groups and cost centers'])}</h3>
      <div className="enterprise-fields">
        <div><h4>{t(['مجموعات الحسابات', 'Account groups'])}</h4><ul>{setup.groups.map((item) => <li key={item.id}><bdi>{item.code}</bdi> · {item.name}</li>)}</ul></div>
        <div><h4>{t(['مراكز التكلفة', 'Cost centers'])}</h4><ul>{setup.centers.map((item) => <li key={item.id}><bdi>{item.code}</bdi> · {item.name}</li>)}</ul></div>
      </div>
      {setup.capabilities.admin && <>
        <form className="enterprise-form" aria-label={t(['إنشاء مجموعة', 'Create account group'])} onSubmit={setupForm('/groups', (form) => ({
          code: text(form, 'code'), name: text(form, 'name'), type: text(form, 'type'),
        }))}><div className="enterprise-fields">
          <label>{t(['الرمز', 'Code'])}<input name="code" maxLength={20} required /></label>
          <label>{t(['الاسم', 'Name'])}<input name="name" maxLength={120} required /></label>
          <label>{t(['نوع الحساب', 'Account type'])}<select name="type">{Object.entries(accountTypes).map(([key, label]) =>
            <option value={key} key={key}>{t(label)}</option>)}</select></label>
        </div><button className="button button-solid" disabled={disabled}>{t(['إنشاء مجموعة', 'Create account group'])}</button></form>
        <form className="enterprise-form" aria-label={t(['إنشاء مركز تكلفة', 'Create cost center'])} onSubmit={setupForm('/cost-centers', (form) => ({
          code: text(form, 'code'), name: text(form, 'name'),
        }))}><div className="enterprise-fields">
          <label>{t(['الرمز', 'Code'])}<input name="code" maxLength={20} required /></label>
          <label>{t(['الاسم', 'Name'])}<input name="name" maxLength={120} required /></label>
        </div><button className="button button-solid" disabled={disabled}>{t(['إنشاء مركز تكلفة', 'Create cost center'])}</button></form>
        {setup.accounts.length > 0 && <form className="enterprise-form" aria-label={t(['تصنيف الحساب', 'Classify account'])} onSubmit={(event) => {
          event.preventDefault();
          const values = new FormData(event.currentTarget);
          void send('/accounts/' + accountId + '/classification', { groupId: text(values, 'groupId') || null, cashFlowClass: text(values, 'cashFlowClass') || null }, 'PATCH');
        }}><div className="enterprise-fields">
          <label>{t(['الحساب', 'Account'])}<select value={accountId} onChange={(event) => setAccountId(event.target.value)} required>
            <option value="">—</option>{options(setup.accounts)}</select></label>
          {selected && <div className="enterprise-fields" key={selected.id}>
            <label>{t(['المجموعة', 'Account group'])}<select name="groupId" defaultValue={selected.groupId ?? ''}>
              <option value="">—</option>{options(setup.groups.filter((item) => item.type === selected.type))}</select></label>
            <label>{t(['تصنيف التدفق النقدي', 'Cash-flow category'])}<select name="cashFlowClass" defaultValue={selected.cashFlowClass ?? ''}>
              <option value="">{t(cashFlowLabels.unclassified)}</option>
              {(['operating', 'investing', 'financing'] as const).map((key) => <option value={key} key={key}>{t(cashFlowLabels[key])}</option>)}
            </select></label>
          </div>}
        </div><button className="button button-solid" disabled={disabled || !selected}>{t(['حفظ التصنيف', 'Save classification'])}</button></form>}
      </>}
    </section>
    <section className="enterprise-stack">
      <h3>{t(['الموازنات', 'Budgets'])} · <bdi>{setup.baseCurrency}</bdi></h3>
      {setup.capabilities.admin && budgetAccounts.length > 0 && periods.some((item) => !item.closed) && <form className="enterprise-form"
        aria-label={t(['حفظ الموازنة', 'Save budget'])} onSubmit={(event) => {
          event.preventDefault();
          const values = new FormData(event.currentTarget);
          const periodId = text(values, 'periodId');
          void send('/budgets', { periodId, ledgerAccountId: text(values, 'accountId'), costCenterId: text(values, 'centerId') || null,
            amount: text(values, 'amount') }).then((saved) => { if (saved) void get<BudgetReport>('/budgets', { periodId }, setBudget); });
        }}><div className="enterprise-fields">
          <label>{t(['الفترة المالية', 'Fiscal period'])}<select name="periodId" required>{periodOptions(periods.filter((item) => !item.closed))}</select></label>
          <label>{t(['الحساب', 'Account'])}<select name="accountId" required>{options(budgetAccounts)}</select></label>
          <label>{t(['مركز التكلفة', 'Cost center'])}<select name="centerId"><option value="">{t(['كل الشركة', 'Company-wide'])}</option>{options(setup.centers)}</select></label>
          <label>{t(['المبلغ المخطط', 'Budget amount'])}<input name="amount" inputMode="decimal" dir="ltr" required /></label>
        </div><button className="button button-solid" disabled={disabled}>{t(['حفظ الموازنة', 'Save budget'])}</button></form>}
      {periods.length > 0 && <form className="platform-inline" aria-label={t(['تقرير الموازنة', 'Budget report'])} onSubmit={(event) => {
        event.preventDefault();
        void get<BudgetReport>('/budgets', { periodId: text(new FormData(event.currentTarget), 'periodId') }, setBudget);
      }}><label>{t(['الفترة المالية', 'Fiscal period'])}<select name="periodId" required>{periodOptions(periods)}</select></label>
        <button className="button button-subtle" disabled={disabled}>{t(['عرض الموازنة والفعلية', 'Show budget versus actual'])}</button></form>}
      {budget && <div className="enterprise-table-wrap"><table className="enterprise-table">
        <caption>{t(['الموازنة مقارنة بالفعلية', 'Budget versus actual'])} · <bdi>{budget.currency}</bdi></caption>
        <thead><tr>{([['الحساب', 'Account'], ['مركز التكلفة', 'Cost center'], ['الموازنة', 'Budget'], ['الفعلي', 'Actual'], ['الفرق', 'Variance']] as Text[])
          .map((label) => <th scope="col" key={label[1]}>{t(label)}</th>)}</tr></thead>
        <tbody>{budget.rows.map((row) => <tr key={row.id}><td><bdi>{row.code}</bdi> · {row.name}</td>
          <td>{row.center ?? t(['كل الشركة', 'Company-wide'])}</td><td><bdi>{row.budget}</bdi></td><td><bdi>{row.actual}</bdi></td><td><bdi>{row.variance}</bdi></td></tr>)}
          {budget.rows.length === 0 && <tr><td colSpan={5}>{t(['لا توجد موازنات لهذه الفترة.', 'No budgets for this period.'])}</td></tr>}</tbody>
      </table></div>}
    </section>
    <section className="enterprise-stack">
      <h3>{t(['التدفقات النقدية', 'Cash flow'])}</h3>
      <form className="platform-inline" onSubmit={(event) => {
        event.preventDefault();
        const values = new FormData(event.currentTarget);
        void get<CashFlow>('/cash-flow', { from: text(values, 'from'), to: text(values, 'to') }, setCashFlow);
      }}><label>{t(['من تاريخ', 'From date'])}<input name="from" type="date" required /></label>
        <label>{t(['إلى تاريخ', 'To date'])}<input name="to" type="date" required /></label>
        <button className="button button-solid" disabled={disabled}>{t(['عرض التدفقات النقدية', 'Run cash-flow report'])}</button></form>
      {cashFlow && <dl className="enterprise-fields" aria-label={t(['التدفقات النقدية', 'Cash flow'])}>
        {(Object.keys(cashFlowLabels) as (keyof typeof cashFlowLabels)[]).map((key) => <div key={key}>
          <dt>{t(cashFlowLabels[key])}</dt><dd><bdi>{cashFlow[key]} {cashFlow.currency}</bdi></dd></div>)}
      </dl>}
    </section>
  </div>;
}
