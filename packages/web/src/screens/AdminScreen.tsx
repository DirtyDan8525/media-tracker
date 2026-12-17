import { useAppSettings } from '../data/appSettings';
import { startTour } from './onboarding/tourStore';
import { WhatsNewCard } from './onboarding/WhatsNewCard';
import { WHATS_NEW } from '../whatsNew';
import { nameOf, type PublicUser } from '@media-tracker/shared';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ApiError } from '../api/client';
import { useAdmin, useAdminAction, useCopy, useMakeSignupLink, useResetLink, useRevokeSignupLink, useSignupLinks, type AdminAction, type SignupLink } from '../data/social';
import { Button } from '../design/components/Button';
import { EmptyState } from '../design/components/EmptyState';
import { IconButton } from '../design/components/IconButton';
import { Sheet } from '../design/components/Sheet';
import { Skeleton } from '../design/components/Skeleton';
import { useToast } from '../design/components/Toast';
import { useAdminApp, useAdminNumbers, useReloadEveryone } from '../data/adminApp';
import { accentName } from './admin/parts';
import { Icon } from '../design/components/Icon';
import { Link, useNavigate } from 'react-router';
import { PageHeader } from '../shell/PageHeader';
import { useSessionMe } from '../shell/SessionGate';
import { PersonAvatar } from './social/parts';
import '../design/admin.css';
import '../design/social.css';

const DONE: Record<AdminAction | 'restore', string> = { approve: 'Approved', decline: 'Declined', remove: 'Removed', restore: 'Restored', delete: 'Deleted' };
const VERB: Record<AdminAction | 'restore', string> = { approve: 'approve', decline: 'decline', remove: 'remove', restore: 'restore', delete: 'delete' };

/** "2 h ago", "1 d ago", "just now" (a request's age; Admin refetches on open, so no timer). */
export function ago(iso: string, now = Date.now()): string {
  const mins = Math.max(0, Math.floor((now - Date.parse(iso)) / 60_000));
  if (!Number.isFinite(mins)) return '';
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  if (mins < 48 * 60) return mins < 24 * 60 ? `${Math.floor(mins / 60)} h ago` : '1 d ago';
  return `${Math.floor(mins / (24 * 60))} d ago`;
}

/** Plain words for a failed admin call. */
export function adminError(err: unknown, action: AdminAction | 'restore' | 'reset', handle: string): string {
  if (err instanceof ApiError) {
    if (err.error === 'self') return action === 'delete' ? "You can't delete your own account." : "You can't remove your own access.";
    if (err.status === 403) return 'Only the admin can do this.';
    if (err.status === 404) return `${handle} has already changed. Refresh and look again.`;
  }
  const what = action === 'reset' ? 'make a reset link for' : VERB[action];
  return `Couldn't ${what} ${handle}. Check your connection and try again.`;
}

const handleOf = (u: Pick<PublicUser, 'username'>) => `@${u.username}`;

function Row({ user, sub, children }: { user: PublicUser; sub?: ReactNode; children?: ReactNode }) {
  const named = !!user.displayName;
  return (
    <li className="person person--admin">
      <PersonAvatar user={user} size={36} />
      <span className="person__meta">
        <span className="person__name">{nameOf(user)}</span>
        {(named || sub) && <span className="person__sub">{named ? handleOf(user) : null}{named && sub ? ' · ' : null}{sub}</span>}
      </span>
      {children}
    </li>
  );
}

function Section({ id, title, count, children }: { id: string; title: string; count?: number; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="group">
      <h2 id={id} className="group__title">{count === undefined ? title : `${title} · ${count}`}</h2>
      {children}
    </section>
  );
}

type Confirm = { kind: 'decline' | 'remove' | 'delete'; user: PublicUser };

const CONFIRM: Record<Confirm['kind'], { title: string; button: string }> = {
  decline: { title: 'Decline', button: 'Decline' },
  remove: { title: 'Remove', button: 'Remove access' },
  delete: { title: 'Delete', button: 'Delete account' },
};
const STATUS_WORDS: Record<SignupLink['status'], string> = { unused: 'Unused', used: 'Used', expired: 'Expired', revoked: 'Revoked' };
const statusText = (l: SignupLink) => (l.status === 'used' && l.usedBy ? `Used by @${l.usedBy}` : STATUS_WORDS[l.status]);

