'use client';
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { CheckSquare, ArrowDownAZ, ArrowUpAZ, ChevronRight, Download, Eye, FolderInput, FolderPlus, Home, LayoutGrid, List, Pencil, RotateCcw, Share2, Star, Trash2, Upload, X, XCircle } from 'lucide-react';
import clsx from 'clsx';
import { api, contentUrl, zipUrl, type Crumb, type Node } from '@/lib/api';
import { useToast, pokeUsage } from '@/lib/ctx';
import { uploader } from '@/lib/uploader';
import { NEW_FOLDER_EVENT, target } from '@/lib/target';
import { ConfirmModal, PromptModal } from '@/components/ui';
import { ContextMenu, GridCard, ListRow, type ItemHandlers, type MenuItem } from '@/components/items';
import { MoveModal, ShareModal } from '@/components/dialogs';
import { Preview, canPreview } from '@/components/preview';
import { CATS } from '@/components/file-icon';

const TITLES: Record<string, [string, string]> = {
  recent: ['Recent', 'Your latest uploads, freshest first.'],
  starred: ['Starred', 'The VIPs of your drive.'],
  shared: ['Shared links', 'Everything you have a link out for.'],
  trash: ['Trash', 'Gone-ish. Items are purged automatically after 30 days.'],
};
const EMPTY: Record<string, [string, string]> = {
  files: ['Nothing here. Suspiciously clean.', 'Drop files anywhere on this page, or hit New → Upload.'],
  recent: ['No uploads yet', 'Upload something to get started.'],
  starred: ['No favorites', 'Star things and they will show up here.'],
  shared: ['No active share links', 'Open a file → Share to create one.'],
  trash: ['Trash is empty', 'Spotless. Marie Kondo would weep.'],
  search: ['No matches', 'Try a different word — or a less embarrassing one.'],
  cat: ['Nothing in this category yet', 'Files are sorted here automatically by type.'],
};

type Dialog =
  | { t: 'rename'; n: Node } | { t: 'newfolder' } | { t: 'move'; ids: string[] }
  | { t: 'share'; n: Node } | { t: 'trash'; ids: string[] } | { t: 'delete'; ids: string[] } | { t: 'empty' } | null;

export default function DrivePage() {
  return <Suspense><Drive /></Suspense>;
}

