import path from 'node:path';
import fs from 'node:fs';

// Local runs (npm run dev): load backend/.env, then ../.env. Real environment variables win; Docker passes env directly.
for (const f of ['.env', '../.env']) {
  try { process.loadEnvFile(f); } catch { /* file not present */ }
}
const env = process.env;
const bool = (v: string | undefined, d: boolean) => (v === undefined ? d : ['1', 'true', 'yes'].includes(v.toLowerCase()));
const list = (v: string | undefined, d: string) => (v ?? d).split(',').map((s) => s.trim()).filter(Boolean);

const masterHex = env.MASTER_KEY ?? '';
if (!/^[0-9a-fA-F]{64}$/.test(masterHex)) {
  console.error('FATAL: MASTER_KEY must be 64 hex chars (32 bytes). Generate: openssl rand -hex 32');
  process.exit(1);
}

const dataDir = path.resolve(env.DATA_DIR ?? './data');

export const config = {
  port: Number(env.PORT ?? 4000),
  host: env.HOST ?? '0.0.0.0',
  dataDir,
  blobDir: path.join(dataDir, 'blobs'),
  uploadDir: path.join(dataDir, 'uploading'),
  // 'hoard.sqlite' is the original file name; keep using it if an existing install has it.
  dbFile: path.join(dataDir, fs.existsSync(path.join(dataDir, 'hoard.sqlite')) ? 'hoard.sqlite' : 'objectbox.sqlite'),
  masterKey: Buffer.from(masterHex, 'hex'),
  setupToken: env.SETUP_TOKEN ?? '',
  // Only these client IPs/CIDRs may talk to the server at all.
  allowedIps: list(env.ALLOWED_IPS, '127.0.0.1/32,::1/128,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16'),
  // Reverse proxies whose X-Forwarded-For we believe (the nginx container).
  trustedProxies: list(env.TRUSTED_PROXIES, '127.0.0.1,::1,172.16.0.0/12,10.0.0.0/8'),
  // Extra browser origins (host:port) allowed to make state-changing requests. Dev convenience only.
  allowedOrigins: [...list(env.ALLOWED_ORIGINS, ''), ...(env.NODE_ENV === 'production' ? [] : ['localhost:3000', '127.0.0.1:3000'])],
  cookieSecure: bool(env.COOKIE_SECURE, false),
  // Optional Cloudflare Tunnel access. Both must be set to enable it (see README). Requests arriving through the tunnel
  // skip the LAN allow-list but MUST carry a valid Cloudflare Access JWT for this team + application.
  accessTeam: (env.CF_ACCESS_TEAM_DOMAIN ?? '').replace(/^https?:\/\//, '').replace(/\/$/, ''),
  accessAud: env.CF_ACCESS_AUD ?? '',
  // Quick-tunnel testing only: let tunnel traffic in with just the app's own login (no Cloudflare Access). Less safe.
  tunnelOpen: bool(env.TUNNEL_WITHOUT_ACCESS, false),
  defaultQuotaBytes: Number(env.DEFAULT_QUOTA_GB ?? 0) * 1024 ** 3,
  trashDays: Number(env.TRASH_DAYS ?? 30),
  sessionTtlMs: 1000 * 60 * 60 * 24 * 14,
  sessionIdleMs: 1000 * 60 * 60 * 24 * 3,
  minFreeBytes: 512 * 1024 * 1024,
};

for (const d of [config.dataDir, config.blobDir, config.uploadDir]) fs.mkdirSync(d, { recursive: true, mode: 0o700 });
