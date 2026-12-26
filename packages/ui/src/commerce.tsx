'use client';

import { useEffect, useState, type FormEvent } from 'react';
import type { Text } from '@erp/i18n';
import { usePreferences } from './index';

type Branch = { id: string; name: string; manage: boolean };
type Option = { id: string; code: string; name: string };
type Connection = Option & { provider: string; branchId: string; locationId: string; priceListId: string; active: boolean; version: number };
type Activity = { id: string; direction: 'inbound' | 'outbound'; externalId: string;
  topic: string; state: keyof typeof states; attempts: number; reason: string | null; updatedAt: string };
type ActivityPage = { rows: Activity[]; total: number; pageSize: number };
type Setup = { connections: Connection[]; branches: Branch[] };
type Options = { locations: Option[]; priceLists: Option[] };
const states = { queued: ['في الانتظار', 'Queued'], processed: ['تمت المعالجة', 'Processed'], review: ['تحتاج المراجعة', 'Needs review'] } satisfies Record<string, Text>;
const reasons: Partial<Record<string, Text>> = {
  pricing_configuration: ['راجع عملة الشركة وقائمة الأسعار.', 'Check the company currency and price list.'],
  unmapped_sku: ['راجع رمز الصنف وقائمة أسعار المتجر.', 'Check the SKU and store price list.'],
  price_mismatch: ['سعر المتجر يختلف عن السعر الحالي.', 'The store price differs from the current price.'],
  order_unavailable: ['تعذر إنشاء طلب البيع.', 'The sales order could not be created.'],
  unmapped_order: ['الطلب الخارجي غير مرتبط.', 'The external order has no sales link.'],
  invoice_unavailable: ['الفاتورة الأصلية غير متاحة.', 'The original invoice is unavailable.'],
  credit_unavailable: ['تعذر ترحيل الإشعار الدائن.', 'The credit note could not post.'],
  refund_amount_mismatch: ['مبلغ الاسترداد يختلف عن الإشعار الدائن.', 'The refund amount differs from the credit note.'],
  connection_unavailable: ['الاتصال أو تفويضه غير متاح.', 'The connection or its grants are unavailable.'],
  posting_failed: ['راجع حالة المستند والأذونات قبل إعادة المحاولة.', 'Check document state and grants before retrying.'],
};

class CommerceRequestError extends Error {
  constructor(readonly status: number) { super('Commerce request failed'); }
}

async function json<T>(path: string, signal?: AbortSignal, command?: { method: 'POST' | 'PATCH'; data: object }): Promise<T> {
  const response = await fetch(path, { signal, cache: 'no-store', method: command?.method,
    headers: command ? { 'Content-Type': 'application/json' } : undefined,
    body: command ? JSON.stringify(command.data) : undefined });
  if (!response.ok) throw new CommerceRequestError(response.status);
  return response.json();
}

const read = (data: FormData, field: string) => String(data.get(field) ?? '').trim();

