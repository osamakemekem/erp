'use client';

import { useState } from 'react';
import { usePreferences } from './index';

export function readTraceInputs(data: FormData, prefix: string) {
  const quantities = data.getAll(prefix + '-trace-quantity');
  const dates = data.getAll(prefix + '-trace-expiry');
  const entries = data.getAll(prefix + '-trace-code').map((code, index) => ({
    code: String(code).trim(),
    quantity: String(quantities[index] ?? '').trim(),
    expiresOn: String(dates[index] ?? '') || null,
  }));
  return entries.length ? entries : undefined;
}

export function StockTraceFields({ prefix, inbound = false }: { prefix: string; inbound?: boolean }) {
  const { t } = usePreferences();
  const [rows, setRows] = useState<string[]>([]);
  return <details className="enterprise-stack">
    <summary>{t(['الأرقام التشغيلية أو التسلسلية', 'Lots or serials'])}</summary>
    {rows.map((key) => <div className="enterprise-fields" key={key}>
      <label>{t(['رقم التشغيلة أو الرقم التسلسلي', 'Lot or serial code'])}
        <input name={prefix + '-trace-code'} maxLength={64} required /></label>
      <label>{t(['الكمية الأساسية للتتبع', 'Tracked base quantity'])}
        <input name={prefix + '-trace-quantity'} defaultValue="1" inputMode="decimal" pattern="[0-9]+([.][0-9]{1,6})?" dir="ltr" required /></label>
      {inbound && <label>{t(['تاريخ انتهاء الصلاحية', 'Expiry date'])}<input name={prefix + '-trace-expiry'} type="date" /></label>}
      <button type="button" className="button button-subtle" onClick={() => setRows((current) => current.filter((id) => id !== key))}>
        {t(['إزالة رقم التتبع', 'Remove trace code'])}</button>
    </div>)}
    <button type="button" className="button button-subtle" disabled={rows.length >= 200}
      onClick={() => setRows((current) => [...current, crypto.randomUUID()])}>{t(['إضافة رقم تتبع', 'Add trace code'])}</button>
  </details>;
}