function Drive() {
  const sp = useSearchParams();
  const router = useRouter();
  const toast = useToast();
  const view = sp.get('view') ?? 'files';
  const folder = sp.get('folder');
  const q = sp.get('q');

  const [items, setItems] = useState<Node[]>([]);
  const [path, setPath] = useState<Crumb[]>([]);
  const [total, setTotal] = useState(0);
  const [more, setMore] = useState(false);
  const loadedRef = useRef(0);
  const [loading, setLoading] = useState(true);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [layout, setLayout] = useState<'grid' | 'list'>('grid');
  const [sort, setSort] = useState<'name' | 'size' | 'updated'>('name');
  const [order, setOrder] = useState<'asc' | 'desc'>('asc');
  const [menu, setMenu] = useState<{ n: Node; x: number; y: number } | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [preview, setPreview] = useState<number | null>(null);
  const lastClicked = useRef<string | null>(null);
  const reqId = useRef(0);
  const dragIds = useRef<string[]>([]);

  useEffect(() => { const l = localStorage.getItem('objectbox:layout'); if (l === 'list' || l === 'grid') setLayout(l); }, []);
  const setLayoutP = (l: 'grid' | 'list') => { setLayout(l); localStorage.setItem('objectbox:layout', l); };

  const load = useCallback(async (quiet = false) => {
    if (quiet && loadedRef.current > 1000) return; // huge folder: don't re-fetch thousands of rows in the background
    const id = ++reqId.current;
    if (!quiet) setLoading(true);
    const p = new URLSearchParams({ view, sort, order, limit: String(quiet ? Math.max(300, loadedRef.current) : 300) });
    if (folder && view === 'files') p.set('parent', folder);
    if (q) p.set('q', q);
    try {
      const r = await api<{ items: Node[]; path: Crumb[]; total: number }>(`/list?${p}`);
      if (id !== reqId.current) return;
      setItems(r.items); setPath(r.path); setTotal(r.total); loadedRef.current = r.items.length;
    } catch (e) {
      if (quiet) { /* background refresh failed: keep what's on screen */ } else if (id === reqId.current) { setItems([]); setTotal(0); loadedRef.current = 0; toast('err', e instanceof Error ? e.message : 'Failed to load'); if (folder) router.replace('/drive'); }
    }
    if (id === reqId.current) setLoading(false);
  }, [view, folder, q, sort, order, toast, router]);

  useEffect(() => { setSel(new Set()); setPreview(null); void load(); }, [load]);

  const loadMore = async () => {
    if (more) return;
    setMore(true);
    const p = new URLSearchParams({ view, sort, order, limit: '300', offset: String(loadedRef.current) });
    if (folder && view === 'files') p.set('parent', folder);
    if (q) p.set('q', q);
    try {
      const r = await api<{ items: Node[]; total: number }>(`/list?${p}`);
      setItems((cur) => { const seen = new Set(cur.map((i) => i.id)); const next = [...cur, ...r.items.filter((i) => !seen.has(i.id))]; loadedRef.current = next.length; return next; });
      setTotal(r.total);
    } catch (e) { toast('err', e instanceof Error ? e.message : 'Failed to load'); }
    setMore(false);
  };

  // upload target + live refresh when uploads finish
  useEffect(() => { target.parentId = folder; target.canUpload = view === 'files' && !q; return () => { target.canUpload = false; }; }, [folder, view, q]);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const off = uploader.onFileDone(() => { if (t) return; t = setTimeout(() => { t = undefined; void load(true); }, 3000); }); // at most one refresh / 3s
    return () => { off(); if (t) clearTimeout(t); };
  }, [load]);
  useEffect(() => { const f = () => setDialog({ t: 'newfolder' }); window.addEventListener(NEW_FOLDER_EVENT, f); return () => window.removeEventListener(NEW_FOLDER_EVENT, f); }, []);

  // backfill thumbnails for images that don't have one yet (one at a time, each id tried once)
  const triedThumbs = useRef(new Set<string>());
  useEffect(() => {
    const todo = items.filter((n) => n.kind === 'file' && n.category === 'images' && !n.hasThumb && n.size < 40 * 1024 * 1024 && !triedThumbs.current.has(n.id)).slice(0, 8);
    if (!todo.length) return;
    let dead = false;
    (async () => { for (const n of todo) { if (dead) return; triedThumbs.current.add(n.id); await uploader.ensureThumb(n); } })();
    return () => { dead = true; };
  }, [items]);

  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const selected = useMemo(() => [...sel].map((id) => byId.get(id)).filter(Boolean) as Node[], [sel, byId]);
  const previewable = useMemo(() => items.filter(canPreview), [items]);
  const trash = view === 'trash';

  /* ── actions ── */
  const run = useCallback(async (fn: () => Promise<unknown>, ok?: string) => {
    try { await fn(); if (ok) toast('ok', ok); setSel(new Set()); await load(true); pokeUsage(); }
    catch (e) { toast('err', e instanceof Error ? e.message : 'Something went wrong'); }
  }, [load, toast]);

  // Select everything in this view — including pages that aren't on screen yet (ids only, nothing extra is rendered)
  const [selBusy, setSelBusy] = useState(false);
  const selectAll = async () => {
    if (items.length >= total) { setSel(new Set(items.map((i) => i.id))); return; }
    setSelBusy(true);
    try {
      const ids = new Set(items.map((i) => i.id));
      while (ids.size < total && ids.size < 100_000) {
        const p = new URLSearchParams({ view, sort, order, limit: '1000', offset: String(ids.size) });
        if (folder && view === 'files') p.set('parent', folder);
        if (q) p.set('q', q);
        const r = await api<{ items: Node[] }>(`/list?${p}`);
        if (!r.items.length) break;
        const before = ids.size;
        r.items.forEach((i) => ids.add(i.id));
        if (ids.size === before) break;
      }
      setSel(ids);
      toast('ok', `${ids.size.toLocaleString()} items selected`);
    } catch (e) { toast('err', e instanceof Error ? e.message : 'Could not select everything'); }
    setSelBusy(false);
  };
  const allSelected = total > 0 && sel.size >= total;

  const downloadIds = useCallback((ids: string[]) => {
    if (ids.length > 150) { toast('info', 'Too many items for one zip. Select a folder, or fewer than 150 items.'); return; }
    const a = document.createElement('a');
    a.href = zipUrl(ids); a.download = '';
    document.body.appendChild(a); a.click(); a.remove();
    toast('info', 'Download started');
  }, [toast]);

  const download = useCallback((list: Node[]) => {
    const a = document.createElement('a');
    a.href = list.length === 1 && list[0]!.kind === 'file' ? contentUrl(list[0]!.id, true) : zipUrl(list.map((n) => n.id));
    a.download = '';
    document.body.appendChild(a); a.click(); a.remove();
    toast('info', 'Download started');
  }, [toast]);

  const star = (n: Node) => run(() => api(`/nodes/${n.id}`, { method: 'PATCH', body: { starred: !n.starred } }));
  const trashIds = (ids: string[]) => run(() => api('/nodes/trash', { body: { ids } }), `Moved ${ids.length} to trash`);
  const restore = (ids: string[]) => run(() => api('/nodes/restore', { body: { ids } }), 'Restored');

  const open = (n: Node) => {
    if (trash) return;
    if (n.kind === 'folder') router.push(`/drive?folder=${n.id}`);
    else { const i = previewable.findIndex((p) => p.id === n.id); if (i >= 0) setPreview(i); else download([n]); }
  };

  const toggle = (n: Node) => setSel((s) => { const x = new Set(s); x.has(n.id) ? x.delete(n.id) : x.add(n.id); return x; });
  const handlers: ItemHandlers = {
    onClick: (n, e) => {
      if (e.shiftKey && lastClicked.current) {
        const a = items.findIndex((i) => i.id === lastClicked.current), b = items.findIndex((i) => i.id === n.id);
        if (a >= 0 && b >= 0) { setSel(new Set(items.slice(Math.min(a, b), Math.max(a, b) + 1).map((i) => i.id))); return; }
      }
      lastClicked.current = n.id;
      if (e.metaKey || e.ctrlKey || sel.size > 0) toggle(n); else open(n);
    },
    onCheck: (n) => { lastClicked.current = n.id; toggle(n); },
    onMenu: (n, x, y) => { if (!sel.has(n.id)) setSel(new Set([n.id])); setMenu({ n, x, y }); },
    onStar: star,
    onDragStart: (n, e) => {
      dragIds.current = sel.has(n.id) ? [...sel] : [n.id];
      e.dataTransfer.setData('application/x-objectbox', dragIds.current.join(','));
      e.dataTransfer.effectAllowed = 'move';
    },
    onDropMove: (f) => {
      const ids = dragIds.current.filter((id) => id !== f.id);
      if (ids.length) void run(() => api('/nodes/move', { body: { ids, parentId: f.id } }), `Moved ${ids.length} into “${f.name}”`);
    },
  };

  // keyboard
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) || dialog || preview !== null) return;
      if (e.key === 'Escape') setSel(new Set());
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); setSel(new Set(items.map((i) => i.id))); }
      if ((e.key === 'Delete' || e.key === 'Backspace') && sel.size && !trash) { e.preventDefault(); setDialog({ t: 'trash', ids: [...sel] }); }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [items, sel, trash, dialog, preview]);

  const menuItems = (n: Node): MenuItem[] => {
    const ids = sel.has(n.id) ? [...sel] : [n.id];
    const many = ids.length > 1;
    if (trash) return [
      { label: 'Restore', icon: <RotateCcw size={16} />, onClick: () => restore(ids) },
      { label: 'Delete forever', icon: <XCircle size={16} />, danger: true, sep: true, onClick: () => setDialog({ t: 'delete', ids }) },
    ];
    const list: MenuItem[] = [];
    if (!many) list.push({ label: n.kind === 'folder' ? 'Open' : canPreview(n) ? 'Preview' : 'Download', icon: <Eye size={16} />, onClick: () => open(n) });
    list.push({ label: many ? `Download ${ids.length} as zip` : n.kind === 'folder' ? 'Download as zip' : 'Download', icon: <Download size={16} />, onClick: () => download(ids.map((i) => byId.get(i)!).filter(Boolean)) });
    if (!many && n.kind === 'file') list.push({ label: 'Share link', icon: <Share2 size={16} />, onClick: () => setDialog({ t: 'share', n }) });
    if (!many) list.push({ label: n.starred ? 'Unstar' : 'Star', icon: <Star size={16} />, onClick: () => star(n) }, { label: 'Rename', icon: <Pencil size={16} />, onClick: () => setDialog({ t: 'rename', n }) });
    list.push({ label: 'Move to…', icon: <FolderInput size={16} />, onClick: () => setDialog({ t: 'move', ids }) });
    list.push({ label: 'Move to trash', icon: <Trash2 size={16} />, danger: true, sep: true, onClick: () => setDialog({ t: 'trash', ids }) });
    return list;
  };

  const kind = q ? 'search' : view.startsWith('cat:') ? 'cat' : view;
  const [title, sub] = q ? [`Results for “${q}”`, `${items.length} found`] : view.startsWith('cat:') ? [CATS.find((c) => `cat:${c.id}` === view)?.label ?? 'Category', 'Auto-sorted by file type.'] : TITLES[view] ?? ['My Files', ''];
  const empty = EMPTY[kind] ?? EMPTY.files!;
  const folderCount = items.filter((i) => i.kind === 'folder').length;

  return (
    <div className="mx-auto max-w-[1500px] pt-1 sm:pt-2">
      {/* header */}
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          {view === 'files' && !q ? (
            <nav className="flex flex-wrap items-center gap-1 text-xl font-black tracking-tight sm:text-2xl" aria-label="Breadcrumb">
              <Crumbs path={path} onDrop={(id) => { const ids = dragIds.current; if (ids.length) void run(() => api('/nodes/move', { body: { ids, parentId: id } }), 'Moved'); }} />
            </nav>
          ) : <h1 className="text-2xl font-black tracking-tight sm:text-3xl"><span className="grad-text">{title}</span></h1>}
          <p className="mt-1 text-sm text-white/45">{view === 'files' && !q ? `${total.toLocaleString()} item${total === 1 ? '' : 's'}${folderCount ? ` · ${folderCount} folder${folderCount > 1 ? 's' : ''}` : ''}` : sub}</p>
        </div>
        <div className="flex items-center gap-2">
          {items.length > 0 && sel.size === 0 && <button className="btn" onClick={() => void selectAll()} disabled={selBusy}><CheckSquare size={16} /><span className="hidden sm:inline">Select all</span></button>}
          {trash && items.length > 0 && <button className="btn btn-danger" onClick={() => setDialog({ t: 'empty' })}><Trash2 size={16} />Empty trash</button>}
          {view === 'files' && !q && <button className="btn" onClick={() => setDialog({ t: 'newfolder' })}><FolderPlus size={16} /><span className="hidden sm:inline">New folder</span></button>}
          {!['recent'].includes(view) && (
            <div className="glass flex items-center rounded-2xl p-1">
              <select aria-label="Sort" className="h-8 cursor-pointer rounded-xl bg-transparent px-2 text-xs font-semibold outline-none" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
                <option value="name">Name</option><option value="updated">Modified</option><option value="size">Size</option>
              </select>
              <button className="btn btn-icon btn-sm !border-transparent !bg-transparent" onClick={() => setOrder(order === 'asc' ? 'desc' : 'asc')} aria-label="Toggle order">{order === 'asc' ? <ArrowDownAZ size={16} /> : <ArrowUpAZ size={16} />}</button>
            </div>
          )}
          <div className="glass flex rounded-2xl p-1">
            {(['grid', 'list'] as const).map((l) => (
              <button key={l} aria-label={`${l} view`} aria-pressed={layout === l} className={clsx('grid size-8 place-items-center rounded-xl transition', layout === l ? 'bg-white/15 text-white' : 'text-white/45 hover:text-white')} onClick={() => setLayoutP(l)}>{l === 'grid' ? <LayoutGrid size={16} /> : <List size={16} />}</button>
            ))}
          </div>
        </div>
      </div>

      {/* selection bar */}
      {sel.size > 0 && (
        <div className="glass-strong animate-pop sticky top-0 z-20 mb-4 flex flex-wrap items-center gap-2 rounded-2xl px-3 py-2 shadow-xl shadow-slate-400/30">
          <button className="btn btn-icon btn-sm" onClick={() => setSel(new Set())} aria-label="Clear selection"><X size={15} /></button>
          <span className="text-sm font-bold">{sel.size.toLocaleString()} selected</span>
          <button className="btn btn-sm" disabled={selBusy} onClick={() => (allSelected ? setSel(new Set()) : void selectAll())}>
            <CheckSquare size={14} />{selBusy ? 'Selecting…' : allSelected ? 'Deselect all' : total > items.length ? `Select all ${total.toLocaleString()}` : 'Select all'}
          </button>
          {trash ? <>
            <button className="btn btn-sm" onClick={() => restore([...sel])}><RotateCcw size={14} />Restore</button>
            <button className="btn btn-sm btn-danger" onClick={() => setDialog({ t: 'delete', ids: [...sel] })}><XCircle size={14} />Delete forever</button>
          </> : <>
            <button className="btn btn-sm" onClick={() => (selected.length === sel.size ? download(selected) : downloadIds([...sel]))}><Download size={14} />{sel.size === 1 && selected[0]?.kind === 'file' ? 'Download' : 'Zip'}</button>
            {sel.size === 1 && selected[0]?.kind === 'file' && <button className="btn btn-sm" onClick={() => setDialog({ t: 'share', n: selected[0]! })}><Share2 size={14} />Share</button>}
            <button className="btn btn-sm" onClick={() => setDialog({ t: 'move', ids: [...sel] })}><FolderInput size={14} />Move</button>
            <button className="btn btn-sm btn-danger" onClick={() => setDialog({ t: 'trash', ids: [...sel] })}><Trash2 size={14} />Trash</button>
          </>}
        </div>
      )}

      {/* body */}
      {loading ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] sm:gap-4">{Array.from({ length: 12 }, (_, i) => <div key={i} className="skeleton aspect-[4/3.3] rounded-2xl" />)}</div>
      ) : items.length === 0 ? (
        <div className="animate-rise grid place-items-center py-24 text-center">
          <div className="glass mb-5 grid size-24 place-items-center rounded-[2rem]"><Upload size={36} className="text-cyan-600" /></div>
          <h2 className="text-xl font-extrabold">{empty[0]}</h2>
          <p className="mt-1.5 max-w-sm text-sm text-white/45">{empty[1]}</p>
        </div>
      ) : layout === 'grid' ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] sm:gap-4">
          {items.map((n, i) => <GridCard key={n.id} n={n} index={i} selected={sel.has(n.id)} trashView={trash} {...handlers} />)}
        </div>
      ) : (
        <div className="glass overflow-hidden rounded-2xl">
          <div className="hidden grid-cols-[auto_1fr_7rem_9rem_auto] gap-3 border-b border-white/10 px-3 py-2 text-[11px] font-bold uppercase tracking-wider text-white/35 sm:grid"><span className="w-9" /><span>Name</span><span className="text-right">Size</span><span>Modified</span><span className="w-8" /></div>
          {items.map((n, i) => <ListRow key={n.id} n={n} index={i} selected={sel.has(n.id)} trashView={trash} {...handlers} />)}
        </div>
      )}
      {!loading && items.length < total && (
        <div className="mt-5 flex flex-col items-center gap-2 pb-6">
          <p className="text-xs text-white/45">Showing {items.length.toLocaleString()} of {total.toLocaleString()}</p>
          <button className="btn" disabled={more} onClick={loadMore}>{more ? 'Loading…' : 'Load more'}</button>
        </div>
      )}

      {menu && <ContextMenu x={menu.x} y={menu.y} items={menuItems(menu.n)} onClose={() => setMenu(null)} />}

      {preview !== null && previewable[preview] && (
        <Preview files={previewable} index={preview} onIndex={setPreview} onClose={() => setPreview(null)} onDownload={(n) => download([n])} onShare={(n) => { setPreview(null); setDialog({ t: 'share', n }); }} />
      )}

      {dialog?.t === 'newfolder' && <PromptModal title="New folder" label="Folder name" confirm="Create" initial="Untitled folder" onClose={() => setDialog(null)} onSubmit={async (name) => { await api('/folders', { body: { parentId: folder, name } }); toast('ok', 'Folder created'); await load(true); }} />}
      {dialog?.t === 'rename' && <PromptModal title="Rename" label="New name" initial={dialog.n.name} onClose={() => setDialog(null)} onSubmit={async (name) => { await api(`/nodes/${dialog.n.id}`, { method: 'PATCH', body: { name } }); setSel(new Set()); await load(true); }} />}
      {dialog?.t === 'move' && <MoveModal ids={dialog.ids} onClose={() => setDialog(null)} onDone={() => { setSel(new Set()); void load(true); }} />}
      {dialog?.t === 'share' && <ShareModal node={dialog.n} onClose={() => setDialog(null)} onChange={() => load(true)} />}
      {dialog?.t === 'trash' && <ConfirmModal title="Move to trash?" body={`${dialog.ids.length} item${dialog.ids.length > 1 ? 's' : ''} will go to the trash. You can restore them within 30 days.`} confirm="Move to trash" onClose={() => setDialog(null)} onConfirm={() => trashIds(dialog.ids)} />}
      {dialog?.t === 'delete' && <ConfirmModal danger title="Delete forever?" body="This permanently erases the encrypted data from the disk. There is no undo, no backup, no mercy." confirm="Delete forever" onClose={() => setDialog(null)} onConfirm={() => run(() => api('/nodes/delete', { body: { ids: dialog.ids } }), 'Deleted forever')} />}
      {dialog?.t === 'empty' && <ConfirmModal danger title="Empty the trash?" body="Everything in the trash is permanently erased." confirm="Empty trash" onClose={() => setDialog(null)} onConfirm={() => run(() => api('/trash/empty', { body: {} }), 'Trash emptied')} />}
    </div>
  );
}

