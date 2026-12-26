'use client';

import { useEffect, useId, useState, type FormEvent } from 'react';
import type { Text } from '@erp/i18n';
import { usePreferences } from './index';

type Option = { id: string; code?: string; name: string };
type Account = Option & { type: 'asset' | 'liability' | 'expense' | 'equity' };
type Branch = Option & { admin: boolean; write: boolean; post: boolean };
type Category = Option & { reserveAccountId: string | null };
type Location = Option & { branchId: string };
type Asset = Option & { status: keyof typeof statuses; serial: string | null; location: Location; category: Category; acquisitionDate: string;
  inServiceOn: string | null; disposedOn: string | null; gross: string; accumulated: string; residual: string; serviceEndsOn: string | null };
type Activity = { id: string; kind: keyof typeof eventNames; date: string; reference: string; amount: string;
  detail: { provider?: string; notes?: string; fromName?: string; toName?: string; gainOrLoss?: string; fairValue?: string };
  ledgerEntry: { number: string } | null };
type Schedule = { from: string; through: string; amount: string; bookValue: string };
type Page = { rows: Asset[]; total: number; pageSize: number };
type Detail = { row: Asset; events: Activity[]; schedule: Schedule[]; bookValue: string };
type Setup = { baseCurrency: string; timeZone: string; categories: Category[]; locations: Location[];
  accounts: Account[]; journals: Option[]; branches: Branch[]; admin: boolean; revalue: boolean };
type Editor = 'category' | 'location' | 'acquire' | 'capitalize' | 'depreciate' | 'transfer' | 'maintenance' | 'dispose' | 'revalue';

const statuses = { acquired: ['تم الاقتناء', 'Acquired'], inService: ['في الخدمة', 'In service'], disposed: ['تم الاستبعاد', 'Disposed'] } satisfies Record<string, Text>;
const eventNames = {
  acquisition: ['اقتناء', 'Acquisition'], capitalization: ['رسملة', 'Capitalization'], depreciation: ['إهلاك', 'Depreciation'],
  transfer: ['نقل', 'Transfer'], maintenance: ['صيانة', 'Maintenance'], disposal: ['استبعاد', 'Disposal'],
  sale: ['بيع', 'Sale'], revaluation: ['إعادة تقييم', 'Revaluation'],
} satisfies Record<string, Text>;
const editorNames = {
  category: ['إضافة فئة', 'Add category'], location: ['إضافة موقع', 'Add location'], acquire: ['تسجيل اقتناء', 'Record acquisition'],
  capitalize: ['رسملة الأصل', 'Capitalize asset'], depreciate: ['ترحيل الإهلاك', 'Post depreciation'], transfer: ['نقل الأصل', 'Transfer asset'],
  maintenance: ['تسجيل صيانة', 'Record maintenance'], dispose: ['استبعاد أو بيع', 'Dispose or sell'], revalue: ['إعادة تقييم فئة', 'Revalue category'],
} satisfies Record<Editor, Text>;
const text = (data: FormData, name: string) => String(data.get(name) ?? '').trim();
const decimal = '[0-9]{1,16}([.][0-9]{1,4})?';

function Select({ name, label, items, required = true, onChange }: {
  name: string; label: Text; items: Option[]; required?: boolean; onChange?: (id: string) => void;
}) {
  const { t } = usePreferences();
  const id = useId();
  return <label htmlFor={id}><span>{t(label)}</span><select id={id} name={name} aria-label={t(label)} defaultValue="" required={required}
    onChange={onChange ? (event) => onChange(event.target.value) : undefined}>
    <option value="">—</option>{items.map((item) => <option key={item.id} value={item.id}>{item.code ? item.code + ' · ' : ''}{item.name}</option>)}
  </select></label>;
}

function Amount({ name, label, value, required = true }: { name: string; label: Text; value?: string; required?: boolean }) {
  const { t } = usePreferences();
  return <label>{t(label)}<input name={name} inputMode="decimal" pattern={decimal} defaultValue={value} required={required} dir="ltr" /></label>;
}

class AssetRequestError extends Error {
  constructor(readonly status: number) { super('Asset request failed'); }
}

