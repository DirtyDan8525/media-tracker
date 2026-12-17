import { MoveToListSheet } from './entry/MoveToList';
import { useMediaQuery } from '../hooks';
import { HeroCover } from '../design/components/HeroCover';
import { useCoverAccent } from '../design/useCoverAccent';
import { saveStatusWithUndo } from '../data/entryMutations';
import { deleteWithUndo } from '../data/undoDelete';
import { useNextEpisodes, watchingAniList } from '../data/airing';
import { NextEpisode } from './list/NextEpisode';
import { PLAN_STATUS, PROGRESS_MAX, clampProgress, showsProgress, STATUSES, formatRating, sourceUrl, type Entry, type LookupInfo, type Status } from '@media-tracker/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useId, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { api, ApiError } from '../api/client';
import { removeEntryFromCache } from '../data/entryCache';
import { clearCloseCalls, refetchAfterDelete, retryOnConflict, useRatingSet } from '../data/ratings';
import { SAVE_FAILED, saveEntryChange } from '../data/entryMutations';
import { useEntry } from '../data/useEntry';
import { Button } from '../design/components/Button';
import { CountUp } from '../design/components/CountUp';
import { CoverBackdrop } from '../design/components/CoverBackdrop';
import { Icon } from '../design/components/Icon';
import { RatingBadge } from '../design/components/RatingBadge';
import { EmptyState } from '../design/components/EmptyState';
import { Sheet } from '../design/components/Sheet';
import { closestFirst } from '../hooks/useAddEntry';
import { applyLookupMatch } from '../lookup/apply';
import { runLookup } from '../lookup/run';
import { PickerSheet } from './PickerSheet';
import { Skeleton } from '../design/components/Skeleton';
import { useToast } from '../design/components/Toast';
import { parseRating } from '../lists/validate';
import { buildLookupQuery, isHttpUrl } from '../lookup/query';
import { refetchEntry } from '../lookup/refetch';
import { seasonsEnabled } from '../nav';
import { BackButton } from '../shell/BackButton';
import { recFromEntry } from '../data/messages';
import { ShareButton } from './messages/ShareButton';
import { useSessionMe } from '../shell/SessionGate';
import { ProgressControl } from './list/ProgressControl';
import { DetailField } from './entry/DetailField';
import { SeasonsEditor } from './entry/SeasonsEditor';
import { TagsRow } from './entry/TagsRow';
import { MoreStats } from './entry/MoreStats';
import { useCloseCall } from './sharpen/CloseCallSheet';
import { EntrySocial } from './social/EntrySocial';
import { FriendsOnTitle } from './social/FriendsOnTitle';
import { MoreLikeThis, WatchJump, WhereToWatch } from './entry/WhereToWatch';
import '../design/feed.css';
import { OpenInSpotify } from './entry/OpenInSpotify';
import { WatchOnYouTube } from './entry/WatchOnYouTube';
import { PlayPreview } from './entry/PlayPreview';
import { PlayTrailer } from './entry/PlayTrailer';
import { listCfg, listLabel, statusText } from '../lists/registry';
import { writeEntry } from '../data/entryCache';

const DATE_RE = /^(\d{4}|\d{4}-\d{2}-\d{2})$/;

/** A switch with its own explanation underneath (EntryPrivacy.wf). The note describes the switch. */
function PrivacySwitch({ id, label, note, checked, onChange }: {
  id: string; label: string; note: string; checked: boolean; onChange: (v: boolean) => void;
}) {
  return (
    <label className="switch-row switch-row--detail privacy-row">
      <input type="checkbox" role="switch" checked={checked} aria-labelledby={`${id}-l`} aria-describedby={`${id}-n`}
        onChange={(e) => onChange(e.target.checked)} />
      <span className="privacy-row__text">
        <span id={`${id}-l`} className="privacy-row__label">{label}</span>
        <span id={`${id}-n`} className="privacy-row__note">{note}</span>
      </span>
    </label>
  );
}

export function EntryDetail() {
  const { id = '' } = useParams();
  const { data: entry, isPending, error } = useEntry(id);
  if (!entry) {
    if (isPending) {
      return (
        <div className="screen" aria-busy="true" aria-label="Loading">
          <div className="screen__body detail"><Skeleton height={180} /><Skeleton height={26} width="60%" /><Skeleton height={80} /></div>
        </div>
      );
    }
    const missing = error instanceof ApiError && error.status === 404;
    return (
      <div className="screen">
        <div className="screen__body">
          <EmptyState icon="info" title={missing ? "We couldn't find that entry" : "Couldn't load this entry"}
            body={missing ? 'It may have been deleted.' : 'Check your connection and try again.'} />
          <p className="center"><Link to="/">Back to your lists</Link></p>
        </div>
      </div>
    );
  }
  return <DetailBody key={entry.id} entry={entry} />;
}

