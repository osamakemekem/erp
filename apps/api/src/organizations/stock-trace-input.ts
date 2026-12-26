import { z } from 'zod';

export const traceInputs = z.array(z.strictObject({
  code: z.string().trim().min(1).max(64),
  quantity: z.string().regex(/^\d{1,15}(?:\.\d{1,6})?$/).refine((value) => /[1-9]/.test(value)),
  expiresOn: z.iso.date().nullable().optional(),
})).max(200).optional();
