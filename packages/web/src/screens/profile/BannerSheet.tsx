import { BANNER_BLUR_DEFAULT, BANNER_COLORS, bannerBlurPx, DEFAULT_BANNER, type Entry, type ProfileBanner } from '@media-tracker/shared';
import { useMemo, useState } from 'react';
import { useSaveBanner } from '../../data/banner';
import { Button } from '../../design/components/Button';
import { CoverImage } from '../../design/components/CoverImage';
import { Sheet } from '../../design/components/Sheet';
import { useToast } from '../../design/components/Toast';
import { listLabel } from '../../lists/registry';

const SHOWN = 30;

/**
 * Pick your profile banner (Dan, 2026-12-08): your #1 (automatic), any of your titles' covers, a colour or the theme colour,
 * and how blurry a cover is. Friends and your public link see it too.
 */
export function BannerSheet({ open, onClose, current, entries, topCover }: { open: boolean; onClose: () => void; current: ProfileBanner | undefined; entries: Entry[]; topCover: string | null }) {
  const [draft, setDraft] = useState<ProfileBanner>(current ?? DEFAULT_BANNER);
  const [q, setQ] = useState('');
  const save = useSaveBanner();
  const toast = useToast();
  const withCovers = useMemo(() => entries.filter((e) => e.coverUrl), [entries]);
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const rows = needle ? withCovers.filter((e) => e.title.toLowerCase().includes(needle)) : [...withCovers].sort((a, b) => (b.rating ?? -1) - (a.rating ?? -1));
    return rows.slice(0, SHOWN);
  }, [withCovers, q]);
  const isCover = draft.kind === 'top' || draft.kind === 'entry';
  const pick = (b: Partial<ProfileBanner>) => setDraft((d) => ({ blur: d.blur, pos: d.pos, ...b } as ProfileBanner));
  // What the banner will look like: the cover with its blur and position, or the colour.
  const previewCover = draft.kind === 'top' ? topCover : draft.kind === 'entry' ? entries.find((e) => e.id === draft.entryId)?.coverUrl || null : null;
  const fillColor = draft.kind === 'color' ? draft.color : draft.kind === 'theme' ? 'var(--highlight)' : null;

  async function onSave() {
    try {
      await save.mutateAsync(draft);
      onClose();
    } catch {
      toast.show("Couldn't save your banner. Try again.");
    }
  }

  return (
    <Sheet open={open} title="Banner" onClose={onClose}
      footer={<div className="banner-sheet__foot"><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={save.isPending} onClick={() => void onSave()}>{save.isPending ? 'Saving…' : 'Save'}</Button></div>}>
      <div className="banner-sheet">
        <div className="banner-sheet__preview" aria-hidden="true"
          style={fillColor ? { background: `linear-gradient(to bottom, color-mix(in srgb, ${fillColor} 75%, var(--bg)), var(--bg))` } : undefined}>
          {!fillColor && previewCover && (
            <img src={previewCover} alt="" style={{ objectPosition: `50% ${draft.pos ?? 50}%`, filter: `blur(${bannerBlurPx(draft.blur)}px)` }} />
          )}
        </div>
        <div role="radiogroup" aria-label="Banner" className="banner-sheet__kinds">
          {([['top', 'My #1 (automatic)'], ['entry', "A title's cover"], ['color', 'A colour'], ['theme', 'Theme colour']] as const).map(([k, label]) => (
            <button key={k} type="button" role="radio" aria-checked={draft.kind === k} className={`btn btn--chip${draft.kind === k ? ' is-active' : ''}`}
              onClick={() => pick(k === 'color' ? { kind: 'color', color: draft.color ?? BANNER_COLORS[0] } : k === 'entry' ? { kind: 'entry', entryId: draft.entryId ?? shown[0]?.id } : { kind: k })}>
              {label}
            </button>
          ))}
        </div>

        {draft.kind === 'entry' && (
          <>
            <input type="search" className="input" aria-label="Find a title" placeholder="Find a title" value={q} onChange={(e) => setQ(e.target.value)} />
            {shown.length === 0 ? <p className="muted">No titles with covers{q ? ' match' : ' yet'}.</p> : (
              <div role="radiogroup" aria-label="Cover" className="banner-sheet__covers">
                {shown.map((e) => (
                  <button key={e.id} type="button" role="radio" aria-checked={draft.entryId === e.id} aria-label={`${e.title} (${listLabel(e.category)})`}
                    className={`banner-sheet__cover${draft.entryId === e.id ? ' is-on' : ''}`} onClick={() => pick({ kind: 'entry', entryId: e.id })}>
                    <CoverImage src={e.coverUrl} alt="" width={72} />
                  </button>
                ))}
              </div>
            )}
          </>
        )}

        {draft.kind === 'color' && (
          <div role="radiogroup" aria-label="Colour" className="banner-sheet__swatches">
            {BANNER_COLORS.map((c) => (
              <button key={c} type="button" role="radio" aria-checked={draft.color === c} aria-label={c} title={c}
                className={`banner-sheet__swatch${draft.color === c ? ' is-on' : ''}`} style={{ background: c }} onClick={() => pick({ kind: 'color', color: c })} />
            ))}
          </div>
        )}

        {isCover && (
          <label className="banner-sheet__blur">
            <span>Position <span className="muted">{draft.pos ?? 50}%</span></span>
            <input type="range" min={0} max={100} step={1} value={draft.pos ?? 50} aria-label="Position"
              onChange={(e) => setDraft((d) => ({ ...d, pos: Number(e.target.value) }))} />
            <span className="banner-sheet__ends muted"><span>Top</span><button type="button" className="link-btn" onClick={() => setDraft((d) => ({ ...d, pos: 50 }))}>Centre</button><span>Bottom</span></span>
          </label>
        )}

        {isCover && (
          <label className="banner-sheet__blur">
            <span>Blur <span className="muted">{draft.blur}</span></span>
            <input type="range" min={0} max={100} step={5} value={draft.blur} aria-label="Blur"
              onChange={(e) => setDraft((d) => ({ ...d, blur: Number(e.target.value) }))} />
            <span className="banner-sheet__ends muted"><span>Sharp</span><button type="button" className="link-btn" onClick={() => setDraft((d) => ({ ...d, blur: BANNER_BLUR_DEFAULT }))}>Reset</button><span>Soft</span></span>
          </label>
        )}
      </div>
    </Sheet>
  );
}
