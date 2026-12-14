'use client';
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Clock, FolderPlus, HardDrive, LogOut, Menu, Plus, Search, Settings, Share2, ShieldCheck, Star, Trash2, Upload, FolderUp, X } from 'lucide-react';
import clsx from 'clsx';
import { api } from '@/lib/api';
import { bytes } from '@/lib/format';
import { useAuth, useToast } from '@/lib/ctx';
import { throttle } from '@/lib/throttle';
import { fromDrop, fromInput, pickFiles, pickFolder, uploader } from '@/lib/uploader';
import { canPersist } from '@/lib/handles';
import { NEW_FOLDER_EVENT, target } from '@/lib/target';
import { CATS } from './file-icon';
import { Logo } from './logo';
import { UploadTray } from './upload-tray';
import { ThemeToggle } from './theme-toggle';
import { Progress, Spinner } from './ui';

interface Usage { used: number; quota: number; byCategory: { category: string; bytes: number; files: number }[] }

function Nav({ close }: { close: () => void }) {
  const path = usePathname();
  const sp = useSearchParams();
  const { user } = useAuth();
  const view = sp.get('view') ?? 'files';
  const onDrive = path === '/drive';
  const item = (href: string, icon: React.ReactNode, label: string, active: boolean, tint?: string) => (
    <Link key={href} href={href} onClick={close} className={clsx('group flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition', active ? 'bg-white/10 text-white shadow-inner shadow-white/5' : 'text-white/60 hover:bg-white/5 hover:text-white')}>
      <span className={clsx('transition', active ? 'text-cyan-600' : tint ?? 'text-white/40 group-hover:text-white/70')}>{icon}</span>{label}
    </Link>
  );
  return (
    <nav className="space-y-0.5">
      {item('/drive', <HardDrive size={18} />, 'My Files', onDrive && view === 'files')}
      {item('/drive?view=recent', <Clock size={18} />, 'Recent', onDrive && view === 'recent')}
      {item('/drive?view=starred', <Star size={18} />, 'Starred', onDrive && view === 'starred')}
      {item('/drive?view=shared', <Share2 size={18} />, 'Shared links', onDrive && view === 'shared')}
      <p className="px-3 pb-1 pt-5 text-[10px] font-bold uppercase tracking-[0.14em] text-white/30">Categories</p>
      {CATS.map((c) => item(`/drive?view=cat:${c.id}`, <c.icon size={18} />, c.label, onDrive && view === `cat:${c.id}`, c.text))}
      <p className="px-3 pb-1 pt-5 text-[10px] font-bold uppercase tracking-[0.14em] text-white/30">Manage</p>
      {item('/drive?view=trash', <Trash2 size={18} />, 'Trash', onDrive && view === 'trash')}
      {item('/settings', <Settings size={18} />, 'Settings', path === '/settings')}
      {user.role === 'admin' && item('/admin', <ShieldCheck size={18} />, 'Admin', path === '/admin')}
    </nav>
  );
}

function TabBar({ onNew, onMenu }: { onNew: () => void; onMenu: () => void }) {
  const path = usePathname();
  const sp = useSearchParams();
  const view = sp.get('view') ?? 'files';
  const on = path === '/drive';
  const tab = (href: string, I: typeof HardDrive, label: string, active: boolean) => (
    <Link href={href} className={clsx('flex w-16 flex-col items-center gap-0.5 py-1 text-[10px] font-semibold transition active:scale-90', active ? 'text-white' : 'text-white/45')}>
      <I size={22} className={active ? 'text-cyan-600' : ''} strokeWidth={active ? 2.4 : 2} />{label}
    </Link>
  );
  return (
    <nav aria-label="Main" className="glass-strong fixed inset-x-0 bottom-0 z-30 flex items-end justify-around !border-x-0 !border-b-0 px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-1.5 lg:hidden">
      {tab('/drive', HardDrive, 'Files', on && view === 'files')}
      {tab('/drive?view=recent', Clock, 'Recent', on && view === 'recent')}
      <button onClick={(e) => { e.stopPropagation(); onNew(); }} aria-label="New" className="grad-bg -mt-6 grid size-14 place-items-center rounded-full shadow-xl shadow-cyan-400/40 ring-4 ring-ink transition active:scale-90"><Plus size={26} strokeWidth={2.8} /></button>
      {tab('/drive?view=starred', Star, 'Starred', on && view === 'starred')}
      <button onClick={onMenu} className="flex w-16 flex-col items-center gap-0.5 py-1 text-[10px] font-semibold text-white/45 transition active:scale-90"><Menu size={22} />More</button>
    </nav>
  );
}

