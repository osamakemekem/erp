'use client';

import { useCallback,useEffect,useState,type FormEvent } from 'react';
import type { Text } from '@erp/i18n';
import { usePreferences } from './index';

const datasetNames = { finance: ['دفتر الأستاذ','General ledger'],sales: ['المبيعات','Sales'],purchases: ['المشتريات','Purchases'],
  warehouse: ['مواقع المستودعات','Warehouse locations'],inventory: ['تقييم المخزون','Inventory valuation'],pos: ['نقطة البيع','Point of sale'],
  crm: ['فرص المبيعات','CRM opportunities'],payroll: ['الرواتب','Payroll'],assets: ['الأصول','Fixed assets'],projects: ['المشروعات','Projects'],
  manufacturing: ['التصنيع','Manufacturing'],treasury: ['الخزينة','Treasury'],tax: ['ضريبة المبيعات والمشتريات','Sales and purchase tax'] } satisfies Record<string,Text>;
const groupNames = { none: ['تفاصيل','Detail'],code: ['الرمز','Code'],status: ['الحالة','Status'],month: ['الشهر','Month'],branch: ['الفرع','Branch'] } satisfies Record<string,Text>;
const sortNames = { date: ['التاريخ','Date'],code: groupNames.code,amount: ['القيمة','Amount'],quantity: ['الكمية','Quantity'],count: ['العدد','Count'] } satisfies Record<string,Text>;
type Definition = { dataset: keyof typeof datasetNames; branchId: string | null; from: string | null;to: string | null;search: string;
  status: string; group: keyof typeof groupNames; sort: keyof typeof sortNames; direction: 'asc' | 'desc'; bucket?: string };
type Result = { rows: Array<{ id?: string; bucket?: string; code?: string; label?: string; status?: string; date?: string | null;
  count?: number; amount: string | null; quantity: string | null }>;total: number;currency: string;
  totals: { count: number;amount: string | null;quantity: string | null } };
type Saved = { id: string;name: string;definition: Definition;pinned: boolean;scheduleHour: number | null };
type Setup = { datasets: { id: Definition['dataset'];branch: boolean;comparable: boolean }[];branches: { id: string;name: string }[];saved: Saved[] };
type PeriodTotals = { currency: string;primary: Result['totals'];comparison: Result['totals'];delta: Result['totals'] };
type PeriodComparison = PeriodTotals & { definition: Definition;from: string;to: string;branchId: string | null };
type Run = { id: string;status: 'running' | 'complete' | 'failed';scheduledDay: string;errorCode: string | null };

const initial: Definition = { dataset: 'finance',branchId: null,from: null,to: null,search: '',status: '',group: 'none',sort: 'date',direction: 'desc' };