/** Sign-up links: make one (shown once, with Copy), see the recent ones, revoke an unused one. */
function SignupLinks() {
  const { data: links } = useSignupLinks();
  const make = useMakeSignupLink();
  const revoke = useRevokeSignupLink();
  const copy = useCopy();
  const [made, setMade] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function makeOne() {
    setError(null);
    try {
      setMade((await make.mutateAsync()).link);
    } catch {
      setError("Couldn't make a sign-up link. Check your connection and try again.");
    }
  }
  async function revokeOne(id: string) {
    setError(null);
    try {
      await revoke.mutateAsync(id);
    } catch {
      setError("Couldn't revoke that link. Refresh and look again.");
    }
  }

  return (
    <Section id="admin-links" title="Sign-up links">
      <p className="friend-note">Anyone who joins with one of these is approved right away.</p>
      <Button onClick={() => void makeOne()} disabled={make.isPending}>Make a sign-up link</Button>
      {error && <p role="alert" className="field-error">{error}</p>}
      {made && (
        <div className="admin-result" role="status" aria-label="Sign-up link">
          <b>Send this to your friend:</b>
          <div className="admin-result__link">
            <input className="link-box" readOnly value={made} aria-label="Sign-up link" onFocus={(e) => e.currentTarget.select()} />
            <Button onClick={() => void copy(made)}>Copy</Button>
          </div>
          <span className="hint">Works once, for 7 days.</span>
        </div>
      )}
      {links && links.length === 0 && <p className="friend-note">No links yet.</p>}
      {links && links.length > 0 && (
        <ul className="plain-list admin-links">
          {links.map((l) => (
            <li key={l.id} className="person person--admin">
              <span className="person__meta">
                <span className="person__name">{statusText(l)}</span>
                <span className="person__sub">made {ago(l.createdAt)}</span>
              </span>
              {l.status === 'unused' && (
                <Button compact aria-label="Revoke link" disabled={revoke.isPending} onClick={() => void revokeOne(l.id)}>Revoke</Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

/** Admin (route /admin, admin only): approve or decline sign-ups, reset passwords, remove and restore people. */
export function AdminScreen() {
  const me = useSessionMe();
  const { data, isPending, isError, refetch } = useAdmin();
  const act = useAdminAction();
  const makeLink = useResetLink();
  const copy = useCopy();
  const toast = useToast();
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [link, setLink] = useState<{ user: PublicUser; url: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const header = <PageHeader title="Admin" backTo="/more" backUsesHistory />;

  async function run(user: PublicUser, action: AdminAction, label: AdminAction | 'restore' = action): Promise<boolean> {
    setBusy(user.id);
    setError(null);
    try {
      await act.mutateAsync({ id: user.id, action });
      toast.show(`${DONE[label]} ${handleOf(user)}`);
      return true;
    } catch (err) {
      const msg = adminError(err, label, handleOf(user));
      setError(msg);
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function resetLink(user: PublicUser) {
    setBusy(user.id);
    setError(null);
    try {
      const { link: url } = await makeLink.mutateAsync(user.id);
      setLink({ user, url });
    } catch (err) {
      const msg = adminError(err, 'reset', handleOf(user));
      setError(msg);
    } finally {
      setBusy(null);
    }
  }

  if (isPending) {
    return (
      <div className="screen" aria-busy="true" aria-label="Loading">
        {header}
        <div className="screen__body stack-10"><Skeleton height={50} /><Skeleton height={64} /><Skeleton height={64} /></div>
      </div>
    );
  }
  if (isError || !data) {
    return (
      <div className="screen">
        {header}
        <div className="screen__body">
          <EmptyState icon="info" title="Couldn't load Admin" body="Check your connection and try again." actionLabel="Retry" onAction={() => void refetch()} />
        </div>
      </div>
    );
  }

  return (
    <div className="screen">
      {header}
      <div className="screen__body social-page">
        {error && <p role="alert" className="field-error">{error}</p>}
        <Section id="admin-requests" title="Requests" count={data.pending.length}>
          {data.pending.length === 0 ? (
            <p className="friend-note">No requests right now.</p>
          ) : (
            <ul className="people plain-list admin-requests">
              {data.pending.map((u) => (
                <Row key={u.id} user={u} sub={`asked ${ago(u.requestedAt)}`}>
                  <span className="person__actions">
                    <Button variant="primary" compact aria-label={`Approve ${handleOf(u)}`} disabled={busy === u.id} onClick={() => void run(u, 'approve')}>Approve</Button>
                    <Button compact aria-label={`Decline ${handleOf(u)}`} disabled={busy === u.id} onClick={() => setConfirm({ kind: 'decline', user: u })}>Decline</Button>
                  </span>
                </Row>
              ))}
            </ul>
          )}
        </Section>

        <SignupLinks />

        <Section id="admin-members" title="Members" count={data.active.length}>
          <ul className="people plain-list">
            {data.active.map((u) => (
              <Row key={u.id} user={u}>
                {u.id === me.id ? <span className="person__you">You</span> : (
                  <RowMenu user={u} disabled={busy === u.id} onReset={() => void resetLink(u)} onRemove={() => setConfirm({ kind: 'remove', user: u })} onDelete={() => setConfirm({ kind: 'delete', user: u })} />
                )}
              </Row>
            ))}
          </ul>
          {link && (
            <div className="admin-result" role="status" aria-label="Reset link">
              <b>Send this to {handleOf(link.user)}:</b>
              <div className="admin-result__link">
                <input className="link-box" readOnly value={link.url} aria-label="Reset link" onFocus={(e) => e.currentTarget.select()} />
                <Button onClick={() => void copy(link.url)}>Copy</Button>
              </div>
              <span className="hint">Works once, for 24 hours.</span>
            </div>
          )}
        </Section>

        {data.removed.length > 0 && (
          <Section id="admin-removed" title="Removed" count={data.removed.length}>
            <ul className="people plain-list">
              {data.removed.map((u) => (
                <Row key={u.id} user={u}>
                  <Button compact aria-label={`Restore ${handleOf(u)}`} disabled={busy === u.id} onClick={() => void run(u, 'approve', 'restore')}>Restore</Button>
                </Row>
              ))}
            </ul>
          </Section>
        )}

        <AdminHub />
      </div>

      {confirm && (
        <Sheet open title={`${CONFIRM[confirm.kind].title} ${handleOf(confirm.user)}?`} onClose={() => setConfirm(null)}
          footer={
            <div className="btn-row">
              <Button className="btn--danger" disabled={busy === confirm.user.id}
                onClick={() => void run(confirm.user, confirm.kind).then((ok) => { if (ok) setConfirm(null); })}>
                {CONFIRM[confirm.kind].button}
              </Button>
              <Button onClick={() => setConfirm(null)}>Cancel</Button>
            </div>
          }>
          <p className="hint">
            {confirm.kind === 'delete'
              ? `Delete ${handleOf(confirm.user)} and all their lists? This can't be undone.`
              : confirm.kind === 'decline' ? "The request is deleted. They can sign up again if they want to." : "They won't be able to sign in. Their data stays."}
          </p>
        </Sheet>
      )}
    </div>
  );
}

/** The ⋯ button on a member's row: Reset password link, Remove access, Delete account. */
function RowMenu({ user, disabled, onReset, onRemove, onDelete }: { user: PublicUser; disabled: boolean; onReset: () => void; onRemove: () => void; onDelete: () => void }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', close);
    wrap.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);
  const pick = (fn: () => void) => () => { setOpen(false); fn(); };
  return (
    <div className="person__menu" ref={wrap}
      onKeyDown={(e) => { if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false); wrap.current?.querySelector<HTMLElement>('button[aria-haspopup]')?.focus(); } }}>
      <IconButton label={`More actions for ${handleOf(user)}`} icon="more" aria-haspopup="menu" aria-expanded={open} disabled={disabled} onClick={() => setOpen((v) => !v)} />
      {open && (
        <div role="menu" aria-label={`Actions for ${handleOf(user)}`} className="menu">
          <button type="button" role="menuitem" className="menu__item" onClick={pick(onReset)}>Reset password link</button>
          <button type="button" role="menuitem" className="menu__item" onClick={pick(onRemove)}>Remove access</button>
          <button type="button" role="menuitem" className="menu__item" onClick={pick(onDelete)}>Delete account</button>
        </div>
      )}
    </div>
  );
}

/** The rest of Admin, one row per sub-page with a one-line summary (AdminHome): each opens /admin/<section>. */
function AdminHub() {
  const app = useAdminApp().data;
  const numbers = useAdminNumbers().data;
  const st = app?.settings;
  const offCount = st ? Object.values(st.features).filter((v) => !v).length : null;
  const customContent = app ? ['whatsNew', 'comingSoon', 'about'].some((k) => app.set.includes(k as never)) : null;
  const rows: { to: string; title: string; sub: string | null }[] = [
    { to: '/admin/numbers', title: 'Numbers', sub: numbers ? `${numbers.members} members · ${numbers.active7} active this week` : null },
    { to: '/admin/announcement', title: 'Announcement', sub: st ? (st.announcement.text ? 'On' : 'Off') : null },
    { to: '/admin/switches', title: 'Switches', sub: offCount === null ? null : offCount === 0 ? 'All on' : `${offCount} off` },
    { to: '/admin/lists', title: 'Lists', sub: st ? `${st.lists.order.length - st.lists.hidden.length} shown` : null },
    { to: '/admin/look', title: 'App text and look', sub: st ? `${st.defaults.theme} · ${st.brand.accent ? `${accentName(st.brand.accent).toLowerCase()} accent` : 'theme accent'}` : null },
    { to: '/admin/defaults', title: 'Defaults for new people', sub: st ? `${st.defaults.lists.length} lists on · private titles ${st.defaults.privateByDefault ? 'on' : 'off'}` : null },
    { to: '/admin/content', title: "What's new / Coming soon / About", sub: customContent === null ? null : customContent ? 'Custom text' : 'Built-in text' },
    { to: '/admin/media', title: 'Photos and voice memos', sub: st ? `Kept ${st.media.retentionMonths} months · ${st.media.capMb} MB per person` : null },
    { to: '/admin/moderation', title: 'Moderation', sub: 'Recent comments' },
    { to: '/admin/lookup', title: 'Lookup tools', sub: 'Check sources, why a title was missed' },
    { to: '/admin/backup', title: 'Backup', sub: 'Download a copy of everything' },
  ];
  return (
    <>
    <section aria-labelledby="admin-more" className="group">
      <h2 id="admin-more" className="group__title">More</h2>
      <nav aria-label="Admin sections" className="group__card admin-hub">
        {rows.map((r) => (
          <Link key={r.to} to={r.to} className="admin-hub__row">
            <span className="admin-hub__text">
              <span className="admin-hub__title">{r.title}</span>
              {r.sub && <span className="admin-hub__sub">{r.sub}</span>}
            </span>
            <span className="group__chev"><Icon name="chevron" size={18} /></span>
          </Link>
        ))}
      </nav>
    </section>
    <UpdateEveryone />
    <PreviewOnboarding />
    </>
  );
}

/** Preview what new people see (Dan, 2026-12-17): the tour and the What's new card, for you only. Saves nothing. */
function PreviewOnboarding() {
  const navigate = useNavigate();
  const app = useAppSettings();
  const latest = (app.whatsNew ?? WHATS_NEW)[0];
  const [news, setNews] = useState(false);
  return (
    <section aria-labelledby="admin-preview" className="group">
      <h2 id="admin-preview" className="group__title">Preview for new people</h2>
      <div className="admin-card">
        <p className="hint">See the first-run tour or the What's new card as others will. Only you see it, and nothing is saved.</p>
        <div className="btn-row">
          <Button onClick={() => { navigate('/'); startTour(); }}>Start the tour</Button>
          {latest && <Button onClick={() => setNews(true)}>Show the What's new card</Button>}
        </div>
      </div>
      {news && latest && <WhatsNewCard release={latest} onClose={() => setNews(false)} />}
    </section>
  );
}

/** "Update everyone's app": every device checks for a new version and reloads the next time it is opened (see pwa/reloadWatcher.ts). */
function UpdateEveryone() {
  const send = useReloadEveryone();
  const [asking, setAsking] = useState(false);
  const [sentAt, setSentAt] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  async function confirm() {
    setFailed(false);
    try {
      const r = await send.mutateAsync();
      setSentAt(r.reloadAt);
      setAsking(false);
    } catch {
      setFailed(true);
    }
  }
  const time = sentAt ? new Date(sentAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : null;
  return (
    <section aria-labelledby="admin-reload" className="group">
      <h2 id="admin-reload" className="group__title">Update everyone's app</h2>
      <div className="admin-card">
        <p className="hint">Everyone's app reloads to the newest version the next time they open it. Use after a deploy.</p>
        <Button onClick={() => { setFailed(false); setAsking(true); }}>Update everyone's app</Button>
        {time && <p role="status" className="admin-ok">Sent at {time}. Some devices may take up to a minute to pick it up.</p>}
      </div>
      <Sheet open={asking} title="Update everyone's app?" onClose={() => { if (!send.isPending) setAsking(false); }}
        footer={
          <div className="btn-stack">
            <Button className="btn--big" variant="primary" disabled={send.isPending} onClick={() => void confirm()}>Update everyone</Button>
            <Button className="btn--big" disabled={send.isPending} onClick={() => setAsking(false)}>Cancel</Button>
          </div>
        }>
        <p className="hint">Every device reloads to the newest version the next time it is opened. Anyone typing is left alone until they finish.</p>
        {failed && <p role="alert" className="field-error">Couldn't send it. Check your connection and try again.</p>}
      </Sheet>
    </section>
  );
}
