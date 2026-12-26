'use client';

import { useCallback, useEffect, useId, useState, type FormEvent } from 'react';
import type { Text } from '@erp/i18n';
import { usePreferences } from './index';

type Named = { id: string; code: string; name: string; active: boolean };
type Stage = { id: string; position: number; name: string; probability: string; outcome: 'open' | 'won' | 'lost' };
type Pipeline = Named & { stages: Stage[] };
type Branch = { id: string; name: string; create: boolean; update: boolean; admin: boolean; convert: boolean };
type Setup = { company: { baseCurrency: string; timeZone: string }; actorId: string; branches: Branch[];
  sources: Named[]; segments: Named[]; pipelines: Pipeline[]; admin: boolean };
type Lead = { id: string; branchId: string; own: boolean; name: string; companyName: string | null; email: string | null; phone: string | null;
  taxNumber: string | null; contactId: string | null; status: 'new' | 'qualified' | 'disqualified' | 'converted';
  assignedToId: string; sourceId: string | null; source?: { name: string } | null; segments: { segment: { id: string; name: string } }[] };
type Opportunity = { id: string; branchId: string; own: boolean; title: string; pipelineId: string; stageId: string; expectedAmount: string;
  currency: string; expectedClose: string; assignedToId: string; stage: Stage; pipeline: { name: string }; quotation: { quoteId: string } | null };
type Activity = { id: string; branchId: string; own: boolean; kind: keyof typeof activityLabels; subject: string; body: string | null;
  dueAt: string | null; remindAt: string | null; completedAt: string | null };
type Item = { id: string; name: string; code?: string; sku?: string; unitId?: string; unit?: string };
type Event = { id: string; event: string; detail: string | null; at: string };
type QuoteStatus = 'draft' | 'sent' | 'accepted' | 'converted' | 'cancelled';
type Detail = { kind: 'leads'; row: Lead; events: Event[] } |
  { kind: 'opportunities'; row: Opportunity; events: Event[]; quote: { id: string; number: string; status: QuoteStatus } | null };
type Page<T> = { rows: T[]; total: number; pageSize: number };
type Forecast = { month: string; currency: string; opportunities: number; open: string; weighted: string; won: string };
type StageForecast = { stageId: string; pipeline: string; stage: string; outcome: Stage['outcome']; currency: string;
  opportunities: number; expected: string; weighted: string };
type ForecastReport = { monthly: Forecast[]; stages: StageForecast[] };
type Request = <T>(path: string, signal?: AbortSignal) => Promise<T>;
type Save = (path: string, data: object, method?: 'POST' | 'PATCH', after?: () => void) => void;
type Editor = 'lead' | 'opportunity' | 'activity' | 'quote';

const tabs = {
  leads: ['العملاء المحتملون', 'Leads'],
  opportunities: ['الفرص', 'Opportunities'],
  activities: ['الأنشطة', 'Activities'],
  reminders: ['التذكيرات', 'Reminders'],
  forecast: ['التوقعات', 'Forecast'],
  setup: ['إعداد إدارة العملاء', 'CRM setup'],
} as const;
const leadLabels = {
  new: ['جديد', 'New'], qualified: ['مؤهل', 'Qualified'], disqualified: ['غير مؤهل', 'Disqualified'], converted: ['محوّل', 'Converted'],
} satisfies Record<string, Text>;
const activityLabels = {
  call: ['مكالمة', 'Call'], meeting: ['اجتماع', 'Meeting'], task: ['مهمة', 'Task'], note: ['ملاحظة', 'Note'],
} satisfies Record<string, Text>;
const outcomes = { open: ['مفتوحة', 'Open'], won: ['ناجحة', 'Won'], lost: ['مفقودة', 'Lost'] } satisfies Record<string, Text>;
const eventLabels: Record<string, Text> = {
  leadCreated: ['أُنشئ العميل المحتمل', 'Lead created'], leadStatus: ['تغيرت حالة العميل المحتمل', 'Lead status changed'],
  leadAssigned: ['تغيرت مسؤولية العميل المحتمل', 'Lead reassigned'], leadUpdated: ['حُدّث العميل المحتمل', 'Lead updated'],
  opportunityCreated: ['أُنشئت الفرصة', 'Opportunity created'], stageChanged: ['تغيرت المرحلة', 'Stage changed'],
  opportunityAssigned: ['تغيرت مسؤولية الفرصة', 'Opportunity reassigned'], opportunityUpdated: ['حُدّثت الفرصة', 'Opportunity updated'],
  activityCompleted: ['اكتمل النشاط', 'Activity completed'], quotationCreated: ['أُنشئ عرض السعر', 'Quotation created'], ...activityLabels,
};
const quoteStatuses: Record<QuoteStatus, Text> = {
  draft: ['مسودة', 'Draft'], sent: ['مرسل', 'Sent'], accepted: ['مقبول', 'Accepted'],
  converted: ['حُوّل إلى أمر بيع', 'Converted to order'], cancelled: ['ملغى', 'Cancelled'],
};
const nameLabel: Text = ['الاسم', 'Name'];
const statusLabel: Text = ['الحالة', 'Status'];
const stageLabel: Text = ['المرحلة', 'Stage'];
const currencyLabel: Text = ['العملة', 'Currency'];
const amount = '[0-9]{1,16}([.][0-9]{1,4})?';
const read = (form: FormData, key: string) => String(form.get(key) ?? '').trim();
const shortDate = (value: string) => value.slice(0, 10);
const nullable = (form: FormData, key: string) => read(form, key) || null;
const formData = (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); return new FormData(event.currentTarget); };
const localDay = (timeZone: string) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format();

