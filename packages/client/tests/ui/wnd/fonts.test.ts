// WP-D: the CSS font of a window (probe P14). EA draws "Generals" as Arial squeezed to 0.40 / 0.441 of its width and a point size p as p x 96 / 72 pixels
// (render2dsentence.cpp:1515-1531); the browser half of P14 measures "Skirmish" against that metric.
import { describe, expect, it } from 'vitest';
import { GENERALS_SQUEEZE, cssFont, fontSpec, fontStack } from '../../../src/ui/wnd/fonts';
import { expectWidthNear } from '../../../src/ui/wnd/probes';
import { syntheticFonts } from '../../fixtures/lookD';

describe('fontSpec', () => {
  it('draws Generals in Arial, squeezed, whatever the fonts document says', () => {
    const s = fontSpec(syntheticFonts(), 'Generals', 15, false, 1);
    expect(s.family.startsWith('Arial,')).toBe(true);
    expect(s.family).not.toContain('serif,');
    expect(s.scaleX).toBeCloseTo(0.9062, 3);
    expect(s.px).toBe(20);
    expect(GENERALS_SQUEEZE).toBeCloseTo(0.4 / (904 / 2048), 10);
  });

  it('turns points into pixels at 96 / 72 and floors the grown point size', () => {
    expect(fontSpec(null, 'Arial', 10, false, 1).px).toBeCloseTo(13.333, 2);
    // growth 1.56 (1080p fit): floor(10 x 1.56) = 15 points = 20 px
    const s = fontSpec(null, 'Arial', 10, true, 1.56);
    expect(s.points).toBe(15);
    expect(s.px).toBe(20);
    expect(s.weight).toBe(700);
    expect(s.scaleX).toBe(1);
  });

  it('uses the fonts document stack, the built-in one, or the face then Arial', () => {
    expect(fontStack(syntheticFonts(), 'arial')).toBe('Arial, Helvetica, sans-serif');
    expect(fontStack(null, 'Times New Roman')).toBe('"Times New Roman", Times, Georgia, serif');
    expect(fontStack(null, 'Placard MT Condensed').startsWith('"Placard MT Condensed", "Arial Narrow"')).toBe(true);
    expect(fontStack(null, 'Wingbats')).toBe('"Wingbats", Arial, "Helvetica Neue", Helvetica, sans-serif');
  });

  it('writes the CSS shorthand', () => {
    expect(cssFont(null, 'Arial', 12, true, 1)).toBe('700 16px Arial, "Helvetica Neue", Helvetica, sans-serif');
  });
});

describe('P14 relation', () => {
  it('passes within 5 percent and fails beyond', () => {
    expect(expectWidthNear(104, 100).ok).toBe(true);
    expect(expectWidthNear(94, 100).ok).toBe(false);
    expect(expectWidthNear(0, 0).ok).toBe(false);
  });
});
