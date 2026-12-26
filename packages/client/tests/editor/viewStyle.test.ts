// The 3D view's colours come from the screens' theme (MK-9): the CSS custom properties are read, bad values keep the defaults, and the overlays and the bands use what was read.
import { describe, expect, it } from 'vitest';
import { DEFAULT_VIEW_STYLE, hexToRgb, mergeViewStyle, normalHex, viewStyleFromVars, viewStyleVar } from '../../src/editor/viewStyle';
import { fairnessColors, overlayPalette, passabilityColors } from '../../src/editor/overlayColors';
import type { OverlayInput } from '../../src/editor/overlayColors';
import { bandOutline, stripGeometry } from '../../src/editor/strip';

describe('view style from the theme', () => {
  it('reads --ed-3d-* properties, keeps the defaults for unset or invalid ones, and normalises #rgb', () => {
    const vars: Record<string, string> = { '--ed-3d-brush': ' #abc ', '--ed-3d-supply': 'gold', '--ed-3d-player-2': '#102030', '--ed-3d-overlay-alpha': '0.3', '--ed-3d-path-center': '#00FF00' };
    const s = viewStyleFromVars((n) => vars[n] ?? '');
    expect(s.brush).toBe('#aabbcc');
    expect(s.supply).toBe(DEFAULT_VIEW_STYLE.supply);
    expect(s.players[1]).toBe('#102030');
    expect(s.players[0]).toBe(DEFAULT_VIEW_STYLE.players[0]);
    expect(s.overlayAlpha).toBe(0.3);
    expect(s.pathCenter).toBe('#00ff00');
    expect(viewStyleVar('pathBackdoor')).toBe('--ed-3d-path-backdoor');
    expect(viewStyleVar('overlayAlpha')).toBe('--ed-3d-overlay-alpha');
  });

  it('merging ignores unknown keys, out-of-range alpha and non-colours', () => {
    const m = mergeViewStyle(DEFAULT_VIEW_STYLE, { overlayAlpha: 3, error: 'red', bogus: '#fff' } as never);
    expect(m.overlayAlpha).toBe(DEFAULT_VIEW_STYLE.overlayAlpha);
    expect(m.error).toBe(DEFAULT_VIEW_STYLE.error);
    expect('bogus' in m).toBe(false);
    expect(hexToRgb('#ff8000')).toEqual([1, 128 / 255, 0]);
    expect(normalHex('#F80')).toBe('#ff8800');
    expect(normalHex('rgb(1,2,3)')).toBeNull();
  });

  it('the ground overlays tint with the theme: a new cliff colour and strength change the passability colours', () => {
    const sx = 4;
    const o: OverlayInput = { samplesX: sx, samplesY: sx, border: 0, classes: new Uint8Array(9).fill(1), heights: new Uint8Array(16), starts: [[0, 0], [30, 30]] };
    const pal = overlayPalette(mergeViewStyle(DEFAULT_VIEW_STYLE, { passCliff: '#0000ff', overlayAlpha: 0.25 }));
    const c = passabilityColors(o, pal);
    expect(Array.from(c.slice(0, 4))).toEqual([0, 0, 1, 0.25]);
    const d = passabilityColors(o);
    expect(Array.from(d.slice(0, 3))).not.toEqual([0, 0, 1]);
    // the fairness heat takes the start colours of the palette
    const f = fairnessColors({ ...o, classes: new Uint8Array(9) }, 900, overlayPalette(mergeViewStyle(DEFAULT_VIEW_STYLE, { players: ['#ff0000', '#00ff00'] })));
    expect(Array.from(f.slice(0, 3))).toEqual([1, 0, 0]);
  });
});

describe('bands (strip.ts): rings and paths a set width wide', () => {
  const rails = (pos: number[], k: number): [[number, number], [number, number]] => [[pos[k * 6] as number, pos[k * 6 + 1] as number], [pos[k * 6 + 3] as number, pos[k * 6 + 4] as number]];

  it('a straight band has its rails exactly the width apart, keeps each point\'s height, and two triangles per segment', () => {
    const g = stripGeometry([[0, 0, 5], [10, 0, 6], [20, 0, 7]], 4);
    expect(g.positions.length).toBe(3 * 6);
    const [l, r] = rails(g.positions, 1);
    expect(Math.hypot(l[0] - r[0], l[1] - r[1])).toBeCloseTo(4, 9);
    expect(g.positions[1 * 6 + 2]).toBe(6);
    expect(g.indices.length).toBe(2 * 6);
  });

  it('a ring whose last point repeats its first closes without a seam, and its square corners are mitred', () => {
    const sq: [number, number, number][] = [[0, 0, 0], [10, 0, 0], [10, 10, 0], [0, 10, 0], [0, 0, 0]];
    const g = stripGeometry(sq, 2);
    // four corners, plus the first again to close
    expect(g.positions.length).toBe(5 * 6);
    expect(g.positions.slice(0, 6)).toEqual(g.positions.slice(4 * 6, 5 * 6));
    const [l] = rails(g.positions, 1);
    // the corner (10, 0): the rail sits on the bisector, sqrt(2) half-widths out
    expect(Math.hypot(l[0] - 10, l[1] - 0)).toBeCloseTo(Math.SQRT2, 9);
  });

  it('fewer than two points draw nothing; a ramp band outline is its four corners, closed', () => {
    expect(stripGeometry([[0, 0, 0]], 3)).toEqual({ positions: [], indices: [] });
    expect(bandOutline([0, 0], [10, 0], 4)).toEqual([[0, 2], [10, 2], [10, -2], [0, -2], [0, 2]]);
  });
});
