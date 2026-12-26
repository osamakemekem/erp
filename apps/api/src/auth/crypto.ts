import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { ServiceUnavailableException } from '@nestjs/common';
import { openAuthMailCapture, sealAuthMailCapture } from '@erp/config/auth-mail';
import { z } from 'zod';

export const emailInput = z.email().max(254).transform((email) => email.toLowerCase());
export const passwordInput = z.string().min(15).max(256);
export const tokenInput = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const scryptOptions = { N: 32768, r: 8, p: 3, maxmem: 48 * 1024 * 1024 };
let hashing = 0;
const waiting: Array<() => void> = [];

async function derivePassword(password: string, salt: Buffer) {
  if (hashing < 4) {
    hashing += 1;
  } else {
    if (waiting.length >= 8) throw new ServiceUnavailableException();
    await new Promise<void>((resume) => waiting.push(resume));
  }
  try {
    return await new Promise<Buffer>((resolve, reject) => {
      scrypt(password, salt, 64, scryptOptions, (error, key) => {
        if (error) reject(error);
        else resolve(key);
      });
    });
  } finally {
    const next = waiting.shift();
    if (next) next();
    else hashing -= 1;
  }
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const key = await derivePassword(password, salt);
  return ['scrypt-v1', salt.toString('base64url'), key.toString('base64url')].join('.');
}

export async function matchesPassword(password: string, hash: string) {
  const [version, salt, encoded] = hash.split('.');
  if (version !== 'scrypt-v1' || !salt || !encoded) return false;
  const expected = Buffer.from(encoded, 'base64url');
  const actual = await derivePassword(password, Buffer.from(salt, 'base64url'));
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export const randomToken = () => randomBytes(32).toString('base64url');
export const digestToken = (token: string) => createHash('sha256').update(token).digest('hex');
export const purposeKey = (secret: string, label: string) =>
  createHmac('sha256', Buffer.from(secret, 'base64url')).update('erp-auth-v1/' + label).digest();

export function sealCapture(secret: string, tokenHash: string, token: string) {
  return sealAuthMailCapture(purposeKey(secret, 'mail'), tokenHash, token);
}

export function openCapture(secret: string, tokenHash: string, envelope: string) {
  return openAuthMailCapture(purposeKey(secret, 'mail'), tokenHash, envelope);
}
