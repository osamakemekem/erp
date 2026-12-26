'use client';

import { useState, type FormEvent } from 'react';
import { startRegistration, type PublicKeyCredentialCreationOptionsJSON } from '@simplewebauthn/browser';
import { Brand, Controls, usePreferences } from './index';

async function recovery<T>(action: string, data: object): Promise<T> {
  const response = await fetch('/auth-api/platform-recovery-' + action, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data), cache: 'no-store',
  });
  if (!response.ok) throw new Error('Recovery request failed');
  return response.json() as Promise<T>;
}

export function PlatformRecoveryControls() {
  const { t } = usePreferences();
  const [codes, setCodes] = useState<string[]>();
  const [review, setReview] = useState<{ id: string; email: string; approvals: number; approved: boolean; reviewed: boolean }>();
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState(false);

  async function issue(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const currentPassword = new FormData(form).get('currentPassword');
    form.reset();
    setPending(true);
    setFailure(false);
    setCodes(undefined);
    try {
      const result = await recovery<{ codes: string[] }>('codes', { currentPassword });
      setCodes(result.codes);
    } catch { setFailure(true); }
    finally { setPending(false); }
  }

  async function inspect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const id = String(fields.get('id'));
    const caseReference = fields.get('caseReference');
    setPending(true);
    setFailure(false);
    try {
      setReview(await recovery<NonNullable<typeof review>>('review', caseReference ? { id, caseReference } : { id }));
    } catch { setFailure(true); setReview(undefined); }
    finally { setPending(false); }
  }

  return <div className="auth-form">
    <form className="auth-form" method="post" onSubmit={issue}>
      <label>{t(['كلمة المرور لإنشاء رموز الاسترداد', 'Password for recovery codes'])}
        <input name="currentPassword" type="password" required autoComplete="current-password" maxLength={256} />
      </label>
      <button className="button button-subtle" disabled={pending}>{t(['إنشاء رموز استرداد جديدة', 'Generate new recovery codes'])}</button>
    </form>
    {codes && <div role="status">
      <p>{t(['احفظ هذه الرموز خارج النظام. تُعرض مرة واحدة.', 'Save these codes offline. They are shown once.'])}</p>
      <ul dir="ltr">{codes.map((code) => <li key={code}><code>{code}</code></li>)}</ul>
      <button className="button button-subtle" type="button" onClick={() => setCodes(undefined)}>{t(['إخفاء الرموز', 'Hide codes'])}</button>
    </div>}
    <form className="auth-form" method="post" onSubmit={inspect}>
      <label>{t(['معرّف طلب الاسترداد', 'Recovery request ID'])}
        <input name="id" dir="ltr" required maxLength={36} onChange={() => setReview(undefined)} />
      </label>
      {review && <p role="status" dir="ltr">{review.email} · {review.approvals}/2</p>}
      {review && !review.reviewed && !review.approved && <label>{t(['مرجع التحقق من الهوية', 'Identity verification reference'])}
        <input name="caseReference" dir="ltr" required minLength={3} maxLength={64} />
      </label>}
      <button className="button button-subtle" disabled={pending || review?.reviewed || review?.approved}>
        {review ? t(['اعتماد طلب الاسترداد', 'Approve recovery request']) : t(['مراجعة طلب الاسترداد', 'Review recovery request'])}
      </button>
    </form>
    {failure && <p className="auth-error" role="alert">{t(['تعذر تنفيذ الإجراء. سجّل الدخول مجددًا إذا انتهت صلاحية التحقق.', 'The action failed. Sign in again if your verification expired.'])}</p>}
  </div>;
}

export function PlatformRecoveryScreen() {
  const { t } = usePreferences();
  const [request, setRequest] = useState<{ id: string; token: string }>();
  const [enrolled, setEnrolled] = useState(0);
  const [completed, setCompleted] = useState(false);
  const [failure, setFailure] = useState(false);
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>, replace: boolean) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = Object.fromEntries(new FormData(form));
    setPending(true);
    setFailure(false);
    try {
      if (replace) {
        const { ticket, options } = await recovery<{ ticket: string; options: PublicKeyCredentialCreationOptionsJSON }>(
          'enroll', { token: fields.token },
        );
        const proof = await startRegistration({ optionsJSON: options });
        const result = await recovery<{ enrolled: number; completed: boolean }>('register', { token: fields.token, ticket, response: proof });
        setEnrolled(result.enrolled);
        setCompleted(result.completed);
        if (result.completed) { form.reset(); setRequest(undefined); }
      } else {
        setRequest(await recovery<{ id: string; token: string }>('request', fields));
        form.reset();
      }
    } catch { setFailure(true); }
    finally { setPending(false); }
  }

  return <div className="auth-layout">
    <header className="auth-top"><Brand /><Controls /></header>
    <main className="auth-main"><section className="auth-card">
      <h1>{t(['استرداد حساب إدارة المنصة', 'Recover a platform account'])}</h1>
      <a href="/sign-in">{t(['تسجيل الدخول', 'Sign in'])}</a>
      {!request && !completed && <form className="auth-form" method="post" onSubmit={(event) => void submit(event, false)}>
        <label>{t(['البريد الإلكتروني', 'Email address'])}<input name="email" type="email" required maxLength={254} /></label>
        <label>{t(['كلمة المرور', 'Password'])}<input name="password" type="password" required maxLength={256} /></label>
        <label>{t(['رمز الاسترداد المحفوظ', 'Saved recovery code'])}<input name="code" dir="ltr" type="password" required maxLength={43} /></label>
        <button className="button button-solid" disabled={pending}>{t(['طلب الاسترداد', 'Request recovery'])}</button>
      </form>}
      {request && <div role="status">
        <p>{t(['شارك معرّف الطلب مع مسؤولَين للتحقق من هويتك.', 'Share the request ID with two operators so they can verify your identity.'])}</p>
        <p dir="ltr"><code>{request.id}</code></p>
        <p>{t(['احتفظ بتذكرة الاسترداد لنفسك.', 'Keep the recovery ticket private.'])}</p>
        <p dir="ltr"><code>{request.token}</code></p>
      </div>}
      {completed ? <p role="status">{t(['تم تسجيل المفتاحين. سجّل الدخول بأحدهما.', 'Both keys are registered. Sign in with either one.'])}</p>
        : <form className="auth-form" method="post" onSubmit={(event) => void submit(event, true)}>
          <label>{t(['تذكرة الاسترداد', 'Recovery ticket'])}
            <input key={request?.id} name="token" dir="ltr" required maxLength={43} type="password" defaultValue={request?.token} />
          </label>
          {enrolled === 1 && <p role="status">{t(['تم تسجيل مفتاح بديل واحد.', 'One replacement key registered.'])}</p>}
          <button className="button button-solid" disabled={pending}>{t(['تسجيل مفتاح بديل', 'Register replacement key'])}</button>
        </form>}
      {failure && <p className="auth-error" role="alert">{t(['تعذر تنفيذ الإجراء. تحقق من البيانات والموافقات.', 'The action failed. Check the details and approvals.'])}</p>}
    </section></main>
  </div>;
}
