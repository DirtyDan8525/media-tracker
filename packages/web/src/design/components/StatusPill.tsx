import { statusColor, type Category, type CfSet, type Status } from '@media-tracker/shared';
import type { CSSProperties } from 'react';
import { useCfSet } from '../ThemeContext';
import { statusText } from '../../lists/registry';

/** The dot's colour per status (2026-12 look): mid-lightness hues that read on dark and light themes alike; told apart by the word too. */
const DOT: Partial<Record<Status, string>> = {
  'Completed': '#3fb27a',
  'Watching / In Progress': '#4f94f0',
  'Rewatching': '#4f94f0',
  'On Hold': '#d9a730',
  'Dropped': '#e0614f',
};

/** A status: a coloured dot and the word. The old filled pill colour stays on --fill for anything that still wants it. */
export function StatusPill({ status, category, cf }: { status: Status; category: Category; cf?: CfSet }) {
  const ctxCf = useCfSet();
  const fill = statusColor(status, cf ?? ctxCf);
  const style = { '--dot': DOT[status] ?? 'var(--muted-text)', '--fill': fill ?? 'var(--panel)' } as CSSProperties;
  return <span className="status-pill" style={style}>{statusText(status, category)}</span>;
}
