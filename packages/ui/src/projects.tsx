'use client';

import { useEffect, useState, type ReactNode } from 'react';
import type { Text } from '@erp/i18n';
import { usePreferences } from './index';
import { EnterpriseActionForm, type FormAction, type FormField, type FormOption } from './enterprise-action-form';

type Branch = FormOption & { manage: boolean; work: boolean; approve: boolean; post: boolean };
type Project = FormOption & { branch: Branch; costCenter?: FormOption | null; customer: FormOption | null; description: string | null;
  startsOn: string; endsOn: string; status: keyof typeof projectStatuses };
type Resource = FormOption & { active: boolean; role: string; hourlyCost: string; kind: keyof typeof resourceKinds };
type Task = FormOption & { startsOn: string; endsOn: string; milestone: boolean; resourceId: string | null;
  estimateMinutes: number; progress: number; notes: string | null };
type Dependency = { id: string; fromId: string; toId: string };
type Time = { id: string; resourceId: string; taskId: string; date: string; minutes: number; cost: string; status: keyof typeof timeStatuses };
type Finance = { id: string; kind: keyof typeof financeKinds; date: string; reference: string; amount: string;
  ledgerEntry: { number: string } | null; settlement: { number: string } | null };
type Budget = { id: string; amount: string; ledgerAccount: FormOption; period: { start: string; end: string } };
type Totals = { revenue: string; expense: string; profit: string; plannedRevenue: string; plannedExpense: string; approvedMinutes: number; approvedTimeCost: string };
type Detail = { row: Project; resources: Resource[]; tasks: Task[]; dependencies: Dependency[]; timesheets: Time[];
  financial: Finance[]; budgets: Budget[]; totals: Totals; progress: number };
type Setup = { baseCurrency: string; timeZone: string; branches: Branch[]; costCenters: FormOption[];
  customers: FormOption[]; accounts: (FormOption & { type: string })[]; journals: (FormOption & { type: string })[];
  periods: { id: string; start: string; end: string }[]; treasuryAccounts: (FormOption & { branchId: string | null })[]; methods: FormOption[] };
type Page = { rows: Project[]; total: number; pageSize: number };

const projectStatuses = { active: ['نشط','Active'], onHold: ['معلق','On hold'], completed: ['مكتمل','Completed'] } satisfies Record<string, Text>;
const resourceKinds = { employee: ['موظف','Employee'], contractor: ['متعاقد','Contractor'], equipment: ['معدات','Equipment'] } satisfies Record<string, Text>;
const timeStatuses = { submitted: ['مقدم','Submitted'], approved: ['معتمد','Approved'], rejected: ['مرفوض','Rejected'] } satisfies Record<string, Text>;
const financeKinds = { expense: ['مصروف','Expense'], revenue: ['إيراد','Revenue'] } satisfies Record<string, Text>;
const tabs = { plan: ['الخطة','Plan'], resources: ['الموارد والوقت','Resources and time'], finances: ['المالية','Finances'] } satisfies Record<string, Text>;
const labels = { code: ['الرمز','Code'], name: ['الاسم','Name'], status: ['الحالة','Status'], date: ['التاريخ','Date'],
  from: ['من','From'], through: ['إلى','Through'], reference: ['المرجع','Reference'], task: ['المهمة','Task'], resource: ['المورد','Resource'],
  amount: ['المبلغ','Amount'], action: ['الإجراء','Action'], progress: ['التقدم','Progress'], notes: ['ملاحظات','Notes'] } satisfies Record<string, Text>;
const field = (name: string, label: Text, options?: Partial<FormField>): FormField => ({ name,label,...options });
const choice = (name: string, label: Text, choices: FormOption[], options?: Partial<FormField>) => field(name,label,{ kind:'select',choices,...options });
const translated = (values: Record<string, Text>) => Object.entries(values).map(([id,title]) => ({ id,name:title[1],title }));
const day = (value: string) => value.slice(0,10);
const dates = (from: string, to: string) => [field('startsOn',labels.from,{ kind:'date',initial:day(from) }),
  field('endsOn',labels.through,{ kind:'date',initial:day(to) })];