class CrmError extends Error {
  constructor(readonly status: number) { super('CRM request failed'); }
}
async function fetchCrm<T>(base: string, path: string, signal?: AbortSignal, method?: string, body?: object): Promise<T> {
  const response = await fetch('/workspace-api' + base + path, {
    cache: 'no-store', signal, method, headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) throw new CrmError(response.status);
  return response.json();
}

function Lookup({ request, kind, branch, field, label, onChoose }: {
  request: Request; kind: 'customers' | 'products'; branch: string; field: string; label: Text; onChoose?: (item?: Item) => void;
}) {
  const { t } = usePreferences();
  const identity = useId();
  const [search, setSearch] = useState('');
  const [items, setItems] = useState<Item[]>([]);
  const [selected, setSelected] = useState<Item>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void request<Item[]>('/options/' + kind + '?' + new URLSearchParams({ branchId: branch, search }), controller.signal)
        .then((items) => { setItems(items); setFailed(false); })
        .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    }, 150);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [branch, kind, request, search]);
  const choices = selected && !items.some((item) => item.id === selected.id) ? [selected, ...items] : items;
  return <div className="master-lookup">
    <label htmlFor={identity + '-search'}>{t(['بحث عن ', 'Find '])}{t(label)}</label>
    <input id={identity + '-search'} type="search" maxLength={120} value={search} onChange={(event) => setSearch(event.target.value)} />
    <label htmlFor={identity}>{t(label)}</label>
    <select id={identity} name={field} value={selected?.id ?? ''} required onChange={(event) => {
      const item = choices.find((item) => item.id === event.target.value);
      setSelected(item); onChoose?.(item);
    }}><option value="">—</option>{choices.map((item) => <option key={item.id} value={item.id}>{item.code ?? item.sku} · {item.name}</option>)}</select>
    {failed && <span role="alert">{t(['تعذر تحميل الخيارات.', 'The choices could not be loaded.'])}</span>}
  </div>;
}

function Assignee({ request, branch, current }: { request: Request; branch: Branch; current?: string }) {
  const { t } = usePreferences();
  const [members, setMembers] = useState<{ id: string; email: string }[]>([]);
  useEffect(() => {
    if (!branch.admin) return;
    const controller = new AbortController();
    void request<typeof members>('/members?branchId=' + branch.id, controller.signal).then(setMembers).catch(() => undefined);
    return () => controller.abort();
  }, [branch.id, branch.admin, request]);
  if (!branch.admin) return null;
  return <label>{t(['المسؤول', 'Assigned to'])}<select name="assignedToId" defaultValue={current ?? ''}>
    <option value="">{t(['المستخدم الحالي', 'Current user'])}</option>
    {current && !members.some((member) => member.id === current) && <option value={current}>{current}</option>}
    {members.map((member) => <option key={member.id} value={member.id}>{member.email}</option>)}
  </select></label>;
}

