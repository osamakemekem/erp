import { apiOrigin } from './hosting.mjs';

type Realm = 'company' | 'platform';
export const authScreens = ['sign-in', 'sign-up', 'forgot-password', 'resend-verification', 'reset-password', 'verify-email', 'account'] as const;
export type AuthScreenName = typeof authScreens[number];

export { apiOrigin as authBackend };

export async function accountSession(realm: Realm, access?: string) {
  if (!access) return null;
  try {
    const response = await fetch(apiOrigin() + '/api/v1/auth/' + realm + '/session', {
      headers: { cookie: realm + '_access=' + encodeURIComponent(access) },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(3000),
    });
    if (response.status === 401) return null;
    if (!response.ok) return 'unavailable';
    const account: { email: string; realm: Realm; enrollmentRequired?: boolean } = await response.json();
    return account;
  } catch {
    return 'unavailable';
  }
}