function ConnectionEditor({ path, branches, connection, busy, save, cancel }: {
  path: string; branches: Branch[]; connection?: Connection; busy: boolean;
  save: (data: object) => void; cancel: () => void;
}) {
  const { t } = usePreferences();
  const [branch, setBranch] = useState(connection?.branchId ?? branches[0]?.id ?? '');
  const [options, setOptions] = useState<Options>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!branch) return;
    const controller = new AbortController();
    void json<Options>(path + '/options?' + new URLSearchParams({ branchId: branch }), controller.signal)
      .then(setOptions).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [branch, path]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const settings = { name: read(form, 'name'), locationId: read(form, 'locationId'),
      priceListId: read(form, 'priceListId'), active: form.has('active') };
    const signingKey = read(form, 'signingKey');
    save(connection ? { ...settings, version: connection.version, signingKey: signingKey || undefined }
      : { ...settings, branchId: branch, code: read(form, 'code'), provider: read(form, 'provider'), signingKey });
  }

  return <form className="enterprise-form" aria-label={t(['اتصال المتجر', 'Store connection'])} onSubmit={submit}>
    <div className="enterprise-fields">
      <label>{t(['الاسم', 'Name'])}<input name="name" required maxLength={120} defaultValue={connection?.name} /></label>
      {!connection && <>
        <label>{t(['الرمز', 'Code'])}<input name="code" required maxLength={24} /></label>
        <label>{t(['المزود', 'Provider'])}<input name="provider" required maxLength={32} /></label>
        <label>{t(['الفرع', 'Branch'])}<select value={branch} required onChange={(event) => {
          setOptions(undefined); setFailed(false); setBranch(event.target.value);
        }}>{branches.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label>
      </>}
      <label>{t(['موقع المخزون', 'Stock location'])}<select key={'location:' + branch + Boolean(options)} name="locationId" required
        defaultValue={connection?.locationId ?? ''} disabled={!options}><option value="">—</option>
        {options?.locations.map((item) => <option value={item.id} key={item.id}>{item.code} · {item.name}</option>)}
      </select></label>
      <label>{t(['قائمة الأسعار', 'Price list'])}<select key={'prices:' + branch + Boolean(options)} name="priceListId" required
        defaultValue={connection?.priceListId ?? ''} disabled={!options}><option value="">—</option>
        {options?.priceLists.map((item) => <option value={item.id} key={item.id}>{item.code} · {item.name}</option>)}
      </select></label>
      <label>{t(connection ? ['مفتاح توقيع جديد', 'New signing key'] : ['مفتاح التوقيع', 'Signing key'])}
        <input type="password" autoComplete="new-password" name="signingKey" dir="ltr" minLength={43} maxLength={128} required={!connection} /></label>
      <label className="platform-check"><input type="checkbox" name="active" defaultChecked={connection?.active ?? true} />
        {t(['نشط', 'Active'])}</label>
    </div>
    {failed && <p role="alert">{t(['تعذر تحميل خيارات الفرع.', 'Branch options could not be loaded.'])}</p>}
    <div className="platform-inline">
      <button className="button button-solid" disabled={busy || !options}>{t(['حفظ الاتصال', 'Save connection'])}</button>
      <button className="button button-subtle" type="button" onClick={cancel}>{t(['إلغاء', 'Cancel'])}</button>
    </div>
  </form>;
}

