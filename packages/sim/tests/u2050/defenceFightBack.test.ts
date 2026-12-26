// Report threat_command-14 (solar.io, 2026-12-06, 2050, Argent on calder-ford, an Interceptor selected): "The stationary weapons can't shoot the tanks even though the tanks have line of sight and
// are firing." Replayed on the report's build (b00c0ff2c6, world hash ce7d51c0 at tick 8425): four Interceptors saw 43.7 s with an enemy in range and fired in 13.5 s of it (31%). The other
// 29.3 s the weapon was reloading (clip of 4, 1.5 s apart, then a 12 s reload, all four in step); the 20 s an Anvil stood in range and shot them, the one volley went at the hero Vesper
// (12 damage a missile against the Anvil's 30) and none went at the Anvil, because retaliation (`ai/retaliate.ts`) had sent all four after whoever last hit a neighbour and a defence
// on a retaliation fight never looks again (`ai/states/guard.ts`, the outer phase). The Interceptor cluster here has the report's spacing (0, 28, 59 and 98 units apart).
//
// These tests pin what a player expects. Cause 1 (the reload) was fixed by cutting the clip reload from 12 s to 5 s and is now a normal test; cause 2 (the retaliation lock) was fixed by rule B
// of "2050 units fight back" (docs/decisions.md): a unit turns on a tier 0 shooter when its target has not hit it for 90 ticks, and is a normal test too. The control passes and shows the scene itself is sound (powered, in range, hittable).
import { describe, expect, it } from 'vitest';
import type { SimEvent, SimObject } from '../../src';
import type { CombatWeaponsSlot } from '../../src/combat/slots';
import { u2050World } from '../fixtures/u2050';
import type { U2050World } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;
const TPS = 30;

interface Scene { w: U2050World; defs: SimObject[]; vesper: SimObject | null; anvil: SimObject }

/** Four powered Interceptors, retaliation on (the game sends it at the start of every skirmish). Kiln's Vesper walks in from the east and its Anvil from the south, as in the report. */
function scene(withVesper: boolean): Scene {
  const w = u2050World(1, undefined, 400);
  w.world.players[KILN]!.type = 'computer';
  w.world.enqueue({ type: 'setRetaliation', player: ARGENT, on: true });
  const defs = [500, 528, 559, 598].map((y) => w.make('u2050.Interceptor', ARGENT, 500, y));
  w.make('u2050.FusionPlant', ARGENT, 380, 540);
  const vesper = withVesper ? w.make('u2050.Vesper', KILN, 780, 470) : null;
  const anvil = w.make('u2050.Anvil', KILN, 560, 1100);
  for (const o of [vesper, anvil]) if (o !== null) w.world.enqueue({ type: 'attackMove', player: KILN, objects: [o.id], to: { x: 500, y: 540 } }, 'ai');
  return { w, defs, vesper, anvil };
}

interface Run {
  /** Every missile a defence fired: tick, firing defence and the template shot at. */
  shots: { tick: number; src: number; at: string }[];
  /** Ticks at which the Anvil damaged a defence. */
  anvilHits: number[];
  /** Ticks at which some defence had a living, visible enemy inside its weapon range. */
  armed: Set<number>;
  /** Health an Anvil lost to the first missile that struck it. */
  firstAnvilLoss: number | null;
}

function play(s: Scene, ticks: number): Run {
  const run: Run = { shots: [], anvilHits: [], armed: new Set(), firstAnvilLoss: null };
  const ids = new Set(s.defs.map((d) => d.id));
  for (let tick = 1; tick <= ticks; tick++) {
    const ev: SimEvent[] = s.w.run(1);
    for (const e of ev) {
      if (e.type === 'weaponFired' && ids.has(e.source) && e.target.kind === 'object') run.shots.push({ tick, src: e.source, at: s.w.world.get(e.target.id)?.template.id.replace('u2050.', '') ?? '?' });
      if (e.type === 'damaged' && e.source === s.anvil.id && ids.has(e.victim)) run.anvilHits.push(tick);
      if (e.type === 'damaged' && e.victim === s.anvil.id && e.source !== null && ids.has(e.source) && run.firstAnvilLoss === null) run.firstAnvilLoss = e.amount;
    }
    const enemies = [s.vesper, s.anvil].filter((o): o is SimObject => o !== null && o.slots.body!.health > 0);
    const inRange = s.defs.some((d) => enemies.some((o) => (d.slots.weapons as CombatWeaponsSlot).inRange('primary', { kind: 'object', id: o.id }) && s.w.world.vision.isVisible(ARGENT, o)));
    if (inRange) run.armed.add(tick);
  }
  return run;
}

describe('report threat_command-14: Interceptors with enemies in range', () => {
  it('control: against the Anvil alone, the powered Interceptors open fire within 2 s of it coming into range, and a missile takes 30 of its health (heavy armour, 75% of 40)', () => {
    const s = scene(false);
    const r = play(s, 600);
    const firstArmed = Math.min(...r.armed);
    const firstShot = r.shots[0]!;
    expect(firstShot.at).toBe('Anvil');
    expect(firstShot.tick - firstArmed).toBeLessThanOrEqual(2 * TPS);
    expect(r.firstAnvilLoss).toBe(30);
  });

  // Measured on this scene: the four defences fire in step at ticks 129-138, 174-183, 219-228 and 264-273 (one clip of four), then nothing until 624-633: 350 ticks (11.7 s) with the Vesper
  // and then the Anvil inside their range (12 s reload). With the 5 s reload the longest silence is 140 ticks (4.7 s); 6 s (180 ticks) is what a player would still call keeping up.
  it('cause 1, the reload cycle: the defences as a group are never silent for more than 6 s while an enemy is in range', () => {
    const r = play(scene(true), 1500);
    const fired = new Set(r.shots.map((x) => x.tick));
    let run = 0;
    let longest = 0;
    for (let tick = r.shots[0]!.tick; tick <= 1500; tick++) {
      if (fired.has(tick) || !r.armed.has(tick)) run = 0;
      else longest = Math.max(longest, ++run);
    }
    expect(longest).toBeLessThanOrEqual(6 * TPS);
  });

  // Measured: the Vesper's first hit (tick 132) sends all four defences at it, and the Anvil first hits a defence at tick 345. Before the fix every missile of the next volley (tick 414 on, with the 5 s
  // reload) went at the Vesper and the first at the Anvil came 444 ticks (14.8 s) after it began shooting, once the Vesper was dead. Now the defence the Anvil hits turns on it (rule B: a tier 0 shooter
  // replaces a tier 0 target that has not hit the unit for 90 ticks): in the volley of 414-423 three missiles go at the Vesper and the one from the defence the Anvil hit goes at the Anvil (tick 423, 78
  // ticks after its first hit), and so in every volley after. Over the 1500 ticks 31 missiles go at the Vesper and 25 at the Anvil.
  it('cause 2, the retaliation lock: the first volley after a tank starts shooting a defence is not spent entirely on the hero it was already locked on', () => {
    const r = play(scene(true), 1500);
    const tankStart = r.anvilHits[0]!;
    const volley = r.shots.filter((x) => x.tick >= tankStart);
    const first = volley[0]!.tick;
    const thatVolley = volley.filter((x) => x.tick <= first + 30);
    expect(thatVolley.map((x) => x.at)).toContain('Anvil');
  });
});
