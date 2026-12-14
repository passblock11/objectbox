'use client';
import { useSyncExternalStore } from 'react';
import { api, ApiError, contentUrl, type Node } from './api';
import { heicToJpeg, isHeicName } from './heic';
import { canPersist, clearSources, hasPermission, listSources, saveSource, type H, type Source } from './handles';

/* ───────────────────────── types ───────────────────────── */
export type UpStatus = 'queued' | 'preparing' | 'uploading' | 'paused' | 'finalizing' | 'done' | 'error' | 'canceled';
export interface UpItem {
  id: string; file: File | null; name: string; relDir: string[]; parentId: string | null; size: number;
  status: UpStatus; uploaded: number; speed: number; error?: string; uploadId?: string; resumed?: boolean;
}
export interface Picked { file: File; relDir: string[] }

/** Everything the UI needs — bounded in size no matter how many files are queued. */
export interface UploadSnapshot {
  total: number; done: number; failed: number; paused: number; waiting: number;
  totalBytes: number; doneBytes: number; uploadedBytes: number; speed: number;
  active: UpItem[]; errors: UpItem[]; recent: UpItem[]; live: boolean;
  /** set when the page was reloaded/closed mid-upload: the browser can't keep File handles, so the user re-adds the folder */
  interrupted: { remaining: number; total: number; parentId?: string | null } | null;
}
const EMPTY: UploadSnapshot = { total: 0, done: 0, failed: 0, paused: 0, waiting: 0, totalBytes: 0, doneBytes: 0, uploadedBytes: 0, speed: 0, active: [], errors: [], recent: [], live: false, interrupted: null };

/* ───────────────────────── tuning ─────────────────────────
 * Browsers allow only ~6 HTTP/1.1 connections per host. We cap ours at 5 so the app itself
 * (navigation, listings, thumbnails) always has a free connection and never "hangs" behind uploads.
 */
const NET_SLOTS = 5;          // total requests in flight (all kinds of upload traffic)
const SMALL_PARALLEL = 5;     // small files (single request) in flight
const BIG_PARALLEL = 2;       // big files (chunked) in flight
const CHUNKS_PER_FILE = 5;
const QUICK_MAX = 8 * 1024 * 1024;
const TINY_MAX = 512 * 1024;          // <= this: packed many-per-request (the big speed-up for thousands of small files)
const BATCH_FILES = 400, BATCH_BYTES = 8 * 1024 * 1024, TINY_PARALLEL = 3; // <= this: single-request upload
const MAX_RETRIES = 6;
const THUMB_LIMIT_FILES = 150; // skip client-side thumbnails during huge batches (lazy backfill handles them)

class Semaphore {
  private waiters: (() => void)[] = [];
  constructor(private n: number) {}
  async acquire() { if (this.n > 0) { this.n--; return; } await new Promise<void>((r) => this.waiters.push(r)); }
  release() { const w = this.waiters.shift(); if (w) w(); else this.n++; }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');

/** FIFO queue with O(1) shift (no array re-indexing on every pop). */
class Fifo<T> {
  private a: T[] = []; private h = 0;
  push(x: T) { this.a.push(x); }
  shift(): T | undefined {
    if (this.h >= this.a.length) return undefined;
    const x = this.a[this.h]; this.a[this.h++] = undefined as never;
    if (this.h > 4096 && this.h * 2 > this.a.length) { this.a = this.a.slice(this.h); this.h = 0; }
    return x;
  }
  get length() { return this.a.length - this.h; }
}

class Manager {
  private tinyQ = new Fifo<UpItem>();
  private smallQ = new Fifo<UpItem>();
  private bigQ = new Fifo<UpItem>();
  private active = new Set<UpItem>();
  private pausedSet = new Set<UpItem>();
  private failedSet = new Set<UpItem>();
  private recent: UpItem[] = [];
  private carriers = new Set<UpItem>();
  private runningTiny = 0; private runningSmall = 0; private runningBig = 0;
  private total = 0; private done = 0; private canceled = 0; private totalBytes = 0; private doneBytes = 0; private canceledBytes = 0;
  private globalSpeed = 0;

  private snapshot: UploadSnapshot = EMPTY;
  private listeners = new Set<() => void>();
  private doneListeners = new Set<(n: Node) => void>();
  private net = new Semaphore(NET_SLOTS);
  private xhrs = new Map<string, Set<XMLHttpRequest>>();
  private folderCache = new Map<string, Promise<string | null>>();
  private lastBytes = new Map<string, { t: number; b: number }>();
  private lastTotal = { t: 0, b: 0 };
  private seq = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;

