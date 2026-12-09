import { formatRating, type Category, type Entry } from '@media-tracker/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useMemo, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { logOut } from '../data/logout';
import { useFriends } from '../data/social';
import { useRemoveAvatar, useSaveAvatar } from '../data/useAvatar';
import { useAllEntries } from '../data/useEntries';
import { Avatar } from '../design/components/Avatar';
import { Button } from '../design/components/Button';
import { CoverImage } from '../design/components/CoverImage';
import { Icon } from '../design/components/Icon';
import { useToast } from '../design/components/Toast';
import { sortEntries } from '../lists/sort';
import { useAppSettings } from '../data/appSettings';
import { useEnabledLists } from '../shell/useLists';
import { computeStats } from '../ratings/stats';
import { numberOnes } from '../ratings/topFive';
import { useAddFriend } from '../shell/AddFriendHost';
import { useCurrentList } from '../shell/currentList';
import { bannerLook } from '../data/banner';
import { BannerSheet } from './profile/BannerSheet';
import { useIsWide } from '../hooks';
import { PageHeader } from '../shell/PageHeader';
import { useSessionMe } from '../shell/SessionGate';
import { CropSheet, PhotoPreviewSheet, type CropRect } from './profile/AvatarEditor';
import { AvatarTooBigError, makeAvatar, readImage } from './profile/avatarImage';
import { EditProfileSheet } from './profile/EditProfileSheet';
import { ShareProfileButton } from './profile/ShareProfileButton';
import '../design/settings.css';
import '../design/nav.css';
import '../design/wide.css';
import '../design/plan.css';
import { listCfg, listLabel } from '../lists/registry';

const READ_ERROR = "Couldn't read that image. Try a JPEG or PNG.";
const SAVE_ERROR = "Couldn't save your photo. Try again.";
const TOO_BIG = 'That photo has too much detail to shrink. Try another.';
const DASH = '—';

