// "Friends" on a title page and the Discover preview (Dan, 2026-12-16): who else has this title, with their rating or status.
import { formatRating, nameOf, PLAN_STATUS, type Category } from '@media-tracker/shared';
import { Link } from 'react-router';
import { useFriendsOnTitle, type FriendOnTitle, type TitleRef } from '../../data/friendsOnTitle';
import { Avatar } from '../../design/components/Avatar';
import { statusText } from '../../lists/registry';
import { backState } from '../../shell/BackButton';
import '../../design/friends-on-title.css';

/** What a friend's chip says: their rating, else their status ("plans to watch", "watching"), else "has it". */
export function friendLine(f: FriendOnTitle, category: Category): string {
  if (f.rating !== null) return formatRating(f.rating);
  if (f.status === PLAN_STATUS) return statusText(PLAN_STATUS, category).replace(/^Plan to/, 'plans to');
  if (f.status) return statusText(f.status, category).split(' / ')[0]!.toLowerCase();
  return 'has it';
}

export function FriendsOnTitle({ title, backLabel }: { title: TitleRef; backLabel: string }) {
  const { data } = useFriendsOnTitle(title);
  if (!data || data.length === 0) return null;
  return (
    <section className="detail__section friends-on-title" aria-labelledby="friends-on-title">
      <h2 id="friends-on-title" className="detail__h">Friends</h2>
      <ul className="friends-on-title__list plain-list">
        {data.map((f) => (
          <li key={f.user.id}>
            <Link className="friends-on-title__chip" to={`/u/${f.user.username}/entry/${f.entryId}`} state={backState(backLabel)}>
              <Avatar user={f.user} size={28} />
              <span className="friends-on-title__name">{nameOf(f.user)}</span>
              <span className={`friends-on-title__what${f.rating !== null ? ' friends-on-title__what--rating' : ''}`}>{friendLine(f, title.category)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
