'use client';

import { useEffect, useState, type ReactNode } from 'react';
import type { Text } from '@erp/i18n';
import { usePreferences } from './index';
import { EnterpriseActionForm, type FormAction, type FormField, type FormOption } from './enterprise-action-form';

type Branch = FormOption & { admin: boolean; plan: boolean; operate: boolean };
type Profile = FormOption & { branchId: string };
type Center = FormOption & { branchId: string; active: boolean; parallelSlots: number; hourlyLabor: string; hourlyOverhead: string };
type Product = { id: string; sku: string; name: string; unit: { code: string } };
type Line = { id: string; productId: string; kind: 'material' | 'byproduct'; quantity: string; allocationPercent: string };
type Route = { id: string; center: Center; name: string; sequence: number; minutesPerBatch: number; setupMinutes: number };
type Bom = FormOption & { branchId: string; productId: string; version: number; batchQuantity: string;
  status: keyof typeof bomStatuses; lines?: Line[]; routing?: Route[] };
type Order = FormOption & { profile: Profile; bom: Bom; target: string; produced: string; wip: string;
  scheduledStart: string; scheduledEnd: string; status: keyof typeof orderStatuses };
type Material = { id: string; productId: string; required: string; used: string; wasted: string };
type Reservation = { id: string; materialId: string; inventory: { quantity: string; consumed: string; releasedAt: string | null } };
type Step = FormOption & { centerId: string; sequence: number; scheduledStart: string; scheduledEnd: string; loggedMinutes: number };
type Inspection = { id: string; date: string; checkName: string; reference: string; passed: boolean; quantity: string };
type Activity = { id: string; kind: keyof typeof eventNames; date: string; reference: string; wipChange: string; inspectionId: string | null };
type Detail = { row: Order; materials: Material[]; reservations: Reservation[]; steps: Step[]; inspections: Inspection[]; events: Activity[] };
type Need = { productId: string; sku: string; name: string; depth: number; required: string; available: string; shortage: string };
type Setup = { baseCurrency: string; timeZone: string; branches: Branch[]; profiles: Profile[]; centers: Center[]; products: Product[];
  locations: (FormOption & { warehouse: { branchId: string } })[]; accounts: (FormOption & { type: string })[]; journals: FormOption[] };
type Page = { rows: Order[]; total: number; pageSize: number };

const tabs = { orders: ['أوامر الإنتاج','Work orders'], boms: ['قوائم المواد','Bills of materials'], setup: ['الإعدادات','Setup'] } satisfies Record<string, Text>;
const bomStatuses = { draft: ['مسودة','Draft'], active: ['نشطة','Active'], retired: ['متوقفة','Retired'] } satisfies Record<string, Text>;
const orderStatuses = { planned: ['مخطط','Planned'], released: ['قيد الإنتاج','Released'], completed: ['مكتمل','Completed'],
  cancelled: ['ملغى','Cancelled'] } satisfies Record<string, Text>;
const eventNames = { reserve: ['حجز','Reservation'], consume: ['استهلاك','Consumption'], waste: ['هدر','Waste'],
  work: ['عمل','Work'], output: ['إنتاج','Output'], close: ['إقفال','Close'], cancel: ['إلغاء','Cancel'] } satisfies Record<string, Text>;
const labels = { code: ['الرمز','Code'], name: ['الاسم','Name'], date: ['التاريخ','Date'], status: ['الحالة','Status'],
  product: ['الصنف','Product'], quantity: ['الكمية','Quantity'], reference: ['المرجع','Reference'],
  branch: ['الفرع','Branch'], action: ['الإجراء','Action'], wip: ['العمل تحت التنفيذ','WIP'] } satisfies Record<string, Text>;
const field = (name: string,label: Text, extra?: Partial<FormField>): FormField => ({ name,label,...extra });
const choose = (name: string,label: Text, choices: FormOption[], extra?: Partial<FormField>) => field(name,label,{ kind:'select',choices,...extra });
const identityFields = [field('code',labels.code,{ max:24 }),field('name',labels.name,{ max:120 })];
const quantity = (name: string,label: Text = labels.quantity,initial?: string,optional = false) => field(name,label,{ initial,optional,max:22 });
const traceField = (name = 'trace') => field(name,['أكواد الدفعات أو الأرقام التسلسلية (الرمز، الكمية، الانتهاء الاختياري)',
  'Lots or serials (code, quantity, optional expiry)'],{ kind:'textarea',optional:true,max:8000 });
