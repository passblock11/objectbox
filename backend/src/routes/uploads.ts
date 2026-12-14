import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Transform, type Readable } from 'node:stream';
import { config } from '../config.js';
import { all, audit, get, run, tx } from '../db.js';
import { REC, SEG, SegEncrypt, encRecord, encryptedSize, fileKey, newId } from '../crypto.js';
import { AppError, bad, notFound, parse } from '../errors.js';
import { auth } from '../security.js';
import { blobPath, classify, cleanName, ownedFolderOrRoot, serialize, uniqueName, usedBytes, owned } from '../nodes.js';

interface UploadRow { id: string; user_id: string; parent_id: string | null; name: string; size: number; chunk_size: number; total_chunks: number; fingerprint: string }

const partPath = (id: string) => path.join(config.uploadDir, id + '.part');
const MiB = 1024 * 1024;

function chunkSizeFor(size: number) {
  const want = Math.ceil(size / 4000 / SEG) * SEG; // keep chunk count sane for huge files
  return Math.min(64 * MiB, Math.max(8 * MiB, want));
}
const received = (id: string) => all<{ idx: number }>('SELECT idx FROM upload_chunks WHERE upload_id=? ORDER BY idx', id).map((r) => r.idx);

/** Same name + same size already in that folder => the file is already there (makes re-uploading after a reload idempotent). */
function already(userId: string, parent: string | null, name: string, size: number) {
  return get<{ id: string }>("SELECT id FROM nodes WHERE user_id=? AND COALESCE(parent_id,'')=? AND name=? COLLATE NOCASE AND size=? AND kind='file' AND trashed_at IS NULL", userId, parent ?? '', name, size);
}

export async function dropUpload(id: string) {
  run('DELETE FROM uploads WHERE id=?', id);
  await fsp.rm(partPath(id), { force: true });
}

