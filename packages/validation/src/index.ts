import { z } from 'zod';

const connectionUrl = (...protocols: string[]) =>
  z.url().refine((value) => protocols.includes(URL.parse(value)?.protocol ?? ''));

export const redisUrl = connectionUrl('redis:', 'rediss:');
export const databaseUrl = connectionUrl('postgres:', 'postgresql:');

export const originList = z.string().transform((input) =>
  [...new Set(input.split(',').map((value) => value.trim()).filter(Boolean))],
).refine((origins) => origins.length > 0 && origins.every((value) => {
  const parsed = URL.parse(value);
  return parsed?.origin === value && ['http:', 'https:'].includes(parsed.protocol);
}));
