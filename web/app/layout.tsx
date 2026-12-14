import type { Metadata, Viewport } from 'next';
import Script from 'next/script';
import './globals.css';
import { ToastProvider } from '@/lib/ctx';
import { THEME_SCRIPT } from '@/components/theme-toggle';

export const metadata: Metadata = { title: 'ObjectBox — your files, your rules', description: 'Private, encrypted file storage.', robots: { index: false, follow: false },
  icons: { icon: '/icon-192.png', apple: '/apple-icon.png' },
  appleWebApp: { capable: true, title: 'ObjectBox', statusBarStyle: 'black-translucent' } };
export const viewport: Viewport = { themeColor: '#eaf4ff', width: 'device-width', initialScale: 1, viewportFit: 'cover' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning data-theme="light">
      <body>
        <Script id="theme-init" strategy="beforeInteractive">{THEME_SCRIPT}</Script>
        <div className="aurora" aria-hidden><i /><i /><i /></div>
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
