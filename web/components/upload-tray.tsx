'use client';
import { useEffect, useState } from 'react';
import { Ban, AlertTriangle, CheckCircle2, ChevronDown, Pause, Play, RotateCw, X, Zap } from 'lucide-react';
import clsx from 'clsx';
import { uploader, useUploads, type UpItem } from '@/lib/uploader';
import { bytes, eta } from '@/lib/format';
import { Progress } from './ui';
import { NodeIcon } from './file-icon';
import { classifyName } from '@/lib/classify';
import type { Source } from '@/lib/handles';
import { clearSources } from '@/lib/handles';

/** Renders a bounded snapshot (≤ ~60 rows) no matter how many thousands of files are queued. */
export function UploadTray() {
  const s = useUploads();
  const [open, setOpen] = useState(true);
  const [pending, setPending] = useState<Source[]>([]);
  const [confirmCancel, setConfirmCancel] = useState(false);
  useEffect(() => { let on = true; void uploader.loadSources().then((w) => { if (on) setPending(w); }); return () => { on = false; }; }, []);
  if (!s.total && pending.length) {
    return (
      <div className="glass-strong animate-rise fixed bottom-24 right-3 z-40 w-[min(26rem,calc(100vw-1.5rem))] rounded-3xl p-4 shadow-2xl shadow-slate-400/30 lg:bottom-4 lg:right-4">
        <p className="flex items-center gap-2 text-sm font-bold"><Zap size={16} className="text-cyan-600" />Unfinished upload found</p>
        <p className="mt-1 text-xs text-white/55">The page was reloaded mid-upload. One click lets the browser read those files again; finished files are skipped and the rest continue.</p>
        <div className="mt-3 flex gap-2">
          <button className="btn btn-primary btn-sm" onClick={async () => { if (await uploader.resumeSources(pending)) setPending([]); }}>Resume upload</button>
          <button className="btn btn-sm" onClick={() => { void clearSources(); setPending([]); uploader.dismissInterrupted(); }}>Discard</button>
        </div>
      </div>
    );
  }
  if (!s.total && s.interrupted) {
    return (
      <div className="glass-strong animate-rise fixed bottom-24 right-3 z-40 w-[min(26rem,calc(100vw-1.5rem))] rounded-3xl p-4 shadow-2xl shadow-slate-400/30 lg:bottom-4 lg:right-4">
        <p className="flex items-center gap-2 text-sm font-bold"><AlertTriangle size={16} className="text-amber-600" />Upload was interrupted</p>
        <p className="mt-1 text-xs text-white/55">The page was reloaded while {s.interrupted.remaining.toLocaleString()} of {s.interrupted.total.toLocaleString()} files were still uploading. Pick the same folder again and it continues from where it stopped. Finished files are detected on the server and skipped without re-sending, and half-sent big files carry on.</p>
        <div className="mt-3 flex gap-2">
          <button className="btn btn-primary btn-sm" onClick={() => window.dispatchEvent(new CustomEvent('objectbox:resume-pick', { detail: { parentId: s.interrupted?.parentId ?? null } }))}>Continue upload</button>
          <button className="btn btn-sm" onClick={() => uploader.dismissInterrupted()}>Dismiss</button>
        </div>
      </div>
    );
  }
  if (!s.total) return null;

  const remaining = s.total - s.done - s.failed;
  const left = Math.max(0, s.totalBytes - s.uploadedBytes);
  const heldOnly = s.live === false && s.paused > 0;

  return (
    <div className="glass-strong animate-rise fixed bottom-24 right-3 z-40 w-[min(26rem,calc(100vw-1.5rem))] overflow-hidden rounded-3xl shadow-2xl shadow-slate-400/30 lg:bottom-4 lg:right-4">
      <div className="flex items-center gap-3 px-4 py-3">
        <div className="grad-bg grid size-9 place-items-center rounded-xl"><Zap size={17} className="text-snow" /></div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold">
            {remaining > 0 ? `Uploading ${remaining.toLocaleString()} file${remaining > 1 ? 's' : ''}` : s.failed ? `${s.failed.toLocaleString()} failed` : 'All done. Smooth.'}
          </p>
          <p className="truncate text-xs text-white/50">
            {s.done.toLocaleString()}/{s.total.toLocaleString()} · {bytes(s.uploadedBytes)} of {bytes(s.totalBytes)}
            {s.speed > 0 && <> · <b className="text-white/80">{bytes(s.speed)}/s</b> · {eta(left / s.speed)}</>}
          </p>
        </div>
        {(remaining > 0 || s.paused > 0) && (s.paused > 0 || heldOnly
          ? <button className="btn btn-icon btn-sm" onClick={() => uploader.resumeAll()} title="Resume all"><Play size={14} /></button>
          : <button className="btn btn-icon btn-sm" onClick={() => uploader.pauseAll()} title="Pause all"><Pause size={14} /></button>)}
        {(remaining > 0 || s.paused > 0 || s.failed > 0) && <button className="btn btn-icon btn-sm" onClick={() => setConfirmCancel(true)} title="Cancel all uploads" aria-label="Cancel all uploads"><Ban size={15} /></button>}
        <button className="btn btn-icon btn-sm" onClick={() => setOpen(!open)} aria-label="Toggle"><ChevronDown size={15} className={clsx('transition', !open && 'rotate-180')} /></button>
        {remaining === 0 && <button className="btn btn-icon btn-sm" onClick={() => uploader.clearFinished()} aria-label="Dismiss"><X size={15} /></button>}
      </div>
      {confirmCancel && (
        <div className="mx-4 mb-2 rounded-2xl bg-rose-500/10 p-3" role="alertdialog" aria-label="Cancel all uploads?">
          <p className="text-sm font-bold">Cancel all {(s.total - s.done).toLocaleString()} unfinished uploads?</p>
          <p className="mt-0.5 text-xs text-white/55">Files already uploaded stay. Everything else is dropped and half-sent data is deleted.</p>
          <div className="mt-2.5 flex gap-2">
            <button className="btn btn-danger btn-sm" onClick={() => { setConfirmCancel(false); void uploader.cancelAll(); }}>Yes, cancel all</button>
            <button className="btn btn-sm" onClick={() => setConfirmCancel(false)}>Keep uploading</button>
          </div>
        </div>
      )}
      <Progress value={s.totalBytes ? s.uploadedBytes / s.totalBytes : s.total ? s.done / s.total : 0} className="mx-4 mb-1 !h-1" />
      {open && (
        <ul className="max-h-72 divide-y divide-white/5 overflow-y-auto pb-1">
          {s.failed > 0 && (
            <li className="flex items-center justify-between gap-2 bg-rose-500/5 px-4 py-2 text-xs">
              <span className="flex items-center gap-1.5 font-semibold text-rose-600"><AlertTriangle size={14} />{s.failed.toLocaleString()} failed</span>
              <button className="btn btn-sm" onClick={() => uploader.retryFailed()}><RotateCw size={12} />Retry all</button>
            </li>
          )}
          {s.active.map((it) => <Row key={it.id} it={it} />)}
          {s.waiting > 0 && <li className="px-4 py-2.5 text-xs text-white/50">+ {s.waiting.toLocaleString()} waiting in line…</li>}
          {s.errors.map((it) => <Row key={it.id} it={it} />)}
          {s.failed > s.errors.length && <li className="px-4 py-2 text-xs text-white/45">…and {(s.failed - s.errors.length).toLocaleString()} more failed</li>}
          {s.recent.map((it) => <Row key={it.id} it={it} />)}
        </ul>
      )}
    </div>
  );
}

