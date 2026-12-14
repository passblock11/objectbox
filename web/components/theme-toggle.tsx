'use client';
import { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';

export const THEME_SCRIPT = `try{var t=localStorage.getItem('objectbox:theme')||'light';document.documentElement.dataset.theme=t;var m=document.querySelector('meta[name=theme-color]');m&&m.setAttribute('content',t==='dark'?'#060b18':'#eaf4ff')}catch(e){}`;

export function ThemeToggle({ className = '' }: { className?: string }) {
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  useEffect(() => setTheme(document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'), []);
  const flip = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    localStorage.setItem('objectbox:theme', next);
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', next === 'dark' ? '#060b18' : '#eaf4ff');
    setTheme(next);
  };
  return (
    <button onClick={flip} className={`btn btn-icon ${className}`} aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`} title={theme === 'dark' ? 'Light mode' : 'Dark mode'}>
      {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
    </button>
  );
}