async function json<T>(path: string, signal?: AbortSignal, command?: { method: 'POST' | 'PATCH'; body: object }): Promise<T> {
  const response = await fetch(path, { signal, method: command?.method, cache: 'no-store',
    headers: command ? { 'Content-Type': 'application/json' } : undefined, body: command ? JSON.stringify(command.body) : undefined });
  if (!response.ok) throw new AssetRequestError(response.status);
  return response.json();
}

function AssetEditor({ mode, setup, detail, path, busy, save, cancel }: {
  mode: Editor; setup: Setup; detail?: Detail; path: string; busy: boolean;
  save: (path: string, method: 'POST' | 'PATCH', data: object) => void; cancel: () => void;
}) {
  const { t } = usePreferences();
  const [requestId] = useState(() => crypto.randomUUID());
  const [categoryId, setCategoryId] = useState('');
  const [valuationAssets, setValuationAssets] = useState<Asset[]>();
  const [valuationError, setValuationError] = useState(false);
  const row = detail?.row;
  const writable = setup.locations.filter((item) => setup.branches.some((branch) => branch.id === item.branchId && branch.write));
  const accountOptions = (...types: Account['type'][]) => setup.accounts.filter((item) => types.includes(item.type));
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: setup.timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

  useEffect(() => {
    if (mode !== 'revalue' || !categoryId) return;
    const controller = new AbortController();
    async function load() {
      const endpoint = path + '/records?' + new URLSearchParams({ categoryId });
      const first = await json<Page>(endpoint, controller.signal);
      const rows = [...first.rows];
      for (let page = 2; rows.length < first.total; page += 1) {
        const result = await json<Page>(endpoint + '&page=' + page, controller.signal);
        if (!result.rows.length) break;
        rows.push(...result.rows);
      }
      setValuationAssets(rows.filter((asset) => asset.status === 'inService'));
    }
    void load().catch(() => { if (!controller.signal.aborted) setValuationError(true); });
    return () => controller.abort();
  }, [categoryId, mode, path]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = text(form, 'name');
    const code = text(form, 'code');
    if (mode === 'category') {
      save('/categories', 'POST', { name, code, journalId: text(form, 'journalId'), assetAccountId: text(form, 'assetAccountId'),
        accumulatedAccountId: text(form, 'accumulatedAccountId'), expenseAccountId: text(form, 'expenseAccountId'),
        resultAccountId: text(form, 'resultAccountId'), reserveAccountId: text(form, 'reserveAccountId') || null,
        revaluationAccountId: text(form, 'revaluationAccountId') || null });
      return;
    }
    if (mode === 'location') { save('/locations', 'POST', { name, code, branchId: text(form, 'branchId') }); return; }
    const header = { date: text(form, 'date'), reference: text(form, 'reference'), idempotencyKey: requestId };
    if (mode === 'acquire') {
      save('/records', 'POST', { ...header, name, code, serial: text(form, 'serial') || null, categoryId: text(form, 'categoryId'),
        locationId: text(form, 'locationId'), cost: text(form, 'cost'), residual: text(form, 'residual'), usefulMonths: Number(text(form, 'usefulMonths')) });
      return;
    }
    if (mode === 'revalue') {
      save('/revaluations', 'POST', { ...header, categoryId, values: valuationAssets?.map(({ id }) => ({
        assetId: id, fairValue: text(form, id), residual: text(form, id + '-residual') || undefined,
      })) });
      return;
    }
    if (!row) return;
    const data = {
      capitalize: { offsetAccountId: text(form, 'offsetAccountId') },
      depreciate: {},
      transfer: { locationId: text(form, 'locationId') },
      maintenance: { provider: text(form, 'provider') || null, cost: text(form, 'cost'), notes: text(form, 'notes') },
      dispose: { proceeds: text(form, 'proceeds'), proceedsAccountId: text(form, 'proceedsAccountId') || null },
    }[mode];
    save('/records/' + row.id + '/' + mode, 'PATCH', { ...header, ...data });
  }

  return <form className="enterprise-form" aria-label={t(editorNames[mode])} onSubmit={submit}>
    <div className="enterprise-fields">
      {(mode === 'category' || mode === 'location' || mode === 'acquire') && <>
        <label>{t(['الرمز', 'Code'])}<input name="code" maxLength={24} required /></label>
        <label>{t(['الاسم', 'Name'])}<input name="name" maxLength={mode === 'acquire' ? 160 : 120} required /></label>
      </>}
      {mode !== 'category' && mode !== 'location' && <>
        <label>{t(['التاريخ', 'Date'])}<input name="date" type="date" required
          defaultValue={mode === 'depreciate' ? detail?.schedule[0]?.through : today} /></label>
        <label>{t(['المرجع', 'Reference'])}<input name="reference" maxLength={96} required /></label>
      </>}
      {mode === 'category' && <>
        <Select name="journalId" label={['دفتر اليومية', 'General journal']} items={setup.journals} />
        <Select name="assetAccountId" label={['حساب الأصل', 'Asset account']} items={accountOptions('asset')} />
        <Select name="accumulatedAccountId" label={['مجمع الإهلاك', 'Accumulated depreciation account']} items={accountOptions('asset')} />
        <Select name="expenseAccountId" label={['مصروف الإهلاك', 'Depreciation expense account']} items={accountOptions('expense')} />
        <Select name="resultAccountId" label={['حساب نتيجة الاستبعاد', 'Disposal result account']} items={accountOptions('expense')} />
        <Select name="reserveAccountId" label={['احتياطي إعادة التقييم', 'Revaluation reserve account']} items={accountOptions('equity')} required={false} />
        <Select name="revaluationAccountId" label={['حساب نتيجة إعادة التقييم', 'Revaluation result account']} items={accountOptions('expense')} required={false} />
      </>}
      {mode === 'location' && <Select name="branchId" label={['الفرع', 'Branch']} items={setup.branches.filter((branch) => branch.admin)} />}
      {mode === 'acquire' && <>
        <Select name="categoryId" label={['الفئة', 'Category']} items={setup.categories} />
        <Select name="locationId" label={['الموقع', 'Location']} items={writable} />
        <label>{t(['الرقم التسلسلي', 'Serial number'])}<input name="serial" maxLength={96} /></label>
        <Amount name="cost" label={['تكلفة الاقتناء', 'Acquisition cost']} />
        <Amount name="residual" label={['القيمة المتبقية', 'Residual value']} value="0" />
        <label>{t(['العمر النافع بالأشهر', 'Useful life in months'])}<input type="number" name="usefulMonths" min="1" max="600" required /></label>
      </>}
      {mode === 'capitalize' && <Select name="offsetAccountId" label={['الحساب المقابل', 'Offset account']} items={accountOptions('asset','liability')} />}
      {mode === 'transfer' && <Select name="locationId" label={['الموقع الجديد', 'Destination location']} items={writable.filter((item) => item.id !== row?.location.id)} />}
      {mode === 'maintenance' && <>
        <label>{t(['مقدم الخدمة', 'Service provider'])}<input name="provider" maxLength={120} /></label>
        <Amount name="cost" label={['تكلفة الصيانة', 'Maintenance cost']} value="0" />
        <label>{t(['ملاحظات', 'Notes'])}<textarea name="notes" maxLength={1000} required /></label>
      </>}
      {mode === 'dispose' && <>
        <Amount name="proceeds" label={['حصيلة البيع', 'Sale proceeds']} value="0" />
        <Select name="proceedsAccountId" label={['حساب الحصيلة', 'Proceeds account']} items={accountOptions('asset')} required={false} />
      </>}
      {mode === 'revalue' && <Select name="categoryId" label={['الفئة', 'Category']} items={setup.categories.filter((item) => item.reserveAccountId)}
        onChange={(id) => { setCategoryId(id); setValuationAssets(undefined); setValuationError(false); }} />}
    </div>
    {mode === 'revalue' && valuationAssets?.map((asset) => <fieldset key={asset.id} className="enterprise-fields">
      <legend>{asset.code} · {asset.name}</legend>
      <Amount name={asset.id} label={['القيمة العادلة', 'Fair value']} />
      <Amount name={asset.id + '-residual'} label={['القيمة المتبقية الجديدة', 'Revised residual value']} required={false} />
    </fieldset>)}
    {valuationError && <p role="alert">{t(['تعذر تحميل أصول الفئة.', 'Category assets could not be loaded.'])}</p>}
    <div className="platform-inline">
      <button type="submit" className="button button-solid" disabled={busy || (mode === 'revalue' && !valuationAssets?.length)}>{t(['حفظ', 'Save'])}</button>
      <button type="button" className="button button-subtle" onClick={cancel}>{t(['إلغاء', 'Cancel'])}</button>
    </div>
  </form>;
}