/** "November 2026" from `users.created_at` (an ISO string; SQLite's "YYYY-MM-DD HH:MM:SS" counts as UTC). */
function memberSince(createdAt: string | null): string | null {
  if (!createdAt) return null;
  const iso = /(?:[zZ]|[+-]\d\d:?\d\d)$/.test(createdAt) ? createdAt : `${createdAt.replace(' ', 'T')}Z`;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

/** The banner's cover: the highest-rated title that has one, across the enabled lists. */
function bannerCover(byCategory: Partial<Record<Category, Entry[]>>, lists: Category[]): string | null {
  const rows = lists.flatMap((c) => byCategory[c] ?? []).filter((e) => e.coverUrl && e.rating !== null);
  return sortEntries(rows, 'rating')[0]?.coverUrl ?? null;
}

/** Profile (route /profile, B12): banner, photo, who you are, numbers, My #1s, then Top 5 / Stats / Settings and Log out. */
export function ProfileScreen() {
  const me = useSessionMe();
  const wide = useIsWide();
  const qc = useQueryClient();
  const toast = useToast();
  const addFriend = useAddFriend();
  const { features } = useAppSettings();
  const friends = useFriends();
  const current = useCurrentList();
  const save = useSaveAvatar();
  const remove = useRemoveAvatar();
  const lists = useEnabledLists();
  const { data, isPending } = useAllEntries(lists);

  const all = useMemo(() => computeStats(data, lists).all, [data, lists]);
  const ones = useMemo(() => numberOnes(data, lists), [data, lists]);
  const cover = useMemo(() => bannerCover(data, lists), [data, lists]);
  // The banner you picked (Dan, 2026-12-08): your #1 by default, a title's cover, or a colour.
  const allRows = useMemo(() => lists.flatMap((c) => data[c] ?? []), [data, lists]);
  const chosen = me.banner?.kind === 'entry' ? allRows.find((e) => e.id === me.banner?.entryId)?.coverUrl || null : null;
  const look = bannerLook(me.banner, cover, chosen);
  const fill = me.banner?.kind === 'color' || me.banner?.kind === 'theme';
  const [bannerOpen, setBannerOpen] = useState(false);
  // Until every list has loaded (or failed), the totals would be partial: show a dash instead of a wrong number.
  const waiting = isPending && lists.some((c) => !data[c]);
  const num = (n: number | string) => (waiting ? DASH : n);

  const fileInput = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState(false);
  const [reading, setReading] = useState(false);
  const [image, setImage] = useState<ImageBitmap | null>(null);
  const [draft, setDraft] = useState<{ type: 'image/webp' | 'image/jpeg'; data: string } | null>(null);

  const since = memberSince(me.createdAt);
  const requests = friends.data?.incoming.length ?? 0;

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ''; // the same file can be chosen again
    if (!file) return;
    setReading(true);
    try {
      setImage(await readImage(file));
    } catch {
      toast.show(READ_ERROR);
    } finally {
      setReading(false);
    }
  }

  function closeImage() {
    image?.close?.();
    setImage(null);
  }

  async function usePhoto(rect: CropRect) {
    if (!image) return;
    try {
      const made = await makeAvatar(image, rect);
      setDraft({ type: made.type, data: made.data });
      closeImage();
    } catch (err) {
      closeImage();
      toast.show(err instanceof AvatarTooBigError ? TOO_BIG : READ_ERROR);
    }
  }

  async function savePhoto() {
    if (!draft) return;
    try {
      await save.mutateAsync(draft);
      setDraft(null);
      toast.show('Photo saved');
    } catch {
      toast.show(SAVE_ERROR);
    }
  }

  async function removePhoto() {
    try {
      await remove.mutateAsync();
      toast.show('Photo removed');
    } catch {
      toast.show("Couldn't remove your photo. Try again.");
    }
  }

  return (
    <div className="screen profile">
      <PageHeader title="Profile" className={fill ? 'profile__banner profile__banner--fill' : 'profile__banner'} backdrop={look.src} style={look.style}
        backTo={current ? `/list/${current}` : '/more'} backUsesHistory
        actions={<ShareProfileButton />} />
      {bannerOpen && <BannerSheet open current={me.banner} entries={allRows} topCover={cover} onClose={() => setBannerOpen(false)} />}
      <div className="screen__body profile__body">
        {/* 2026-12 look: a rounded-square photo over the banner with the buttons beside it, then the name, left-aligned. */}
        <div className="profile__id">
          <div className="profile__photo"><Avatar me={me} size={96} viewable /></div>
          <input ref={fileInput} type="file" accept="image/*" hidden aria-label="Choose a photo" onChange={(e) => void onFile(e)} />
          <div className="profile__text">
            {me.displayName && <h2 className="profile__display">{me.displayName}</h2>}
            <p className="profile__name">@{me.username}</p>
            {since && <p className="profile__since">Member since {since}</p>}
            {me.bio && <p className="profile__bio">{me.bio}</p>}
          </div>
          {/* Phone: Edit profile / Add friend, then the photo and banner pills under them. PC: the pills on top, each over the
              button below it, everything sitting on the photo's bottom line (Dan, 2026-12-08). */}
          <div className="profile__hero-actions">
            <div className="profile__main-actions">
              <Button variant="secondary" compact className="profile__edit" onClick={() => setEditing(true)}>Edit profile</Button>
              {features.friends && <Button variant="primary" compact className="profile__add-friend" onClick={addFriend}>Add friend</Button>}
            </div>
            {wide && <div className="profile__photo-actions">
              <Button compact className="profile__pill" disabled={reading} aria-busy={reading} aria-label={reading ? 'Reading photo…' : 'Change photo'} onClick={() => fileInput.current?.click()}>
                <Icon name="upload" size={16} />{reading ? 'Reading…' : 'Photo'}
              </Button>
              {me.avatarAt && <Button compact className="profile__pill" disabled={remove.isPending} aria-label="Remove photo" onClick={() => void removePhoto()}><Icon name="close" size={16} />Remove</Button>}
              <Button compact className="profile__pill" aria-label="Change banner" onClick={() => setBannerOpen(true)}><Icon name="image" size={16} />Banner</Button>
            </div>}
            {!wide && reading && <p className="profile__reading" role="status">Reading photo…</p>}
          </div>
        </div>

        <div className="profile__tiles">
          <Tile value={num(all.entries)} label="Titles" />
          <Tile value={num(all.rated)} label="Rated" />
          <Tile value={waiting ? DASH : all.average === null ? DASH : formatRating(Math.round(all.average * 10) / 10)} label="Avg" />
          {features.friends && <Tile value={friends.data ? friends.data.friends.length : DASH} label="Friends" to="/friends" />}
        </div>
        {features.friends && requests > 0 && (
          <Link to="/friends" className="profile__requests">
            {requests === 1 ? '1 friend request' : `${requests} friend requests`}
          </Link>
        )}

        <div className="profile__col">
        <section aria-labelledby="profile-ones" className="profile__ones">
          <h2 id="profile-ones" className="group__title">My #1s</h2>
          {ones.length === 0 ? (
            <p className="profile__empty">{waiting ? 'Loading your lists…' : 'Rate something to see your #1 of each list here.'}</p>
          ) : (
            <ul className="profile__strip plain-list">
              {ones.map((e) => (
                <li key={e.id}>
                  <Link to={`/entry/${e.id}`} className="profile__strip-link" aria-label={`${listLabel(e.category)} #1: ${e.title}`}>
                    <CoverImage src={e.coverUrl} alt={`${e.title} cover`} width={80} square={listCfg(e.category).square} />
                    <span className="profile__strip-title" aria-hidden="true">{e.title}</span>
                    <span className="profile__strip-label">{listLabel(e.category)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        </div>

        <div className="profile__col">
        <div className="group__card">
          <Link to="/top5" className="group__row">
            <span className="group__row-start"><span className="tile-icon"><Icon name="top5" size={18} /></span>My Top 5</span>
            <span className="group__chev"><Icon name="chevron" size={18} /></span>
          </Link>
          <Link to="/stats" className="group__row">
            <span className="group__row-start"><span className="tile-icon"><Icon name="stats" size={18} /></span>Stats</span>
            <span className="group__chev"><Icon name="chevron" size={18} /></span>
          </Link>
          <Link to="/settings" className="group__row">
            <span className="group__row-start"><span className="tile-icon"><Icon name="settings" size={18} /></span>Settings</span>
            <span className="group__chev"><Icon name="chevron" size={18} /></span>
          </Link>
        </div>

        <div className="profile__logout">
          <Button className="profile__logout-btn" onClick={() => void logOut(qc)}><Icon name="logout" size={18} />Log out</Button>
        </div>
        </div>
      </div>

      {editing && <EditProfileSheet me={me} onClose={() => setEditing(false)} pictures={wide ? undefined : {
        onPhoto: () => { setEditing(false); fileInput.current?.click(); },
        onRemovePhoto: me.avatarAt ? () => { setEditing(false); void removePhoto(); } : undefined,
        onBanner: () => { setEditing(false); setBannerOpen(true); },
      }} />}
      {image && <CropSheet image={image} onUse={(r) => void usePhoto(r)} onCancel={closeImage} />}
      {draft && <PhotoPreviewSheet photo={draft} saving={save.isPending} onSave={() => void savePhoto()} onCancel={() => setDraft(null)} />}
    </div>
  );
}

function Tile({ value, label, wide, to, children }: { value: number | string; label: string; wide?: boolean; to?: string; children?: ReactNode }) {
  const stat = (
    <dl className="profile-stat">
      <div><dt>{label}</dt><dd>{value}</dd></div>
    </dl>
  );
  return (
    <div className={wide ? 'profile-tile profile-tile--wide' : 'profile-tile'}>
      {to ? <Link to={to} className="profile-tile__link">{stat}</Link> : stat}
      {children}
    </div>
  );
}
