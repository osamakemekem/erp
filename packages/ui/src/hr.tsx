'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { Text } from '@erp/i18n';
import { usePreferences } from './index';
import { CsvImport } from './csv-import';
import { EnterpriseActionForm, type FormAction as HrEditor, type FormField as HrField, type FormOption as HrOption } from './enterprise-action-form';

type Branch = HrOption & { manage: boolean; attendance: boolean; payroll: boolean; approve: boolean; post: boolean; pay: boolean };
type Component = HrOption & { kind: 'earning' | 'deduction'; formula: 'fixed' | 'percentage'; value: string };
type Structure = HrOption & { components: Component[] };
type Shift = HrOption & { startMinute: number; durationMinutes: number; unpaidBreakMinutes: number; weekdays: number[] };
type Device = HrOption & { provider: string; branchId: string; active: boolean; version: number };
type Setup = { baseCurrency: string; timeZone: string; branches: Branch[]; settings: boolean; payrollSettings: boolean;
  departments: HrOption[]; positions: HrOption[]; shifts: Shift[]; structures: Structure[]; devices: Device[];
  accounts: (HrOption & { type: string })[]; journals: (HrOption & { type: string })[];
  cash: (HrOption & { branchId: string | null })[]; methods: HrOption[] };
type Person = HrOption & { branchId: string; positionId: string; branch: HrOption; position: HrOption & { department: HrOption };
  email: string | null; phone: string | null; hiredOn: string; endedOn: string | null };
type Contract = { id: string; reference: string; startsOn: string; endsOn: string | null; monthlySalary: string; shift: HrOption; structure: HrOption };
type Document = { id: string; category: string; name: string; mimeType: string; expiresOn: string | null };
type Attendance = { id: string; date: string; status: keyof typeof attendanceNames; workedMinutes: number; overtimeApprovedMinutes: number; reference: string };
type Leave = { id: string; startsOn: string; endsOn: string; kind: string; paid: boolean; status: keyof typeof leaveNames };
type Loan = { id: string; date: string; kind: 'loan' | 'advance'; reference: string; amount: string; remaining: string };
type Slip = { id: string; runId: string; employeeName: string; currency: string; base: string; gross: string; deductions: string; net: string;
  snapshot: { lines: { kind: string; code: string; name: string; amount: string }[]; workedMinutes: number; overtimeMinutes: number } };
type Detail = { person: Person; contracts: Contract[]; documents: Document[]; attendance: Attendance[]; leaves: Leave[]; loans: Loan[];
  slips: Pick<Slip,'id' | 'runId' | 'net' | 'currency'>[] };
type Payroll = { id: string; branchId: string; reference: string; startsOn: string; endsOn: string; status: keyof typeof runNames;
  payrollEntry: { number: string } | null; settlement: { number: string } | null; payslips: Slip[] };
type Payslip = { slip: Slip; period: { start: string; end: string; status: keyof typeof runNames } };
type Page<T> = { rows: T[]; total: number; pageSize: number };