function Row({ it }: { it: UpItem }) {
  const pct = it.size ? it.uploaded / it.size : it.status === 'done' ? 1 : 0;
  const c = classifyName(it.name);
  return (
    <li className="flex items-center gap-3 px-4 py-2.5">
      <NodeIcon kind="file" category={c} size={32} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] font-medium" title={[...it.relDir, it.name].join('/')}>{it.relDir.length > 0 && <span className="text-white/40">{it.relDir.join('/')}/</span>}{it.name}</p>
        {it.status === 'uploading' || it.status === 'paused' ? <Progress value={pct} className="mt-1.5" /> : null}
        <p className={clsx('mt-0.5 text-[11px]', it.status === 'error' ? 'text-rose-600' : 'text-white/45')}>
          {it.status === 'queued' && 'Waiting in line…'}
          {it.status === 'preparing' && 'Getting ready…'}
          {it.status === 'uploading' && <>{bytes(it.uploaded)} / {bytes(it.size)}{it.speed > 0 && it.size > 8 * 1024 * 1024 && <> · {bytes(it.speed)}/s</>}{it.resumed && ' · resumed'}</>}
          {it.status === 'paused' && `Paused at ${Math.round(pct * 100)}%`}
          {it.status === 'finalizing' && 'Sealing & encrypting…'}
          {it.status === 'done' && bytes(it.size)}
          {it.status === 'error' && it.error}
          {it.status === 'canceled' && 'Canceled'}
        </p>
      </div>
      <div className="flex items-center gap-1">
        {it.status === 'done' && <CheckCircle2 size={18} className="text-emerald-600" />}
        {it.status === 'error' && <button className="btn btn-icon btn-sm" onClick={() => uploader.resume(it.id)} title="Retry"><RotateCw size={13} /></button>}
        {it.status === 'paused' && <button className="btn btn-icon btn-sm" onClick={() => uploader.resume(it.id)} title="Resume"><Play size={13} /></button>}
        {['uploading', 'preparing'].includes(it.status) && <button className="btn btn-icon btn-sm" onClick={() => uploader.pause(it.id)} title="Pause"><Pause size={13} /></button>}
        {['uploading', 'preparing', 'paused', 'error'].includes(it.status) && <button className="btn btn-icon btn-sm" onClick={() => uploader.cancel(it.id)} title="Cancel"><X size={13} /></button>}
      </div>
    </li>
  );
}
