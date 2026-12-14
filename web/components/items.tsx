'use client';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check, MoreHorizontal, Star } from 'lucide-react';
import clsx from 'clsx';
import { thumbUrl, type Node } from '@/lib/api';
import { ago, bytes } from '@/lib/format';
import { NodeIcon, catOf } from './file-icon';

export interface ItemHandlers {
  onClick: (n: Node, e: React.MouseEvent) => void;
  onCheck: (n: Node) => void;
  onMenu: (n: Node, x: number, y: number) => void;
  onStar: (n: Node) => void;
  onDragStart: (n: Node, e: React.DragEvent) => void;
  onDropMove: (folder: Node, e: React.DragEvent) => void;
}
interface Props extends ItemHandlers { n: Node; selected: boolean; index: number; trashView: boolean }

const isInternalDrag = (e: React.DragEvent) => [...e.dataTransfer.types].includes('application/x-objectbox');

function useDropTarget(n: Node, onDropMove: ItemHandlers['onDropMove']) {
  const [over, setOver] = useState(false);
  if (n.kind !== 'folder') return { over: false, props: {} };
  return {
    over,
    props: {
      onDragOver: (e: React.DragEvent) => { if (isInternalDrag(e)) { e.preventDefault(); setOver(true); } },
      onDragLeave: () => setOver(false),
      onDrop: (e: React.DragEvent) => { if (isInternalDrag(e)) { e.preventDefault(); e.stopPropagation(); setOver(false); onDropMove(n, e); } },
    },
  };
}

export function GridCard({ n, selected, index, trashView, ...h }: Props) {
  const drop = useDropTarget(n, h.onDropMove);
  const c = catOf(n.category);
  const isFolder = n.kind === 'folder';
  return (
    <div
      {...drop.props}
      draggable={!trashView}
      onDragStart={(e) => h.onDragStart(n, e)}
      onClick={(e) => h.onClick(n, e)}
      onContextMenu={(e) => { e.preventDefault(); h.onMenu(n, e.clientX, e.clientY); }}
      style={{ animationDelay: `${Math.min(index, 24) * 18}ms` }}
      className={clsx('group spot animate-rise relative cursor-pointer select-none rounded-2xl transition duration-200',
        isFolder ? 'p-2 hover:bg-white/[0.07]' : 'glass overflow-hidden hover:-translate-y-0.5 hover:border-white/20 hover:bg-white/[0.07] hover:shadow-xl hover:shadow-sky-400/25',
        selected && (isFolder ? 'bg-cyan-500/15 ring-2 ring-cyan-400/50' : '!border-cyan-400/80 !bg-cyan-500/15 ring-2 ring-cyan-400/40'), drop.over && '!bg-amber-300/20 ring-2 ring-amber-400/60 scale-[1.03]')}
    >
      <div className={clsx('relative grid aspect-[4/3] place-items-center', !isFolder && 'overflow-hidden bg-sky-100/60')}>
        {n.hasThumb ? <img src={thumbUrl(n.id)} alt="" loading="lazy" draggable={false} className="size-full object-cover transition duration-500 group-hover:scale-105" />
          : <NodeIcon kind={n.kind} category={n.category} size={n.kind === 'folder' ? 68 : 60} className="transition group-hover:scale-110" />}
        {n.kind === 'file' && <span className={clsx('absolute bottom-2 left-2 rounded-md bg-white/90 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider backdrop-blur', c.text)}>{n.name.includes('.') ? n.name.split('.').pop()!.slice(0, 5) : c.label}</span>}
        <button aria-label={selected ? 'Deselect' : 'Select'} onClick={(e) => { e.stopPropagation(); h.onCheck(n); }}
          className={clsx('absolute left-2 top-2 grid size-6 place-items-center rounded-full border transition', selected ? 'grad-bg border-transparent opacity-100' : 'touch-show border-slate-400/60 bg-white/85 opacity-0 backdrop-blur group-hover:opacity-100')}>
          {selected && <Check size={14} strokeWidth={3} />}
        </button>
        <button aria-label="Star" onClick={(e) => { e.stopPropagation(); h.onStar(n); }} className={clsx('absolute right-2 top-2 grid size-7 place-items-center rounded-full bg-white/85 backdrop-blur transition', n.starred ? 'opacity-100' : 'opacity-0 group-hover:opacity-100')}>
          <Star size={14} className={n.starred ? 'fill-amber-300 text-amber-600' : 'text-white/80'} />
        </button>
      </div>
      <div className={clsx('flex items-center gap-1', isFolder ? 'px-1 pt-1' : 'px-3 py-2.5')}>
        <div className={clsx('min-w-0 flex-1', isFolder && 'text-center')}><p className="truncate text-[13px] font-semibold" title={n.name}>{n.name}</p><p className="truncate text-[11px] text-white/45">{n.kind === 'file' ? `${bytes(n.size)} · ` : ''}{ago(n.updatedAt)}</p></div>
        <button aria-label="More" className="touch-show btn btn-icon btn-sm !size-7 !border-transparent !bg-transparent opacity-0 group-hover:opacity-100" onClick={(e) => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); h.onMenu(n, r.left, r.bottom + 4); }}><MoreHorizontal size={16} /></button>
      </div>
    </div>
  );
}

