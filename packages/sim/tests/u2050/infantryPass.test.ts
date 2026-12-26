// Fray cuts (cards C3 star and C6): the Tank Trap stops ground vehicles and lets infantry through (docs/components/infantry-pass.md). A line of Tank Traps across a 600 x 600 flat map on the committed
// 2050 rules, real engine parts: infantry of every side ordered through it arrive on the far side and are not pushed out of it; a vehicle of any side, its owner's own included, never crosses the line
// and, where the line has a gap, goes round. The Mandate and the Herald (Null Directive machines that walk but count as vehicles) are stopped like vehicles.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import type { PathfinderImpl } from '../../src/path/queue';
import { loadU2050Files, u2050World } from '../fixtures/u2050';
import type { U2050World } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;
const FRAY = 3;
const SIZE = 60; // cells of 10: a 600 x 600 plane

/** A line of Tank Traps along y = 300, one every 20 across x from `from` to `to`; the owner is Fray. */
function line(w: U2050World, from = 10, to = 590): SimObject[] {
  const traps: SimObject[] = [];
  for (let x = from; x <= to; x += 20) traps.push(w.make('u2050.TankTrap', FRAY, x, 300));
  w.run(1); // the build assistant registers a structure's footprint at the end of its first tick
  return traps;
}

const pathfinder = (w: U2050World): PathfinderImpl => w.world.services.pathfinder as PathfinderImpl;
const move = (w: U2050World, u: SimObject, owner: number, x: number, y: number): void => {
  w.world.enqueue({ type: 'move', player: owner, objects: [u.id], to: { x, y } }, 'player');
};

