import { useId } from 'react';

/** The ObjectBox mark: an isometric storage box on a sky-blue gradient tile. Same artwork as /assets/logo.svg. */
export function LogoMark({ size = 36, className }: { size?: number; className?: string }) {
  const k = useId().replace(/[^a-zA-Z0-9]/g, '');
  return (
    <svg width={size} height={size} viewBox="0 0 512 512" className={className} role="img" aria-label="ObjectBox">
      <defs>
        <linearGradient id={`${k}bg`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#38bdf8" /><stop offset=".55" stopColor="#2563eb" /><stop offset="1" stopColor="#4f46e5" /></linearGradient>
        <linearGradient id={`${k}top`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff" /><stop offset="1" stopColor="#dbeafe" /></linearGradient>
        <radialGradient id={`${k}gl`} cx=".3" cy=".15" r=".9"><stop offset="0" stopColor="#fff" stopOpacity=".38" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></radialGradient>
      </defs>
      <rect width="512" height="512" rx="116" fill={`url(#${k}bg)`} />
      <rect width="512" height="512" rx="116" fill={`url(#${k}gl)`} />
      <path d="M256 96 392 175 256 254 120 175Z" fill={`url(#${k}top)`} strokeLinejoin="round" />
      <path d="M120 175 256 254V416L120 337Z" fill="#fff" fillOpacity=".62" />
      <path d="M392 175 256 254V416L392 337Z" fill="#fff" fillOpacity=".34" />
      <g stroke="#2563eb" strokeOpacity=".75" strokeWidth="9" strokeLinecap="round" fill="none">
        <path d="M140 232 236 288" /><path d="M140 286 236 342" />
        <path d="M372 232 276 288" strokeOpacity=".6" /><path d="M372 286 276 342" strokeOpacity=".6" />
      </g>
      <circle cx="256" cy="176" r="15" fill="#2563eb" /><circle cx="256" cy="176" r="6.5" fill="#bae6fd" />
    </svg>
  );
}

export function Logo({ size = 36, text = true }: { size?: number; text?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <LogoMark size={size} className="drop-shadow-lg" />
      {text && <span className="text-xl font-extrabold tracking-tight">ObjectBox</span>}
    </div>
  );
}
