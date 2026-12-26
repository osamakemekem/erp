'use client';

import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { Text } from '@erp/i18n';
import { usePreferences } from './index';
import { CsvImport } from './csv-import';

type Option = { id: string; code: string; name: string };
type Account = Option & { kind: 'cash' | 'bank'; balance: string; active: boolean };
type Method = Option & { kind: 'cash' | 'bankTransfer' | 'cheque' | 'card'; active: boolean };
type Setup = { company: { baseCurrency: string; timeZone: string }; branches: Option[]; ledgers: Option[];
  accounts: Account[]; methods: Method[]; journals: (Option & { kind: Account['kind'] })[];
  offsets: (Option & { kind: 'expense' | 'revenue' })[];
  capabilities: { admin: boolean; post: boolean; reverse: boolean; aging: boolean; allocate: boolean; approve: boolean } };
type Transfer = { id: string; number: string; date: string; amount: string; currency: string; reference: string;
  source: Option; destination: Option; method: Option; reversesId: string | null; reversal?: { number: string } | null };
type Results = { rows: Transfer[]; total: number; pageSize: number };
type Mode = 'account' | 'method' | 'transfer' | 'reverse';
type Draft = { mode: Mode; idempotencyKey: string; transfer?: Transfer };
const manualSettlementKinds = ['collection', 'payment', 'expense', 'receipt'] as const;
type ManualSettlementKind = typeof manualSettlementKinds[number];
type SettlementKind = ManualSettlementKind | 'payroll' | 'employeeLoan' | 'customerRefund';
type Settlement = { id: string; kind: SettlementKind; date: string; number: string; reference: string; amount: string; currency: string;
  account: Option; reversesId: string | null; reversal?: { number: string } | null; gatewayCollection?: { id: string } | null };
type SettlementDraft = { idempotencyKey: string; kind: ManualSettlementKind; original?: Settlement };
type OpenItem = { id: string; number: string; contactName: string; dueDate: string; balance: string };
type OpenItems = { rows: OpenItem[]; totals: Record<string,string> & { count: number }; pageSize: number };
type AgingKind = 'collection' | 'payment';
type CashRecord = { id: string; number: string; account: Option };
type CashHistory = { banks: (CashRecord & { end: string; closing: string; bookBalance: string })[];
  cash: (CashRecord & { date: string; count: string })[] };
type CashOptions = { balance: string; previousEnd: string | null; previousClosing: string | null;
  lines: { id: string; number: string; date: string; description: string; amount: string }[]; pageSize: number };
type Statement = { opening: string; closing: string; total: number; pageSize: number;
  rows: { id: string; number: string; date: string; reference: string; amount: string; balance: string }[] };
type OpeningKind = 'receivable' | 'payable';
type OpeningBatch = { id: string; date: string; currency: string; reference: string; status: 'draft' | 'posted' | 'cancelled' };
type OpeningDetail = OpeningBatch & { items: { id: string; kind: OpeningKind; contactName: string; sourceNumber: string;
  sourceDate: string; dueDate: string; amount: string }[] };
type OpeningResults = { rows: (OpeningBatch & { _count: { items: number } })[]; total: number; pageSize: number;
  access: { create: boolean; post: boolean; cancel: boolean; options: { journals: Option[]; accounts: Option[] } | null } };

const titles: Record<Mode,Text> = {
  account:['حساب خزينة جديد','New treasury account'],method:['طريقة دفع جديدة','New payment method'],
  transfer:['ترحيل تحويل','Post transfer'],reverse:['عكس التحويل','Reverse transfer'],
};
const kinds: Record<Method['kind'] | Account['kind'],Text> = {
  cash:['نقدي','Cash'],bank:['بنك','Bank'],bankTransfer:['تحويل بنكي','Bank transfer'],cheque:['شيك','Cheque'],card:['بطاقة','Card'],
};
const amountLabel: Text = ['المبلغ','Amount'];
const dateLabel: Text = ['التاريخ','Date'];
const sourceLabel: Text = ['الحساب المصدر','Source account'];
const destinationLabel: Text = ['الحساب الوجهة','Destination account'];
const methodsLabel: Text = ['طرق الدفع','Payment methods'];
const referenceLabel: Text = ['المرجع','Reference'];
const settlementTitles: Record<SettlementKind,Text> = {
  collection:['تحصيل من عميل','Customer collection'],payment:['دفعة لمورد','Supplier payment'],
  expense:['صرف مصروف','Expense payment'],receipt:['قبض نقدي','Cash receipt'],
  payroll:['صرف رواتب','Payroll disbursement'],employeeLoan:['صرف قرض موظف','Employee loan disbursement'],
  customerRefund:['رد دفعة للعميل','Customer payment refund'],
};
const agingTitles: Record<AgingKind,Text> = { collection:['أعمار الذمم المدينة','Receivables aging'],payment:['أعمار الذمم الدائنة','Payables aging'] };
const openingTitle: Text = ['استيراد الذمم الافتتاحية','Import opening items'];
const openingKinds: Record<OpeningKind,Text> = { receivable:['ذمم مدينة','Receivables'],payable:['ذمم دائنة','Payables'] };
const openingStatus: Record<OpeningBatch['status'],Text> = {
  draft:['مسودة','Draft'],posted:['مُرحّلة','Posted'],cancelled:['ملغاة','Cancelled'],
};
const openingFields = {
  kind:['نوع الذمة','Item type'],contactCode:['رمز جهة الاتصال','Contact code'],sourceNumber:['رقم المستند الأصلي','Source document number'],
  sourceDate:['تاريخ المستند الأصلي','Source document date'],dueDate:['تاريخ الاستحقاق','Due date'],amount:amountLabel,
  controlAccount:['حساب الذمم غير متاح','Open-item control account unavailable'],
} satisfies Record<string,Text>;
const openingProblems: Record<string,Text> = {
  journal:['اختر دفترًا افتتاحيًا.','Select an opening journal.'],
  clearingAccount:['اختر حساب تسوية نشطًا من حقوق الملكية.','Select an active equity clearing account.'],
  period:['اختر تاريخًا حاليًا أو سابقًا في فترة محاسبية مفتوحة.','Choose a current or past date in an open accounting period.'],
};

