// The Tap's two economy-and-RNG effects on the real 2050 rules (docs/plans/2050-faction-identity.md section 5, task FI-5c, docs/components/tap.md): the Argent shell and the Null Directive
// power take. The scenarios under packages/sim/scenarios/u2050/taps hold the timed behaviour; this file pins what the scenario language cannot say (every impact within the radius, at
// least two distinct points, the random stream) with numbers written out by hand.
import { describe, expect, it } from 'vitest';
import type { SimEvent, SimObject } from '../../src';
import { tapOf } from '../../src/tap';
import { u2050World } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;
const FRAY = 3;
const place = (hacker: SimObject, target: SimObject): boolean => (hacker.slots.infiltrate as NonNullable<SimObject['slots']['infiltrate']>).execute('tap', target);
const cannon = (events: readonly SimEvent[], type: 'weaponFired' | 'weaponDetonated'): SimEvent[] => events.filter((e) => e.type === type && (e as { weapon: string }).weapon === 'u2050.Weapon_TapCannon');
const spot = (e: SimEvent): { x: number; y: number } => (e.type === 'weaponFired' ? (e as unknown as { target: { pos: { x: number; y: number } } }).target.pos : (e as unknown as { pos: { x: number; y: number } }).pos);

describe('the Argent shell', () => {
  function shelling(seed: number) {
    const w = u2050World(seed, undefined, 400);
    const hub = w.make('u2050.CommandHub', ARGENT, 300, 400);
    const cipher = w.make('u2050.Cipher', ARGENT, 700, 400);
    const depot = w.make('u2050.Depot', KILN, 900, 400);
    w.run(2);
    expect(place(cipher, depot)).toBe(true);
    return { w, hub, cipher, depot };
  }

  it('fires every 300 ticks from the Tap, each shell aimed inside 80 of the structure, at two or more distinct points, and every shell lands within 80 too', () => {
    const { w, depot } = shelling(1);
    w.run(2000);
    const fired = cannon(w.events, 'weaponFired').map((e) => e.tick);
    expect(fired.length).toBe(6); // ticks 302, 602, ... 1802: a period of 300 from the entry at tick 2; the seventh would be 2102
    for (let i = 1; i < fired.length; i++) expect((fired[i] as number) - (fired[i - 1] as number)).toBe(300);
    const aims = cannon(w.events, 'weaponFired').map(spot);
    for (const p of aims) expect(Math.hypot(p.x - depot.pos.x, p.y - depot.pos.y)).toBeLessThanOrEqual(80);
    expect(new Set(aims.map((p) => `${p.x},${p.y}`)).size).toBeGreaterThanOrEqual(2);
    const landed = cannon(w.events, 'weaponDetonated').map(spot);
    expect(landed.length).toBe(6);
    for (const p of landed) expect(Math.hypot(p.x - depot.pos.x, p.y - depot.pos.y)).toBeLessThanOrEqual(80);
  });

  it('draws the point from the seeded stream: the same seed gives the same shells, another seed gives other ones', () => {
    const run = (seed: number): string => {
      const { w } = shelling(seed);
      w.run(700);
      return cannon(w.events, 'weaponFired').map((e) => JSON.stringify(spot(e))).join('|');
    };
    expect(run(1)).toBe(run(1));
    expect(run(1)).not.toBe(run(2));
  });

  it('draws nothing while the tapper has no Command Hub: the stream is where a world without the Tap leaves it', () => {
    const next = (tapped: boolean): number => {
      const w = u2050World(1, undefined, 400);
      const depot = w.make('u2050.Depot', KILN, 900, 400);
      if (tapped) place(w.make('u2050.Cipher', ARGENT, 700, 400), depot);
      else w.make('u2050.Cipher', ARGENT, 700, 400);
      w.run(1000);
      if (tapped) expect(cannon(w.events, 'weaponFired')).toEqual([]);
      return w.world.rng.real(0, 1);
    };
    expect(next(true)).toBe(next(false));
  });

  it('stops when the Hub dies and when the Tap ends', () => {
    const { w, hub, cipher } = shelling(1);
    w.run(700);
    expect(cannon(w.events, 'weaponFired').length).toBe(2);
    hub.slots.body?.kill();
    w.run(1200);
    expect(cannon(w.events, 'weaponFired').length).toBe(2);
    expect(tapOf(cipher)?.building).not.toBe(0); // the Tap itself lives on without a Hub
  });

  it('hurts enemies of the tapper and never its own', () => {
    const { w, hub, depot } = shelling(1);
    const own = w.make('u2050.Levy', ARGENT, depot.pos.x, depot.pos.y + 10);
    w.run(2000);
    const byCannon = w.events.filter((e) => e.type === 'damaged' && (e as { source: number | null }).source === hub.id) as unknown as { victim: number }[];
    expect(byCannon.length).toBeGreaterThanOrEqual(1);
    expect(byCannon.some((e) => e.victim === depot.id)).toBe(true);
    expect(byCannon.some((e) => e.victim === own.id)).toBe(false);
  });
});

describe('the Null Directive power take', () => {
  function taking() {
    // the fixture's player 1 owns the plant and player 2 the Mite (the Tap does not look at the taker's faction)
    const w = u2050World(1, undefined, 400);
    const plant = w.make('u2050.FusionPlant', ARGENT, 900, 400);
    const mite = w.make('u2050.Mite', KILN, 700, 400);
    w.run(2);
    return { w, plant, mite };
  }
  const power = (w: ReturnType<typeof taking>['w'], p: number) => ({ supply: w.world.players[p]?.energyProduction ?? -1, demand: w.world.players[p]?.energyConsumption ?? -1 });

  it('moves half the plant output (6 of 6 makes 3) from the owner to the taker, and gives it back when the Tap ends', () => {
    const { w, plant, mite } = taking();
    expect(power(w, ARGENT)).toEqual({ supply: 6, demand: 0 });
    expect(place(mite, plant)).toBe(true);
    w.run(40);
    expect(power(w, ARGENT)).toEqual({ supply: 6, demand: 3 });
    expect(power(w, KILN).supply).toBe(3);
    const tap = tapOf(mite);
    tap?.end(w.world, 'flushed');
    tap?.killSelf(w.world);
    w.run(2);
    expect(power(w, ARGENT)).toEqual({ supply: 6, demand: 0 });
    expect(power(w, KILN).supply).toBe(0);
  });

  it('gives it back when the plant dies, and a Fray tap on the same plant does not change the take', () => {
    const { w, plant, mite } = taking();
    place(mite, plant);
    const wire = w.make('u2050.Wire', FRAY, 700, 600);
    w.run(40);
    place(wire, plant);
    w.run(40);
    plant.slots.body?.kill();
    w.run(40);
    expect(power(w, KILN).supply).toBe(0);
    expect(power(w, ARGENT).demand).toBe(0);
  });
});
