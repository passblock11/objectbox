import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { promisify } from 'node:util';
import { Readable, Transform, type TransformCallback } from 'node:stream';
import { config } from './config.js';

/* ───────────── passwords (scrypt) ───────────── */
const scrypt = promisify(crypto.scrypt) as (pw: string, salt: Buffer, len: number, o: crypto.ScryptOptions) => Promise<Buffer>;
const SP = { N: 1 << 15, r: 8, p: 1, maxmem: 128 * 1024 * 1024 };

export async function hashPassword(pw: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(pw, salt, 64, SP);
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}
export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [alg, s, k] = stored.split('$');
  if (alg !== 'scrypt' || !s || !k) return false;
  const expected = Buffer.from(k, 'base64');
  const actual = await scrypt(pw, Buffer.from(s, 'base64'), expected.length, SP);
  return crypto.timingSafeEqual(actual, expected);
}
// Burn the same CPU for unknown usernames so timing doesn't reveal which accounts exist.
export const DUMMY_HASH = await hashPassword(crypto.randomBytes(8).toString('hex'));

/* ───────────── tokens / misc ───────────── */
export const newId = () => crypto.randomUUID();
export const newToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');
export const sha256hex = (s: string | Buffer) => crypto.createHash('sha256').update(s).digest('hex');
export const safeEqual = (a: string, b: string) => {
  const A = crypto.createHash('sha256').update(a).digest();
  const B = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(A, B);
};
export const hmac = (data: string) => crypto.createHmac('sha256', config.masterKey).update(data).digest('base64url');

/* ───────────── small secret box (TOTP secrets at rest) ───────────── */
// NOTE: the 'hoard-*' key-derivation labels below are part of the ON-DISK FORMAT (ObjectBox's original codename).
// Never rename them: doing so changes every derived key and makes existing files undecryptable.
const boxKey = Buffer.from(crypto.hkdfSync('sha256', config.masterKey, 'box', 'hoard-secretbox-v1', 32));
export function seal(plain: string): string {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', boxKey, iv);
  const ct = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64');
}
export function unseal(b64: string): string {
  const b = Buffer.from(b64, 'base64');
  const d = crypto.createDecipheriv('aes-256-gcm', boxKey, b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
}

/* ───────────── TOTP (RFC 6238) ───────────── */
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function b32encode(buf: Buffer): string {
  let bits = 0, val = 0, out = '';
  for (const byte of buf) {
    val = (val << 8) | byte; bits += 8;
    while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(val << (5 - bits)) & 31];
  return out;
}
export function b32decode(s: string): Buffer {
  let bits = 0, val = 0; const out: number[] = [];
  for (const ch of s.replace(/=+$/, '').toUpperCase()) {
    const i = B32.indexOf(ch); if (i < 0) continue;
    val = (val << 5) | i; bits += 5;
    if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}
const hotp = (secret: Buffer, step: number) => {
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac('sha1', secret).update(msg).digest();
  const o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, '0');
};
/** Returns the matched time-step (for replay protection) or null. */
export function verifyTotp(secretB32: string, code: string, lastStep: number): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const secret = b32decode(secretB32);
  const now = Math.floor(Date.now() / 30000);
  for (const w of [0, -1, 1]) {
    const step = now + w;
    if (step > lastStep && safeEqual(hotp(secret, step), code)) return step;
  }
  return null;
}

/* ───────────── file encryption at rest ─────────────
 * Files are stored as a series of independent AES-256-GCM records of 1 MiB plaintext:
 *   [12B iv][ciphertext][16B tag]
 * Per-file key = HKDF(masterKey, salt=fileId). AAD binds each record to (fileId, index) so
 * records can't be swapped/reordered. Fixed record size => O(1) random access (Range requests)
 * and chunks may be uploaded in parallel / out of order straight into the final file.
 */
export const SEG = 1 << 20;
export const OVH = 28;
export const REC = SEG + OVH;
export const encryptedSize = (plain: number) => plain + Math.ceil(plain / SEG) * OVH;

export const fileKey = (id: string, purpose: 'file' | 'thumb' = 'file') =>
  Buffer.from(crypto.hkdfSync('sha256', config.masterKey, id, `hoard-${purpose}-v1`, 32));

const aad = (id: string, idx: number) => Buffer.from(`${id}:${idx}`);

export function encRecord(key: Buffer, id: string, idx: number, plain: Buffer): Buffer {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(aad(id, idx));
  const ct = Buffer.concat([c.update(plain), c.final()]);
  return Buffer.concat([iv, ct, c.getAuthTag()]);
}
export function decRecord(key: Buffer, id: string, idx: number, rec: Buffer): Buffer {
  const d = crypto.createDecipheriv('aes-256-gcm', key, rec.subarray(0, 12));
  d.setAAD(aad(id, idx));
  d.setAuthTag(rec.subarray(rec.length - 16));
  return Buffer.concat([d.update(rec.subarray(12, rec.length - 16)), d.final()]);
}

/** Encrypts a plaintext stream into records, starting at record index `startIdx`. Rejects overlong bodies. */
export class SegEncrypt extends Transform {
  private parts: Buffer[] = [];
  private len = 0;
  total = 0;
  constructor(private key: Buffer, private id: string, private idx: number, private maxBytes: number) { super(); }
  override _transform(chunk: Buffer, _e: BufferEncoding, cb: TransformCallback) {
    this.total += chunk.length;
    if (this.total > this.maxBytes) return cb(new Error('chunk too large'));
    this.parts.push(chunk); this.len += chunk.length;
    if (this.len >= SEG) {
      const all = Buffer.concat(this.parts);
      let off = 0;
      while (all.length - off >= SEG) this.push(encRecord(this.key, this.id, this.idx++, all.subarray(off, (off += SEG))));
      const rest = all.subarray(off);
      this.parts = rest.length ? [rest] : []; this.len = rest.length;
    }
    cb();
  }
  override _flush(cb: TransformCallback) {
    if (this.len) this.push(encRecord(this.key, this.id, this.idx++, Buffer.concat(this.parts)));
    cb();
  }
}

/** Streams decrypted bytes [start, end] (inclusive) of an encrypted blob. */
export function decryptRange(file: string, id: string, size: number, start = 0, end = size - 1): Readable {
  const key = fileKey(id);
  async function* gen() {
    if (size === 0) return;
    const fh = await fs.open(file, 'r');
    try {
      const first = Math.floor(start / SEG), last = Math.floor(end / SEG);
      for (let k = first; k <= last; k++) {
        const plainLen = Math.min(SEG, size - k * SEG);
        const rec = Buffer.allocUnsafe(plainLen + OVH);
        const { bytesRead } = await fh.read(rec, 0, rec.length, k * REC);
        if (bytesRead !== rec.length) throw new Error('blob truncated');
        const p = decRecord(key, id, k, rec);
        yield p.subarray(k === first ? start - k * SEG : 0, k === last ? end - k * SEG + 1 : plainLen);
      }
    } finally {
      await fh.close();
    }
  }
  return Readable.from(gen(), { objectMode: false });
}

export async function writeThumb(file: string, id: string, data: Buffer) {
  await fs.writeFile(file, encRecord(fileKey(id, 'thumb'), id, 0, data), { mode: 0o600 });
}
export async function readThumb(file: string, id: string): Promise<Buffer> {
  return decRecord(fileKey(id, 'thumb'), id, 0, await fs.readFile(file));
}
