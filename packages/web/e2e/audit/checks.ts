/// <reference lib="dom" />
/**
 * The layout checks that run inside the page (page.evaluate(layoutChecks, …)). Self-contained on purpose:
 * Playwright sends the function's source to the browser, so it may not use imports or outer variables.
 */
import type { Finding } from './shared';

export interface CheckOptions { phone: boolean; minTap: number }

export function layoutChecks(opts: CheckOptions): Finding[] {
  const out: Finding[] = [];
  const vw = document.documentElement.clientWidth;
  const vh = window.innerHeight;

  const short = (s: string | null | undefined, n = 80) => {
    const t = (s ?? '').replace(/\s+/g, ' ').trim();
    return t.length > n ? `${t.slice(0, n - 1)}…` : t;
  };
  /** A readable CSS path: up to 4 levels of tag.class (ids win), enough to find the element in the source. */
  const sel = (el: Element): string => {
    const parts: string[] = [];
    let cur: Element | null = el;
    while (cur && cur !== document.body && parts.length < 4) {
      let p = cur.tagName.toLowerCase();
      if (cur.id && !/^[:«r]|\d{3,}/.test(cur.id)) { parts.unshift(`${p}#${cur.id}`); break; }
      const cls = [...cur.classList].filter((c) => !/^is-|^active$/.test(c)).slice(0, 2);
      if (cls.length) p += `.${cls.join('.')}`;
      parts.unshift(p);
      cur = cur.parentElement;
    }
    return parts.join(' > ');
  };
  const label = (el: Element) => short(el.getAttribute('aria-label') || (el as HTMLElement).innerText || el.getAttribute('title') || (el as HTMLInputElement).value || el.getAttribute('name') || '', 60);

  const visible = (el: Element): boolean => {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    // Inside a closed <details> (content-visibility: hidden) or display: none somewhere up the tree.
    if (!el.checkVisibility({ contentVisibilityAuto: true, opacityProperty: true, visibilityProperty: true })) return false;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) return false;
    // Hidden by an ancestor's opacity, or inside an inert / closed region.
    if (el.closest('[inert], [hidden], [aria-hidden="true"]')) return false;
    return true;
  };
  /** Screen-reader-only text (1px boxes, clip-rect): never a layout problem. */
  const srOnly = (el: Element): boolean => {
    let cur: Element | null = el;
    while (cur && cur !== document.body) {
      const r = cur.getBoundingClientRect();
      const cs = getComputedStyle(cur);
      if ((r.width <= 2 && r.height <= 2) || cs.clipPath === 'inset(50%)' || cs.clip === 'rect(0px, 0px, 0px, 0px)' || /sr-only|visually-hidden/.test(cur.className.toString())) return true;
      cur = cur.parentElement;
    }
    return false;
  };
  const all = [...document.body.querySelectorAll('*')];

  // 1. Sideways scroll, and anything past the screen's right/left edge that no scroller of its own contains.
  const docW = document.documentElement.scrollWidth;
  if (docW > vw + 1) {
    out.push({ type: 'overflow-x', severity: 'serious', selector: 'html', text: '', detail: `The page scrolls sideways: ${docW}px wide in a ${vw}px viewport.` });
  }
  const clipsX = (el: Element) => {
    const o = getComputedStyle(el).overflowX;
    return o === 'hidden' || o === 'auto' || o === 'scroll' || o === 'clip';
  };
  const sticking: Element[] = [];
  for (const el of all) {
    if (!(el instanceof HTMLElement) || !visible(el) || srOnly(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.right <= vw + 1 && r.left >= -1) continue;
    const pos = getComputedStyle(el).position;
    if (pos === 'fixed' && (r.left >= vw || r.right <= 0)) continue; // parked off-screen on purpose (drawers, toasts)
    // Contained by an ancestor that scrolls or clips (a carousel, a table scroller): not a page problem, unless that is the page itself.
    let a = el.parentElement;
    let contained = false;
    while (a && a !== document.body && a !== document.documentElement) {
      if (clipsX(a)) {
        const ar = a.getBoundingClientRect();
        if (ar.right <= vw + 1 && ar.left >= -1) { contained = true; break; }
      }
      a = a.parentElement;
    }
    if (contained) continue;
    if (sticking.some((s) => s.contains(el))) continue;
    sticking.push(el);
  }
  for (const el of sticking.slice(0, 6)) {
    const r = el.getBoundingClientRect();
    out.push({ type: 'overflow-x', severity: docW > vw + 1 ? 'serious' : 'moderate', selector: sel(el), text: label(el),
      detail: `Sticks out past the screen edge (left ${Math.round(r.left)}, right ${Math.round(r.right)} of ${vw}px)${docW > vw + 1 ? '' : '; clipped by the page, so it is cut off'}.` });
  }

  // 2. Text that does not fit its box. Leaf blocks only (their text is their own), skipping fields and scrollers.
  const blockish = (el: Element) => { const d = getComputedStyle(el).display; return d !== 'inline' && d !== 'contents' && d !== 'none'; };
  for (const el of all) {
    if (!(el instanceof HTMLElement)) continue;
    if (/^(INPUT|TEXTAREA|SELECT|OPTION|SCRIPT|STYLE|SVG|svg|IMG|CANVAS|VIDEO|AUDIO|IFRAME|BR|HR)$/.test(el.tagName)) continue;
    if (!blockish(el) || !visible(el) || srOnly(el)) continue;
    if ([...el.children].some((c) => blockish(c) && c.tagName !== 'BR' && !(c instanceof SVGElement))) continue;
    const text = el.innerText?.trim();
    if (!text) continue;
    const cs = getComputedStyle(el);
    if (cs.overflowX === 'auto' || cs.overflowX === 'scroll' || cs.overflowY === 'auto' || cs.overflowY === 'scroll') continue;
    const ellipsis = (e: Element) => getComputedStyle(e).textOverflow === 'ellipsis';
    const clamp = (e: Element) => { const c = getComputedStyle(e) as CSSStyleDeclaration & { webkitLineClamp?: string }; return !!c.webkitLineClamp && c.webkitLineClamp !== 'none'; };
    const intent = ellipsis(el) || clamp(el) || (el.parentElement !== null && (clamp(el.parentElement) || ellipsis(el.parentElement)));
    const overX = el.scrollWidth - el.clientWidth;
    const overY = el.scrollHeight - el.clientHeight;
    const hiddenX = cs.overflowX === 'hidden' || cs.overflowX === 'clip';
    const hiddenY = cs.overflowY === 'hidden' || cs.overflowY === 'clip';
    if (overX > 1 && !intent) {
      const nowrap = cs.whiteSpace === 'nowrap' || cs.whiteSpace === 'pre';
      out.push({ type: 'cut-off', severity: hiddenX ? (nowrap ? 'moderate' : 'serious') : 'moderate', selector: sel(el), text: short(text),
        detail: `${hiddenX ? 'Clipped' : 'Spills out of its box'}: needs ${el.scrollWidth}px, has ${el.clientWidth}px${nowrap ? ' (nowrap, no ellipsis)' : ''}.` });
    } else if (overY > 2 && hiddenY && !intent) {
      out.push({ type: 'cut-off', severity: 'serious', selector: sel(el), text: short(text),
        detail: `Clipped at the bottom: needs ${el.scrollHeight}px tall, has ${el.clientHeight}px.` });
    }
  }

  // 2b. Fields whose text (value, chosen option, or placeholder when empty) is wider than the field.
  const measure = document.createElement('canvas').getContext('2d')!;
  for (const el of document.querySelectorAll('input, select')) {
    const f = el as HTMLInputElement | HTMLSelectElement;
    if (f instanceof HTMLInputElement && !/^(text|search|url|email|tel|number|date|time|datetime-local|month|password)$/.test(f.type)) continue;
    if (!visible(f) || srOnly(f)) continue;
    const cs = getComputedStyle(f);
    const shown = f instanceof HTMLSelectElement ? (f.selectedOptions[0]?.text ?? '') : (f.value || f.placeholder);
    if (!shown || (f instanceof HTMLInputElement && f.type === 'date')) continue;
    measure.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const need = measure.measureText(shown).width;
    const arrow = f instanceof HTMLSelectElement && cs.appearance !== 'none' ? 20 : 0;
    const have = f.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - arrow;
    if (need > have + 1) {
      const placeholder = f instanceof HTMLInputElement && !f.value;
      out.push({ type: 'cut-off', severity: placeholder ? 'minor' : 'moderate', selector: sel(f), text: short(shown),
        detail: `Field ${placeholder ? 'placeholder' : 'text'} does not fit: needs ${Math.ceil(need)}px, has ${Math.floor(have)}px.` });
    }
  }

  // Interactive elements.
  const INTERACTIVE = 'a[href], button, input:not([type=hidden]), select, textarea, summary, [role=button], [role=link], [role=tab], [role=menuitem], [role=menuitemradio], [role=radio], [role=checkbox], [role=switch], [role=option], [tabindex="0"]';
  const targets = [...document.querySelectorAll(INTERACTIVE)].filter((el) => {
    if (!visible(el) && !(el instanceof HTMLInputElement && Number(getComputedStyle(el).opacity) === 0 && el.closest('label'))) return false;
    if (el.closest('[inert], [aria-hidden="true"]')) return false;
    return !srOnly(el);
  });
  /** The box a person actually taps: a hidden radio/checkbox's label, otherwise the element. */
  const tapBox = (el: Element): DOMRect => {
    if (el instanceof HTMLInputElement && (el.type === 'radio' || el.type === 'checkbox' || el.type === 'file')) {
      const l = el.closest('label') ?? (el.id ? document.querySelector(`label[for="${CSS.escape(el.id)}"]`) : null);
      if (l) {
        const a = el.getBoundingClientRect(), b = l.getBoundingClientRect();
        return a.width * a.height >= b.width * b.height ? a : b;
      }
    }
    // A ::before/::after stretched over the element (position: absolute, negative insets) widens the tap area.
    const r = el.getBoundingClientRect();
    let { left, top, right, bottom } = r;
    for (const pseudo of ['::before', '::after']) {
      const p = getComputedStyle(el, pseudo);
      if (p.content === 'none' || p.content === 'normal' || p.position !== 'absolute' || p.pointerEvents === 'none') continue;
      const px = (v: string) => (v.endsWith('px') ? parseFloat(v) : 0);
      left = Math.min(left, r.left + px(p.left));
      top = Math.min(top, r.top + px(p.top));
      right = Math.max(right, r.right - px(p.right));
      bottom = Math.max(bottom, r.bottom - px(p.bottom));
    }
    return new DOMRect(left, top, right - left, bottom - top);
  };
  /** A link inside running text (WCAG 2.5.8's inline exception). */
  const inlineInText = (el: Element) => {
    if (getComputedStyle(el).display !== 'inline') return false;
    // Through inline wrappers that hold only the link (the Activity name's span): the running text may be a level up.
    for (let p = el.parentElement, i = 0; p && i < 3; p = p.parentElement, i++) {
      if ([...p.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim() !== '')) return true;
      if (getComputedStyle(p).display !== 'inline') return false;
    }
    return false;
  };

  // 3. Phone: interactive elements under the bottom bar, the floating bubbles or a fixed/sticky header at the scroll's end
  // (the bottom ones at the bottom, the top ones at the top), where no further scrolling can bring them out.
  if (opts.phone) {
    const fixedOf = (el: Element | null): Element | null => {
      let cur = el;
      while (cur && cur !== document.documentElement) {
        const p = getComputedStyle(cur).position;
        if (p === 'fixed' || p === 'sticky') return cur;
        cur = cur.parentElement;
      }
      return null;
    };
    const check = (where: 'top' | 'bottom') => {
      for (const el of targets) {
        const r = el.getBoundingClientRect();
        if (r.bottom <= 0 || r.top >= vh || r.right <= 0 || r.left >= vw) continue;
        if (fixedOf(el)) continue; // part of the chrome itself
        const pts = [[r.left + r.width / 2, r.top + r.height / 2], [r.left + 4, r.top + 4], [r.right - 4, r.bottom - 4]];
        let coveredBy: Element | null = null;
        let hidden = 0;
        for (const [x, y] of pts) {
          if (x! < 0 || y! < 0 || x! >= vw || y! >= vh) continue;
          const hit = document.elementFromPoint(x!, y!);
          if (!hit || hit === el || el.contains(hit) || hit.contains(el)) continue;
          const chrome = fixedOf(hit);
          if (!chrome || chrome.contains(el)) continue;
          const cr = chrome.getBoundingClientRect();
          if (where === 'bottom' ? cr.top < vh / 2 : cr.bottom > vh / 2) continue;
          coveredBy = chrome; hidden++;
        }
        if (coveredBy && hidden > 0) {
          out.push({ type: 'covered', severity: hidden >= 2 ? 'serious' : 'moderate', selector: sel(el), text: label(el),
            detail: `${hidden >= 2 ? 'Hidden' : 'Partly hidden'} under ${sel(coveredBy)} with the page scrolled to the ${where}.` });
        }
      }
    };
    const scrollers = [document.scrollingElement as Element, ...all.filter((e) => {
      const o = getComputedStyle(e).overflowY;
      return (o === 'auto' || o === 'scroll') && e.scrollHeight > e.clientHeight + 1;
    })];
    for (const s of scrollers) s.scrollTop = 0;
    check('top');
    for (const s of scrollers) s.scrollTop = s.scrollHeight;
    check('bottom');
    for (const s of scrollers) s.scrollTop = 0;
  }

  // 4. Phone: tap targets under 44 px (Apple's and Material's minimum); under 24 px also fails WCAG 2.2 AA (2.5.8).
  if (opts.phone) {
    for (const el of targets) {
      if (inlineInText(el)) continue;
      if ((el as HTMLButtonElement).disabled) continue;
      const r = tapBox(el);
      const w = Math.round(r.width), h = Math.round(r.height);
      if (w >= opts.minTap && h >= opts.minTap) continue;
      out.push({ type: 'tap-target', severity: Math.min(w, h) < 24 ? 'moderate' : 'minor', selector: sel(el), text: label(el),
        detail: `${w}×${h}px (under ${opts.minTap}px${Math.min(w, h) < 24 ? '; under 24px fails WCAG 2.5.8' : ''}).` });
    }
  }
  return out;
}
