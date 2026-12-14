'use client';
import { use, useEffect, useState } from 'react';
import { Download, Lock, ShieldCheck } from 'lucide-react';
import { api } from '@/lib/api';
import { bytes } from '@/lib/format';
import { Logo } from '@/components/logo';
import { NodeIcon } from '@/components/file-icon';
import { Spinner } from '@/components/ui';
import { ThemeToggle } from '@/components/theme-toggle';

interface Meta { name: string; size: number; category: string; needsPassword: boolean; expiresAt: number | null }

export default function SharePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [gone, setGone] = useState(false);
  const [pw, setPw] = useState('');
  const [ticket, setTicket] = useState<string | null>(null);
  const [err, setErr] = useState('');

  useEffect(() => { api<Meta>(`/public/${token}`).then(setMeta).catch(() => setGone(true)); }, [token]);

  const unlock = async (e: React.FormEvent) => {
    e.preventDefault(); setErr('');
    try { setTicket((await api<{ ticket: string }>(`/public/${token}/unlock`, { body: { password: pw } })).ticket); }
    catch (x) { setErr(x instanceof Error ? x.message : 'Failed'); }
  };
  const ready = meta && (!meta.needsPassword || ticket);
  const href = `/api/public/${token}/download${ticket ? `?ticket=${encodeURIComponent(ticket)}` : ''}`;

  return (
    <main className="grid h-dvh place-items-center overflow-y-auto p-4">
      <ThemeToggle className="fixed right-4 top-4 z-10" />
      <div className="animate-rise w-full max-w-md">
        <div className="mb-6 flex justify-center"><Logo /></div>
        <div className="glass-strong relative rounded-3xl p-8 text-center shadow-2xl shadow-slate-400/30">
          {gone ? <><p className="text-5xl">🫥</p><h1 className="mt-4 text-xl font-extrabold">This link is gone</h1><p className="mt-1 text-sm text-white/50">It expired, hit its download limit, or was revoked.</p></>
            : !meta ? <Spinner size={28} />
            : <>
              <NodeIcon kind="file" category={meta.category} size={84} className="mx-auto" />
              <h1 className="mt-5 break-words text-xl font-extrabold">{meta.name}</h1>
              <p className="mt-1 text-sm text-white/50">{bytes(meta.size)}{meta.expiresAt && ` · expires ${new Date(meta.expiresAt).toLocaleString()}`}</p>
              {meta.needsPassword && !ticket && (
                <form onSubmit={unlock} className="mt-6 space-y-3 text-left">
                  <label className="label flex items-center gap-1.5"><Lock size={12} />Password required</label>
                  <input className="input" type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus required />
                  {err && <p className="text-sm text-rose-600" role="alert">{err}</p>}
                  <button className="btn btn-primary h-11 w-full">Unlock</button>
                </form>
              )}
              {ready && <a href={href} className="btn btn-primary mt-6 h-12 w-full text-base"><Download size={18} />Download</a>}
              <p className="mt-6 flex items-center justify-center gap-1.5 text-xs text-white/35"><ShieldCheck size={13} />Encrypted at rest · private network only</p>
            </>}
        </div>
      </div>
    </main>
  );
}
