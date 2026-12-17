import { useMediaQuery } from '../../hooks';
import { HeroCover } from '../../design/components/HeroCover';
import { useCoverAccent } from '../../design/useCoverAccent';
import { runLookup } from '../../lookup/run';
import { buildLookupQuery } from '../../lookup/query';
import { useEnabledLists } from '../../shell/useLists';
// A title from the databases that isn't on your list (route /discover/:category/:source/:id; Dan, 2026-12-16):
// cover, facts, synopsis, trailer / preview / Spotify, and Add to my list or Add to Plan to …. Nothing is saved unless tapped.
import { isBuiltinCategory, PLAN_STATUS, STATUSES, sourceUrl, type BuiltinCategory, type Category, type LookupInfo, type SourceId, type Status } from '@media-tracker/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { saveEntryChange } from '../../data/entryMutations';
import { parseRating } from '../../lists/validate';
import { useId, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { recallPick, resolveTv } from '../../data/discover';
import { recFromEntry } from '../../data/messages';
import { useAddToMine, type AddSource, type AddToMineResult } from '../../data/social';
import { Button } from '../../design/components/Button';
import { CoverBackdrop } from '../../design/components/CoverBackdrop';
import { EmptyState } from '../../design/components/EmptyState';
import { Skeleton } from '../../design/components/Skeleton';
import { useToast } from '../../design/components/Toast';
import { listCfg, listLabel, statusText } from '../../lists/registry';
import { lookupDetails } from '../../lookup/details';
import { BackButton } from '../../shell/BackButton';
import { OpenInSpotify } from '../entry/OpenInSpotify';
import { PlayPreview } from '../entry/PlayPreview';
import { PlayTrailer } from '../entry/PlayTrailer';
import { ShareButton } from '../messages/ShareButton';
import { FriendsOnTitle } from '../social/FriendsOnTitle';
import { MoreLikeThis, WatchJump, WhereToWatch } from '../entry/WhereToWatch';
import '../../design/social.css';
import '../../design/discover.css';

const SITE: Partial<Record<SourceId, string>> = {
  anilist: 'AniList', kitsu: 'Kitsu', tmdb: 'TMDB', tvmaze: 'TVmaze', igdb: 'IGDB', steam: 'Steam', openlibrary: 'Open Library', deezer: 'Deezer', wiki: 'Wikipedia',
};

const clip = (s: string, max: number) => (s.length > max ? s.slice(0, max) : s);

export function DiscoverDetail() {
  const { category = '', source = '', id = '' } = useParams();
  const location = useLocation();
  const fromState = (location.state as { discover?: { category?: string; info?: LookupInfo } } | null)?.discover;
  const info = fromState?.category === category && fromState.info?.source === source && fromState.info.sourceId === id
    ? fromState.info
    : recallPick(category, source, id);

  if (!isBuiltinCategory(category) || !Object.hasOwn(SITE, source) || !id || !info) {
    return (
      <div className="screen">
        <div className="detail-top"><BackButton to="/search" useHistory pc /></div>
        <div className="screen__body">
          <EmptyState icon="search" title="This preview has expired" body="Search for the title again to open it." actionLabel="Go to Search" actionHref="/search" />
        </div>
      </div>
    );
  }
  if (category === 'tv' && info.source === 'tmdb') return <TmdbShow key={info.sourceId} info={info} />;
  return <Body key={`${info.source}:${info.sourceId}`} category={category} info={info} />;
}

/** Trending TV comes from TMDB, but TV titles live on TVmaze: find the show there first. */
function TmdbShow({ info }: { info: LookupInfo }) {
  const { data, isPending, isError } = useQuery({
    queryKey: ['discover', 'tv', info.sourceId],
    queryFn: () => resolveTv(info.sourceId ?? ''),
    staleTime: Infinity,
    retry: 1,
  });
  if (data) return <Body category="tv" info={{ ...data, cover: data.cover || info.cover }} />;
  return (
    <div className="screen" aria-busy={isPending}>
      <div className="detail-top"><BackButton to="/search" useHistory pc /></div>
      <div className="screen__body detail">
        {isPending ? (
          <><Skeleton height={180} /><Skeleton height={26} width="60%" /></>
        ) : (
          <EmptyState icon="tv" title={`Couldn't open ${info.title}`}
            body={isError ? 'Check your connection and try again.' : "TVmaze doesn't have this show yet. Search for it by name to see other matches."}
            actionLabel="Go to Search" actionHref={`/search?q=${encodeURIComponent(info.title)}`} />
        )}
      </div>
    </div>
  );
}

function Body({ category, info }: { category: BuiltinCategory; info: LookupInfo }) {
  const cfg = listCfg(category);
  const navigate = useNavigate();
  const toast = useToast();
  const addToMine = useAddToMine();
  const qc = useQueryClient();
  const rateId = useId();
  const statusId = useId();
  const [busy, setBusy] = useState<'list' | 'plan' | null>(null);
  const [dup, setDup] = useState<AddToMineResult | null>(null);
  const sourceId = info.sourceId!;
  const { data, isPending } = useQuery({
    queryKey: ['discover', 'details', info.source, sourceId],
    queryFn: () => lookupDetails({ source: info.source, sourceId }),
    staleTime: 60 * 60 * 1000,
    retry: 1,
  });
  const details = data?.details ?? null;
  const releaseDate = details?.releaseDate ?? '';
  const year = releaseDate.slice(0, 4) || (/\b(19|20)\d{2}\b/.exec(info.sub ?? '')?.[0] ?? '');
  const meta = [year, details?.lengthLabel].filter(Boolean).join(' · ');
  const genres = info.genres.split(',').map((g) => g.trim()).filter(Boolean);
  const media = { category, title: info.title, creator: info.creator, releaseDate: releaseDate || year, source: info.source, sourceId };
  const site = sourceUrl(info.source, sourceId);
  // Which list it goes on (Dan, 2026-12-17): the result's own list by default; any list you have on, e.g. a show found
  // under TV that you keep on Anime.
  const enabledLists = useEnabledLists();
  const targets: Category[] = enabledLists.filter((c) => c !== 'youtube');
  const [target, setTarget] = useState<Category>(targets.includes(category) ? category : (targets[0] ?? category));
  const targetCfg = listCfg(target);
  const planName = statusText(PLAN_STATUS, target);

  const entry: AddSource = {
    category, title: info.title, creator: info.creator, album: info.album ?? '', coverUrl: info.cover, genres: info.genres,
    releaseDate, synopsis: clip(details?.synopsis ?? '', 5000), lengthLabel: clip(details?.lengthLabel ?? '', 300),
    origin: clip(details?.origin ?? '', 300), source: info.source, sourceId,
    // Without details the backfill fills them in later.
    detailsState: details ? 'filled' : 'none',
  };

  /** On another list: that list's own match (e.g. AniList for Anime), keeping this page's synopsis; no match keeps the title alone. */
  async function forTarget(): Promise<AddSource> {
    if (target === category) return entry;
    const other: AddSource = { ...entry, category: target, source: null, sourceId: null };
    if (!isBuiltinCategory(target)) return other;
    const m = await runLookup(buildLookupQuery(target as Parameters<typeof buildLookupQuery>[0], info.title, '')).catch(() => null);
    if (!m || !m.sourceId) return other;
    return {
      ...other, title: m.title || entry.title, creator: m.creator ?? '', coverUrl: m.cover || entry.coverUrl, genres: m.genres || entry.genres,
      album: m.album ?? '', source: m.source, sourceId: m.sourceId,
    };
  }

  // Rate while you add (Dan, 2026-12-17): type a number and it goes straight onto your list, rated, as Completed (or In progress
  // if picked). No second prompt. Plan to watch stays one tap away, but no longer leads.
  const [rating, setRating] = useState('');
  const [status, setStatus] = useState<Status>('Completed');
  const planning = status === PLAN_STATUS;
  const parsed = parseRating(rating);
  const ratingError = parsed.ok ? null : parsed.error;
  const addedOnce = useRef(false);

  async function add() {
    if (addedOnce.current) return;
    if (!planning && !parsed.ok) return;
    const value = !planning && parsed.ok ? parsed.value : null;
    addedOnce.current = true;
    setBusy(planning ? 'plan' : 'list');
    try {
      const r = await addToMine(await forTarget(), planning ? { plan: true } : { plan: false, status });
      if (r.duplicate) { setDup(r); return; }
      if (value !== null && r.entry) await saveEntryChange(qc, r.entry, { rating: value }, () => toast.show("Added, but the rating didn't save. Set it on the title."));
      toast.show(planning ? `Added to ${planName}` : value !== null ? `Rated ${value} · added to ${listLabel(target)}` : `Added to ${listLabel(target)}`);
      navigate(`/entry/${r.entryId}`, { replace: true });
    } catch {
      addedOnce.current = false;
      toast.show("Couldn't add it. Try again.");
    } finally {
      setBusy(null);
    }
  }

  /** Enter, or leaving the box with a number in it (unless moving to the status or list controls beside it), adds it. */
  const rateBar = useRef<HTMLDivElement>(null);
  function commitRating(next: Element | null) {
    if (!rating.trim() || ratingError || busy) return;
    if (next && rateBar.current?.contains(next)) return;
    void add();
  }

  // The cover's own colour for the glow and section ticks (Dan, 2026-12-17).
  const accent = useCoverAccent(info.cover);
  // On a wide PC window the synopsis fills the space beside the cover (Dan, 2026-12-17); narrower, it stays below.
  const synopsisUp = useMediaQuery('(min-width: 1280px)');
  const synopsisEl = (
    <>
      {isPending ? (
          <div aria-busy="true" className="stack-10"><Skeleton height={18} /><Skeleton height={18} width="80%" /><Skeleton height={18} width="60%" /></div>
        ) : details?.synopsis ? (
          <section className="detail__section detail__section--synopsis" aria-label="Synopsis"><h2 className="detail__h" aria-hidden="true">Synopsis</h2><p className="synopsis">{details.synopsis}</p></section>
        ) : (
          <p className="discover-detail__note">{data?.failed ? "Couldn't load the details right now." : 'No synopsis for this one.'}</p>
        )}
    </>
  );
  return (
    <div className="screen has-backdrop" data-accent={accent ? '' : undefined} style={accent ? { ['--cover-accent' as string]: accent } : undefined}>
      <CoverBackdrop src={info.cover} className="backdrop--top" />
      <div className="detail-top">
        <BackButton to="/search" useHistory pc />
        <ShareButton rec={recFromEntry({ category, title: info.title, creator: info.creator, coverUrl: info.cover, rating: null, source: info.source, sourceId })} />
      </div>
      <div className="screen__body detail">
        <div className="detail__top">
          <HeroCover src={info.cover} alt={`${info.title} cover`} square={cfg.square} />
          <div className="detail__facts">
            <h1 className="detail__title">{info.title}</h1>
            {info.creator && <span className="detail__fact detail__fact--main">{info.creator}</span>}
            {meta && <span className="detail__fact">{meta}</span>}
            {details?.origin && <span className="detail__fact">{`${cfg.originLabel}: ${details.origin}`}</span>}
            <span className="detail__fact">{listLabel(category)}</span>
            {genres.length > 0 && (
              <span className="detail__genres">
                <span className="sr-only">{info.genres}</span>
                {genres.map((g, i) => <span key={`${g}-${i}`} className="genre-pill" aria-hidden="true">{g}</span>)}
              </span>
            )}
            {synopsisUp && synopsisEl}
          </div>
        </div>
        <div className="detail__media">
          <OpenInSpotify entry={media} />
          <PlayPreview entry={media} />
          <PlayTrailer entry={media} />
          <WatchJump media={media} />
          {site && (
            <a className="btn btn--secondary btn--compact" href={site} target="_blank" rel="noopener noreferrer"
              aria-label={`Open ${info.title} on ${SITE[info.source] ?? 'its site'} (opens in a new tab)`}>{SITE[info.source] ?? 'Source'} ↗</a>
          )}
        </div>

        {/* The same Rating and Status boxes as your own titles, in the same spot (Dan, 2026-12-17); list and Add below them. */}
        <div className="tiles discover-tiles" ref={rateBar}>
          {dup ? (
            <p className="friend-note" role="status">
              Already on your list. <Link to={`/entry/${dup.entryId}`}>Open it</Link>
            </p>
          ) : (
            <>
              {!planning && (
                <div className="tile tile--rating">
                  <label className="field-label" htmlFor={rateId}>Rating</label>
                  <input
                    id={rateId} className="input discover-add__input" type="number" inputMode="decimal" step="any" placeholder="Rate it"
                    value={rating} disabled={busy !== null} aria-invalid={ratingError ? true : undefined}
                    onChange={(e) => setRating(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commitRating(null); } }}
                    onBlur={(e) => commitRating(e.relatedTarget as Element | null)}
                  />
                  {ratingError && <p className="field-error" role="alert">{ratingError}</p>}
                </div>
              )}
              {(targetCfg.hasStatus || targetCfg.hasPlan) && (
                <div className="tile">
                  <label className="field-label" htmlFor={statusId}>Status</label>
                  <select id={statusId} className="input" value={status} disabled={busy !== null} onChange={(e) => setStatus(e.target.value as Status)}>
                    {(targetCfg.hasStatus ? STATUSES : [PLAN_STATUS]).map((st) => <option key={st} value={st}>{statusText(st, target)}</option>)}
                  </select>
                </div>
              )}
              <div className="tile discover-tiles__add">
                {targets.length > 1 && (
                  <label className="discover-detail__target">
                    <span>List</span>
                    <select className="input input--compact" value={target} disabled={busy !== null} onChange={(e) => setTarget(e.target.value as Category)}>
                      {targets.map((c) => <option key={c} value={c}>{listLabel(c)}</option>)}
                    </select>
                  </label>
                )}
                <Button variant="primary" className="discover-add__go" disabled={busy !== null || (!planning && !!ratingError)} onClick={() => void add()}>
                  {busy ? 'Adding…' : planning ? `Add to ${planName}` : rating.trim() && !ratingError ? 'Rate & add' : target === category ? 'Add to my list' : `Add to ${listLabel(target)}`}
                </Button>
                <p className="discover-detail__note">Nothing is saved unless you add it.</p>
              </div>
            </>
          )}
        </div>

        {!synopsisUp && synopsisEl}
        <WhereToWatch media={media} />
        <MoreLikeThis media={media} />
        <FriendsOnTitle title={{ category, title: info.title, creator: info.creator, source: info.source, sourceId }} backLabel={info.title} />
      </div>
    </div>
  );
}
