'use client';

import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { Text } from '@erp/i18n';
import { usePreferences } from './index';
import { pendingCheckouts } from './pos-offline';
import { PosRegister, type PosChannel, type PosReceipt } from './pos-register';

type Terminal = { id: string; code: string; name: string; branchId: string; branchName: string; active: boolean;
  canAdmin: boolean; canOperate: boolean; canRefund: boolean; shiftId: string | null };
type Setup = { company: { baseCurrency: string; timeZone: string }; admin: boolean; actorId: string; terminals: Terminal[];
  gateways: { id: string; name: string }[] };
type Shift = { id: string; openedAt: string; openingCash: string; closedAt: string | null; countedCash: string | null;
  expectedCash: string | null; discrepancyNote: string | null; own: boolean };
type History = { rows: Shift[]; pageSize: number; total: number };
type ReceiptHistory = { rows: { id: string; number: string; date: string; amount: string; currency: string; originalId: string | null }[];
  pageSize: number; total: number };
type Option = { id: string; code: string; name: string };

const codeLabel: Text = ['الرمز', 'Code'];
const nameLabel: Text = ['الاسم', 'Name'];
const branchLabel: Text = ['الفرع', 'Branch'];
const statusLabel: Text = ['الحالة', 'Status'];
const cashPattern = '[0-9]{1,16}([.][0-9]{1,4})?';
const read = (form: FormData, field: string) => String(form.get(field) ?? '').trim();

class PosError extends Error {
  constructor(readonly status: number) { super('Point of sale request failed'); }
}

async function request<T>(base: string, path: string, options?: { signal?: AbortSignal; method?: string; data?: object }): Promise<T> {
  const response = await fetch('/workspace-api' + base + path, {
    cache: 'no-store', signal: options?.signal, method: options?.method,
    headers: options?.data ? { 'Content-Type': 'application/json' } : undefined,
    body: options?.data ? JSON.stringify(options.data) : undefined,
  });
  if (!response.ok) throw new PosError(response.status);
  return response.json();
}

function PosOption({ base, resource, field, label, valueChanged, branchId, path = '/options' }: {
  base: string; resource: string; field: string; label: Text; valueChanged?: (value: string) => void; branchId?: string; path?: string;
}) {
  const { t } = usePreferences();
  const id = useId();
  const [search, setSearch] = useState('');
  const [value, setValue] = useState('');
  const [selected, setSelected] = useState<Option>();
  const [items, setItems] = useState<Option[]>([]);
  const [problem, setProblem] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ search });
    if (branchId) params.set('branchId', branchId);
    const timer = setTimeout(() => {
      void request<Option[]>(base, path + '/' + resource + '?' + params, { signal: controller.signal })
        .then((rows) => { setItems(rows); setProblem(false); })
        .catch(() => { if (!controller.signal.aborted) setProblem(true); });
    }, 150);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [base, resource, branchId, search, path]);
  const choices = selected && !items.some((item) => item.id === selected.id) ? [selected, ...items] : items;
  return <div className="master-lookup">
    <label htmlFor={id + '-search'}>{t(['ابحث عن ', 'Find '])}{t(label)}</label>
    <input type="search" maxLength={120} id={id + '-search'} value={search} onChange={(event) => setSearch(event.target.value)} />
    <label htmlFor={id}>{t(label)}</label>
    <select id={id} name={field} value={value} required onChange={(event) => {
      const key = event.target.value;
      setValue(key); setSelected(choices.find((item) => item.id === key)); valueChanged?.(key);
    }}>
      <option value="">—</option>{choices.map((item) => <option key={item.id} value={item.id}>{item.code} · {item.name}</option>)}
    </select>
    {problem && <span role="alert">{t(['تعذر تحميل الخيارات.', 'The options could not be loaded.'])}</span>}
  </div>;
}