function today(timeZone: string) {
  return new Intl.DateTimeFormat('en-CA',{ timeZone,year:'numeric',month:'2-digit',day:'2-digit' }).format(new Date());
}

async function request<T>(base: string, path: string, body?: object, signal?: AbortSignal): Promise<T> {
  const response = await fetch('/workspace-api' + base + path,{
    cache:'no-store',signal,method:body ? 'POST' : 'GET',
    headers:body ? { 'content-type':'application/json' } : undefined,body:body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) throw new Error(String(response.status));
  return response.json();
}

function Options({ name, title, entries, required = true, change }: {
  name: string; title: Text; entries: Option[]; required?: boolean; change?: (id: string) => void;
}) {
  const { t } = usePreferences();
  return <label>{t(title)}<select name={name} defaultValue="" required={required} onChange={(event) => change?.(event.target.value)}>
    <option value="">{t(required ? ['اختر سجلاً','Select a record'] : ['جميع الفروع','Company-wide'])}</option>
    {entries.map((entry) => <option value={entry.id} key={entry.id}>{entry.code} · {entry.name}</option>)}
  </select></label>;
}

function TreasuryForm({ setup, draft, pending, save, close }: {
  setup: Setup; draft: Draft; pending: boolean; save: (path: string, body: object) => void; close: () => void;
}) {
  const { t } = usePreferences();
  const [source,setSource] = useState('');
  const mode = draft.mode;
  const movement = mode === 'transfer' || mode === 'reverse';
  const accounts = setup.accounts.filter(({ active }) => active);
  const sourceKind = accounts.find(({ id }) => id === source)?.kind;
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    if (mode === 'account') save('/accounts',{ ...values,branchId:values.branchId || null });
    if (mode === 'method') save('/methods',values);
    const post = { ...values,idempotencyKey:draft.idempotencyKey };
    if (mode === 'transfer') save('/transfers',post);
    if (mode === 'reverse' && draft.transfer) save('/transfers/' + draft.transfer.id + '/reverse',post);
  }
  return <form className="enterprise-form" aria-label={t(titles[mode])} onSubmit={submit}>
    <h4>{t(titles[mode])}{draft.transfer && ' · ' + draft.transfer.number}</h4>
    {draft.transfer && <p>{draft.transfer.destination.name} → {draft.transfer.source.name} · <bdi>{draft.transfer.amount} {draft.transfer.currency}</bdi></p>}
    <div className="enterprise-fields">
      {movement ? <>
        <label>{t(dateLabel)}<input name="date" type="date" defaultValue={today(setup.company.timeZone)} required /></label>
        <label>{t(referenceLabel)}<input name="reference" maxLength={120} required /></label>
      </> : <>
        <label>{t(['الرمز','Code'])}<input name="code" pattern="[A-Za-z0-9][A-Za-z0-9_-]{0,23}" maxLength={24} required /></label>
        <label>{t(['الاسم','Name'])}<input name="name" maxLength={120} required /></label>
        <label>{t(['النوع','Type'])}<select name="kind" defaultValue="cash">
          {(mode === 'account' ? ['cash','bank'] as const : ['cash','bankTransfer','cheque','card'] as const)
            .map((kind) => <option value={kind} key={kind}>{t(kinds[kind])}</option>)}
        </select></label>
      </>}
      {mode === 'account' && <>
        <Options name="ledgerAccountId" title={['حساب الأستاذ','Ledger account']} entries={setup.ledgers} />
        <Options name="branchId" title={['الفرع','Branch']} entries={setup.branches} required={false} />
      </>}
      {mode === 'transfer' && <>
        <Options name="sourceId" title={sourceLabel} entries={accounts} change={setSource} />
        <Options name="destinationId" title={destinationLabel} entries={accounts.filter(({ id }) => id !== source)} />
        <Options name="methodId" title={['طريقة الدفع','Payment method']} entries={setup.methods.filter(({ active }) => active)} />
        <Options key={sourceKind} name="journalId" title={['دفتر اليومية','Journal']} entries={setup.journals.filter(({ kind }) => kind === sourceKind)} />
        <label>{t(amountLabel)} · {setup.company.baseCurrency}<input name="amount" inputMode="decimal" pattern="[0-9]+([.][0-9]{1,4})?" required /></label>
      </>}
    </div>
    <div className="enterprise-actions">
      <button type="submit" className="button button-solid" disabled={pending}>{t(movement ? titles[mode] : ['حفظ','Save'])}</button>
      <button type="button" className="button button-subtle" disabled={pending} onClick={close}>{t(['إغلاق','Close'])}</button>
    </div>
  </form>;
}

function readOpen(base: string, kind: AgingKind, date: string, search = '', page = 1, signal?: AbortSignal) {
  const query = new URLSearchParams({ kind,date,search,page:String(page) });
  return request<OpenItems>(base,'/open?' + query.toString(),undefined,signal);
}

function addAmounts(values: string[]) {
  const scaled = values.reduce((sum,current) => {
    const [whole = '0',fraction = ''] = current.split('.');
    return sum + BigInt(whole) * 10_000n + BigInt(fraction.padEnd(4,'0'));
  },0n);
  return String(scaled / 10_000n) + '.' + String(scaled % 10_000n).padStart(4,'0');
}

