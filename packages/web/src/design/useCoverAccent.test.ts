import { describe, expect, it } from 'vitest';
import { accentFrom } from './useCoverAccent';

const px = (...rgb: [number, number, number][]) => new Uint8ClampedArray(rgb.flatMap(([r, g, b]) => [r, g, b, 255]));

describe('accentFrom (Dan, 2026-12-17)', () => {
  it('the most colourful common hue, at a mid lightness', () => {
    const blue: [number, number, number] = [30, 60, 200];
    const red: [number, number, number] = [200, 30, 30];
    const out = accentFrom(px(blue, blue, blue, red, [128, 128, 128], [0, 0, 0]));
    expect(out).toMatch(/^hsl\((22\d|23\d) \d+% 58%\)$/);
  });
  it('null for greys, black and white only', () => {
    expect(accentFrom(px([128, 128, 128], [0, 0, 0], [255, 255, 255]))).toBeNull();
  });
});
