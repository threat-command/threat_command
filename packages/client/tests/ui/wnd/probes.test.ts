// WP-D: the relations of probes P12 and P13 on synthetic data (the browser runner feeds them DOM rectangles and canvas pixels).
import { describe, expect, it } from 'vitest';
import { BOTTOM_CENTER, boxOf, layoutFor } from '../../../src/ui/wnd/layout';
import { P12_ROLES, expectLayoutRects, expectPixelsEqual } from '../../../src/ui/wnd/probes';
import { rolesOf } from '../../../src/ui/wnd/roles';
import { fullControlBar } from '../../fixtures/lookD';

describe('P12 layout rectangles', () => {
  const bar = fullControlBar();
  const screen = { width: 1920, height: 1080 };
  const measuredFrom = (shift: number) => {
    const boxes = layoutFor(bar, screen, 'fit', BOTTOM_CENTER);
    const roles = rolesOf(bar);
    return new Map(P12_ROLES.map((r) => {
      const b = boxes[roles.get(r) as number] as { x: number; y: number; width: number; height: number };
      return [r, { ...b, x: b.x + shift }];
    }));
  };

  it('checks ten roles and passes when the DOM matches within a pixel', () => {
    const v = expectLayoutRects(bar, measuredFrom(1), screen, 'fit', BOTTOM_CENTER);
    expect(v.checked).toBe(10);
    expect(v.ok).toBe(true);
  });

  it('fails when a rectangle is two pixels off or when the expected scale differs', () => {
    expect(expectLayoutRects(bar, measuredFrom(2), screen, 'fit', BOTTOM_CENTER).ok).toBe(false);
    expect(expectLayoutRects(bar, measuredFrom(0), screen, 'stretch', BOTTOM_CENTER).ok).toBe(false);
  });

  it('fails when nothing could be measured', () => {
    expect(expectLayoutRects(bar, new Map(), screen, 'fit', BOTTOM_CENTER).ok).toBe(false);
  });

  it('expects the windows where a view places them when it moves them apart (the widescreen bar)', () => {
    // a placement that moves every window 30 px right: the DOM measured 30 px right passes with it and fails without it
    const place = (rect: readonly [number, number, number, number], t: { sx: number; sy: number; ox: number; oy: number }) => boxOf(rect, { ...t, ox: t.ox + 30 });
    expect(expectLayoutRects(bar, measuredFrom(30), screen, 'fit', BOTTOM_CENTER, P12_ROLES, 1, place).ok).toBe(true);
    expect(expectLayoutRects(bar, measuredFrom(30), screen, 'fit', BOTTOM_CENTER).ok).toBe(false);
  });
});

describe('P13 pixel equality', () => {
  const img = (v: number) => ({ width: 2, height: 1, data: [v, 0, 0, 255, 1, 2, 3, 255] });
  it('equal buffers pass, a channel off by one fails, a size mismatch fails', () => {
    expect(expectPixelsEqual(img(5), img(5)).ok).toBe(true);
    expect(expectPixelsEqual(img(5), img(6))).toMatchObject({ ok: false, differing: 1 });
    expect(expectPixelsEqual(img(5), { width: 1, height: 2, data: [0, 0, 0, 0, 0, 0, 0, 0] }).ok).toBe(false);
  });
});