function SettlementForm({ base, setup, draft, pending, save, close }: {
  base: string; setup: Setup; draft: SettlementDraft; pending: boolean; save: (path: string,body: object) => void; close: () => void;
}) {
  const { t } = usePreferences();
  const [account,setAccount] = useState('');
  const [date,setDate] = useState(() => today(setup.company.timeZone));
  const [search,setSearch] = useState('');
  const [open,setOpen] = useState<OpenItems>();
  const [failed,setFailed] = useState(false);
  const [selected,setSelected] = useState<string[]>([]);
  const aging = !draft.original && (draft.kind === 'collection' || draft.kind === 'payment') ? draft.kind : null;
  const title: Text = draft.original ? ['عكس الحركة النقدية','Reverse cash movement'] : settlementTitles[draft.kind];
  const kind = setup.accounts.find(({ id }) => id === account)?.kind;
  useEffect(() => {
    if (!aging || !date) return;
    const controller = new AbortController();
    void readOpen(base,aging,date,search,1,controller.signal).then((items) => { setOpen(items); setFailed(false); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  },[base,aging,date,search]);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const common = { idempotencyKey:draft.idempotencyKey,date,reference:values.get('reference') };
    if (draft.original) {
      save('/settlements/' + draft.original.id + '/reverse',common);
      return;
    }
    const allocations = selected.map((documentId) => ({ documentId,amount:String(values.get(documentId)) }));
    save('/settlements',{ ...common,kind:draft.kind,accountId:account,methodId:values.get('methodId'),
      journalId:values.get('journalId'),offsetAccountId:values.get('offsetAccountId'),
      amount:aging ? addAmounts(allocations.map((entry) => entry.amount)) : values.get('amount'),allocations });
  }
  return <form className="enterprise-form" aria-label={t(title)} onSubmit={submit}>
    <h4>{t(title)}{draft.original && ' · ' + draft.original.number}</h4>
    <div className="enterprise-fields">
      <label>{t(dateLabel)}<input type="date" required value={date} onChange={(event) => { setDate(event.target.value); setSelected([]); setOpen(undefined); }} /></label>
      <label>{t(referenceLabel)}<input name="reference" required maxLength={120} /></label>
      {!draft.original && <>
        <Options name="accountId" title={['حساب الخزينة','Treasury account']} entries={setup.accounts.filter(({ active }) => active)} change={setAccount} />
        <Options name="methodId" title={['طريقة الدفع','Payment method']} entries={setup.methods.filter(({ active }) => active)} />
        <Options key={kind} name="journalId" title={['دفتر اليومية','Journal']} entries={setup.journals.filter((journal) => journal.kind === kind)} />
        {!aging && <>
          <Options name="offsetAccountId" title={['الحساب المقابل','Offset account']}
            entries={setup.offsets.filter((entry) => entry.kind === (draft.kind === 'expense' ? 'expense' : 'revenue'))} />
          <label>{t(amountLabel)}<input name="amount" inputMode="decimal" pattern="[0-9]+([.][0-9]{1,4})?" required /></label>
        </>}
      </>}
    </div>
    {aging && <fieldset>
      <legend>{t(['توزيع المبلغ على المستندات','Document allocations'])}</legend>
      <label>{t(['بحث عن مستند أو جهة اتصال','Find a document or contact'])}
        <input type="search" maxLength={120} value={search} onChange={(event) => { setSearch(event.target.value); setSelected([]); setOpen(undefined); }} />
      </label>
      {failed && <p role="alert">{t(['تعذر عرض الأرصدة المفتوحة.','Open balances could not be loaded.'])}</p>}
      {open?.rows.filter((row) => !row.balance.startsWith('-')).map((row) => <div key={row.id} className="enterprise-fields">
        <label><input type="checkbox" checked={selected.includes(row.id)} onChange={(event) => {
          const checked = event.target.checked;
          setSelected((current) => checked ? [...current,row.id] : current.filter((item) => item !== row.id));
        }} /> {row.number} · {row.contactName} · <bdi>{row.balance}</bdi></label>
        {selected.includes(row.id) && <label>{t(amountLabel)} · {row.number}
          <input name={row.id} defaultValue={row.balance} inputMode="decimal" pattern="[0-9]+([.][0-9]{1,4})?" required />
        </label>}
      </div>)}
      {open?.rows.length === 0 && <p>{t(['لا توجد مستندات مفتوحة.','No open documents.'])}</p>}
    </fieldset>}
    <div className="enterprise-actions">
      <button type="submit" className="button button-solid" disabled={pending || Boolean(aging && selected.length === 0)}>
        {t(draft.original ? ['عكس','Reverse'] : ['ترحيل','Post'])}
      </button>
      <button type="button" className="button button-subtle" disabled={pending} onClick={close}>{t(['إغلاق','Close'])}</button>
    </div>
  </form>;
}

function Aging({ base, setup, revision }: { base: string; setup: Setup; revision: number }) {
  const { t } = usePreferences();
  const [kind,setKind] = useState<AgingKind>('collection');
  const [date,setDate] = useState(() => today(setup.company.timeZone));
  const [search,setSearch] = useState('');
  const [page,setPage] = useState(1);
  const [results,setResults] = useState<OpenItems>();
  const [failed,setFailed] = useState(false);
  useEffect(() => {
    if (!date) return;
    const controller = new AbortController();
    void readOpen(base,kind,date,search,page,controller.signal).then((items) => { setResults(items); setFailed(false); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  },[base,kind,date,search,page,revision]);
  const buckets = {
    current:['غير مستحق','Current'],days30:['١–٣٠ يومًا','1–30 days'],days60:['٣١–٦٠ يومًا','31–60 days'],
    days90:['٦١–٩٠ يومًا','61–90 days'],over90:['أكثر من ٩٠ يومًا','Over 90 days'],credit:['أرصدة دائنة','Credit balances'],total:['الإجمالي','Total'],
  } satisfies Record<string,Text>;
  return <section className="enterprise-stack" aria-label={t(['أعمار الذمم','Aging'])}>
    <h3>{t(agingTitles[kind])}</h3>
    <div className="enterprise-fields">
      <label>{t(['نوع التقرير','Report type'])}<select value={kind} onChange={(event) => { setKind(event.target.value as AgingKind); setPage(1); }}>
        <option value="collection">{t(agingTitles.collection)}</option><option value="payment">{t(agingTitles.payment)}</option>
      </select></label>
      <label>{t(['حتى تاريخ','As of date'])}<input type="date" value={date} required onChange={(event) => { setDate(event.target.value); setPage(1); }} /></label>
      <label>{t(['بحث عن مستند أو جهة اتصال','Find a document or contact'])}<input type="search" maxLength={120} value={search}
        onChange={(event) => { setSearch(event.target.value); setPage(1); }} /></label>
    </div>
    {failed && <p role="alert">{t(['تعذر تحميل التقرير.','The aging report could not be loaded.'])}</p>}
    {date && results && <>
      <dl className="enterprise-fields">{Object.entries(buckets).map(([key,title]) => <div key={key}>
        <dt>{t(title)}</dt><dd><bdi>{results.totals[key]} {setup.company.baseCurrency}</bdi></dd>
      </div>)}</dl>
      <div className="enterprise-table-wrap"><table className="enterprise-table">
        <thead><tr>{([['المستند','Document'],['جهة الاتصال','Contact'],['تاريخ الاستحقاق','Due date'],['الرصيد','Balance']] as Text[])
          .map((title) => <th key={title[1]} scope="col">{t(title)}</th>)}</tr></thead>
        <tbody>{results.rows.map((row) => <tr key={row.id}><td>{row.number}</td><td>{row.contactName}</td>
          <td><bdi>{row.dueDate}</bdi></td><td><bdi>{row.balance}</bdi></td></tr>)}</tbody>
      </table></div>
      {results.totals.count > results.pageSize && <div className="enterprise-actions">
        <button type="button" className="button button-subtle" disabled={page === 1} onClick={() => setPage(page - 1)}>{t(['السابق','Previous'])}</button>
        <button type="button" className="button button-subtle" disabled={page * results.pageSize >= results.totals.count}
          onClick={() => setPage(page + 1)}>{t(['التالي','Next'])}</button>
      </div>}
    </>}
  </section>;
}

function CashControls({ base, setup, revision, save, pending }: {
  base: string; setup: Setup; revision: number; save: (path: string, body: object) => Promise<boolean>; pending: boolean;
}) {
  const { t } = usePreferences();
  const [mode,setMode] = useState<Account['kind']>();
  const [account,setAccount] = useState('');
  const [date,setDate] = useState(() => today(setup.company.timeZone));
  const [key,setKey] = useState('');
  const [selected,setSelected] = useState<CashOptions['lines']>([]);
  const [control,setControl] = useState<CashOptions>();
  const [history,setHistory] = useState<CashHistory>();
  const [search,setSearch] = useState('');
  const [page,setPage] = useState(1);
  const [failed,setFailed] = useState(false);
  const closingLabel: Text = ['إقفال النقدية','Close cash register'];
  const bankLabel: Text = ['تسوية كشف البنك','Reconcile bank statement'];
  useEffect(() => {
    const controller = new AbortController();
    void request<CashHistory>(base,'/cash-controls',undefined,controller.signal).then(setHistory)
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  },[base,revision]);
  useEffect(() => {
    if (!account || !date || !mode) return;
    const controller = new AbortController();
    const query = new URLSearchParams({ accountId:account,date,search,page:String(page) }).toString();
    void request<CashOptions>(base,'/cash-control-options?' + query,undefined,controller.signal).then((value) => {
      setControl(value); setFailed(false);
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  },[base,account,date,mode,search,page,revision]);
  function start(next: Account['kind']) {
    setMode(next); setAccount(''); setSelected([]); setControl(undefined); setKey(crypto.randomUUID()); setPage(1); setSearch('');
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const common = { accountId:account,idempotencyKey:key };
    const result = mode === 'cash'
      ? await save('/cash-closings',{ ...common,date,count:values.get('count'),note:values.get('reference') })
      : await save('/reconciliations',{ ...common,end:date,start:values.get('start'),opening:values.get('opening'),closing:values.get('closing'),
        reference:values.get('reference'),lines:selected.map((line) => ({ ledgerLineId:line.id,date:values.get(line.id + '-date'),
          amount:values.get(line.id + '-amount'),reference:values.get(line.id + '-reference') })),
      });
    if (result) { setMode(undefined); setSelected([]); setControl(undefined); }
  }
  const available = control?.lines.filter((line) => !selected.some((value) => value.id === line.id)) ?? [];
  return <section className="enterprise-stack" aria-label={t(['ضوابط الخزينة','Cash closing and bank reconciliation'])}>
    <h3>{t(['ضوابط الخزينة','Cash closing and bank reconciliation'])}</h3>
    {failed && <p role="alert">{t(['تعذر تحميل بيانات المقارنة.','Reconciliation data could not be loaded.'])}</p>}
    {setup.capabilities.approve && <div className="enterprise-actions">
      {setup.accounts.some(({ kind }) => kind === 'cash') && <button type="button" className="button button-subtle" disabled={pending}
        onClick={() => start('cash')}>{t(closingLabel)}</button>}
      {setup.accounts.some(({ kind }) => kind === 'bank') && <button type="button" className="button button-subtle" disabled={pending}
        onClick={() => start('bank')}>{t(bankLabel)}</button>}
    </div>}
    {mode && <form key={key} className="enterprise-form" aria-label={t(mode === 'cash' ? closingLabel : bankLabel)} onSubmit={(event) => void submit(event)}>
      <div className="enterprise-fields">
        <Options name="account" title={['حساب الخزينة','Treasury account']} entries={setup.accounts.filter(({ kind,active }) => kind === mode && active)}
          change={(value) => { setAccount(value); setSelected([]); setControl(undefined); setPage(1); }} />
        <label>{t(mode === 'cash' ? dateLabel : ['تاريخ نهاية الكشف','Statement end date'])}
          <input type="date" value={date} required onChange={(event) => { setDate(event.target.value); setControl(undefined); setPage(1); }} /></label>
        <label>{t(referenceLabel)}<input name="reference" required maxLength={120} /></label>
        {mode === 'cash' ? <label>{t(['النقدية المعدودة','Counted cash'])}<input name="count" required inputMode="decimal" pattern="[0-9]+([.][0-9]{1,4})?" /></label>
          : <>
            <label>{t(['تاريخ بداية الكشف','Statement start date'])}<input name="start" type="date" required /></label>
            <label>{t(['الرصيد الافتتاحي','Opening balance'])}<input name="opening" required inputMode="decimal" pattern="-?[0-9]+([.][0-9]{1,4})?" /></label>
            <label>{t(['الرصيد الختامي','Closing balance'])}<input name="closing" required inputMode="decimal" pattern="-?[0-9]+([.][0-9]{1,4})?" /></label>
          </>}
      </div>
      {control && <p>{t(['الرصيد الدفتري','Book balance'])} · <bdi>{control.balance} {setup.company.baseCurrency}</bdi></p>}
      {mode === 'bank' && control && <>
        {control.previousEnd && <p>{t(['الكشف السابق','Previous statement'])} · <bdi>{control.previousEnd} · {control.previousClosing}</bdi></p>}
        <label>{t(['بحث عن قيد بنكي','Find a bank ledger entry'])}<input type="search" maxLength={120} value={search}
          onChange={(event) => { setSearch(event.target.value); setPage(1); }} /></label>
        <label>{t(['مطابقة قيد بنكي','Match a bank ledger line'])}<select value="" onChange={(event) => {
          const line = available.find(({ id }) => id === event.target.value);
          if (line) setSelected((current) => [...current,line]);
        }}><option value="">{t(['اختر قيدًا','Select a ledger line'])}</option>
          {available.map((line) => <option value={line.id} key={line.id}>{line.number} · {line.description} · {line.amount}</option>)}
        </select></label>
        <div className="enterprise-actions">
          <button type="button" className="button button-subtle" disabled={page === 1} onClick={() => setPage(page - 1)}>{t(['السابق','Previous'])}</button>
          <button type="button" className="button button-subtle" disabled={control.lines.length < control.pageSize}
            onClick={() => setPage(page + 1)}>{t(['التالي','Next'])}</button>
        </div>
        {selected.map((line) => <fieldset key={line.id} className="enterprise-fields"><legend>{line.number} · {line.description}</legend>
          <label>{t(['تاريخ سطر الكشف','Statement line date'])}<input type="date" required name={line.id + '-date'} defaultValue={line.date} /></label>
          <label>{t(amountLabel)}<input name={line.id + '-amount'} required inputMode="decimal" defaultValue={line.amount}
            pattern="-?[0-9]+([.][0-9]{1,4})?" /></label>
          <label>{t(['مرجع سطر الكشف','Statement line reference'])}<input name={line.id + '-reference'} required maxLength={120} /></label>
          <button type="button" className="button button-subtle" onClick={() => setSelected((current) => current.filter(({ id }) => id !== line.id))}>
            {t(['إزالة المطابقة','Remove match'])}
          </button>
        </fieldset>)}
      </>}
      <div className="enterprise-actions">
        <button type="submit" className="button button-solid" disabled={pending || !control}>{t(mode === 'cash' ? closingLabel : bankLabel)}</button>
        <button type="button" className="button button-subtle" disabled={pending} onClick={() => setMode(undefined)}>{t(['إغلاق','Close'])}</button>
      </div>
    </form>}
    {history && <ul>
      {history.cash.map((row) => <li key={row.id}>{row.number} · {row.account.name} · <bdi>{row.date.slice(0,10)} · {row.count} {setup.company.baseCurrency}</bdi></li>)}
      {history.banks.map((row) => <li key={row.id}>{row.number} · {row.account.name} · <bdi>{row.end.slice(0,10)} · {row.closing} {setup.company.baseCurrency}</bdi></li>)}
    </ul>}
  </section>;
}

function PartyStatement({ base, setup, revision }: { base: string; setup: Setup; revision: number }) {
  const { t } = usePreferences();
  const [kind,setKind] = useState<AgingKind>('collection');
  const [search,setSearch] = useState('');
  const [contactId,setContactId] = useState('');
  const [parties,setParties] = useState<Option[]>([]);
  const [to,setTo] = useState(() => today(setup.company.timeZone));
  const [from,setFrom] = useState(() => today(setup.company.timeZone).slice(0,4) + '-01-01');
  const [page,setPage] = useState(1);
  const [statement,setStatement] = useState<Statement>();
  const [error,setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void request<Option[]>(base,'/statement-parties?' + new URLSearchParams({ kind,search }),undefined,controller.signal)
      .then(setParties).catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  },[base,kind,search]);
  useEffect(() => {
    if (!contactId || !from || !to || from > to) return;
    const controller = new AbortController();
    void request<Statement>(base,'/statements?' + new URLSearchParams({ kind,contactId,from,to,page:String(page) }),undefined,controller.signal)
      .then((value) => { setStatement(value); setError(false); }).catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  },[base,kind,contactId,from,to,page,revision]);
  return <section className="enterprise-stack" aria-label={t(['كشوف الحساب','Contact statements'])}>
    <h3>{t(['كشوف الحساب','Contact statements'])}</h3>
    <div className="enterprise-fields">
      <label>{t(['نوع جهة الاتصال','Contact type'])}<select value={kind} onChange={(event) => {
        setKind(event.target.value as AgingKind); setContactId(''); setStatement(undefined); setPage(1);
      }}><option value="collection">{t(['العملاء','Customers'])}</option><option value="payment">{t(['الموردون','Suppliers'])}</option></select></label>
      <label>{t(['البحث عن جهة اتصال','Find a contact'])}<input type="search" value={search}
        onChange={(event) => { setSearch(event.target.value); setContactId(''); setStatement(undefined); setPage(1); }} /></label>
      <Options key={kind + search} name="contactId" title={['جهة الاتصال','Contact']} entries={parties}
        change={(value) => { setContactId(value); setStatement(undefined); setPage(1); }} />
      <label>{t(['من تاريخ','From date'])}<input type="date" value={from} onChange={(event) => { setFrom(event.target.value); setPage(1); }} /></label>
      <label>{t(['إلى تاريخ','Through date'])}<input type="date" value={to} onChange={(event) => { setTo(event.target.value); setPage(1); }} /></label>
    </div>
    {error && <p role="alert">{t(['تعذر تحميل كشف الحساب.','The statement could not be loaded.'])}</p>}
    {contactId && from && to && from <= to && statement && <>
      <p>{t(['الرصيد الافتتاحي','Opening balance'])} <bdi>{statement.opening}</bdi> · {t(['الرصيد الختامي','Closing balance'])} <bdi>{statement.closing} {setup.company.baseCurrency}</bdi></p>
      <div className="enterprise-table-wrap"><table className="enterprise-table">
        <thead><tr>{([['المستند','Document'],dateLabel,amountLabel,['الرصيد','Balance']] as Text[])
          .map((title) => <th key={title[1]} scope="col">{t(title)}</th>)}</tr></thead>
        <tbody>{statement.rows.map((row) => <tr key={row.id}><td>{row.number} · {row.reference}</td>
          <td><bdi>{row.date}</bdi></td><td><bdi>{row.amount}</bdi></td><td><bdi>{row.balance}</bdi></td>
        </tr>)}</tbody>
      </table></div>
      {statement.total > statement.pageSize && <div className="enterprise-actions">
        <button type="button" className="button button-subtle" disabled={page === 1} onClick={() => setPage(page - 1)}>{t(['السابق','Previous'])}</button>
        <button type="button" className="button button-subtle" disabled={page * statement.pageSize >= statement.total}
          onClick={() => setPage(page + 1)}>{t(['التالي','Next'])}</button>
      </div>}
    </>}
  </section>;
}

function OpeningItems({ base,timeZone,afterPost }: { base: string; timeZone: string; afterPost: () => void }) {
  const { t } = usePreferences();
  const importId = useId();
  const importButton = useRef<HTMLButtonElement>(null);
  const [showImport,setShowImport] = useState(false);
  const [page,setPage] = useState(1);
  const [result,setResult] = useState<OpeningResults>();
  const [detail,setDetail] = useState<OpeningDetail>();
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState<string>();
  const load = useCallback(async (signal?: AbortSignal) => {
    const data = await request<OpeningResults>(base,'/opening-items?page=' + page,undefined,signal);
    if (!signal?.aborted) setResult(data);
  },[base,page]);
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal).catch((failure: unknown) => {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : '500');
    });
    return () => controller.abort();
  },[load]);
  async function inspect(id: string) {
    setBusy(true); setError(undefined);
    try { setDetail(await request<OpeningDetail>(base,'/opening-items/' + id)); }
    catch (failure) { setError(failure instanceof Error ? failure.message : '500'); }
    finally { setBusy(false); }
  }
  async function finish(action: 'post' | 'cancel', id: string) {
    if (!window.confirm(t(action === 'post' ? ['ترحيل الذمم وإتاحتها للتسوية؟','Post these items and make them available for settlement?']
      : ['إلغاء مسودة الذمم؟','Cancel this opening item draft?']))) return;
    setBusy(true); setError(undefined);
    try {
      setDetail(await request<OpeningDetail>(base,'/opening-items/' + id + '/' + action,{}));
      if (action === 'post') afterPost();
      await load();
    } catch (failure) { setError(failure instanceof Error ? failure.message : '500'); }
    finally { setBusy(false); }
  }
  const options = result?.access.options;
  const canImport = result?.access.create && options && options.journals.length > 0 && options.accounts.length > 0;
  return <section className="enterprise-stack" aria-label={t(['الذمم الافتتاحية','Opening items'])} aria-busy={busy}>
    <div className="enterprise-panel-title"><h3>{t(['الذمم الافتتاحية','Opening items'])}</h3>
      {canImport && <button ref={importButton} type="button" className="button button-subtle" aria-controls={importId}
        aria-expanded={showImport} disabled={busy} onClick={() => setShowImport(!showImport)}>{t(openingTitle)}</button>}
    </div>
    {error && <p className="enterprise-alert" role="alert">{t(error === '409'
      ? ['راجع الفترة والحسابات وتكرار مراجع المستندات قبل الترحيل.','Check the fiscal period, accounts and duplicate source references before posting.']
      : ['تعذر تحميل الذمم الافتتاحية أو حفظها.','The opening items could not be loaded or saved.'])}</p>}
    {result?.access.create && !canImport && <p>{t(['أعد دفترًا افتتاحيًا وحساب تسوية من حقوق الملكية.','Configure an opening journal and an equity clearing account.'])}</p>}
    {canImport && showImport && <CsvImport id={importId} path={'/workspace-api' + base + '/opening-items'} filename="opening-items-template.csv"
      title={openingTitle} recordCode={openingFields.contactCode} fields={openingFields} refresh={() => page === 1 ? load() : setPage(1)}
      close={() => { setShowImport(false); importButton.current?.focus(); }}
      draft={{
        controls: <>
          <Options name="journalId" title={['دفتر اليومية الافتتاحي','Opening journal']} entries={options.journals} />
          <Options name="clearingAccountId" title={['حساب التسوية الافتتاحية','Opening clearing account']} entries={options.accounts} />
          <label>{t(['تاريخ بداية الأرصدة','Cutover date'])}<input name="date" type="date" max={today(timeZone)} required /></label>
          <label>{t(referenceLabel)}<input name="reference" maxLength={120} required /></label>
        </>,
        context: (form) => Object.fromEntries(['journalId','clearingAccountId','date','reference'].map((key) => [key,String(form.get(key) ?? '').trim()])),
        columns: [['kind',openingFields.kind],['name',['جهة الاتصال','Contact']],['sourceNumber',openingFields.sourceNumber],
          ['sourceDate',openingFields.sourceDate],['dueDate',openingFields.dueDate],['value',amountLabel]],
        cellLabel: (key,value) => key === 'kind' && (value === 'receivable' || value === 'payable') ? t(openingKinds[value]) : value,
        submitText: ['إنشاء مسودة الذمم','Create opening item draft'],
        savedText: ['حُفظت مسودة الذمم الافتتاحية للمراجعة.','Opening item draft saved for review.'],
        totals: ({ problems,receivables,payables,currency }) => <>
          <p>{t(openingKinds.receivable)} <bdi>{receivables} {currency}</bdi> · {t(openingKinds.payable)} <bdi>{payables} {currency}</bdi></p>
          {problems?.map((problem) => <p className="enterprise-alert" role="alert" key={problem}>{t(openingProblems[problem] ?? [problem,problem])}</p>)}
        </>,
      }} />}
    {result && result.rows.length > 0 && <div className="enterprise-table-wrap"><table className="enterprise-table">
      <thead><tr>{[referenceLabel,dateLabel,['الحالة','Status'],['البنود','Items'],['الإجراء','Action']].map((label) =>
        <th scope="col" key={label[1]}>{t(label as Text)}</th>)}</tr></thead>
      <tbody>{result.rows.map((batch) => <tr key={batch.id}><td>{batch.reference}</td><td><bdi>{batch.date.slice(0,10)}</bdi></td>
        <td>{t(openingStatus[batch.status])}</td><td>{batch._count.items}</td>
        <td><button type="button" className="enterprise-row-link" disabled={busy} onClick={() => void inspect(batch.id)}>{t(['التفاصيل','Details'])}</button></td>
      </tr>)}</tbody>
    </table></div>}
    {result && result.total > result.pageSize && <div className="enterprise-actions">
      <button type="button" className="button button-subtle" disabled={page === 1} onClick={() => setPage(page - 1)}>{t(['السابق','Previous'])}</button>
      <button type="button" className="button button-subtle" disabled={page * result.pageSize >= result.total}
        onClick={() => setPage(page + 1)}>{t(['التالي','Next'])}</button>
    </div>}
    {detail && <section className="enterprise-form" aria-label={t(['تفاصيل الذمم الافتتاحية','Opening item details'])}>
      <h4>{detail.reference} · {t(openingStatus[detail.status])}</h4>
      <div className="enterprise-table-wrap"><table className="enterprise-table">
        <thead><tr>{[openingFields.kind,['جهة الاتصال','Contact'],openingFields.sourceNumber,openingFields.sourceDate,openingFields.dueDate,amountLabel].map((label) =>
          <th scope="col" key={label[1]}>{t(label as Text)}</th>)}</tr></thead>
        <tbody>{detail.items.map((item) => <tr key={item.id}><td>{t(openingKinds[item.kind])}</td><td>{item.contactName}</td>
          <td>{item.sourceNumber}</td><td><bdi>{item.sourceDate.slice(0,10)}</bdi></td><td><bdi>{item.dueDate.slice(0,10)}</bdi></td>
          <td><bdi>{item.amount} {detail.currency}</bdi></td></tr>)}</tbody>
      </table></div>
      <div className="enterprise-actions">
        {detail.status === 'draft' && result?.access.post && <button type="button" className="button button-solid" disabled={busy}
          onClick={() => void finish('post',detail.id)}>{t(['ترحيل الذمم الافتتاحية','Post opening items'])}</button>}
        {detail.status === 'draft' && result?.access.cancel && <button type="button" className="button button-subtle" disabled={busy}
          onClick={() => void finish('cancel',detail.id)}>{t(['إلغاء المسودة','Cancel draft'])}</button>}
        <button type="button" className="button button-subtle" disabled={busy} onClick={() => setDetail(undefined)}>{t(['إغلاق التفاصيل','Close details'])}</button>
      </div>
    </section>}
  </section>;
}

