// PC (Dan, 2026-12-17): "/" jumps to Search, like most sites, unless you're typing in a field. On a list, "/" stays the
// list's own filter box (its older shortcut).
import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router';

const typing = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName));

export function useSlashSearch(on: boolean, path = '/search') {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  useEffect(() => {
    if (!on) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || typing(e.target) || document.querySelector('[role="dialog"]')) return;
      if (pathname.startsWith('/list/')) return;
      e.preventDefault();
      if (pathname === path) document.querySelector<HTMLInputElement>('input[type="search"]')?.focus();
      else navigate(path);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [on, pathname, path, navigate]);
}
