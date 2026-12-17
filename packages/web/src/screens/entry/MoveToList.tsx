// Move to another list (Dan, 2026-12-17): a show you kept under TV that belongs on Anime. Keeps notes, tags, dates, comments
// and reactions; the rating is fitted again on the new list from the number you typed.
import type { Category, Entry } from '@media-tracker/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Link } from 'react-router';
import { ApiError, api } from '../../api/client';
import { removeEntryFromCache, writeEntry, entriesKey } from '../../data/entryCache';
import { ratingSetKey } from '../../data/ratings';
import { Button } from '../../design/components/Button';
import { Sheet } from '../../design/components/Sheet';
import { useToast } from '../../design/components/Toast';
import { listLabel } from '../../lists/registry';
import { useEnabledLists } from '../../shell/useLists';

export function MoveToListSheet({ entry, onClose }: { entry: Entry; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const id = useId();
  const targets = useEnabledLists().filter((c) => c !== 'youtube' && c !== entry.category);
  const [target, setTarget] = useState<Category | ''>(targets[0] ?? '');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ text: string; dupOf?: string } | null>(null);

  async function move() {
    if (!target) return;
    setBusy(true);
    setProblem(null);
    try {
      const moved = await api.post<Entry>(`/api/entries/${entry.id}/move`, { category: target });
      removeEntryFromCache(qc, entry);
      writeEntry(qc, moved);
      for (const c of [entry.category, target]) {
        void qc.invalidateQueries({ queryKey: entriesKey(c) });
        void qc.invalidateQueries({ queryKey: ratingSetKey(c) });
      }
      toast.show(`Moved to ${listLabel(target)}`);
      onClose();
    } catch (err) {
      const body = err instanceof ApiError ? (err.body as { error?: string; duplicateOf?: string } | undefined) : undefined;
      if (body?.error === 'duplicate') setProblem({ text: `It's already on ${listLabel(target)}.`, dupOf: body.duplicateOf });
      else if (body?.error === 'has_seasons') setProblem({ text: `Its seasons can't go to ${listLabel(target)}. Remove them first, or pick another list.` });
      else setProblem({ text: "Couldn't move it. Try again." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open title="Move to another list" onClose={onClose}
      footer={(
        <div className="detail__actions">
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={busy || !target} onClick={() => void move()}>{busy ? 'Moving…' : 'Move'}</Button>
        </div>
      )}>
      {targets.length === 0 ? <p>Turn on another list in Settings first.</p> : (
        <div className="stack-10">
          <label className="field-label" htmlFor={id}>Move {entry.title} to</label>
          <select id={id} className="input" value={target} disabled={busy} onChange={(e) => setTarget(e.target.value as Category)}>
            {targets.map((c) => <option key={c} value={c}>{listLabel(c)}</option>)}
          </select>
          <p className="field-hint">Notes, tags, dates, comments and reactions come along. Its rating is fitted again on the new list.</p>
          {problem && <p className="field-error" role="alert">{problem.text} {problem.dupOf && <Link to={`/entry/${problem.dupOf}`} onClick={onClose}>Open it</Link>}</p>}
        </div>
      )}
    </Sheet>
  );
}
