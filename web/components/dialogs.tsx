'use client';
import { useCallback, useEffect, useState } from 'react';
import { ChevronRight, Copy, FolderInput, Link2, Lock, Trash2 } from 'lucide-react';
import { api, type Crumb, type Node } from '@/lib/api';
import { ago, bytes } from '@/lib/format';
import { useToast } from '@/lib/ctx';
import { Modal, Spinner } from './ui';
import { NodeIcon } from './file-icon';

/* ───────── move picker ───────── */
export function MoveModal({ ids, onDone, onClose }: { ids: string[]; onDone: () => void; onClose: () => void }) {
  const toast = useToast();
  const [folder, setFolder] = useState<string | null>(null);
  const [items, setItems] = useState<Node[] | null>(null);
  const [path, setPath] = useState<Crumb[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setItems(null);
    api<{ items: Node[]; path: Crumb[] }>(`/list?view=files&foldersOnly=1${folder ? `&parent=${folder}` : ''}`).then((r) => { setItems(r.items.filter((i) => !ids.includes(i.id))); setPath(r.path); });
  }, [folder, ids]);

  const go = async () => {
    setBusy(true);
    try { await api('/nodes/move', { body: { ids, parentId: folder } }); toast('ok', 'Moved'); onDone(); onClose(); }
    catch (e) { toast('err', e instanceof Error ? e.message : 'Move failed'); setBusy(false); }
  };

  return (
    <Modal title={`Move ${ids.length} item${ids.length > 1 ? 's' : ''}`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy} onClick={go}><FolderInput size={16} /> Move here</button></>}>
      <div className="mb-3 flex flex-wrap items-center gap-1 text-sm">
        <button className="rounded-lg px-2 py-1 font-semibold hover:bg-white/10" onClick={() => setFolder(null)}>My Files</button>
        {path.map((c) => <span key={c.id} className="flex items-center gap-1"><ChevronRight size={14} className="text-white/30" /><button className="rounded-lg px-2 py-1 hover:bg-white/10" onClick={() => setFolder(c.id)}>{c.name}</button></span>)}
      </div>
      <div className="h-64 overflow-y-auto rounded-2xl border border-line bg-sky-100/60 p-1.5">
        {!items ? <div className="grid h-full place-items-center"><Spinner /></div>
          : items.length === 0 ? <p className="grid h-full place-items-center text-sm text-white/40">No subfolders here</p>
          : items.map((f) => (
            <button key={f.id} className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm hover:bg-white/10" onClick={() => setFolder(f.id)}>
              <NodeIcon kind="folder" size={28} /><span className="truncate">{f.name}</span><ChevronRight size={14} className="ml-auto text-white/30" />
            </button>
          ))}
      </div>
    </Modal>
  );
}

/* ───────── share links ───────── */
interface ShareRow { id: string; token: string; expiresAt: number | null; maxDownloads: number | null; downloads: number; hasPassword: number; nodeId: string; name: string; createdAt: number }

export function ShareModal({ node, onClose, onChange }: { node: Node; onClose: () => void; onChange: () => void }) {
  const toast = useToast();
  const [links, setLinks] = useState<ShareRow[] | null>(null);
  const [pw, setPw] = useState('');
  const [exp, setExp] = useState('0');
  const [max, setMax] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => { api<{ shares: ShareRow[] }>('/shares').then((r) => setLinks(r.shares.filter((s) => s.nodeId === node.id))); }, [node.id]);
  useEffect(load, [load]);

  const url = (t: string) => `${location.origin}/s/${t}`;
  const copy = async (t: string) => {
    try { await navigator.clipboard.writeText(url(t)); toast('ok', 'Link copied'); }
    catch { window.prompt('Copy link:', url(t)); }
  };
  const create = async () => {
    setBusy(true);
    try {
      const { token } = await api<{ token: string }>('/shares', { body: { nodeId: node.id, password: pw || undefined, expiresInHours: Number(exp) || undefined, maxDownloads: Number(max) || undefined } });
      setPw(''); setMax(''); load(); onChange(); await copy(token);
    } catch (e) { toast('err', e instanceof Error ? e.message : 'Failed'); }
    setBusy(false);
  };
  const revoke = async (id: string) => { await api(`/shares/${id}`, { method: 'DELETE' }); load(); onChange(); };

  return (
    <Modal title="Share link" onClose={onClose} wide>
      <div className="mb-4 flex items-center gap-3 rounded-2xl border border-line bg-white/[0.03] p-3">
        <NodeIcon kind="file" category={node.category} size={38} />
        <div className="min-w-0"><p className="truncate font-semibold">{node.name}</p><p className="text-xs text-white/45">{bytes(node.size)}</p></div>
      </div>
      <p className="mb-3 text-xs text-white/45">Links only work from allowed IP addresses — everyone else still hits the wall.</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <div><label className="label">Password</label><input className="input" type="password" placeholder="optional" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" /></div>
        <div><label className="label">Expires</label>
          <select className="input" value={exp} onChange={(e) => setExp(e.target.value)}>
            <option value="0">Never</option><option value="1">1 hour</option><option value="24">1 day</option><option value="168">7 days</option><option value="720">30 days</option>
          </select></div>
        <div><label className="label">Max downloads</label><input className="input" inputMode="numeric" placeholder="unlimited" value={max} onChange={(e) => setMax(e.target.value.replace(/\D/g, ''))} /></div>
      </div>
      <button className="btn btn-primary mt-4 w-full" disabled={busy} onClick={create}><Link2 size={16} /> Create & copy link</button>

      <h3 className="label mt-6">Active links</h3>
      {!links ? <Spinner /> : links.length === 0 ? <p className="text-sm text-white/40">None yet.</p> : (
        <ul className="space-y-2">
          {links.map((l) => (
            <li key={l.id} className="flex items-center gap-3 rounded-2xl border border-line bg-white/[0.03] px-3 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="truncate font-mono text-xs text-white/70">/s/{l.token}</p>
                <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-white/40">
                  {l.hasPassword ? <span className="flex items-center gap-1 text-amber-600"><Lock size={10} />password</span> : null}
                  <span>{l.downloads}{l.maxDownloads ? `/${l.maxDownloads}` : ''} downloads</span>
                  <span>{l.expiresAt ? `expires ${ago(l.expiresAt).replace(' ago', '')}` : 'no expiry'}</span>
                </p>
              </div>
              <button className="btn btn-icon btn-sm" onClick={() => copy(l.token)} aria-label="Copy"><Copy size={14} /></button>
              <button className="btn btn-icon btn-sm btn-danger" onClick={() => revoke(l.id)} aria-label="Revoke"><Trash2 size={14} /></button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
