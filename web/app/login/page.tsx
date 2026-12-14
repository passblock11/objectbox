'use client';
import { useEffect, useState } from 'react';
import { KeyRound, Lock, ShieldCheck, User as UserIcon } from 'lucide-react';
import { api } from '@/lib/api';
import { Logo } from '@/components/logo';
import { Spinner } from '@/components/ui';
import { ThemeToggle } from '@/components/theme-toggle';

const QUIPS = ['Your files. Your server. Your rules.', 'Self-hosted storage, encrypted at rest.', 'Zero clouds were harmed in the making of this drive.'];

export default function LoginPage() {
  const [setup, setSetup] = useState<boolean | null>(null);
  const [needTotp, setNeedTotp] = useState(false);
  const [f, setF] = useState({ username: '', password: '', code: '', setupToken: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [quip, setQuip] = useState(QUIPS[0]);
  useEffect(() => { setQuip(QUIPS[Math.floor(Math.random() * QUIPS.length)]!); }, []);

  useEffect(() => {
    api<{ setupRequired: boolean }>('/auth/status').then((s) => setSetup(s.setupRequired)).catch(() => setSetup(false));
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr('');
    try {
      const r = await api<{ needTotp?: boolean }>(setup ? '/auth/setup' : '/auth/login', {
        body: setup ? { setupToken: f.setupToken, username: f.username, password: f.password } : { username: f.username, password: f.password, code: needTotp ? f.code : undefined },
      });
      if (r.needTotp) { setNeedTotp(true); setBusy(false); return; }
      location.href = '/drive';
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Something broke');
      setBusy(false);
    }
  };
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  return (
    <main className="grid h-dvh place-items-center overflow-y-auto p-4">
      <ThemeToggle className="fixed right-4 top-4 z-10" />
      <div className="animate-rise w-full max-w-[26rem]">
        <div className="mb-8 flex flex-col items-center text-center">
          <Logo size={56} text={false} />
          <h1 className="mt-5 text-4xl font-black tracking-tight"><span className="grad-text">ObjectBox</span></h1>
          <p className="mt-2 text-sm text-white/50">{quip}</p>
        </div>

        <form onSubmit={submit} className="glass-strong relative space-y-4 rounded-3xl p-7 shadow-2xl shadow-slate-400/30">
          {setup === null ? <div className="grid place-items-center py-10"><Spinner size={26} /></div> : <>
            <h2 className="text-lg font-bold">{setup ? 'Create the admin account' : needTotp ? 'Two-factor check' : 'Welcome back'}</h2>
            {setup && <p className="-mt-2 text-sm text-white/50">First run. Create the admin account with the setup token from your <span className="kbd">.env</span>.</p>}

            {!needTotp && <>
              {setup && <Field icon={<KeyRound size={16} />} label="Setup token" type="password" value={f.setupToken} onChange={set('setupToken')} autoComplete="off" />}
              <Field icon={<UserIcon size={16} />} label="Username" value={f.username} onChange={set('username')} autoComplete="username" autoFocus />
              <Field icon={<Lock size={16} />} label={setup ? 'Password (12+ characters)' : 'Password'} type="password" value={f.password} onChange={set('password')} autoComplete={setup ? 'new-password' : 'current-password'} />
            </>}
            {needTotp && <Field icon={<ShieldCheck size={16} />} label="6-digit code" value={f.code} onChange={set('code')} inputMode="numeric" maxLength={6} autoFocus autoComplete="one-time-code" />}

            {err && <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-200" role="alert">{err}</p>}
            <button className="btn btn-primary h-11 w-full" disabled={busy}>{busy ? <Spinner /> : setup ? 'Create admin & enter' : needTotp ? 'Verify' : 'Unlock'}</button>
          </>}
        </form>
        <p className="mt-6 text-center text-xs text-white/30">Self-hosted · encrypted at rest · open source</p>
      </div>
    </main>
  );
}

function Field({ icon, label, ...p }: { icon: React.ReactNode; label: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div>
      <label className="label">{label}</label>
      <div className="relative">
        <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-white/35">{icon}</span>
        <input {...p} className="input !pl-10" required />
      </div>
    </div>
  );
}
