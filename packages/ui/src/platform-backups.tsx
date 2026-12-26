'use client';

import { useCallback,useEffect,useState } from 'react';
import type { Text } from '@erp/i18n';
import { usePreferences } from './index';

const states = { queued: ['قيد الانتظار','Queued'],running: ['جارٍ التنفيذ','Running'],complete: ['مكتمل','Complete'],failed: ['فشل','Failed'] } satisfies Record<string,Text>;
const kinds = { backup: ['نسخ احتياطي','Backup'],restore: ['اختبار الاستعادة','Restore drill'] } satisfies Record<string,Text>;
type Row = { id: string; kind: keyof typeof kinds; status: keyof typeof states; createdAt: string; capturedAt: string | null;
  durationMs: number | null; recoveryAgeMs: string | null; expiresAt: string | null; purgedAt: string | null; errorCode: string | null };
type History = { rows: Row[]; lastBackup: Row | null; lastRestore: Row | null; total: number; pageSize: number;
  stale: boolean;enabled: boolean;restore: boolean };

export function PlatformBackupWorkspace() {
  const { t } = usePreferences();
  const [data,setData] = useState<History>();
  const [page,setPage] = useState(1);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState(false);
  const load = useCallback(async () => {
    const response = await fetch('/platform-api/backups?page=' + page,{ cache: 'no-store' });
    if (!response.ok) throw new Error('Backup history unavailable');
    setData(await response.json() as History);
  },[page]);
  useEffect(() => { void load().catch(() => setError(true)); },[load]);
  async function enqueue(sourceId?: string) {
    setError(false);setBusy(true);
    try {
      const response = await fetch('/platform-api/backups',{ method: 'POST',headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(sourceId ? { kind: 'restore',sourceId } : { kind: 'backup' }) });
      if (!response.ok) throw new Error('Backup request failed');
      await load();
    } catch { setError(true); }
    finally { setBusy(false); }
  }
  return <section className="enterprise-panel-body enterprise-stack">
    <h2>{t(['النسخ الاحتياطي والاستعادة','Backup and recovery'])}</h2>
    {error && <p role="alert">{t(['تعذر إتمام طلب النسخ الاحتياطي.','The backup request could not be completed.'])}</p>}
    {data && <>
      {!data.enabled && <p>{t(['النسخ الاحتياطي غير مفعّل.','Backups are disabled.'])}</p>}
      {data.stale && <p role="alert">{t(['لا توجد نسخة حديثة قابلة للاستعادة.','No recent recoverable backup is available.'])}</p>}
      {data.lastBackup?.capturedAt && <p>{t(['أحدث لقطة','Latest snapshot'])} <bdi>{data.lastBackup.capturedAt}</bdi></p>}
      {data.lastRestore && <p>{t(['آخر مدة استعادة','Last restore duration'])} <bdi>{Math.ceil((data.lastRestore.durationMs ?? 0) / 1000)} s</bdi>
        {' · '}{t(['عمر اللقطة','Snapshot age'])} <bdi>{Math.ceil(Number(data.lastRestore.recoveryAgeMs) / 1000)} s</bdi></p>}
      <div className="platform-inline">
        {data.enabled && <button type="button" className="button button-solid" disabled={busy} onClick={() => void enqueue()}>
          {t(['طلب نسخة احتياطية','Request backup'])}</button>}
        <button type="button" className="button button-subtle" onClick={() => void load().catch(() => setError(true))}>{t(['تحديث','Refresh'])}</button>
      </div>
      <div className="enterprise-table-wrap"><table className="enterprise-table" aria-label={t(['سجل النسخ الاحتياطي','Backup history'])}>
        <thead><tr>{([['العملية','Operation'],['الحالة','Status'],['التاريخ','Date'],['الإجراءات','Actions']] satisfies Text[])
          .map((title) => <th key={title[1]} scope="col">{t(title)}</th>)}</tr></thead>
        <tbody>{data.rows.map((row) => <tr key={row.id}><td>{t(kinds[row.kind])}</td>
          <td>{t(states[row.status])}{row.purgedAt && ' · ' + t(['انتهت مدة الاحتفاظ','Retention expired'])}{row.errorCode && ' · ' + row.errorCode}</td>
          <td><bdi>{row.createdAt}</bdi></td><td>{data.enabled && data.restore && row.kind === 'backup' && row.status === 'complete' &&
            !row.purgedAt && row.expiresAt && Date.parse(row.expiresAt) > Date.now() &&
            <button type="button" className="button button-subtle" disabled={busy} onClick={() => void enqueue(row.id)}>
              {t(['طلب اختبار استعادة','Request restore drill'])}</button>}</td></tr>)}</tbody>
      </table></div>
      {data.total > data.pageSize && <div className="platform-inline">
        <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>{t(['السابق','Previous'])}</button>
        <button type="button" disabled={page * data.pageSize >= data.total} onClick={() => setPage(page + 1)}>{t(['التالي','Next'])}</button>
      </div>}
    </>}
  </section>;
}