const attendanceNames = { present: ['حاضر','Present'], absent: ['غائب','Absent'], excused: ['بعذر','Excused'] } satisfies Record<string, Text>;
const leaveNames = { requested: ['قيد الطلب','Requested'], approved: ['معتمد','Approved'], rejected: ['مرفوض','Rejected'], cancelled: ['ملغى','Cancelled'] } satisfies Record<string, Text>;
const runNames = { draft: ['مسودة','Draft'], calculated: ['محسوب','Calculated'], approved: ['معتمد','Approved'], posted: ['مرحل','Posted'], paid: ['مدفوع','Paid'] } satisfies Record<string, Text>;
const labels = {
  people: ['الموظفون','Employees'], settings: ['الإعدادات','Setup'], payroll: ['الرواتب','Payroll'],
  branch: ['الفرع','Branch'], name: ['الاسم','Name'], code: ['الرمز','Code'], date: ['التاريخ','Date'], reference: ['المرجع','Reference'],
  category: ['الفئة','Category'], position: ['الوظيفة','Position'], department: ['القسم','Department'], shift: ['الوردية','Shift'],
  structure: ['هيكل الراتب','Pay structure'], amount: ['المبلغ','Amount'], status: ['الحالة','Status'], net: ['الصافي','Net'],
} satisfies Record<string, Text>;
const importTitle: Text = ['استيراد الموظفين', 'Import employees'];
const employeeImportFields = {
  code: labels.code, name: labels.name, branchCode: ['رمز الفرع', 'Branch code'],
  positionCode: ['رمز الوظيفة', 'Position code'], hiredOn: ['تاريخ التعيين', 'Hire date'],
  email: ['البريد الإلكتروني', 'Email'], phone: ['الهاتف', 'Phone'],
} satisfies Record<string, Text>;
const plain = (name: string, label: Text, rest?: Partial<HrField>): HrField => ({ name, label, ...rest });
const choose = (name: string, label: Text, choices: HrOption[], rest?: Partial<HrField>): HrField => plain(name,label,{ kind: 'select', choices, ...rest });
const choices = (names: Record<string, Text>) => Object.entries(names).map(([id, title]) => ({ id, name: title[1], title }));
const identityFields = [plain('code',labels.code,{ max: 24 }),plain('name',labels.name,{ max: 120 })];
const dateField = (initial: string, name = 'date', label: Text = labels.date, optional = false) => plain(name,label,{ kind: 'date', initial, optional });
const money = (name: string, label: Text, initial?: string) => plain(name,label,{ kind: 'money', initial });
const showDay = (value: string | null) => value?.slice(0,10) ?? '—';

class HrRequestError extends Error {
  constructor(readonly status: number) { super('HR request failed'); }
}
async function load<T>(path: string, signal?: AbortSignal, command?: { method: 'POST' | 'PATCH'; body: object }): Promise<T> {
  const response = await fetch(path, { signal, method: command?.method, cache: 'no-store',
    headers: command ? { 'Content-Type': 'application/json' } : undefined, body: command ? JSON.stringify(command.body) : undefined });
  if (!response.ok) throw new HrRequestError(response.status);
  return response.json();
}

function Grid({ title, headings, children }: { title: Text; headings: Text[]; children: ReactNode }) {
  const { t } = usePreferences();
  return <div className="enterprise-table-wrap"><table className="enterprise-table" aria-label={t(title)}>
    <thead><tr>{headings.map((column) => <th key={column[1]} scope="col">{t(column)}</th>)}</tr></thead>
    <tbody>{children}</tbody>
  </table></div>;
}