function traces(value: unknown) {
  return String(value ?? '').split(/[\r\n;]+/).map((part) => part.trim()).filter(Boolean).map((part) => {
    const [code,quantity,expiry] = part.split(',').map((item) => item.trim());
    return { code,quantity:quantity || '1',expiresOn:expiry || undefined };
  });
}
function localDateTime(value: string) {
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0,16);
}
class ManufacturingError extends Error {
  constructor(readonly status: number) { super('Manufacturing request failed'); }
}
async function request<T>(url: string, signal?: AbortSignal, change?: { method: 'POST' | 'PATCH'; body: object }): Promise<T> {
  const response = await fetch(url,{ signal,method:change?.method,cache:'no-store',
    headers:change ? { 'Content-Type':'application/json' } : undefined,body:change ? JSON.stringify(change.body) : undefined });
  if (!response.ok) throw new ManufacturingError(response.status);
  return response.json();
}
function Table({ title,columns,children }: { title: Text; columns: Text[]; children: ReactNode }) {
  const { t } = usePreferences();
  return <div className="enterprise-table-wrap"><table className="enterprise-table" aria-label={t(title)}>
    <thead><tr>{columns.map((item) => <th key={item[1]} scope="col">{t(item)}</th>)}</tr></thead><tbody>{children}</tbody>
  </table></div>;
}