export function CommerceWorkspace({ companyPath, selectedBranch }: { companyPath: string; selectedBranch: string | null }) {
  const { t, preferences } = usePreferences();
  const path = '/workspace-api' + companyPath + '/commerce';
  const [setup, setSetup] = useState<Setup>();
  const [activity, setActivity] = useState<ActivityPage>();
  const [connectionId, setConnectionId] = useState('');
  const [editing, setEditing] = useState<'new' | 'edit'>();
  const [version, setVersion] = useState(0);
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<number>();
  const connection = setup?.connections.find((item) => item.id === connectionId);
  const branches = (setup?.branches ?? []).filter((item) => item.manage && (!selectedBranch || item.id === selectedBranch));
  const manageable = branches.some((item) => item.id === connection?.branchId);
  const fail = (reason: unknown) => setError(reason instanceof CommerceRequestError ? reason.status : 500);
  useEffect(() => {
    const controller = new AbortController();
    void json<Setup>(path + '/setup', controller.signal).then(setSetup).catch((reason: unknown) => {
      if (!controller.signal.aborted) fail(reason);
    });
    return () => controller.abort();
  }, [path, version]);
  useEffect(() => {
    if (!connectionId) return;
    const controller = new AbortController();
    void json<ActivityPage>(path + '/connections/' + connectionId + '/events?page=' + page, controller.signal).then(setActivity)
      .catch((reason: unknown) => { if (!controller.signal.aborted) fail(reason); });
    return () => controller.abort();
  }, [connectionId, page, path, version]);

  function save(data: object) {
    const url = path + '/connections' + (editing === 'edit' && connection ? '/' + connection.id : '');
    setBusy(true); setError(undefined);
    void json<Connection>(url, undefined, { method: editing === 'edit' ? 'PATCH' : 'POST', data })
      .then((item) => { setConnectionId(item.id); setEditing(undefined); setPage(1); setVersion((value) => value + 1); })
      .catch(fail).finally(() => setBusy(false));
  }

  function retry(id: string) {
    setBusy(true); setError(undefined);
    void json(path + '/connections/' + connectionId + '/events/' + id + '/retry', undefined, { method: 'PATCH', data: {} })
      .then(() => setVersion((value) => value + 1)).catch(fail).finally(() => setBusy(false));
  }

  return <div className="enterprise-stack" aria-busy={busy}>
    {error && <p role="alert" className="enterprise-alert">{t(error === 409
      ? ['راجع إعدادات الاتصال أو حدّث البيانات قبل الحفظ.', 'Check the connection configuration or refresh before saving.']
      : ['تعذر إكمال طلب التجارة الإلكترونية.', 'The e-commerce request could not be completed.'])}</p>}
    <div className="platform-inline">
      {branches.length > 0 && <button className="button button-solid" type="button" disabled={busy}
        onClick={() => setEditing('new')}>{t(['إضافة اتصال', 'Add connection'])}</button>}
      <button className="button button-subtle" type="button" disabled={busy}
        onClick={() => { setError(undefined); setVersion((value) => value + 1); }}>{t(['تحديث', 'Refresh'])}</button>
    </div>
    <ul>{setup?.connections.filter((item) => !selectedBranch || item.branchId === selectedBranch).map((item) => <li key={item.id}>
      <button className="enterprise-row-link" type="button" onClick={() => {
        if (item.id !== connectionId) { setConnectionId(item.id); setActivity(undefined); setPage(1); }
        setEditing(undefined);
      }}>{item.name}</button> · <bdi>{item.provider}</bdi> · {t(item.active ? ['نشط', 'Active'] : ['غير نشط', 'Inactive'])}
    </li>)}</ul>
    {editing && <ConnectionEditor key={editing + (connection?.id ?? '')} path={path} branches={branches}
      connection={editing === 'edit' ? connection : undefined} save={save} cancel={() => setEditing(undefined)} busy={busy} />}
    {connection && <section className="enterprise-stack" aria-label={t(['سجل المزامنة', 'Sync activity'])}>
      <div className="platform-inline">
        <h3>{connection.name}</h3>
        {manageable && <button className="button button-subtle" type="button" disabled={busy}
          onClick={() => setEditing('edit')}>{t(['تعديل الاتصال', 'Edit connection'])}</button>}
      </div>
      <dl className="enterprise-fields">
        <div><dt>{t(['إشعارات المتجر', 'Webhook path'])}</dt><dd><code dir="ltr">/api/v1/commerce/{connection.id}/webhook</code></dd></div>
        <div><dt>{t(['موجز المتجر', 'Feed path'])}</dt><dd><code dir="ltr">/api/v1/commerce/{connection.id}/feed</code></dd></div>
      </dl>
      {activity && <div className="enterprise-table-wrap"><table className="enterprise-table" aria-label={t(['سجل المزامنة', 'Sync activity'])}>
        <thead><tr>{([['الاتجاه', 'Direction'], ['الحدث', 'Event'], ['الحالة', 'Status'], ['المحاولات', 'Attempts'],
          ['التحديث', 'Updated'], ['الإجراء', 'Action']] as Text[]).map((label) => <th key={label[1]} scope="col">{t(label)}</th>)}</tr></thead>
        <tbody>{activity.rows.map((event) => <tr key={event.id}>
          <td>{t(event.direction === 'inbound' ? ['وارد', 'Inbound'] : ['صادر', 'Outbound'])}</td>
          <td><bdi>{event.topic}</bdi><br /><bdi>{event.externalId}</bdi></td>
          <td><span>{t(states[event.state])}</span>{event.reason && <p>{t(reasons[event.reason] ?? ['راجع إعدادات المتجر.', 'Check the store configuration.'])}</p>}</td>
          <td>{event.attempts}</td><td>{new Date(event.updatedAt).toLocaleString(preferences.locale)}</td>
          <td>{manageable && connection.active && event.state === 'review' && <button type="button" className="button button-subtle"
            disabled={busy} onClick={() => retry(event.id)}>{t(['إعادة المحاولة', 'Retry'])}</button>}</td>
        </tr>)}</tbody>
      </table></div>}
      {activity && activity.total > activity.pageSize && <div className="platform-inline">
        <button className="button button-subtle" type="button" disabled={page === 1}
          onClick={() => setPage(page - 1)}>{t(['السابق', 'Previous'])}</button>
        <button className="button button-subtle" type="button" disabled={page * activity.pageSize >= activity.total}
          onClick={() => setPage(page + 1)}>{t(['التالي', 'Next'])}</button>
      </div>}
    </section>}
  </div>;
}
