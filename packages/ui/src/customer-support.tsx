'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { Text } from '@erp/i18n';
import { usePreferences } from './index';

type Status = 'open' | 'in_progress' | 'resolved' | 'closed';
type SupportCase = { id: string; title: string; message: string; status: Status; updatedAt: string };
type CasePage = { rows: SupportCase[]; total: number; page: number; pageSize: number };
const statuses: Record<Status, Text> = {
  open: ['مفتوح', 'Open'], in_progress: ['قيد العمل', 'In progress'],
  resolved: ['تم الحل', 'Resolved'], closed: ['مغلق', 'Closed'],
};

export function CustomerSupport({ companyPath }: { companyPath: string }) {
  const { t, preferences } = usePreferences();
  const path = '/workspace-api' + companyPath + '/support';
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<CasePage>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<'load' | 'submit'>();
  const [submitted, setSubmitted] = useState<string>();
  const pending = useRef<{ title: string; message: string; key: string }>(undefined);
  const date = new Intl.DateTimeFormat(preferences.locale, { dateStyle: 'medium' });
  const load = useCallback(async (signal?: AbortSignal) => {
    const response = await fetch(path + '?page=' + page, { cache: 'no-store', signal });
    if (!response.ok) throw new Error('Support cases unavailable');
    const cases: CasePage = await response.json();
    if (!signal?.aborted) setResult(cases);
  }, [path, page]);
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal).catch(() => { if (!controller.signal.aborted) setError('load'); });
    return () => controller.abort();
  }, [load]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const title = String(fields.get('title') ?? '').trim();
    const message = String(fields.get('message') ?? '').trim();
    if (pending.current?.title !== title || pending.current.message !== message) {
      pending.current = { title, message, key: crypto.randomUUID() };
    }
    setBusy(true); setError(undefined); setSubmitted(undefined);
    try {
      const response = await fetch(path, {
        method: 'POST', cache: 'no-store', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ title, message, idempotencyKey: pending.current.key }),
      });
      if (!response.ok) throw new Error('Support request failed');
      const saved: SupportCase = await response.json();
      pending.current = undefined;
      form.reset();
      setSubmitted(saved.id);
      if (page === 1) await load().catch(() => setError('load')); else setPage(1);
    } catch { setError('submit'); }
    finally { setBusy(false); }
  }

  return <div className="enterprise-stack">
    <form className="enterprise-form" aria-label={t(['طلب دعم جديد', 'New support case'])} onSubmit={(event) => void submit(event)}>
      <h3>{t(['طلب دعم جديد', 'New support case'])}</h3>
      <p>{t(['صف ما حدث وأدرج مرجع السجل إن توفر.', 'Describe what happened and include the record reference if available.'])}</p>
      <label>{t(['الموضوع', 'Subject'])}<input name="title" maxLength={160} required /></label>
      <label>{t(['الرسالة', 'Message'])}<textarea name="message" maxLength={2000} rows={4} required /></label>
      <button className="button button-solid" disabled={busy}>{t(['إرسال الطلب', 'Submit support case'])}</button>
    </form>
    {error && <p className="enterprise-alert" role="alert">{t(error === 'load'
      ? ['تعذر تحميل طلبات الدعم.', 'Support cases could not be loaded.']
      : ['تعذر إرسال الطلب. حاول مرة أخرى.', 'The support case could not be submitted. Try again.'])}</p>}
    {submitted && <p role="status">{t(['أُرسل طلب الدعم.', 'Support case submitted.'])} <bdi>{submitted}</bdi></p>}
    <div className="enterprise-panel-title"><h3>{t(['طلباتي', 'My support cases'])}</h3>
      <button className="button button-subtle" type="button" disabled={busy} onClick={() => {
        setError(undefined); void load().catch(() => setError('load'));
      }}>{t(['تحديث الحالة', 'Refresh case status'])}</button>
    </div>
    {result && (result.rows.length > 0 ? <div className="enterprise-table-wrap"><table className="enterprise-table"
      aria-label={t(['طلباتي', 'My support cases'])}>
      <thead><tr><th scope="col">{t(['الطلب', 'Case'])}</th><th scope="col">{t(['الحالة', 'Status'])}</th>
        <th scope="col">{t(['آخر تحديث', 'Updated'])}</th></tr></thead>
      <tbody>{result.rows.map((item) => <tr key={item.id}><td><details><summary>{item.title}</summary>
        <p dir="auto">{item.message}</p><bdi>{item.id}</bdi>
      </details></td><td>{t(statuses[item.status])}</td><td>{date.format(new Date(item.updatedAt))}</td></tr>)}</tbody>
    </table></div> : <p>{t(['لا توجد طلبات دعم في هذه الشركة.', 'You have no support cases in this company.'])}</p>)}
    {result && result.total > result.pageSize && <div className="enterprise-actions">
      <button type="button" className="button button-subtle" disabled={page === 1} onClick={() => setPage(page - 1)}>{t(['السابق', 'Previous'])}</button>
      <button type="button" className="button button-subtle" disabled={page * result.pageSize >= result.total}
        onClick={() => setPage(page + 1)}>{t(['التالي', 'Next'])}</button>
    </div>}
  </div>;
}