const code = field('code',labels.code,{ max:24 });

class ProjectRequestError extends Error {
  constructor(readonly status: number) { super('Project request failed'); }
}
async function request<T>(path: string, signal?: AbortSignal, changes?: { method: 'POST' | 'PATCH'; body: object }): Promise<T> {
  const response = await fetch(path, { signal, method:changes?.method, cache:'no-store',
    headers:changes ? { 'Content-Type':'application/json' } : undefined, body:changes ? JSON.stringify(changes.body) : undefined });
  if (!response.ok) throw new ProjectRequestError(response.status);
  return response.json();
}

function ProjectTable({ title, columns, children }: { title: Text; columns: Text[]; children: ReactNode }) {
  const { t } = usePreferences();
  return <div className="enterprise-table-wrap"><table className="enterprise-table" aria-label={t(title)}>
    <thead><tr>{columns.map((label) => <th key={label[1]} scope="col">{t(label)}</th>)}</tr></thead><tbody>{children}</tbody>
  </table></div>;
}

export function ProjectWorkspace({ companyPath, selectedBranch }: { companyPath: string; selectedBranch: string | null }) {
  const { t } = usePreferences();
  const api = '/workspace-api' + companyPath + '/projects';
  const [setup, setSetup] = useState<Setup>();
  const [records, setRecords] = useState<Page>();
  const [id, setId] = useState('');
  const [detail, setDetail] = useState<Detail>();
  const [staff, setStaff] = useState<FormOption[]>([]);
  const [edited, setEdited] = useState<FormAction>();
  const [report, setReport] = useState<Totals>();
  const [tab, setTab] = useState<keyof typeof tabs>('plan');
  const [page, setPage] = useState(1);
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<number>();
  const row = detail?.row;
  const branches = (setup?.branches ?? []).filter((branch) => !selectedBranch || branch.id === selectedBranch);
  const grants = branches.find((branch) => branch.id === row?.branch.id);
  const record = '/records/' + id;
  const today = new Intl.DateTimeFormat('en-CA',{ timeZone:setup?.timeZone ?? 'UTC',year:'numeric',month:'2-digit',day:'2-digit' }).format(new Date());
  const active = row?.status === 'active';
  const fail = (cause: unknown) => setError(cause instanceof ProjectRequestError ? cause.status : 500);
  const amount = (value: string) => <bdi>{value} {setup?.baseCurrency}</bdi>;

  useEffect(() => {
    const controller = new AbortController();
    void request<Setup>(api + '/setup',controller.signal).then(setSetup).catch((reason: unknown) => { if (!controller.signal.aborted) fail(reason); });
    return () => controller.abort();
  },[api, version]);
  useEffect(() => {
    const controller = new AbortController();
    void request<Page>(api + '/records?' + new URLSearchParams({ page:String(page), ...(selectedBranch ? { branchId:selectedBranch } : {}) }),controller.signal)
      .then(setRecords).catch((reason: unknown) => { if (!controller.signal.aborted) fail(reason); });
    return () => controller.abort();
  },[api, page, selectedBranch, version]);
  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    void request<Detail>(api + record,controller.signal).then(setDetail).catch((reason: unknown) => { if (!controller.signal.aborted) fail(reason); });
    return () => controller.abort();
  },[api, id, record, version]);
  useEffect(() => {
    if (!id || !grants?.manage) return;
    const controller = new AbortController();
    void request<FormOption[]>(api + record + '/employees',controller.signal).then(setStaff)
      .catch((reason: unknown) => { if (!controller.signal.aborted) fail(reason); });
    return () => controller.abort();
  },[api, id, grants?.manage, record]);

  function save(endpoint: string, method: 'POST' | 'PATCH', body: object) {
    setBusy(true); setError(undefined);
    void request<{ id?: string }>(api + endpoint,undefined,{ method,body }).then((result) => {
      if (endpoint === '/records' && result.id) {
        setId(result.id); setDetail(undefined); setStaff([]); setTab('plan');
      }
      setEdited(undefined); setReport(undefined); setVersion((value) => value + 1);
    }).catch(fail).finally(() => setBusy(false));
  }
  function open(title: Text, endpoint: string, fields: FormField[], rest?: Partial<FormAction>) {
    setError(undefined); setEdited({ title, path:endpoint, fields, ...rest });
  }
  const action = (title: Text, invoke: () => void) => <button type="button" className="button button-subtle" disabled={busy} onClick={invoke}>{t(title)}</button>;
  function projectFields(current?: Project) {
    return [field('name',labels.name,{ initial:current?.name }),choice('customerId',['العميل','Customer'],setup?.customers ?? [],
      { optional:true,initial:current?.customer?.id }),...dates(current?.startsOn ?? today,current?.endsOn ?? today),
      field('description',['الوصف','Description'],{ optional:true,max:1000,initial:current?.description ?? '' })];
  }
  const account = (name: string, label: Text, types: string[]) => choice(name,label,setup?.accounts.filter((item) => types.includes(item.type)) ?? []);
  const money = (name: string, label: Text, initial?: string) => field(name,label,{ kind:'money',initial });
  function taskForm(task?: Task, milestone = false) {
    if (!row) return;
    const marker = task?.milestone ?? milestone;
    open(task ? ['تعديل المهمة','Edit task'] : marker ? ['إضافة معلم','Add milestone'] : ['إضافة مهمة','Add task'],
      record + '/tasks' + (task ? '/' + task.id : ''),[
        ...(!task ? [code] : []),field('name',labels.name,{ initial:task?.name }),
        ...dates(task?.startsOn ?? row.startsOn,task?.endsOn ?? (marker ? row.startsOn : row.endsOn)),
        choice('resourceId',labels.resource,detail?.resources.filter((item) => item.active || item.id === task?.resourceId) ?? [],
          { optional:true,initial:task?.resourceId ?? '' }),
        ...(marker ? [field('complete',['مكتمل','Completed'],{ kind:'checkbox',checked:task?.progress === 100 })]
          : [field('estimateMinutes',['الدقائق المقدرة','Estimated minutes'],{ kind:'number',min:1,max:10_000_000,initial:String(task?.estimateMinutes ?? 60) }),
            field('progress',labels.progress,{ kind:'number',min:0,max:100,initial:String(task?.progress ?? 0) })]),
        field('notes',labels.notes,{ max:1000,optional:true,initial:task?.notes ?? '' }),
      ],{ method:task ? 'PATCH' : 'POST',transform:(body) => {
        const { complete, ...values } = body;
        return { ...values, ...(task ? {} : { milestone:marker }), ...(marker ? { estimateMinutes:0,progress:complete ? 100 : 0 } : {}) };
      } });
  }
  function finance(mode: 'ledger' | 'treasury') {
    if (!row || !setup) return;
    const title: Text = mode === 'ledger' ? ['ترحيل قيد','Post project entry'] : ['حركة خزينة','Record Treasury movement'];
    open(title,record + '/finance',[
      choice('kind',['النوع','Kind'],translated(financeKinds)),field('date',labels.date,{ kind:'date',initial:today }),
      field('reference',labels.reference,{ max:80 }),money('amount',labels.amount),
      account('accountId',['حساب الإيراد أو المصروف','Revenue or expense account'],['revenue','expense']),
      choice('journalId',['دفتر اليومية','Journal'],setup.journals.filter((item) => mode === 'ledger' ? item.type === 'general' : ['cash','bank'].includes(item.type))),
      ...(mode === 'ledger' ? [account('offsetAccountId',['الحساب المقابل','Offset account'],['asset','liability'])]
        : [choice('treasuryAccountId',['حساب الخزينة','Treasury account'],setup.treasuryAccounts.filter((item) => !item.branchId || item.branchId === row.branch.id)),
          choice('methodId',['طريقة الدفع','Payment method'],setup.methods)]),
    ],{ requestKey:true,transform:(body) => ({ ...body,mode }) });
  }

  return <div className="enterprise-stack" aria-busy={busy}>
    {error && <p role="alert" className="enterprise-alert">{t(error === 409
      ? ['راجع حالة المشروع والتواريخ والتبعيات والحسابات.','Check project status, dates, dependencies and accounts.']
      : ['تعذر إكمال طلب المشروع.','The project request could not be completed.'])}</p>}
    {setup && branches.some((branch) => branch.manage) && action(['إضافة مشروع','Add project'],() => open(['إضافة مشروع','Add project'],'/records',
      [code,...projectFields(),choice('branchId',['الفرع','Branch'],branches.filter((branch) => branch.manage)),
        choice('costCenterId',['مركز التكلفة','Cost center'],setup.costCenters)]))}
    {edited && <EnterpriseActionForm key={edited.path + edited.title[1]} editor={edited} save={save} busy={busy} cancel={() => setEdited(undefined)} />}
    {records && <ProjectTable title={['المشروعات','Projects']} columns={[labels.code,labels.name,labels.status]}>
      {records.rows.map((item) => <tr key={item.id}><td><bdi>{item.code}</bdi></td>
        <td><button type="button" className="enterprise-row-link" disabled={busy} onClick={() => {
          if (id !== item.id) { setId(item.id); setDetail(undefined); setStaff([]); setReport(undefined); }
          setTab('plan'); setEdited(undefined); setError(undefined);
        }}>{item.name}</button></td><td>{t(projectStatuses[item.status])}</td></tr>)}
    </ProjectTable>}
    {records && records.total > records.pageSize && <div className="platform-inline">
      <button type="button" className="button button-subtle" disabled={page <= 1} onClick={() => setPage(page - 1)}>{t(['السابق','Previous'])}</button>
      <button type="button" className="button button-subtle" disabled={page * records.pageSize >= records.total} onClick={() => setPage(page + 1)}>{t(['التالي','Next'])}</button>
    </div>}
    {row && detail && setup && <section className="enterprise-stack" aria-label={t(['تفاصيل المشروع','Project details'])}>
      <h3>{row.name}</h3>
      <p>{row.branch.name}{row.costCenter && <> · {row.costCenter.name}</>} · {day(row.startsOn)} → {day(row.endsOn)}</p>
      <label>{t(labels.progress)} <progress value={detail.progress} max={100} /> <bdi>{detail.progress}%</bdi></label>
      {grants?.manage && row.status !== 'completed' && action(['تعديل المشروع','Edit project'],() => open(['تعديل المشروع','Edit project'],record,
        [...projectFields(row),choice('status',labels.status,translated(projectStatuses),{ initial:row.status })],{ method:'PATCH' }))}
      <nav className="enterprise-tabs" aria-label={t(['أقسام المشروع','Project sections'])}>
        {(Object.keys(tabs) as (keyof typeof tabs)[]).map((item) => <button key={item} type="button" className="button button-subtle"
          aria-pressed={tab === item} disabled={busy} onClick={() => { setTab(item); setEdited(undefined); setError(undefined); }}>{t(tabs[item])}</button>)}
      </nav>
      {tab === 'plan' && <>
        {active && grants?.work && <div className="platform-inline">
          {action(['إضافة مهمة','Add task'],() => taskForm())}{action(['إضافة معلم','Add milestone'],() => taskForm(undefined,true))}
          {detail.tasks.length > 1 && action(['إضافة تبعية','Add dependency'],() => open(['إضافة تبعية','Add dependency'],record + '/dependencies',[
            choice('fromId',['المهمة السابقة','Predecessor'],detail.tasks),choice('toId',['المهمة التالية','Successor'],detail.tasks),
          ]))}
        </div>}
        <ProjectTable title={['جدول المشروع','Project schedule']} columns={[labels.task,labels.from,labels.through,labels.progress,labels.resource,labels.action]}>
          {detail.tasks.map((item) => <tr key={item.id}>
            <td>{item.name}{item.milestone && <> · {t(['معلم','Milestone'])}</>}</td><td>{day(item.startsOn)}</td><td>{day(item.endsOn)}</td>
            <td>{item.progress}%</td><td>{detail.resources.find((member) => member.id === item.resourceId)?.name ?? '—'}</td>
            <td>{active && grants?.work && action(['تعديل','Edit'],() => taskForm(item))}</td>
          </tr>)}
        </ProjectTable>
        {detail.dependencies.length > 0 && <ul aria-label={t(['التبعيات','Dependencies'])}>
          {detail.dependencies.map((edge) => <li key={edge.id}>{detail.tasks.find((item) => item.id === edge.fromId)?.name}
            {' → '}{detail.tasks.find((item) => item.id === edge.toId)?.name}
            {active && grants?.work && action(['إزالة التبعية','Remove dependency'],() => save(record + '/dependencies/' + edge.id + '/remove','PATCH',{}))}</li>)}
        </ul>}
      </>}
      {tab === 'resources' && <>
        <div className="platform-inline">
          {row.status !== 'completed' && grants?.manage && action(['إضافة مورد','Add resource'],() => open(['إضافة مورد','Add resource'],record + '/resources',[
            code,field('name',labels.name),field('role',['الدور','Role'],{ max:120 }),choice('kind',['النوع','Kind'],translated(resourceKinds)),
            choice('employeeId',['الموظف','Employee'],staff,{ optional:true }),money('hourlyCost',['تكلفة الساعة','Hourly cost'],'0'),
            field('active',['نشط','Active'],{ kind:'checkbox',checked:true }),
          ]))}
          {active && grants?.work && detail.resources.some((item) => item.active) && detail.tasks.some((item) => !item.milestone) &&
            action(['تسجيل وقت','Record time'],() => open(['تسجيل وقت','Record time'],record + '/timesheets',[
              field('date',labels.date,{ kind:'date',initial:today }),choice('taskId',labels.task,detail.tasks.filter((item) => !item.milestone)),
              choice('resourceId',labels.resource,detail.resources.filter((item) => item.active)),
              field('minutes',['الدقائق','Minutes'],{ kind:'number',min:1,max:1440,initial:'60' }),field('notes',labels.notes,{ max:500 }),
            ],{ requestKey:true }))}
        </div>
        <ProjectTable title={['الموارد','Resources']} columns={[labels.name,['الدور','Role'],['تكلفة الساعة','Hourly cost'],labels.action]}>
          {detail.resources.map((item) => <tr key={item.id}><td>{item.name} · {t(resourceKinds[item.kind])}</td><td>{item.role}</td>
            <td>{amount(item.hourlyCost)}</td><td>{row.status !== 'completed' && grants?.manage && action(['تعديل','Edit'],() =>
              open(['تعديل المورد','Edit resource'],record + '/resources/' + item.id,[field('name',labels.name,{ initial:item.name }),
                field('role',['الدور','Role'],{ initial:item.role,max:120 }),money('hourlyCost',['تكلفة الساعة','Hourly cost'],item.hourlyCost),
                field('active',['نشط','Active'],{ kind:'checkbox',checked:item.active })],{ method:'PATCH' }))}</td></tr>)}
        </ProjectTable>
        <ProjectTable title={['الساعات المسجلة','Timesheets']} columns={[labels.date,labels.task,labels.resource,['الدقائق','Minutes'],labels.amount,labels.status,labels.action]}>
          {detail.timesheets.map((item) => <tr key={item.id}><td>{day(item.date)}</td><td>{detail.tasks.find((task) => task.id === item.taskId)?.name}</td>
            <td>{detail.resources.find((member) => member.id === item.resourceId)?.name}</td><td>{item.minutes}</td><td>{amount(item.cost)}</td>
            <td>{t(timeStatuses[item.status])}</td><td>{grants?.approve && item.status === 'submitted' && <>
              {action(['اعتماد','Approve'],() => save(record + '/timesheets/' + item.id,'PATCH',{ status:'approved' }))}
              {action(['رفض','Reject'],() => save(record + '/timesheets/' + item.id,'PATCH',{ status:'rejected' }))}
            </>}</td></tr>)}
        </ProjectTable>
      </>}
      {tab === 'finances' && <>
        <div className="platform-inline">
          {grants?.manage && row.status !== 'completed' && action(['حفظ موازنة المشروع','Set project budget'],() => open(['حفظ موازنة المشروع','Set project budget'],record + '/budgets',[
            choice('periodId',['الفترة المالية','Fiscal period'],setup.periods.map((item) => ({ id:item.id,name:day(item.start) + ' → ' + day(item.end) }))),
            account('ledgerAccountId',['الحساب','Account'],['revenue','expense']),money('amount',labels.amount),
          ]))}
          {active && grants?.post && <>{action(['ترحيل قيد','Post project entry'],() => finance('ledger'))}
            {action(['حركة خزينة','Record Treasury movement'],() => finance('treasury'))}</>}
        </div>
        <form className="enterprise-fields" key={row.id} onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          const search = new URLSearchParams({ from:String(form.get('from')),to:String(form.get('to')) });
          setError(undefined); void request<Totals>(api + record + '/profitability?' + search).then(setReport).catch(fail);
        }}>
          <label>{t(labels.from)}<input name="from" type="date" defaultValue={day(row.startsOn)} required /></label>
          <label>{t(labels.through)}<input name="to" type="date" defaultValue={day(row.endsOn)} required /></label>
          <button type="submit" className="button button-subtle">{t(['حساب الربحية','Calculate profitability'])}</button>
        </form>
        <dl className="enterprise-fields">
          {([
            ['revenue',['الإيراد','Revenue']],['expense',['المصروف','Expense']],['profit',['الربح المسجل','Booked profit']],
            ['plannedRevenue',['الإيراد المخطط','Budgeted revenue']],['plannedExpense',['المصروف المخطط','Budgeted expense']],
            ['approvedTimeCost',['تكلفة الوقت المعتمد','Approved time cost']],
          ] as [Exclude<keyof Totals,'approvedMinutes'>,Text][]).map(([key,label]) => <div key={key}>
            <dt>{t(label)}</dt><dd>{amount((report ?? detail.totals)[key])}</dd></div>)}
        </dl>
        {detail.budgets.length > 0 && <ProjectTable title={['الموازنات','Budgets']} columns={[[ 'الحساب','Account'],labels.from,labels.through,labels.amount]}>
          {detail.budgets.map((item) => <tr key={item.id}><td>{item.ledgerAccount.name}</td><td>{day(item.period.start)}</td><td>{day(item.period.end)}</td><td>{amount(item.amount)}</td></tr>)}
        </ProjectTable>}
        {detail.financial.length > 0 && <ProjectTable title={['حركات المشروع','Project postings']} columns={[labels.date,labels.reference,labels.amount,['القيد','Ledger entry']]}>
          {detail.financial.map((item) => <tr key={item.id}><td>{day(item.date)}</td><td>{item.reference} · {t(financeKinds[item.kind])}</td>
            <td>{amount(item.amount)}</td><td>{item.ledgerEntry?.number ?? item.settlement?.number ?? '—'}</td></tr>)}
        </ProjectTable>}
      </>}
    </section>}
  </div>;
}
