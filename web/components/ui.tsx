'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import clsx from 'clsx';

export function Modal({ title, onClose, children, wide, footer }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean; footer?: ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0 bg-slate-900/30 backdrop-blur-sm" onClick={onClose} />
      <div className={clsx('glass-strong animate-pop relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-[2rem] pb-[env(safe-area-inset-bottom)] shadow-2xl shadow-slate-400/30 sm:max-h-[88vh] sm:rounded-3xl sm:pb-0', wide ? 'sm:max-w-2xl' : 'sm:max-w-md')}>
        <div className="mx-auto mt-2.5 h-1 w-10 rounded-full bg-white/20 sm:hidden" />
        <div className="flex items-center justify-between px-6 pb-2 pt-4 sm:pt-5">
          <h2 className="text-lg font-bold tracking-tight">{title}</h2>
          <button className="btn btn-icon btn-sm" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>
        <div className="overflow-y-auto px-6 pb-5 pt-2">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-line px-6 py-4">{footer}</div>}
      </div>
    </div>
  );
}

export function PromptModal({ title, label, initial = '', confirm = 'Save', onSubmit, onClose }: { title: string; label: string; initial?: string; confirm?: string; onSubmit: (v: string) => Promise<void> | void; onClose: () => void }) {
  const [v, setV] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    ref.current?.focus();
    const dot = initial.lastIndexOf('.');
    ref.current?.setSelectionRange(0, dot > 0 ? dot : initial.length);
  }, [initial]);
  const go = async () => {
    setBusy(true); setErr('');
    try { await onSubmit(v.trim()); onClose(); } catch (e) { setErr(e instanceof Error ? e.message : 'Failed'); setBusy(false); }
  };
  return (
    <Modal title={title} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy || !v.trim()} onClick={go}>{confirm}</button></>}>
      <label className="label">{label}</label>
      <input ref={ref} className="input" value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && v.trim() && go()} />
      {err && <p className="mt-2 text-sm text-rose-600">{err}</p>}
    </Modal>
  );
}

export function ConfirmModal({ title, body, confirm, danger, onConfirm, onClose }: { title: string; body: string; confirm: string; danger?: boolean; onConfirm: () => Promise<void> | void; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={title} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button>
      <button className={clsx('btn', danger ? 'btn-danger' : 'btn-primary')} disabled={busy} onClick={async () => { setBusy(true); try { await onConfirm(); } finally { onClose(); } }}>{confirm}</button></>}>
      <p className="text-sm leading-relaxed text-white/70">{body}</p>
    </Modal>
  );
}

export function Spinner({ size = 18 }: { size?: number }) {
  return <span style={{ width: size, height: size }} className="inline-block animate-spin rounded-full border-2 border-white/15 border-t-cyan-400" />;
}

export function Progress({ value, className }: { value: number; className?: string }) {
  return (
    <div className={clsx('h-1.5 overflow-hidden rounded-full bg-white/10', className)}>
      <div className="grad-bg h-full rounded-full transition-[width] duration-300" style={{ width: `${Math.min(100, Math.max(0, value * 100))}%` }} />
    </div>
  );
}
