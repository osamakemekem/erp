import type { AuthMailTransport } from './auth-mail.js';

const copy = {
  verify: { subject: 'Verify your OR ERP email', instruction: 'Verify your email address with this link.' },
  reset: { subject: 'Reset your OR ERP password', instruction: 'Reset your password with this link.' },
  invitation: { subject: 'Join an OR ERP workspace', instruction: 'Accept your workspace invitation with this link.' },
} as const;

type ResendSettings = { apiKey: string; from: string };
const resendEmailUrl = 'https://api.resend.com/emails';
const maxRequestMilliseconds = 15_000;

export function resendAuthMail(settings: ResendSettings, send: typeof fetch = fetch): AuthMailTransport {
  return async (message) => {
    const remaining = Math.min(maxRequestMilliseconds, message.deadline.getTime() - Date.now());
    if (remaining <= 0) return 'retry';
    const { subject, instruction } = copy[message.kind];

    try {
      const response = await send(resendEmailUrl, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(remaining),
        headers: {
          Authorization: 'Bearer ' + settings.apiKey,
          'Content-Type': 'application/json',
          'Idempotency-Key': 'auth-mail/' + message.id,
        },
        body: JSON.stringify({
          from: settings.from,
          to: [message.recipient],
          subject,
          text: instruction + '\n\n' + message.link + '\n\nIf you were not expecting this email, you can ignore it.',
        }),
      });
      if (response.ok) {
        const result: { id?: unknown } | null = await response.json();
        return typeof result?.id === 'string' && result.id.length > 0 ? 'accepted' : 'retry';
      }
      if (response.status === 409) {
        const error: { name?: unknown } | null = await response.json();
        return error?.name === 'concurrent_idempotent_requests' ? 'retry' : 'failed';
      }
      await response.body?.cancel();
      return response.status === 408 || response.status === 429 || response.status >= 500 ? 'retry' : 'failed';
    } catch {
      // A timeout or truncated response may follow provider acceptance. Retry with the same key.
      return 'retry';
    }
  };
}
