// The Guard Area drag (the 2050 game): what a release orders, the circle's bounds, the order's command, the button's click and the cursor while it waits.
import { describe, expect, it } from 'vitest';
import { armedKind } from '../../src/input/armed';
import { pointGuardCircles, ringPoints, zoneOrder, zoneRadius, zonesOf, ZONE_MAX_RADIUS, ZONE_MIN_DRAG_PX, ZONE_MIN_RADIUS } from '../../src/input/guardZone';
import { ordersFor, markerFor } from '../../src/input/orders';
import { clickFor } from '../../src/ui/controlBarModel';

const rel = (): 'enemies' => 'enemies';
const sel = [{ id: 3, x: 10, y: 20 }, { id: 4, x: 30, y: 40 }];

describe('a released drag', () => {
  const c = { x: 500, y: 400 };

  it('draws a circle from the press point to the release point', () => {
    expect(zoneOrder(c, { x: 600, y: 400 }, 80)).toEqual({ kind: 'guardZone', at: c, radius: 100 });
    expect(zoneOrder(c, { x: 500, y: 550 }, 80)).toEqual({ kind: 'guardZone', at: c, radius: 150 });
  });

  it('a plain click (under the drag threshold, or with no ground under the release) is the normal Guard at the press point', () => {
    expect(zoneOrder(c, { x: 600, y: 400 }, ZONE_MIN_DRAG_PX - 1)).toEqual({ kind: 'guard', at: c, mode: 'normal' });
    expect(zoneOrder(c, null, 200)).toEqual({ kind: 'guard', at: c, mode: 'normal' });
    expect(zoneOrder(c, { x: 600, y: 400 }, ZONE_MIN_DRAG_PX)).toMatchObject({ kind: 'guardZone' });
  });

  it('keeps the radius between the smallest and the largest circle', () => {
    expect(zoneRadius(c, { x: 503, y: 400 })).toBe(ZONE_MIN_RADIUS);
    expect(zoneRadius(c, { x: 5000, y: 400 })).toBe(ZONE_MAX_RADIUS);
    expect(zoneRadius(c, { x: 560, y: 480 })).toBeCloseTo(100, 6);
  });
});

describe('the order', () => {
  it('is one guardZone for the whole selection, with the centre and the radius', () => {
    expect(ordersFor({ kind: 'guardZone', at: { x: 5, y: 6 }, radius: 70 }, sel, 1, rel)).toEqual([{ type: 'guardZone', player: 1, objects: [3, 4], at: { x: 5, y: 6 }, radius: 70 }]);
  });
  it('gives nothing for an empty selection and leaves no click marker', () => {
    expect(ordersFor({ kind: 'guardZone', at: { x: 5, y: 6 }, radius: 70 }, [], 1, rel)).toEqual([]);
    expect(markerFor({ kind: 'guardZone', at: { x: 5, y: 6 }, radius: 70 }, 2, 1, rel)).toBeNull();
  });
});

describe('the button and the cursor', () => {
  it('the ruleset action guardZone is its own click, not a Guard', () => {
    expect(clickFor({ action: 'guardZone', object: null, upgrade: null })).toEqual({ kind: 'guardZone' });
  });
  it('a Guard Area waiting for its drag shows the Guard cursor', () => {
    expect(armedKind(null, false, true)).toBe('guard');
    expect(armedKind(null, false)).toBe('');
    expect(armedKind(null, true, false)).toBe('attackMove');
  });
});

describe('the outline', () => {
  it('is a ring of equidistant ground points round the centre', () => {
    const pts = ringPoints({ x: 100, y: 200 }, 50, 8);
    expect(pts).toHaveLength(8);
    for (const p of pts) expect(Math.hypot(p.x - 100, p.y - 200)).toBeCloseTo(50, 6);
    expect(pts[0]).toEqual({ x: 150, y: 200 });
  });
  it('the circles of a selection are listed once each, and nearly coinciding ones are one circle at their middle', () => {
    const z = { x: 1, y: 2, radius: 30 };
    expect(zonesOf([{ zone: z }, { zone: { ...z } }, {}, { zone: { x: 1, y: 2, radius: 31 } }])).toEqual([{ x: 1, y: 2, radius: 31 }]);
    const squad = [0, 20, 40, 60].map((x) => ({ zone: { x, y: 0, radius: 160 } }));
    expect(zonesOf(squad)).toEqual([{ x: 30, y: 0, radius: 160 }]);
    // well apart, or of very different sizes, they stay two
    expect(zonesOf([{ zone: { x: 0, y: 0, radius: 100 } }, { zone: { x: 90, y: 0, radius: 100 } }])).toHaveLength(2);
    expect(zonesOf([{ zone: { x: 0, y: 0, radius: 300 } }, { zone: { x: 0, y: 0, radius: 100 } }])).toHaveLength(2);
    expect(zonesOf([{}, {}])).toEqual([]);
  });
});

describe('the circle a plain click would guard (shown while armed)', () => {
  it('is one circle per distinct point-guard radius among the selected units, at the cursor', () => {
    const at = { x: 40, y: 60 };
    expect(pointGuardCircles(at, [{ guardRadius: 180 }, { guardRadius: 180.2 }, { guardRadius: 90 }, {}])).toEqual([{ ...at, radius: 180 }, { ...at, radius: 90 }]);
  });
  it('is nothing when no selected unit can guard', () => {
    expect(pointGuardCircles({ x: 0, y: 0 }, [{}, { guardRadius: 0 }])).toEqual([]);
  });
});