export default async function (app: FastifyInstance) {
  app.addHook('preHandler', auth);

  const mine = (userId: string, id: string) => {
    const u = get<UploadRow>('SELECT * FROM uploads WHERE id=? AND user_id=?', id, userId);
    if (!u) throw notFound('Upload not found');
    return u;
  };

  app.post('/uploads', async (req) => {
    const u = req.user!;
    const b = parse(z.object({
      parentId: z.string().nullable().optional(), name: z.string(),
      size: z.number().int().min(0).max(2 * 1024 ** 4), fingerprint: z.string().max(300),
    }), req.body);
    const parent = ownedFolderOrRoot(u.id, b.parentId);
    const name = cleanName(b.name);
    const dup = already(u.id, parent, name, b.size);
    if (dup) return { exists: true, node: serialize(owned(u.id, dup.id)) };

    const existing = get<UploadRow>("SELECT * FROM uploads WHERE user_id=? AND fingerprint=? AND COALESCE(parent_id,'')=? AND size=?", u.id, b.fingerprint, parent ?? '', b.size);
    if (existing && fs.existsSync(partPath(existing.id))) {
      return { uploadId: existing.id, chunkSize: existing.chunk_size, totalChunks: existing.total_chunks, received: received(existing.id), resumed: true };
    }
    if (existing) await dropUpload(existing.id);

    if (u.quota_bytes > 0 && usedBytes(u.id) + b.size > u.quota_bytes) throw new AppError(507, 'Not enough storage quota');
    const st = await fsp.statfs(config.dataDir);
    if (st.bavail * st.bsize < b.size + config.minFreeBytes) throw new AppError(507, 'Server disk is full');

    const id = newId(), cs = chunkSizeFor(b.size), total = Math.ceil(b.size / cs), now = Date.now();
    await fsp.writeFile(partPath(id), '', { mode: 0o600 });
    run('INSERT INTO uploads(id,user_id,parent_id,name,size,chunk_size,total_chunks,fingerprint,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)', id, u.id, parent, name, b.size, cs, total, b.fingerprint, now, now);
    return { uploadId: id, chunkSize: cs, totalChunks: total, received: [], resumed: false };
  });

  // Single-request upload for small files (<= 64 MiB): init + encrypt + store + register in one round trip.
  app.post('/uploads/quick', { config: { rateLimit: false }, bodyLimit: 80 * MiB }, async (req) => {
    const u = req.user!;
    const q = parse(z.object({ parentId: z.string().optional(), name: z.string(), size: z.coerce.number().int().min(0).max(64 * MiB) }), req.query);
    const parent = ownedFolderOrRoot(u.id, q.parentId);
    const name = cleanName(q.name);
    const dup = already(u.id, parent, name, q.size);
    if (dup) { (req.body as Readable | undefined)?.resume?.(); return { node: serialize(owned(u.id, dup.id)), skipped: true }; }
    if (u.quota_bytes > 0 && usedBytes(u.id) + q.size > u.quota_bytes) throw new AppError(507, 'Not enough storage quota');
    const st = await fsp.statfs(config.dataDir);
    if (st.bavail * st.bsize < q.size + config.minFreeBytes) throw new AppError(507, 'Server disk is full');

    const id = newId(), tmp = partPath(id);
    try {
      if (q.size === 0) {
        await fsp.writeFile(tmp, '', { mode: 0o600 });
      } else {
        const body = req.body as Readable | undefined;
        if (!body || typeof (body as any).pipe !== 'function') throw new AppError(415, 'Send application/octet-stream');
        const enc = new SegEncrypt(fileKey(id), id, 0, q.size);
        try { await pipeline(body, enc, fs.createWriteStream(tmp, { mode: 0o600, highWaterMark: 1024 * 1024 })); }
        catch (e) { if ((e as Error).message === 'chunk too large') throw bad('Body larger than declared size'); throw e; }
        if (enc.total !== q.size) throw bad(`Size mismatch (got ${enc.total}, expected ${q.size})`);
      }
      const dest = blobPath(id);
      await fsp.mkdir(path.dirname(dest), { recursive: true, mode: 0o700 });
      await fsp.rename(tmp, dest);
      try {
        tx(() => {
          let p = parent;
          if (p && !get("SELECT 1 FROM nodes WHERE id=? AND kind='folder' AND trashed_at IS NULL", p)) p = null;
          const final = uniqueName(u.id, p, name), c = classify(final), now = Date.now();
          run("INSERT INTO nodes(id,user_id,parent_id,kind,name,size,mime,category,created_at,updated_at) VALUES(?,?,?,'file',?,?,?,?,?,?)", id, u.id, p, final, q.size, c.mime, c.category, now, now);
        });
      } catch (e) { await fsp.rm(dest, { force: true }); throw e; }
    } catch (e) {
      await fsp.rm(tmp, { force: true });
      throw e;
    }
    audit(u, 'upload', `${name} (${q.size}B)`, req.ip);
    return { node: serialize(owned(u.id, id)) };
  });

  // Bulk upload for MANY tiny files in ONE request (the fast path for thousands of small files).
  // Body = repeated frames: [u32be headerLen][JSON {parentId,name,size}][size raw bytes]
  app.post('/uploads/bulk', { config: { rateLimit: false }, bodyLimit: 32 * MiB }, async (req) => {
    const u = req.user!;
    const stream = req.body as Readable | undefined;
    if (!stream || typeof (stream as any).on !== 'function') throw new AppError(415, 'Send application/octet-stream');
    const chunks: Buffer[] = []; let got = 0;
    for await (const c of stream) { got += (c as Buffer).length; if (got > 24 * MiB) throw bad('Batch too large'); chunks.push(c as Buffer); }
    const buf = Buffer.concat(chunks);

    interface F { name: string; parent: string | null; size: number; data: Buffer }
    const files: F[] = [];
    for (let off = 0; off < buf.length;) {
      if (off + 4 > buf.length) throw bad('Bad batch framing');
      const hl = buf.readUInt32BE(off); off += 4;
      if (hl > 4096 || off + hl > buf.length) throw bad('Bad batch framing');
      const h = parse(z.object({ parentId: z.string().nullable().optional(), name: z.string(), size: z.number().int().min(0).max(8 * MiB) }), JSON.parse(buf.subarray(off, off + hl).toString('utf8')));
      off += hl;
      if (off + h.size > buf.length) throw bad('Bad batch framing');
      files.push({ name: h.name, parent: h.parentId ?? null, size: h.size, data: buf.subarray(off, off + h.size) }); off += h.size;
      if (files.length > 1000) throw bad('Too many files in one batch');
    }
    const sum = files.reduce((s, f) => s + f.size, 0);
    if (u.quota_bytes > 0 && usedBytes(u.id) + sum > u.quota_bytes) throw new AppError(507, 'Not enough storage quota');
    const st = await fsp.statfs(config.dataDir);
    if (st.bavail * st.bsize < sum + config.minFreeBytes) throw new AppError(507, 'Server disk is full');

    const parents = new Map<string, string | null>();
    const results: ({ node: unknown } | { error: string })[] = new Array(files.length);
    const stored: { i: number; id: string; dest: string; name: string; parent: string | null; size: number }[] = [];

    // encrypt + write blobs concurrently (bounded)
    let next = 0;
    const worker = async () => {
      for (;;) {
        const i = next++; if (i >= files.length) return;
        const f = files[i]!;
        try {
          const name = cleanName(f.name);
          const pk = f.parent ?? '';
          if (!parents.has(pk)) parents.set(pk, ownedFolderOrRoot(u.id, f.parent));
          const dup = already(u.id, parents.get(pk) ?? null, name, f.size);
          if (dup) { results[i] = { node: serialize(owned(u.id, dup.id)) }; continue; }
          const id = newId(), dest = blobPath(id);
          await fsp.mkdir(path.dirname(dest), { recursive: true, mode: 0o700 });
          const key = fileKey(id);
          const recs: Buffer[] = [];
          for (let k = 0, o = 0; o < f.size; k++, o += SEG) recs.push(encRecord(key, id, k, f.data.subarray(o, Math.min(f.size, o + SEG))));
          await fsp.writeFile(dest, Buffer.concat(recs), { mode: 0o600 });
          stored.push({ i, id, dest, name, parent: parents.get(pk) ?? null, size: f.size });
        } catch (e) { results[i] = { error: e instanceof AppError ? e.message : 'Failed to store file' }; }
      }
    };
    await Promise.all(Array.from({ length: 8 }, worker));

    // register everything in ONE transaction
    stored.sort((a, b) => a.i - b.i);
    try {
      tx(() => {
        for (const s of stored) {
          let p = s.parent;
          if (p && !get("SELECT 1 FROM nodes WHERE id=? AND kind='folder' AND trashed_at IS NULL", p)) p = null;
          const final = uniqueName(u.id, p, s.name), c = classify(final), now = Date.now();
          run("INSERT INTO nodes(id,user_id,parent_id,kind,name,size,mime,category,created_at,updated_at) VALUES(?,?,?,'file',?,?,?,?,?,?)", s.id, u.id, p, final, s.size, c.mime, c.category, now, now);
        }
      });
    } catch (e) {
      await Promise.all(stored.map((s) => fsp.rm(s.dest, { force: true })));
      throw e;
    }
    for (const s of stored) results[s.i] = { node: serialize(owned(u.id, s.id)) };
    audit(u, 'upload', `bulk ${stored.length} files (${sum}B)`, req.ip);
    return { results };
  });

  // "Which of these are already stored?" — lets a resumed queue skip finished files WITHOUT re-sending their bytes.
  app.post('/uploads/exists', { config: { rateLimit: false } }, async (req) => {
    const u = req.user!;
    const b = parse(z.object({ items: z.array(z.object({ parentId: z.string().nullable().optional(), name: z.string(), size: z.number().int().min(0) })).max(1000) }), req.body);
    const exists = b.items.map((i) => {
      try { return !!already(u.id, ownedFolderOrRoot(u.id, i.parentId), cleanName(i.name), i.size); } catch { return false; }
    });
    return { exists };
  });

  // Diagnostics: tells the user whether the network or the server is the bottleneck.
  //   net  = bytes just received and discarded      disk = received + encrypted + written to the data volume
  app.post('/speedtest/:kind', { config: { rateLimit: false }, bodyLimit: 64 * MiB }, async (req) => {
    const kind = (req.params as { kind: string }).kind;
    const body = req.body as Readable | undefined;
    if (!body || typeof (body as any).on !== 'function') throw new AppError(415, 'Send application/octet-stream');
    const t0 = performance.now();
    let n = 0;
    if (kind === 'disk') {
      const id = newId(), tmp = partPath('speedtest-' + id);
      const enc = new SegEncrypt(fileKey(id), id, 0, 64 * MiB);
      try { await pipeline(body, enc, fs.createWriteStream(tmp, { mode: 0o600, highWaterMark: 1024 * 1024 })); n = enc.total; }
      finally { await fsp.rm(tmp, { force: true }); }
    } else {
      for await (const c of body) n += (c as Buffer).length;
    }
    return { bytes: n, ms: Math.round(performance.now() - t0) };
  });

  app.get('/uploads/:id', async (req) => {
    const up = mine(req.user!.id, (req.params as any).id);
    return { uploadId: up.id, chunkSize: up.chunk_size, totalChunks: up.total_chunks, received: received(up.id) };
  });

  app.put('/uploads/:id/chunks/:index', { config: { rateLimit: false }, bodyLimit: 80 * MiB }, async (req) => {
    const up = mine(req.user!.id, (req.params as any).id);
    const idx = Number((req.params as any).index);
    if (!Number.isInteger(idx) || idx < 0 || idx >= up.total_chunks) throw bad('Bad chunk index');
    const body = req.body as Readable | undefined;
    if (!body || typeof (body as any).pipe !== 'function') throw new AppError(415, 'Send application/octet-stream');
    if (!fs.existsSync(partPath(up.id))) throw notFound('Upload expired');

    const expected = Math.min(up.chunk_size, up.size - idx * up.chunk_size);
    const perChunk = up.chunk_size / SEG;
    run('DELETE FROM upload_chunks WHERE upload_id=? AND idx=?', up.id, idx); // invalid until fully rewritten
    const claimed = req.headers['x-chunk-sha256'];
    const hash = crypto.createHash('sha256');
    const tap = new Transform({ transform(c, _e, cb) { hash.update(c); cb(null, c); } }); // only used when the client sent a checksum
    const enc = new SegEncrypt(fileKey(up.id), up.id, idx * perChunk, expected);
    const out = fs.createWriteStream(partPath(up.id), { flags: 'r+', start: idx * perChunk * REC, highWaterMark: 1024 * 1024 });
    try {
      await (typeof claimed === 'string' ? pipeline(body, tap, enc, out) : pipeline(body, enc, out)); // skip hashing when nobody asked for it (saves CPU)
    } catch (e) {
      if ((e as Error).message === 'chunk too large') throw bad('Chunk larger than declared');
      throw e;
    }
    if (enc.total !== expected) throw bad(`Chunk size mismatch (got ${enc.total}, expected ${expected})`);
    if (typeof claimed === 'string' && claimed.toLowerCase() !== hash.digest('hex')) throw bad('Chunk corrupted in transit');
    run('INSERT OR REPLACE INTO upload_chunks(upload_id, idx) VALUES(?,?)', up.id, idx);
    run('UPDATE uploads SET updated_at=? WHERE id=?', Date.now(), up.id);
    return { ok: true };
  });

  app.post('/uploads/:id/complete', async (req) => {
    const u = req.user!;
    const up = mine(u.id, (req.params as any).id);
    const have = received(up.id);
    if (have.length !== up.total_chunks) throw bad(`Missing chunks (${have.length}/${up.total_chunks})`);
    const part = partPath(up.id);
    const st = await fsp.stat(part).catch(() => null);
    if (!st || st.size !== encryptedSize(up.size)) throw bad('Stored size mismatch — please re-upload');
    if (u.quota_bytes > 0 && usedBytes(u.id) > u.quota_bytes) throw new AppError(507, 'Not enough storage quota');

    const dest = blobPath(up.id);
    await fsp.mkdir(path.dirname(dest), { recursive: true, mode: 0o700 });
    await fsp.rename(part, dest);
    try {
      const node = tx(() => {
        let parent = up.parent_id;
        if (parent && !get("SELECT 1 FROM nodes WHERE id=? AND kind='folder' AND trashed_at IS NULL", parent)) parent = null;
        const name = uniqueName(u.id, parent, up.name), c = classify(name), now = Date.now();
        run("INSERT INTO nodes(id,user_id,parent_id,kind,name,size,mime,category,created_at,updated_at) VALUES(?,?,?,'file',?,?,?,?,?,?)", up.id, u.id, parent, name, up.size, c.mime, c.category, now, now);
        run('DELETE FROM uploads WHERE id=?', up.id);
        return up.id;
      });
      audit(u, 'upload', `${up.name} (${up.size}B)`, req.ip);
      return { node: serialize(owned(u.id, node)) };
    } catch (e) {
      await fsp.rename(dest, part).catch(() => {});
      throw e;
    }
  });

  // Throw away ALL of my unfinished uploads (Cancel all / "clear unfinished uploads" in Settings).
  app.delete('/uploads', async (req) => {
    const ids = all<{ id: string }>('SELECT id FROM uploads WHERE user_id=?', req.user!.id).map((r) => r.id);
    for (const id of ids) await dropUpload(id);
    return { ok: true, removed: ids.length };
  });

  app.delete('/uploads/:id', async (req) => {
    const up = mine(req.user!.id, (req.params as any).id);
    await dropUpload(up.id);
    return { ok: true };
  });
}
