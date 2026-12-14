'use client';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Copy, Download, Share2, X } from 'lucide-react';
import clsx from 'clsx';
import { contentUrl, type Node } from '@/lib/api';
import { bytes, dt } from '@/lib/format';
import { NodeIcon } from './file-icon';
import { Spinner } from './ui';
import { heicToJpeg, isHeicName } from '@/lib/heic';

export type PKind = 'image' | 'video' | 'audio' | 'pdf' | 'text' | 'csv' | 'json' | 'markdown' | 'zip' | 'docx' | 'xlsx' | 'pptx' | 'odf' | 'other';

const TEXT_EXT = new Set('txt log md markdown json csv tsv xml html htm css js mjs ts tsx jsx py java kt kts dart c h cc cpp hpp cs go rs rb php swift sh bash zsh bat ps1 sql yml yaml toml ini cfg conf env properties gradle lua r pl vue svelte scss less tex srt vtt gitignore dockerfile makefile lock rtf'.split(' '));
const ZIP_EXT = new Set('zip apk aab xapk apks apkm jar war ipa epub appx msix nupkg whl vsix crx xpi'.split(' '));
const TEXT_CAP = 5 * 1024 * 1024;
const BIN_CAP = 200 * 1024 * 1024;

export function kindOf(n: Node): PKind {
  const name = n.name.toLowerCase();
  const e = name.includes('.') ? name.split('.').pop()! : name;
  const m = (n.mime ?? '').toLowerCase();
  if (n.category === 'images' || m.startsWith('image/')) return 'image';
  if (n.category === 'videos' || m.startsWith('video/')) return 'video';
  if (n.category === 'audio' || m.startsWith('audio/')) return 'audio';
  if (e === 'pdf' || m === 'application/pdf') return 'pdf';
  if (['docx', 'docm', 'dotx'].includes(e)) return 'docx';
  if (['xlsx', 'xlsm'].includes(e)) return 'xlsx';
  if (['pptx', 'pptm'].includes(e)) return 'pptx';
  if (['odt', 'ods', 'odp'].includes(e)) return 'odf';
  if (e === 'csv' || e === 'tsv') return 'csv';
  if (e === 'json' || e === 'geojson' || m === 'application/json') return 'json';
  if (e === 'md' || e === 'markdown') return 'markdown';
  if (TEXT_EXT.has(e) || m.startsWith('text/') || m.includes('xml') || m.includes('javascript')) return 'text';
  if (ZIP_EXT.has(e)) return 'zip';
  return 'other';
}

/** Every file can be opened; types we can't render show an info card with Download. */
export const canPreview = (n: Node) => n.kind === 'file';

function useBytes(n: Node, enabled: boolean, cap: number) {
  const [data, setData] = useState<ArrayBuffer | null>(null);
  const [err, setErr] = useState('');
  const [pct, setPct] = useState(0);
  useEffect(() => {
    setData(null); setErr(''); setPct(0);
    if (!enabled) return;
    if (n.size > cap) { setErr(`Too large to preview here (${bytes(n.size)}).`); return; }
    const ac = new AbortController();
    (async () => {
      try {
        const r = await fetch(contentUrl(n.id), { signal: ac.signal, credentials: 'same-origin' });
        if (!r.ok || !r.body) throw new Error('fetch');
        const total = Number(r.headers.get('content-length')) || n.size;
        const reader = r.body.getReader(); const chunks: Uint8Array[] = []; let got = 0;
        for (;;) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); got += value.length; if (total) setPct(got / total); }
        const out = new Uint8Array(got); let o = 0; for (const c of chunks) { out.set(c, o); o += c.length; }
        setData(out.buffer);
      } catch (e) { if ((e as Error).name !== 'AbortError') setErr('Could not load this file.'); }
    })();
    return () => ac.abort();
  }, [n.id, enabled, cap, n.size]);
  return { data, err, pct };
}

function Loading({ pct }: { pct: number }) {
  return <div className="grid place-items-center gap-3 text-center"><Spinner size={26} />{pct > 0 && pct < 1 && <p className="text-sm text-white/60">{Math.round(pct * 100)}%</p>}</div>;
}

const Panel = ({ children, className }: { children: ReactNode; className?: string }) => <div className={clsx('glass-strong h-full w-full max-w-5xl overflow-auto rounded-2xl', className)}>{children}</div>;