export function TreasuryWorkspace({ companyPath }: { companyPath: string }) {
  const { t } = usePreferences();
  const base = companyPath + '/treasury';
  const [setup,setSetup] = useState<Setup>();
  const [results,setResults] = useState<Results>();
  const [draft,setDraft] = useState<Draft>();
  const [settlementDraft,setSettlementDraft] = useState<SettlementDraft>();
  const [settlements,setSettlements] = useState<{ rows: Settlement[]; total: number; pageSize: number }>();
  const [settlementPage,setSettlementPage] = useState(1);
  const [revision,setRevision] = useState(0);
  const [page,setPage] = useState(1);
  const [pending,setPending] = useState(false);
  const [error,setError] = useState<string>();
  const [saved,setSaved] = useState(false);
  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const [options,history,cash] = await Promise.all([
        request<Setup>(base,'/setup',undefined,signal),
        request<Results>(base,'/transfers?page=' + page,undefined,signal),
        request<{ rows: Settlement[]; total: number; pageSize: number }>(base,'/settlements?page=' + settlementPage,undefined,signal),
      ]);
      if (!signal?.aborted) { setSetup(options); setResults(history); setSettlements(cash); }
    } catch (failure) {
      if (!signal?.aborted) setError(failure instanceof Error ? failure.message : '500');
    }
  },[base,page,settlementPage]);
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  },[load]);
  const start = (mode: Mode, transfer?: Transfer) => {
    setDraft({ mode,idempotencyKey:crypto.randomUUID(),transfer });
    setSettlementDraft(undefined);
    setError(undefined); setSaved(false);
  };
  const startSettlement = (kind: SettlementKind, original?: Settlement) => {
    if (kind === 'payroll' || kind === 'employeeLoan' || kind === 'customerRefund') return;
    setSettlementDraft({ kind,original,idempotencyKey:crypto.randomUUID() });
    setDraft(undefined); setError(undefined); setSaved(false);
  };
  async function save(path: string, body: object) {
    setPending(true); setError(undefined); setSaved(false);
    try {
      await request(base,path,body);
      setDraft(undefined); setSettlementDraft(undefined); setSaved(true); setRevision((previous) => previous + 1);
      await load();
      return true;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '500');
      return false;
    } finally { setPending(false); }
  }
  return <section className="enterprise-stack" aria-busy={pending}>
    {error && <p role="alert">{t(error === '409' ? ['راجع توفر الرصيد والحسابات والتاريخ.','Check available funds, the accounts and the fiscal date.']
      : ['تعذر إتمام عملية الخزينة.','The treasury operation could not be completed.'])}</p>}
    {saved && <p role="status">{t(['تم الحفظ.','Saved.'])}</p>}
    {setup && <>
      <div className="enterprise-panel-title"><h3>{t(['حسابات الخزينة','Treasury accounts'])}</h3>
        {setup.capabilities.admin && setup.ledgers.length > 0 && <button type="button" className="button button-solid"
          disabled={pending} onClick={() => start('account')}>{t(titles.account)}</button>}
      </div>
      {setup.accounts.length > 0 ? <div className="enterprise-table-wrap"><table className="enterprise-table">
        <thead><tr>{([['الحساب','Account'],['النوع','Type'],['الرصيد','Balance']] as Text[])
          .map((title) => <th scope="col" key={title[1]}>{t(title)}</th>)}</tr></thead>
        <tbody>{setup.accounts.map((account) => <tr key={account.id}>
          <td>{account.code} · {account.name}</td><td>{t(kinds[account.kind])}</td>
          <td><bdi>{account.balance} {setup.company.baseCurrency}</bdi></td>
        </tr>)}</tbody>
      </table></div> : <p>{t(['لا توجد حسابات خزينة.','No treasury accounts.'])}</p>}
      <div className="enterprise-panel-title"><h3>{t(methodsLabel)}</h3>
        {setup.capabilities.admin && <button type="button" className="button button-subtle" disabled={pending}
          onClick={() => start('method')}>{t(titles.method)}</button>}
      </div>
      {setup.methods.length > 0 && <ul>{setup.methods.map((method) => <li key={method.id}>
        {method.code} · {method.name} · {t(kinds[method.kind])}
      </li>)}</ul>}
      <div className="enterprise-panel-title"><h3>{t(['التحويلات','Transfers'])}</h3>
        {setup.capabilities.post && setup.accounts.length >= 2 && setup.methods.length > 0 && <button type="button"
          className="button button-solid" disabled={pending} onClick={() => start('transfer')}>{t(titles.transfer)}</button>}
      </div>
      {draft && <TreasuryForm key={draft.idempotencyKey} setup={setup} draft={draft} pending={pending}
        save={(path,body) => void save(path,body)} close={() => setDraft(undefined)} />}
    </>}
    {results && (results.rows.length > 0 ? <div className="enterprise-table-wrap"><table className="enterprise-table">
      <thead><tr>{([['التحويل','Transfer'],dateLabel,sourceLabel,destinationLabel,amountLabel,['الإجراء','Action']] as Text[])
        .map((title) => <th scope="col" key={title[1]}>{t(title)}</th>)}</tr></thead>
      <tbody>{results.rows.map((transfer) => <tr key={transfer.id}>
        <td>{transfer.number} · {transfer.reference}</td><td><bdi>{transfer.date.slice(0,10)}</bdi></td>
        <td>{transfer.source.name}</td><td>{transfer.destination.name}</td><td><bdi>{transfer.amount} {transfer.currency}</bdi></td>
        <td>{transfer.reversal?.number ?? (setup?.capabilities.reverse && !transfer.reversesId &&
          <button type="button" className="button button-subtle" disabled={pending}
            onClick={() => start('reverse',transfer)}>{t(titles.reverse)} · {transfer.number}</button>)}</td>
      </tr>)}</tbody>
    </table></div> : <p>{t(['لا توجد تحويلات مرحلة.','No posted transfers.'])}</p>)}
    {results && results.total > results.pageSize && <div className="enterprise-actions">
      <button type="button" className="button button-subtle" disabled={page === 1}
        onClick={() => setPage(page - 1)}>{t(['السابق','Previous'])}</button>
      <button type="button" className="button button-subtle" disabled={page * results.pageSize >= results.total}
        onClick={() => setPage(page + 1)}>{t(['التالي','Next'])}</button>
    </div>}
    {setup && <>
      <div className="enterprise-panel-title"><h3>{t(['الحركات النقدية','Cash movements'])}</h3></div>
      {setup.capabilities.post && setup.accounts.length > 0 && setup.methods.length > 0 && <div className="enterprise-actions">
        {manualSettlementKinds.filter((kind) => setup.capabilities.allocate || kind === 'expense' || kind === 'receipt')
          .map((kind) => <button type="button" className="button button-subtle" key={kind} disabled={pending}
            onClick={() => startSettlement(kind)}>{t(settlementTitles[kind])}</button>)}
      </div>}
      {settlementDraft && <SettlementForm key={settlementDraft.idempotencyKey} base={base} setup={setup} draft={settlementDraft}
        pending={pending} save={(path,body) => void save(path,body)} close={() => setSettlementDraft(undefined)} />}
      {settlements && <div className="enterprise-table-wrap"><table className="enterprise-table">
        <thead><tr>{([['المستند','Document'],dateLabel,['الحساب','Account'],amountLabel,['الإجراء','Action']] as Text[])
          .map((title) => <th key={title[1]} scope="col">{t(title)}</th>)}</tr></thead>
        <tbody>{settlements.rows.map((row) => <tr key={row.id}>
          <td>{row.number} · {row.reference} · {t(settlementTitles[row.kind])}</td><td><bdi>{row.date.slice(0,10)}</bdi></td>
          <td>{row.account.name}</td><td><bdi>{row.amount} {row.currency}</bdi></td>
          <td>{row.reversal?.number ?? (setup.capabilities.reverse && !row.reversesId && !row.gatewayCollection && row.kind !== 'payroll' && row.kind !== 'employeeLoan' && row.kind !== 'customerRefund' && <button type="button" className="button button-subtle"
            disabled={pending} onClick={() => startSettlement(row.kind,row)}>{t(['عكس الحركة','Reverse movement'])} · {row.number}</button>)}</td>
        </tr>)}</tbody>
      </table></div>}
      {settlements && settlements.total > settlements.pageSize && <div className="enterprise-actions">
        <button type="button" className="button button-subtle" disabled={settlementPage === 1}
          onClick={() => setSettlementPage(settlementPage - 1)}>{t(['السابق','Previous'])}</button>
        <button type="button" className="button button-subtle" disabled={settlementPage * settlements.pageSize >= settlements.total}
          onClick={() => setSettlementPage(settlementPage + 1)}>{t(['التالي','Next'])}</button>
      </div>}
      <CashControls base={base} setup={setup} revision={revision} pending={pending} save={save} />
      {setup.capabilities.aging && <>
        <OpeningItems key={base} base={base} timeZone={setup.company.timeZone} afterPost={() => setRevision((previous) => previous + 1)} />
        <Aging base={base} setup={setup} revision={revision} />
        <PartyStatement base={base} setup={setup} revision={revision} />
      </>}
    </>}
  </section>;
}
