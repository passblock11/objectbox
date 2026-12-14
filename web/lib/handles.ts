'use client';
/**
 * Upload sources survive a page reload via the File System Access API (Chrome / Edge, HTTPS only):
 * the *handles* of the picked files/folders are stored in IndexedDB, so after a reload the app can read the files again
 * without the user re-picking them. (Plain-HTTP pages can't do this, which is why the app falls back to "Continue upload".)
 */
export interface Perm { queryPermission(o: { mode: 'read' }): Promise<PermissionState>; requestPermission(o: { mode: 'read' }): Promise<PermissionState> }
export type H = FileSystemHandle & Perm;
export interface Source { id: string; handles: H[]; parentId: string | null; at: number }

export const canPersist = () => typeof window !== 'undefined' && window.isSecureContext && 'showDirectoryPicker' in window && 'indexedDB' in window;

const open = () => new Promise<IDBDatabase>((res, rej) => {
  const r = indexedDB.open('objectbox-uploads', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('sources', { keyPath: 'id' });
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
});
const withStore = async <T,>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> => {
  const db = await open();
  return new Promise((res, rej) => {
    const tx = db.transaction('sources', mode); const rq = fn(tx.objectStore('sources'));
    tx.oncomplete = () => { db.close(); res(rq ? (rq as IDBRequest<T>).result : undefined); };
    tx.onerror = () => { db.close(); rej(tx.error); };
  });
};
export const saveSource = (s: Source) => withStore('readwrite', (st) => { st.put(s); }).catch(() => {});
export const listSources = async () => ((await withStore<Source[]>('readonly', (st) => st.getAll()).catch(() => undefined)) ?? []);
export const clearSources = () => withStore('readwrite', (st) => { st.clear(); }).catch(() => {});

export async function hasPermission(h: H, ask: boolean) {
  const o = { mode: 'read' as const };
  try {
    if ((await h.queryPermission(o)) === 'granted') return true;
    return ask && (await h.requestPermission(o)) === 'granted';
  } catch { return false; }
}
