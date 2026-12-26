import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';

const path = new URL('../../.env.auth', import.meta.url);
try {
  writeFileSync(path, 'AUTH_SECRET=' + randomBytes(32).toString('base64url') + '\n', { flag: 'wx', mode: 0o600 });
  console.log('Created the ERP local authentication key.');
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
  console.log('The ERP local authentication key file already exists.');
}
