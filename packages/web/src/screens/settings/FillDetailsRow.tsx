import { useId, useState } from 'react';
import { Link } from 'react-router';
import { useBackfill } from '../../backfill/useBackfill';
import { Button } from '../../design/components/Button';
import { CoverImage } from '../../design/components/CoverImage';
import { ProgressBar } from '../../design/components/ProgressBar';
import { Sheet } from '../../design/components/Sheet';
import { backState } from '../../shell/BackButton';
import { listCfg, listLabel } from '../../lists/registry';

export const needsPickText = (n: number) => `${n} ${n === 1 ? 'needs' : 'need'} you to pick the right match`;

/** Settings → Your data → "Fill in details": Start / Pause, a progress bar and what is left. */
export function FillDetailsRow() {
  const { running, done, total, needsReview, review, pending, start, stop } = useBackfill();
  const labelId = useId();
  const [reviewing, setReviewing] = useState(false);
  const inRun = total > 0 && (running || done < total);
  const reviewText = needsReview > 0 ? needsPickText(needsReview) : '';

  let status: string;
  if (inRun) status = [`${done} of ${total}`, reviewText].filter(Boolean).join(' · ');
  else if (pending === null) status = 'Checking your titles…';
  // After a run, what is still waiting is what a source couldn't answer just now (Start tries those again).
  else if (pending > 0 && total > 0) status = [`${pending} ${pending === 1 ? 'title' : 'titles'} couldn't be looked up just now: Start tries again`, reviewText].filter(Boolean).join(' · ');
  else if (pending > 0) status = [`${pending} ${pending === 1 ? 'title' : 'titles'} still need details`, reviewText].filter(Boolean).join(' · ');
  else status = ['All details filled in', reviewText].filter(Boolean).join(' · ');

  return (
    <div role="group" aria-labelledby={labelId} className="fill-row">
      <div className="fill-row__top">
        <span id={labelId}>Fill in details</span>
        {running
          ? <Button variant="ghost" compact onClick={stop}>Pause</Button>
          : <Button variant="ghost" compact onClick={start} disabled={pending === 0 && !inRun}>Start</Button>}
      </div>
      {inRun && <ProgressBar label="Fill in details progress" value={done} max={total} />}
      <span className="fill-row__status">{status}</span>
      {/* The titles to check, so you can find them (Dan, 2026-12-09): each opens its page with "Pick the right match". */}
      {needsReview > 0 && !running && <Button compact className="fill-row__review" onClick={() => setReviewing(true)}>Pick matches ({needsReview})</Button>}
      <Link className="link-btn fill-row__fix" to="/fix-matches" state={backState('Settings')}>Fix matches</Link>
      {reviewing && (
        <Sheet open title="Pick the right match" onClose={() => setReviewing(false)}>
          <p className="field-hint">We weren't sure which title these are. Open one to pick its match, or leave it as it is.</p>
          <ul className="plain-list fill-review">
            {review.map((e) => (
              <li key={e.id}>
                <Link to={`/entry/${e.id}`} state={backState('Settings')} className="fill-review__row" onClick={() => setReviewing(false)}>
                  <CoverImage src={e.coverUrl} alt="" width={36} square={listCfg(e.category).square} />
                  <span className="fill-review__text"><span className="fill-review__title">{e.title}</span><span className="muted">{listLabel(e.category)}{e.creator ? ` · ${e.creator}` : ''}</span></span>
                </Link>
              </li>
            ))}
          </ul>
        </Sheet>
      )}
    </div>
  );
}