function DetailBody({ entry }: { entry: Entry }) {
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const me = useSessionMe();
  const cfg = listCfg(entry.category);
  /** A custom list with no search: nothing to look up, re-fetch or fill from a source. */
  const typeIn = cfg.lookup === null;
  const uid = useId();
  const statusId = useId();
  const [expanded, setExpanded] = useState(false);
  // Fix matches opens a title with ?fix=1: straight into Re-fetch (Dan, 2026-12-17).
  const [params] = useSearchParams();
  const [sheet, setSheet] = useState<'refetch' | 'delete' | 'move' | null>(() => (params.get('fix') === '1' ? 'refetch' : null));

  const save = (patch: Partial<Entry>) => void saveEntryChange(qc, entry, patch, () => toast.show(SAVE_FAILED));
  // A retyped number is the truth (N1); once saved, ask about close ratings (N6).
  const { ask: askClose, element: closeCallSheet } = useCloseCall();
  const saveRating = async (rating: number | null) => {
    const saved = await saveEntryChange(qc, entry, { rating }, () => toast.show(SAVE_FAILED));
    if (saved && saved.rating !== null) void askClose(saved.category, saved.id);
  };
  const typedNow = entry.typed ?? entry.rating;
  const planned = entry.status === PLAN_STATUS;
  // "Clear close calls for this title" shows only while the title has an active pick (the set's picks that are not undone).
  const picks = useRatingSet(entry.category, !planned && typedNow !== null);
  const hasPicks = picks.data?.comparisons.some((k) => k.winnerId === entry.id || k.loserId === entry.id) ?? false;
  const [clearing, setClearing] = useState(false);
  async function clearPicks() {
    setClearing(true);
    const ok = await clearCloseCalls(qc, entry.category, entry.id);
    setClearing(false);
    toast.show(ok ? 'Close calls cleared' : "Couldn't clear the close calls. Try again.");
  }
  const year = entry.releaseDate.slice(0, 4);
  const meta = [year, entry.lengthLabel].filter(Boolean).join(' · ');
  const next = useNextEpisodes(entry.category === 'anime' && watchingAniList(entry)).get(entry.id);
  const trimmed = entry.synopsis.endsWith('…');
  const moreUrl = sourceUrl(entry.source, entry.sourceId);
  const ratingCheck = (v: string) => { const p = parseRating(v); return p.ok ? null : p.error; };

  const genres = entry.genres.split(',').map((g) => g.trim()).filter(Boolean);

  // The cover's own colour for the glow and section ticks (Dan, 2026-12-17).
  const accent = useCoverAccent(entry.coverUrl);
  // On a wide PC window the synopsis fills the space beside the cover (Dan, 2026-12-17); narrower, it stays below.
  const synopsisUp = useMediaQuery('(min-width: 1280px)');
  const synopsisEl = (
    <>
      {entry.synopsis && (
          <section className="detail__section detail__section--synopsis" aria-label="Synopsis">
            <h2 className="detail__h" aria-hidden="true">Synopsis</h2>
            <p className={`synopsis${trimmed && !moreUrl && !expanded ? ' is-clamped' : ''}`}>{entry.synopsis}</p>
            {trimmed && moreUrl && (
              // The synopsis was cut at the source's own limit: the full text lives on its page.
              <a className="link-btn" href={moreUrl} target="_blank" rel="noopener noreferrer">More</a>
            )}
            {trimmed && !moreUrl && (
              <button type="button" className="link-btn" aria-expanded={expanded} onClick={() => setExpanded((x) => !x)}>
                {expanded ? 'Less' : 'More'}
              </button>
            )}
          </section>
        )}
    </>
  );
  return (
    <div className="screen has-backdrop" data-accent={accent ? '' : undefined} style={accent ? { ['--cover-accent' as string]: accent } : undefined}>
      <CoverBackdrop src={entry.coverUrl} className="backdrop--top" />
      <div className="detail-top"><BackButton to={`/list/${entry.category}`} useHistory pc />{!cfg.custom && <ShareButton rec={recFromEntry(entry)} />}</div>
      <div className="screen__body detail">
        <div className="detail__top">
          {(!typeIn || entry.coverUrl) && <HeroCover src={entry.coverUrl} alt={`${entry.title} cover`} square={cfg.square} className="rise-in" />}
          <div className="detail__facts">
            <h1 className="detail__title">{entry.title}</h1>
            {entry.creator && <span className="detail__fact detail__fact--main">{entry.creator}</span>}
            {meta && <span className="detail__fact">{meta}</span>}
            {next && <span className="detail__fact"><NextEpisode next={next} /></span>}
            {entry.origin && <span className="detail__fact">{`${listCfg(entry.category).originLabel}: ${entry.origin}`}</span>}
            {genres.length > 0 && (
              <span className="detail__genres">
                <span className="sr-only">{entry.genres}</span>
                {genres.map((g, i) => <span key={`${g}-${i}`} className="genre-pill" aria-hidden="true">{g}</span>)}
              </span>
            )}
            {synopsisUp && synopsisEl}
          </div>
        </div>
        {/* Watch / Spotify / preview / trailer in one row under the cover, side by side (Dan, 2026-11-20). */}
        <div className="detail__media">
          {cfg.showLink && entry.link && (
            <a className="btn btn--secondary btn--compact" href={entry.link} target="_blank" rel="noopener noreferrer"
              aria-label={`Open the link for ${entry.title} (opens in a new tab)`}>Open link ↗</a>
          )}
          <WatchOnYouTube entry={entry} />
          <OpenInSpotify entry={entry} />
          <PlayPreview entry={entry} />
          <PlayTrailer entry={entry} />
          <WatchJump media={entry} />
        </div>

        <div className="tiles">
          {/* A Plan to watch title has no rating field (N8). */}
          {!planned && (
            <div className="tile tile--rating">
              <div className="tile__rate-row">
                <DetailField
                  className="tile__field" label="Rating" type="number" value={typedNow === null ? '' : String(typedNow)} placeholder="Unrated"
                  check={ratingCheck}
                  onSave={(v) => {
                    // The field holds the typed number; the same number again changes nothing.
                    const p = parseRating(v);
                    if (p.ok && p.value !== typedNow) void saveRating(p.value);
                  }}
                />
                <RatingBadge rating={entry.rating} size="lg">
                  {entry.rating !== null && <CountUp value={entry.rating} />}
                </RatingBadge>
              </div>
              {entry.rating !== null && typedNow !== null && entry.rating !== typedNow && (
                <p className="field-hint">You typed {formatRating(typedNow)}; a close call nudged it to {formatRating(entry.rating)}.</p>
              )}
              {hasPicks && (
                <button type="button" className="link-btn" disabled={clearing} onClick={() => void clearPicks()}>Clear close calls for this title</button>
              )}
            </div>
          )}
          {(cfg.hasStatus || cfg.hasPlan) && (
            <div className="tile">
              <label className="field-label" htmlFor={statusId}>Status</label>
              <select
                id={statusId} className="input" value={entry.status ?? ''}
                onChange={(e) => saveStatusWithUndo(qc, toast, entry, (e.target.value || null) as Status | null, (s) => statusText(s, entry.category))}
              >
                <option value="">No status</option>
                {(cfg.hasStatus ? STATUSES : [PLAN_STATUS]).map((s) => <option key={s} value={s}>{statusText(s, entry.category)}</option>)}
              </select>
            </div>
          )}
        </div>

        {showsProgress(entry, cfg.hasProgress) && (
          <div className="tile tile--progress" role="group" aria-label="Progress">
            <span className="field-label">Progress</span>
            <ProgressControl entry={entry} />
          </div>
        )}

        {/* Dan, 2026-12-16: rating and status, notes, tags, synopsis, where to watch, more like this. */}
        {cfg.hasSeasons && seasonsEnabled(me.settings, entry.category) && <SeasonsEditor entry={entry} />}

        <section className="detail__section detail__section--notes">
          <DetailField label="Notes" multiline value={entry.notes} maxLength={5000} placeholder="Anything you want to remember"
            onSave={(notes) => save({ notes })} />
        </section>

        {cfg.showTags && <TagsRow entry={entry} />}

        {entry.detailsState === 'needs_review' && <PickMatch entry={entry} />}

        {!synopsisUp && synopsisEl}

        <WhereToWatch media={entry} />
        <MoreLikeThis media={entry} />
        <FriendsOnTitle title={entry} backLabel={entry.title} />
        {!entry.isPrivate && <EntrySocial entryId={entry.id} ownerId={me.id} title={entry.title} />}

        <section className="detail__section" aria-label="Privacy">
          <h2 className="detail__h">Privacy</h2>
          <PrivacySwitch id={`${uid}-private`} label="Private — only you see this title" note="Friends can't see it, its posts or its notes."
            checked={entry.isPrivate} onChange={(isPrivate) => save({ isPrivate })} />
          <PrivacySwitch id={`${uid}-notes`} label="Keep notes private" note="Friends see the title, not your notes."
            checked={entry.notesPrivate} onChange={(notesPrivate) => save({ notesPrivate })} />
        </section>

        {/* Dan, 2026-11-17: the edit fields live in one full-width "Edit info" drop-down, closed by default. */}
        <details className="detail__section detail__more" aria-label="Edit details">
          <summary className="detail__more-summary"><span>Edit info</span><Icon name="chevron-down" size={18} /></summary>
          <div className="detail__edit">
            <DetailField label={cfg.titleLabel} value={entry.title} maxLength={300}
              check={(v) => (v.trim() === '' ? 'A title is required.' : null)} onSave={(title) => save({ title })} />
            {cfg.creatorLabel && <DetailField label={cfg.creatorLabel} value={entry.creator} maxLength={300} onSave={(creator) => save({ creator })} />}
            {entry.category === 'songs' && <DetailField label="Album" value={entry.album} maxLength={300} onSave={(album) => save({ album })} />}
            {cfg.showLink && (
              <DetailField label="Link" value={entry.link ?? ''} maxLength={2000} placeholder="https://"
                check={(v) => (v === '' || isHttpUrl(v.trim()) ? null : 'Enter a link that starts with http:// or https://')}
                onSave={(link) => save({ link: link.trim() })} />
            )}
            {cfg.showGenres && <DetailField label="Genres" value={entry.genres} maxLength={300} onSave={(genres) => save({ genres })} />}
            <DetailField label="Cover image link" value={entry.coverUrl} maxLength={2000} placeholder="https://"
              check={(v) => (v === '' || isHttpUrl(v.trim()) ? null : 'Enter a link that starts with http:// or https://')}
              onSave={(coverUrl) => save({ coverUrl: coverUrl.trim() })} />
            {(!cfg.custom || cfg.showYear) && <DetailField label={cfg.custom ? 'Year' : 'Release date'} value={entry.releaseDate} placeholder="YYYY or YYYY-MM-DD"
              check={(v) => (v === '' || DATE_RE.test(v) ? null : 'Use YYYY or YYYY-MM-DD.')} onSave={(releaseDate) => save({ releaseDate })} />}
            {cfg.hasProgress && (
              <DetailField label={entry.category === 'manga' ? 'Total chapters' : cfg.custom ? 'Total' : 'Total episodes'} type="number" placeholder="Unknown"
                value={entry.progressTotal == null ? '' : String(entry.progressTotal)}
                check={(v) => (v === '' || (/^\d+$/.test(v) && Number(v) <= PROGRESS_MAX) ? null : `Enter a whole number up to ${PROGRESS_MAX}, or leave it empty.`)}
                onSave={(v) => {
                  const progressTotal = v === '' ? null : Number(v);
                  // A count above a new total comes down to it.
                  const progress = progressTotal !== null && (entry.progress ?? 0) > progressTotal ? clampProgress(entry.progress ?? 0, progressTotal) : undefined;
                  save({ progressTotal, ...(progress !== undefined ? { progress } : {}) });
                }} />
            )}
            {!typeIn && <DetailField label="Length" value={entry.lengthLabel} maxLength={300} onSave={(lengthLabel) => save({ lengthLabel })} />}
            {!typeIn && <DetailField label={cfg.originLabel} value={entry.origin} maxLength={300} onSave={(origin) => save({ origin })} />}
            <DetailField label="Synopsis" multiline value={entry.synopsis} maxLength={5000} onSave={(synopsis) => save({ synopsis })} />
          </div>
          {!typeIn && (
            <div className="detail__actions">
              <Button onClick={() => setSheet('refetch')}>Re-fetch</Button>
            </div>
          )}
        </details>

        <MoreStats entry={entry} />

        <div className="detail__actions">
          <Button onClick={() => setSheet('move')}>Move to another list</Button>
          <Button className="btn--danger" onClick={() => setSheet('delete')}>Delete</Button>
        </div>
      </div>

      {closeCallSheet}
      {sheet === 'move' && <MoveToListSheet entry={entry} onClose={() => setSheet(null)} />}
      {sheet === 'refetch' && <RefetchSheet entry={entry} onClose={() => setSheet(null)} />}
      {sheet === 'delete' && (
        <DeleteSheet
          entry={entry} onClose={() => setSheet(null)}
          onDeleted={() => {
            navigate(`/list/${entry.category}`);
            // Gone from the screen now; the delete itself waits out the Undo in the toast (Dan, 2026-12-17).
            deleteWithUndo(qc, toast, entry);
          }}
        />
      )}
    </div>
  );
}