function TerminalForm({ base, busy, save, close }: {
  base: string; busy: boolean; save: (data: object) => void; close: () => void;
}) {
  const { t } = usePreferences();
  const [branchId, setBranchId] = useState('');
  return <form className="enterprise-form" aria-label={t(['محطة نقطة البيع', 'POS terminal'])} onSubmit={(event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    save(Object.fromEntries(['code','name','branchId','locationId','cashAccountId','customerId','priceListId','salesJournalId']
      .map((key) => [key, read(form, key)])));
  }}>
    <div className="enterprise-fields">
      <label>{t(codeLabel)}<input name="code" maxLength={24} required /></label>
      <label>{t(nameLabel)}<input name="name" maxLength={120} required /></label>
      <PosOption base={base} resource="branches" field="branchId" label={branchLabel} valueChanged={setBranchId} />
      {branchId && <>
        <PosOption key={branchId + '-location'} base={base} resource="locations" field="locationId" label={['موقع المخزون', 'Stock location']} branchId={branchId} />
        <PosOption key={branchId + '-cash'} base={base} resource="cash-accounts" field="cashAccountId" label={['صندوق النقدية', 'Cash drawer']} branchId={branchId} />
      </>}
      <PosOption base={base} resource="customers" field="customerId" label={['عميل المبيعات المباشرة', 'Walk-in customer']} />
      <PosOption base={base} resource="price-lists" field="priceListId" label={['قائمة الأسعار', 'Price list']} />
      <PosOption base={base} resource="journals" field="salesJournalId" label={['دفتر المبيعات', 'Sales journal']} />
    </div>
    <div className="enterprise-actions">
      <button className="button button-solid" disabled={busy || !branchId}>{t(['حفظ المحطة', 'Save terminal'])}</button>
      <button className="button button-subtle" type="button" disabled={busy} onClick={close}>{t(['إلغاء', 'Cancel'])}</button>
    </div>
  </form>;
}

