// The big cover on a title page (Dan, 2026-12-17): bigger on PC than the "More like this" covers, and a tap on it there
// switches between normal and large. The choice is kept on this device for every title.
import { useState } from 'react';
import { CoverImage } from './CoverImage';

const KEY = 'mt-hero-cover-large';
const readLarge = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };

export function HeroCover({ src, alt, square, className }: { src: string | null | undefined; alt: string; square?: boolean; className?: string }) {
  const [large, setLarge] = useState(readLarge);
  const toggle = () => {
    const next = !large;
    setLarge(next);
    try { localStorage.setItem(KEY, next ? '1' : '0'); } catch { /* fine */ }
  };
  return (
    <button type="button" className={`hero-cover${large ? ' hero-cover--large' : ''}`} onClick={toggle}
      aria-pressed={large} aria-label={large ? 'Make the cover smaller' : 'Make the cover bigger'} title={large ? 'Smaller cover' : 'Bigger cover'}>
      <CoverImage src={src} alt={alt} square={square} width={168} className={['cover--hero', className].filter(Boolean).join(' ')} />
    </button>
  );
}