/** "Pick the right match": for an imported title the backfill wasn't sure about. Looks it up fresh and shows the picker. */
function PickMatch({ entry }: { entry: Entry }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [choices, setChoices] = useState<LookupInfo[] | null>(null);
  const [busy, setBusy] = useState(false);

  const find = async (term: string): Promise<LookupInfo[]> => {
    const info = await runLookup(buildLookupQuery(entry.category, term, entry.creator));
    if (!info) return [];
    return closestFirst(term, info.choices?.length ? info.choices : [info]);
  };

  async function open() {
    if (busy) return;
    setBusy(true);
    const found = await find(entry.title);
    setBusy(false);
    if (found.length === 0) { toast.show("Couldn't find a match"); return; }
    setChoices(found);
  }

  async function leave() {
    setBusy(true);
    try {
      const saved = await api.patch<Entry>(`/api/entries/${entry.id}`, { detailsState: 'filled' });
      writeEntry(qc, saved);
      qc.setQueriesData<Entry[]>({ queryKey: ['backfill-entries'] }, (rows) => rows?.map((r) => (r.id === saved.id ? saved : r)));
    } catch {
      toast.show("Couldn't save. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function choose(info: LookupInfo) {
    setChoices(null);
    setBusy(true);
    const ok = await applyLookupMatch(qc, entry, entry.title, info, { settle: true });
    setBusy(false);
    if (!ok) toast.show("Couldn't save that match");
  }

  return (
    <section className="detail__section" aria-label="Check the match">
      <p className="field-hint">We weren't sure the details we found belong to this title.</p>
      <div className="pick-match__actions">
        <Button variant="primary" disabled={busy} onClick={() => void open()}>Pick the right match</Button>
        {/* No match fits: stop asking (Dan, 2026-12-09). */}
        <Button disabled={busy} onClick={() => void leave()}>Leave it as it is</Button>
      </div>
      {choices && (
        <PickerSheet
          category={entry.category} typed={entry.title} choices={choices}
          onChoose={(info) => void choose(info)}
          onKeepTyped={() => setChoices(null)}
          onSearch={async (term) => {
            const found = await find(term.trim());
            if (found.length === 0) return 'none';
            setChoices(found);
            return 'choices';
          }}
        />
      )}
    </section>
  );
}

function RefetchSheet({ entry, onClose }: { entry: Entry; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const termId = useId();
  const [term, setTerm] = useState('');
  const [busy, setBusy] = useState(false);

  async function go(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const result = await refetchEntry(qc, entry, term);
      if (result === 'not_found') toast.show("Couldn't find a match");
      onClose();
    } catch {
      setBusy(false);
      toast.show("Couldn't re-fetch. Try again.");
    }
  }

  return (
    <Sheet open title="Re-fetch" onClose={onClose}
      footer={<Button type="submit" form="refetch-form" variant="primary" className="btn--block" disabled={busy}>{busy ? 'Looking…' : 'Look it up'}</Button>}>
      <form id="refetch-form" className="add-form" onSubmit={(e) => void go(e)}>
        <p className="field-hint">
          Looks this title up again and replaces its cover, genres, {cfg(entry)} and details. Your rating, status and notes stay as they are.
        </p>
        <div className="field">
          <label className="field-label" htmlFor={termId}>Search term (optional)</label>
          <input id={termId} className="input" value={term} maxLength={300} placeholder={entry.title} onChange={(e) => setTerm(e.target.value)} />
        </div>
      </form>
    </Sheet>
  );
}

const cfg = (e: Entry) => (listCfg(e.category).creatorLabel ?? 'creator').toLowerCase();

function DeleteSheet({ entry, onClose, onDeleted }: { entry: Entry; onClose: () => void; onDeleted: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  function remove() {
    setBusy(true);
    onDeleted();
  }

  return (
    <Sheet open title="Delete this entry?" onClose={onClose}
      footer={
        <div className="detail__actions">
          <Button onClick={onClose}>Cancel</Button>
          <Button className="btn--danger" disabled={busy} onClick={() => void remove()}>Delete</Button>
        </div>
      }>
      <p>
        "{entry.title}" will be removed from your {listLabel(entry.category)} list{listCfg(entry.category).hasSeasons ? ', along with its seasons' : ''}. You'll have a few seconds to undo it.
      </p>
    </Sheet>
  );
}