describe('a line of Tank Traps across the map', () => {
  it('is rubble to the pathfinder: infantry reach the far side by the zones, a vehicle does not', () => {
    const w = u2050World(1, undefined, SIZE);
    line(w);
    const pf = pathfinder(w);
    expect(pf.reachable({ x: 300, y: 100 }, { x: 300, y: 500 }, ['ground', 'rubble'])).toBe(true);
    expect(pf.reachable({ x: 300, y: 100 }, { x: 300, y: 500 }, ['ground'])).toBe(false);
  });

  it('lets infantry of every side walk through it: they arrive, and nothing pushes them back', () => {
    const w = u2050World(1, undefined, SIZE);
    line(w);
    const walkers: [SimObject, number][] = [
      [w.make('u2050.Warden', ARGENT, 100, 100), ARGENT],
      [w.make('u2050.Levy', KILN, 300, 100), KILN],
      [w.make('u2050.Partisan', FRAY, 500, 100), FRAY],
    ];
    for (const [u, owner] of walkers) move(w, u, owner, u.pos.x, 500);
    expect(w.until(() => walkers.every(([u]) => u.pos.y > 480), 1200)).toBe(true);
    // one of them stopped on the line itself stays there: it is not pushed out of the trap
    const stander = w.make('u2050.Partisan', FRAY, 200, 300);
    w.run(60);
    expect(Math.abs(stander.pos.y - 300)).toBeLessThan(1);
    expect(Math.abs(stander.pos.x - 200)).toBeLessThan(1);
  });

  it('walks infantry straight through the line: the path crosses it, not round the end of it', () => {
    const w = u2050World(1, undefined, SIZE);
    line(w, 100, 500); // ends 100 short of each edge, so a way round exists
    const u = w.make('u2050.Partisan', FRAY, 300, 100);
    let crossedAt: number | null = null;
    move(w, u, FRAY, 300, 500);
    for (let t = 0; t < 900 && u.pos.y < 480; t++) {
      w.run(1);
      if (crossedAt === null && u.pos.y >= 300) crossedAt = u.pos.x;
    }
    expect(u.pos.y).toBeGreaterThan(480);
    // it reached y = 300 inside the span of the line (100 to 500), where the traps are: through them, not round their end
    expect(crossedAt).not.toBeNull();
    expect(crossedAt!).toBeGreaterThan(200);
    expect(crossedAt!).toBeLessThan(400);
  });

  it('stops a vehicle of any side, its owner\'s own included: it never crosses the line', () => {
    const w = u2050World(1, undefined, SIZE);
    line(w);
    const rigs: [SimObject, number][] = [
      [w.make('u2050.Sabre', ARGENT, 100, 100), ARGENT],
      [w.make('u2050.Ram', KILN, 300, 100), KILN],
      [w.make('u2050.Magpie', FRAY, 500, 100), FRAY],
    ];
    for (const [u, owner] of rigs) move(w, u, owner, u.pos.x, 500);
    let crossed = 0;
    for (let t = 0; t < 900; t++) {
      w.run(1);
      crossed += rigs.filter(([u]) => u.pos.y > 300).length;
    }
    expect(crossed).toBe(0);
    for (const [u] of rigs) expect(u.pos.y).toBeLessThan(300);
  });

  it('sends a vehicle round the end of a line that has one, and the infantry beside it straight across', () => {
    const w = u2050World(1, undefined, SIZE);
    line(w, 10, 440); // open from x = 450 to the edge
    const v = w.make('u2050.Magpie', FRAY, 100, 100);
    const inf = w.make('u2050.Partisan', FRAY, 150, 100);
    move(w, v, FRAY, 100, 500);
    move(w, inf, FRAY, 150, 500);
    const crossedAt = new Map<SimObject, number>();
    for (let t = 0; t < 2400 && (v.pos.y < 480 || inf.pos.y < 480); t++) {
      w.run(1);
      for (const u of [v, inf]) if (!crossedAt.has(u) && u.pos.y >= 300) crossedAt.set(u, u.pos.x);
    }
    expect(v.pos.y).toBeGreaterThan(480);
    expect(inf.pos.y).toBeGreaterThan(480);
    // the vehicle crossed y = 300 in the gap, east of the last trap (x = 430); the infantry beside it crossed where it stood, through the line
    expect(crossedAt.get(v)!).toBeGreaterThan(440);
    expect(crossedAt.get(inf)!).toBeLessThan(250);
  });

  it('stops the Null Directive walkers that count as vehicles, the Mandate and the Herald, and lets its infantry through', () => {
    const w = u2050World(1, undefined, SIZE, undefined, [
      { index: 1, faction: 'u2050.FactionNullDirective', color: 1, money: 100000, relations: [{ with: 2, relation: 'enemies' }] },
      { index: 2, faction: 'u2050.FactionFray', color: 3, money: 100000 },
    ]);
    const traps: SimObject[] = [];
    for (let x = 10; x <= 590; x += 20) traps.push(w.make('u2050.TankTrap', 2, x, 300));
    w.run(1);
    const stopped = [w.make('u2050.Mandate', 1, 150, 100), w.make('u2050.Herald', 1, 300, 100)];
    const through = [w.make('u2050.Mite', 1, 450, 100), w.make('u2050.Stalker', 1, 500, 100)];
    for (const u of [...stopped, ...through]) move(w, u, 1, u.pos.x, 500);
    expect(w.until(() => through.every((u) => u.pos.y > 480), 1200)).toBe(true);
    w.run(300);
    for (const u of stopped) expect(u.pos.y, u.template.id).toBeLessThan(300);
  });

  it('is free again when a trap is destroyed: a vehicle drives through the hole it leaves', () => {
    const w = u2050World(1, undefined, SIZE);
    const traps = line(w);
    const v = w.make('u2050.Magpie', FRAY, 300, 100);
    move(w, v, FRAY, 300, 500);
    w.run(200);
    expect(v.pos.y).toBeLessThan(300);
    for (const t of traps.filter((t) => t.pos.x > 250 && t.pos.x < 350)) w.world.destroy(t.id);
    w.run(2);
    move(w, v, FRAY, 300, 500);
    expect(w.until(() => v.pos.y > 480, 1200)).toBe(true);
  });
});

describe('who may walk on rubble in the 2050 rules', () => {
  it('every infantry object has a locomotor that lists the rubble surface, and no other ground object has one (the walkers that count as vehicles included)', () => {
    const files = loadU2050Files();
    type Obj = { id: string; kinds: string[]; locomotorSets: { refs: string[] }[] };
    const rubble = new Set((files['locomotors']!.entries as { id: string; surfaces: string[] }[]).filter((l) => l.surfaces.includes('rubble')).map((l) => l.id));
    const ground = (files['objects']!.entries as Obj[]).filter((o) => o.locomotorSets.length > 0 && !o.kinds.includes('aircraft') && !o.kinds.includes('structure'));
    const walks = (o: Obj): boolean => o.locomotorSets.some((entry) => entry.refs.some((r) => rubble.has(r)));
    const infantry = ground.filter((o) => o.kinds.includes('infantry'));
    expect(infantry.length).toBeGreaterThanOrEqual(24);
    expect(infantry.filter((o) => !walks(o)).map((o) => o.id)).toEqual([]);
    expect(ground.filter((o) => !o.kinds.includes('infantry') && walks(o)).map((o) => o.id)).toEqual([]);
    expect([...rubble].sort()).toEqual(['u2050.Loco_Legs', 'u2050.Loco_LegsFast', 'u2050.Loco_LegsSlow', 'u2050.Loco_TreadsCrawlerPass']); // merge: the Null Directive's Auger is an infantry-kind crawler with its own locomotor; the Writ keeps the ground-only one
  });
});