function Crumbs({ path, onDrop }: { path: Crumb[]; onDrop: (folderId: string | null) => void }) {
  const [over, setOver] = useState<string | null>(null);
  const drop = (id: string | null, key: string) => ({
    onDragOver: (e: React.DragEvent) => { if ([...e.dataTransfer.types].includes('application/x-objectbox')) { e.preventDefault(); setOver(key); } },
    onDragLeave: () => setOver(null),
    onDrop: (e: React.DragEvent) => { e.preventDefault(); setOver(null); onDrop(id); },
  });
  const cls = (key: string, last: boolean) => clsx('rounded-xl px-2 py-0.5 transition', last ? '' : 'text-white/45 hover:bg-white/10 hover:text-white', over === key && 'bg-amber-300/20 text-white');
  return (
    <>
      {path.length === 0 ? <span className="flex items-center gap-2 px-2"><Home size={22} className="text-cyan-600" />My Files</span>
        : <Link href="/drive" {...drop(null, 'root')} className={cls('root', false)}>My Files</Link>}
      {path.map((c, i) => (
        <span key={c.id} className="flex items-center gap-1">
          <ChevronRight size={18} className="text-white/25" />
          {i === path.length - 1 ? <span className="px-2">{c.name}</span> : <Link href={`/drive?folder=${c.id}`} {...drop(c.id, c.id)} className={cls(c.id, false)}>{c.name}</Link>}
        </span>
      ))}
    </>
  );
}