function TextView({ text, copyable = true }: { text: string; copyable?: boolean }) {
  const lines = useMemo(() => text.split('\n'), [text]);
  const shown = lines.length > 20000 ? lines.slice(0, 20000) : lines;
  const [copied, setCopied] = useState(false);
  return (
    <Panel className="relative">
      {copyable && <button className="btn btn-sm absolute right-3 top-3 z-10" onClick={() => navigator.clipboard?.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1200); })}><Copy size={13} />{copied ? 'Copied' : 'Copy'}</button>}
      <pre className="min-w-max p-5 font-mono text-[13px] leading-relaxed text-white/85">
        {shown.map((l, i) => <div key={i} className="flex gap-4"><span className="w-10 shrink-0 select-none text-right text-white/30">{i + 1}</span><span className="whitespace-pre">{l || ' '}</span></div>)}
        {lines.length > shown.length && <div className="mt-3 text-white/45">… {(lines.length - shown.length).toLocaleString()} more lines. Download for the full file.</div>}
      </pre>
    </Panel>
  );
}

export function parseCsv(s: string, sep: string, maxRows = 1500): string[][] {
  const rows: string[][] = []; let row: string[] = []; let cell = ''; let q = false;
  for (let i = 0; i < s.length && rows.length < maxRows; i++) {
    const c = s[i]!;
    if (q) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(cell); cell = ''; rows.push(row); row = []; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

function Table({ rows }: { rows: string[][] }) {
  const cols = rows.reduce((m, r) => Math.max(m, r.length), 0);
  return (
    <Panel>
      <table className="min-w-full border-collapse text-left text-[13px]">
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className={clsx(i === 0 && 'sticky top-0 bg-white/10 font-bold')}>
              <td className="w-10 select-none border border-white/10 px-2 py-1.5 text-right text-white/30">{i + 1}</td>
              {Array.from({ length: cols }, (_, c) => <td key={c} className="max-w-[22rem] truncate border border-white/10 px-3 py-1.5" title={r[c]}>{r[c] ?? ''}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </Panel>
  );
}

function Markdown({ text }: { text: string }) {
  const out: ReactNode[] = []; let code = false; let buf: string[] = [];
  text.split('\n').forEach((raw, i) => {
    if (raw.trimStart().startsWith('```')) { if (code) { out.push(<pre key={i} className="my-3 overflow-auto rounded-xl bg-white/10 p-3 font-mono text-[13px]">{buf.join('\n')}</pre>); buf = []; } code = !code; return; }
    if (code) { buf.push(raw); return; }
    const h = /^(#{1,6})\s+(.*)/.exec(raw);
    if (h) { const lvl = h[1]!.length; out.push(<p key={i} className={clsx('font-extrabold', lvl === 1 ? 'mt-6 text-3xl' : lvl === 2 ? 'mt-5 text-2xl' : 'mt-4 text-lg')}>{h[2]}</p>); return; }
    if (/^\s*([-*+]|\d+\.)\s+/.test(raw)) { out.push(<p key={i} className="ml-4 text-white/80">• {raw.replace(/^\s*([-*+]|\d+\.)\s+/, '')}</p>); return; }
    if (raw.startsWith('>')) { out.push(<p key={i} className="my-1 border-l-4 border-sky-400 pl-3 text-white/65">{raw.replace(/^>\s?/, '')}</p>); return; }
    if (!raw.trim()) { out.push(<div key={i} className="h-3" />); return; }
    out.push(<p key={i} className="leading-relaxed text-white/80">{raw.replace(/[*_`]{1,3}/g, '')}</p>);
  });
  return <Panel className="p-6 sm:p-8">{out}</Panel>;
}

/* ---------- zip & office (parsed in the browser with JSZip, text-level) ---------- */
type JSZipT = import('jszip');
async function openZip(buf: ArrayBuffer): Promise<JSZipT> { const J = (await import('jszip')).default; return J.loadAsync(buf); }
const xmlDoc = async (z: JSZipT, p: string) => { const f = z.file(p); return f ? new DOMParser().parseFromString(await f.async('string'), 'application/xml') : null; };
const byTag = (d: Document | Element, name: string) => Array.from(d.getElementsByTagName(name));
const numSort = (a: string, b: string) => parseInt(/\d+/.exec(a.split('/').pop()!)![0]) - parseInt(/\d+/.exec(b.split('/').pop()!)![0]);

function ZipView({ buf }: { buf: ArrayBuffer }) {
  const [rows, setRows] = useState<{ name: string; size: number }[] | null>(null);
  useEffect(() => { openZip(buf).then((z) => setRows(Object.values(z.files).filter((f) => !f.dir).map((f) => ({ name: f.name, size: (f as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0 })))).catch(() => setRows([])); }, [buf]);
  if (!rows) return <Spinner size={26} />;
  const total = rows.reduce((s, r) => s + r.size, 0);
  return (
    <Panel className="p-5">
      <p className="mb-3 text-sm text-white/60">{rows.length.toLocaleString()} files · {bytes(total)} uncompressed</p>
      <ul className="divide-y divide-white/10 text-[13px]">{rows.slice(0, 3000).map((r) => <li key={r.name} className="flex justify-between gap-4 py-1.5"><span className="truncate font-mono">{r.name}</span><span className="shrink-0 text-white/45">{bytes(r.size)}</span></li>)}</ul>
    </Panel>
  );
}

function OfficeView({ kind, buf }: { kind: 'docx' | 'xlsx' | 'pptx' | 'odf'; buf: ArrayBuffer }) {
  const [res, setRes] = useState<{ paras?: string[]; slides?: string[]; sheets?: { name: string; rows: string[][] }[] } | null>(null);
  const [sheet, setSheet] = useState(0);
  useEffect(() => {
    (async () => {
      const z = await openZip(buf);
      if (kind === 'docx') { const d = await xmlDoc(z, 'word/document.xml'); setRes({ paras: d ? byTag(d, 'w:p').map((p) => byTag(p, 'w:t').map((t) => t.textContent).join('')) : [] }); }
      else if (kind === 'odf') { const d = await xmlDoc(z, 'content.xml'); setRes({ paras: d ? [...byTag(d, 'text:p'), ...byTag(d, 'text:h')].map((p) => p.textContent ?? '') : [] }); }
      else if (kind === 'pptx') {
        const names = Object.keys(z.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f)).sort(numSort);
        const slides: string[] = [];
        for (const nm of names) { const d = (await xmlDoc(z, nm))!; slides.push(byTag(d, 'a:p').map((p) => byTag(p, 'a:t').map((t) => t.textContent).join('')).filter(Boolean).join('\n')); }
        setRes({ slides });
      } else {
        const ss = await xmlDoc(z, 'xl/sharedStrings.xml');
        const shared = ss ? byTag(ss, 'si').map((si) => byTag(si, 't').map((t) => t.textContent).join('')) : [];
        const wb = await xmlDoc(z, 'xl/workbook.xml');
        const names = wb ? byTag(wb, 'sheet').map((s) => s.getAttribute('name') ?? 'Sheet') : [];
        const files = Object.keys(z.files).filter((f) => /^xl\/worksheets\/sheet\d+\.xml$/.test(f)).sort(numSort).slice(0, 8);
        const sheets: { name: string; rows: string[][] }[] = [];
        for (let i = 0; i < files.length; i++) {
          const d = (await xmlDoc(z, files[i]!))!; const rows: string[][] = [];
          for (const r of byTag(d, 'row').slice(0, 500)) {
            const cells: string[] = [];
            for (const c of byTag(r, 'c')) {
              const letters = /[A-Z]+/.exec(c.getAttribute('r') ?? 'A')![0]; let col = 0; for (const ch of letters) col = col * 26 + ch.charCodeAt(0) - 64; col -= 1;
              if (col > 40) continue;
              const v = c.getElementsByTagName('v')[0]?.textContent ?? byTag(c, 't').map((t) => t.textContent).join('');
              cells[col] = c.getAttribute('t') === 's' ? shared[Number(v)] ?? '' : v ?? '';
            }
            rows.push(Array.from(cells, (x) => x ?? ''));
          }
          sheets.push({ name: names[i] ?? `Sheet ${i + 1}`, rows });
        }
        setRes({ sheets });
      }
    })().catch(() => setRes({ paras: [] }));
  }, [kind, buf]);
  if (!res) return <Spinner size={26} />;
  if (res.sheets) return (
    <div className="flex h-full w-full max-w-5xl flex-col gap-2">
      <div className="flex gap-2 overflow-x-auto">{res.sheets.map((s, i) => <button key={i} className={clsx('btn btn-sm shrink-0', sheet === i && 'btn-primary')} onClick={() => setSheet(i)}>{s.name}</button>)}</div>
      <div className="min-h-0 flex-1"><Table rows={res.sheets[sheet]?.rows ?? []} /></div>
    </div>
  );
  if (res.slides) return <Panel className="space-y-3 p-5">{res.slides.map((s, i) => <div key={i} className="rounded-2xl border border-white/10 bg-white/5 p-5"><p className="mb-2 text-[11px] font-extrabold uppercase tracking-widest text-sky-300">Slide {i + 1}</p><p className="whitespace-pre-wrap leading-relaxed">{s || '(no text)'}</p></div>)}</Panel>;
  return <Panel className="p-6 sm:p-8"><p className="whitespace-pre-wrap leading-relaxed text-white/85">{res.paras?.join('\n') || 'No readable text in this document.'}</p><p className="mt-6 text-center text-xs text-white/40">Text-only preview. Download for the full layout.</p></Panel>;
}

export function Preview({ files, index, onIndex, onClose, onShare, onDownload }: {
  files: Node[]; index: number; onIndex: (i: number) => void; onClose: () => void; onShare: (n: Node) => void; onDownload: (n: Node) => void;
}) {
  const n = files[index];
  const kind: PKind = n ? kindOf(n) : 'other';
  const [failed, setFailed] = useState(false);
  const [converted, setConverted] = useState<string | null>(null); // object URL of a browser-friendly copy (HEIC → JPEG)
  const heic = !!n && kind === 'image' && isHeicName(n.name, n.mime);

  const wantsBytes = ['zip', 'docx', 'xlsx', 'pptx', 'odf'].includes(kind);
  const wantsText = ['text', 'csv', 'json', 'markdown'].includes(kind);
  const bin = useBytes(n ?? ({ id: '', size: 0 } as Node), !!n && wantsBytes, BIN_CAP);
  const txt = useBytes(n ?? ({ id: '', size: 0 } as Node), !!n && wantsText, TEXT_CAP);
  const text = useMemo(() => {
    if (!txt.data) return null;
    const s = new TextDecoder('utf-8').decode(txt.data);
    if (kind === 'json') { try { return JSON.stringify(JSON.parse(s), null, 2); } catch { return s; } }
    return s;
  }, [txt.data, kind]);

  useEffect(() => {
    setConverted(null); setFailed(false);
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
      if ((e.target as HTMLElement)?.tagName === 'VIDEO' || (e.target as HTMLElement)?.tagName === 'AUDIO') { if (e.key === 'Escape') onClose(); return; }
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight' && index < files.length - 1) onIndex(index + 1);
      if (e.key === 'ArrowLeft' && index > 0) onIndex(index - 1);
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [index, files.length, onClose, onIndex]);

  if (!n) return null;
  const url = contentUrl(n.id);
  const err = wantsBytes ? bin.err : wantsText ? txt.err : '';
  const showInfo = failed || kind === 'other' || !!err;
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
        {!showInfo && <>
          {heic && !converted && <div className="grid place-items-center gap-3 text-center"><Spinner /><p className="text-sm text-white/60">Converting HEIC photo for preview…</p></div>}
          {kind === 'image' && (!heic || converted) && <img key={n.id} src={converted ?? url} alt={n.name} className="max-h-full max-w-full rounded-xl object-contain shadow-2xl" onError={() => setFailed(true)} />}
          {kind === 'video' && <video key={n.id} src={url} controls autoPlay playsInline className="max-h-full max-w-full rounded-xl bg-black shadow-2xl" onError={() => setFailed(true)} />}
          {kind === 'audio' && <div className="glass-strong w-full max-w-lg rounded-3xl p-8 text-center"><NodeIcon kind="file" category="audio" size={88} className="mx-auto mb-6" /><p className="mb-5 truncate font-bold">{n.name}</p><audio key={n.id} src={url} controls autoPlay className="w-full" onError={() => setFailed(true)} /></div>}
          {kind === 'pdf' && <iframe key={n.id} src={url} title={n.name} className="h-full w-full max-w-5xl rounded-xl bg-white" />}
          {(kind === 'text' || kind === 'json') && (text === null ? <Loading pct={txt.pct} /> : <TextView text={text} />)}
          {kind === 'markdown' && (text === null ? <Loading pct={txt.pct} /> : <Markdown text={text} />)}
          {kind === 'csv' && (text === null ? <Loading pct={txt.pct} /> : <Table rows={parseCsv(text, n.name.toLowerCase().endsWith('.tsv') ? '\t' : ',')} />)}
          {kind === 'zip' && (bin.data ? <ZipView buf={bin.data} /> : <Loading pct={bin.pct} />)}
          {(kind === 'docx' || kind === 'xlsx' || kind === 'pptx' || kind === 'odf') && (bin.data ? <OfficeView kind={kind} buf={bin.data} /> : <Loading pct={bin.pct} />)}
        </>}
        {showInfo && (
          <div className="text-center"><NodeIcon kind="file" category={n.category} size={96} className="mx-auto mb-5" /><p className="text-lg font-bold">No preview for this one</p>
            <p className="mb-1 mt-1 text-sm text-white/50">{err || "Your browser can't show it — but it can definitely download it."}</p><p className="mb-5 text-xs text-white/35">{n.mime ?? 'unknown type'} · {bytes(n.size)}</p>
            <button className="btn btn-primary" onClick={() => onDownload(n)}><Download size={16} />Download</button></div>
        )}
      </div>
    </div>
  );
}
