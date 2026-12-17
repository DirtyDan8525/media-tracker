// Undo for deleting a title (Dan, 2026-12-17). The title leaves the screen at once and the toast offers Undo; the real
// DELETE goes out when the toast is gone (7 s), or straight away if the app is closed first, so nothing is lost or kept
// by accident. Undo just brings it back from the server.
import type { Entry } from '@media-tracker/shared';
import type { QueryClient } from '@tanstack/react-query';
import { api } from '../api/client';
import { removeEntryFromCache } from './entryCache';
import { refetchAfterDelete, retryOnConflict } from './ratings';

/** A little past the toast's own 7 s, so Undo is never shown for a title already gone. */
export const UNDO_MS = 7500;

const pending = new Map<string, { timer: ReturnType<typeof setTimeout>; run: () => void }>();

function flushOnClose() {
  for (const [id, p] of pending) {
    clearTimeout(p.timer);
    // keepalive: the request outlives the page.
    void fetch(`/api/entries/${encodeURIComponent(id)}`, { method: 'DELETE', credentials: 'same-origin', keepalive: true }).catch(() => undefined);
  }
  pending.clear();
}
if (typeof window !== 'undefined') window.addEventListener('pagehide', flushOnClose);

export interface UndoToast { show: (message: string, action?: { label: string; onClick: () => void }) => void }

/** Hides the title now and deletes it after the Undo window. */
export function deleteWithUndo(qc: QueryClient, toast: UndoToast, entry: Pick<Entry, 'id' | 'category' | 'title'>): void {
  removeEntryFromCache(qc, entry);
  const run = () => {
    pending.delete(entry.id);
    // A 409 (the list was being re-fitted) is tried once more.
    void retryOnConflict(() => api.del(`/api/entries/${entry.id}`))
      .catch(() => undefined)
      // The Worker re-fitted the titles left in its list: a close neighbour's nudge may have gone.
      .finally(() => void refetchAfterDelete(qc, { kind: 'entry', category: entry.category }));
  };
  pending.set(entry.id, { timer: setTimeout(run, UNDO_MS), run });
  toast.show(`Deleted ${entry.title}`, {
    label: 'Undo',
    onClick: () => {
      const p = pending.get(entry.id);
      if (!p) return;
      clearTimeout(p.timer);
      pending.delete(entry.id);
      void qc.invalidateQueries({ queryKey: ['entries'] });
      void qc.invalidateQueries({ queryKey: ['entry', entry.id] });
      toast.show(`${entry.title} is back`);
    },
  });
}

/** Tests: whether a delete is still waiting. */
export const isDeletePending = (id: string): boolean => pending.has(id);

/** Tests: send every waiting delete now. */
export function flushPendingDeletes(): void {
  for (const p of [...pending.values()]) {
    clearTimeout(p.timer);
    p.run();
  }
}
