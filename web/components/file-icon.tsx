import { Archive, Code2, File as FileIcon, FileText, Folder, Image as ImageIcon, Music, Package, Video } from 'lucide-react';
import clsx from 'clsx';

export const CATS = [
  { id: 'images', label: 'Images', icon: ImageIcon, grad: 'from-pink-500 to-rose-500', text: 'text-pink-600' },
  { id: 'videos', label: 'Videos', icon: Video, grad: 'from-cyan-500 to-indigo-500', text: 'text-indigo-600' },
  { id: 'audio', label: 'Audio', icon: Music, grad: 'from-amber-400 to-orange-500', text: 'text-amber-600' },
  { id: 'documents', label: 'Documents', icon: FileText, grad: 'from-sky-400 to-blue-500', text: 'text-sky-600' },
  { id: 'archives', label: 'Archives', icon: Archive, grad: 'from-orange-400 to-red-500', text: 'text-orange-600' },
  { id: 'apps', label: 'Apps', icon: Package, grad: 'from-violet-500 to-fuchsia-500', text: 'text-violet-600' },
  { id: 'code', label: 'Code', icon: Code2, grad: 'from-emerald-400 to-teal-500', text: 'text-emerald-600' },
  { id: 'other', label: 'Other', icon: FileIcon, grad: 'from-slate-400 to-slate-600', text: 'text-slate-500' },
] as const;
export const catOf = (id?: string | null) => CATS.find((c) => c.id === id) ?? CATS[CATS.length - 1];

export function NodeIcon({ kind, category, size = 40, className }: { kind: 'file' | 'folder'; category?: string | null; size?: number; className?: string }) {
  if (kind === 'folder') return <FolderArt size={size} className={className} />;
  const c = catOf(category);
  const I = c.icon;
  return (
    <div style={{ width: size, height: size }} className={clsx('grid place-items-center rounded-xl bg-gradient-to-br shadow-lg shadow-slate-400/30', c.grad, className)}>
      <I size={size * 0.5} className="text-snow drop-shadow" />
    </div>
  );
}

/** Finder-style folder: tabbed back panel, a sheet of paper peeking out, glossy front. */
export function FolderArt({ size = 64, className }: { size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 128 104" width={size * 1.2} height={size * 0.97} className={clsx('drop-shadow-[0_6px_10px_rgba(30,110,200,0.35)]', className)} aria-hidden>
      <defs>
        <linearGradient id="hf-back" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#59b8f8" /><stop offset="1" stopColor="#2d8ae0" /></linearGradient>
        <linearGradient id="hf-front" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#a6e0ff" /><stop offset="0.55" stopColor="#62c0fb" /><stop offset="1" stopColor="#3ba3f1" /></linearGradient>
      </defs>
      <path d="M8 14a8 8 0 0 1 8-8h26c3 0 5.6 1.2 7.5 3.4L56 17h56a8 8 0 0 1 8 8v65a8 8 0 0 1-8 8H16a8 8 0 0 1-8-8z" fill="url(#hf-back)" />
      <rect x="15" y="21" width="98" height="46" rx="5" fill="#fff" opacity="0.92" />
      <rect x="15" y="21" width="98" height="46" rx="5" fill="none" stroke="#bfe3ff" strokeWidth="1" />
      <path d="M8 37a8 8 0 0 1 8-8h96a8 8 0 0 1 8 8v53a8 8 0 0 1-8 8H16a8 8 0 0 1-8-8z" fill="url(#hf-front)" />
      <path d="M16.5 29.6h95" stroke="#fff" strokeOpacity="0.7" strokeWidth="1.2" strokeLinecap="round" />
      <path d="M8 90a8 8 0 0 0 8 8h96a8 8 0 0 0 8-8v-6c0 0-30 3-56 3S8 84 8 84z" fill="#2b86de" opacity="0.18" />
    </svg>
  );
}
