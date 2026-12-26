// `npx tsx packages/mapkit/cli/airHeightProbe.ts [--minutes N] [--seeds 1,2] [--pairings Argent-Kiln,...] [--difficulty hard]`: plays headless 2050 computer-vs-computer matches and reports, per aircraft template,
// the height above the terrain it flew at (z minus ground), counting the ticks it spent under LOW units above the ground. Landed, parked and runway states are listed by the conditions they carry, so a low
// sample can be told from a unit that is flying too low. An investigation aid (air-min-height), not part of any test.
import type { World } from '@threat-command/sim';
import { playMatch } from './balance/match';
import type { MatchSpec } from './balance/match';
import type { AiDifficulty } from './mapAi';
import { U2050_FACTION_NAMES } from './u2050Host';
import type { U2050FactionName } from './u2050Host';

const arg = (n: string, d: string): string => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? (process.argv[i + 1] ?? d) : d; };
const LOW = Number(arg('low', '5'));
const minutes = Number(arg('minutes', '12'));
const seeds = arg('seeds', '1').split(',').map(Number);
const mapSlug = arg('map', '');
const difficulty = arg('difficulty', 'hard') as AiDifficulty;
const pairings = arg('pairings', 'all') === 'all' ? U2050_FACTION_NAMES.flatMap((a, i) => U2050_FACTION_NAMES.slice(i).map((b) => `${a}-${b}`)) : arg('pairings', '').split(',');

interface Row { samples: number; low: number; minH: number; lowConds: Map<string, number>; units: Set<number>; lowUnits: Set<number> }
const rows = new Map<string, Row>();
/** Per unit: its samples, the samples it was low and moving (a unit that taxis all its life is the bug), and the matches it came from. */
const perUnit = new Map<string, { tpl: string; n: number; lowMoving: number; maxStreak: number; streak: number }>();
let matchKey = '';

function sample(world: World): void {
  const terrain = world.services.terrain;
  for (const o of world.objects()) {
    if (!o.template.kinds.includes('aircraft') || o.template.kinds.includes('structure')) continue;
    if (o.containedBy !== null) continue;
    const h = o.pos.z - terrain.heightAt(o.pos.x, o.pos.y);
    const r = rows.get(o.template.id) ?? { samples: 0, low: 0, minH: Infinity, lowConds: new Map(), units: new Set(), lowUnits: new Set() };
    rows.set(o.template.id, r);
    r.samples++;
    const uk = `${matchKey}#${o.id}`;
    const u = perUnit.get(uk) ?? { tpl: o.template.id, n: 0, lowMoving: 0, maxStreak: 0, streak: 0 };
    perUnit.set(uk, u);
    u.n++;
    const spd = Math.hypot(o.slots.physics?.velocity.x ?? 0, o.slots.physics?.velocity.y ?? 0);
    if (h < LOW && spd > 0.5) { u.lowMoving++; u.streak++; u.maxStreak = Math.max(u.maxStreak, u.streak); } else u.streak = 0;
    r.units.add(o.id);
    r.minH = Math.min(r.minH, h);
    if (h < LOW) {
      r.low++;
      r.lowUnits.add(o.id);
      const v = o.slots.physics?.velocity ?? { x: 0, y: 0, z: 0 };
      const sp = Math.hypot(v.x, v.y);
      const names = `${h < 0 ? 'UNDERGROUND ' : ''}${sp < 0.5 ? 'parked' : sp <= 2.5 ? 'taxi' : 'FAST'}${o.slots.physics?.isAirborne() === true ? '+airborne' : ''}`;
      r.lowConds.set(names, (r.lowConds.get(names) ?? 0) + 1);
    }
  }
}

for (const p of pairings) {
  const [a, b] = p.split('-') as [U2050FactionName, U2050FactionName];
  for (const seed of seeds) {
    matchKey = `${p}/${seed}`;
    const spec: MatchSpec = { factions: [a, b], difficulties: [difficulty, difficulty], map: mapSlug === '' ? { kind: 'gen', seed, size: 'M' } : { kind: 'core', slug: mapSlug }, simSeed: seed, minutes, noRushMinutes: 0 };
    const res = await playMatch(spec, { onTick: (w, t) => { if (t % 3 === 0) sample(w); } });
    console.error(`${p} seed ${seed}: ${res.ticks} ticks`);
  }
}
console.log(`LOW < ${LOW} units above terrain`);
for (const [t, r] of [...rows].sort((x, y) => x[0].localeCompare(y[0]))) {
  console.log(`${t.padEnd(34)} units ${String(r.units.size).padStart(3)} samples ${String(r.samples).padStart(6)} minH ${r.minH.toFixed(1).padStart(7)} low ${String(r.low).padStart(5)} (units ${r.lowUnits.size})  ${[...r.lowConds].map(([k, v]) => `${k}:${v}`).join(' ')}`);
}
console.log('\nunits that spent the longest unbroken run low and moving (samples are every 3 ticks):');
for (const [k, u] of [...perUnit].sort((x, y) => y[1].maxStreak - x[1].maxStreak).slice(0, 12)) console.log(`${k.padEnd(28)} ${u.tpl.padEnd(18)} samples ${u.n} lowMoving ${u.lowMoving} longest streak ${u.maxStreak}`);
