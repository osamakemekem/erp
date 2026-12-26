'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { KeyRound, LockKeyhole, ShieldCheck } from 'lucide-react';
import {
  startAuthentication, startRegistration,
  type PublicKeyCredentialCreationOptionsJSON, type PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/browser';
import type { Text } from '@erp/i18n';
import { Brand, Controls, usePreferences } from './index';
import type { AuthScreenName } from './session';
import { PlatformRecoveryControls } from './platform-recovery';

const labels = {
  'sign-in': ['تسجيل الدخول', 'Sign in'],
  'sign-up': ['إنشاء حساب', 'Create account'],
  'forgot-password': ['استعادة كلمة المرور', 'Reset your password'],
  'resend-verification': ['تأكيد البريد الإلكتروني', 'Verify your email'],
  'reset-password': ['اختر كلمة مرور جديدة', 'Choose a new password'],
  'verify-email': ['تأكيد البريد الإلكتروني', 'Verify your email'],
  account: ['أمان الحساب', 'Account security'],
  resume: ['متابعة الجلسة', 'Resume your session'],
  unavailable: ['تسجيل الدخول غير متاح مؤقتًا', 'Sign-in is temporarily unavailable'],
} satisfies Record<string, Text>;

const actionFor = {
  'sign-in': 'login',
  'sign-up': 'sign-up',
  'forgot-password': 'request-reset',
  'resend-verification': 'request-verification',
  'reset-password': 'reset-password',
  'verify-email': 'verify-email',
  account: 'change-password',
  resume: 'refresh',
} as const;
const emailScreens = ['sign-in', 'sign-up', 'forgot-password', 'resend-verification'];
const linkScreens = ['reset-password', 'verify-email'];
type Failure = 'rate' | 'denied' | 'invalid' | 'unavailable';

function postAuth(action: string, payload: object) {
  return fetch('/auth-api/' + action, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload), cache: 'no-store',
  });
}

function PlatformSecurityKeys() {
  const { t } = usePreferences();
  const [state, setState] = useState<{ enrolled: number; enabled: boolean; enrollmentOrigin: string }>();
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void fetch('/auth-api/platform-keys', { cache: 'no-store', signal: controller.signal })
      .then(async (response) => { if (response.ok) setState(await response.json()); })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  async function enroll(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const currentPassword = new FormData(form).get('currentPassword');
    setPending(true);
    setFailure(false);
    try {
      const start = await postAuth('platform-key-enroll', { currentPassword });
      if (!start.ok) throw new Error('Enrollment could not start');
      const { ticket, options } = await start.json() as { ticket: string; options: PublicKeyCredentialCreationOptionsJSON };
      form.reset();
      const response = await startRegistration({ optionsJSON: options });
      const finished = await postAuth('platform-key-register', { ticket, response });
      if (!finished.ok) throw new Error('Enrollment could not finish');
      const next = await finished.json();
      if (next.enabled) location.replace('/sign-in');
      else setState((current) => current && { ...current, enrolled: next.enrolled });
    } catch {
      setFailure(true);
    } finally {
      setPending(false);
    }
  }

  if (!state) return null;
  return <section aria-labelledby="platform-keys-title">
    <h2 id="platform-keys-title">{t(['مفاتيح الأمان', 'Security keys'])}</h2>
    {state.enrollmentOrigin !== location.origin ? <a href={state.enrollmentOrigin + '/account'}>
        {t(['افتح صفحة تسجيل مفاتيح الأمان', 'Open security key enrollment'])}
      </a> : state.enabled ? <>
        <p>{t(['مفاتيح الأمان مفعّلة لهذا الحساب.', 'Security keys are required for this account.'])}</p>
        <PlatformRecoveryControls />
      </> :
      <form className="auth-form" method="post" onSubmit={enroll}>
        <p role="status">{state.enrolled === 0
          ? t(['سجّل مفتاحَي أمان لتفعيل التحقق الإضافي.', 'Register two security keys to enable verification.'])
          : t(['تم تسجيل مفتاح واحد. سجّل مفتاحًا ثانيًا لتفعيل التحقق الإضافي.', 'One key registered. Register a second key to enable verification.'])}</p>
        <label>{t(['كلمة المرور لتسجيل المفتاح', 'Password to register a key'])}
          <input name="currentPassword" dir="ltr" type="password" required maxLength={256} autoComplete="current-password" />
        </label>
        {failure && <p className="auth-error" role="alert">{t(['تعذر تسجيل المفتاح. تحقق من كلمة المرور وجرّب مفتاحًا آخر.', 'The key could not be registered. Verify your password and try another key.'])}</p>}
        <button className="button button-subtle" disabled={pending} type="submit">{t(['تسجيل مفتاح أمان', 'Register security key'])}</button>
      </form>}
  </section>;
}

