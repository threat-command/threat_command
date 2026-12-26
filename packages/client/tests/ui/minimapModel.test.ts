// The minimap model (Milestone 6 plan 7.4 item 3): marks follow the shroud (mutation 29), geometry maps both ways, pings are throttled.
import { describe, expect, it } from 'vitest';
import type { ShroudGrid } from '@threat-command/sim';
import type { MinimapPose } from '../../src/ui/minimapModel';
import { MARK_LIFE_TICKS, PING_GAP_TICKS, PING_LIFE_TICKS, addMark, addPing, cameraOutline, layoutOf, livePings, minimapMarks, miniToWorld, shroudAt, worldToMini } from '../../src/ui/minimapModel';

const relation = (a: number, b: number): 'allies' | 'enemies' | 'neutral' => (a === b || (a === 1 && b === 3) || (a === 3 && b === 1) ? 'allies' : a === 0 || b === 0 ? 'neutral' : 'enemies');
const pose = (id: number, owner: number, x: number, y: number, over: Partial<MinimapPose> = {}): MinimapPose => ({ id, owner, x, y, structure: false, ghost: false, contained: false, dead: false, projectile: false, ...over });

/** 4 x 3 cells of 100: row 0 (y 0-100) clear, row 1 fogged, row 2 shrouded, except cell (3, 1) which is clear. */
function grid(): ShroudGrid {
  const cells = new Uint8Array([0, 0, 0, 0, 1, 1, 1, 0, 2, 2, 2, 2]);
  return { cellsX: 4, cellsY: 3, cellSize: 100, cells };
}

describe('minimapMarks', () => {
  it('own and allied objects always show, wherever the shroud is', () => {
    const marks = minimapMarks([pose(1, 1, 50, 250), pose(2, 3, 150, 250)], 1, relation, grid());
    expect(marks.map((m) => [m.id, m.relation])).toEqual([[1, 'own'], [2, 'ally']]);
  });

  it('an enemy shows on clear ground only: not in the fog, not in the dark (mutation 29: a map that draws what the viewer cannot see)', () => {
    const marks = minimapMarks([pose(1, 2, 50, 50), pose(2, 2, 150, 150), pose(3, 2, 250, 250), pose(4, 2, 350, 150)], 1, relation, grid());
    expect(marks.map((m) => m.id)).toEqual([1, 4]); // clear (0, 0) and clear (3, 1); fogged (1, 1) and shrouded (2, 2) are left out
  });

  it('a ghost shows on fogged ground (where it is a ghost) and nowhere darker', () => {
    const marks = minimapMarks([pose(1, 2, 150, 150, { ghost: true, structure: true }), pose(2, 2, 250, 250, { ghost: true, structure: true })], 1, relation, grid());
    expect(marks.map((m) => [m.id, m.ghost, m.structure])).toEqual([[1, true, true]]);
  });

  it('dead objects, passengers and projectiles are not marks', () => {
    const marks = minimapMarks([pose(1, 1, 50, 50, { dead: true }), pose(2, 1, 50, 50, { contained: true }), pose(3, 1, 50, 50, { projectile: true }), pose(4, 1, 50, 50)], 1, relation, grid());
    expect(marks.map((m) => m.id)).toEqual([4]);
  });

  it('neutral objects follow the shroud like enemies; without a grid (an omniscient viewer) everything shows', () => {
    expect(minimapMarks([pose(1, 0, 150, 150), pose(2, 0, 50, 50)], 1, relation, grid()).map((m) => [m.id, m.relation])).toEqual([[2, 'neutral']]);
    expect(minimapMarks([pose(1, 2, 250, 250)], 1, relation, null)).toHaveLength(1);
  });

  it('is in ascending id whatever the order given', () => {
    expect(minimapMarks([pose(9, 1, 1, 1), pose(3, 1, 2, 2)], 1, relation, null).map((m) => m.id)).toEqual([3, 9]);
  });

  it('shroudAt: outside the grid is dark', () => {
    expect(shroudAt(grid(), -1, 50)).toBe(2);
    expect(shroudAt(grid(), 50, 50)).toBe(0);
    expect(shroudAt(grid(), 450, 50)).toBe(2);
    expect(shroudAt(null, 9999, 9999)).toBe(0);
  });
});

