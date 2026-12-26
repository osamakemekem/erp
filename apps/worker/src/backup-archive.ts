import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { appendFile, open, stat, writeFile } from 'node:fs/promises';
import { Transform, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const magic = Buffer.from('ERPBAK01');
const ivSize = 12;
const tagSize = 16;
const headerSize = magic.length + ivSize;

export class BackupJobError extends Error {
  constructor(readonly code: string) { super(code); }
}

export function limitStream(maxBytes: number) {
  let bytes = 0;
  return new Transform({ transform(chunk: Buffer, _encoding, done) {
    bytes += chunk.length;
    if (bytes > maxBytes) done(new BackupJobError('archiveTooLarge'));
    else done(null,chunk);
  } });
}

export async function archiveDigest(path: string) {
  const hash = createHash('sha256');
  const input = createReadStream(path);
  for await (const chunk of input) hash.update(chunk as Buffer);
  return hash.digest('hex');
}

export async function encryptArchive(input: Readable,path: string,key: Buffer,maxBytes: number) {
  const iv = randomBytes(ivSize);
  const header = Buffer.concat([magic,iv]);
  const cipher = createCipheriv('aes-256-gcm',key,iv);
  cipher.setAAD(header);
  await writeFile(path,header,{ flag: 'wx',mode: 0o600 });
  await pipeline(input,limitStream(maxBytes - headerSize - tagSize),cipher,createWriteStream(path,{ flags: 'a' }));
  if ((await stat(path)).size <= headerSize) throw new BackupJobError('emptyArchive');
  await appendFile(path,cipher.getAuthTag());
  const [sha256,{ size }] = await Promise.all([archiveDigest(path),stat(path)]);
  return { sha256,bytes: size };
}

export async function decryptArchive(path: string,destination: string,key: Buffer,sha256: string,bytes: bigint) {
  const { size } = await stat(path);
  if (BigInt(size) !== bytes || size <= headerSize + tagSize || await archiveDigest(path) !== sha256) {
    throw new BackupJobError('archiveIntegrity');
  }
  const header = Buffer.alloc(headerSize);
  const tag = Buffer.alloc(tagSize);
  const file = await open(path,'r');
  try {
    const [head,tail] = await Promise.all([file.read(header,0,headerSize,0),file.read(tag,0,tagSize,size - tagSize)]);
    if (head.bytesRead !== headerSize || tail.bytesRead !== tagSize || !header.subarray(0,magic.length).equals(magic)) {
      throw new BackupJobError('archiveFormat');
    }
  } finally { await file.close(); }
  const decipher = createDecipheriv('aes-256-gcm',key,header.subarray(magic.length));
  decipher.setAAD(header);
  decipher.setAuthTag(tag);
  try {
    await pipeline(createReadStream(path,{ start: headerSize,end: size - tagSize - 1 }),decipher,
      createWriteStream(destination,{ flags: 'wx',mode: 0o600 }));
  } catch { throw new BackupJobError('archiveIntegrity'); }
}
