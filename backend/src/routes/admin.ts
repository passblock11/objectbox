import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import fsp from 'node:fs/promises';
import { config } from '../config.js';
import { all, audit, get, run, type UserRow } from '../db.js';
import { hashPassword, newId } from '../crypto.js';
import { AppError, bad, notFound, parse } from '../errors.js';
import { adminOnly } from '../security.js';
import { purge, usedBytes } from '../nodes.js';
import { password, publicUser, username } from './auth.js';

export default async function (app: FastifyInstance) {
  app.addHook('preHandler', adminOnly);

  const view = (u: UserRow) => ({ ...publicUser(u), disabled: !!u.disabled, createdAt: u.created_at, used: usedBytes(u.id), locked: u.locked_until > Date.now() });

  app.get('/admin/users', async () => ({ users: all<UserRow>('SELECT * FROM users ORDER BY created_at').map(view) }));

  app.post('/admin/users', async (req) => {
    const b = parse(z.object({ username, password, role: z.enum(['admin', 'user']).default('user'), quotaGb: z.number().min(0).max(100000).default(config.defaultQuotaBytes / 1024 ** 3) }), req.body);
    if (get('SELECT 1 FROM users WHERE username=?', b.username)) throw new AppError(409, 'Username taken');
    const id = newId();
    run('INSERT INTO users(id,username,pass_hash,role,quota_bytes,created_at) VALUES(?,?,?,?,?,?)', id, b.username, await hashPassword(b.password), b.role, Math.round(b.quotaGb * 1024 ** 3), Date.now());
    audit(req.user!, 'admin.user.create', b.username, req.ip);
    return { user: view(get<UserRow>('SELECT * FROM users WHERE id=?', id)!) };
  });

  app.patch('/admin/users/:id', async (req) => {
    const id = (req.params as any).id;
    const u = get<UserRow>('SELECT * FROM users WHERE id=?', id);
    if (!u) throw notFound();
    const b = parse(z.object({
      disabled: z.boolean().optional(), role: z.enum(['admin', 'user']).optional(),
      quotaGb: z.number().min(0).max(100000).optional(), password: password.optional(), resetTotp: z.boolean().optional(), unlock: z.boolean().optional(),
    }), req.body);
    const self = id === req.user!.id;
    if (self && (b.disabled || (b.role && b.role !== 'admin'))) throw bad("You can't lock yourself out");
    if (b.disabled !== undefined) { run('UPDATE users SET disabled=? WHERE id=?', b.disabled ? 1 : 0, id); if (b.disabled) run('DELETE FROM sessions WHERE user_id=?', id); }
    if (b.role) run('UPDATE users SET role=? WHERE id=?', b.role, id);
    if (b.quotaGb !== undefined) run('UPDATE users SET quota_bytes=? WHERE id=?', Math.round(b.quotaGb * 1024 ** 3), id);
    if (b.password) { run('UPDATE users SET pass_hash=? WHERE id=?', await hashPassword(b.password), id); run('DELETE FROM sessions WHERE user_id=?', id); }
    if (b.resetTotp) run('UPDATE users SET totp_enabled=0, totp_secret=NULL WHERE id=?', id);
    if (b.unlock) run('UPDATE users SET failed_logins=0, locked_until=0 WHERE id=?', id);
    audit(req.user!, 'admin.user.update', `${u.username}: ${Object.keys(b).join(',')}`, req.ip);
    return { user: view(get<UserRow>('SELECT * FROM users WHERE id=?', id)!) };
  });

  app.delete('/admin/users/:id', async (req) => {
    const id = (req.params as any).id;
    const u = get<UserRow>('SELECT * FROM users WHERE id=?', id);
    if (!u) throw notFound();
    if (id === req.user!.id) throw bad("You can't delete yourself");
    const roots = all<{ id: string }>('SELECT id FROM nodes WHERE user_id=? AND parent_id IS NULL', id).map((r) => r.id);
    await purge(roots);
    run('DELETE FROM users WHERE id=?', id);
    audit(req.user!, 'admin.user.delete', u.username, req.ip);
    return { ok: true };
  });

  app.get('/admin/audit', async (req) => {
    const limit = Math.min(500, Number((req.query as any).limit) || 100);
    return { entries: all<any>('SELECT id, ts, username, action, detail, ip FROM audit ORDER BY id DESC LIMIT ?', limit) };
  });

  app.get('/admin/system', async () => {
    const st = await fsp.statfs(config.dataDir);
    return {
      diskTotal: st.blocks * st.bsize, diskFree: st.bavail * st.bsize,
      users: get<{ c: number }>('SELECT COUNT(*) c FROM users')!.c,
      files: get<{ c: number }>("SELECT COUNT(*) c FROM nodes WHERE kind='file'")!.c,
      bytes: get<{ s: number }>("SELECT COALESCE(SUM(size),0) s FROM nodes WHERE kind='file'")!.s,
      pendingUploads: get<{ c: number }>('SELECT COUNT(*) c FROM uploads')!.c,
      allowedIps: config.allowedIps,
    };
  });
}
