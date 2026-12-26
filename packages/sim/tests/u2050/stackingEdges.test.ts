// The powers that set units down (Conscription, Relay Drop, Ghost Army) were checked for stacking on open ground only (stacking.test.ts). Here each is cast right beside water, a cliff
// and a building, and every unit it makes must stand on ground it can stand on (a clear path cell, on the level of the target) and not on another one.
import { describe, expect, it } from 'vitest';
import type { MapSource, SimObject } from '../../src';
import { PATH_CELL_CLEAR, PATH_CELL_TYPE_MASK } from '../../src';
import { cellTypeAt } from '../../src/construction/queries';
import { buildMap } from '../../src/map/synthetic';
import { u2050World } from '../fixtures/u2050';
import type { U2050World } from '../fixtures/u2050';
import { stackedPairs } from '../fixtures/stacking';

const ARGENT = 1;
const KILN = 2;
const FRAY = 3;
const TARGET = { x: 1500, y: 1500 };

type Edge = 'water' | 'cliff' | 'building';

/** A flat plane with, 10 units east of the target, a lake or a plateau that rises 40 (its rim derives as cliff cells); the 'building' edge is a plane that gets Depots instead. */
const mapFor = (edge: Edge) => (size: number): MapSource => {
  if (edge === 'water') return buildMap(size, size, () => 0, { water: [{ polygon: [{ x: 1510, y: 1300 }, { x: 1760, y: 1300 }, { x: 1760, y: 1700 }, { x: 1510, y: 1700 }], height: 5 }] });
  if (edge === 'cliff') return buildMap(size, size, (i) => (i >= 152 ? 40 : 0));
  return buildMap(size, size, () => 0);
};

/** Depots in a block east of the point, the nearest face 10 units from it. */
function buildWall(w: U2050World, owner: number): SimObject[] {
  const wall: SimObject[] = [];
  for (const y of [1380, 1450, 1520, 1590, 1660]) for (const x of [1560, 1630]) wall.push(w.make('u2050.Depot', owner, x, y));
  return wall;
}

function cast(edge: Edge, owner: number, host: string, power: string, sciences: string[], aim: (w: U2050World, wall: SimObject[]) => object, unit: string) {
  const w = u2050World(5, undefined, 300, undefined, undefined, mapFor(edge));
  const wall = edge === 'building' ? buildWall(w, owner === KILN ? KILN : owner) : [];
  const h = w.make(`u2050.${host}`, owner, 300, 300);
  for (const s of sciences) w.world.players[owner]!.sciences.add(`u2050.${s}`);
  w.run(6000);
  const before = new Set(w.world.objects().map((o) => o.id));
  w.world.enqueue({ type: 'specialPower', player: owner, objects: [h.id], power: `u2050.${power}`, ...aim(w, wall) } as never);
  w.run(5);
  expect(w.events.filter((e) => e.type === 'commandRejected')).toEqual([]);
  const made = w.world.objects().filter((o) => !before.has(o.id) && o.template.id === `u2050.${unit}`);
  return { w, made, wall };
}

/** The cell a unit stands in is plain ground (not water, cliff, a structure's footprint or off the map) and on the level of the point it was sent to. */
function onLegalGround(w: U2050World, units: SimObject[]): string[] {
  const bad: string[] = [];
  for (const u of units) {
    const t = cellTypeAt(w.world, u.pos.x, u.pos.y);
    if (t === null || (t & PATH_CELL_TYPE_MASK) !== PATH_CELL_CLEAR) bad.push(`${u.id} at ${Math.round(u.pos.x)},${Math.round(u.pos.y)} on cell type ${t}`);
    else if (Math.abs(u.pos.z) > 5) bad.push(`${u.id} at ${Math.round(u.pos.x)},${Math.round(u.pos.y)} at height ${Math.round(u.pos.z)}`);
  }
  return bad;
}

/** The blocked ground really is next to the point (so the test is not run on open ground by mistake). */
function blockedCellsNear(w: U2050World, at: { x: number; y: number }): number {
  let n = 0;
  for (let dy = -60; dy <= 60; dy += 10) for (let dx = -60; dx <= 60; dx += 10) if ((((cellTypeAt(w.world, at.x + dx, at.y + dy) ?? 0) & PATH_CELL_TYPE_MASK) !== PATH_CELL_CLEAR)) n++;
  return n;
}

for (const edge of ['water', 'cliff', 'building'] as const) {
  describe(`units an ability makes beside ${edge === 'building' ? 'a building' : edge === 'cliff' ? 'a cliff' : 'water'} stand on legal ground and apart`, () => {
    it('Conscription: the four Levies', () => {
      // the target is a Drill Yard at the point; Levies come out around it
      const { w, made } = cast(edge, KILN, 'CommandBunker', 'Power_Conscription', ['Science_Conscription'], (world) => ({ target: world.make('u2050.DrillYard', KILN, TARGET.x, TARGET.y).id }), 'Levy');
      expect(blockedCellsNear(w, TARGET)).toBeGreaterThan(8);
      expect(made.length).toBe(4);
      expect(onLegalGround(w, made)).toEqual([]);
      expect(stackedPairs(made)).toEqual([]);
    });

    it('Ghost Army: the ten Ghosts', () => {
      const { w, made } = cast(edge, FRAY, 'Hideout', 'Power_GhostArmy', ['Science_GhostArmy'], () => ({ pos: TARGET }), 'Ghost');
      expect(blockedCellsNear(w, TARGET)).toBeGreaterThan(8);
      expect(made.length).toBe(10);
      expect(onLegalGround(w, made)).toEqual([]);
      expect(stackedPairs(made)).toEqual([]);
    });

    it('Relay Drop: the two Kites hang apart and the Pylon stands clear of the blocked ground', () => {
      // the Pylon needs room of its own, so the point is a Pylon's width from the water, cliff or wall (the power is refused closer)
      const point = { x: TARGET.x - 40, y: TARGET.y };
      const { w, made, wall } = cast(edge, ARGENT, 'CommandHub', 'Power_RelayDrop', ['Science_RelayDrop'], () => ({ pos: point }), 'Kite');
      expect(blockedCellsNear(w, point)).toBeGreaterThan(8);
      expect(made.length).toBe(2);
      expect(stackedPairs(made)).toEqual([]);
      const pylon = w.world.objects().filter((o) => o.template.id === 'u2050.RelayPylon');
      expect(pylon.length).toBe(1);
      expect(stackedPairs([...pylon, ...wall])).toEqual([]);
      expect(Math.abs(pylon[0]!.pos.z)).toBeLessThan(5);
    });
  });
}