export function ListRow({ n, selected, index, trashView, ...h }: Props) {
  const drop = useDropTarget(n, h.onDropMove);
  return (
    <div
      {...drop.props}
      draggable={!trashView}
      onDragStart={(e) => h.onDragStart(n, e)}
      onClick={(e) => h.onClick(n, e)}
      onContextMenu={(e) => { e.preventDefault(); h.onMenu(n, e.clientX, e.clientY); }}
      style={{ animationDelay: `${Math.min(index, 20) * 12}ms` }}
      className={clsx('group animate-rise grid cursor-pointer select-none grid-cols-[auto_1fr_auto] items-center gap-3 border-b border-white/5 px-3 py-2 transition last:border-0 hover:bg-white/[0.06] sm:grid-cols-[auto_1fr_7rem_9rem_auto]',
        selected && '!bg-cyan-500/15', drop.over && '!bg-amber-300/15')}
    >
      <button aria-label="Select" onClick={(e) => { e.stopPropagation(); h.onCheck(n); }} className="relative">
        {n.hasThumb ? <img src={thumbUrl(n.id)} alt="" loading="lazy" draggable={false} className="size-10 rounded-xl object-cover shadow-md shadow-slate-400/30" /> : <NodeIcon kind={n.kind} category={n.category} size={40} />}
        {selected && <span className="grad-bg absolute inset-0 grid place-items-center rounded-xl"><Check size={18} strokeWidth={3} /></span>}
      </button>
      <div className="min-w-0"><p className="flex items-center gap-2 truncate text-sm font-semibold">{n.name}{n.starred && <Star size={12} className="shrink-0 fill-amber-300 text-amber-600" />}{n.shared && <span className="shrink-0 rounded-md bg-sky-400/15 px-1.5 text-[10px] font-bold text-sky-600">LINK</span>}</p><p className="truncate text-[11px] text-white/40 sm:hidden">{n.kind === 'file' ? bytes(n.size) + ' · ' : ''}{ago(n.updatedAt)}</p></div>
      <span className="hidden text-right text-xs tabular-nums text-white/50 sm:block">{n.kind === 'file' ? bytes(n.size) : '—'}</span>
      <span className="hidden text-xs text-white/50 sm:block">{ago(n.updatedAt)}</span>
      <button aria-label="More" className="btn btn-icon btn-sm !border-transparent !bg-transparent opacity-60 group-hover:opacity-100" onClick={(e) => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); h.onMenu(n, r.left - 160, r.bottom + 4); }}><MoreHorizontal size={16} /></button>
    </div>
  );
}

export interface MenuItem { label: string; icon: React.ReactNode; onClick: () => void; danger?: boolean; sep?: boolean }

export function ContextMenu({ x, y, items, onClose }: { x: number; y: number; items: MenuItem[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x, y });
  useLayoutEffect(() => {
    const r = ref.current!.getBoundingClientRect();
    setPos({ x: Math.max(8, Math.min(x, innerWidth - r.width - 8)), y: Math.max(8, Math.min(y, innerHeight - r.height - 8)) });
  }, [x, y]);
  useEffect(() => {
    const close = () => onClose();
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('click', close); window.addEventListener('scroll', close, true); window.addEventListener('keydown', esc); window.addEventListener('resize', close);
    return () => { window.removeEventListener('click', close); window.removeEventListener('scroll', close, true); window.removeEventListener('keydown', esc); window.removeEventListener('resize', close); };
  }, [onClose]);
  return (
    <div ref={ref} style={{ left: pos.x, top: pos.y }} role="menu" onContextMenu={(e) => e.preventDefault()}
      className="glass-strong animate-pop fixed z-[80] w-56 overflow-hidden rounded-2xl p-1.5 shadow-2xl shadow-slate-400/30">
      {items.map((m, i) => (
        <div key={i}>
          {m.sep && <div className="my-1 h-px bg-white/10" />}
          <button role="menuitem" onClick={() => m.onClick()} className={clsx('flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm transition hover:bg-white/10', m.danger && 'text-rose-600 hover:bg-rose-500/15')}>
            <span className="opacity-70">{m.icon}</span>{m.label}
          </button>
        </div>
      ))}
    </div>
  );
}