export function HrWorkspace({ companyPath, selectedBranch }: { companyPath: string; selectedBranch: string | null }) {
  const { t } = usePreferences();
  const path = '/workspace-api' + companyPath + '/hr';
  const [tab, setTab] = useState<'people' | 'settings' | 'payroll'>('people');
  const [setup, setSetup] = useState<Setup>();
  const [employees, setEmployees] = useState<Page<Person>>();
  const [runs, setRuns] = useState<Page<Payroll>>();
  const [employeeId, setEmployeeId] = useState('');
  const [runId, setRunId] = useState('');
  const [detail, setDetail] = useState<Detail>();
  const [payroll, setPayroll] = useState<Payroll>();
  const [slip, setSlip] = useState<Payslip>();
  const [month, setMonth] = useState('');
  const [page, setPage] = useState(1);
  const [version, refresh] = useState(0);
  const importId = useId();
  const importButton = useRef<HTMLButtonElement>(null);
  const [importScope, setImportScope] = useState<string>();
  const currentImportScope = path + '/' + (selectedBranch ?? '');
  const [editor, setEditor] = useState<HrEditor>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<number>();
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: setup?.timeZone ?? 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const shownMonth = month || today.slice(0, 7);
  const person = detail?.person;
  const personPath = '/employees/' + employeeId;
  const runPath = '/payroll/' + runId;
  const branch = setup?.branches.find((item) => item.id === person?.branchId);
  const payrollBranch = setup?.branches.find((item) => item.id === payroll?.branchId);
  const branchChoices = (setup?.branches ?? []).filter((item) => !selectedBranch || item.id === selectedBranch);
  const hasPayroll = branchChoices.some((item) => item.payroll);
  const fail = (reason: unknown) => setError(reason instanceof HrRequestError ? reason.status : 500);

  useEffect(() => {
    const controller = new AbortController();
    void load<Setup>(path + '/setup',controller.signal).then(setSetup)
      .catch((reason: unknown) => { if (!controller.signal.aborted) fail(reason); });
    return () => controller.abort();
  }, [path, version]);
  useEffect(() => {
    if (tab === 'settings' || (tab === 'payroll' && !hasPayroll)) return;
    const controller = new AbortController();
    const search = new URLSearchParams({ page: String(page), ...(selectedBranch ? { branchId: selectedBranch } : {}) });
    const request = tab === 'people' ? load<Page<Person>>(path + '/employees?' + search,controller.signal).then(setEmployees)
      : load<Page<Payroll>>(path + '/payroll?' + search,controller.signal).then(setRuns);
    void request.catch((reason: unknown) => { if (!controller.signal.aborted) fail(reason); });
    return () => controller.abort();
  }, [hasPayroll, page, path, selectedBranch, tab, version]);
  useEffect(() => {
    if (tab !== 'people' || !employeeId) return;
    const controller = new AbortController();
    void load<Detail>(path + personPath + '?month=' + shownMonth, controller.signal).then(setDetail)
      .catch((reason: unknown) => { if (!controller.signal.aborted) fail(reason); });
    return () => controller.abort();
  }, [employeeId, path, personPath, shownMonth, tab, version]);
  useEffect(() => {
    if (tab !== 'payroll' || !runId) return;
    const controller = new AbortController();
    void load<Payroll>(path + runPath,controller.signal).then(setPayroll)
      .catch((reason: unknown) => { if (!controller.signal.aborted) fail(reason); });
    return () => controller.abort();
  }, [path, runId, runPath, tab, version]);

  function save(endpoint: string, method: 'POST' | 'PATCH', body: object) {
    setBusy(true); setError(undefined);
    void load<{ id: string }>(path + endpoint, undefined, { method, body }).then((row) => {
      if (endpoint === '/employees') { setEmployeeId(row.id); setDetail(undefined); }
      if (endpoint === '/payroll') { setRunId(row.id); setPayroll(undefined); }
      setEditor(undefined); refresh((value) => value + 1);
    }).catch(fail).finally(() => setBusy(false));
  }

  function open(title: Text, target: string, fields: HrField[], options: Partial<HrEditor> = {}) {
    setError(undefined); setEditor({ title, path: target, fields, ...options });
  }
  function download(file: Document) {
    void load<Document & { content: string }>(path + personPath + '/documents/' + file.id).then((row) => {
      const bytes = Uint8Array.from(atob(row.content), (character) => character.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: row.mimeType }));
      const link = document.createElement('a');
      link.href = url; link.download = row.name; link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    }).catch(fail);
  }
  const button = (title: Text, action: () => void) => <button type="button" className="button button-subtle" disabled={busy} onClick={action}>{t(title)}</button>;
  const account = (name: string, label: Text, types: string[], optional = false) => choose(name,label,
    setup?.accounts.filter((item) => types.includes(item.type)) ?? [],{ optional });
  const journal = (types: string[]) => choose('journalId',['دفتر اليومية','Journal'],setup?.journals.filter((item) => types.includes(item.type)) ?? []);
  const payment = (branchId: string): HrField[] => [dateField(today),plain('reference',labels.reference,{ max: 80 }),
    choose('accountId',['حساب الخزينة','Treasury account'],setup?.cash.filter((item) => !item.branchId || item.branchId === branchId) ?? []),
    choose('methodId',['طريقة الدفع','Payment method'],setup?.methods ?? []),journal(['cash','bank'])];
  const value = (amount: string, currency = setup?.baseCurrency) => <bdi>{amount} {currency}</bdi>;
  const activePage = tab === 'people' ? employees : tab === 'payroll' ? runs : undefined;

  return <div className="enterprise-stack" aria-busy={busy}>
    {error && <p role="alert" className="enterprise-alert">{t(error === 409
      ? ['راجع حالة السجل وإعدادات الفترة والأذونات.', 'Check record state, period setup and permissions.']
      : ['تعذر إكمال طلب الموارد البشرية.', 'The HR request could not be completed.'])}</p>}
    <nav className="enterprise-tabs" aria-label={t(['أقسام الموارد البشرية','HR sections'])}>
      {(['people','payroll','settings'] as const).filter((item) => item !== 'payroll' || hasPayroll).map((section) =>
        <button key={section} type="button" className="button button-subtle" aria-pressed={tab === section} disabled={busy}
          onClick={() => { setTab(section); setEditor(undefined); setSlip(undefined); setPage(1); setError(undefined); }}>{t(labels[section])}</button>)}
    </nav>
    {editor && <EnterpriseActionForm key={editor.path + editor.title[1]} editor={editor} save={save} busy={busy} cancel={() => setEditor(undefined)} />}
    {tab === 'settings' && setup && <div className="enterprise-stack">
      <section className="enterprise-stack" aria-label={t(['الهيكل التنظيمي','Organization structure'])}>
        <div className="platform-inline">
          {setup.settings && button(['إضافة قسم','Add department'],() => open(['إضافة قسم','Add department'],'/departments',identityFields))}
          {setup.settings && setup.departments.length > 0 && button(['إضافة وظيفة','Add position'],() => open(['إضافة وظيفة','Add position'],'/positions',
            [...identityFields,choose('departmentId',labels.department,setup.departments)]))}
          {setup.settings && button(['إضافة وردية','Add shift'],() => open(['إضافة وردية','Add shift'],'/shifts',[
            ...identityFields,plain('startMinute',['دقيقة بدء الوردية بعد منتصف الليل','Shift start minute after midnight'],{ kind:'number', min:0, max:1439, initial:'480' }),
            plain('durationMinutes',['مدة الوردية بالدقائق','Shift duration in minutes'],{ kind:'number', min:1, max:1440, initial:'540' }),
            plain('unpaidBreakMinutes',['دقائق الاستراحة غير المدفوعة','Unpaid break minutes'],{ kind:'number', min:0, max:1439, initial:'60' }),
            plain('weekdays',['أيام العمل','Working days'],{ kind:'weekdays' }),
          ]))}
        </div>
        <ul>{[...setup.departments,...setup.positions,...setup.shifts].map((row) => <li key={row.id}>{row.code} · {row.name}</li>)}</ul>
      </section>
      <section className="enterprise-stack" aria-label={t(['هياكل الرواتب','Pay structures'])}>
        {setup.payrollSettings && button(['إضافة هيكل رواتب','Add pay structure'],() => open(['إضافة هيكل رواتب','Add pay structure'],'/structures',identityFields))}
        {setup.structures.map((row) => <article key={row.id} className="enterprise-stack"><h3>{row.name}</h3>
          <ul>{row.components.map((item) => <li key={item.id}>{item.name} · <bdi>{item.value}{item.formula === 'percentage' ? '%' : ''}</bdi></li>)}</ul>
          {setup.payrollSettings && button(['إضافة بند راتب','Add pay component'],() => open(['إضافة بند راتب','Add pay component'],'/structures/' + row.id + '/components',[
            ...identityFields,choose('kind',['النوع','Kind'],choices({ earning:['بدل','Allowance'], deduction:['استقطاع','Deduction'] })),
            choose('formula',['طريقة الحساب','Formula'],choices({ fixed:['مبلغ ثابت','Fixed amount'], percentage:['نسبة من الأساسي','Percentage of base'] })),
            money('value',['القيمة','Value']),account('accountId',['حساب الاستقطاع','Deduction account'],['asset','liability'],true),
          ]))}
        </article>)}
      </section>
      <section className="enterprise-stack" aria-label={t(['أجهزة الحضور','Attendance devices'])}>
        {branchChoices.some((item) => item.manage) && button(['إضافة جهاز','Add attendance device'],() => open(['إضافة جهاز','Add attendance device'],'/devices',[
          ...identityFields,choose('branchId',labels.branch,branchChoices.filter((item) => item.manage)),
          plain('provider',['المزود','Provider'],{ max: 32 }),plain('signingKey',['مفتاح التوقيع','Signing key'],{ kind:'password',max:128 }),
          plain('active',['نشط','Active'],{ kind:'checkbox',checked:true }),
        ]))}
        <ul>{setup.devices.map((device) => <li key={device.id}>
          {device.name} · {device.provider} · <code dir="ltr">/api/v1/hr-attendance/{device.id}/deliveries</code>
          {setup.branches.some((item) => item.id === device.branchId && item.manage) && button(['تعديل الجهاز','Edit device'],() => open(['تعديل الجهاز','Edit device'],
            '/devices/' + device.id,[plain('name',labels.name,{ initial:device.name }),plain('active',['نشط','Active'],{ kind:'checkbox',checked:device.active }),
              plain('signingKey',['مفتاح توقيع جديد','New signing key'],{ kind:'password',optional:true,max:128 })],
            { method:'PATCH',transform:(body) => ({ ...body,version:device.version,signingKey:body.signingKey || undefined }) }))}
        </li>)}</ul>
      </section>
    </div>}
    {tab === 'people' && setup && <>
      {branchChoices.some((item) => item.manage) && setup.positions.length > 0 && <>
        <div className="enterprise-actions">
          {button(['إضافة موظف','Add employee'],() => {
            setImportScope(undefined);
            open(['إضافة موظف','Add employee'],'/employees',[
              identityFields[0]!,plain('name',labels.name),choose('branchId',labels.branch,branchChoices.filter((item) => item.manage)),
              choose('positionId',labels.position,setup.positions),dateField(today,'hiredOn',employeeImportFields.hiredOn),
              plain('email',employeeImportFields.email,{ kind:'email',optional:true,max:254 }),plain('phone',employeeImportFields.phone,{ optional:true,max:32 }),
            ]);
          })}
          <button ref={importButton} type="button" className="button button-subtle" aria-controls={importId}
            aria-expanded={importScope === currentImportScope} disabled={busy} onClick={() => {
              setEditor(undefined);
              setImportScope(importScope === currentImportScope ? undefined : currentImportScope);
            }}>{t(importTitle)}</button>
        </div>
        {importScope === currentImportScope && <CsvImport id={importId} path={path + '/employees'}
          filename="employees-template.csv" title={importTitle} recordCode={labels.code} fields={employeeImportFields}
          refresh={() => refresh((value) => value + 1)} close={() => { setImportScope(undefined); importButton.current?.focus(); }} />}
      </>}
      {employees && <Grid title={labels.people} headings={[labels.code,labels.name,labels.position,labels.branch]}>
        {employees.rows.map((item) => <tr key={item.id}><td><bdi>{item.code}</bdi></td>
          <td><button type="button" className="enterprise-row-link" disabled={busy} onClick={() => {
            if (employeeId !== item.id) { setEmployeeId(item.id); setDetail(undefined); }
            setEditor(undefined); setError(undefined);
          }}>{item.name}</button></td><td>{item.position.name}</td><td>{item.branch.name}</td></tr>)}
      </Grid>}
      {detail && person && <section className="enterprise-stack" aria-label={t(['سجل الموظف','Employee record'])}>
        <h3>{person.name}</h3>
        <p>{person.position.department.name} · {person.position.name} · {person.branch.name}</p>
        <label>{t(['شهر الحضور والإجازات','Attendance and leave month'])}<input type="month" value={shownMonth}
          onChange={(event) => { if (event.target.value) setMonth(event.target.value); }} /></label>
        <div className="platform-inline">
          {branch?.manage && button(['تعديل الموظف','Edit employee'],() => open(['تعديل الموظف','Edit employee'],personPath,[
            plain('name',labels.name,{ initial:person.name }),choose('positionId',labels.position,setup.positions,{ initial:person.positionId }),
            plain('email',['البريد الإلكتروني','Email'],{ kind:'email',optional:true,initial:person.email ?? '',max:254 }),
            plain('phone',['الهاتف','Phone'],{ optional:true,initial:person.phone ?? '',max:32 }),
            dateField(person.endedOn?.slice(0,10) ?? '','endedOn',['نهاية التوظيف','Employment end'],true),
          ],{ method:'PATCH' }))}
          {branch?.payroll && button(['إضافة عقد','Add contract'],() => open(['إضافة عقد','Add contract'],personPath + '/contracts',[
            plain('reference',labels.reference,{ max:96 }),dateField(today,'startsOn',['بداية العقد','Contract start']),
            dateField('','endsOn',['نهاية العقد','Contract end'],true),choose('shiftId',labels.shift,setup.shifts),choose('structureId',labels.structure,setup.structures),
            money('monthlySalary',['الراتب الشهري','Monthly salary']),money('overtimeHourly',['أجر ساعة العمل الإضافي','Hourly overtime rate'],'0'),
            plain('deductAbsence',['خصم أيام الغياب','Deduct absences'],{ kind:'checkbox' }),
          ]))}
          {branch?.manage && button(['إضافة مستند','Add document'],() => open(['إضافة مستند','Add document'],personPath + '/documents',[
            plain('category',labels.category,{ max:40 }),plain('file',['الملف','File'],{ kind:'file' }),
            dateField('','expiresOn',['تاريخ الانتهاء','Expiry date'],true),
          ]))}
          {branch?.attendance && button(['تسجيل حضور','Record attendance'],() => open(['تسجيل حضور','Record attendance'],personPath + '/attendance',[
            dateField(today),choose('status',labels.status,choices(attendanceNames)),plain('reference',labels.reference,{ max:120 }),
            plain('clockIn',['وقت الدخول المحلي','Local check-in'],{ kind:'datetime-local',optional:true }),
            plain('clockOut',['وقت الخروج المحلي','Local check-out'],{ kind:'datetime-local',optional:true }),
          ]))}
          {branch?.attendance && button(['طلب إجازة','Request leave'],() => open(['طلب إجازة','Request leave'],personPath + '/leaves',[
            dateField(today,'startsOn',['من','From']),dateField(today,'endsOn',['إلى','Through']),plain('kind',['نوع الإجازة','Leave type'],{ max:40 }),
            plain('paid',['إجازة مدفوعة','Paid leave'],{ kind:'checkbox',checked:true }),plain('reference',labels.reference,{ max:120 }),
          ]))}
          {branch?.pay && button(['صرف قرض أو سلفة','Disburse loan or advance'],() => open(['صرف قرض أو سلفة','Disburse loan or advance'],personPath + '/loans',[
            ...payment(person.branchId),choose('kind',['النوع','Kind'],choices({ loan:['قرض','Loan'],advance:['سلفة','Advance'] })),
            money('amount',labels.amount),money('installment',['القسط الشهري','Monthly installment']),
            account('receivableAccountId',['حساب ذمم الموظفين','Employee receivable account'],['asset']),
          ],{ requestKey:true }))}
        </div>
        {detail.contracts.length > 0 && <Grid title={['العقود','Contracts']} headings={[labels.reference,labels.shift,labels.structure,labels.amount,['نهاية العقد','Contract end']]}>
          {detail.contracts.map((item) => <tr key={item.id}><td>{item.reference} · {showDay(item.startsOn)}</td><td>{item.shift.name}</td>
            <td>{item.structure.name}</td><td>{value(item.monthlySalary)}</td><td>{showDay(item.endsOn)}
              {branch?.payroll && button(['إنهاء العقد','End contract'],() => open(['إنهاء العقد','End contract'],personPath + '/contracts/' + item.id + '/end',
                [dateField(today,'endsOn',['نهاية العقد','Contract end'])],{ method:'PATCH' }))}</td></tr>)}
        </Grid>}
        {detail.documents.length > 0 && <ul>{detail.documents.map((item) => <li key={item.id}>{item.category} · {showDay(item.expiresOn)}
          <button className="enterprise-row-link" type="button" onClick={() => download(item)}>{item.name}</button></li>)}</ul>}
        {detail.attendance.length > 0 && <Grid title={['الحضور','Attendance']} headings={[labels.date,labels.status,labels.reference,['دقائق العمل','Worked minutes'],['الإضافي المعتمد','Approved overtime']]}>
          {detail.attendance.map((item) => <tr key={item.id}><td>{showDay(item.date)}</td><td>{t(attendanceNames[item.status])}</td><td>{item.reference}</td>
            <td>{item.workedMinutes}</td><td>{item.overtimeApprovedMinutes}
              {branch?.approve && item.status === 'present' && button(['اعتماد إضافي','Approve overtime'],() => open(['اعتماد إضافي','Approve overtime'],
                personPath + '/attendance/' + item.id + '/overtime',[plain('minutes',['الدقائق','Minutes'],{ kind:'number',min:0,max:1440,initial:String(item.overtimeApprovedMinutes) })],{ method:'PATCH' }))}</td></tr>)}
        </Grid>}
        {detail.leaves.length > 0 && <Grid title={['الإجازات','Leave']} headings={[labels.date,['نوع الإجازة','Leave type'],labels.status,['الإجراء','Action']]}>
          {detail.leaves.map((item) => <tr key={item.id}><td>{showDay(item.startsOn)} · {showDay(item.endsOn)}</td><td>{item.kind} · {t(item.paid ? ['مدفوعة','Paid'] : ['غير مدفوعة','Unpaid'])}</td>
            <td>{t(leaveNames[item.status])}</td><td>{branch?.approve && item.status === 'requested' && <>
              {button(['اعتماد','Approve'],() => save(personPath + '/leaves/' + item.id,'PATCH',{ status:'approved' }))}
              {button(['رفض','Reject'],() => save(personPath + '/leaves/' + item.id,'PATCH',{ status:'rejected' }))}
            </>}{branch?.approve && item.status === 'approved' && button(['إلغاء الإجازة','Cancel leave'],() => save(personPath + '/leaves/' + item.id,'PATCH',{ status:'cancelled' }))}</td></tr>)}
        </Grid>}
        {detail.loans.length > 0 && <Grid title={['القروض والسلف','Loans and advances']} headings={[labels.date,labels.reference,labels.amount,['الرصيد المتبقي','Remaining balance']]}>
          {detail.loans.map((item) => <tr key={item.id}><td>{showDay(item.date)}</td><td>{item.reference}</td><td>{value(item.amount)}</td><td>{value(item.remaining)}</td></tr>)}
        </Grid>}
        {detail.slips.map((item) => <button type="button" className="enterprise-row-link" key={item.id} onClick={() => {
          void load<Payslip>(path + '/payroll/' + item.runId + '/payslips/' + item.id).then(setSlip).catch(fail);
        }}>{t(['قسيمة الراتب','Payslip'])} · {shownMonth} · {value(item.net,item.currency)}</button>)}
      </section>}
    </>}
    {tab === 'payroll' && hasPayroll && <>
      {button(['إنشاء مسير رواتب','Create payroll run'],() => open(['إنشاء مسير رواتب','Create payroll run'],'/payroll',[
        plain('month',['الشهر','Month'],{ kind:'month',initial:shownMonth }),choose('branchId',labels.branch,branchChoices.filter((item) => item.payroll)),
        plain('reference',labels.reference,{ max:80 }),journal(['general']),
        account('expenseAccountId',['حساب مصروف الرواتب','Salary expense account'],['expense']),
        account('payableAccountId',['حساب الرواتب المستحقة','Wages payable account'],['liability']),
      ],{ requestKey:true }))}
      {runs && <Grid title={['مسيرات الرواتب','Payroll runs']} headings={[labels.reference,labels.date,labels.status]}>
        {runs.rows.map((item) => <tr key={item.id}><td><button className="enterprise-row-link" type="button" disabled={busy}
          onClick={() => { if (runId !== item.id) { setRunId(item.id); setPayroll(undefined); } setEditor(undefined); setSlip(undefined); }}>{item.reference}</button></td>
          <td>{showDay(item.startsOn)} · {showDay(item.endsOn)}</td><td>{t(runNames[item.status])}</td></tr>)}
      </Grid>}
      {payroll && <section className="enterprise-stack" aria-label={t(['مسير الرواتب','Payroll run'])}>
        <h3>{payroll.reference} · {t(runNames[payroll.status])}</h3>
        <div className="platform-inline">
          {payrollBranch?.payroll && ['draft','calculated'].includes(payroll.status) && button(['حساب الرواتب','Calculate payroll'],() => save(runPath + '/calculate','PATCH',{}))}
          {payrollBranch?.approve && payroll.status === 'calculated' && button(['اعتماد الرواتب','Approve payroll'],() => save(runPath + '/approve','PATCH',{ decision:'approve' }))}
          {payrollBranch?.approve && payroll.status === 'approved' && button(['إعادة فتح المسير','Reopen payroll'],() => save(runPath + '/approve','PATCH',{ decision:'reopen' }))}
          {payrollBranch?.post && payroll.status === 'approved' && button(['ترحيل الرواتب','Post payroll'],() => open(['ترحيل الرواتب','Post payroll'],runPath + '/post',
            [dateField(showDay(payroll.endsOn))],{ method:'PATCH',requestKey:true }))}
          {payrollBranch?.pay && payroll.status === 'posted' && button(['صرف الرواتب','Disburse payroll'],() => open(['صرف الرواتب','Disburse payroll'],runPath + '/pay',
            payment(payroll.branchId),{ method:'PATCH',requestKey:true }))}
        </div>
        {payroll.payrollEntry && <p>{t(['قيد الرواتب','Payroll entry'])} · <bdi>{payroll.payrollEntry.number}</bdi></p>}
        {payroll.settlement && <p>{t(['سند الصرف','Disbursement'])} · <bdi>{payroll.settlement.number}</bdi></p>}
        <Grid title={['قسائم الرواتب','Payslips']} headings={[[ 'الموظف','Employee'],['الإجمالي','Gross'],['الاستقطاعات','Deductions'],labels.net]}>
          {payroll.payslips.map((row) => <tr key={row.id}><td>{['approved','posted','paid'].includes(payroll.status)
            ? <button type="button" className="enterprise-row-link" onClick={() => {
              void load<Payslip>(path + runPath + '/payslips/' + row.id).then(setSlip).catch(fail);
            }}>{row.employeeName}</button> : row.employeeName}</td>
            <td>{value(row.gross,row.currency)}</td><td>{value(row.deductions,row.currency)}</td><td>{value(row.net,row.currency)}</td></tr>)}
        </Grid>
      </section>}
    </>}
    {activePage && activePage.total > activePage.pageSize && <div className="platform-inline">
      <button type="button" className="button button-subtle" disabled={busy || page <= 1} onClick={() => setPage(page - 1)}>{t(['السابق','Previous'])}</button>
      <button type="button" className="button button-subtle" disabled={busy || page * activePage.pageSize >= activePage.total} onClick={() => setPage(page + 1)}>{t(['التالي','Next'])}</button>
    </div>}
    {slip && <section className="enterprise-stack" data-hr-payslip aria-label={t(['قسيمة الراتب','Payslip'])}>
      <style>{'@media print { body:has([data-hr-payslip]) * { visibility:hidden } [data-hr-payslip],[data-hr-payslip] * { visibility:visible } [data-hr-payslip] { position:absolute; top:0; left:0; width:100%; background:white; color:black } [data-hr-payslip] button { display:none } }'}</style>
      <h3>{slip.slip.employeeName} · {t(['قسيمة الراتب','Payslip'])}</h3>
      <p>{showDay(slip.period.start)} · {showDay(slip.period.end)} · {t(runNames[slip.period.status])}</p>
      <dl className="enterprise-fields">
        <div><dt>{t(['الراتب الأساسي','Base salary'])}</dt><dd>{value(slip.slip.base,slip.slip.currency)}</dd></div>
        <div><dt>{t(['الإجمالي','Gross'])}</dt><dd>{value(slip.slip.gross,slip.slip.currency)}</dd></div>
        <div><dt>{t(['الاستقطاعات','Deductions'])}</dt><dd>{value(slip.slip.deductions,slip.slip.currency)}</dd></div>
        <div><dt>{t(labels.net)}</dt><dd>{value(slip.slip.net,slip.slip.currency)}</dd></div>
      </dl>
      <ul>{slip.slip.snapshot.lines.map((line,index) => <li key={line.code + index}>{line.name} · {value(line.amount,slip.slip.currency)}</li>)}</ul>
      <div className="platform-inline">{button(['طباعة','Print'],() => window.print())}{button(['إغلاق','Close'],() => setSlip(undefined))}</div>
    </section>}
  </div>;
}
