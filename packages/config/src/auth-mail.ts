import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { isIP } from 'node:net';

export function hostedAuthOrigin(value: string) {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  const dns = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;
  return url.origin === value && url.protocol === 'https:' && dns.test(url.hostname) &&
    !isIP(url.hostname) && !url.hostname.endsWith('.localhost');
}

const screens = {
  verify: '/verify-email',
  reset: '/reset-password',
  invitation: '/accept-invitation',
} as const;

export function authLink(origin: string, kind: keyof typeof screens, token: string) {
  const link = new URL(screens[kind], origin);
  link.hash = new URLSearchParams({ token }).toString();
  return link.href;
}

export function openAuthMailCapture(mailKey: Buffer, tokenHash: string, envelope: string) {
  const data = Buffer.from(envelope, 'base64url');
  const decipher = createDecipheriv('aes-256-gcm', mailKey, data.subarray(0, 12));
  decipher.setAAD(Buffer.from(tokenHash));
  decipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString('utf8');
}

export function sealAuthMailCapture(mailKey: Buffer, tokenHash: string, token: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', mailKey, iv);
  cipher.setAAD(Buffer.from(tokenHash));
  const encrypted = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64url');
}