  private interrupted: { remaining: number; total: number; parentId?: string | null } | null = null;
  private resumeMode = false;
  private lastParent: string | null = null;
  private saveSession() {
    try {
      const remaining = this.total - this.canceled - this.done;
      if (remaining > 0 && this.total > 0) localStorage.setItem('objectbox:upload-session', JSON.stringify({ remaining, total: this.total - this.canceled, parentId: this.lastParent }));
      else localStorage.removeItem('objectbox:upload-session');
    } catch { /* storage unavailable */ }
  }
  dismissInterrupted() { void clearSources(); this.interrupted = null; try { localStorage.removeItem('objectbox:upload-session'); } catch { /* */ } this.build(); }

  constructor() {
    if (typeof window === 'undefined') return;
    try {
      const s = JSON.parse(localStorage.getItem('objectbox:upload-session') ?? 'null') as { remaining: number; total: number; parentId?: string | null } | null;
      if (s && s.remaining > 0) { this.interrupted = s; this.snapshot = { ...EMPTY, interrupted: s }; }
    } catch { /* */ }
    setInterval(() => this.tick(), 700);
    window.addEventListener('beforeunload', (e) => { if (this.isLive()) { e.preventDefault(); e.returnValue = ''; } });
  }

  /* ── store plumbing (updates are batched: the UI re-renders at most ~6×/s) ── */
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => this.listeners.delete(fn); };
  getSnapshot = () => this.snapshot;
  onFileDone(fn: (n: Node) => void) { this.doneListeners.add(fn); return () => this.doneListeners.delete(fn); }
  private schedule() { if (!this.timer) this.timer = setTimeout(() => { this.timer = null; this.build(); }, 160); }
  private isLive() { return this.active.size > 0 || this.tinyQ.length > 0 || this.smallQ.length > 0 || this.bigQ.length > 0; }

  private build() {
    if (this.total === 0) {
      const next = this.interrupted ? { ...EMPTY, interrupted: this.interrupted } : EMPTY;
      if (this.snapshot.interrupted !== next.interrupted || (this.snapshot.total && !next.total)) { this.snapshot = next; this.listeners.forEach((l) => l()); }
      return;
    }
    this.interrupted = null; this.saveSession();
    if (!this.sourcesCleared && !this.isLive() && this.failedSet.size === 0 && this.pausedSet.size === 0) { this.sourcesCleared = true; void clearSources(); } // everything stored: nothing left to resume
    let activeBytes = 0;
    const active: UpItem[] = [];
    for (const it of this.active) { activeBytes += it.uploaded; if (active.length < 30) active.push({ ...it, file: null }); }
    const errors: UpItem[] = [];
    for (const it of this.failedSet) { if (errors.length >= 25) break; errors.push({ ...it, file: null }); }
    const waiting = this.tinyQ.length + this.smallQ.length + this.bigQ.length - this.pausedSet.size; // approx: paused items stay in the queue arrays until popped
    this.snapshot = {
      total: this.total - this.canceled, done: this.done, failed: this.failedSet.size, paused: this.pausedSet.size,
      waiting: Math.max(0, waiting), totalBytes: this.totalBytes - this.canceledBytes, doneBytes: this.doneBytes,
      uploadedBytes: this.doneBytes + activeBytes, speed: this.globalSpeed, active, errors,
      recent: this.recent.map((r) => ({ ...r, file: null })), live: this.isLive(), interrupted: null,
    };
    this.listeners.forEach((l) => l());
  }

