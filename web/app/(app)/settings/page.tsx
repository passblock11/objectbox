'use client';
import { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Copy, Gauge, KeyRound, Laptop, ShieldCheck, ShieldOff, Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth, useToast } from '@/lib/ctx';
import { ago, bytes } from '@/lib/format';
import { CATS, NodeIcon } from '@/components/file-icon';
import { Progress, Spinner } from '@/components/ui';

interface Sess { id: number; createdAt: number; lastSeen: number; ip: string; ua: string; current: boolean }
interface Share { id: string; token: string; name: string; downloads: number; maxDownloads: number | null; expiresAt: number | null; hasPassword: number }
interface Usage { used: number; quota: number; byCategory: { category: string; bytes: number; files: number }[]; pending?: { count: number; bytes: number } }

const Card = ({ title, icon, children }: { title: string; icon: React.ReactNode; children: React.ReactNode }) => (
  <section className="glass spot relative animate-rise rounded-3xl p-6">
    <h2 className="mb-4 flex items-center gap-2.5 text-lg font-extrabold tracking-tight"><span className="text-cyan-600">{icon}</span>{title}</h2>
    {children}
  </section>
);

type Speed = { net?: number; disk?: number; netServer?: number };
const MB = 1024 * 1024;
function xhrPost(url: string, body: Blob) {
  return new Promise<{ ms: number; server: number }>((resolve, reject) => {
    const x = new XMLHttpRequest(); const t0 = performance.now();
    x.open('POST', url); x.withCredentials = true;
    x.setRequestHeader('X-ObjectBox', '1'); x.setRequestHeader('Content-Type', 'application/octet-stream');
    x.onload = () => { if (x.status < 300) resolve({ ms: performance.now() - t0, server: JSON.parse(x.responseText).ms }); else reject(new Error(`Test failed (${x.status})`)); };
    x.onerror = () => reject(new Error('Network error'));
    x.send(body);
  });
}
function SpeedTest() {
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<Speed | null>(null);
  const [err, setErr] = useState('');
  const run = async () => {
    setBusy(true); setErr(''); setRes(null);
    try {
      const block = crypto.getRandomValues(new Uint8Array(64 * 1024)); // browsers cap one call at 64 KB of randomness
      const blob = new Blob(Array.from({ length: 512 }, () => block as BlobPart)); // 512 x 64 KB = 32 MB
      const mb = blob.size / MB;
      const net = await xhrPost('/api/speedtest/net', blob);
      setRes({ net: mb / (net.ms / 1000) });
      const disk = await xhrPost('/api/speedtest/disk', blob);
      setRes({ net: mb / (net.ms / 1000), disk: mb / (disk.ms / 1000), netServer: mb / (Math.max(1, net.server) / 1000) });
    } catch (e) { setErr(e instanceof Error ? e.message : 'Failed'); }
    setBusy(false);
  };
  const fmt = (n?: number) => (n === undefined ? '…' : `${n.toFixed(1)} MB/s`);
  return (
    <Card title="Connection speed test" icon={<Gauge size={20} />}>
      <p className="mb-3 text-sm text-white/60">Sends 32 MB to the server twice to find what limits your upload speed: the network, or the server&apos;s encryption and disk.</p>
      <button className="btn btn-primary" disabled={busy} onClick={run}>{busy ? 'Testing…' : 'Run speed test'}</button>
      {err && <p className="mt-3 text-sm text-rose-600">{err}</p>}
      {res && (
        <div className="mt-4 space-y-1.5 text-sm">
          <p>Network only: <b>{fmt(res.net)}</b></p>
          <p>Network + encrypt + disk: <b>{fmt(res.disk)}</b></p>
          {res.net !== undefined && res.disk !== undefined && (
            <p className="pt-1 text-xs text-white/55">
              {res.net < 9 ? 'The network between this device and the server is the limit (Wi-Fi, a 100 Mbit cable or adapter, or a weak signal). The app cannot go faster than that.'
                : res.disk < res.net * 0.6 ? 'The network is fast but the server (CPU or disk) is slower. Check the server load.'
                : 'Both are fast. Uploads should run close to this speed.'}
            </p>
          )}
        </div>
      )}
    </Card>
  );
}

