/**
 * Builds audit-report/index.html from audit-report/data/results-*.json: a summary, then per screen a row of
 * thumbnails (one per viewport/theme, click for full size) and its findings, worst first. One self-contained
 * file (inline CSS/JS); the screenshots sit next to it in shots/.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DATA_DIR, REPORT_DIR, SEVERITIES, VARIANTS, type Finding, type FindingType, type ScreenResult, type Severity } from './shared';

const TYPE_LABEL: Record<FindingType, string> = {
  'overflow-x': 'Sideways overflow',
  'cut-off': 'Cut-off text',
  covered: 'Under the bar/bubbles',
  'tap-target': 'Small tap target',
  a11y: 'Accessibility (axe)',
  console: 'Console error',
  request: 'Failed request',
  error: 'Audit error',
};

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const rank = (s: Severity) => SEVERITIES.indexOf(s);

interface Merged extends Finding { variants: string[] }

export function buildReport(): { file: string; screens: number; open: number; accepted: number } {
  const results: ScreenResult[] = existsSync(DATA_DIR)
    ? readdirSync(DATA_DIR).filter((f) => /^results-.+\.json$/.test(f)).flatMap((f) => JSON.parse(readFileSync(resolve(DATA_DIR, f), 'utf8')) as ScreenResult[])
    : [];
  const variantOrder = VARIANTS.map((v) => v.id);
  const variantLabel = Object.fromEntries(VARIANTS.map((v) => [v.id, v.label]));
  // Screens in route order (the order they were first seen), grouped.
  const screens = new Map<string, { name: string; group: string; url: string; byVariant: Map<string, ScreenResult> }>();
  for (const r of results) {
    const s = screens.get(r.route) ?? { name: r.name, group: r.group, url: r.url, byVariant: new Map() };
    s.byVariant.set(r.variant, r);
    screens.set(r.route, s);
  }
  const groups = new Map<string, string[]>();
  for (const [id, s] of screens) groups.set(s.group, [...(groups.get(s.group) ?? []), id]);

  // Totals.
  const byType = new Map<FindingType, { open: number; accepted: number }>();
  const bySeverity = new Map<Severity, number>();
  let open = 0, accepted = 0, shots = 0;
  const mergedOf = new Map<string, Merged[]>();
  for (const [id, s] of screens) {
    const merged = new Map<string, Merged>();
    for (const v of variantOrder) {
      const r = s.byVariant.get(v);
      if (!r) continue;
      if (r.shot) shots++;
      for (const f of r.findings) {
        const key = `${f.type}|${f.selector}|${f.detail.replace(/\d+px/g, 'Npx').replace(/\(left -?\d+, right \d+ of \d+px\)/, '')}`;
        const m = merged.get(key);
        if (m) { m.variants.push(v); m.count = Math.max(m.count ?? 1, f.count ?? 1); if (rank(f.severity) < rank(m.severity)) m.severity = f.severity; }
        else merged.set(key, { ...f, variants: [v] });
      }
    }
    const list = [...merged.values()].sort((a, b) => Number(!!a.accepted) - Number(!!b.accepted) || rank(a.severity) - rank(b.severity) || a.type.localeCompare(b.type));
    mergedOf.set(id, list);
    for (const f of list) {
      const t = byType.get(f.type) ?? { open: 0, accepted: 0 };
      if (f.accepted) { t.accepted++; accepted++; } else { t.open++; open++; bySeverity.set(f.severity, (bySeverity.get(f.severity) ?? 0) + 1); }
      byType.set(f.type, t);
    }
  }

  const chip = (sev: Severity) => `<span class="sev sev--${sev}">${sev}</span>`;
  const summaryRows = (Object.keys(TYPE_LABEL) as FindingType[]).map((t) => {
    const n = byType.get(t) ?? { open: 0, accepted: 0 };
    return `<tr><td><label><input type="checkbox" class="type-toggle" value="${t}" checked> ${esc(TYPE_LABEL[t])}</label></td><td class="num">${n.open}</td><td class="num muted">${n.accepted}</td></tr>`;
  }).join('');

  const screenHtml = (id: string) => {
    const s = screens.get(id)!;
    const list = mergedOf.get(id)!;
    const openHere = list.filter((f) => !f.accepted).length;
    const thumbs = variantOrder.filter((v) => s.byVariant.has(v)).map((v) => {
      const r = s.byVariant.get(v)!;
      const n = r.findings.filter((f) => !f.accepted).length;
      if (!r.shot) return `<figure class="thumb thumb--none"><div class="thumb__img">${r.skipped ? 'Not on this layout' : 'No screenshot'}</div><figcaption>${esc(variantLabel[v] ?? v)}</figcaption></figure>`;
      return `<figure class="thumb"><a href="shots/${esc(r.shot)}" class="shot" data-title="${esc(`${s.name} · ${variantLabel[v] ?? v}`)}"><img loading="lazy" src="shots/${esc(r.shot)}" alt="${esc(`${s.name}, ${variantLabel[v] ?? v}`)}"></a>`
        + `<figcaption>${esc(variantLabel[v] ?? v)}${n ? ` <span class="count">${n}</span>` : ''}</figcaption></figure>`;
    }).join('');
    const rows = list.map((f) => `<tr class="f${f.accepted ? ' f--accepted' : ''}" data-type="${f.type}">
      <td>${chip(f.severity)}</td><td>${esc(TYPE_LABEL[f.type])}</td>
      <td class="variants">${f.variants.length === s.byVariant.size ? 'all' : f.variants.map((v) => esc(v)).join(', ')}</td>
      <td><code>${esc(f.selector)}</code>${(f.count ?? 1) > 1 ? ` <span class="muted">×${f.count}</span>` : ''}</td>
      <td class="text">${esc(f.text)}</td><td>${esc(f.detail)}${f.accepted ? `<div class="accepted">Accepted: ${esc(f.accepted)}</div>` : ''}</td></tr>`).join('');
    return `<section class="screen" id="s-${esc(id)}" data-open="${openHere}">
      <h3>${esc(s.name)} <code class="path">${esc(s.url)}</code> ${openHere ? `<span class="count">${openHere} open</span>` : '<span class="ok">no open findings</span>'}</h3>
      <div class="thumbs">${thumbs}</div>
      ${list.length ? `<details ${openHere ? 'open' : ''}><summary>Findings (${openHere} open${list.length - openHere ? `, ${list.length - openHere} accepted` : ''})</summary>
      <table class="findings"><thead><tr><th>Severity</th><th>Type</th><th>Where</th><th>Element</th><th>Text</th><th>Detail</th></tr></thead><tbody>${rows}</tbody></table></details>` : ''}
    </section>`;
  };

  const toc = [...groups].map(([g, ids]) => `<li><strong>${esc(g)}</strong>: ${ids.map((id) => {
    const n = mergedOf.get(id)!.filter((f) => !f.accepted).length;
    return `<a href="#s-${esc(id)}">${esc(screens.get(id)!.name)}</a>${n ? ` <span class="count">${n}</span>` : ''}`;
  }).join(' · ')}</li>`).join('');

  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Media Tracker · screen audit</title>
<style>
:root { color-scheme: light dark; --bg: #f6f6f8; --card: #fff; --text: #1d1d24; --muted: #6b6e7b; --line: #dcdde3; }
@media (prefers-color-scheme: dark) { :root { --bg: #15151c; --card: #1e1e28; --text: #e8e8ef; --muted: #9a9cab; --line: #2f2f3c; } }
* { box-sizing: border-box; } body { margin: 0; font: 14px/1.45 system-ui, sans-serif; background: var(--bg); color: var(--text); }
header, main { max-width: 1600px; margin: 0 auto; padding: 16px 24px; } h1 { margin: 8px 0 4px; } .muted { color: var(--muted); }
.summary { display: flex; flex-wrap: wrap; gap: 24px; align-items: flex-start; }
.card { background: var(--card); border: 1px solid var(--line); border-radius: 10px; padding: 12px 16px; }
.big { font-size: 28px; font-weight: 700; } table { border-collapse: collapse; } td, th { padding: 4px 8px; text-align: left; vertical-align: top; }
.num { text-align: right; font-variant-numeric: tabular-nums; } .toc li { margin: 4px 0; } .toc { padding-left: 18px; }
h2 { margin: 28px 0 8px; border-bottom: 1px solid var(--line); padding-bottom: 4px; } h3 { margin: 0 0 8px; font-size: 16px; }
.screen { background: var(--card); border: 1px solid var(--line); border-radius: 10px; padding: 12px 16px; margin: 12px 0; }
.path { font-size: 12px; color: var(--muted); font-weight: 400; } .thumbs { display: flex; gap: 12px; overflow-x: auto; padding-bottom: 6px; }
.thumb { margin: 0; flex: none; width: 170px; } .thumb img, .thumb__img { width: 170px; height: 240px; object-fit: cover; object-position: top; border: 1px solid var(--line); border-radius: 6px; display: block; background: #888; }
.thumb__img { display: grid; place-items: center; color: var(--muted); background: transparent; font-size: 12px; text-align: center; }
.thumb figcaption { font-size: 12px; color: var(--muted); margin-top: 4px; }
.count { display: inline-block; min-width: 20px; padding: 0 6px; border-radius: 10px; background: #c0392b; color: #fff; font-size: 11px; text-align: center; font-weight: 600; }
.ok { font-size: 12px; color: #2e8b57; font-weight: 500; } details summary { cursor: pointer; margin: 8px 0; font-weight: 600; }
.findings { width: 100%; font-size: 13px; } .findings th { border-bottom: 1px solid var(--line); } .findings tr.f td { border-bottom: 1px solid var(--line); }
.findings code { font-size: 12px; word-break: break-all; } .findings .text { max-width: 280px; word-break: break-word; } .variants { font-size: 12px; color: var(--muted); max-width: 160px; }
.f--accepted { opacity: .55; } .accepted { font-size: 12px; color: var(--muted); font-style: italic; margin-top: 2px; }
.sev { display: inline-block; padding: 1px 8px; border-radius: 10px; font-size: 11px; font-weight: 700; text-transform: uppercase; color: #fff; }
.sev--critical { background: #8e1020; } .sev--serious { background: #c0392b; } .sev--moderate { background: #c77c02; } .sev--minor { background: #5f6b7a; }
.hide-accepted .f--accepted { display: none; } .only-open .screen[data-open="0"] { display: none; }
#box { position: fixed; inset: 0; background: rgba(0,0,0,.85); display: none; overflow: auto; z-index: 10; padding: 40px 16px; text-align: center; }
#box.on { display: block; } #box img { max-width: 100%; border-radius: 6px; } #box p { color: #fff; margin: 0 0 12px; } #box a { color: #9cf; }
</style></head><body>
<header>
  <h1>Screen audit</h1>
  <p class="muted">Generated ${esc(new Date().toISOString().replace('T', ' ').slice(0, 16))} UTC by <code>npm run audit:screens</code>. Seeded with three friends (dan, ren, alberto) and a fourth person; every route of the app in ${VARIANTS.length} viewport/theme variants (the main screens in all of them).
  Checks: sideways overflow, cut-off text and fields, controls hidden under the phone's bar and bubbles, phone tap targets under 44 px,
  axe (serious/critical and every colour-contrast failure; label-content-name-mismatch is off, see screens.audit.ts), console errors and
  failed requests (outside addresses are blocked on purpose and not counted). Accepted findings (greyed) carry their reason;
  the backlog is in docs/polish-backlog.md.</p>
  <div class="summary">
    <div class="card"><div class="big">${screens.size}</div>screens · ${shots} screenshots</div>
    <div class="card"><div class="big">${open}</div>open findings${accepted ? ` · <span class="muted">${accepted} accepted</span>` : ''}<br>
      ${SEVERITIES.map((s) => `${chip(s)} ${bySeverity.get(s) ?? 0}`).join(' ')}</div>
    <div class="card"><table><thead><tr><th>Type</th><th class="num">Open</th><th class="num">Accepted</th></tr></thead><tbody>${summaryRows}</tbody></table></div>
    <div class="card"><label><input type="checkbox" id="hideAccepted"> Hide accepted findings</label><br><label><input type="checkbox" id="onlyOpen"> Only screens with open findings</label></div>
  </div>
  <ul class="toc">${toc}</ul>
</header>
<main>
${[...groups].map(([g, ids]) => `<h2>${esc(g)}</h2>${ids.map(screenHtml).join('')}`).join('\n')}
</main>
<div id="box" role="dialog" aria-label="Screenshot"><p></p><img alt=""></div>
<script>
const box = document.getElementById('box');
document.addEventListener('click', (e) => {
  const a = e.target.closest('a.shot');
  if (a) { e.preventDefault(); box.querySelector('img').src = a.href; box.querySelector('p').innerHTML = a.dataset.title.replace(/</g, '&lt;') + ' · <a href="' + a.href + '" target="_blank">open file</a> · Esc to close'; box.classList.add('on'); box.scrollTop = 0; return; }
  if (box.classList.contains('on') && !e.target.closest('#box a')) box.classList.remove('on');
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') box.classList.remove('on'); });
document.getElementById('hideAccepted').addEventListener('change', (e) => document.body.classList.toggle('hide-accepted', e.target.checked));
document.getElementById('onlyOpen').addEventListener('change', (e) => document.body.classList.toggle('only-open', e.target.checked));
for (const cb of document.querySelectorAll('.type-toggle')) cb.addEventListener('change', () => {
  for (const tr of document.querySelectorAll('tr.f[data-type="' + cb.value + '"]')) tr.style.display = cb.checked ? '' : 'none';
});
</script>
</body></html>`;
  const file = resolve(REPORT_DIR, 'index.html');
  writeFileSync(file, html);
  return { file, screens: screens.size, open, accepted };
}