export function PosWorkspace({ companyPath, selectedBranch }: { companyPath: string; selectedBranch: string | null }) {
  const { t, preferences } = usePreferences();
  const base = companyPath + '/pos';
  const [setup, setSetup] = useState<Setup>();
  const [terminalId, setTerminalId] = useState('');
  const [activeShift, setActiveShift] = useState<Shift>();
  const [channels, setChannels] = useState<PosChannel[]>([]);
  const [receipts, setReceipts] = useState<ReceiptHistory>();
  const [receiptPage, setReceiptPage] = useState(1);
  const [preview, setPreview] = useState<PosReceipt>();
  const [receiptVersion, setReceiptVersion] = useState(0);
  const [channelVersion, setChannelVersion] = useState(0);
  const [creatingChannel, setCreatingChannel] = useState(false);
  const [queueBlockedClose, setQueueBlockedClose] = useState(false);
  const [history, setHistory] = useState<History>();
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<number>();
  const openKey = useRef('');
  const refundKeys = useRef(new Map<string, string>());

  const terminals = setup?.terminals.filter((item) => !selectedBranch || item.branchId === selectedBranch) ?? [];
  const terminal = terminals.find((item) => item.id === terminalId);
  const shiftId = terminal?.shiftId;
  const browserScope = base + ':' + setup?.actorId + ':' + terminalId;
  const registerRequest = useCallback(<T,>(path: string, opts?: Parameters<typeof request<T>>[2]) => request<T>(base, path, opts), [base]);
  const showReceipt = useCallback((receipt: PosReceipt) => {
    setPreview(receipt); setReceiptPage(1); setReceiptVersion((version) => version + 1);
  }, []);
  const load = useCallback(async (signal?: AbortSignal) => {
    setSetup(await request<Setup>(base, '/setup', { signal }));
  }, [base]);
  const loadShift = useCallback(async (signal?: AbortSignal) => {
    if (!terminalId) return;
    const [list, current] = await Promise.all([
      request<History>(base, '/terminals/' + terminalId + '/shifts?page=' + page, { signal }),
      shiftId ? request<Shift>(base, '/shifts/' + shiftId, { signal }) : Promise.resolve(undefined),
    ]);
    setHistory(list); setActiveShift(current);
  }, [base, terminalId, page, shiftId, receiptVersion]);
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal).catch((err: unknown) => { if (!controller.signal.aborted) setError(err instanceof PosError ? err.status : 500); });
    return () => controller.abort();
  }, [load]);
  useEffect(() => {
    const controller = new AbortController();
    void loadShift(controller.signal).catch((err: unknown) => { if (!controller.signal.aborted) setError(err instanceof PosError ? err.status : 500); });
    return () => controller.abort();
  }, [loadShift]);
  useEffect(() => {
    if (!terminalId) return;
    const controller = new AbortController();
    void request<PosChannel[]>(base, '/terminals/' + terminalId + '/channels', { signal: controller.signal })
      .then(setChannels).catch((err: unknown) => { if (!controller.signal.aborted) setError(err instanceof PosError ? err.status : 500); });
    return () => controller.abort();
  }, [base, terminalId, channelVersion]);
  useEffect(() => {
    if (!terminalId) return;
    const controller = new AbortController();
    void request<ReceiptHistory>(base, '/terminals/' + terminalId + '/receipts?page=' + receiptPage, { signal: controller.signal })
      .then(setReceipts).catch((err: unknown) => { if (!controller.signal.aborted) setError(err instanceof PosError ? err.status : 500); });
    return () => controller.abort();
  }, [base, terminalId, receiptPage, receiptVersion]);

  async function send<T>(path: string, method: string, data: object, after?: (response: T) => void) {
    setBusy(true); setError(undefined);
    try {
      const result = await request<T>(base, path, { method, data });
      after?.(result);
      await load();
    } catch (err) { setError(err instanceof PosError ? err.status : 500); }
    finally { setBusy(false); }
  }

  function choose(id: string) {
    openKey.current = '';
    setTerminalId(id); setPage(1); setHistory(undefined); setActiveShift(undefined); setError(undefined);
    setChannels([]); setReceipts(undefined); setReceiptPage(1); setPreview(undefined); setCreatingChannel(false); setQueueBlockedClose(false);
  }

  function open(event: FormEvent<HTMLFormElement>, id: string) {
    event.preventDefault();
    openKey.current ||= crypto.randomUUID();
    void send<Shift>('/terminals/' + id + '/shifts', 'POST', {
      openingCash: read(new FormData(event.currentTarget), 'openingCash'), idempotencyKey: openKey.current,
    }, (result) => { openKey.current = ''; setActiveShift(result); setPage(1); });
  }

  async function close(event: FormEvent<HTMLFormElement>, id: string) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setQueueBlockedClose(false);
    try {
      if ((await pendingCheckouts(browserScope + ':' + id)).length) { setQueueBlockedClose(true); return; }
    } catch { setError(500); return; }
    void send<Shift>('/shifts/' + id + '/close', 'PATCH', {
      countedCash: read(form, 'countedCash'), discrepancyNote: read(form, 'discrepancyNote') || null,
    }, () => { setActiveShift(undefined); setPage(1); });
  }

  function refund(shift: Shift, receipt: PosReceipt) {
    if (!window.confirm(t(['رد جميع أصناف ومدفوعات هذا الإيصال؟', 'Refund all items and tenders on this receipt?']))) return;
    const key = refundKeys.current.get(receipt.id) ?? crypto.randomUUID();
    refundKeys.current.set(receipt.id, key);
    void send<PosReceipt>('/shifts/' + shift.id + '/refunds', 'POST', { receiptId: receipt.id, idempotencyKey: key }, showReceipt);
  }

  const format = (time: string) => new Intl.DateTimeFormat(preferences.locale, {
    timeZone: setup?.company.timeZone, dateStyle: 'medium', timeStyle: 'short',
  }).format(new Date(time));
  const money = (amount: string | null) => amount === null ? '—' : amount + ' ' + setup?.company.baseCurrency;
  const message: Text = error === 409 ? ['راجع إعدادات المحطة، حالة الوردية، والفرق النقدي.', 'Check terminal setup, shift status, and any cash difference.']
    : ['تعذر إكمال طلب نقطة البيع.', 'The point-of-sale request could not be completed.'];

  return <div className="enterprise-stack" aria-busy={busy}>
    {error !== undefined && <p role="alert" className="enterprise-alert">{t(message)}</p>}
    {setup?.admin && <button className="button button-solid" type="button" disabled={busy} onClick={() => setCreating(true)}>
      {t(['إضافة محطة', 'Add terminal'])}</button>}
    {creating && <TerminalForm base={base} busy={busy} close={() => setCreating(false)}
      save={(values) => void send<Terminal>('/terminals', 'POST', values, (item) => { setCreating(false); choose(item.id); })} />}
    {setup && !terminals.length && <p>{t(['لا توجد محطات متاحة.', 'No terminals are available.'])}</p>}
    {terminals.length > 0 && <div className="enterprise-table-wrap"><table className="enterprise-table">
      <thead><tr>{[codeLabel, nameLabel, branchLabel, statusLabel].map((label) => <th key={label[1]} scope="col">{t(label)}</th>)}</tr></thead>
      <tbody>{terminals.map((item) => <tr key={item.id}><td><bdi>{item.code}</bdi></td>
        <td><button className="enterprise-row-link" type="button" disabled={busy} onClick={() => choose(item.id)}>{item.name}</button></td>
        <td>{item.branchName}</td><td>{t(item.active ? ['نشطة', 'Active'] : ['مؤرشفة', 'Archived'])}</td></tr>)}</tbody>
    </table></div>}
    {terminal && <section className="enterprise-stack" aria-label={t(['ورديات المحطة', 'Terminal shifts'])}>
      <h3>{terminal.name}</h3>
      {terminal.canAdmin && <form className="enterprise-form" key={terminal.id} aria-label={t(['تعديل المحطة', 'Edit terminal'])} onSubmit={(event) => {
        event.preventDefault(); const form = new FormData(event.currentTarget);
        void send('/terminals/' + terminal.id, 'PATCH', { name: read(form, 'name'), active: form.has('active') });
      }}><div className="enterprise-fields">
        <label>{t(nameLabel)}<input name="name" defaultValue={terminal.name} required maxLength={120} /></label>
        <label className="platform-check"><input type="checkbox" name="active" defaultChecked={terminal.active} />{t(['نشطة', 'Active'])}</label>
      </div><button className="button button-subtle" disabled={busy}>{t(['تحديث المحطة', 'Update terminal'])}</button></form>}
      {terminal.canAdmin && <section className="enterprise-stack">
        <h4>{t(['طرق الدفع في المحطة', 'Tender channels'])}</h4>
        <ul>{channels.map((item) => <li key={item.id}>{item.name} · {t(item.active ? ['نشطة', 'Active'] : ['غير متاحة', 'Unavailable'])}
          <button type="button" className="enterprise-row-link" disabled={busy} onClick={() =>
            void send('/channels/' + item.id, 'PATCH', { active: !item.active }, () => setChannelVersion((version) => version + 1))}>
            {t(item.active ? ['تعطيل', 'Disable'] : ['تفعيل', 'Enable'])}</button></li>)}</ul>
        {creatingChannel ? <form className="enterprise-form" aria-label={t(['قناة دفع', 'Tender channel'])} onSubmit={(event) => {
          event.preventDefault(); const form = new FormData(event.currentTarget);
          void send('/terminals/' + terminal.id + '/channels', 'POST', Object.fromEntries(['accountId','methodId','journalId']
            .map((field) => [field, read(form, field)])), () => { setCreatingChannel(false); setChannelVersion((version) => version + 1); });
        }}><div className="enterprise-fields">
          <PosOption base={base} path={'/terminals/' + terminal.id + '/tender-options'} resource="accounts" field="accountId" label={['الحساب', 'Treasury account']} />
          <PosOption base={base} path={'/terminals/' + terminal.id + '/tender-options'} resource="methods" field="methodId" label={['طريقة الدفع', 'Tender method']} />
          <PosOption base={base} path={'/terminals/' + terminal.id + '/tender-options'} resource="journals" field="journalId" label={['دفتر الدفع', 'Treasury journal']} />
        </div><button className="button button-solid" disabled={busy}>{t(['حفظ قناة الدفع', 'Save tender channel'])}</button>
          <button className="button button-subtle" type="button" onClick={() => setCreatingChannel(false)}>{t(['إلغاء', 'Cancel'])}</button>
        </form> : <button type="button" className="button button-subtle" disabled={busy}
          onClick={() => setCreatingChannel(true)}>{t(['إضافة قناة دفع', 'Add tender channel'])}</button>}
      </section>}
      {terminal.active && terminal.canOperate && !terminal.shiftId && <form className="enterprise-form" key={terminal.id + '-open'}
        aria-label={t(['فتح وردية', 'Open shift'])} onSubmit={(event) => open(event, terminal.id)}>
        <label>{t(['النقدية عند الفتح', 'Opening cash'])}<input name="openingCash" inputMode="decimal" defaultValue="0" pattern={cashPattern} required /></label>
        <button className="button button-solid" disabled={busy}>{t(['فتح وردية', 'Open shift'])}</button>
      </form>}
      {activeShift && !activeShift.closedAt && <form className="enterprise-form" key={activeShift.id}
        aria-label={t(['إغلاق الوردية', 'Close shift'])} onSubmit={(event) => void close(event, activeShift.id)}>
        <dl className="enterprise-fields">
          <div><dt>{t(['النقدية عند الفتح', 'Opening cash'])}</dt><dd><bdi>{money(activeShift.openingCash)}</bdi></dd></div>
          <div><dt>{t(['النقدية المتوقعة', 'Expected cash'])}</dt><dd><bdi>{money(activeShift.expectedCash)}</bdi></dd></div>
        </dl>
        {(terminal.canAdmin || (activeShift.own && terminal.canOperate)) && <>
          <label>{t(['النقدية المعدودة', 'Counted cash'])}<input name="countedCash" inputMode="decimal" pattern={cashPattern} required /></label>
          <label>{t(['سبب فرق النقدية', 'Reason for cash difference'])}<input name="discrepancyNote" maxLength={250} /></label>
          <button className="button button-solid" disabled={busy}>{t(['إغلاق الوردية', 'Close shift'])}</button>
        </>}
        {queueBlockedClose && <p role="alert">{t(['راجع معاملات البيع المحلية قبل إغلاق الوردية.', 'Resolve local checkouts before closing the shift.'])}</p>}
      </form>}
      {setup && activeShift && !activeShift.closedAt && terminal.canOperate && (activeShift.own || terminal.canAdmin) &&
        <PosRegister key={'register-' + activeShift.id} terminalId={terminal.id} shiftId={activeShift.id} browserScope={browserScope}
          currency={setup.company.baseCurrency} channels={channels} gateways={setup.gateways} request={registerRequest} onReceipt={showReceipt} />}
      {preview && <section className="enterprise-form" data-pos-print aria-label={t(['إيصال نقطة البيع', 'POS receipt'])}>
        <style>{'@media print { body:has([data-pos-print]) * { visibility:hidden } [data-pos-print],[data-pos-print] * { visibility:visible } [data-pos-print] { position:absolute; top:0; left:0; width:100%; background:white; color:black } [data-pos-print] button { display:none } }'}</style>
        <h3>{t(preview.originalId ? ['إيصال مرتجع', 'Refund receipt'] : preview.gatewayConnectionId && preview.gatewayState !== 'posted'
          ? ['فاتورة نقطة البيع', 'POS invoice'] : ['إيصال بيع', 'Sales receipt'])} · <bdi>{preview.number}</bdi></h3>
        <p>{preview.terminalName} · <bdi>{preview.date} · {preview.invoiceNumber}</bdi></p>
        <div className="enterprise-table-wrap"><table className="enterprise-table">
          <thead><tr>{([['الصنف', 'Item'], ['الكمية', 'Quantity'], ['السعر', 'Price'], ['الخصم', 'Discount'], ['القيمة', 'Total']] as Text[])
            .map((label) => <th key={label[1]} scope="col">{t(label)}</th>)}</tr></thead>
          <tbody>{preview.lines.map((line, index) => <tr key={line.sku + index}><td>{line.sku} · {line.name}</td>
            <td><bdi>{line.quantity}</bdi></td><td><bdi>{line.unitPrice}</bdi></td><td><bdi>{line.discountPercent}%</bdi></td>
            <td><bdi>{line.total}</bdi></td></tr>)}</tbody>
        </table></div>
        <dl className="enterprise-fields">
          <div><dt>{t(['الصافي', 'Net'])}</dt><dd><bdi>{preview.net}</bdi></dd></div>
          <div><dt>{t(['الضريبة', 'Tax'])}</dt><dd><bdi>{preview.tax}</bdi></dd></div>
          <div><dt>{t(['الإجمالي', 'Total'])}</dt><dd><bdi>{preview.amount} {preview.currency}</bdi></dd></div>
        </dl>
        <ul>{preview.payments.map((payment, index) => <li key={payment.method + index}>
          {payment.method} · <bdi>{payment.amount} {preview.currency}{payment.reference ? ' · ' + payment.reference : ''}</bdi>
        </li>)}</ul>
        {preview.gatewayConnectionId && <p>{t(preview.gatewayState === 'posted' ? ['تم ترحيل الدفع الإلكتروني','Online payment posted'] :
          preview.gatewayState === 'paid' ? ['تم الدفع وبانتظار الترحيل','Payment confirmed, posting pending'] : ['بانتظار السداد الإلكتروني','Awaiting online payment'])}</p>}
        <div className="enterprise-actions">
          {preview.gatewayConnectionId && <a className="button button-subtle" href={'/?' + new URLSearchParams({
            gatewayInvoice: preview.invoiceId,gatewayConnection: preview.gatewayConnectionId,invoiceNumber: preview.invoiceNumber,
          }).toString() + '#payment-gateways'}>{t(['متابعة الدفع الإلكتروني','Manage online payment'])}</a>}
          <button className="button button-subtle" type="button" onClick={() => window.print()}>{t(['طباعة الإيصال', 'Print receipt'])}</button>
          {activeShift && terminal.canRefund && !preview.originalId && !preview.refunded && <button className="button button-solid" type="button"
            disabled={busy} onClick={() => refund(activeShift, preview)}>{t(['رد الإيصال', 'Refund receipt'])}</button>}
          <button className="button button-subtle" type="button" onClick={() => setPreview(undefined)}>{t(['إغلاق الإيصال', 'Close receipt'])}</button>
        </div>
      </section>}
      {receipts && receipts.rows.length > 0 && <div className="enterprise-table-wrap"><table className="enterprise-table">
        <caption>{t(['إيصالات المحطة', 'Terminal receipts'])}</caption>
        <thead><tr>{([['رقم الإيصال', 'Receipt number'], ['تاريخ', 'Date'], ['القيمة', 'Amount']] as Text[]).map((label) =>
          <th key={label[1]} scope="col">{t(label)}</th>)}</tr></thead>
        <tbody>{receipts.rows.map((record) => <tr key={record.id}><td><button type="button" className="enterprise-row-link" disabled={busy} onClick={() => {
          void request<PosReceipt>(base, '/receipts/' + record.id).then(setPreview).catch((err: unknown) =>
            setError(err instanceof PosError ? err.status : 500));
        }}>{record.number}</button></td><td><bdi>{record.date.slice(0, 10)}</bdi></td><td><bdi>{record.amount} {record.currency}</bdi></td></tr>)}</tbody>
      </table></div>}
      {receipts && receipts.total > receipts.pageSize && <div className="platform-inline">
        <button className="button button-subtle" type="button" disabled={busy || receiptPage === 1}
          onClick={() => setReceiptPage(receiptPage - 1)}>{t(['الإيصالات السابقة', 'Previous receipts'])}</button>
        <button className="button button-subtle" type="button" disabled={busy || receiptPage * receipts.pageSize >= receipts.total}
          onClick={() => setReceiptPage(receiptPage + 1)}>{t(['الإيصالات التالية', 'Next receipts'])}</button>
      </div>}
      {history && history.rows.length > 0 && <div className="enterprise-table-wrap"><table className="enterprise-table">
        <caption>{t(['سجل الورديات', 'Shift history'])}</caption>
        <thead><tr>{([['وقت الفتح', 'Opened at'], ['وقت الإغلاق', 'Closed at'], ['النقدية المتوقعة', 'Expected cash'],
          ['النقدية المعدودة', 'Counted cash'], ['سبب الفرق', 'Difference reason']] as Text[]).map((label) =>
          <th scope="col" key={label[1]}>{t(label)}</th>)}</tr></thead>
        <tbody>{history.rows.map((item) => <tr key={item.id}><td>{format(item.openedAt)}</td>
          <td>{item.closedAt ? format(item.closedAt) : t(['مفتوحة', 'Open'])}</td>
          <td><bdi>{money(item.expectedCash)}</bdi></td><td><bdi>{money(item.countedCash)}</bdi></td>
          <td>{item.discrepancyNote ?? '—'}</td></tr>)}</tbody>
      </table></div>}
      {history && history.total > history.pageSize && <div className="platform-inline">
        <button type="button" className="button button-subtle" disabled={page === 1 || busy} onClick={() => setPage(page - 1)}>{t(['السابق', 'Previous'])}</button>
        <button type="button" className="button button-subtle" disabled={page * history.pageSize >= history.total || busy}
          onClick={() => setPage(page + 1)}>{t(['التالي', 'Next'])}</button>
      </div>}
    </section>}
  </div>;
}