export function AnalyticsWorkspace({ companyPath }: { companyPath: string }) {
  const { t } = usePreferences();
  const base = '/workspace-api' + companyPath + '/analytics';
  const [setup,setSetup] = useState<Setup>();
  const [definition,setDefinition] = useState(initial);
  const [active,setActive] = useState<Definition>();
  const [result,setResult] = useState<Result>();
  const [comparison,setComparison] = useState<PeriodComparison>();
  const [page,setPage] = useState(1);
  const [savedId,setSavedId] = useState<string>();
  const [name,setName] = useState('');
  const [pinned,setPinned] = useState(false);
  const [hour,setHour] = useState('');
  const [runs,setRuns] = useState<Run[]>([]);
  const [widgetTotals,setWidgetTotals] = useState<Record<string,Result['totals']>>({});
  const [error,setError] = useState(false);
  const [busy,setBusy] = useState(false);
  const send = useCallback(async (path: string,method = 'GET',body?: object) => {
    const response = await fetch(base + path,{ method,cache: 'no-store',
      ...(body && { headers: { 'Content-Type': 'application/json' },body: JSON.stringify(body) }) });
    if (!response.ok) throw new Error('Analytics request failed');
    return response;
  },[base]);
  const reload = useCallback(async () => setSetup(await (await send('/setup')).json() as Setup),[send]);
  useEffect(() => { void reload().catch(() => setError(true)); },[reload]);
  useEffect(() => {
    const items = setup?.saved.filter((item) => item.pinned).slice(0,6) ?? [];
    void Promise.allSettled(items.map(async ({ id,definition }) => {
      const reply = await send('/preview','POST',{ definition,page: 1 });
      return [id,(await reply.json() as Result).totals] as const;
    })).then((values) => setWidgetTotals(Object.fromEntries(values.flatMap((item) => item.status === 'fulfilled' ? [item.value] : []))));
  },[setup,send]);

  async function execute(target: Definition,nextPage = 1) {
    setBusy(true);setError(false);setComparison(undefined);
    try {
      const response = await send('/preview','POST',{ definition: target,page: nextPage });
      setResult(await response.json() as Result);setActive(target);setPage(nextPage);
    } catch { setError(true); }
    finally { setBusy(false); }
  }
  async function compare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!active?.from || !active.to) return;
    const data = new FormData(event.currentTarget);
    const branchId = String(data.get('branchId') ?? '') || undefined;
    const period = { from: String(data.get('from')),to: String(data.get('to')),branchId };
    setBusy(true);setError(false);setComparison(undefined);
    try {
      const response = await send('/compare','POST',{ definition: active,comparison: period });
      setComparison({ ...(await response.json() as PeriodTotals),definition: active,...period,branchId: branchId ?? active.branchId });
    } catch { setError(true); }
    finally { setBusy(false); }
  }
  function loadSaved(item: Saved) {
    setSavedId(item.id);setName(item.name);setPinned(item.pinned);setHour(item.scheduleHour?.toString() ?? '');
    setDefinition(item.definition);setRuns([]);void execute(item.definition);
  }
  async function save(event: FormEvent) {
    event.preventDefault();setBusy(true);setError(false);
    try {
      const path = savedId ? '/saved/' + savedId : '/saved';
      const response = await send(path,savedId ? 'PATCH' : 'POST',{ name,definition,pinned,scheduleHour: hour === '' ? null : Number(hour) });
      setSavedId((await response.json() as Saved).id);await reload();
    } catch { setError(true); }
    finally { setBusy(false); }
  }
  async function download(format: string) {
    if (!active) return;
    setError(false);
    try {
      const response = await send('/export','POST',{ definition: active,format });
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');link.href = url;link.download = 'erp-report.' + format;link.click();
      setTimeout(() => URL.revokeObjectURL(url),1000);
    } catch { setError(true); }
  }

  const branchAllowed = setup?.datasets.find((item) => item.id === definition.dataset)?.branch;
  const activeDataset = setup?.datasets.find((item) => item.id === active?.dataset);
  const branchSuffix = (id: string | null) => activeDataset?.branch ? ' · ' + (id
    ? setup?.branches.find((branch) => branch.id === id)?.name ?? '—' : t(['كل الفروع المتاحة','All branches'])) : '';
  const grouped = active && active.group !== 'none' && active.bucket === undefined;
  return <div className="enterprise-stack">
    {error && <p role="alert">{t(['تعذر تنفيذ التقرير.','The report could not be completed.'])}</p>}
    {!!setup?.saved.some((item) => item.pinned) && <section className="enterprise-fields" aria-label={t(['لوحة التقارير','Report dashboard'])}>
      {setup.saved.filter((item) => item.pinned).slice(0,6).map((item) => <article key={item.id} className="enterprise-stack">
        <button className="enterprise-row-link" type="button" onClick={() => loadSaved(item)}>{item.name}</button>
        {widgetTotals[item.id] && <p><bdi>{widgetTotals[item.id]?.amount ?? widgetTotals[item.id]?.count}</bdi></p>}
      </article>)}
    </section>}
    {setup && <>
      <label>{t(['التقارير المحفوظة','Saved reports'])}<select value={savedId ?? ''} onChange={(event) => {
        const item = setup.saved.find(({ id }) => id === event.target.value);
        if (item) loadSaved(item);
        else { setSavedId(undefined);setName('');setPinned(false);setHour('');setRuns([]); }
      }}><option value="">{t(['تقرير جديد','New report'])}</option>{setup.saved.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label>
      <form className="enterprise-form" aria-label={t(['منشئ التقارير','Report builder'])} onSubmit={(event) => { event.preventDefault();void execute(definition); }}>
        <div className="enterprise-fields">
          <label>{t(['مصدر البيانات','Dataset'])}<select value={definition.dataset} onChange={(event) => setDefinition({ ...definition,
            dataset: event.target.value as Definition['dataset'],branchId: null,group: 'none',bucket: undefined })}>
            {setup.datasets.map(({ id }) => <option key={id} value={id}>{t(datasetNames[id])}</option>)}</select></label>
          {branchAllowed && <label>{t(groupNames.branch)}<select aria-label={t(groupNames.branch)} value={definition.branchId ?? ''}
            onChange={(event) => setDefinition({ ...definition,branchId: event.target.value || null })}>
            <option value="">{t(['كل الفروع المتاحة','All branches'])}</option>{setup.branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>}
          <label>{t(['من تاريخ','From date'])}<input type="date" value={definition.from ?? ''} onChange={(event) => setDefinition({ ...definition,from: event.target.value || null })} /></label>
          <label>{t(['إلى تاريخ','To date'])}<input type="date" value={definition.to ?? ''} onChange={(event) => setDefinition({ ...definition,to: event.target.value || null })} /></label>
          <label>{t(['بحث','Search'])}<input type="search" value={definition.search} maxLength={120} onChange={(event) => setDefinition({ ...definition,search: event.target.value })} /></label>
          <label>{t(groupNames.status)}<input value={definition.status} maxLength={120} onChange={(event) => setDefinition({ ...definition,status: event.target.value })} /></label>
          <label>{t(['التجميع','Group by'])}<select value={definition.group} onChange={(event) => setDefinition({ ...definition,group: event.target.value as Definition['group'],bucket: undefined })}>
            {(Object.keys(groupNames) as Definition['group'][]).filter((group) => group !== 'branch' || branchAllowed)
              .map((group) => <option value={group} key={group}>{t(groupNames[group])}</option>)}</select></label>
          <label>{t(['الترتيب','Sort by'])}<select value={definition.sort} onChange={(event) => setDefinition({ ...definition,sort: event.target.value as Definition['sort'] })}>
            {(Object.keys(sortNames) as Definition['sort'][]).map((sort) => <option value={sort} key={sort}>{t(sortNames[sort])}</option>)}</select></label>
          <label>{t(['اتجاه الترتيب','Sort direction'])}<select value={definition.direction} onChange={(event) => setDefinition({ ...definition,direction: event.target.value as Definition['direction'] })}>
            <option value="desc">{t(['تنازلي','Descending'])}</option><option value="asc">{t(['تصاعدي','Ascending'])}</option></select></label>
        </div><button type="submit" className="button button-solid" disabled={busy}>{t(['تشغيل التقرير','Run report'])}</button>
      </form>
      <form className="enterprise-form" aria-label={t(['حفظ التقرير','Save report'])} onSubmit={(event) => void save(event)}>
        <div className="enterprise-fields"><label>{t(['اسم التقرير','Report name'])}<input required value={name} maxLength={120} onChange={(event) => setName(event.target.value)} /></label>
          <label>{t(['ساعة التشغيل اليومية بتوقيت UTC','Daily schedule hour UTC'])}<input type="number" min={0} max={23} value={hour} onChange={(event) => setHour(event.target.value)} /></label>
          <label><input type="checkbox" checked={pinned} onChange={(event) => setPinned(event.target.checked)} />{t(['تثبيت في اللوحة','Pin to dashboard'])}</label></div>
        <div className="platform-inline"><button type="submit" className="button button-subtle" disabled={busy}>{t(['حفظ التقرير','Save report'])}</button>
          {savedId && <button type="button" className="button button-subtle" onClick={() => void send('/saved/' + savedId + '/runs')
            .then((reply) => reply.json() as Promise<Run[]>).then(setRuns).catch(() => setError(true))}>{t(['سجل التشغيل','Run history'])}</button>}</div>
      </form>
      {!!runs.length && <ul>{runs.map((run) => <li key={run.id}><bdi>{run.scheduledDay.slice(0,10)} · {run.status}</bdi>
        {run.status === 'complete' && ['csv','xlsx','pdf'].map((format) => <a key={format} className="button button-subtle" href={base + '/runs/' + run.id + '/export?format=' + format}>{format.toUpperCase()}</a>)}</li>)}</ul>}
    </>}
    {result && active && <>
      <div className="platform-inline"><bdi>{result.totals.count} · {result.totals.amount ?? '—'} {result.currency}</bdi>
        {['csv','xlsx','pdf'].map((format) => <button type="button" className="button button-subtle" key={format} onClick={() => void download(format)}>{format.toUpperCase()}</button>)}
        {active.bucket !== undefined && <button type="button" className="button button-subtle" onClick={() => void execute({ ...active,bucket: undefined })}>{t(['العودة إلى المجموعات','Back to groups'])}</button>}
      </div>
      {active.from && active.to && activeDataset?.comparable &&
        <form className="enterprise-fields" aria-label={t(['مقارنة فترات التقرير','Compare report periods'])} onSubmit={(event) => void compare(event)}>
          <label>{t(['بداية فترة المقارنة','Comparison from'])}<input type="date" name="from" required /></label>
          <label>{t(['نهاية فترة المقارنة','Comparison through'])}<input type="date" name="to" required /></label>
          {activeDataset.branch && (active.group !== 'branch' || active.bucket === undefined) && <label>
            {t(['فرع المقارنة','Comparison branch'])}<select aria-label={t(['فرع المقارنة','Comparison branch'])} name="branchId">
              <option value="">{t(['نفس نطاق الفرع','Same branch scope'])}</option>
              {setup?.branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
            </select>
          </label>}
          <button type="submit" className="button button-subtle" disabled={busy}>{t(['مقارنة الفترات','Compare periods'])}</button>
        </form>}
      {comparison?.definition === active && <div className="enterprise-table-wrap" tabIndex={0} role="region"
        aria-label={t(['مبالغ المقارنة','Comparison amounts'])}><table className="enterprise-table" aria-label={t(['مقارنة الفترات','Period comparison'])}>
        <thead><tr><th scope="col">{t(['الفترة','Period'])}</th><th scope="col">{t(sortNames.count)}</th>
          <th scope="col">{t(sortNames.amount)}</th></tr></thead>
        <tbody>{([
          [t(['الفترة الحالية','Report period']) + ' · ' + active.from + ' – ' + active.to + branchSuffix(active.branchId), comparison.primary],
          [t(['فترة المقارنة','Comparison period']) + ' · ' + comparison.from + ' – ' + comparison.to + branchSuffix(comparison.branchId), comparison.comparison],
          [t(['الفرق','Change']), comparison.delta],
        ] as [string, Result['totals']][]).map(([label, totals]) => <tr key={label}><th scope="row">{label}</th>
          <td><bdi>{totals.count}</bdi></td><td><bdi>{totals.amount === null ? '—' : totals.amount + ' ' + comparison.currency}</bdi></td>
        </tr>)}</tbody>
      </table></div>}
      <div className="enterprise-table-wrap" tabIndex={0} role="region" aria-label={t(['بيانات التقرير','Report data'])}>
        <table className="enterprise-table" aria-label={t(['نتائج التقرير','Report results'])}>
        <thead><tr>{(grouped ? [groupNames[active.group],sortNames.count,sortNames.amount,sortNames.quantity]
          : [sortNames.date,groupNames.code,['الوصف','Description'],groupNames.status,sortNames.amount,sortNames.quantity] as Text[])
          .map((label) => <th key={label[1]} scope="col">{t(label)}</th>)}</tr></thead>
        <tbody>{result.rows.map((row) => <tr key={row.id ?? row.bucket}>
          {grouped ? <><td><button type="button" className="enterprise-row-link" onClick={() => void execute({ ...active,bucket: row.bucket ?? '' })}>
            {row.bucket || '—'}</button></td><td>{row.count}</td></> : <><td>{row.date ?? '—'}</td><td>{row.code}</td><td>{row.label}</td><td>{row.status}</td></>}
          <td><bdi>{row.amount ?? '—'}</bdi></td><td><bdi>{row.quantity ?? '—'}</bdi></td></tr>)}</tbody>
      </table></div>
      {result.total > 50 && <div className="platform-inline"><button type="button" disabled={busy || page === 1} onClick={() => void execute(active,page - 1)}>{t(['السابق','Previous'])}</button>
        <button type="button" disabled={busy || page * 50 >= result.total} onClick={() => void execute(active,page + 1)}>{t(['التالي','Next'])}</button></div>}
    </>}
  </div>;
}