export function AuthScreen({ surface, screen, email, recoveryUrl, enrollmentRequired }: {
  surface: 'web' | 'admin';
  screen: AuthScreenName | 'resume' | 'unavailable';
  email?: string;
  recoveryUrl?: string;
  enrollmentRequired?: boolean;
}) {
  const { t } = usePreferences();
  const admin = surface === 'admin';
  const [token, setToken] = useState('');
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<Failure>();
  const [complete, setComplete] = useState(false);
  const emailField = emailScreens.includes(screen);
  const tokenRequired = linkScreens.includes(screen);
  const passwordField = ['sign-in', 'sign-up', 'reset-password', 'account'].includes(screen);

  useEffect(() => {
    if (!tokenRequired) return;
    const value = new URLSearchParams(location.hash.slice(1)).get('token') ?? '';
    if (/^[A-Za-z0-9_-]{43}$/.test(value)) setToken(value);
    if (location.hash) history.replaceState(history.state, '', location.pathname);
  }, [tokenRequired]);

  async function send(action: string, payload: Record<string, FormDataEntryValue | string>) {
    if (pending) return;
    setPending(true);
    setFailure(undefined);
    try {
      let response = await postAuth(action, payload);
      if (admin && action === 'login' && response.status === 202) {
        const next = await response.json() as { signInOrigin: string } | { ticket: string; options: PublicKeyCredentialRequestOptionsJSON };
        if ('signInOrigin' in next) {
          location.replace(next.signInOrigin + '/sign-in');
          return;
        }
        const { ticket, options } = next;
        const assertion = await startAuthentication({ optionsJSON: options });
        response = await postAuth('platform-key-login', { ticket, response: assertion });
      }
      if (response.status !== 204) {
        if (action === 'refresh' && response.status === 401) {
          location.replace('/sign-in');
          return;
        }

        if (response.status === 429) setFailure('rate');
        else if (response.status === 401) setFailure('denied');
        else if (response.status === 400) setFailure('invalid');
        else setFailure('unavailable');
        return;
      }
      if (action === 'login' || action === 'refresh') location.replace('/');
      else if (['logout', 'logout-all', 'change-password'].includes(action)) location.replace('/sign-in');
      else setComplete(true);
    } catch {
      setFailure('unavailable');
    } finally {
      setPending(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (screen === 'unavailable') return;
    const values = Object.fromEntries(new FormData(event.currentTarget));
    if (tokenRequired) values.token = token;
    void send(actionFor[screen], values);
  }

  const errors = {
    rate: t(['محاولات كثيرة. حاول مرة أخرى لاحقًا.', 'Too many attempts. Try again later.']),
    denied: t(['تعذر التحقق من بيانات الدخول. تحقق من البيانات وتأكيد بريدك.', 'We couldn’t verify your credentials. Check your details and email verification.']),
    invalid: t(['البيانات أو الرابط غير صالح. اطلب رابطًا جديدًا عند الحاجة.', 'The details or link are invalid. Request a new link if needed.']),
    unavailable: t(['حدث خطأ مؤقت. حاول مرة أخرى.', 'Something went wrong. Try again.']),
  };
  const surfaceName = admin ? t(['إدارة المنصة', 'Platform administration']) : t(['مساحة الشركة', 'Company workspace']);
  const Icon = screen === 'account' || admin ? ShieldCheck : tokenRequired ? KeyRound : LockKeyhole;

  return <div className="auth-layout">
    <header className="auth-top"><Brand /><Controls /></header>
    <main className="auth-main">
      <section className="auth-card" aria-labelledby="auth-title">
        <div className="auth-intro">
          <span className="auth-icon"><Icon size={25} aria-hidden="true" /></span>
          <span className="auth-surface">{surfaceName}</span>
          <h1 id="auth-title">{t(labels[screen])}</h1>
          {email && <p className="auth-email" dir="ltr">{email}</p>}
        </div>
        {complete ? <div className="auth-message" role="status">
          <p>{emailField ? t(['إذا كان الحساب مؤهلًا، فسيصلك رابط عبر البريد الإلكتروني.', 'If the account is eligible, a link will be sent to its email address.'])
            : screen === 'verify-email' ? t(['تم تأكيد بريدك. يمكنك تسجيل الدخول.', 'Your email is verified. You can sign in.'])
              : t(['تم تحديث كلمة المرور. سجّل الدخول بكلمة المرور الجديدة.', 'Password updated. Sign in with your new password.'])}</p>
          <a href="/sign-in">{t(labels['sign-in'])}</a>
        </div> : screen === 'unavailable' ? <a className="button button-subtle" href="/">{t(['حاول مرة أخرى', 'Try again'])}</a> :
          !enrollmentRequired && <form className="auth-form" method="post" onSubmit={submit}>
            {screen === 'resume' && <p>{t(['يمكنك متابعة الجلسة أو تسجيل الدخول مرة أخرى.', 'Continue your session or sign in again.'])}</p>}
            {tokenRequired && !token && <p role="status">{t(['افتح الرابط الكامل من رسالة البريد الإلكتروني.', 'Open the complete link from the email.'])}</p>}
            {emailField && <label>{t(['البريد الإلكتروني', 'Email address'])}
              <input name="email" dir="ltr" type="email" required maxLength={254} autoComplete="username" />
            </label>}
            {screen === 'account' && <label>{t(['كلمة المرور الحالية', 'Current password'])}
              <input name="currentPassword" dir="ltr" type="password" required maxLength={256} autoComplete="current-password" />
            </label>}
            {passwordField && <div className="auth-field"><label>{screen === 'sign-in' ? t(['كلمة المرور', 'Password']) : t(['كلمة المرور الجديدة', 'New password'])}
              <input name="password" dir="ltr" type="password" required maxLength={256} minLength={screen === 'sign-in' ? undefined : 15}
                autoComplete={screen === 'sign-in' ? 'current-password' : 'new-password'} aria-describedby={screen === 'sign-in' ? undefined : 'password-policy'} />
              </label>
              {screen !== 'sign-in' && <small id="password-policy">{t(['١٥ حرفًا على الأقل.', 'Use at least 15 characters.'])}</small>}
            </div>}
            {failure && <p className="auth-error" role="alert">{errors[failure]}</p>}
            <button className="button button-solid" disabled={pending || (tokenRequired && !token)} type="submit">
              {pending ? t(['جارٍ التنفيذ…', 'Working…']) : screen === 'account' ? t(['تحديث كلمة المرور', 'Change password'])
                : emailField && screen !== 'sign-in' && screen !== 'sign-up' ? t(['إرسال الرابط', 'Send link']) : t(labels[screen])}
            </button>
          </form>}
        {admin && screen === 'account' && <PlatformSecurityKeys />}
        {!complete && <div className="auth-links">
          {screen === 'account' ? <>
            <button type="button" className="button button-subtle" disabled={pending} onClick={() => void send('logout', {})}>{t(['تسجيل الخروج', 'Sign out'])}</button>
            <button type="button" className="button button-subtle" disabled={pending} onClick={() => void send('logout-all', {})}>{t(['إنهاء جميع الجلسات', 'Sign out everywhere'])}</button>
            {!enrollmentRequired && <a href="/">{surfaceName}</a>}
          </> : screen === 'sign-in' ? <>
            {!admin && <a href="/sign-up">{t(labels['sign-up'])}</a>}
            {admin && recoveryUrl && <a href={recoveryUrl}>{t(['استرداد مفاتيح الأمان', 'Recover security keys'])}</a>}
            <a href="/forgot-password">{t(['نسيت كلمة المرور؟', 'Forgot your password?'])}</a>
            <a href="/resend-verification">{t(['إعادة إرسال رابط التأكيد', 'Resend verification link'])}</a>
          </> : screen !== 'unavailable' && <a href="/sign-in">{t(labels['sign-in'])}</a>}
        </div>}
      </section>
    </main>
  </div>;
}
