'use client';
import { AuthProvider } from '@/lib/ctx';
import { Shell } from '@/components/shell';
import { Spinner } from '@/components/ui';

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider>
      {(ready) => ready ? <Shell>{children}</Shell> : <div className="grid h-dvh place-items-center"><Spinner size={30} /></div>}
    </AuthProvider>
  );
}