export function Shell({ children }: { children: React.ReactNode }) {
  const { user, logout } = useAuth();
  const router = useRouter();
  const toast = useToast();
  const [menu, setMenu] = useState(false);
  const [nav, setNav] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [usage, setUsage] = useState<Usage | null>(null);
  const [purging, setPurging] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [q, setQ] = useState('');
  const fileIn = useRef<HTMLInputElement>(null);
  const dirIn = useRef<HTMLInputElement>(null);
  const depth = useRef(0);

  // server-side deletions keep running after a reload: show them until the disk is clean
  const checkJobs = useCallback(() => { api<{ purging: number }>('/jobs').then((r) => setPurging(r.purging)).catch(() => {}); }, []);
  useEffect(() => {
    checkJobs();
    window.addEventListener('objectbox:usage', checkJobs);
    return () => window.removeEventListener('objectbox:usage', checkJobs);
  }, [checkJobs]);
  useEffect(() => { if (!purging) return; const t = setInterval(checkJobs, 2500); return () => clearInterval(t); }, [purging, checkJobs]);
  useEffect(() => {
    const f = (e: Event) => { resumeParent.current = (e as CustomEvent<{ parentId: string | null }>).detail.parentId; dirIn.current?.click(); };
    window.addEventListener('objectbox:resume-pick', f);
    return () => window.removeEventListener('objectbox:resume-pick', f);
  }, []);
  const loadUsage = useCallback(() => { api<Usage>('/account/usage').then(setUsage).catch(() => {}); }, []);
  useEffect(() => {
    loadUsage();
    window.addEventListener('objectbox:usage', loadUsage);
    const slow = throttle(loadUsage, 3000);
    const off = uploader.onFileDone(slow);
    return () => { window.removeEventListener('objectbox:usage', loadUsage); off(); slow.cancel(); };
  }, [loadUsage]);

  // "Continue upload" after a reload: reopen the folder picker, then queue into the SAME destination folder
  const resumeParent = useRef<string | null | undefined>(undefined);
  const startUpload = useCallback((picked: ReturnType<typeof fromInput>) => {
    try { startUploadInner(picked); } catch (e) { console.error(e); toast('err', `Upload could not start: ${e instanceof Error ? e.message : String(e)}`); }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const startUploadInner = useCallback((picked: ReturnType<typeof fromInput>) => {
    if (!picked.length) { toast('info', 'No files were selected.'); return; }
    if (resumeParent.current !== undefined) {
      const dest = resumeParent.current; resumeParent.current = undefined;
      uploader.add(picked, dest); toast('ok', `Continuing: ${picked.length.toLocaleString()} files checked`); return;
    }
    if (!target.canUpload) { toast('info', 'Open "My Files" to upload into a folder.'); router.push('/drive'); }
    uploader.add(picked, target.canUpload ? target.parentId : null);
    toast('ok', `${picked.length} file${picked.length > 1 ? 's' : ''} queued`);
  }, [router, toast]);

  // On HTTPS (Chrome/Edge) use handle-based pickers so an interrupted queue can resume by itself after a reload
  const pick = useCallback(async (kind: 'files' | 'folder') => {
    if (!canPersist()) { (kind === 'files' ? fileIn : dirIn).current?.click(); return; }
    try { startUpload(await (kind === 'files' ? pickFiles() : pickFolder())); }
    catch (e) { if ((e as Error).name !== 'AbortError') (kind === 'files' ? fileIn : dirIn).current?.click(); }
  }, [startUpload]);

  // window-wide drag & drop
  useEffect(() => {
    const hasFiles = (e: DragEvent) => [...(e.dataTransfer?.types ?? [])].includes('Files');
    const enter = (e: DragEvent) => { if (hasFiles(e)) { depth.current++; setDragging(true); } };
    const leave = (e: DragEvent) => { if (hasFiles(e) && --depth.current <= 0) { depth.current = 0; setDragging(false); } };
    const over = (e: DragEvent) => { if (hasFiles(e)) e.preventDefault(); };
    const drop = async (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault(); depth.current = 0; setDragging(false);
      startUpload(await fromDrop(e.dataTransfer!));
    };
    window.addEventListener('dragenter', enter); window.addEventListener('dragleave', leave);
    window.addEventListener('dragover', over); window.addEventListener('drop', drop);
    return () => { window.removeEventListener('dragenter', enter); window.removeEventListener('dragleave', leave); window.removeEventListener('dragover', over); window.removeEventListener('drop', drop); };
  }, [startUpload]);

  // cursor spotlight on .spot elements
  useEffect(() => {
    const m = (e: PointerEvent) => { const el = (e.target as HTMLElement).closest?.('.spot') as HTMLElement | null; if (el) { const r = el.getBoundingClientRect(); el.style.setProperty('--x', `${e.clientX - r.left}px`); el.style.setProperty('--y', `${e.clientY - r.top}px`); } };
    window.addEventListener('pointermove', m, { passive: true });
    return () => window.removeEventListener('pointermove', m);
  }, []);
  useEffect(() => { const c = () => setMenu(false); window.addEventListener('click', c); return () => window.removeEventListener('click', c); }, []);

  const pct = usage && usage.quota > 0 ? usage.used / usage.quota : 0;
  const submitSearch = (e: React.FormEvent) => { e.preventDefault(); router.push(q.trim() ? `/drive?q=${encodeURIComponent(q.trim())}` : '/drive'); };

  const sidebar = (
    <div className="flex h-full flex-col gap-5 p-4">
      <div className="flex items-center justify-between px-1 pt-1"><Logo /><button className="btn btn-icon btn-sm lg:hidden" onClick={() => setNav(false)} aria-label="Close menu"><X size={16} /></button></div>
      <div className="relative" onClick={(e) => e.stopPropagation()}>
        <button className="btn btn-primary h-11 w-full text-[15px]" onClick={() => setMenu(!menu)}><Plus size={18} strokeWidth={2.6} /> New</button>
        {menu && (
          <div className="glass-strong menu-solid animate-pop absolute left-0 right-0 top-12 z-50 overflow-hidden rounded-2xl p-1.5 shadow-2xl shadow-slate-400/30">
            {[
              { i: <Upload size={16} />, l: 'Upload files', f: () => pick('files') },
              { i: <FolderUp size={16} />, l: 'Upload folder', f: () => pick('folder') },
              { i: <FolderPlus size={16} />, l: 'New folder', f: () => { router.push('/drive'); setTimeout(() => window.dispatchEvent(new Event(NEW_FOLDER_EVENT)), 60); } },
            ].map((m) => (
              <button key={m.l} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm hover:bg-white/10" onClick={() => { m.f(); setMenu(false); setNav(false); }}>{m.i}{m.l}</button>
            ))}
          </div>
        )}
      </div>
      <div className="-mx-1 flex-1 overflow-y-auto px-1"><Suspense><Nav close={() => setNav(false)} /></Suspense></div>
      <div className="glass spot relative rounded-2xl p-3.5">
        <div className="mb-2 flex items-baseline justify-between text-xs"><span className="font-semibold text-white/70">Storage</span><span className="text-white/45">{usage ? (usage.quota ? `${Math.round(pct * 100)}%` : 'Unlimited') : '…'}</span></div>
        <Progress value={usage ? (usage.quota ? pct : Math.min(1, usage.used / 2 ** 40)) : 0} />
        <p className="mt-2 text-xs text-white/50">{usage ? <><b className="text-white/80">{bytes(usage.used)}</b>{usage.quota ? ` of ${bytes(usage.quota)}` : ' used'}</> : ' '}</p>
      </div>
    </div>
  );

  return (
    <div className="flex h-dvh">
      <aside className="glass hidden w-72 shrink-0 border-y-0 border-l-0 lg:block">{sidebar}</aside>
      {nav && <div className="fixed inset-0 z-40 lg:hidden"><div className="absolute inset-0 bg-slate-900/30" onClick={() => setNav(false)} /><aside className="glass-strong absolute inset-y-0 left-0 w-72 animate-pop">{sidebar}</aside></div>}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-3 px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] lg:px-6">
          <button className="btn btn-icon lg:hidden" onClick={() => setNav(true)} aria-label="Menu"><Menu size={18} /></button>
          <form onSubmit={submitSearch} className="relative max-w-xl flex-1">
            <Search size={16} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-white/35" />
            <input className="input !h-11 !rounded-2xl !pl-11" placeholder="Search everything…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" />
          </form>
          <div className="ml-auto flex items-center gap-3">
            <div className="hidden text-right sm:block"><p className="text-sm font-semibold leading-tight">{user.username}</p><p className="text-[11px] uppercase tracking-wider text-white/40">{user.role}</p></div>
            <div className="grad-bg grid size-10 place-items-center rounded-2xl text-sm font-black uppercase">{user.username[0]}</div>
            <ThemeToggle />
            <button className="btn btn-icon" onClick={logout} title="Sign out" aria-label="Sign out"><LogOut size={16} /></button>
          </div>
        </header>
        <main className="min-h-0 flex-1 overflow-y-auto px-4 pb-32 lg:px-6 lg:pb-8">{children}</main>
      </div>

      <input ref={fileIn} type="file" multiple hidden onChange={(e) => { startUpload(fromInput(e.target.files)); e.target.value = ''; }} />
      <input ref={dirIn} type="file" hidden {...({ webkitdirectory: '', directory: '' } as object)} onChange={(e) => { startUpload(fromInput(e.target.files)); e.target.value = ''; }} />
      <Suspense><TabBar onNew={() => setSheet(true)} onMenu={() => setNav(true)} /></Suspense>
      {sheet && (
        <div className="fixed inset-0 z-50 lg:hidden" onClick={() => setSheet(false)}>
          <div className="absolute inset-0 bg-slate-900/30 backdrop-blur-sm" />
          <div className="glass-strong animate-pop absolute inset-x-3 bottom-[max(1rem,env(safe-area-inset-bottom))] rounded-[2rem] p-2.5 shadow-2xl shadow-slate-400/30" onClick={(e) => e.stopPropagation()}>
            <div className="mx-auto mb-2 mt-1 h-1 w-10 rounded-full bg-white/20" />
            {[
              { i: <Upload size={20} />, l: 'Upload files', s: 'Photos, videos, anything', g: 'from-cyan-400 to-indigo-500', f: () => pick('files') },
              { i: <FolderUp size={20} />, l: 'Upload folder', s: 'Keeps the structure', g: 'from-amber-400 to-orange-500', f: () => pick('folder') },
              { i: <FolderPlus size={20} />, l: 'New folder', s: 'Stay organised', g: 'from-sky-400 to-blue-500', f: () => { router.push('/drive'); setTimeout(() => window.dispatchEvent(new Event(NEW_FOLDER_EVENT)), 60); } },
            ].map((m) => (
              <button key={m.l} className="flex w-full items-center gap-4 rounded-2xl p-3 text-left transition active:bg-white/10" onClick={() => { setSheet(false); m.f(); }}>
                <span className={clsx('grid size-11 place-items-center rounded-2xl bg-gradient-to-br', m.g)}>{m.i}</span>
                <span><span className="block font-bold">{m.l}</span><span className="block text-xs text-white/45">{m.s}</span></span>
              </button>
            ))}
          </div>
        </div>
      )}
      {purging > 0 && (
        <div className="glass-strong animate-rise fixed left-1/2 top-3 z-[60] flex -translate-x-1/2 items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold shadow-xl" role="status">
          <Spinner size={14} />Erasing {purging.toLocaleString()} file{purging === 1 ? '' : 's'} from disk… you can keep working
        </div>
      )}
      <UploadTray />
      {dragging && (
        <div className="pointer-events-none fixed inset-0 z-[90] grid place-items-center bg-ink/75 backdrop-blur-md">
          <div className="animate-pop rounded-[2rem] border-2 border-dashed border-cyan-400/70 bg-cyan-500/10 px-16 py-14 text-center">
            <div className="grad-bg mx-auto mb-4 grid size-16 place-items-center rounded-3xl"><Upload size={28} /></div>
            <p className="text-2xl font-black">Drop it like it's hot</p>
            <p className="mt-1 text-sm text-white/55">Files and whole folders welcome</p>
          </div>
        </div>
      )}
    </div>
  );
}
