import net from 'node:net';
import crypto from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { config } from './config.js';
import { get, run, type UserRow } from './db.js';
import { newToken, sha256hex } from './crypto.js';
import { AppError } from './errors.js';

declare module 'fastify' {
  interface FastifyRequest { user?: UserRow; sessionId?: number }
}

/* ───────────── IP allow-list ───────────── */
type Ip = { v: 4 | 6; n: bigint };
function parseIp(raw: string): Ip | null {
  let s = raw.split('%')[0]!.trim().toLowerCase();
  const m = s.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (m) s = m[1]!;
  if (net.isIPv4(s)) return { v: 4, n: s.split('.').reduce((a, o) => (a << 8n) | BigInt(o), 0n) };
  if (net.isIPv6(s) && !s.includes('.')) {
    const [h, t] = s.split('::');
    const head = h ? h.split(':') : [], tail = t ? t.split(':') : [];
    const groups = s.includes('::') ? [...head, ...Array(8 - head.length - tail.length).fill('0'), ...tail] : head;
    if (groups.length !== 8) return null;
    return { v: 6, n: groups.reduce((a, g) => (a << 16n) | BigInt('0x' + g), 0n) };
  }
  return null;
}
const compile = (list: string[]) =>
  list.flatMap((c) => {
    const [addr, bits] = c.split('/');
    const ip = parseIp(addr!);
    if (!ip) { console.warn(`ignoring invalid CIDR "${c}"`); return []; }
    const w = ip.v === 4 ? 32 : 128;
    return [{ ...ip, bits: bits === undefined ? w : Number(bits), w }];
  });
const rules = compile(config.allowedIps);
export function ipAllowed(ip: string): boolean {
  const p = parseIp(ip);
  if (!p) return false;
  return rules.some((r) => r.v === p.v && p.n >> BigInt(r.w - r.bits) === r.n >> BigInt(r.w - r.bits));
}

/** True only for requests nginx received on its tunnel-only listener (nginx overwrites this header on every other listener). */
export const viaTunnel = (req: FastifyRequest) => req.headers['x-objectbox-tunnel'] === '1';

/* Cloudflare Access: verify the signed JWT Cloudflare attaches after the visitor passed the Access login. */
let jwks: { at: number; keys: Map<string, crypto.KeyObject> } | null = null;
async function accessKey(kid: string) {
  if (!jwks || Date.now() - jwks.at > 3_600_000 || !jwks.keys.has(kid)) {
    if (jwks && Date.now() - jwks.at < 60_000 && !jwks.keys.has(kid)) return undefined; // don't hammer on bad kids
    const r = await fetch(`https://${config.accessTeam}/cdn-cgi/access/certs`, { signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error('certs');
    const body = (await r.json()) as { keys: ({ kid: string } & Record<string, unknown>)[] };
    jwks = { at: Date.now(), keys: new Map(body.keys.map((k) => [k.kid, crypto.createPublicKey({ key: k as never, format: 'jwk' })])) };
  }
  return jwks.keys.get(kid);
}
async function verifyAccess(token: unknown) {
  if (typeof token !== 'string') return false;
  const [h, p, s] = token.split('.');
  if (!h || !p || !s) return false;
  try {
    const head = JSON.parse(Buffer.from(h, 'base64url').toString()) as { alg: string; kid: string };
    if (head.alg !== 'RS256') return false;
    const key = await accessKey(head.kid);
    if (!key || !crypto.verify('RSA-SHA256', Buffer.from(`${h}.${p}`), key, Buffer.from(s, 'base64url'))) return false;
    const c = JSON.parse(Buffer.from(p, 'base64url').toString()) as { aud?: string | string[]; exp?: number; iss?: string };
    const aud = Array.isArray(c.aud) ? c.aud : [c.aud];
    return aud.includes(config.accessAud) && (c.exp ?? 0) * 1000 > Date.now() && c.iss === `https://${config.accessTeam}`;
  } catch { return false; }
}

export async function ipGate(req: FastifyRequest) {
  if (viaTunnel(req)) {
    // Through the tunnel the visitor's IP is public, so the LAN allow-list can't apply: Cloudflare Access is the gate instead.
    if (!config.accessTeam || !config.accessAud) { if (config.tunnelOpen) return; throw new AppError(403, 'Forbidden'); }
    if (!(await verifyAccess(req.headers['cf-access-jwt-assertion']))) throw new AppError(403, 'Forbidden');
    return;
  }
  if (!ipAllowed(req.ip)) throw new AppError(403, 'Forbidden');
}

/* ───────────── CSRF: custom header + same-origin Origin ───────────── */
export async function csrfGate(req: FastifyRequest) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return;
  if (req.headers['x-objectbox'] !== '1') throw new AppError(403, 'Missing CSRF header');
  const origin = req.headers.origin;
  if (origin) {
    let host = '';
    try { host = new URL(origin).host; } catch { /* invalid */ }
    if (host !== req.headers.host && host !== req.host && !config.allowedOrigins.includes(host)) throw new AppError(403, 'Cross-origin request blocked');
  }
}

/* ───────────── sessions ───────────── */
export const COOKIE = 'objectbox_sid';

export function createSession(userId: string, ip: string, ua: string) {
  const token = newToken(32), now = Date.now();
  run('INSERT INTO sessions(token_hash,user_id,created_at,last_seen,expires_at,ip,ua) VALUES(?,?,?,?,?,?,?)', sha256hex(token), userId, now, now, now + config.sessionTtlMs, ip, ua.slice(0, 200));
  return token;
}
export function setSessionCookie(reply: FastifyReply, token: string, req?: FastifyRequest) {
  reply.setCookie(COOKIE, token, { httpOnly: true, sameSite: 'strict', secure: config.cookieSecure || (!!req && viaTunnel(req)), path: '/', maxAge: config.sessionTtlMs / 1000 });
}

export async function auth(req: FastifyRequest) {
  const token = req.cookies[COOKIE];
  if (!token) throw new AppError(401, 'Not signed in');
  const row = get<{ sid: number; last_seen: number; expires_at: number; user_id: string }>(
    'SELECT id AS sid, last_seen, expires_at, user_id FROM sessions WHERE token_hash=?', sha256hex(token));
  const now = Date.now();
  if (!row || row.expires_at < now || now - row.last_seen > config.sessionIdleMs) {
    if (row) run('DELETE FROM sessions WHERE id=?', row.sid);
    throw new AppError(401, 'Session expired');
  }
  const user = get<UserRow>('SELECT * FROM users WHERE id=?', row.user_id);
  if (!user || user.disabled) throw new AppError(401, 'Account unavailable');
  if (now - row.last_seen > 60_000) run('UPDATE sessions SET last_seen=? WHERE id=?', now, row.sid);
  req.user = user;
  req.sessionId = row.sid;
}
export async function adminOnly(req: FastifyRequest) {
  await auth(req);
  if (req.user!.role !== 'admin') throw new AppError(403, 'Admins only');
}
