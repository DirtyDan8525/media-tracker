// Spoiler tags (Dan, 2026-12-17).
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { hideSpoilers, SpoilerText, wrapSpoiler } from './SpoilerText';

describe('spoilers', () => {
  it('hidden until tapped', async () => {
    render(<p><SpoilerText text="He dies ||in episode 9|| sadly" /></p>);
    const s = screen.getByRole('button', { name: 'Spoiler, tap to show' });
    expect(s).toHaveTextContent('in episode 9');
    await userEvent.click(s);
    expect(screen.queryByRole('button', { name: 'Spoiler, tap to show' })).not.toBeInTheDocument();
    expect(screen.getByText('in episode 9')).toHaveClass('spoiler--shown');
  });
  it('previews and the composer helper', () => {
    expect(hideSpoilers('a ||b|| c ||d||')).toBe('a [spoiler] c [spoiler]');
    expect(wrapSpoiler('he dies', 3, 7)).toEqual({ text: 'he ||dies||', selStart: 11, selEnd: 11 });
    expect(wrapSpoiler('hi ', 3, 3)).toEqual({ text: 'hi ||spoiler||', selStart: 5, selEnd: 12 });
  });
});
