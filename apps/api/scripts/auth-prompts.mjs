import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { stdin, stdout } from 'node:process';
import { passwordInput } from '../dist/auth/crypto.js';

export async function readHidden(prompt) {
  const silent = new Writable({ write(_chunk, _encoding, done) { done(); } });
  const input = createInterface({ input: stdin, output: silent, terminal: true, historySize: 0 });
  const cancelled = new AbortController();
  input.on('SIGINT', () => cancelled.abort());

  stdout.write(prompt);
  try {
    return await input.question('', { signal: cancelled.signal });
  } finally {
    input.close();
    stdout.write('\n');
  }
}

export async function readPassword() {
  const password = await readHidden('Password (at least 15 characters): ');
  const confirmation = await readHidden('Confirm password: ');
  return password === confirmation && passwordInput.safeParse(password).success ? password : undefined;
}