function LeadEditor({ row, branch, setup, request, save, cancel, busy }: {
  row?: Lead; branch: Branch; setup: Setup; request: Request; save: Save; cancel: () => void; busy: boolean;
}) {
  const { t } = usePreferences();
  return <form className="enterprise-form" aria-label={t(row ? ['تعديل عميل محتمل', 'Edit lead'] : ['عميل محتمل جديد', 'New lead'])} onSubmit={(event) => {
    const form = formData(event);
    const data = { name: read(form, 'name'), companyName: nullable(form, 'companyName'), email: nullable(form, 'email'), phone: nullable(form, 'phone'),
      taxNumber: nullable(form, 'taxNumber'), sourceId: nullable(form, 'sourceId'), assignedToId: nullable(form, 'assignedToId') ?? undefined };
    save(row ? '/leads/' + row.id : '/leads', row ? data : { ...data, branchId: branch.id }, row ? 'PATCH' : 'POST', cancel);
  }}>
    <div className="enterprise-fields">
      <label>{t(nameLabel)}<input name="name" maxLength={160} required defaultValue={row?.name} /></label>
      <label>{t(['اسم المؤسسة', 'Organization name'])}<input name="companyName" maxLength={160} defaultValue={row?.companyName ?? ''} /></label>
      <label>{t(['البريد الإلكتروني', 'Email'])}<input type="email" name="email" maxLength={254} defaultValue={row?.email ?? ''} /></label>
      <label>{t(['الهاتف', 'Phone'])}<input name="phone" maxLength={32} defaultValue={row?.phone ?? ''} /></label>
      <label>{t(['الرقم الضريبي', 'Tax number'])}<input name="taxNumber" maxLength={64} defaultValue={row?.taxNumber ?? ''} /></label>
      <label>{t(['مصدر العميل', 'Lead source'])}<select name="sourceId" defaultValue={row?.sourceId ?? ''}><option value="">—</option>
        {setup.sources.filter((item) => item.active || item.id === row?.sourceId).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>
      <Assignee branch={branch} current={row?.assignedToId} request={request} />
    </div>
    <EditorButtons busy={busy} cancel={cancel} />
  </form>;
}

function EditorButtons({ busy, cancel, title = ['حفظ', 'Save'] }: { busy: boolean; cancel: () => void; title?: Text }) {
  const { t } = usePreferences();
  return <div className="enterprise-actions">
    <button className="button button-solid" disabled={busy}>{t(title)}</button>
    <button className="button button-subtle" type="button" disabled={busy} onClick={cancel}>{t(['إلغاء', 'Cancel'])}</button>
  </div>;
}

function OpportunityEditor({ lead, row, branch, setup, request, save, cancel, busy }: {
  lead?: Lead; row?: Opportunity; branch: Branch; setup: Setup; request: Request; save: Save; cancel: () => void; busy: boolean;
}) {
  const { t } = usePreferences();
  const [pipelineId, setPipelineId] = useState(row?.pipelineId ?? '');
  const pipeline = setup.pipelines.find((item) => item.id === pipelineId);
  return <form className="enterprise-form" aria-label={t(row ? ['تعديل الفرصة', 'Edit opportunity'] : ['فرصة جديدة', 'New opportunity'])}
    onSubmit={(event) => {
      const form = formData(event);
      const fields = { title: read(form, 'title'), expectedClose: read(form, 'expectedClose'), expectedAmount: read(form, 'expectedAmount'),
        currency: read(form, 'currency'), stageId: read(form, 'stageId'), assignedToId: nullable(form, 'assignedToId') ?? undefined };
      save(row ? '/opportunities/' + row.id : '/opportunities', row ? fields : { ...fields, branchId: branch.id, pipelineId,
        leadId: lead?.id ?? null, contactId: nullable(form, 'contactId') }, row ? 'PATCH' : 'POST', cancel);
    }}>
    <div className="enterprise-fields">
      <label>{t(['عنوان الفرصة', 'Opportunity title'])}<input name="title" required maxLength={160} defaultValue={row?.title} /></label>
      {!row && (lead ? <p>{lead.name}</p> : <Lookup request={request} kind="customers" branch={branch.id} field="contactId" label={['العميل', 'Customer']} />)}
      <label>{t(['مسار المبيعات', 'Pipeline'])}<select disabled={Boolean(row)} value={pipelineId} required onChange={(event) => setPipelineId(event.target.value)}>
        <option value="">—</option>{setup.pipelines.filter((item) => item.active || item.id === row?.pipelineId)
          .map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label>
      <label>{t(stageLabel)}<select name="stageId" key={pipelineId} defaultValue={row?.stageId ?? ''} required>
        <option value="">—</option>{pipeline?.stages.filter((item) => row || item.outcome === 'open').map((item) =>
          <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <label>{t(['القيمة المتوقعة', 'Expected value'])}<input name="expectedAmount" dir="ltr" inputMode="decimal" pattern={amount}
        defaultValue={row?.expectedAmount} required /></label>
      <label>{t(currencyLabel)}<input name="currency" maxLength={3} defaultValue={row?.currency ?? setup.company.baseCurrency} required /></label>
      <label>{t(['تاريخ الإغلاق المتوقع', 'Expected close'])}<input name="expectedClose" type="date" defaultValue={row ? shortDate(row.expectedClose) : undefined} required /></label>
      <Assignee branch={branch} current={row?.assignedToId} request={request} />
    </div>
    <EditorButtons busy={busy} cancel={cancel} />
  </form>;
}

function ActivityEditor({ detail, branch, request, save, cancel, busy }: {
  detail: Detail; branch: Branch; request: Request; save: Save; cancel: () => void; busy: boolean;
}) {
  const { t } = usePreferences();
  const [kind, setKind] = useState<keyof typeof activityLabels>('task');
  return <form className="enterprise-form" aria-label={t(['نشاط جديد', 'New activity'])} onSubmit={(event) => {
    const form = formData(event);
    const timestamp = (key: string) => read(form, key) ? new Date(read(form, key)).toISOString() : null;
    save('/activities', { branchId: branch.id, leadId: detail.kind === 'leads' ? detail.row.id : null,
      opportunityId: detail.kind === 'opportunities' ? detail.row.id : null, kind, subject: read(form, 'subject'), body: nullable(form, 'body'),
      dueAt: timestamp('dueAt'), remindAt: timestamp('remindAt'), assignedToId: nullable(form, 'assignedToId') ?? undefined }, 'POST', cancel);
  }}><div className="enterprise-fields">
    <label>{t(['نوع النشاط', 'Activity type'])}<select value={kind} onChange={(event) => setKind(event.target.value as keyof typeof activityLabels)}>
      {(Object.keys(activityLabels) as (keyof typeof activityLabels)[]).map((item) => <option key={item} value={item}>{t(activityLabels[item])}</option>)}
    </select></label>
    <label>{t(['الموضوع', 'Subject'])}<input name="subject" required maxLength={160} /></label>
    {kind !== 'note' && <>
      <label>{t(['موعد النشاط', 'Due at'])}<input name="dueAt" type="datetime-local" required={kind === 'task' || kind === 'meeting'} /></label>
      <label>{t(['موعد التذكير', 'Reminder at'])}<input name="remindAt" type="datetime-local" /></label>
    </>}
    <Assignee branch={branch} request={request} />
  </div>
    <label>{t(['التفاصيل', 'Details'])}<textarea name="body" maxLength={2000} /></label>
    <EditorButtons busy={busy} cancel={cancel} />
  </form>;
}

function QuoteEditor({ opportunity, branch, setup, request, save, cancel, busy }: {
  opportunity: Opportunity; branch: Branch; setup: Setup; request: Request; save: Save; cancel: () => void; busy: boolean;
}) {
  const { t } = usePreferences();
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [lines, setLines] = useState(() => [{ key: crypto.randomUUID(), unitId: '' }]);
  return <form className="enterprise-form" aria-label={t(['عرض سعر جديد', 'New quotation'])} onSubmit={(event) => {
    const form = formData(event);
    save('/opportunities/' + opportunity.id + '/quote', {
      idempotencyKey, date: read(form, 'date'), validThrough: read(form, 'validThrough'), notes: nullable(form, 'notes'),
      lines: lines.map((line) => ({ productId: read(form, line.key + '-product'), unitId: line.unitId,
        quantity: read(form, line.key + '-quantity'), unitPrice: read(form, line.key + '-price'),
        discountPercent: read(form, line.key + '-discount') || '0' })),
    }, 'POST', cancel);
  }}>
    <div className="enterprise-fields">
      <label>{t(['تاريخ العرض', 'Quotation date'])}<input name="date" type="date" defaultValue={localDay(setup.company.timeZone)} required /></label>
      <label>{t(['صالح حتى', 'Valid through'])}<input name="validThrough" type="date" required /></label>
      <label>{t(['ملاحظات', 'Notes'])}<input name="notes" maxLength={500} /></label>
    </div>
    {lines.map((line) => <fieldset key={line.key} className="enterprise-fields">
      <legend>{t(['بند عرض السعر', 'Quotation line'])}</legend>
      <Lookup request={request} kind="products" branch={branch.id} field={line.key + '-product'} label={['الصنف', 'Product']} onChoose={(product) =>
        setLines((current) => current.map((item) => item.key === line.key ? { ...item, unitId: product?.unitId ?? '' } : item))} />
      <label>{t(['الكمية', 'Quantity'])}<input name={line.key + '-quantity'} inputMode="decimal" pattern="[0-9]+([.][0-9]{1,6})?" required /></label>
      <label>{t(['سعر الوحدة', 'Unit price'])}<input name={line.key + '-price'} inputMode="decimal" pattern={amount} required /></label>
      <label>{t(['نسبة الخصم', 'Discount percent'])}<input name={line.key + '-discount'} inputMode="decimal" pattern={amount} /></label>
      {lines.length > 1 && <button className="button button-subtle" type="button" onClick={() => setLines((current) =>
        current.filter((item) => item.key !== line.key))}>{t(['إزالة البند', 'Remove line'])}</button>}
    </fieldset>)}
    <button className="button button-subtle" type="button" disabled={busy || lines.length >= 100}
      onClick={() => setLines((current) => [...current, { key: crypto.randomUUID(), unitId: '' }])}>{t(['إضافة بند', 'Add line'])}</button>
    <EditorButtons busy={busy} cancel={cancel} title={['إنشاء عرض السعر', 'Create quotation']} />
  </form>;
}

function Configuration({ setup, save, busy }: { setup: Setup; save: Save; busy: boolean }) {
  const { t } = usePreferences();
  const labels: { [K in 'sources' | 'segments' | 'pipelines']: Text } = {
    sources: ['مصادر العملاء المحتملين', 'Lead sources'], segments: ['الشرائح', 'Segments'], pipelines: ['المسارات', 'Pipelines'],
  };
  return <div className="enterprise-stack">
    {(Object.keys(labels) as (keyof typeof labels)[]).map((kind) => <section key={kind} className="enterprise-stack" aria-label={t(labels[kind])}>
      <h3>{t(labels[kind])}</h3>
      <ul>{setup[kind].map((entry) => <li key={entry.id}><bdi>{entry.code}</bdi> · {entry.name}
        {setup.admin && <button type="button" className="enterprise-row-link" disabled={busy} onClick={() =>
          save('/configuration/' + kind + '/' + entry.id, { code: entry.code, name: entry.name, active: !entry.active }, 'PATCH')}>
          {t(entry.active ? ['أرشفة', 'Archive'] : ['تفعيل', 'Activate'])}</button>}
      </li>)}</ul>
      {setup.admin && <form className="enterprise-form" aria-label={t(labels[kind])} onSubmit={(event) => {
        const element = event.currentTarget;
        const form = formData(event);
        save('/configuration/' + kind, { code: read(form, 'code'), name: read(form, 'name') }, 'POST', () => element.reset());
      }}><div className="enterprise-fields">
        <label>{t(['الرمز', 'Code'])}<input name="code" maxLength={32} required /></label>
        <label>{t(nameLabel)}<input name="name" maxLength={120} required /></label>
      </div><button className="button button-solid" disabled={busy}>{t(['إضافة', 'Add'])}</button></form>}
    </section>)}
    {setup.pipelines.map((pipeline) => <details key={pipeline.id} className="enterprise-stack" open>
      <summary>{pipeline.name} · {t(['المراحل', 'Stages'])}</summary>
      <ul>{pipeline.stages.map((stage) => <li key={stage.id}>{stage.name} · {t(outcomes[stage.outcome])} · <bdi>{stage.probability}%</bdi></li>)}</ul>
      {setup.admin && pipeline.active && <form className="enterprise-form" aria-label={t(['مرحلة جديدة', 'New stage'])} onSubmit={(event) => {
        const element = event.currentTarget;
        const form = formData(event);
        save('/pipelines/' + pipeline.id + '/stages', { name: read(form, 'name'), position: Number(read(form, 'position')),
          probability: read(form, 'probability'), outcome: read(form, 'outcome') }, 'POST', () => element.reset());
      }}><div className="enterprise-fields">
        <label>{t(nameLabel)}<input name="name" maxLength={120} required /></label>
        <label>{t(['الترتيب', 'Position'])}<input name="position" type="number" min={1} max={1000} required /></label>
        <label>{t(['الاحتمال', 'Probability'])}<input name="probability" type="number" min={0} max={100} step=".0001" required /></label>
        <label>{t(['النتيجة', 'Outcome'])}<select name="outcome">{(Object.keys(outcomes) as (keyof typeof outcomes)[]).map((key) =>
          <option key={key} value={key}>{t(outcomes[key])}</option>)}</select></label>
      </div><button className="button button-solid" disabled={busy}>{t(['إضافة مرحلة', 'Add stage'])}</button></form>}
    </details>)}
  </div>;
}

function Grid({ headings, children }: { headings: readonly Text[]; children: React.ReactNode }) {
  const { t } = usePreferences();
  return <div className="enterprise-table-wrap"><table className="enterprise-table">
    <thead><tr>{headings.map((heading) => <th scope="col" key={heading[1]}>{t(heading)}</th>)}</tr></thead>
    <tbody>{children}</tbody>
  </table></div>;
}

export function CrmWorkspace({ companyPath, selectedBranch }: { companyPath: string; selectedBranch: string | null }) {
  const { t, preferences } = usePreferences();
  const base = companyPath + '/crm';
  const [setup, setSetup] = useState<Setup>();
  const [tab, setTab] = useState<keyof typeof tabs>('leads');
  const [branchId, setBranchId] = useState(selectedBranch ?? '');
  const [selection, setSelection] = useState<{ kind: Detail['kind']; id: string }>();
  const [detail, setDetail] = useState<Detail>();
  const [editor, setEditor] = useState<Editor>();
  const [updating, setUpdating] = useState(false);
  const [leads, setLeads] = useState<Page<Lead>>();
  const [opportunities, setOpportunities] = useState<Page<Opportunity>>();
  const [activities, setActivities] = useState<Page<Activity>>();
  const [related, setRelated] = useState<Activity[]>([]);
  const [forecast, setForecast] = useState<ForecastReport>();
  const [status, setStatus] = useState('');
  const [segmentId, setSegmentId] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<number>();
  const branch = setup?.branches.find((item) => item.id === branchId) ?? setup?.branches[0];
  const effectiveBranch = branch?.id;
  const load = useCallback(<T,>(path: string, signal?: AbortSignal) => fetchCrm<T>(base, path, signal), [base]);
  const fail = useCallback((error: unknown) => setError(error instanceof CrmError ? error.status : 500), []);

  useEffect(() => {
    const controller = new AbortController();
    void load<Setup>('/setup', controller.signal).then(setSetup).catch((error: unknown) => { if (!controller.signal.aborted) fail(error); });
    return () => controller.abort();
  }, [fail, load, version]);

  useEffect(() => {
    if (!effectiveBranch || tab === 'forecast' || tab === 'setup') return;
    const controller = new AbortController();
    const params = new URLSearchParams({ branchId: effectiveBranch, page: String(page) });
    if (search && (tab === 'leads' || tab === 'opportunities')) params.set('search', search);
    if (tab === 'leads' && status) params.set('status', status);
    if (tab === 'leads' && segmentId) params.set('segmentId', segmentId);
    if (tab === 'reminders') params.set('reminders', 'true');
    const query = '?' + params;
    const request = tab === 'leads' ? load<Page<Lead>>('/leads' + query, controller.signal).then(setLeads)
      : tab === 'opportunities' ? load<Page<Opportunity>>('/opportunities' + query, controller.signal).then(setOpportunities)
        : load<Page<Activity>>('/activities' + query, controller.signal).then(setActivities);
    void request.catch((error: unknown) => { if (!controller.signal.aborted) fail(error); });
    return () => controller.abort();
  }, [effectiveBranch, fail, load, page, search, segmentId, status, tab, version]);

  useEffect(() => {
    if (!selection) return;
    const controller = new AbortController();
    const query = new URLSearchParams({ [selection.kind === 'leads' ? 'leadId' : 'opportunityId']: selection.id });
    void Promise.all([
      load<Omit<Detail, 'kind'>>('/' + selection.kind + '/' + selection.id, controller.signal),
      load<Page<Activity>>('/activities?' + query, controller.signal),
    ]).then(([record, page]) => {
      setDetail({ ...record, kind: selection.kind } as Detail);
      setRelated(page.rows);
    }).catch((error: unknown) => { if (!controller.signal.aborted) fail(error); });
    return () => controller.abort();
  }, [fail, load, selection, version]);

  const save: Save = (path, data, method = 'POST', after) => {
    setBusy(true); setError(undefined);
    void fetchCrm(base, path, undefined, method, data).then(() => {
      after?.(); setVersion((current) => current + 1);
    }).catch(fail).finally(() => setBusy(false));
  };

  function switchTo(next: keyof typeof tabs) {
    setTab(next); setPage(1); setStatus(''); setSegmentId(''); setSearch('');
    setSelection(undefined); setDetail(undefined); setEditor(undefined); setError(undefined); setForecast(undefined);
    setLeads(undefined); setOpportunities(undefined); setActivities(undefined);
  }

  function open(kind: Detail['kind'], id: string) {
    setDetail(undefined); setRelated([]); setEditor(undefined); setError(undefined); setSelection({ kind, id });
  }

  function edit(next: Editor, existing = false) {
    setUpdating(existing); setEditor(next); setError(undefined);
  }

  const cancel = () => setEditor(undefined);
  const showDate = (value: string | null) => value ? new Intl.DateTimeFormat(preferences.locale, {
    timeZone: setup?.company.timeZone, dateStyle: 'medium', timeStyle: 'short',
  }).format(new Date(value)) : '—';
  const result = tab === 'leads' ? leads : tab === 'opportunities' ? opportunities : tab === 'activities' || tab === 'reminders' ? activities : undefined;
  const detailBranch = setup?.branches.find((item) => item.id === detail?.row.branchId);
  const mayEdit = Boolean(detail && detailBranch?.update && (detail.row.own || detailBranch.admin));

  function activityRows(items: Activity[]) {
    return <Grid headings={[[ 'النوع', 'Type'], ['الموضوع', 'Subject'], ['الموعد', 'Due at'], ['التذكير', 'Reminder at'], statusLabel]}>
      {items.map((item) => <tr key={item.id}>
        <td>{t(activityLabels[item.kind])}</td><td>{item.subject}{item.body && <p>{item.body}</p>}</td><td>{showDate(item.dueAt)}</td>
        <td>{showDate(item.remindAt)}</td><td>{item.completedAt ? t(['مكتمل', 'Complete'])
          : (item.own || setup?.branches.find((branch) => branch.id === item.branchId)?.admin) && setup?.branches.find((branch) => branch.id === item.branchId)?.update
            ? <button className="enterprise-row-link" type="button" disabled={busy} onClick={() =>
              save('/activities/' + item.id + '/complete', {}, 'PATCH')}>{t(['إكمال النشاط', 'Complete activity'])}</button>
            : t(['مفتوح', 'Open'])}</td>
      </tr>)}
    </Grid>;
  }

  return <div className="enterprise-stack" aria-busy={busy}>
    <nav className="enterprise-tabs" aria-label={t(['أقسام إدارة العملاء', 'CRM sections'])}>
      {(Object.keys(tabs) as (keyof typeof tabs)[]).map((key) => <button key={key} type="button" className="button button-subtle"
        aria-pressed={tab === key} onClick={() => switchTo(key)} disabled={busy}>{t(tabs[key])}</button>)}
    </nav>
    {error !== undefined && <p className="enterprise-alert" role="alert">{t(error === 409
      ? ['راجع الحالة الحالية والمراجع المرتبطة.', 'Check the current state and linked records.']
      : ['تعذر إتمام طلب إدارة العملاء.', 'The CRM request could not be completed.'])}</p>}
    {setup && branch && tab !== 'setup' && <label>{t(['فرع إدارة العملاء', 'CRM branch'])}
      <select value={branch.id} disabled={busy} onChange={(event) => { setBranchId(event.target.value); switchTo(tab); }}>
        {setup.branches.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}
    {setup && tab === 'setup' && <Configuration setup={setup} save={save} busy={busy} />}
    {branch?.create && (tab === 'leads' || tab === 'opportunities') && <button className="button button-solid" type="button"
      disabled={busy} onClick={() => { setSelection(undefined); setDetail(undefined); edit(tab === 'leads' ? 'lead' : 'opportunity'); }}>
      {t(tab === 'leads' ? ['عميل محتمل جديد', 'New lead'] : ['فرصة جديدة', 'New opportunity'])}</button>}
    {(tab === 'leads' || tab === 'opportunities') && <form className="platform-inline" key={tab + effectiveBranch} onSubmit={(event) => {
      setSearch(read(formData(event), 'search')); setPage(1);
    }}>
      <label>{t(['البحث', 'Search records'])}<input name="search" type="search" maxLength={120} /></label>
      {tab === 'leads' && <>
        <label>{t(statusLabel)}<select value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}>
          <option value="">{t(['كل الحالات', 'All statuses'])}</option>
          {(Object.keys(leadLabels) as Lead['status'][]).map((key) => <option key={key} value={key}>{t(leadLabels[key])}</option>)}</select></label>
        <label>{t(['الشريحة', 'Segment'])}<select value={segmentId} onChange={(event) => { setSegmentId(event.target.value); setPage(1); }}>
          <option value="">{t(['كل الشرائح', 'All segments'])}</option>{setup?.segments.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>
      </>}
      <button className="button button-subtle" disabled={busy}>{t(['بحث', 'Search'])}</button>
    </form>}
    {tab === 'leads' && Boolean(leads?.rows.length) && <Grid headings={[nameLabel, statusLabel, ['المصدر', 'Source'], ['الشرائح', 'Segments']]}>
      {leads?.rows.map((row) => <tr key={row.id}><td><button className="enterprise-row-link" type="button" onClick={() => open('leads', row.id)}>
        {row.name}</button></td><td>{t(leadLabels[row.status])}</td><td>{row.source?.name ?? '—'}</td>
        <td>{row.segments.map(({ segment }) => segment.name).join(', ') || '—'}</td></tr>)}
    </Grid>}
    {tab === 'opportunities' && Boolean(opportunities?.rows.length) && <Grid headings={[[ 'الفرصة', 'Opportunity'], ['المسار', 'Pipeline'],
      stageLabel, ['القيمة المتوقعة', 'Expected value'], ['الإغلاق المتوقع', 'Expected close']]}>
      {opportunities?.rows.map((row) => <tr key={row.id}><td><button className="enterprise-row-link" type="button" onClick={() => open('opportunities', row.id)}>
        {row.title}</button></td><td>{row.pipeline.name}</td><td>{row.stage.name}</td><td><bdi>{row.expectedAmount} {row.currency}</bdi></td>
        <td><bdi>{shortDate(row.expectedClose)}</bdi></td></tr>)}
    </Grid>}
    {(tab === 'activities' || tab === 'reminders') && Boolean(activities?.rows.length) && activityRows(activities?.rows ?? [])}
    {result?.total === 0 && <p>{t(['لا توجد سجلات.', 'No records found.'])}</p>}
    {result && result.total > result.pageSize && <div className="platform-inline">
      <button className="button button-subtle" type="button" disabled={page === 1} onClick={() => setPage(page - 1)}>{t(['السابق', 'Previous'])}</button>
      <button className="button button-subtle" type="button" disabled={page * result.pageSize >= result.total} onClick={() => setPage(page + 1)}>{t(['التالي', 'Next'])}</button>
    </div>}
    {setup && branch && editor === 'lead' && <LeadEditor key={updating && detail ? detail.row.id : 'lead'} row={updating && detail?.kind === 'leads' ? detail.row : undefined}
      branch={branch} setup={setup} request={load} save={save} cancel={cancel} busy={busy} />}
    {setup && branch && editor === 'opportunity' && <OpportunityEditor
      lead={!updating && detail?.kind === 'leads' ? detail.row : undefined} row={updating && detail?.kind === 'opportunities' ? detail.row : undefined}
      branch={branch} setup={setup} request={load} save={save} cancel={cancel} busy={busy} />}
    {detail && detailBranch && editor === 'activity' && <ActivityEditor detail={detail} branch={detailBranch} request={load} save={save} cancel={cancel} busy={busy} />}
    {setup && detail?.kind === 'opportunities' && detailBranch && editor === 'quote' &&
      <QuoteEditor opportunity={detail.row} branch={detailBranch} setup={setup} request={load} save={save} cancel={cancel} busy={busy} />}
    {detail && detailBranch && !editor && <section className="enterprise-stack" aria-label={t(['تفاصيل إدارة العملاء', 'CRM record details'])}>
      <h3>{detail.kind === 'leads' ? detail.row.name : detail.row.title}</h3>
      {detail.kind === 'leads' && <>
        <p>{t(leadLabels[detail.row.status])}{detail.row.companyName && ' · ' + detail.row.companyName}</p>
        {(detail.row.email || detail.row.phone) && <p>{[detail.row.email, detail.row.phone].filter(Boolean).join(' · ')}</p>}
        {mayEdit && detail.row.status !== 'converted' && <form className="platform-inline" onSubmit={(event) =>
          save('/leads/' + detail.row.id, { status: read(formData(event), 'status') }, 'PATCH')}>
          <label>{t(['حالة العميل المحتمل', 'Lead status'])}<select name="status" defaultValue={detail.row.status}>
            {(['new','qualified','disqualified'] as const).map((key) => <option key={key} value={key}>{t(leadLabels[key])}</option>)}
          </select></label><button className="button button-subtle" disabled={busy}>{t(['حفظ الحالة', 'Save lead status'])}</button>
        </form>}
        {mayEdit && setup?.segments.some((entry) => entry.active) && <div className="enterprise-fields" aria-label={t(['الشرائح', 'Segments'])}>
          {setup.segments.filter((entry) => entry.active).map((entry) => <label key={entry.id} className="platform-check"><input type="checkbox"
            checked={detail.row.segments.some(({ segment }) => segment.id === entry.id)} disabled={busy}
            onChange={(event) => save('/leads/' + detail.row.id + '/segments/' + entry.id, { included: event.target.checked }, 'PATCH')} />
          {entry.name}</label>)}</div>}
        {detail.row.contactId && <p>{t(['مرتبط بعميل', 'Linked to a customer'])}</p>}
        {detail.row.status === 'qualified' && detailBranch.convert && (detail.row.own || detailBranch.admin) &&
          <button className="button button-solid" type="button" disabled={busy} onClick={() => save('/leads/' + detail.row.id + '/convert', {})}>
            {t(['تحويل إلى عميل', 'Convert to customer'])}</button>}
        {detailBranch.create && ['qualified','converted'].includes(detail.row.status) &&
          <button className="button button-subtle" type="button" disabled={busy} onClick={() => edit('opportunity')}>
            {t(['إنشاء فرصة للعميل المحتمل', 'Create opportunity from lead'])}</button>}
      </>}
      {detail.kind === 'opportunities' && <>
        <p>{detail.row.pipeline.name} · {detail.row.stage.name} · <bdi>{detail.row.expectedAmount} {detail.row.currency}</bdi></p>
        {detail.quote ? <p>{t(['عرض السعر', 'Quotation'])} · <bdi>{detail.quote.number}</bdi> · {t(quoteStatuses[detail.quote.status])}</p>
          : detailBranch.convert && detail.row.stage.outcome !== 'lost' && (detail.row.own || detailBranch.admin) &&
            <button className="button button-solid" type="button" disabled={busy} onClick={() => edit('quote')}>
              {t(['إنشاء عرض سعر', 'Generate quotation'])}</button>}
      </>}
      <div className="enterprise-actions">
        {mayEdit && <button className="button button-subtle" type="button" disabled={busy}
          onClick={() => edit(detail.kind === 'leads' ? 'lead' : 'opportunity', true)}>{t(['تعديل', 'Edit'])}</button>}
        {detailBranch.create && <button className="button button-subtle" type="button" disabled={busy} onClick={() => edit('activity')}>
          {t(['نشاط جديد', 'New activity'])}</button>}
        <button className="button button-subtle" type="button" onClick={() => { setSelection(undefined); setDetail(undefined); }}>
          {t(['إغلاق التفاصيل', 'Close details'])}</button>
      </div>
      {related.length > 0 && activityRows(related)}
      <h4>{t(['سجل النشاط', 'Activity history'])}</h4>
      <ul>{detail.events.map((event) => <li key={event.id}>{t(eventLabels[event.event] ?? [event.event, event.event])}
        {event.detail && <> · {event.detail in leadLabels ? t(leadLabels[event.detail as Lead['status']]) : event.detail}</>}
        {' · '}{showDate(event.at)}</li>)}</ul>
    </section>}
    {tab === 'forecast' && branch && <form className="platform-inline" aria-label={t(['توقعات المبيعات', 'Sales forecast'])} onSubmit={(event) => {
      const form = formData(event);
      setError(undefined); setForecast(undefined); setBusy(true);
      void load<ForecastReport>('/forecast/detail?' + new URLSearchParams({ branchId: branch.id, from: read(form, 'from'), to: read(form, 'to') }))
        .then(setForecast).catch(fail).finally(() => setBusy(false));
    }}><label>{t(['من تاريخ', 'From date'])}<input type="date" name="from" required /></label>
      <label>{t(['إلى تاريخ', 'To date'])}<input type="date" name="to" required /></label>
      <button className="button button-solid" disabled={busy}>{t(['عرض التوقعات', 'Run forecast'])}</button>
    </form>}
    {tab === 'forecast' && forecast && (forecast.monthly.length ? <><Grid headings={[[ 'الشهر', 'Month'], currencyLabel, ['الفرص', 'Opportunities'],
      ['قيمة مفتوحة', 'Open value'], ['قيمة مرجحة', 'Weighted value'], ['قيمة ناجحة', 'Won value']]}>
      {forecast.monthly.map((row) => <tr key={row.month + row.currency}><td><bdi>{row.month}</bdi></td><td><bdi>{row.currency}</bdi></td>
        <td>{row.opportunities}</td><td><bdi>{row.open}</bdi></td><td><bdi>{row.weighted}</bdi></td><td><bdi>{row.won}</bdi></td></tr>)}
    </Grid><section aria-label={t(['توزيع مراحل المبيعات', 'Pipeline stage breakdown'])}>
      <h4>{t(['توزيع مراحل المبيعات', 'Pipeline stage breakdown'])}</h4>
      <Grid headings={[[ 'مسار المبيعات', 'Pipeline'], ['المرحلة', 'Stage'], ['النتيجة', 'Outcome'], currencyLabel,
        ['الفرص', 'Opportunities'], ['القيمة المتوقعة', 'Expected value'], ['القيمة المفتوحة المرجحة', 'Weighted open value']]}>
        {forecast.stages.map((row) => <tr key={row.stageId + row.currency}><td>{row.pipeline}</td><td>{row.stage}</td>
          <td>{t(outcomes[row.outcome])}</td><td><bdi>{row.currency}</bdi></td><td>{row.opportunities}</td>
          <td><bdi>{row.expected}</bdi></td><td><bdi>{row.weighted}</bdi></td></tr>)}
      </Grid>
    </section></> : <p>{t(['لا توجد فرص في هذا النطاق.', 'No opportunities in this range.'])}</p>)}
  </div>;
}
