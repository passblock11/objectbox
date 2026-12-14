'use client';
import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, Share2, X } from 'lucide-react';
import { contentUrl, type Node } from '@/lib/api';
import { bytes, dt } from '@/lib/format';
import { NodeIcon } from './file-icon';
import { Spinner } from './ui';
import { heicToJpeg, isHeicName } from '@/lib/heic';

export const canPreview = (n: Node) => n.kind === 'file' && (['images', 'videos', 'audio'].includes(n.category ?? '') || n.mime === 'application/pdf' || (n.mime === 'text/plain' && n.size < 2 * 1024 * 1024));

export function Preview({ files, index, onIndex, onClose, onShare, onDownload }: {
  files: Node[]; index: number; onIndex: (i: number) => void; onClose: () => void; onShare: (n: Node) => void; onDownload: (n: Node) => void;
}) {
  const n = files[index];
  const [text, setText] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [converted, setConverted] = useState<string | null>(null); // object URL of a browser-friendly copy (HEIC → JPEG)
  const heic = !!n && n.category === 'images' && isHeicName(n.name, n.mime);

  useEffect(() => {
    setConverted(null);
    if (!n || !heic) return;
    let dead = false, made: string | null = null;
    const ac = new AbortController();
    (async () => {
      try {
        const r = await fetch(contentUrl(n.id), { signal: ac.signal, credentials: 'same-origin' });
        if (!r.ok) throw new Error('fetch');
        const jpg = await heicToJpeg(await r.blob(), 0.9);
        if (dead) return;
        made = URL.createObjectURL(jpg); setConverted(made);
      } catch { if (!dead) setFailed(true); }
    })();
    return () => { dead = true; ac.abort(); if (made) URL.revokeObjectURL(made); };
  }, [n?.id, heic]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight' && index < files.length - 1) onIndex(index + 1);
      if (e.key === 'ArrowLeft' && index > 0) onIndex(index - 1);
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [index, files.length, onClose, onIndex]);

  useEffect(() => {
    setText(null); setFailed(false);
    if (n?.mime !== 'text/plain') return;
    const ac = new AbortController();
    fetch(contentUrl(n.id), { signal: ac.signal, credentials: 'same-origin' }).then((r) => r.text()).then(setText).catch(() => {});
    return () => ac.abort();
  }, [n?.id, n?.mime]);

  if (!n) return null;
  const url = contentUrl(n.id);
  return (
    <div className="on-dark fixed inset-0 z-[70] flex flex-col bg-slate-950/90 backdrop-blur-xl animate-pop" role="dialog" aria-modal="true" aria-label={`Preview ${n.name}`}>
      <div className="flex items-center gap-3 px-4 py-3">
        <NodeIcon kind="file" category={n.category} size={34} />
        <div className="min-w-0 flex-1"><p className="truncate font-semibold">{n.name}</p><p className="text-xs text-white/50">{bytes(n.size)} · {dt(n.updatedAt)} · {index + 1} of {files.length}</p></div>
        <button className="btn btn-sm" onClick={() => onShare(n)}><Share2 size={14} /><span className="hidden sm:inline">Share</span></button>
        <button className="btn btn-sm" onClick={() => onDownload(n)}><Download size={14} /><span className="hidden sm:inline">Download</span></button>
        <button className="btn btn-icon btn-sm" onClick={onClose} aria-label="Close"><X size={16} /></button>
      </div>
      <div className="relative grid min-h-0 flex-1 place-items-center p-4" onClick={(e) => e.target === e.currentTarget && onClose()}>
        {index > 0 && <button className="btn btn-icon absolute left-4 z-10 !size-12 !rounded-full" onClick={() => onIndex(index - 1)} aria-label="Previous"><ChevronLeft /></button>}
        {index < files.length - 1 && <button className="btn btn-icon absolute right-4 z-10 !size-12 !rounded-full" onClick={() => onIndex(index + 1)} aria-label="Next"><ChevronRight /></button>}
        {heic && !failed && !converted && <div className="grid place-items-center gap-3 text-center"><Spinner /><p className="text-sm text-white/60">Converting HEIC photo for preview…</p></div>}
        {n.category === 'images' && !failed && (!heic || converted) && <img key={n.id} src={converted ?? url} alt={n.name} className="max-h-full max-w-full rounded-xl object-contain shadow-2xl" onError={() => setFailed(true)} />}
        {n.category === 'videos' && !failed && <video key={n.id} src={url} controls autoPlay className="max-h-full max-w-full rounded-xl bg-black shadow-2xl" onError={() => setFailed(true)} />}
        {n.category === 'audio' && !failed && <div className="glass-strong w-full max-w-lg rounded-3xl p-8 text-center"><NodeIcon kind="file" category="audio" size={88} className="mx-auto mb-6" /><p className="mb-5 truncate font-bold">{n.name}</p><audio key={n.id} src={url} controls autoPlay className="w-full" onError={() => setFailed(true)} /></div>}
        {n.mime === 'application/pdf' && <iframe key={n.id} src={url} title={n.name} className="h-full w-full max-w-5xl rounded-xl bg-white" />}
        {n.mime === 'text/plain' && n.category !== 'images' && (
          <pre className="glass-strong h-full w-full max-w-4xl overflow-auto rounded-2xl p-5 font-mono text-[13px] leading-relaxed text-white/85">{text ?? <Spinner />}</pre>
        )}
        {(failed || !canPreview(n)) && (
          <div className="text-center"><NodeIcon kind="file" category={n.category} size={96} className="mx-auto mb-5" /><p className="text-lg font-bold">No preview for this one</p><p className="mb-5 mt-1 text-sm text-white/50">Your browser can't show it — but it can definitely download it.</p><button className="btn btn-primary" onClick={() => onDownload(n)}><Download size={16} />Download</button></div>
        )}
      </div>
    </div>
  );
}
