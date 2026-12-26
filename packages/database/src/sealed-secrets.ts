import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

function encryptionKey(secret: string, purpose: string) {
  return createHmac('sha256', secret).update(purpose).digest();
}

export function sealSecret(secret: string, purpose: string, id: string, value: string | Buffer) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(secret, purpose), iv);
  cipher.setAAD(Buffer.from(id));
  const encrypted = Buffer.concat([cipher.update(typeof value === 'string' ? Buffer.from(value) : value), cipher.final()]);
  return [iv, cipher.getAuthTag(), encrypted].map((part) => part.toString('base64url')).join('.');
}

export function openSecret(secret: string, purpose: string, id: string, envelope: string) {
  const [iv, tag, encrypted] = envelope.split('.').map((part) => Buffer.from(part, 'base64url'));
  if (iv?.length !== 12 || tag?.length !== 16 || !encrypted?.length) return null;
  try {
    const decipher = createDecipheriv('aes-256-gcm', encryptionKey(secret, purpose), iv);
    decipher.setAAD(Buffer.from(id));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(encrypted), decipher.final()]);
  } catch {
    return null;
  }
}

export function verifySignedDelivery(secret: string, purpose: string, id: string, envelope: string, timestamp: string, signature: string, body: Buffer) {
  if (!/^\d{10}$/.test(timestamp) || !/^sha256=[a-f0-9]{64}$/.test(signature) ||
    Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp)) > 300) return false;
  const key = openSecret(secret, purpose, id, envelope);
  if (!key) return false;
  const expected = createHmac('sha256', key).update(timestamp + '.' + id + '.').update(body).digest();
  return timingSafeEqual(expected, Buffer.from(signature.slice(7), 'hex'));
}
