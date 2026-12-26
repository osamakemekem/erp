'use client';

import { useId, useState, type FormEvent } from 'react';
import type { Text } from '@erp/i18n';
import { usePreferences } from './index';

export type FormOption = { id: string; code?: string; name: string };
type Choice = FormOption & { title?: Text };
export type FormField = {
  name: string;
  label: Text;
  kind?: 'date' | 'month' | 'number' | 'money' | 'email' | 'password' | 'datetime-local' | 'checkbox' | 'weekdays' | 'select' | 'file' | 'textarea';
  choices?: Choice[];
  initial?: string;
  optional?: boolean;
  checked?: boolean;
  min?: number;
  max?: number;
};
export type FormAction = {
  title: Text; path: string; method?: 'POST' | 'PATCH'; fields: FormField[]; requestKey?: boolean;
  transform?: (body: Record<string, unknown>) => object;
};
const weekdays = [['أحد','Sun'],['إثنين','Mon'],['ثلاثاء','Tue'],['أربعاء','Wed'],['خميس','Thu'],['جمعة','Fri'],['سبت','Sat']] as const;
const moneyPattern = '[0-9]{1,15}([.][0-9]{1,4})?';

function Input({ field }: { field: FormField }) {
  const { t } = usePreferences();
  const id = useId();
  if (field.kind === 'weekdays') return <fieldset className="enterprise-stack"><legend>{t(field.label)}</legend>
    <div className="platform-inline">{weekdays.map((day, index) => <label className="platform-check" key={day[1]}>
      <input type="checkbox" name={field.name} value={index} />{t(day)}</label>)}</div>
  </fieldset>;
  if (field.kind === 'checkbox') return <label className="platform-check">
    <input type="checkbox" name={field.name} defaultChecked={field.checked} />{t(field.label)}</label>;
  if (field.kind === 'select') return <label htmlFor={id}><span>{t(field.label)}</span>
    <select id={id} aria-label={t(field.label)} name={field.name} defaultValue={field.initial ?? ''} required={!field.optional}>
      <option value="">—</option>{field.choices?.map((item) => <option key={item.id} value={item.id}>
        {item.code ? item.code + ' · ' : ''}{item.title ? t(item.title) : item.name}</option>)}
    </select></label>;
  if (field.kind === 'textarea') return <label>{t(field.label)}
    <textarea name={field.name} required={!field.optional} defaultValue={field.initial} maxLength={field.max ?? 1000} /></label>;
  return <label>{t(field.label)}
    <input name={field.name} type={field.kind === 'money' ? 'text' : field.kind ?? 'text'} required={!field.optional}
      defaultValue={field.kind === 'file' ? undefined : field.initial} inputMode={field.kind === 'money' ? 'decimal' : undefined}
      pattern={field.kind === 'money' ? moneyPattern : undefined} min={field.min} max={field.kind === 'number' ? field.max : undefined}
      minLength={field.kind === 'password' ? field.min ?? (field.optional ? undefined : 43) : undefined}
      maxLength={field.kind === 'number' ? undefined : field.max ?? 160}
      autoComplete={field.kind === 'password' ? 'new-password' : undefined}
      accept={field.kind === 'file' ? 'application/pdf,image/png,image/jpeg' : undefined} />
  </label>;
}

async function sendFile(file: File) {
  if (file.size > 180_000) throw new Error('Document exceeds the upload limit');
  const encoded = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.readAsDataURL(file);
  });
  return { name: file.name, mimeType: file.type, contents: encoded };
}

export function EnterpriseActionForm({ editor, save, cancel, busy }: {
  editor: FormAction; save: (path: string, method: 'POST' | 'PATCH', body: object) => void; cancel: () => void; busy: boolean;
}) {
  const { t } = usePreferences();
  const [requestId] = useState(() => crypto.randomUUID());
  const [error, setError] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(false);
    const form = new FormData(event.currentTarget);
    const body: Record<string, unknown> = {};
    for (const field of editor.fields) {
      const value = form.get(field.name);
      if (field.kind === 'file') {
        try { if (value instanceof File) Object.assign(body, await sendFile(value)); }
        catch { setError(true); return; }
      } else if (field.kind === 'checkbox') body[field.name] = form.has(field.name);
      else if (field.kind === 'weekdays') body[field.name] = form.getAll(field.name).map(Number);
      else if (field.kind === 'number') body[field.name] = Number(value);
      else if (field.kind === 'datetime-local') body[field.name] = value ? new Date(String(value)).toISOString() : null;
      else body[field.name] = String(value ?? '').trim() || (field.optional ? null : '');
    }
    if (editor.requestKey) body.idempotencyKey = requestId;
    save(editor.path, editor.method ?? 'POST', editor.transform?.(body) ?? body);
  }
  return <form className="enterprise-form" aria-label={t(editor.title)} onSubmit={(event) => { void submit(event); }}>
    <div className="enterprise-fields">{editor.fields.map((field) => <Input key={field.name} field={field} />)}</div>
    {error && <p role="alert">{t(['تعذر قراءة الملف. الحد الأقصى 180 كيلوبايت.', 'The file could not be read. Maximum size is 180 KB.'])}</p>}
    <div className="platform-inline">
      <button className="button button-solid" disabled={busy}>{t(['حفظ', 'Save'])}</button>
      <button className="button button-subtle" type="button" onClick={cancel}>{t(['إلغاء', 'Cancel'])}</button>
    </div>
  </form>;
}
