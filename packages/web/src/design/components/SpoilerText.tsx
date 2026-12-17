// Spoiler tags (Dan, 2026-12-17): ||like this|| in a comment, message or note stays hidden until tapped.
import { useState, type KeyboardEvent, type MouseEvent } from 'react';
import '../spoiler.css';

const SPOILER = /\|\|([\s\S]+?)\|\|/g;

/**
 * A composer's Spoiler button: wraps the selection in ||…||, or with nothing selected puts "||spoiler||" at the caret with
 * the word selected so typing replaces it. Returns the new text and selection.
 */
export function wrapSpoiler(text: string, start: number, end: number): { text: string; selStart: number; selEnd: number } {
  if (start === end) {
    const out = `${text.slice(0, start)}||spoiler||${text.slice(end)}`;
    return { text: out, selStart: start + 2, selEnd: start + 9 };
  }
  const out = `${text.slice(0, start)}||${text.slice(start, end)}||${text.slice(end)}`;
  return { text: out, selStart: end + 4, selEnd: end + 4 };
}

/** Text for previews and notifications: the spoiler's words never show. */
export const hideSpoilers = (text: string): string => text.replace(SPOILER, '[spoiler]');

function Spoiler({ children }: { children: string }) {
  const [shown, setShown] = useState(false);
  if (shown) return <span className="spoiler spoiler--shown">{children}</span>;
  const show = (e: MouseEvent | KeyboardEvent) => {
    e.stopPropagation();
    e.preventDefault();
    setShown(true);
  };
  return (
    <span className="spoiler" role="button" tabIndex={0} aria-label="Spoiler, tap to show"
      onClick={show} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') show(e); }}>
      <span aria-hidden="true">{children}</span>
    </span>
  );
}

export function SpoilerText({ text }: { text: string }) {
  if (!text.includes('||')) return <>{text}</>;
  const parts: (string | { s: string })[] = [];
  let last = 0;
  for (const m of text.matchAll(SPOILER)) {
    if (m.index! > last) parts.push(text.slice(last, m.index));
    parts.push({ s: m[1]! });
    last = m.index! + m[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <>{parts.map((p, i) => (typeof p === 'string' ? <span key={i}>{p}</span> : <Spoiler key={i}>{p.s}</Spoiler>))}</>;
}
