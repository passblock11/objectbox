import path from 'node:path';
import fs from 'node:fs/promises';
import { all, get, marks, run, tx, type NodeRow } from './db.js';
import { config } from './config.js';
import { AppError, bad, notFound } from './errors.js';

const EXT: Record<string, [string, string]> = {};
const add = (cat: string, items: Record<string, string>) => { for (const [e, m] of Object.entries(items)) EXT[e] = [cat, m]; };
add('images', { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', svg: 'image/svg+xml', ico: 'image/x-icon', heic: 'image/heic', heif: 'image/heif', tiff: 'image/tiff' });
add('videos', { mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mkv: 'video/x-matroska', avi: 'video/x-msvideo', wmv: 'video/x-ms-wmv', flv: 'video/x-flv' });
add('audio', { mp3: 'audio/mpeg', wav: 'audio/wav', flac: 'audio/flac', aac: 'audio/aac', ogg: 'audio/ogg', m4a: 'audio/mp4', opus: 'audio/ogg' });
add('documents', { pdf: 'application/pdf', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', txt: 'text/plain', md: 'text/plain', rtf: 'application/rtf', csv: 'text/plain', odt: 'application/vnd.oasis.opendocument.text', epub: 'application/epub+zip', pages: 'application/octet-stream', numbers: 'application/octet-stream' });
add('archives', { zip: 'application/zip', rar: 'application/vnd.rar', '7z': 'application/x-7z-compressed', tar: 'application/x-tar', gz: 'application/gzip', tgz: 'application/gzip', bz2: 'application/x-bzip2', xz: 'application/x-xz', iso: 'application/octet-stream', dmg: 'application/octet-stream' });
add('code', Object.fromEntries('js ts tsx jsx json html css scss py go rs java c cpp h hpp sh bash zsh yml yaml toml sql php rb dart kt swift xml ini conf log env lua vue svelte'.split(' ').map((e) => [e, 'text/plain'])));

add('apps', {
  apk: 'application/vnd.android.package-archive', aab: 'application/octet-stream', xapk: 'application/octet-stream', apks: 'application/octet-stream', apkm: 'application/octet-stream',
  ipa: 'application/octet-stream', exe: 'application/octet-stream', msi: 'application/octet-stream', msix: 'application/octet-stream', appx: 'application/octet-stream',
  dmg: 'application/octet-stream', pkg: 'application/octet-stream', deb: 'application/octet-stream', rpm: 'application/octet-stream', appimage: 'application/octet-stream',
  snap: 'application/octet-stream', flatpak: 'application/octet-stream', jar: 'application/java-archive',
});

export const CATEGORIES = ['images', 'videos', 'audio', 'documents', 'archives', 'apps', 'code', 'other'] as const;
export function classify(name: string): { category: string; mime: string } {
  const ext = name.includes('.') ? name.split('.').pop()!.toLowerCase() : '';
  const hit = EXT[ext];
  return hit ? { category: hit[0], mime: hit[1] } : { category: 'other', mime: 'application/octet-stream' };
}

export function cleanName(raw: unknown): string {
  if (typeof raw !== 'string') throw bad('Name required');
  const n = raw.normalize('NFC').trim();
  // eslint-disable-next-line no-control-regex
  if (!n || n.length > 255 || /[\/\\\u0000-\u001f\u007f]/.test(n) || n === '.' || n === '..') throw bad('Invalid name');
  return n;
}

export const blobPath = (id: string) => path.join(config.blobDir, id.slice(0, 2), id);
export const thumbPath = (id: string) => blobPath(id) + '.thumb';

export function owned(userId: string, id: string): NodeRow {
  const n = get<NodeRow>('SELECT * FROM nodes WHERE id=? AND user_id=?', id, userId);
  if (!n) throw notFound();
  return n;
}
export function ownedFolderOrRoot(userId: string, id: string | null | undefined): string | null {
  if (!id || id === 'root') return null;
  const n = owned(userId, id);
  if (n.kind !== 'folder' || n.trashed_at) throw bad('Destination must be a live folder');
  return n.id;
}

export function uniqueName(userId: string, parentId: string | null, name: string): string {
  const taken = (n: string) => !!get('SELECT 1 FROM nodes WHERE user_id=? AND COALESCE(parent_id,\'\')=? AND name=? COLLATE NOCASE AND trashed_at IS NULL', userId, parentId ?? '', n);
  if (!taken(name)) return name;
  const dot = name.lastIndexOf('.');
  const [base, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
  for (let i = 1; i < 10_000; i++) if (!taken(`${base} (${i})${ext}`)) return `${base} (${i})${ext}`;
  throw new AppError(409, 'Too many name collisions');
}

export function descendantIds(id: string): string[] {
  return all<{ id: string }>('WITH RECURSIVE t(id) AS (SELECT id FROM nodes WHERE id=? UNION ALL SELECT n.id FROM nodes n JOIN t ON n.parent_id=t.id) SELECT id FROM t', id).map((r) => r.id);
}
export function pathOf(id: string | null): { id: string; name: string }[] {
  if (!id) return [];
  return all<{ id: string; name: string }>('WITH RECURSIVE t(id,name,parent_id,d) AS (SELECT id,name,parent_id,0 FROM nodes WHERE id=? UNION ALL SELECT n.id,n.name,n.parent_id,d+1 FROM nodes n JOIN t ON n.id=t.parent_id) SELECT id,name FROM t ORDER BY d DESC', id);
}
/** Unfinished chunked uploads: count + the bytes actually received so far (not the full declared size). */
export function pendingUploads(userId: string): { count: number; bytes: number } {
  const r = get<{ n: number; b: number }>('SELECT COUNT(*) n, COALESCE(SUM(MIN(u.size, (SELECT COUNT(*) FROM upload_chunks c WHERE c.upload_id=u.id) * u.chunk_size)),0) b FROM uploads u WHERE u.user_id=?', userId);
  return { count: r?.n ?? 0, bytes: r?.b ?? 0 };
}
export function usedBytes(userId: string): number {
  const a = get<{ s: number }>("SELECT COALESCE(SUM(size),0) s FROM nodes WHERE user_id=? AND kind='file'", userId)!.s;
  return a + pendingUploads(userId).bytes;
}

export function serialize(n: NodeRow) {
  return {
    id: n.id, kind: n.kind, name: n.name, size: n.size, mime: n.mime, category: n.category,
    parentId: n.parent_id, starred: !!n.starred, hasThumb: !!n.has_thumb,
    createdAt: n.created_at, updatedAt: n.updated_at, trashedAt: n.trashed_at,
    shared: !!get('SELECT 1 FROM shares WHERE node_id=?', n.id),
  };
}

/** Permanently remove nodes (+blobs). Caller must have verified ownership. */
export async function purge(ids: string[]) {
  if (!ids.length) return;
  const all_ = new Set<string>();
  for (const id of ids) for (const d of descendantIds(id)) all_.add(d);
  const list = [...all_];
  const files: string[] = [];
  for (let i = 0; i < list.length; i += 500) {
    const part = list.slice(i, i + 500);
    files.push(...all<{ id: string }>(`SELECT id FROM nodes WHERE kind='file' AND id IN (${marks(part.length)})`, ...part).map((r) => r.id));
  }
  // Atomic + crash-safe: rows vanish and the blobs are queued in ONE transaction; files are removed in the background
  // (and picked up again after a restart), so a page reload or server restart can never leave half-deleted data.
  tx(() => {
    for (const id of files) run('INSERT OR IGNORE INTO purge_queue(id) VALUES(?)', id);
    run(`DELETE FROM nodes WHERE id IN (${marks(ids.length)})`, ...ids);
  });
  void drainPurge();
}

let draining = false;
export async function drainPurge() {
  if (draining) return;
  draining = true;
  try {
    for (;;) {
      const batch = all<{ id: string }>('SELECT id FROM purge_queue LIMIT 200').map((r) => r.id);
      if (!batch.length) break;
      for (let i = 0; i < batch.length; i += 25) {
        await Promise.all(batch.slice(i, i + 25).map((id) => Promise.all([fs.rm(blobPath(id), { force: true }), fs.rm(thumbPath(id), { force: true })]).catch(() => {})));
      }
      run(`DELETE FROM purge_queue WHERE id IN (${marks(batch.length)})`, ...batch);
    }
  } finally { draining = false; }
}

/** Files stored before a category existed get moved into it (cheap: only looks at 'other'/'archives'). */
export function reclassifyAll() {
  const rows = all<{ id: string; name: string; category: string; mime: string }>("SELECT id,name,category,mime FROM nodes WHERE kind='file' AND category IN ('other','archives')");
  tx(() => { for (const r of rows) { const c = classify(r.name); if (c.category !== r.category) run('UPDATE nodes SET category=?, mime=? WHERE id=?', c.category, c.mime, r.id); } });
}
