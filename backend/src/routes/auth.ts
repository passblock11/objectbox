import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import crypto from 'node:crypto';
import { config } from '../config.js';
import { all, audit, get, run, type UserRow } from '../db.js';
import { DUMMY_HASH, b32encode, hashPassword, newId, safeEqual, seal, unseal, verifyPassword, verifyTotp } from '../crypto.js';
import { AppError, bad, parse } from '../errors.js';
import { COOKIE, auth, createSession, setSessionCookie, viaTunnel } from '../security.js';
import { pendingUploads, usedBytes } from '../nodes.js';

export const username = z.string().trim().toLowerCase().regex(/^[a-z0-9_.-]{3,32}$/, 'Username: 3-32 chars (a-z, 0-9, _ . -)');
export const password = z.string().min(12, 'Password must be at least 12 characters').max(256);

export const publicUser = (u: UserRow) => ({ id: u.id, username: u.username, role: u.role, quotaBytes: u.quota_bytes, totpEnabled: !!u.totp_enabled });

export default async function (app: FastifyInstance) {
  const strict = { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } };

  app.get('/auth/status', async () => ({ setupRequired: get<{ c: number }>('SELECT COUNT(*) c FROM users')!.c === 0 }));

  app.post('/auth/setup', strict, async (req, reply) => {
    const b = parse(z.object({ setupToken: z.string(), username, password }), req.body);
    if (get<{ c: number }>('SELECT COUNT(*) c FROM users')!.c > 0) throw new AppError(409, 'Already set up');
    if (!config.setupToken || !safeEqual(b.setupToken, config.setupToken)) throw new AppError(403, 'Wrong setup token');
    const id = newId();
    run('INSERT INTO users(id,username,pass_hash,role,quota_bytes,created_at) VALUES(?,?,?,?,?,?)', id, b.username, await hashPassword(b.password), 'admin', 0, Date.now());
    const user = get<UserRow>('SELECT * FROM users WHERE id=?', id)!;
    audit(user, 'setup', 'first admin created', req.ip);
    setSessionCookie(reply, createSession(id, req.ip, req.headers['user-agent'] ?? ''), req);
    return { user: publicUser(user) };
  });

  app.post('/auth/login', strict, async (req, reply) => {
    const b = parse(z.object({ username: z.string().max(64), password: z.string().max(256), code: z.string().max(10).optional() }), req.body);
    const user = get<UserRow>('SELECT * FROM users WHERE username=?', b.username.toLowerCase());
    const now = Date.now();
    if (!user) {
      await verifyPassword(b.password, DUMMY_HASH);
      audit(null, 'login.fail', `unknown user "${b.username.slice(0, 32)}"`, req.ip);
      throw new AppError(401, 'Invalid credentials');
    }
    if (user.locked_until > now) throw new AppError(429, 'Too many attempts. Account locked for a few minutes.');
    const fail = (why: string) => {
      const n = user.failed_logins + 1;
      run('UPDATE users SET failed_logins=?, locked_until=? WHERE id=?', n >= 5 ? 0 : n, n >= 5 ? now + 15 * 60_000 : 0, user.id);
      audit(user, 'login.fail', why, req.ip);
      return new AppError(401, 'Invalid credentials');
    };
    if (!(await verifyPassword(b.password, user.pass_hash)) || user.disabled) throw fail('bad password');
    if (user.totp_enabled) {
      if (!b.code) return { needTotp: true };
      const step = verifyTotp(unseal(user.totp_secret!), b.code, user.totp_last_step);
      if (step === null) throw fail('bad 2fa code');
      run('UPDATE users SET totp_last_step=? WHERE id=?', step, user.id);
    }
    run('UPDATE users SET failed_logins=0, locked_until=0 WHERE id=?', user.id);
    // keep the table tidy
    run('DELETE FROM sessions WHERE user_id=? AND (expires_at<? )', user.id, now);
    setSessionCookie(reply, createSession(user.id, req.ip, req.headers['user-agent'] ?? ''), req);
    audit(user, 'login', 'ok', req.ip);
    return { user: publicUser(user) };
  });

  app.post('/auth/logout', { preHandler: auth }, async (req, reply) => {
    run('DELETE FROM sessions WHERE id=?', req.sessionId!);
    reply.clearCookie(COOKIE, { path: '/', secure: viaTunnel(req) });
    audit(req.user!, 'logout', '', req.ip);
    return { ok: true };
  });

  app.get('/auth/me', { preHandler: auth }, async (req) => ({ user: publicUser(req.user!) }));

  /* ── account ── */
  app.get('/account/usage', { preHandler: auth }, async (req) => {
    const u = req.user!;
    const byCategory = all<{ category: string; bytes: number; files: number }>("SELECT category, SUM(size) bytes, COUNT(*) files FROM nodes WHERE user_id=? AND kind='file' GROUP BY category", u.id);
    return { used: usedBytes(u.id), quota: u.quota_bytes, byCategory, pending: pendingUploads(u.id) };
  });

  app.post('/account/password', { preHandler: auth, ...strict }, async (req) => {
    const b = parse(z.object({ current: z.string(), next: password }), req.body);
    const u = req.user!;
    if (!(await verifyPassword(b.current, u.pass_hash))) throw new AppError(403, 'Current password is wrong');
    run('UPDATE users SET pass_hash=? WHERE id=?', await hashPassword(b.next), u.id);
    run('DELETE FROM sessions WHERE user_id=? AND id<>?', u.id, req.sessionId!);
    audit(u, 'password.change', 'other sessions revoked', req.ip);
    return { ok: true };
  });

  app.get('/account/sessions', { preHandler: auth }, async (req) => ({
    sessions: all<any>('SELECT id, created_at createdAt, last_seen lastSeen, ip, ua FROM sessions WHERE user_id=? ORDER BY last_seen DESC', req.user!.id)
      .map((s) => ({ ...s, current: s.id === req.sessionId })),
  }));
  app.delete('/account/sessions/:id', { preHandler: auth }, async (req) => {
    run('DELETE FROM sessions WHERE id=? AND user_id=?', Number((req.params as any).id), req.user!.id);
    return { ok: true };
  });

  app.post('/account/totp/setup', { preHandler: auth }, async (req) => {
    const u = req.user!;
    if (u.totp_enabled) throw bad('2FA already enabled');
    const secret = b32encode(crypto.randomBytes(20));
    run('UPDATE users SET totp_secret=? WHERE id=?', seal(secret), u.id);
    return { secret, uri: `otpauth://totp/ObjectBox:${encodeURIComponent(u.username)}?secret=${secret}&issuer=ObjectBox&digits=6&period=30` };
  });
  app.post('/account/totp/enable', { preHandler: auth, ...strict }, async (req) => {
    const { code } = parse(z.object({ code: z.string() }), req.body);
    const u = req.user!;
    if (!u.totp_secret || u.totp_enabled) throw bad('Start setup first');
    const step = verifyTotp(unseal(u.totp_secret), code, 0);
    if (step === null) throw bad('That code is not valid');
    run('UPDATE users SET totp_enabled=1, totp_last_step=? WHERE id=?', step, u.id);
    audit(u, '2fa.enable', '', req.ip);
    return { ok: true };
  });
  app.post('/account/totp/disable', { preHandler: auth, ...strict }, async (req) => {
    const b = parse(z.object({ password: z.string(), code: z.string() }), req.body);
    const u = req.user!;
    if (!u.totp_enabled) throw bad('2FA is not enabled');
    if (!(await verifyPassword(b.password, u.pass_hash))) throw new AppError(403, 'Wrong password');
    if (verifyTotp(unseal(u.totp_secret!), b.code, u.totp_last_step) === null) throw new AppError(403, 'Wrong code');
    run('UPDATE users SET totp_enabled=0, totp_secret=NULL WHERE id=?', u.id);
    audit(u, '2fa.disable', '', req.ip);
    return { ok: true };
  });
}
