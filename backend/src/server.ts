import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import { config } from './config.js';
import { all, run } from './db.js';
import { AppError } from './errors.js';
import { csrfGate, ipGate } from './security.js';
import { dropUpload } from './routes/uploads.js';
import { drainPurge, purge, reclassifyAll } from './nodes.js';
import authRoutes from './routes/auth.js';
import nodeRoutes from './routes/nodes.js';
import uploadRoutes from './routes/uploads.js';
import fileRoutes from './routes/files.js';
import shareRoutes from './routes/shares.js';
import adminRoutes from './routes/admin.js';

const app = Fastify({
  logger: { level: process.env.LOG_LEVEL ?? 'info', redact: ['req.headers.cookie', 'req.headers.authorization'] },
  trustProxy: config.trustedProxies,
  bodyLimit: 1024 * 1024,
  requestTimeout: 0, // large chunk uploads / downloads on slow disks
  connectionTimeout: 0,
});

app.addContentTypeParser('application/octet-stream', (_req, payload, done) => done(null, payload));
await app.register(helmet, { contentSecurityPolicy: { directives: { defaultSrc: ["'none'"] } }, crossOriginResourcePolicy: { policy: 'same-origin' } });
await app.register(cookie);
await app.register(rateLimit, {
  max: 3000, timeWindow: '1 minute',
  // bulk/browsing endpoints are authenticated + quota-limited; throttling them only breaks big uploads
  allowList: (req) => /^\/api\/(internal\/ipcheck|uploads|folders|files|list|nodes|zip|account\/usage)/.test(req.url),
});

// Global gates: IP allow-list first, then CSRF for unsafe methods.
app.addHook('onRequest', ipGate);
app.addHook('onRequest', csrfGate);

app.setErrorHandler((err: any, req, reply) => {
  if (err instanceof AppError) return reply.status(err.status).send({ error: err.message });
  if (err.statusCode && err.statusCode < 500) return reply.status(err.statusCode).send({ error: err.statusCode === 429 ? 'Slow down a little.' : err.message });
  req.log.error(err);
  return reply.status(500).send({ error: 'Internal error' });
});
app.setNotFoundHandler((_req, reply) => reply.status(404).send({ error: 'Not found' }));

// nginx auth_request target: 204 if the caller IP is allowed.
// (the global ipGate hook has already allowed or refused this request — LAN allow-list or verified tunnel — by the time we get here)
app.get('/api/internal/ipcheck', async (_req, reply) => reply.status(204).send());
app.get('/api/health', async () => ({ ok: true }));

await app.register(
  async (api) => {
    await api.register(authRoutes);
    await api.register(nodeRoutes);
    await api.register(uploadRoutes);
    await api.register(fileRoutes);
    await api.register(shareRoutes);
    await api.register(adminRoutes);
  },
  { prefix: '/api' },
);

// Janitor: stale uploads, expired sessions, old trash.
async function janitor() {
  try {
    const now = Date.now();
    for (const u of all<{ id: string }>('SELECT id FROM uploads WHERE updated_at<?', now - 48 * 3_600_000)) await dropUpload(u.id);
    run('DELETE FROM sessions WHERE expires_at<?', now);
    run('DELETE FROM shares WHERE expires_at IS NOT NULL AND expires_at<?', now - 7 * 86_400_000);
    run('DELETE FROM audit WHERE ts<?', now - 365 * 86_400_000);
    const old = all<{ id: string }>('SELECT id FROM nodes WHERE trash_root=1 AND trashed_at<?', now - config.trashDays * 86_400_000);
    await purge(old.map((o) => o.id));
  } catch (e) {
    app.log.error(e, 'janitor failed');
  }
}
setInterval(janitor, 3_600_000).unref();
void janitor();
reclassifyAll();
void drainPurge(); // finish any deletion interrupted by a restart

const stop = async () => { await app.close(); process.exit(0); };
process.on('SIGTERM', stop);
process.on('SIGINT', stop);

await app.listen({ port: config.port, host: config.host });
app.log.info(`Allowed IPs: ${config.allowedIps.join(', ')}`);
