import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { all, audit, get, run, type NodeRow } from '../db.js';
import { hashPassword, hmac, newId, newToken, safeEqual, verifyPassword } from '../crypto.js';
import { AppError, bad, notFound, parse } from '../errors.js';
import { auth } from '../security.js';
import { owned } from '../nodes.js';
import { sendFile } from './files.js';

interface ShareRow { id: string; token: string; node_id: string; user_id: string; pass_hash: string | null; expires_at: number | null; max_downloads: number | null; downloads: number; created_at: number }

function liveShare(token: string): { s: ShareRow; n: NodeRow } {
  const s = get<ShareRow>('SELECT * FROM shares WHERE token=?', token);
  const n = s && get<NodeRow>('SELECT * FROM nodes WHERE id=?', s.node_id);
  const dead = !s || !n || n.trashed_at || (s.expires_at && s.expires_at < Date.now()) || (s.max_downloads !== null && s.downloads >= s.max_downloads);
  if (dead) throw notFound('This link is gone, expired, or used up.');
  return { s: s!, n: n! };
}

export default async function (app: FastifyInstance) {
  /* owner side */
  app.register(async (a) => {
    a.addHook('preHandler', auth);
    a.post('/shares', async (req) => {
      const u = req.user!;
      const b = parse(z.object({
        nodeId: z.string(), password: z.string().min(4).max(128).optional(),
        expiresInHours: z.number().int().min(1).max(24 * 365).optional(), maxDownloads: z.number().int().min(1).max(100000).optional(),
      }), req.body);
      const n = owned(u.id, b.nodeId);
      if (n.kind !== 'file' || n.trashed_at) throw bad('Only files can be shared');
      const token = newToken(18);
      run('INSERT INTO shares(id,token,node_id,user_id,pass_hash,expires_at,max_downloads,created_at) VALUES(?,?,?,?,?,?,?,?)',
        newId(), token, n.id, u.id, b.password ? await hashPassword(b.password) : null,
        b.expiresInHours ? Date.now() + b.expiresInHours * 3_600_000 : null, b.maxDownloads ?? null, Date.now());
      audit(u, 'share.create', n.name, req.ip);
      return { token };
    });
    a.get('/shares', async (req) => ({
      shares: all<any>(`SELECT s.id, s.token, s.expires_at expiresAt, s.max_downloads maxDownloads, s.downloads, s.created_at createdAt,
        s.pass_hash IS NOT NULL hasPassword, n.name, n.id nodeId FROM shares s JOIN nodes n ON n.id=s.node_id WHERE s.user_id=? ORDER BY s.created_at DESC`, req.user!.id),
    }));
    a.delete('/shares/:id', async (req) => {
      run('DELETE FROM shares WHERE id=? AND user_id=?', (req.params as any).id, req.user!.id);
      return { ok: true };
    });
  });

  /* public side (still behind the IP allow-list) */
  const strict = { config: { rateLimit: { max: 15, timeWindow: '1 minute' } } };

  app.get('/public/:token', strict, async (req) => {
    const { s, n } = liveShare((req.params as any).token);
    return { name: n.name, size: n.size, mime: n.mime, category: n.category, needsPassword: !!s.pass_hash, expiresAt: s.expires_at };
  });

  app.post('/public/:token/unlock', strict, async (req) => {
    const { s } = liveShare((req.params as any).token);
    const { password } = parse(z.object({ password: z.string().max(128) }), req.body);
    if (s.pass_hash && !(await verifyPassword(password, s.pass_hash))) throw new AppError(403, 'Wrong password');
    const exp = Date.now() + 10 * 60_000;
    return { ticket: `${exp}.${hmac(`${s.token}:${exp}`)}` };
  });

  app.get('/public/:token/download', strict, async (req, reply) => {
    const { s, n } = liveShare((req.params as any).token);
    if (s.pass_hash) {
      const [exp, sig] = String((req.query as any).ticket ?? '').split('.');
      if (!exp || !sig || Number(exp) < Date.now() || !safeEqual(sig, hmac(`${s.token}:${exp}`))) throw new AppError(403, 'Unlock required');
    }
    const range = req.headers.range;
    if (!range || /^bytes=0-/.test(range)) {
      run('UPDATE shares SET downloads=downloads+1 WHERE id=?', s.id);
      audit(null, 'share.download', n.name, req.ip);
    }
    return sendFile(req, reply, n, true);
  });
}
