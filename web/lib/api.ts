export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export interface Node {
  id: string; kind: 'file' | 'folder'; name: string; size: number; mime: string | null; category: string | null;
  parentId: string | null; starred: boolean; hasThumb: boolean; createdAt: number; updatedAt: number; trashedAt: number | null; shared: boolean;
}
export interface User { id: string; username: string; role: 'admin' | 'user'; quotaBytes: number; totpEnabled: boolean }
export interface Crumb { id: string; name: string }

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const res = await fetch('/api' + path, {
    method: opts.method ?? (opts.body ? 'POST' : 'GET'),
    credentials: 'same-origin',
    headers: { 'X-ObjectBox': '1', ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    signal: opts.signal,
  });
  let data: any = null;
  try { data = await res.json(); } catch { /* empty body */ }
  if (!res.ok) {
    if (res.status === 401 && typeof window !== 'undefined' && !path.startsWith('/auth/') && !location.pathname.startsWith('/login') && !location.pathname.startsWith('/s/')) location.href = '/login';
    throw new ApiError(res.status, data?.error ?? `Request failed (${res.status})`);
  }
  return data as T;
}

export const contentUrl = (id: string, download = false) => `/api/files/${id}/content${download ? '?download=1' : ''}`;
export const thumbUrl = (id: string) => `/api/files/${id}/thumb`;
export const zipUrl = (ids: string[]) => `/api/zip?ids=${ids.join(',')}`;