export default function Settings() {
  const { user, refresh } = useAuth();
  const toast = useToast();
  const [sessions, setSessions] = useState<Sess[]>([]);
  const [shares, setShares] = useState<Share[]>([]);
  const [usage, setUsage] = useState<Usage | null>(null);
  const [pw, setPw] = useState({ current: '', next: '' });
  const [totp, setTotp] = useState<{ secret: string; qr: string } | null>(null);
  const [code, setCode] = useState('');
  const [dis, setDis] = useState({ password: '', code: '' });

  const load = useCallback(() => {
    api<{ sessions: Sess[] }>('/account/sessions').then((r) => setSessions(r.sessions));
    api<{ shares: Share[] }>('/shares').then((r) => setShares(r.shares));
    api<Usage>('/account/usage').then(setUsage);
  }, []);
  useEffect(load, [load]);

  const fail = (e: unknown) => toast('err', e instanceof Error ? e.message : 'Failed');

  return (
    <div className="mx-auto grid max-w-5xl gap-5 pt-2 lg:grid-cols-2">
      <h1 className="text-3xl font-black tracking-tight lg:col-span-2"><span className="grad-text">Settings</span></h1>

      <Card title="Storage breakdown" icon={<Laptop size={20} />}>
        {!usage ? <Spinner /> : <>
          <p className="mb-3 text-sm text-white/60"><b className="text-2xl font-black text-white">{bytes(usage.used)}</b> {usage.quota ? `of ${bytes(usage.quota)}` : 'used · no quota'}</p>
          {!!usage.pending?.count && (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-amber-500/10 p-3 text-sm">
              <span><b>{usage.pending.count}</b> unfinished upload{usage.pending.count > 1 ? 's' : ''} using <b>{bytes(usage.pending.bytes)}</b> of the total</span>
              <button className="btn btn-sm" onClick={() => api('/uploads', { method: 'DELETE' }).then(() => { toast('ok', 'Unfinished uploads cleared'); load(); window.dispatchEvent(new Event('objectbox:usage')); }).catch(fail)}>Clear them</button>
            </div>
          )}
          <ul className="space-y-2.5">
            {CATS.map((c) => { const row = usage.byCategory.find((r) => r.category === c.id); return (
              <li key={c.id} className="flex items-center gap-3"><NodeIcon kind="file" category={c.id} size={28} />
                <span className="w-24 text-sm">{c.label}</span>
                <Progress value={usage.used ? (row?.bytes ?? 0) / usage.used : 0} className="flex-1" />
                <span className="w-28 text-right text-xs text-white/50">{bytes(row?.bytes ?? 0)} · {row?.files ?? 0}</span></li>
            ); })}
          </ul>
        </>}
      </Card>

      <SpeedTest />

      <Card title="Change password" icon={<KeyRound size={20} />}>
        <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); try { await api('/account/password', { body: pw }); setPw({ current: '', next: '' }); toast('ok', 'Password changed — other sessions signed out'); load(); } catch (x) { fail(x); } }}>
          <div><label className="label">Current password</label><input className="input" type="password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} autoComplete="current-password" required /></div>
          <div><label className="label">New password (12+ chars)</label><input className="input" type="password" minLength={12} value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} autoComplete="new-password" required /></div>
          <button className="btn btn-primary">Update password</button>
        </form>
      </Card>

      <Card title="Two-factor authentication" icon={user.totpEnabled ? <ShieldCheck size={20} /> : <ShieldOff size={20} />}>
        {user.totpEnabled ? (
          <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); try { await api('/account/totp/disable', { body: dis }); setDis({ password: '', code: '' }); toast('ok', '2FA disabled'); await refresh(); } catch (x) { fail(x); } }}>
            <p className="flex items-center gap-2 text-sm text-emerald-600"><ShieldCheck size={16} />Enabled. Nice.</p>
            <input className="input" type="password" placeholder="Password" value={dis.password} onChange={(e) => setDis({ ...dis, password: e.target.value })} required />
            <input className="input" placeholder="Current 6-digit code" inputMode="numeric" maxLength={6} value={dis.code} onChange={(e) => setDis({ ...dis, code: e.target.value })} required />
            <button className="btn btn-danger">Disable 2FA</button>
          </form>
        ) : totp ? (
          <div className="space-y-3">
            <p className="text-sm text-white/60">Scan with Google Authenticator, 1Password, Authy…</p>
            <img src={totp.qr} alt="2FA QR code" className="mx-auto size-44 rounded-2xl bg-white p-2" />
            <button className="mx-auto flex items-center gap-2 font-mono text-xs text-white/60 hover:text-white" onClick={() => navigator.clipboard?.writeText(totp.secret).then(() => toast('ok', 'Secret copied'))}>{totp.secret}<Copy size={12} /></button>
            <div className="flex gap-2">
              <input className="input" placeholder="6-digit code" inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} />
              <button className="btn btn-primary" onClick={async () => { try { await api('/account/totp/enable', { body: { code } }); setTotp(null); setCode(''); toast('ok', '2FA is on'); await refresh(); } catch (x) { fail(x); } }}>Confirm</button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-white/60">Add a second lock. Even a stolen password won't get anyone in.</p>
            <button className="btn btn-primary" onClick={async () => { try { const r = await api<{ secret: string; uri: string }>('/account/totp/setup', { body: {} }); setTotp({ secret: r.secret, qr: await QRCode.toDataURL(r.uri, { margin: 1, width: 360 }) }); } catch (x) { fail(x); } }}>Set up 2FA</button>
          </div>
        )}
      </Card>

      <Card title="Signed-in devices" icon={<Laptop size={20} />}>
        <ul className="space-y-2">
          {sessions.map((s) => (
            <li key={s.id} className="flex items-center gap-3 rounded-2xl border border-line bg-white/[0.03] px-3 py-2.5">
              <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{s.ip} {s.current && <span className="ml-1 rounded-md bg-emerald-400/15 px-1.5 text-[10px] font-bold text-emerald-600">THIS DEVICE</span>}</p><p className="truncate text-[11px] text-white/40">{s.ua || 'unknown'} · active {ago(s.lastSeen)}</p></div>
              {!s.current && <button className="btn btn-icon btn-sm btn-danger" aria-label="Revoke" onClick={async () => { await api(`/account/sessions/${s.id}`, { method: 'DELETE' }); load(); }}><Trash2 size={14} /></button>}
            </li>
          ))}
        </ul>
      </Card>

      <div className="lg:col-span-2">
        <Card title="Share links" icon={<Copy size={20} />}>
          {shares.length === 0 ? <p className="text-sm text-white/40">No active links.</p> : (
            <ul className="grid gap-2 sm:grid-cols-2">
              {shares.map((s) => (
                <li key={s.id} className="flex items-center gap-3 rounded-2xl border border-line bg-white/[0.03] px-3 py-2.5">
                  <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{s.name}</p><p className="text-[11px] text-white/40">{s.downloads}{s.maxDownloads ? `/${s.maxDownloads}` : ''} downloads{s.hasPassword ? ' · 🔒' : ''}{s.expiresAt ? ` · expires ${new Date(s.expiresAt).toLocaleDateString()}` : ''}</p></div>
                  <button className="btn btn-icon btn-sm" aria-label="Copy" onClick={() => navigator.clipboard?.writeText(`${location.origin}/s/${s.token}`).then(() => toast('ok', 'Copied'))}><Copy size={14} /></button>
                  <button className="btn btn-icon btn-sm btn-danger" aria-label="Revoke" onClick={async () => { await api(`/shares/${s.id}`, { method: 'DELETE' }); load(); }}><Trash2 size={14} /></button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
