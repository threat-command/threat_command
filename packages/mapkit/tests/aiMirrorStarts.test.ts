// A generated map is a 180-degree rotation, so start 2's AI base and starting units must stand where the point mirror of start 1's do (the Fray mirror won 65.6% from start 1
// while the 2050 AI laid its base out the same way at both starts: .scratch/FRAY_MIRROR_DIAGNOSIS.md). One cell of slack covers float rounding and the map's own tile grid.
import { describe, expect, it } from 'vitest';
import { setupAiMatch } from '../cli/mapAi';
import { loadMap } from '../cli/balance/match';
import { U2050_FACTIONS } from '../cli/u2050Host';
import type { ObjectView } from '@threat-command/sim';

const CELL = 10;
const MAP_SEEDS = [1, 2, 3];
// long enough for the build list and the first supply centre; later the two sides drift apart by a few ticks (pathing ties), so one of them is further down its build order
const SECONDS = 45;

const YAW_SLACK = (3 * Math.PI) / 180;

interface Spot { template: string; x: number; y: number; yaw: number }
interface Spawn { dx: number; dy: number }

/** The angle between two facings, folded to [0, pi]. */
const apart = (a: number, b: number): number => {
  const d = Math.abs(a - b) % (2 * Math.PI);
  return d > Math.PI ? 2 * Math.PI - d : d;
};

describe.each(Object.entries(U2050_FACTIONS))('2050 %s mirror start', (_name, fid) => {
  it.each(MAP_SEEDS)(`start 2's structures and units are the point mirror of start 1's (map seed %i)`, async (mapSeed) => {
    const c = await loadMap({ kind: 'gen', seed: mapSeed, size: 'S' });
    const { world } = setupAiMatch(c, { game: '2050', factions: [fid, fid], seed: 1 });
    const wp = (n: number) => world.map.waypoints.find((w) => w.name.toLowerCase().replace(/_/g, '') === `player${n}start`)!.pos;
    const a = wp(1);
    const b = wp(2);
    // the starting units are read as startSkirmish placed them (they walk off to work afterwards); the AI's structures after SECONDS
    const startUnits = world.objects().filter((o) => !o.template.kinds.includes('structure')).map((o) => ({ owner: o.owner, template: o.template.id, x: o.pos.x, y: o.pos.y, yaw: o.yaw }));
    // the first unit each production structure turns out, as an offset from that structure (a unit leaves by the structure's door, which turns with its yaw)
    const spawns = new Map<string, Spawn>();
    for (let t = 0; t < SECONDS * 30; t++) {
      for (const e of world.step().events) {
        if (e.type !== 'objectCreated' || (e.owner !== 1 && e.owner !== 2)) continue;
        const o = world.get(e.id);
        if (o === undefined || o.template.kinds.includes('structure') || o.template.id.includes('Shot_')) continue;
        let best: ObjectView | undefined;
        for (const x of world.objects()) if (x.owner === e.owner && x.template.kinds.includes('structure') && (best === undefined || Math.hypot(x.pos.x - o.pos.x, x.pos.y - o.pos.y) < Math.hypot(best.pos.x - o.pos.x, best.pos.y - o.pos.y))) best = x;
        if (best === undefined) continue;
        const key = `${e.owner} ${o.template.id} from ${best.template.id}`;
        if (!spawns.has(key)) spawns.set(key, { dx: o.pos.x - best.pos.x, dy: o.pos.y - best.pos.y });
      }
    }
    const spots = (owner: number, structure: boolean): Spot[] => structure
      ? world.objects().filter((o) => o.owner === owner && o.template.kinds.includes('structure')).map((o) => ({ template: o.template.id, x: o.pos.x, y: o.pos.y, yaw: o.yaw }))
      : startUnits.filter((o) => o.owner === owner);
    for (const structure of [true, false]) {
      const s1 = spots(1, structure);
      const s2 = spots(2, structure);
      expect(s1.length, structure ? 'structures built' : 'starting units').toBeGreaterThan(0);
      const mirrorOf = (s: Spot): Spot => ({ template: s.template, x: a.x + b.x - s.x, y: a.y + b.y - s.y, yaw: s.yaw + Math.PI });
      // the side that is further down its build order has extra structures; every structure of the other side must have its mirror among them (units: the sets are equal)
      const [few, many] = s1.length <= s2.length ? [s1, s2] : [s2, s1];
      const unmatched: string[] = [];
      const free = [...many];
      for (const s of few.map(mirrorOf)) {
        const i = free.findIndex((o) => o.template === s.template && Math.abs(o.x - s.x) <= CELL && Math.abs(o.y - s.y) <= CELL && apart(o.yaw, s.yaw) <= YAW_SLACK);
        if (i < 0) unmatched.push(`${s.template} at ${s.x.toFixed(0)},${s.y.toFixed(0)} facing ${((s.yaw * 180) / Math.PI).toFixed(0)}`); else free.splice(i, 1);
      }
      expect(unmatched, `${structure ? 'structures' : 'units'} with no mirror at the other start`).toEqual([]);
      expect(free.length, 'structures only one side has').toBeLessThanOrEqual(structure ? 2 : 0);
    }
    // every production structure's first spawn is the point mirror of the other side's: the same template out of the same kind of structure leaves by the mirrored door
    let compared = 0;
    const wrong: string[] = [];
    for (const [key, one] of spawns) {
      // the Fray Cache's Tinker is left out: it spawns wherever the builder Tinker's pathing tie-break left the nearest structure (.scratch/MIRROR_FIX_REVIEW.md)
      if (!key.startsWith('1 ') || key.endsWith('from u2050.Cache')) continue;
      const two = spawns.get(`2 ${key.slice(2)}`);
      if (two === undefined) continue;
      compared++;
      if (Math.abs(one.dx + two.dx) > CELL || Math.abs(one.dy + two.dy) > CELL) wrong.push(`${key.slice(2)}: start 1 (${one.dx.toFixed(0)},${one.dy.toFixed(0)}) start 2 (${two.dx.toFixed(0)},${two.dy.toFixed(0)})`);
    }
    expect(compared, 'production structures whose first spawn is seen at both starts').toBeGreaterThan(0);
    expect(wrong, 'first spawns that are not mirrored').toEqual([]);
  }, 120_000);
});