export function ManufacturingWorkspace({ companyPath,selectedBranch }: { companyPath: string; selectedBranch: string | null }) {
  const { t,preferences } = usePreferences();
  const api = '/workspace-api' + companyPath + '/manufacturing';
  const [tab,setTab] = useState<keyof typeof tabs>('orders');
  const [setup,setSetup] = useState<Setup>();
  const [boms,setBoms] = useState<Bom[]>([]);
  const [orders,setOrders] = useState<Page>();
  const [selectedBom,setSelectedBom] = useState('');
  const [selectedOrder,setSelectedOrder] = useState('');
  const [detail,setDetail] = useState<Detail>();
  const [plan,setPlan] = useState<Need[]>();
  const [editor,setEditor] = useState<FormAction>();
  const [page,setPage] = useState(1);
  const [revision,refresh] = useState(0);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState<number>();
  const branchQuery = selectedBranch ? new URLSearchParams({ branchId:selectedBranch }) : new URLSearchParams();
  const branchSearch = branchQuery.toString();
  const branches = (setup?.branches ?? []).filter((item) => !selectedBranch || item.id === selectedBranch);
  const profileOptions = (setup?.profiles ?? []).filter((item) => branches.some((branch) => branch.id === item.branchId));
  const byProduct = new Map((setup?.products ?? []).map((item) => [item.id,item]));
  const products = (setup?.products ?? []).map((item) => ({ id:item.id,name:item.name,code:item.sku }));
  const bom = boms.find((item) => item.id === selectedBom);
  const row = detail?.row;
  const grant = branches.find((branch) => branch.id === row?.profile.branchId);
  const adminBom = branches.some((branch) => branch.id === bom?.branchId && branch.admin);
  const orderPath = '/orders/' + selectedOrder;
  const bomPath = '/boms/' + selectedBom;
  const today = new Intl.DateTimeFormat('en-CA',{ timeZone:setup?.timeZone ?? 'UTC',year:'numeric',month:'2-digit',day:'2-digit' }).format(new Date());
  const fail = (reason: unknown) => setError(reason instanceof ManufacturingError ? reason.status : 500);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.all([
      request<Setup>(api + '/setup',controller.signal).then(setSetup),
      request<Bom[]>(api + '/boms?' + branchSearch,controller.signal).then(setBoms),
    ]).catch((reason: unknown) => { if (!controller.signal.aborted) fail(reason); });
    return () => controller.abort();
  },[api, branchSearch, revision]);
  useEffect(() => {
    if (tab !== 'orders') return;
    const controller = new AbortController();
    const search = new URLSearchParams(branchSearch); search.set('page',String(page));
    void request<Page>(api + '/orders?' + search,controller.signal).then(setOrders)
      .catch((reason: unknown) => { if (!controller.signal.aborted) fail(reason); });
    return () => controller.abort();
  },[api, branchSearch, page, revision, tab]);
  useEffect(() => {
    if (tab !== 'orders' || !selectedOrder) return;
    const controller = new AbortController();
    void request<Detail>(api + orderPath,controller.signal).then(setDetail)
      .catch((reason: unknown) => { if (!controller.signal.aborted) fail(reason); });
    return () => controller.abort();
  },[api, orderPath, revision, selectedOrder, tab]);

  function save(endpoint: string,method: 'POST' | 'PATCH',body: object) {
    setBusy(true); setError(undefined);
    void request<{ id?: string }>(api + endpoint,undefined,{ method,body }).then((result) => {
      if (endpoint === '/orders' && result.id) { setSelectedOrder(result.id); setDetail(undefined); }
      if (endpoint === '/boms' && result.id) { setSelectedBom(result.id); setPlan(undefined); }
      setEditor(undefined); refresh((value) => value + 1);
    }).catch(fail).finally(() => setBusy(false));
  }
  function open(title: Text,target: string,fields: FormField[],options?: Partial<FormAction>) {
    setError(undefined); setEditor({ title,path:target,fields,...options });
  }
  function post(title: Text,action: string,fields: FormField[],options?: Partial<FormAction>) {
    open(title,orderPath + '/' + action,[field('date',labels.date,{ kind:'date',initial:today }),field('reference',labels.reference,{ max:80 }),...fields],
      { requestKey:action !== 'inspections',...options });
  }
  const action = (title: Text,invoke: () => void) => <button className="button button-subtle" type="button" disabled={busy} onClick={invoke}>{t(title)}</button>;
  const account = (name: string,label: Text,type: string) => choose(name,label,setup?.accounts.filter((item) => item.type === type) ?? []);
  const itemName = (id: string) => byProduct.get(id)?.name ?? id;
  const dateTime = (value: string) => new Intl.DateTimeFormat(preferences.locale,{ timeZone:setup?.timeZone,dateStyle:'medium',timeStyle:'short' }).format(new Date(value));
  const date = (value: string) => value.slice(0,10);
  const materialName = (id: string) => { const item = detail?.materials.find((line) => line.id === id); return item ? itemName(item.productId) : id; };
  const remaining = detail?.reservations.filter((item) => !item.inventory.releasedAt && Number(item.inventory.quantity) > Number(item.inventory.consumed)) ?? [];
  const availableChecks = detail?.inspections.filter((item) => item.passed && !detail.events.some((event) => event.inspectionId === item.id)) ?? [];
  const byproducts = row?.bom.lines?.filter((item) => item.kind === 'byproduct') ?? [];

  function recordOutput() {
    const fields: FormField[] = [choose('inspectionId',['فحص الجودة','Quality inspection'],availableChecks.map((item) => ({
      id:item.id,name:item.reference + ' · ' + item.quantity,
    }))),traceField()];
    for (const item of byproducts) {
      fields.push(quantity(item.productId,['كمية المنتج الثانوي ' + itemName(item.productId),'By-product quantity · ' + itemName(item.productId)],undefined,true),
        traceField(item.productId + '-trace'));
    }
    post(['استلام الإنتاج','Receive production'],'output',fields,{ transform:(body) => ({
      date:body.date,reference:body.reference,idempotencyKey:body.idempotencyKey,inspectionId:body.inspectionId,traceInputs:traces(body.trace),
      byproducts:byproducts.filter((item) => body[item.productId]).map((item) => ({ productId:item.productId,
        quantity:body[item.productId],traceInputs:traces(body[item.productId + '-trace']) })),
    }) });
  }

  return <div className="enterprise-stack" aria-busy={busy}>
    {error && <p role="alert" className="enterprise-alert">{t(error === 409
      ? ['راجع حالة الأمر والتواريخ والسعة والكميات.','Check the order status, dates, capacity and quantities.']
      : ['تعذر إكمال طلب التصنيع.','Manufacturing request could not be completed.'])}</p>}
    <nav className="enterprise-tabs" aria-label={t(['أقسام التصنيع','Manufacturing sections'])}>
      {(Object.keys(tabs) as (keyof typeof tabs)[]).map((item) => <button type="button" className="button button-subtle" aria-pressed={tab === item}
        key={item} disabled={busy} onClick={() => { setTab(item); setEditor(undefined); setError(undefined); }}>{t(tabs[item])}</button>)}
    </nav>
    {editor && <EnterpriseActionForm key={editor.path + editor.title[1]} editor={editor} save={save} busy={busy} cancel={() => setEditor(undefined)} />}
    {tab === 'setup' && setup && <>
      {branches.some((branch) => branch.admin) && <div className="platform-inline">
        {action(['إضافة إعداد إنتاج','Add production profile'],() => open(['إضافة إعداد إنتاج','Add production profile'],'/profiles',[
          ...identityFields,choose('branchId',labels.branch,branches.filter((branch) => branch.admin)),
          choose('materialLocationId',['موقع المواد','Material location'],setup.locations),
          choose('outputLocationId',['موقع الإنتاج','Output location'],setup.locations),choose('journalId',['دفتر التصنيع','Manufacturing journal'],setup.journals),
          account('wipAccountId',['حساب العمل تحت التنفيذ','WIP account'],'asset'),
          account('laborAccountId',['حساب العمل','Labor account'],'expense'),account('overheadAccountId',['حساب التكاليف غير المباشرة','Overhead account'],'expense'),
          account('scrapAccountId',['حساب الهدر','Scrap account'],'expense'),
        ]))}
        {action(['إضافة مركز عمل','Add work center'],() => open(['إضافة مركز عمل','Add work center'],'/centers',[
          ...identityFields,choose('branchId',labels.branch,branches.filter((branch) => branch.admin)),
          field('parallelSlots',['السعة المتوازية','Parallel capacity'],{ kind:'number',initial:'1',min:1,max:50 }),
          field('hourlyLabor',['تكلفة ساعة العمل','Hourly labor'],{ kind:'money',initial:'0' }),
          field('hourlyOverhead',['التكاليف غير المباشرة للساعة','Hourly overhead'],{ kind:'money',initial:'0' }),
          field('active',['نشط','Active'],{ kind:'checkbox',checked:true }),
        ]))}
      </div>}
      <ul>{profileOptions.map((item) => <li key={item.id}>{item.code} · {item.name}</li>)}</ul>
      <Table title={['مراكز العمل','Work centers']} columns={[labels.name,['السعة','Capacity'],['العمل','Labor'],['التكاليف غير المباشرة','Overhead'],labels.action]}>
        {setup.centers.filter((item) => branches.some((branch) => branch.id === item.branchId)).map((item) => <tr key={item.id}>
          <td>{item.name}</td><td>{item.parallelSlots}</td><td>{item.hourlyLabor}</td><td>{item.hourlyOverhead}</td>
          <td>{branches.some((branch) => branch.id === item.branchId && branch.admin) && action(['تعديل','Edit'],() => open(['تعديل مركز العمل','Edit work center'],
            '/centers/' + item.id,[field('name',labels.name,{ initial:item.name }),
              field('parallelSlots',['السعة المتوازية','Parallel capacity'],{ kind:'number',initial:String(item.parallelSlots),min:1,max:50 }),
              field('hourlyLabor',['تكلفة ساعة العمل','Hourly labor'],{ kind:'money',initial:item.hourlyLabor }),
              field('hourlyOverhead',['التكاليف غير المباشرة للساعة','Hourly overhead'],{ kind:'money',initial:item.hourlyOverhead }),
              field('active',['نشط','Active'],{ kind:'checkbox',checked:item.active }),
            ],{ method:'PATCH' }))}</td></tr>)}
      </Table>
    </>}
    {tab === 'boms' && setup && <>
      {branches.some((branch) => branch.admin) && action(['إضافة قائمة مواد','Add bill of materials'],() => open(['إضافة قائمة مواد','Add bill of materials'],'/boms',[
        ...identityFields,choose('branchId',labels.branch,branches.filter((branch) => branch.admin)),choose('productId',labels.product,products),
        field('version',['الإصدار','Version'],{ kind:'number',min:1,initial:'1' }),quantity('batchQuantity',['كمية الدفعة','Batch quantity'],'1'),
      ]))}
      <Table title={tabs.boms} columns={[labels.code,labels.product,labels.status]}>
        {boms.map((item) => <tr key={item.id}><td><button type="button" className="enterprise-row-link" onClick={() => {
          setSelectedBom(item.id); setEditor(undefined); setPlan(undefined);
        }}>{item.code} · {item.name}</button></td><td>{itemName(item.productId)}</td><td>{t(bomStatuses[item.status])}</td></tr>)}
      </Table>
      {bom && <section className="enterprise-stack" aria-label={t(['قائمة المواد','Bill of materials'])}>
        <h3>{bom.name} · {itemName(bom.productId)}</h3>
        {adminBom && bom.status === 'draft' && <div className="platform-inline">
          {action(['إضافة مكون','Add material or by-product'],() => open(['إضافة مكون','Add material or by-product'],bomPath + '/lines',[
            choose('productId',labels.product,products.filter((item) => item.id !== bom.productId)),
            choose('kind',['النوع','Kind'],[{ id:'material',name:'',title:['مادة','Material'] },{ id:'byproduct',name:'',title:['منتج ثانوي','By-product'] }] as (FormOption & { title: Text })[]),
            quantity('quantity'),field('allocationPercent',['نسبة التكلفة','Cost allocation percentage'],{ kind:'money',initial:'0' }),
          ]))}
          {action(['إضافة عملية','Add routing operation'],() => open(['إضافة عملية','Add routing operation'],bomPath + '/routing',[
            field('name',labels.name),choose('centerId',['مركز العمل','Work center'],setup.centers.filter((item) => item.active && item.branchId === bom.branchId)),
            field('sequence',['التسلسل','Sequence'],{ kind:'number',initial:String((bom.routing?.at(-1)?.sequence ?? 0) + 1),min:1,max:1000 }),
            field('minutesPerBatch',['دقائق الدفعة','Minutes per batch'],{ kind:'number',min:1,max:100800 }),
            field('setupMinutes',['دقائق الإعداد','Setup minutes'],{ kind:'number',min:0,max:100800,initial:'0' }),
          ]))}
          {action(['تفعيل القائمة','Activate BOM'],() => save(bomPath + '/activate','PATCH',{}))}
        </div>}
        <Table title={['مواد القائمة','BOM materials']} columns={[labels.product,labels.quantity,['نسبة التكلفة','Cost allocation'],labels.action]}>
          {bom.lines?.map((item) => <tr key={item.id}><td>{itemName(item.productId)} · {t(item.kind === 'material' ? ['مادة','Material'] : ['منتج ثانوي','By-product'])}</td>
            <td>{item.quantity}</td><td>{item.allocationPercent}%</td><td>{adminBom && bom.status === 'draft' && action(['إزالة','Remove'],() =>
              save(bomPath + '/line/' + item.id + '/remove','PATCH',{}))}</td></tr>)}
        </Table>
        <Table title={['مسار الإنتاج','Routing']} columns={[[ 'التسلسل','Sequence'],labels.name,['مركز العمل','Work center'],['دقائق الدفعة','Minutes per batch'],labels.action]}>
          {bom.routing?.map((item) => <tr key={item.id}><td>{item.sequence}</td><td>{item.name}</td><td>{item.center.name}</td><td>{item.minutesPerBatch}</td>
            <td>{adminBom && bom.status === 'draft' && action(['إزالة','Remove'],() => save(bomPath + '/routing/' + item.id + '/remove','PATCH',{}))}</td></tr>)}
        </Table>
        {bom.status === 'active' && <form className="enterprise-fields" onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          const query = new URLSearchParams({ profileId:String(form.get('profileId')),target:String(form.get('target')) });
          setError(undefined); void request<Need[]>(api + bomPath + '/plan?' + query).then(setPlan).catch(fail);
        }}>
          <label>{t(['إعداد الإنتاج','Production profile'])}<select name="profileId" required defaultValue="">
            <option value="">—</option>{profileOptions.filter((item) => item.branchId === bom.branchId).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select></label>
          <label>{t(['الكمية المستهدفة','Target quantity'])}<input name="target" inputMode="decimal" required defaultValue={bom.batchQuantity} /></label>
          <button type="submit" className="button button-subtle">{t(['حساب خطة المواد','Calculate material plan'])}</button>
        </form>}
        {plan && <Table title={['احتياجات المواد','Material requirements']} columns={[labels.product,['المستوى','Level'],['المطلوب','Required'],['المتاح','Available'],['العجز','Shortage']]}>
          {plan.map((item) => <tr key={item.productId}><td>{item.sku} · {item.name}</td><td>{item.depth}</td><td>{item.required}</td>
            <td>{item.available}</td><td>{item.shortage}</td></tr>)}
        </Table>}
      </section>}
    </>}
    {tab === 'orders' && setup && <>
      {branches.some((branch) => branch.plan) && action(['إضافة أمر إنتاج','Add work order'],() => open(['إضافة أمر إنتاج','Add work order'],'/orders',[
        ...identityFields,choose('bomId',['قائمة المواد','Bill of materials'],boms.filter((item) => item.status === 'active')),
        choose('profileId',['إعداد الإنتاج','Production profile'],profileOptions),quantity('target',['الكمية المستهدفة','Target quantity']),
        field('scheduledStart',['بداية الجدول','Scheduled start'],{ kind:'datetime-local' }),
      ],{ requestKey:true }))}
      {orders && <Table title={tabs.orders} columns={[labels.name,labels.status,['الموعد','Scheduled'],['الكمية المنتجة','Produced']]}>
        {orders.rows.map((item) => <tr key={item.id}><td><button type="button" className="enterprise-row-link" onClick={() => {
          if (selectedOrder !== item.id) { setSelectedOrder(item.id); setDetail(undefined); }
          setEditor(undefined);
        }}>{item.code} · {item.name}</button></td><td>{t(orderStatuses[item.status])}</td><td>{dateTime(item.scheduledStart)}</td><td>{item.produced} / {item.target}</td></tr>)}
      </Table>}
      {orders && orders.total > orders.pageSize && <div className="platform-inline">
        <button type="button" className="button button-subtle" disabled={page <= 1} onClick={() => setPage(page - 1)}>{t(['السابق','Previous'])}</button>
        <button type="button" className="button button-subtle" disabled={page * orders.pageSize >= orders.total} onClick={() => setPage(page + 1)}>{t(['التالي','Next'])}</button>
      </div>}
      {row && detail && <section className="enterprise-stack" aria-label={t(['تفاصيل أمر الإنتاج','Work order details'])}>
        <h3>{row.name} · {t(orderStatuses[row.status])}</h3>
        <p>{itemName(row.bom.productId)} · {row.produced} / {row.target} · {t(labels.wip)} <bdi>{row.wip} {setup.baseCurrency}</bdi></p>
        <div className="platform-inline">
          {row.status === 'planned' && grant?.plan && <>
            {action(['إطلاق الأمر','Release work order'],() => save(orderPath + '/release','PATCH',{}))}
            {action(['إعادة الجدولة','Reschedule'],() => open(['إعادة الجدولة','Reschedule'],orderPath + '/schedule',[
              field('scheduledStart',['بداية الجدول','Scheduled start'],{ kind:'datetime-local',initial:localDateTime(row.scheduledStart) }),
            ],{ method:'PATCH' }))}
          </>}
          {(row.status === 'planned' || row.status === 'released') && grant?.operate &&
            action(['إلغاء أمر الإنتاج','Cancel work order'],() => post(['إلغاء أمر الإنتاج','Cancel work order'],'cancel',[],{ method:'PATCH' }))}
          {row.status === 'released' && grant?.operate && <>
            {action(['حجز مادة','Reserve material'],() => post(['حجز مادة','Reserve material'],'reservations',[
              choose('materialId',labels.product,detail.materials.map((item) => ({ id:item.id,name:itemName(item.productId) }))),quantity('quantity'),
            ],{ transform:({ materialId,quantity,...header }) => ({ ...header,lines:[{ materialId,quantity }] }) }))}
            {remaining.length > 0 && (['consumption','waste'] as const).map((kind) => <span key={kind}>{action(
              kind === 'consumption' ? ['استهلاك مادة','Consume material'] : ['تسجيل هدر','Record waste'],() => post(
                kind === 'consumption' ? ['استهلاك مادة','Consume material'] : ['تسجيل هدر','Record waste'],kind,[
                  choose('reservationId',['الحجز','Reservation'],remaining.map((item) => ({ id:item.id,
                    name:materialName(item.materialId) + ' · ' + item.inventory.consumed + ' / ' + item.inventory.quantity }))),quantity('quantity'),traceField(),
                ],{ transform:({ reservationId,quantity,trace,...header }) => ({ ...header,lines:[{ reservationId,quantity,traceInputs:traces(trace) }] }) }))}</span>)}
            {action(['تسجيل وقت العمل','Record work time'],() => post(['تسجيل وقت العمل','Record work time'],'work',[
              choose('stepId',['العملية','Operation'],detail.steps),field('minutes',['الدقائق','Minutes'],{ kind:'number',min:1,max:10080 }),
            ]))}
            {action(['تسجيل فحص','Record inspection'],() => post(['تسجيل فحص','Record inspection'],'inspections',[
              field('checkName',['اسم الفحص','Check name'],{ max:120 }),quantity('quantity'),field('passed',['ناجح','Passed'],{ kind:'checkbox',checked:true }),
              field('notes',['ملاحظات','Notes'],{ optional:true,max:500 }),
            ]))}
            {availableChecks.length > 0 && action(['استلام الإنتاج','Receive production'],recordOutput)}
            {row.produced === row.target && action(['إقفال الإنتاج','Close production'],() => post(['إقفال الإنتاج','Close production'],'close',[],{ method:'PATCH' }))}
          </>}
        </div>
        <Table title={['المواد','Materials']} columns={[labels.product,['المطلوب','Required'],['المستخدم','Used'],['الهدر','Waste']]}>
          {detail.materials.map((item) => <tr key={item.id}><td>{itemName(item.productId)}</td><td>{item.required}</td><td>{item.used}</td><td>{item.wasted}</td></tr>)}
        </Table>
        <Table title={['جدول العمليات','Operation schedule']} columns={[labels.name,['البداية','Start'],['النهاية','End'],['دقائق العمل','Logged minutes']]}>
          {detail.steps.map((item) => <tr key={item.id}><td>{item.sequence} · {item.name}</td><td>{dateTime(item.scheduledStart)}</td>
            <td>{dateTime(item.scheduledEnd)}</td><td>{item.loggedMinutes}</td></tr>)}
        </Table>
        {detail.inspections.length > 0 && <Table title={['فحوص الجودة','Quality inspections']} columns={[labels.date,labels.name,labels.quantity,labels.status]}>
          {detail.inspections.map((item) => <tr key={item.id}><td>{date(item.date)}</td><td>{item.checkName} · {item.reference}</td>
            <td>{item.quantity}</td><td>{t(item.passed ? ['ناجح','Passed'] : ['راسب','Failed'])}</td></tr>)}
        </Table>}
        <Table title={['حركة الإنتاج','Production activity']} columns={[labels.date,labels.reference,labels.status,labels.wip]}>
          {detail.events.map((item) => <tr key={item.id}><td>{date(item.date)}</td><td>{item.reference}</td>
            <td>{t(eventNames[item.kind])}</td><td><bdi>{item.wipChange} {setup.baseCurrency}</bdi></td></tr>)}
        </Table>
      </section>}
    </>}
  </div>;
}