describe('geometry', () => {
  const world = { width: 2000, height: 1000 };
  const box = { w: 150, h: 150 };
  const layout = layoutOf(world, box);

  it('fits the whole map into the box, centred: 2000 x 1000 into 150 x 150 is scale 0.075 with 37.5 above and below', () => {
    expect(layout.scale).toBeCloseTo(0.075, 12);
    expect([layout.ox, layout.oy, layout.w, layout.h]).toEqual([0, 37.5, 150, 75]);
  });

  it('north is up: the map\'s south-west corner is the bottom left, the north-east the top right', () => {
    expect(worldToMini(layout, 0, 0)).toEqual({ x: 0, y: 112.5 });
    expect(worldToMini(layout, 2000, 1000)).toEqual({ x: 150, y: 37.5 });
  });

  it('a click maps back to the world; outside the drawn map is nothing; the edges clamp', () => {
    const p = miniToWorld(layout, world, 75, 75);
    expect(p).toEqual({ x: 1000, y: 500 });
    expect(miniToWorld(layout, world, 75, 10)).toBeNull();
    expect(miniToWorld(layout, world, 150, 112.5)).toEqual({ x: 2000, y: 0 });
  });

  it('round trip: world to minimap to world', () => {
    const m = worldToMini(layout, 1234, 321);
    const w = miniToWorld(layout, world, m.x, m.y);
    expect(w?.x).toBeCloseTo(1234, 6);
    expect(w?.y).toBeCloseTo(321, 6);
  });

  it('the camera outline is its four ground corners in minimap pixels, in order', () => {
    const o = cameraOutline(layout, [{ x: 0, y: 0 }, { x: 2000, y: 0 }, { x: 2000, y: 1000 }, { x: 0, y: 1000 }]);
    expect(o).toEqual([{ x: 0, y: 112.5 }, { x: 150, y: 112.5 }, { x: 150, y: 37.5 }, { x: 0, y: 37.5 }]);
  });
});

describe('pings', () => {
  it('a hit makes a ping; the next one close by within the gap does not; one far away does; one after the gap does', () => {
    let p = addPing([], 100, 100, 10);
    expect(p).toHaveLength(1);
    p = addPing(p, 150, 120, 10 + PING_GAP_TICKS - 1);
    expect(p).toHaveLength(1);
    p = addPing(p, 2000, 2000, 20);
    expect(p).toHaveLength(2);
    p = addPing(p, 150, 120, 10 + PING_GAP_TICKS);
    expect(p.filter((q) => q.x === 150)).toHaveLength(1);
  });

  it('a ping lives 90 ticks', () => {
    const p = addPing([], 0, 0, 100);
    expect(livePings(p, 100 + PING_LIFE_TICKS - 1)).toHaveLength(1);
    expect(livePings(p, 100 + PING_LIFE_TICKS)).toHaveLength(0);
  });

  it('a mission\'s mark (missionPing) lives 12 s, four times a hit\'s, and keeps its kind', () => {
    expect(MARK_LIFE_TICKS).toBe(360);
    const p = addMark([], 4000, 800, 100);
    expect(p).toEqual([{ x: 4000, y: 800, tick: 100, kind: 'mark' }]);
    expect(livePings(p, 100 + PING_LIFE_TICKS)).toHaveLength(1); // a hit's ping would be gone
    expect(livePings(p, 100 + MARK_LIFE_TICKS - 1)).toHaveLength(1);
    expect(livePings(p, 100 + MARK_LIFE_TICKS)).toHaveLength(0);
  });

  it('a mark is never throttled and never throttles a hit: both show at the same spot and tick', () => {
    let p = addPing([], 100, 100, 10);
    p = addMark(p, 110, 100, 11); // beside a fresh hit
    expect(p.map((q) => q.kind ?? 'hit')).toEqual(['hit', 'mark']);
    const q = addPing(addMark([], 100, 100, 10), 105, 100, 12); // a hit beside a fresh mark still pings
    expect(q.map((x) => x.kind ?? 'hit')).toEqual(['mark', 'hit']);
    // and adding either drops what has run out
    expect(addMark(addPing([], 0, 0, 0), 9, 9, PING_LIFE_TICKS).map((x) => x.kind ?? 'hit')).toEqual(['mark']);
  });
});
