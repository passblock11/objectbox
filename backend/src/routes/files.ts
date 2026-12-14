import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { ZipArchive } from 'archiver';
import type { Readable } from 'node:stream';
import { all, audit, run, type NodeRow } from '../db.js';
import { decryptRange, readThumb, writeThumb } from '../crypto.js';
import { AppError, bad, notFound } from '../errors.js';
import { auth } from '../security.js';
import { blobPath, owned, thumbPath } from '../nodes.js';

const INLINE = /^(image\/(jpeg|png|gif|webp|avif|bmp|svg\+xml|x-icon)|video\/(mp4|webm|quicktime)|audio\/|application\/pdf|text\/plain)/;

/** Streams a (decrypted) file with Range support. Uploaded content is NEVER allowed to execute in our origin. */
export async function sendFile(req: FastifyRequest, reply: FastifyReply, n: NodeRow, download: boolean) {
  const size = n.size;
  const mime = n.mime ?? 'application/octet-stream';
  const inline = !download && INLINE.test(mime);
  const isPdf = mime === 'application/pdf';
  reply
    .header('X-Content-Type-Options', 'nosniff')
    .header('Content-Security-Policy', isPdf ? "default-src 'none'; style-src 'unsafe-inline'; img-src data:" : "default-src 'none'; style-src 'unsafe-inline'; sandbox")
    .header('Cross-Origin-Resource-Policy', 'same-origin')
    .header('Cache-Control', 'private, no-store')
    .header('Accept-Ranges', 'bytes')
    .header('Content-Type', inline ? (mime === 'text/plain' ? 'text/plain; charset=utf-8' : mime) : 'application/octet-stream')
    .header('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename="${n.name.replace(/[^\x20-\x7e]|["\\]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(n.name)}`);

  let start = 0, end = size - 1, status = 200;
  const range = req.headers.range;
  if (range && size > 0) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!m || (!m[1] && !m[2])) return reply.status(416).header('Content-Range', `bytes */${size}`).send();
    if (!m[1]) { start = Math.max(0, size - Number(m[2])); }
    else { start = Number(m[1]); if (m[2]) end = Math.min(end, Number(m[2])); }
    if (start > end || start >= size) return reply.status(416).header('Content-Range', `bytes */${size}`).send();
    status = 206;
    reply.header('Content-Range', `bytes ${start}-${end}/${size}`);
  }
  if (size === 0) return reply.header('Content-Length', 0).send(Buffer.alloc(0));
  reply.header('Content-Length', end - start + 1);
  return reply.status(status).send(decryptRange(blobPath(n.id), n.id, size, start, end));
}

function thumbMime(b: Buffer) {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP') return 'image/webp';
  if (b[0] === 0x89 && b.subarray(1, 4).toString() === 'PNG') return 'image/png';
  return null;
}

export default async function (app: FastifyInstance) {
  app.addHook('preHandler', auth);

  app.get('/files/:id/content', async (req, reply) => {
    const n = owned(req.user!.id, (req.params as any).id);
    if (n.kind !== 'file' || n.trashed_at) throw notFound();
    const dl = (req.query as any).download === '1';
    if (dl && !req.headers.range) audit(req.user!, 'download', n.name, req.ip);
    return sendFile(req, reply, n, dl);
  });

  app.post('/files/:id/thumb', { bodyLimit: 600 * 1024 }, async (req) => {
    const n = owned(req.user!.id, (req.params as any).id);
    if (n.kind !== 'file' || !['images', 'videos'].includes(n.category ?? '')) throw bad('No thumbnails for this file');
    const body = req.body as Readable;
    if (!body || typeof body.pipe !== 'function') throw new AppError(415, 'Send application/octet-stream');
    const parts: Buffer[] = []; let total = 0;
    for await (const c of body) { total += c.length; if (total > 512 * 1024) throw bad('Thumbnail too large'); parts.push(c); }
    const buf = Buffer.concat(parts);
    if (!thumbMime(buf)) throw bad('Thumbnail must be JPEG, WebP or PNG');
    await writeThumb(thumbPath(n.id), n.id, buf);
    run('UPDATE nodes SET has_thumb=1 WHERE id=?', n.id);
    return { ok: true };
  });

  app.get('/files/:id/thumb', async (req, reply) => {
    const n = owned(req.user!.id, (req.params as any).id);
    if (!n.has_thumb) throw notFound();
    const buf = await readThumb(thumbPath(n.id), n.id).catch(() => null);
    const mime = buf && thumbMime(buf);
    if (!buf || !mime) throw notFound();
    return reply.header('Content-Type', mime).header('X-Content-Type-Options', 'nosniff').header('Cache-Control', 'private, max-age=86400').send(buf);
  });

  // GET /zip?ids=a,b,c  → streaming zip (decrypted on the fly), folders included recursively
  app.get('/zip', async (req, reply) => {
    const u = req.user!;
    const idList = String((req.query as any).ids ?? '').split(',').filter(Boolean).slice(0, 500);
    if (!idList.length) throw bad('Nothing selected');
    const roots = idList.map((id) => owned(u.id, id)).filter((n) => !n.trashed_at);
    const archive = new ZipArchive({ store: true });
    const used = new Set<string>();
    const unique = (p: string) => {
      let out = p, i = 1;
      while (used.has(out.toLowerCase())) { const d = p.lastIndexOf('.'); out = d > p.lastIndexOf('/') + 1 ? `${p.slice(0, d)} (${i})${p.slice(d)}` : `${p} (${i})`; i++; }
      used.add(out.toLowerCase());
      return out;
    };
    const walk = (n: NodeRow, prefix: string) => {
      if (n.kind === 'file') {
        archive.append(decryptRange(blobPath(n.id), n.id, n.size), { name: unique(prefix + n.name) });
        return;
      }
      const dir = unique(prefix + n.name) + '/';
      archive.append('', { name: dir });
      const kids = all<NodeRow>('SELECT * FROM nodes WHERE parent_id=? AND user_id=? AND trashed_at IS NULL', n.id, u.id);
      for (const k of kids) walk(k, dir);
    };
    for (const n of roots) walk(n, '');
    archive.on('error', (e: Error) => reply.raw.destroy(e));
    const name = roots.length === 1 && roots[0]!.kind === 'folder' ? roots[0]!.name : 'objectbox-download';
    audit(u, 'download.zip', `${roots.length} item(s)`, req.ip);
    reply
      .header('Content-Type', 'application/zip')
      .header('X-Content-Type-Options', 'nosniff')
      .header('Cache-Control', 'private, no-store')
      .header('Content-Disposition', `attachment; filename="${name.replace(/[^\x20-\x7e]|["\\]/g, '_')}.zip"; filename*=UTF-8''${encodeURIComponent(name)}.zip`);
    void archive.finalize();
    return reply.send(archive);
  });
}
