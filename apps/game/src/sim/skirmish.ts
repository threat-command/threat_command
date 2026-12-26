// The skirmish sandbox's two armies (`?map=<id>`): a small USA force at start position 1 and a China force at start
// position 2, laid out on ground a unit may stand on. Pure: it reads the map and its terrain, nothing else, so it is
// tested without a browser.
import { dmath } from '@threat-command/sim';
import type { MapSource, Terrain } from '@threat-command/sim';
import type { SpawnSpec } from './protocol';

export interface ArmyEntry { template: string; count: number }

/** Player 1: three Crusaders, two Humvees, four Rangers and a Comanche. */
export const USA_ARMY: readonly ArmyEntry[] = [
  { template: 'zh.AmericaTankCrusader', count: 3 }, { template: 'zh.AmericaVehicleHumvee', count: 2 },
  { template: 'zh.AmericaInfantryRanger', count: 4 }, { template: 'zh.AmericaVehicleComanche', count: 1 },
];
/** Player 2: two Overlords, two Battlemasters, four Red Guard and a Helix; they guard where they stand. */
export const CHINA_ARMY: readonly ArmyEntry[] = [
  { template: 'zh.ChinaTankOverlord', count: 2 }, { template: 'zh.ChinaTankBattleMaster', count: 2 },
  { template: 'zh.ChinaInfantryRedguard', count: 4 }, { template: 'zh.ChinaVehicleHelix', count: 1 },
];

const SPACING = 38;
const MARGIN = 60;
/** A slot is usable when the ground under it is within this much of the start's height (no cliff face or steep bank). */
const MAX_RISE = 25;

const CLIFF_STEP = 9.8;

function cornerSpread(map: MapSource, i: number, j: number): number {
  const h = [map.height(i, j), map.height(i + 1, j), map.height(i, j + 1), map.height(i + 1, j + 1)];
  return Math.max(...h) - Math.min(...h);
}

/** True when a unit can stand at (x, y): inside the playable extent, dry, off every cliff sample around it, and level enough. */
export function standable(map: MapSource, terrain: Terrain, x: number, y: number, baseZ: number): boolean {
  const { lo, hi } = map.extent;
  if (x < lo.x + MARGIN || y < lo.y + MARGIN || x > hi.x - MARGIN || y > hi.y - MARGIN) return false;
  if (terrain.isUnderWater(x, y)) return false;
  const i0 = Math.floor((x - map.fullExtent.lo.x) / map.cellSize);
  const j0 = Math.floor((y - map.fullExtent.lo.y) / map.cellSize);
  for (let j = j0 - 1; j <= j0 + 2; j++) {
    for (let i = i0 - 1; i <= i0 + 2; i++) {
      const stored = map.cliff(i, j);
      // a stock map stores the bit; a synthetic one leaves it to be derived from the corner heights (EA: a step over 9.8)
      if (stored === true || (stored === null && cornerSpread(map, i, j) > CLIFF_STEP)) return false;
    }
  }
  return Math.abs(terrain.heightAt(x, y) - baseZ) <= MAX_RISE;
}

/** Slots on a square grid around `centre`, nearest first (ties in a fixed scan order), kept when standable. */
export function slotsAround(map: MapSource, terrain: Terrain, centre: { x: number; y: number }, count: number): { x: number; y: number }[] {
  const baseZ = terrain.heightAt(centre.x, centre.y);
  const cands: { x: number; y: number; d: number }[] = [];
  const R = 12;
  for (let gy = -R; gy <= R; gy++) {
    for (let gx = -R; gx <= R; gx++) {
      const x = centre.x + gx * SPACING, y = centre.y + gy * SPACING;
      cands.push({ x, y, d: gx * gx + gy * gy });
    }
  }
  cands.sort((a, b) => a.d - b.d);
  const out: { x: number; y: number }[] = [];
  for (const c of cands) {
    if (out.length === count) break;
    if (standable(map, terrain, c.x, c.y, baseZ)) out.push({ x: c.x, y: c.y });
  }
  if (out.length < count) throw new Error(`only ${out.length} of ${count} standable slots near (${Math.round(centre.x)}, ${Math.round(centre.y)}) on ${map.id}`);
  return out;
}

const toDeg = (r: number): number => (r * 180) / Math.PI;

/** The spawn list for a map's first two start positions: owner 1 (USA, under the player's control) and owner 2 (China, on guard). */
export function skirmishSpawns(map: MapSource, terrain: Terrain): SpawnSpec[] {
  const s1 = map.waypoints.find((w) => w.name === 'player1Start');
  const s2 = map.waypoints.find((w) => w.name === 'player2Start');
  if (!s1 || !s2) throw new Error(`${map.id} has fewer than two start positions`);
  const out: SpawnSpec[] = [];
  const army = (owner: number, from: { x: number; y: number }, toward: { x: number; y: number }, list: readonly ArmyEntry[], guard: boolean): void => {
    const total = list.reduce((n, e) => n + e.count, 0);
    const slots = slotsAround(map, terrain, from, total);
    const yawDeg = toDeg(dmath.atan2(toward.y - from.y, toward.x - from.x));
    let k = 0;
    for (const e of list) {
      for (let n = 0; n < e.count; n++) {
        const slot = slots[k++] as { x: number; y: number };
        out.push({ template: e.template, owner, x: slot.x, y: slot.y, yawDeg, ...(guard ? { guard: true } : {}) });
      }
    }
  };
  army(1, s1.pos, s2.pos, USA_ARMY, false);
  army(2, s2.pos, s1.pos, CHINA_ARMY, true);
  return out;
}