  /* ── public API ── */
  private sourcesCleared = true;
  add(picked: Picked[], parentId: string | null, opts: { resume?: boolean } = {}) {
    const handles = (picked as Picked[] & { handles?: H[] }).handles;
    if (handles?.length && !opts.resume && canPersist()) { void saveSource({ id: `s${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, handles, parentId, at: Date.now() }); }
    this.sourcesCleared = false;
    if (this.interrupted || opts.resume) this.resumeMode = true; // continuing a queue that a reload cut off: skip what's already on the server
    this.lastParent = parentId;
    // smallest files first: tiny files finish instantly and never sit behind big ones
    const sorted = picked.slice().sort((a, b) => a.file.size - b.file.size);
    for (const p of sorted) {
      const it: UpItem = { id: `u${++this.seq}`, file: p.file, name: p.file.name, relDir: p.relDir, parentId, size: p.file.size, status: 'queued', uploaded: 0, speed: 0 };
      this.queueFor(it).push(it);
      this.total++; this.totalBytes += it.size;
    }
    this.pump(); this.schedule();
  }

  /** After a reload: re-read stored sources. Ones whose permission is still granted resume by themselves; the rest wait for a click. */
  private loading: Promise<Source[]> | null = null;
  loadSources(): Promise<Source[]> {
    this.loading ??= (async () => {
      if (!canPersist()) return [];
      const all = await listSources();
      const waiting: Source[] = [];
      for (const s of all) {
        if ((await Promise.all(s.handles.map((h) => hasPermission(h, false)))).every(Boolean)) void this.resumeSource(s, false);
        else waiting.push(s);
      }
      return waiting;
    })();
    return this.loading;
  }
  /** Must be called from a click when permission has to be asked for. */
  async resumeSource(s: Source, ask: boolean) {
    for (const h of s.handles) if (!(await hasPermission(h, ask))) return false;
    const out: Picked[] = [];
    for (const h of s.handles) await walkHandle(h, [], out);
    if (out.length) this.add(out, s.parentId, { resume: true });
    else void clearSources();
    return true;
  }
  async resumeSources(list: Source[]) { let ok = true; for (const s of list) ok = (await this.resumeSource(s, true)) && ok; return ok; }

  private findActive(id: string) { for (const it of this.active) if (it.id === id) return it; return undefined; }
  pause(it: UpItem | string) {
    const item = typeof it === 'string' ? this.findActive(it) : it;
    if (!item || !['queued', 'preparing', 'uploading'].includes(item.status)) return;
    item.status = 'paused'; item.speed = 0; this.pausedSet.add(item);
    this.abortXhrs(item.id); this.schedule();
  }
  resume(id: string) {
    const it = this.findActive(id) ?? [...this.pausedSet, ...this.failedSet].find((x) => x.id === id);
    if (!it || (it.status !== 'paused' && it.status !== 'error')) return;
    this.requeue(it);
  }
  private requeue(it: UpItem) {
    this.pausedSet.delete(it); this.failedSet.delete(it);
    it.status = 'queued'; it.error = undefined;
    this.queueFor(it).push(it);
    this.pump(); this.schedule();
  }
  private queueFor(it: UpItem) { return it.size <= TINY_MAX ? this.tinyQ : it.size <= QUICK_MAX ? this.smallQ : this.bigQ; }
  async cancel(id: string) {
    const it = this.findActive(id) ?? [...this.pausedSet, ...this.failedSet].find((x) => x.id === id);
    if (!it) return;
    const uploadId = it.uploadId;
    this.finishItem(it, 'canceled');
    this.abortXhrs(id);
    if (uploadId) await api(`/uploads/${uploadId}`, { method: 'DELETE' }).catch(() => {});
  }
  /** Stops EVERYTHING: queued files are dropped, in-flight requests aborted, half-sent big uploads deleted on the server. */
  async cancelAll() {
    const partial: string[] = [];
    for (const it of this.active) if (it.uploadId) partial.push(it.uploadId);
    for (const it of [...this.pausedSet, ...this.failedSet]) if (it.uploadId) partial.push(it.uploadId);
    this.holdQueued = false; this.resumeMode = false;
    // drop everything that hasn't started (O(1) each; no per-file UI work)
    this.tinyQ = new Fifo<UpItem>(); this.smallQ = new Fifo<UpItem>(); this.bigQ = new Fifo<UpItem>();
    for (const it of this.active) { it.status = 'canceled'; it.file = null; }
    for (const c of this.carriers) c.status = 'canceled';
    for (const id of [...this.xhrs.keys()]) this.abortXhrs(id);
    this.active.clear(); this.pausedSet.clear(); this.failedSet.clear();
    this.recent = []; this.total = 0; this.done = 0; this.canceled = 0; this.totalBytes = 0; this.doneBytes = 0; this.canceledBytes = 0;
    this.globalSpeed = 0; this.lastBytes.clear(); this.interrupted = null;
    try { localStorage.removeItem('objectbox:upload-session'); } catch { /* */ }
    void clearSources();
    this.build();
    await api('/uploads', { method: 'DELETE' }).catch(() => {}); // also sweeps unfinished uploads left over from earlier sessions
    void partial;
    window.dispatchEvent(new Event('objectbox:usage'));
  }
  pauseAll() {
    for (const it of [...this.active]) this.pause(it);
    // queued (not started) items: flag them so pump() skips them; they're counted as paused
    this.holdQueued = true; this.schedule();
  }
  resumeAll() {
    this.holdQueued = false;
    for (const it of [...this.pausedSet]) this.requeue(it);
    this.pump(); this.schedule();
  }
  retryFailed() { for (const it of [...this.failedSet]) this.requeue(it); }
  clearFinished() {
    this.recent = []; this.done = 0;
    this.total = this.active.size + this.tinyQ.length + this.smallQ.length + this.bigQ.length + this.failedSet.size + this.pausedSet.size;
    this.totalBytes = this.doneBytes = this.canceledBytes = 0; this.canceled = 0;
    if (!this.isLive() && this.failedSet.size === 0 && this.pausedSet.size === 0) this.total = 0;
    this.build();
  }
  private holdQueued = false;

  /* ── scheduling ── */
  private pump() {
    if (this.holdQueued) return;
    while (this.runningTiny < TINY_PARALLEL) {
      const batch = this.takeBatch(); if (!batch.length) break;
      this.runningTiny++; void this.startBatch(batch);
    }
    while (this.tinyQ.length === 0 && this.runningSmall < SMALL_PARALLEL) { const it = this.nextFrom(this.smallQ); if (!it) break; this.runningSmall++; void this.start(it, true); }
    // big files only start once every small file has been handed out
    while (this.tinyQ.length === 0 && this.smallQ.length === 0 && this.runningBig < BIG_PARALLEL) { const it = this.nextFrom(this.bigQ); if (!it) break; this.runningBig++; void this.start(it, false); }
  }
  private takeBatch(): UpItem[] {
    const out: UpItem[] = []; let bytes = 0;
    while (out.length < BATCH_FILES && bytes < BATCH_BYTES) {
      const it = this.nextFrom(this.tinyQ); if (!it) break;
      it.status = 'uploading'; this.active.add(it); out.push(it); bytes += it.size;
    }
    return out;
  }
  /** Asks the server which files are already stored (by folder + name + size). */
  private async existing(items: { parentId: string | null; name: string; size: number }[]): Promise<boolean[]> {
    try {
      const r = await this.slot(() => api<{ exists: boolean[] }>('/uploads/exists', { body: { items } }));
      return r.exists;
    } catch { return items.map(() => false); }
  }
  private async startBatch(batch: UpItem[]) {
    this.schedule();
    const carrier = { id: `b${++this.seq}`, status: 'uploading' } as UpItem; // lets retry()/putJson() treat the batch as one unit
    this.carriers.add(carrier);
    try {
      const parents = await Promise.all(batch.map((it) => this.ensureFolder(it.parentId, it.relDir)));
      if (this.resumeMode) {
        const ex = await this.existing(batch.map((it, i) => ({ parentId: parents[i]!, name: it.name, size: it.size })));
        batch.forEach((it, i) => { if (ex[i]) { it.uploaded = it.size; this.finishItem(it, 'done'); this.doneListeners.forEach((l) => l({} as Node)); } });
      }
      const todo = batch.filter((it) => it.status === 'uploading');
      if (!todo.length) return;
      const parts: BlobPart[] = [];
      const enc = new TextEncoder();
      const pmap = new Map(batch.map((it, i) => [it.id, parents[i]!]));
      todo.forEach((it) => {
        const i = batch.indexOf(it);
        const h = enc.encode(JSON.stringify({ parentId: pmap.get(it.id) ?? parents[i], name: it.name, size: it.size }));
        const len = new Uint8Array(4); new DataView(len.buffer).setUint32(0, h.length);
        parts.push(len, h, it.file!);
      });
      const body = new Blob(parts);
      const r = await this.retry(carrier, () => this.slot(() => this.putJson<{ results: ({ node: Node } | { error: string })[] }>(carrier, '/api/uploads/bulk', body, undefined, () => {})));
      todo.forEach((it, i) => {
        const res = r.results[i];
        if (res && 'node' in res) { it.uploaded = it.size; const f = it.file; this.finishItem(it, 'done'); this.doneListeners.forEach((l) => l(res.node)); void f; }
        else this.finishItem(it, 'error', (res as { error: string } | undefined)?.error ?? 'Upload failed');
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Upload failed';
      for (const it of batch) if (it.status === 'uploading') this.finishItem(it, 'error', msg);
    } finally {
      this.runningTiny--; this.carriers.delete(carrier);
      for (const it of batch) this.active.delete(it);
      this.pump(); this.schedule();
    }
  }
  private nextFrom(q: Fifo<UpItem>): UpItem | undefined {
    for (;;) {
      const it = q.shift();
      if (!it) return undefined;
      if (it.status === 'queued') return it; // skip anything paused/canceled/duplicated while waiting
    }
  }
  private async start(it: UpItem, small: boolean) {
    it.status = 'preparing'; this.active.add(it); this.schedule();
    try { await (small ? this.runQuick(it) : this.runChunked(it)); }
    catch (e) {
      const st = it.status as UpStatus;
      if (st !== 'paused' && st !== 'canceled') this.finishItem(it, 'error', e instanceof Error ? e.message : 'Upload failed');
    } finally {
      if (small) this.runningSmall--; else this.runningBig--;
      this.active.delete(it);
      this.lastBytes.delete(it.id);
      this.pump(); this.schedule();
    }
  }

  private finishItem(it: UpItem, status: 'done' | 'error' | 'canceled', error?: string) {
    if (status !== 'canceled' && it.status === 'canceled') return; // a late response from a request that was cancelled
    this.active.delete(it); this.pausedSet.delete(it);
    it.status = status; it.error = error; it.speed = 0;
    if (status === 'done') {
      this.done++; this.doneBytes += it.size; it.uploaded = it.size; it.file = null;
      this.recent.unshift(it); if (this.recent.length > 6) this.recent.pop();
      this.failedSet.delete(it);
    } else if (status === 'canceled') {
      this.canceled++; this.canceledBytes += it.size; it.file = null; this.failedSet.delete(it);
    } else this.failedSet.add(it);
    this.schedule();
  }

  private abortXhrs(id: string) { this.xhrs.get(id)?.forEach((x) => x.abort()); this.xhrs.delete(id); }
  private alive = (it: UpItem) => it.status === 'uploading' || it.status === 'preparing';

  private tick() {
    const now = performance.now();
    let sum = 0, any = false;
    for (const it of this.active) {
      if (it.status !== 'uploading') continue;
      any = true; sum += it.uploaded;
      const prev = this.lastBytes.get(it.id);
      if (prev) { const inst = Math.max(0, ((it.uploaded - prev.b) / (now - prev.t)) * 1000); it.speed = it.speed ? it.speed * 0.6 + inst * 0.4 : inst; }
      this.lastBytes.set(it.id, { t: now, b: it.uploaded });
    }
    const totalNow = this.doneBytes + sum;
    if (this.lastTotal.t) {
      const inst = Math.max(0, ((totalNow - this.lastTotal.b) / (now - this.lastTotal.t)) * 1000);
      this.globalSpeed = this.globalSpeed ? this.globalSpeed * 0.7 + inst * 0.3 : inst;
    }
    this.lastTotal = { t: now, b: totalNow };
    if (!any && !this.isLive()) this.globalSpeed = 0;
    if (this.total > 0) this.schedule();
  }

  /* ── helpers ── */
  private async slot<T>(fn: () => Promise<T>): Promise<T> {
    await this.net.acquire();
    try { return await fn(); } finally { this.net.release(); }
  }
  /** Retries network errors, 429 and 5xx with backoff. Aborts immediately if the item was paused/canceled. */
  private async retry<T>(it: UpItem, fn: () => Promise<T>): Promise<T> {
    for (let a = 0; ; a++) {
      try { return await fn(); }
      catch (e) {
        if (!this.alive(it)) throw e;
        const status = e instanceof ApiError ? e.status : 0;
        const retriable = status === 0 || status === 408 || status === 429 || status >= 500;
        if (!retriable || a >= MAX_RETRIES) throw e;
        await sleep(Math.min(10_000, 500 * 2 ** a) + Math.random() * 400);
      }
    }
  }
  private ensureFolder(parentId: string | null, relDir: string[]): Promise<string | null> {
    if (!relDir.length) return Promise.resolve(parentId);
    const key = `${parentId ?? 'root'}/${relDir.join('/')}`;
    let p = this.folderCache.get(key);
    if (!p) {
      p = this.slot(() => api<{ id: string }>('/folders/ensure', { body: { parentId, path: relDir } })).then((r) => r.id);
      p.catch(() => this.folderCache.delete(key));
      this.folderCache.set(key, p);
    }
    return p;
  }

  /* ── small files: ONE request each ── */
  private async runQuick(it: UpItem) {
    const parent = await this.retry(it, () => this.ensureFolder(it.parentId, it.relDir));
    if (!this.alive(it)) return;
    if (this.resumeMode && (await this.existing([{ parentId: parent, name: it.name, size: it.size }]))[0]) { it.uploaded = it.size; this.finishItem(it, 'done'); this.doneListeners.forEach((l) => l({} as Node)); return; }
    it.status = 'uploading'; this.schedule();
    const qs = new URLSearchParams({ name: it.name, size: String(it.size) });
    if (parent) qs.set('parentId', parent);
    const { node } = await this.retry(it, () => this.slot(async () => {
      if (!this.alive(it)) throw new ApiError(0, 'aborted');
      return this.putJson<{ node: Node }>(it, `/api/uploads/quick?${qs}`, it.file!, undefined, (n) => { it.uploaded = n; this.schedule(); });
    }));
    this.complete(it, node);
  }

  /* ── big files: parallel resumable chunks ── */
  private async runChunked(it: UpItem) {
    const parent = await this.retry(it, () => this.ensureFolder(it.parentId, it.relDir));
    if (!this.alive(it)) return;
    const init = await this.retry(it, () => this.slot(() => api<{ uploadId: string; chunkSize: number; totalChunks: number; received: number[]; resumed: boolean; exists?: boolean; node?: Node }>('/uploads', {
      body: { parentId: parent, name: it.name, size: it.size, fingerprint: `${it.name}:${it.size}:${it.file!.lastModified}` },
    })));
    if (init.exists && init.node) { this.complete(it, init.node); return; } // already stored (e.g. finished before a reload)
    it.uploadId = init.uploadId;
    const done = new Set(init.received);
    const sizeOf = (i: number) => Math.min(init.chunkSize, it.size - i * init.chunkSize);
    let completedBytes = [...done].reduce((s, i) => s + sizeOf(i), 0);
    if (it.status !== 'preparing') return; // paused/canceled while initializing
    it.status = 'uploading'; it.resumed = init.resumed; it.uploaded = completedBytes; this.schedule();
    this.lastBytes.delete(it.id);

    const queue = Array.from({ length: init.totalChunks }, (_, i) => i).filter((i) => !done.has(i));
    const inflight = new Map<number, number>();
    const recompute = () => { let x = completedBytes; inflight.forEach((v) => (x += v)); it.uploaded = x; this.schedule(); };
    let failure: unknown = null;

    const worker = async () => {
      while (this.alive(it) && !failure) {
        const idx = queue.shift();
        if (idx === undefined) return;
        try {
          await this.sendChunk(it, init.uploadId, idx, init.chunkSize, (loaded) => { inflight.set(idx, loaded); recompute(); });
          inflight.delete(idx); completedBytes += sizeOf(idx); recompute();
        } catch (e) {
          inflight.delete(idx);
          if (!this.alive(it)) return;
          failure = e;
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(CHUNKS_PER_FILE, Math.max(1, queue.length)) }, worker));
    if (!this.alive(it)) return;
    if (failure) throw failure;

    it.status = 'finalizing'; it.uploaded = it.size; this.schedule();
    const { node } = await this.retry({ ...it, status: 'uploading' } as UpItem, () => this.slot(() => api<{ node: Node }>(`/uploads/${init.uploadId}/complete`, { body: {} })));
    this.complete(it, node);
  }

  private complete(it: UpItem, node: Node) {
    const file = it.file;
    this.finishItem(it, 'done');
    this.doneListeners.forEach((l) => l(node));
    if (file && this.total <= THUMB_LIMIT_FILES) void this.thumb(file, node);
  }

  private async sendChunk(it: UpItem, uploadId: string, idx: number, chunkSize: number, onProgress: (loaded: number) => void) {
    const start = idx * chunkSize;
    const blob = it.file!.slice(start, Math.min(it.size, start + chunkSize));
    let sum: string | undefined;
    if (globalThis.crypto?.subtle) sum = hex(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()));
    for (let attempt = 0; ; attempt++) {
      try {
        await this.slot(async () => {
          if (!this.alive(it)) throw new ApiError(0, 'aborted');
          await this.putJson<unknown>(it, `/api/uploads/${uploadId}/chunks/${idx}`, blob, sum, onProgress);
        });
        return;
      } catch (e) {
        onProgress(0);
        if (!this.alive(it)) throw e;
        const status = e instanceof ApiError ? e.status : 0;
        const fatal = status >= 400 && status < 500 && ![408, 429].includes(status) && !/corrupted/.test((e as Error).message);
        if (fatal || attempt >= MAX_RETRIES) throw e;
        await sleep(Math.min(8000, 400 * 2 ** attempt) + Math.random() * 300);
      }
    }
  }

  private putJson<T>(it: UpItem, url: string, blob: Blob, sum: string | undefined, onProgress: (n: number) => void) {
    return new Promise<T>((resolve, reject) => {
      const x = new XMLHttpRequest();
      let set = this.xhrs.get(it.id);
      if (!set) this.xhrs.set(it.id, (set = new Set()));
      set.add(x);
      x.open(url.includes('/quick') || url.includes('/bulk') ? 'POST' : 'PUT', url);
      x.withCredentials = true;
      x.setRequestHeader('X-ObjectBox', '1');
      x.setRequestHeader('Content-Type', 'application/octet-stream');
      if (sum) x.setRequestHeader('X-Chunk-SHA256', sum);
      x.upload.onprogress = (e) => onProgress(e.loaded);
      x.onload = () => {
        set!.delete(x);
        let body: unknown = null;
        try { body = JSON.parse(x.responseText); } catch { /* empty */ }
        if (x.status >= 200 && x.status < 300) return resolve(body as T);
        if (x.status === 401) location.href = '/login';
        reject(new ApiError(x.status, (body as { error?: string } | null)?.error ?? `Upload failed (${x.status})`));
      };
      x.onerror = () => { set!.delete(x); reject(new ApiError(0, 'Network error')); };
      x.onabort = () => { set!.delete(x); reject(new ApiError(0, 'aborted')); };
      x.ontimeout = () => { set!.delete(x); reject(new ApiError(0, 'Timed out')); };
      x.send(blob);
    });
  }

  /** Generate + upload a thumbnail for an already-stored image (older uploads / skipped during bulk uploads). */
  async ensureThumb(node: Node) {
    try {
      await this.net.acquire();
      let blob: Blob;
      try { const r = await fetch(contentUrl(node.id), { credentials: 'same-origin' }); if (!r.ok) return; blob = await r.blob(); }
      finally { this.net.release(); }
      await this.thumb(new File([blob], node.name), node);
    } catch { /* best effort */ }
  }

  /* client-side thumbnails keep the server light */
  private async thumb(file: File, node: Node) {
    try {
      let canvas: HTMLCanvasElement | null = null;
      if (node.category === 'images' && file.size < 80 * 1024 * 1024 && !/svg|tiff/.test(node.mime ?? '')) {
        const src = isHeicName(node.name, node.mime) ? await heicToJpeg(file, 0.7) : file;
        const bmp = await createImageBitmap(src);
        canvas = this.draw(bmp, bmp.width, bmp.height);
        bmp.close();
      } else if (node.category === 'videos') {
        canvas = await this.videoFrame(file);
      }
      if (!canvas) return;
      const blob: Blob | null = await new Promise((r) => canvas!.toBlob(r, 'image/webp', 0.78));
      if (!blob || blob.type !== 'image/webp') return;
      await this.slot(() => fetch(`/api/files/${node.id}/thumb`, { method: 'POST', credentials: 'same-origin', headers: { 'X-ObjectBox': '1', 'Content-Type': 'application/octet-stream' }, body: blob }));
      this.doneListeners.forEach((l) => l({ ...node, hasThumb: true }));
    } catch { /* thumbnails are best-effort */ }
  }
  private draw(src: CanvasImageSource, w: number, h: number) {
    const s = Math.min(1, 360 / Math.max(w, h));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * s)); c.height = Math.max(1, Math.round(h * s));
    c.getContext('2d')!.drawImage(src, 0, 0, c.width, c.height);
    return c;
  }
  private videoFrame(file: File): Promise<HTMLCanvasElement | null> {
    return new Promise((resolve) => {
      const v = document.createElement('video');
      const url = URL.createObjectURL(file);
      const done = (c: HTMLCanvasElement | null) => { URL.revokeObjectURL(url); v.remove(); resolve(c); };
      const t = setTimeout(() => done(null), 8000);
      v.muted = true; v.preload = 'metadata'; v.src = url;
      v.onloadeddata = () => { v.currentTime = Math.min(1, (v.duration || 2) / 3); };
      v.onseeked = () => { clearTimeout(t); done(v.videoWidth ? this.draw(v, v.videoWidth, v.videoHeight) : null); };
      v.onerror = () => { clearTimeout(t); done(null); };
    });
  }
}

export const uploader = new Manager();
export const useUploads = () => useSyncExternalStore(uploader.subscribe, uploader.getSnapshot, () => EMPTY);

/* ───────── picking files / folders (incl. drag & drop of whole directory trees) ───────── */
export function fromInput(files: FileList | null): Picked[] {
  if (!files) return [];
  const out: Picked[] = new Array(files.length);
  for (let i = 0; i < files.length; i++) {
    const file = files[i]!;
    const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath;
    out[i] = { file, relDir: rel ? rel.split('/').slice(0, -1) : [] };
  }
  return out;
}

export async function fromDrop(dt: DataTransfer): Promise<Picked[]> {
  const out: Picked[] = [];
  // handles must be requested synchronously, while the drop event is still alive
  const hp = canPersist() ? [...dt.items].map((i) => (i as DataTransferItem & { getAsFileSystemHandle?: () => Promise<FileSystemHandle | null> }).getAsFileSystemHandle?.()) : [];
  const entries = [...dt.items].map((i) => i.webkitGetAsEntry?.()).filter(Boolean) as FileSystemEntry[];
  if (!entries.length) return [...dt.files].map((file) => ({ file, relDir: [] }));
  const readAll = (r: FileSystemDirectoryReader) => new Promise<FileSystemEntry[]>((res, rej) => {
    const acc: FileSystemEntry[] = [];
    const next = () => r.readEntries((b) => (b.length ? (acc.push(...b), next()) : res(acc)), rej);
    next();
  });
  const walk = async (e: FileSystemEntry, dir: string[]): Promise<void> => {
    if (e.isFile) {
      const file = await new Promise<File>((res, rej) => (e as FileSystemFileEntry).file(res, rej));
      out.push({ file, relDir: dir });
    } else if (e.isDirectory) {
      const kids = await readAll((e as FileSystemDirectoryEntry).createReader());
      const sub = [...dir, e.name];
      const files = kids.filter((k) => k.isFile), dirs = kids.filter((k) => k.isDirectory);
      for (let i = 0; i < files.length; i += 64) await Promise.all(files.slice(i, i + 64).map((k) => walk(k, sub))); // parallel batches
      for (const d of dirs) await walk(d, sub);
    }
  };
  for (const e of entries) await walk(e, []);
  const handles = (await Promise.all(hp.map((p) => p?.catch(() => null)))).filter(Boolean) as FileSystemHandle[];
  return handles.length ? withHandles(out, handles) : out;
}


/* ───────── File System Access: pickers + handle walking (HTTPS only) ───────── */
async function walkHandle(h: FileSystemHandle, relDir: string[], out: Picked[]): Promise<void> {
  try {
    if (h.kind === 'file') { out.push({ file: await (h as FileSystemFileHandle).getFile(), relDir }); return; }
    const dir = h as FileSystemDirectoryHandle;
    const sub = [...relDir, dir.name];
    const files: FileSystemFileHandle[] = [], dirs: FileSystemDirectoryHandle[] = [];
    for await (const [, k] of (dir as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()) (k.kind === 'file' ? files : dirs).push(k as never);
    for (let i = 0; i < files.length; i += 64) await Promise.all(files.slice(i, i + 64).map((f) => f.getFile().then((file) => { out.push({ file, relDir: sub }); }, () => { /* removed since */ })));
    for (const d of dirs) await walkHandle(d, sub, out);
  } catch { /* unreadable / removed: skip */ }
}
const withHandles = (picked: Picked[], handles: FileSystemHandle[]) => Object.assign(picked, { handles: handles as H[] });
type Win = Window & { showOpenFilePicker(o?: object): Promise<FileSystemFileHandle[]>; showDirectoryPicker(o?: object): Promise<FileSystemDirectoryHandle> };
export async function pickFiles(): Promise<Picked[]> {
  const hs = await (window as unknown as Win).showOpenFilePicker({ multiple: true });
  const out: Picked[] = []; for (const h of hs) await walkHandle(h, [], out);
  return withHandles(out, hs);
}
export async function pickFolder(): Promise<Picked[]> {
  const h = await (window as unknown as Win).showDirectoryPicker({ mode: 'read' });
  const out: Picked[] = []; await walkHandle(h, [], out);
  return withHandles(out, [h]);
}
