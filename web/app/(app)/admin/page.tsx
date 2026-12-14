'use client';
import { useCallback, useEffect, useState } from 'react';
import { Activity, HardDrive, Lock, ShieldCheck, Unlock, UserPlus, Users } from 'lucide-react';
import clsx from 'clsx';
import { api } from '@/lib/api';
import { useAuth, useToast } from '@/lib/ctx';
import { ago, bytes, dt } from '@/lib/format';
import { ConfirmModal, Modal, Progress, Spinner } from '@/components/ui';
import { useRouter } from 'next/navigation';

interface U { id: string; username: string; role: 'admin' | 'user'; quotaBytes: number; used: number; disabled: boolean; totpEnabled: boolean; locked: boolean; createdAt: number }
interface Sys { diskTotal: number; diskFree: number; users: number; files: number; bytes: number; pendingUploads: number; allowedIps: string[] }
interface Entry { id: number; ts: number; username: string | null; action: string; detail: string; ip: string }

export default function Admin() {
  const { user } = useAuth();
  const router = useRouter();
  const toast = useToast();
  const [users, setUsers] = useState<U[] | null>(null);
  const [sys, setSys] = useState<Sys | null>(null);
  const [log, setLog] = useState<Entry[]>([]);
  const [add, setAdd] = useState(false);
  const [del, setDel] = useState<U | null>(null);
  const [pwFor, setPwFor] = useState<U | null>(null);
  const [form, setForm] = useState({ username: '', password: '', role: 'user', quotaGb: '0' });

  const load = useCallback(() => {
    api<{ users: U[] }>('/admin/users').then((r) => setUsers(r.users));
    api<Sys>('/admin/system').then(setSys);
    api<{ entries: Entry[] }>('/admin/audit?limit=80').then((r) => setLog(r.entries));
  }, []);
  useEffect(() => { if (user.role !== 'admin') router.replace('/drive'); else load(); }, [user.role, router, load]);

  const patch = async (id: string, body: object, ok: string) => { try { await api(`/admin/users/${id}`, { method: 'PATCH', body }); toast('ok', ok); load(); } catch (e) { toast('err', e instanceof Error ? e.message : 'Failed'); } };
  if (user.role !== 'admin') return null;

  const stat = (icon: React.ReactNode, label: string, value: string, sub?: string) => (
    <div className="glass spot relative animate-rise rounded-3xl p-5"><div className="mb-3 text-cyan-600">{icon}</div><p className="text-2xl font-black tracking-tight">{value}</p><p className="text-xs text-white/45">{label}{sub && <> · {sub}</>}</p></div>
  );

  return (
    <div className="mx-auto max-w-6xl space-y-5 pt-2">
      <h1 className="text-3xl font-black tracking-tight"><span className="grad-text">Admin</span></h1>

      {sys && <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {stat(<HardDrive size={20} />, 'Disk free', bytes(sys.diskFree), `of ${bytes(sys.diskTotal)}`)}
        {stat(<Activity size={20} />, 'Stored (plaintext)', bytes(sys.bytes), `${sys.files} files`)}
        {stat(<Users size={20} />, 'Users', String(sys.users))}
        {stat(<ShieldCheck size={20} />, 'Allowed networks', String(sys.allowedIps.length), sys.allowedIps.slice(0, 2).join(', '))}
      </div>}
      {sys && <div className="glass rounded-3xl p-5"><div className="mb-2 flex justify-between text-xs text-white/50"><span>Disk usage</span><span>{Math.round((1 - sys.diskFree / sys.diskTotal) * 100)}%</span></div><Progress value={1 - sys.diskFree / sys.diskTotal} /></div>}

      <section className="glass rounded-3xl p-6">
        <div className="mb-4 flex items-center justify-between"><h2 className="text-lg font-extrabold">Users</h2><button className="btn btn-primary btn-sm" onClick={() => setAdd(true)}><UserPlus size={14} />Add user</button></div>
        {!users ? <Spinner /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-[11px] uppercase tracking-wider text-white/35"><tr><th className="pb-2 font-bold">User</th><th className="pb-2 font-bold">Usage</th><th className="pb-2 font-bold">Status</th><th className="pb-2 text-right font-bold">Actions</th></tr></thead>
              <tbody className="divide-y divide-white/5">
                {users.map((u) => (
                  <tr key={u.id} className={clsx(u.disabled && 'opacity-50')}>
                    <td className="py-3 pr-4"><p className="font-semibold">{u.username}</p><p className="text-[11px] text-white/40">{u.role}{u.totpEnabled ? ' · 2FA' : ''} · since {new Date(u.createdAt).toLocaleDateString()}</p></td>
                    <td className="py-3 pr-4"><p className="text-xs">{bytes(u.used)} {u.quotaBytes ? `/ ${bytes(u.quotaBytes)}` : ''}</p>{u.quotaBytes > 0 && <Progress value={u.used / u.quotaBytes} className="mt-1 w-32" />}</td>
                    <td className="py-3 pr-4 text-xs">{u.disabled ? 'Disabled' : u.locked ? <span className="text-amber-600">Locked</span> : <span className="text-emerald-600">Active</span>}</td>
                    <td className="py-3"><div className="flex flex-wrap justify-end gap-1.5">
                      {u.locked && <button className="btn btn-sm" onClick={() => patch(u.id, { unlock: true }, 'Unlocked')}><Unlock size={13} />Unlock</button>}
                      <button className="btn btn-sm" onClick={() => setPwFor(u)}>Reset pw</button>
                      {u.totpEnabled && <button className="btn btn-sm" onClick={() => patch(u.id, { resetTotp: true }, '2FA reset')}>Reset 2FA</button>}
                      <button className="btn btn-sm" onClick={() => { const g = window.prompt('Quota in GB (0 = unlimited)', String(Math.round(u.quotaBytes / 1024 ** 3))); if (g !== null && !isNaN(Number(g))) void patch(u.id, { quotaGb: Number(g) }, 'Quota updated'); }}>Quota</button>
                      {u.id !== user.id && <>
                        <button className="btn btn-sm" onClick={() => patch(u.id, { disabled: !u.disabled }, u.disabled ? 'Enabled' : 'Disabled')}><Lock size={13} />{u.disabled ? 'Enable' : 'Disable'}</button>
                        <button className="btn btn-sm btn-danger" onClick={() => setDel(u)}>Delete</button>
                      </>}
                    </div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="glass rounded-3xl p-6">
        <h2 className="mb-4 text-lg font-extrabold">Audit log</h2>
        <div className="max-h-96 overflow-y-auto">
          <table className="w-full text-left text-xs">
            <tbody className="divide-y divide-white/5">
              {log.map((e) => (
                <tr key={e.id}><td className="whitespace-nowrap py-2 pr-3 text-white/40" title={dt(e.ts)}>{ago(e.ts)}</td><td className="py-2 pr-3 font-semibold">{e.username ?? '—'}</td>
                  <td className={clsx('py-2 pr-3 font-mono', e.action.includes('fail') && 'text-rose-600')}>{e.action}</td><td className="max-w-[16rem] truncate py-2 pr-3 text-white/55">{e.detail}</td><td className="py-2 font-mono text-white/35">{e.ip}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {add && (
        <Modal title="Add user" onClose={() => setAdd(false)} footer={<><button className="btn" onClick={() => setAdd(false)}>Cancel</button>
          <button className="btn btn-primary" onClick={async () => { try { await api('/admin/users', { body: { ...form, quotaGb: Number(form.quotaGb) || 0 } }); toast('ok', 'User created'); setAdd(false); setForm({ username: '', password: '', role: 'user', quotaGb: '0' }); load(); } catch (e) { toast('err', e instanceof Error ? e.message : 'Failed'); } }}>Create</button></>}>
          <div className="space-y-3">
            <div><label className="label">Username</label><input className="input" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} /></div>
            <div><label className="label">Password (12+)</label><input className="input" type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} autoComplete="new-password" /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className="label">Role</label><select className="input" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}><option value="user">User</option><option value="admin">Admin</option></select></div>
              <div><label className="label">Quota (GB, 0 = ∞)</label><input className="input" inputMode="numeric" value={form.quotaGb} onChange={(e) => setForm({ ...form, quotaGb: e.target.value })} /></div>
            </div>
          </div>
        </Modal>
      )}
      {pwFor && <PwModal u={pwFor} onClose={() => setPwFor(null)} onSave={(p) => patch(pwFor.id, { password: p }, 'Password reset')} />}
      {del && <ConfirmModal danger title={`Delete ${del.username}?`} body="Their account and ALL their files are erased permanently." confirm="Delete user" onClose={() => setDel(null)} onConfirm={async () => { try { await api(`/admin/users/${del.id}`, { method: 'DELETE' }); toast('ok', 'User deleted'); load(); } catch (e) { toast('err', e instanceof Error ? e.message : 'Failed'); } }} />}
    </div>
  );
}

function PwModal({ u, onClose, onSave }: { u: U; onClose: () => void; onSave: (p: string) => void }) {
  const [p, setP] = useState('');
  return (
    <Modal title={`Reset password · ${u.username}`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={p.length < 12} onClick={() => { onSave(p); onClose(); }}>Reset</button></>}>
      <label className="label">New password (12+ chars)</label><input className="input" type="password" value={p} onChange={(e) => setP(e.target.value)} autoComplete="new-password" />
      <p className="mt-2 text-xs text-white/40">All of their sessions will be signed out.</p>
    </Modal>
  );
}
