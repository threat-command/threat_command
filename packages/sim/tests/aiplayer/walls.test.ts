// The build order's `walls` (base/walls.ts, the action `buildWallSegment`): an Argent AI on the real 2050 rules lays a few wall segments beside the front defences, as `build` orders of its Mason, and
// never on the way out of the base. Fixed layout: a Hub at (1200, 1200), a Kiln Hub due east as the enemy, the base's Center path running east when a test gives it one.
import { describe, expect, it } from 'vitest';
import type { SkirmishAiDef } from '../../src';
import { WALL_DOCK_CLEARANCE, WALL_PATH_CLEARANCE, WALL_START_ANGLE } from '../../src/aiplayer/base/walls';
import { act, cmpOf, cond, script } from './harness';
import { ARGENT, KILN, game, type G } from './tapGame';

const WALL = 'u2050.ArgentWall';
const plan: Partial<SkirmishAiDef> = {
  teams: [],
  buildList: [
    { template: 'u2050.CommandHub', pos: { x: 0, y: 0 }, angleDeg: 0, rebuilds: -1, initiallyBuilt: false, automatic: true },
    { template: 'u2050.FusionPlant', pos: { x: 120, y: 0 }, angleDeg: 90, rebuilds: 0, initiallyBuilt: false, automatic: false },
    { template: 'u2050.MusterPoint', pos: { x: -120, y: 0 }, angleDeg: 180, rebuilds: 0, initiallyBuilt: false, automatic: false },
  ],
  scripts: [script('Build Walls', { oneShot: true, when: [[cond('credits', 3000, cmpOf('le'))]], then: [act('buildWallSegment', WALL), act('buildWallSegment', WALL), act('buildWallSegment', WALL), act('buildWallSegment', WALL)] })],
};

function base(over: Partial<SkirmishAiDef> = {}): G {
  const g = game(ARGENT, { ...plan, ...over });
  g.make('u2050.CommandHub', ARGENT, 1200, 1200);
  g.make('u2050.FusionPlant', ARGENT, 1320, 1200);
  g.make('u2050.MusterPoint', ARGENT, 1080, 1200);
  g.make('u2050.Mason', ARGENT, 1250, 1250);
  g.make('u2050.CommandHub', KILN, 2200, 1200);
  g.world.players[ARGENT]!.money = 0; // the walls script waits for 3000: a test sets up its map first (the base centre is known after the AI's first look), then `fund`
  g.tick(3);
  return g;
}
const fund = (g: G): void => { g.world.players[ARGENT]!.money = 5000; };
const walls = (g: G) => g.issued.filter((c) => c.type === 'build' && c.template === WALL) as Extract<G['issued'][number], { type: 'build' }>[];
const angleOf = (g: G, p: { x: number; y: number }): number => Math.atan2(p.y - g.ai.base.center.y, p.x - g.ai.base.center.x); // the front is due east: angle 0
const dist = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.hypot(a.x - b.x, a.y - b.y);
function toSegment(p: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }): number {
  const dx = b.x - a.x; const dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
  return dist(p, { x: a.x + t * dx, y: a.y + t * dy });
}

describe('the AI lays wall segments from the build order', () => {
  it('four segments are ordered of the Mason on the defence circle, left and right of the front and none on it, and they get built', () => {
    const g = base();
    fund(g);
    expect(g.until(() => walls(g).length === 4, 3000), 'four wall orders').toBe(true);
    const ring = g.ai.base.radius + 150; // the front defences' circle: the base radius plus baseDefenseExtraDistance
    const orders = walls(g);
    for (const o of orders) {
      expect(dist(o.pos, g.ai.base.center)).toBeCloseTo(ring, 0);
      expect(Math.abs(angleOf(g, o.pos)), 'beside the front, not on it').toBeGreaterThanOrEqual(WALL_START_ANGLE - 1e-6);
      expect(Math.abs(angleOf(g, o.pos))).toBeLessThanOrEqual(Math.PI / 2);
    }
    const sides = orders.map((o) => Math.sign(angleOf(g, o.pos)));
    expect(sides.filter((s) => s > 0), 'two on each side').toHaveLength(2);
    expect(sides.filter((s) => s < 0)).toHaveLength(2);
    expect(new Set(orders.map((o) => `${o.pos.x.toFixed(1)},${o.pos.y.toFixed(1)}`)).size, 'four different spots').toBe(4);
    expect(g.until(() => [...g.world.objects()].filter((o) => o.template.id === WALL && o.owner === ARGENT && (o.slots.body?.health ?? 0) > 0).length === 4, 6000), 'all four stand').toBe(true);
  });

  it('with a path out of the base, no segment stands within the clearance of it, and a supply dock keeps its clearance too', () => {
    const g = base();
    const c = g.ai.base.center;
    const i = g.ai.base.startIndex + 1;
    // the Center path runs due east; a Flank path leaves 0.55 rad to its left, right across the first wall spot (0.45 rad)
    const fx = Math.cos(0.55); const fy = Math.sin(0.55);
    (g.world.map as { waypoints: unknown }).waypoints = [
      { name: 'p1', pos: { x: c.x + 500, y: c.y, z: 0 }, labels: [`Center${i}`], links: ['p2'] },
      { name: 'p2', pos: { x: c.x + 1000, y: c.y, z: 0 }, labels: [`Center${i}`] },
      { name: 'f1', pos: { x: c.x + 500 * fx, y: c.y + 500 * fy, z: 0 }, labels: [`Flank${i}`], links: ['f2'] },
      { name: 'f2', pos: { x: c.x + 1000 * fx, y: c.y + 1000 * fy, z: 0 }, labels: [`Flank${i}`] },
    ];
    fund(g);
    expect(g.until(() => walls(g).length === 4, 3000)).toBe(true);
    const east = [c, { x: c.x + 500, y: c.y }, { x: c.x + 1000, y: c.y }];
    const flank = [c, { x: c.x + 500 * fx, y: c.y + 500 * fy }, { x: c.x + 1000 * fx, y: c.y + 1000 * fy }];
    for (const o of walls(g)) {
      for (const way of [east, flank]) expect(Math.min(toSegment(o.pos, way[0]!, way[1]!), toSegment(o.pos, way[1]!, way[2]!)), 'off the path').toBeGreaterThanOrEqual(WALL_PATH_CLEARANCE);
    }
    // a dock near the first spot (the one at +WALL_START_ANGLE) makes it skipped, and the clearance holds for every segment
    const h = base();
    const hc = h.ai.base.center;
    const ring = h.ai.base.radius + 150;
    const dock = h.make('u2050.SupplyDock', 0, hc.x + Math.cos(WALL_START_ANGLE) * (ring + 100), hc.y + Math.sin(WALL_START_ANGLE) * (ring + 100)); // 100 beyond the spot: clear of its footprint, inside the clearance
    fund(h);
    expect(h.until(() => walls(h).length === 4, 3000)).toBe(true);
    for (const o of walls(h)) expect(dist(o.pos, dock.pos)).toBeGreaterThanOrEqual(WALL_DOCK_CLEARANCE);
  });

  it('control: no wall is ordered by an AI whose plan has no walls script', () => {
    const g = base({ scripts: [] });
    fund(g);
    g.tick(300);
    expect(walls(g)).toEqual([]);
  });
});
