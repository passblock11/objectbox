'use client';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { CheckCircle2, Info, XCircle } from 'lucide-react';
import { api, type User } from './api';

/* ───── toasts ───── */
interface Toast { id: number; kind: 'ok' | 'err' | 'info'; text: string }
const ToastCtx = createContext<(kind: Toast['kind'], text: string) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [list, setList] = useState<Toast[]>([]);
  const n = useRef(0);
  const push = useCallback((kind: Toast['kind'], text: string) => {
    const id = ++n.current;
    setList((l) => [...l.slice(-3), { id, kind, text }]);
    setTimeout(() => setList((l) => l.filter((t) => t.id !== id)), 4200);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="fixed bottom-28 left-1/2 lg:bottom-5 z-[100] flex -translate-x-1/2 flex-col items-center gap-2" role="status" aria-live="polite">
        {list.map((t) => (
          <div key={t.id} className="glass-strong animate-pop flex items-center gap-2.5 rounded-2xl px-4 py-2.5 text-sm shadow-2xl shadow-slate-400/30">
            {t.kind === 'ok' ? <CheckCircle2 size={16} className="text-emerald-600" /> : t.kind === 'err' ? <XCircle size={16} className="text-rose-600" /> : <Info size={16} className="text-cyan-600" />}
            {t.text}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

/* ───── auth ───── */
interface AuthState { user: User; refresh: () => Promise<void>; logout: () => Promise<void> }
const AuthCtx = createContext<AuthState | null>(null);
export const useAuth = () => useContext(AuthCtx)!;

export function AuthProvider({ children }: { children: (ready: boolean) => ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const refresh = useCallback(async () => {
    try { setUser((await api<{ user: User }>('/auth/me')).user); }
    catch { location.href = '/login'; }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  const logout = useCallback(async () => { await api('/auth/logout', { method: 'POST', body: {} }).catch(() => {}); location.href = '/login'; }, []);
  if (!user) return <>{children(false)}</>;
  return <AuthCtx.Provider value={{ user, refresh, logout }}>{children(true)}</AuthCtx.Provider>;
}

/* ───── tiny event bus so any page can ask the shell to refresh the usage meter ───── */
export const pokeUsage = () => window.dispatchEvent(new Event('objectbox:usage'));
