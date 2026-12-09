import { Link } from 'react-router';
import { useFeature } from '../../data/appSettings';
import { conversationTitle, useConversations, useRecommended } from '../../data/messages';
import type { ConversationSummary } from '@media-tracker/shared';
import { EmptyState } from '../../design/components/EmptyState';
import { Icon } from '../../design/components/Icon';
import { Skeleton } from '../../design/components/Skeleton';
import { useIsWide, useNow } from '../../hooks';
import { CoverBackdrop } from '../../design/components/CoverBackdrop';
import { useBackdropCover } from './useBackdropCover';
import { PageHeader } from '../../shell/PageHeader';
import { useSessionMe } from '../../shell/SessionGate';
import { ChatAvatar } from './ChatAvatar';
import { listTime, previewOf } from './format';
import '../../design/messages.css';

/** The Messages list (route /messages): your chats, newest first; polls every 30 s and on focus. */
export function MessagesScreen() {
  const me = useSessionMe();
  const list = useConversations();
  const recs = useRecommended();
  const now = useNow();
  const wide = useIsWide();
  const cover = useBackdropCover([], wide);
  // Only recommendations you haven't seen yet (their chat not opened since they arrived) count.
  const recCount = recs.data?.filter((i) => i.unread).length ?? 0;
  // Phone: Messages sits under the Friends tab, so its back arrow goes to Friends (without Friends it keeps the profile button).
  const friendsOn = useFeature('friends');
  const header = <PageHeader title="Messages" {...(friendsOn ? { backTo: '/friends' } : { profile: true })} />;
  const newRow = (
    <div className="messages-new" role="group" aria-label="Start a chat">
      <Link to="/messages/new" className="btn btn--primary"><Icon name="plus" size={18} />New chat</Link>
      <Link to="/messages/new?group=1" className="btn btn--secondary"><Icon name="group" size={18} />New group</Link>
    </div>
  );
  if (list.isPending) {
    return (
      <div className="screen" aria-busy="true" aria-label="Loading">
        {header}
        <div className="screen__body stack-10"><Skeleton height={64} /><Skeleton height={64} /><Skeleton height={64} /></div>
      </div>
    );
  }
  if (list.isError || !list.data) {
    return (
      <div className="screen">
        {header}
        <div className="screen__body">
          <EmptyState icon="info" title="Couldn't load your messages" body="Check your connection and try again." actionLabel="Retry" onAction={() => void list.refetch()} />
        </div>
      </div>
    );
  }
  const body = (
      <div className="screen__body stack-10 messages-page">
        {newRow}
        <Link to="/messages/recommended" className="group__row messages-rec-link">
          <span className="group__row-start"><span className="tile-icon"><Icon name="share" size={18} /></span>Recommended to you{recCount > 0 ? ` · ${recCount}` : ''}</span>
          <span className="group__chev"><Icon name="chevron" size={18} /></span>
        </Link>
        {list.data.length === 0 ? (
          <EmptyState icon="messages" title="No messages yet" body="Chat with a friend, or start a group." actionLabel="Message a friend" actionHref="/messages/new" />
        ) : (
          <ConvoList conversations={list.data} meId={me.id} now={now} />
        )}
      </div>
  );
  // PC: a centred column over a blurred cover of one of your top titles (picked once per visit).
  if (wide) {
    return (
      <div className="screen messages-screen has-backdrop">
        <CoverBackdrop src={cover} className="backdrop--side" />
        <div className="messages-col">{header}{body}</div>
      </div>
    );
  }
  return <div className="screen">{header}{body}</div>;
}

/** The chats, newest first: the Messages page, and on PC the column beside an open chat (activeId marks it). */
export function ConvoList({ conversations, meId, now, activeId }: { conversations: ConversationSummary[]; meId: string; now: Date; activeId?: string }) {
  return (
    <ul className="plain-list convo-list" aria-label="Chats">
      {conversations.map((c) => {
        const title = conversationTitle(c, meId);
        const preview = previewOf(c, meId);
        const when = c.last ? listTime(c.last.createdAt, now) : '';
        const current = c.id === activeId;
        return (
          <li key={c.id}>
            <Link to={`/messages/${c.id}`} className={`convo${c.unread ? ' is-unread' : ''}${current ? ' is-current' : ''}`} aria-current={current ? 'page' : undefined}
              aria-label={`${title}${c.unread ? ', unread' : ''}${c.muted ? ', muted' : ''}. ${preview}${when ? `, ${when}` : ''}`}>
              <ChatAvatar conversation={c} meId={meId} />
              <span className="convo__meta">
                <span className="convo__title">{title}</span>
                <span className="convo__preview">{preview}</span>
              </span>
              <span className="convo__end">
                <span className="convo__time">{when}</span>
                {c.muted && <span className="convo__muted"><Icon name="bell-off" size={14} /></span>}
                {c.unread && <span className="nav-dot nav-dot--inline" aria-hidden="true" />}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** PC, beside an open chat (2026-12 look, Discord-style): the chats, so switching is one click; New chat and Recommended on top. */
export function ChatsColumn({ activeId }: { activeId: string }) {
  const me = useSessionMe();
  const list = useConversations();
  const recs = useRecommended();
  const now = useNow();
  const recCount = recs.data?.filter((i) => i.unread).length ?? 0;
  return (
    <section className="chats-col" aria-label="Your chats">
      <div className="chats-col__head">
        <Link to="/messages" className="chats-col__title">Messages</Link>
        <span className="chats-col__actions">
          <Link to="/messages/new?group=1" className="icon-btn icon-btn--plain" aria-label="New group" title="New group"><Icon name="group" size={20} /></Link>
          <Link to="/messages/new" className="icon-btn icon-btn--plain chats-col__new" aria-label="New chat" title="New chat"><Icon name="plus" size={22} /></Link>
        </span>
      </div>
      <Link to="/messages/recommended" className="chats-col__rec">
        <Icon name="share" size={18} /><span>Recommended to you</span>{recCount > 0 && <span className="chats-col__rec-n">{recCount}</span>}
      </Link>
      {list.data && <ConvoList conversations={list.data} meId={me.id} now={now} activeId={activeId} />}
    </section>
  );
}