export function FixedAssetWorkspace({ companyPath }: { companyPath: string }) {
  const { t } = usePreferences();
  const path = '/workspace-api' + companyPath + '/fixed-assets';
  const [setup, setSetup] = useState<Setup>();
  const [assets, setAssets] = useState<Page>();
  const [record, setRecord] = useState('');
  const [detail, setDetail] = useState<Detail>();
  const [mode, setMode] = useState<Editor>();
  const [page, setPage] = useState(1);
  const [periods, setPeriods] = useState(12);
  const [updated, refresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<number>();
  const branch = setup?.branches.find((item) => item.id === detail?.row.location.branchId);
  const fail = (reason: unknown) => setError(reason instanceof AssetRequestError ? reason.status : 500);

  useEffect(() => {
    const controller = new AbortController();
    void json<Setup>(path + '/setup', controller.signal).then(setSetup).catch((reason: unknown) => {
      if (!controller.signal.aborted) fail(reason);
    });
    return () => controller.abort();
  }, [path, updated]);
  useEffect(() => {
    const controller = new AbortController();
    void json<Page>(path + '/records?page=' + page, controller.signal).then(setAssets).catch((reason: unknown) => {
      if (!controller.signal.aborted) fail(reason);
    });
    return () => controller.abort();
  }, [path, page, updated]);
  useEffect(() => {
    if (!record) return;
    const controller = new AbortController();
    void json<Detail>(path + '/records/' + record, controller.signal).then(setDetail).catch((reason: unknown) => {
      if (!controller.signal.aborted) fail(reason);
    });
    return () => controller.abort();
  }, [path, record, updated]);

  function save(endpoint: string, method: 'POST' | 'PATCH', body: object) {
    setBusy(true); setError(undefined);
    void json<{ id: string }>(path + endpoint, undefined, { method, body })
      .then((result) => {
        if (mode === 'acquire') { setRecord(result.id); setDetail(undefined); }
        setMode(undefined); refresh((value) => value + 1);
      }).catch(fail).finally(() => setBusy(false));
  }

  const editor = (kind: Editor) => <button type="button" className="button button-subtle" key={kind} disabled={busy}
    onClick={() => { setMode(kind); setError(undefined); }}>{t(editorNames[kind])}</button>;
  const money = (amount: string) => <bdi>{amount} {setup?.baseCurrency}</bdi>;

  return <div className="enterprise-stack" aria-busy={busy}>
    {error && <p role="alert" className="enterprise-alert">{t(error === 409
      ? ['راجع حالة الأصل والحسابات والفترات قبل الترحيل.', 'Check the asset state, accounts and fiscal periods before posting.']
      : ['تعذر إكمال طلب الأصول.', 'The asset request could not be completed.'])}</p>}
    {setup && <div className="platform-inline">
      {setup.admin && editor('category')}
      {setup.branches.some((item) => item.admin) && editor('location')}
      {setup.categories.length > 0 && setup.locations.some((location) => setup.branches.some((item) => item.id === location.branchId && item.write)) && editor('acquire')}
      {setup.revalue && setup.categories.some((item) => item.reserveAccountId) && editor('revalue')}
    </div>}
    {mode && setup && <AssetEditor key={mode + (record || '')} mode={mode} path={path}
      setup={setup} detail={detail} busy={busy} save={save} cancel={() => setMode(undefined)} />}
    {assets && <div className="enterprise-table-wrap"><table className="enterprise-table" aria-label={t(['سجل الأصول', 'Asset register'])}>
      <thead><tr>{([['الأصل', 'Asset'], ['الفئة', 'Category'], ['الموقع', 'Location'], ['الحالة', 'Status']] as Text[])
        .map((item) => <th key={item[1]} scope="col">{t(item)}</th>)}</tr></thead>
      <tbody>{assets.rows.map((asset) => <tr key={asset.id}>
        <td><button className="enterprise-row-link" type="button" disabled={busy} onClick={() => {
          if (record !== asset.id) { setRecord(asset.id); setDetail(undefined); setPeriods(12); }
          setMode(undefined); setError(undefined);
        }}>{asset.code} · {asset.name}</button></td>
        <td>{asset.category.name}</td><td>{asset.location.name}</td><td>{t(statuses[asset.status])}</td>
      </tr>)}</tbody>
    </table></div>}
    {assets && assets.total > assets.pageSize && <div className="platform-inline">
      <button className="button button-subtle" type="button" disabled={page <= 1}
        onClick={() => setPage(page - 1)}>{t(['السابق', 'Previous'])}</button>
      <button className="button button-subtle" type="button" disabled={page * assets.pageSize >= assets.total}
        onClick={() => setPage(page + 1)}>{t(['التالي', 'Next'])}</button>
    </div>}
    {detail && <section className="enterprise-stack" aria-label={t(['تفاصيل الأصل', 'Asset details'])}>
      <h3>{detail.row.name}</h3>
      <dl className="enterprise-fields">
        <div><dt>{t(['الحالة', 'Status'])}</dt><dd>{t(statuses[detail.row.status])}</dd></div>
        <div><dt>{t(['الموقع', 'Location'])}</dt><dd>{detail.row.location.name}</dd></div>
        <div><dt>{t(['تاريخ الاقتناء', 'Acquisition date'])}</dt><dd><bdi>{detail.row.acquisitionDate.slice(0, 10)}</bdi></dd></div>
        <div><dt>{t(['القيمة الدفترية', 'Book value'])}</dt><dd>{money(detail.bookValue)}</dd></div>
      </dl>
      <div className="platform-inline">
        {branch?.post && detail.row.status === 'acquired' && editor('capitalize')}
        {branch?.post && detail.row.status === 'inService' && detail.schedule.length > 0 && editor('depreciate')}
        {branch?.post && detail.row.status === 'inService' && editor('dispose')}
        {branch?.write && detail.row.status !== 'disposed' && <>{editor('transfer')}{editor('maintenance')}</>}
      </div>
      {detail.schedule.length > 0 && <div className="enterprise-table-wrap">
        <table className="enterprise-table" aria-label={t(['جدول الإهلاك', 'Depreciation schedule'])}>
          <thead><tr>{([['من', 'From'], ['إلى', 'Through'], ['الإهلاك', 'Depreciation'], ['القيمة الدفترية', 'Book value']] as Text[])
            .map((item) => <th key={item[1]} scope="col">{t(item)}</th>)}</tr></thead>
          <tbody>{detail.schedule.slice(0, periods).map((item) => <tr key={item.through}>
            <td><bdi>{item.from}</bdi></td><td><bdi>{item.through}</bdi></td><td>{money(item.amount)}</td><td>{money(item.bookValue)}</td>
          </tr>)}</tbody>
        </table>
        {periods < detail.schedule.length && <button type="button" className="button button-subtle"
          onClick={() => setPeriods(periods + 12)}>{t(['عرض المزيد', 'Show more'])}</button>}
      </div>}
      <div className="enterprise-table-wrap"><table className="enterprise-table" aria-label={t(['حركة الأصل', 'Asset activity'])}>
        <thead><tr>{([['الحركة', 'Activity'], ['التاريخ', 'Date'], ['المرجع', 'Reference'], ['المبلغ', 'Amount'], ['القيد', 'Ledger entry']] as Text[])
          .map((item) => <th key={item[1]} scope="col">{t(item)}</th>)}</tr></thead>
        <tbody>{detail.events.map((item) => <tr key={item.id}>
          <td>{t(eventNames[item.kind])}</td><td><bdi>{item.date.slice(0, 10)}</bdi></td><td>{item.reference}
            {item.detail.fromName && <p>{item.detail.fromName} → {item.detail.toName}</p>}
            {item.detail.notes && <p>{item.detail.notes}</p>}</td>
          <td>{money(item.amount)}</td><td><bdi>{item.ledgerEntry?.number ?? '—'}</bdi></td>
        </tr>)}</tbody>
      </table></div>
    </section>}
  </div>;
}
