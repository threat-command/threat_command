// B3 (solar.io, 2026-12-12): "The Mite taps power plants and Fray has none. Let a Mite tap any building: on one that makes no power it draws a little power and slows that building by a quarter."
// Every number is written out by hand: the Mite draws 2 power and slows by 10 percent (tuned from 25 on 2026-12-17); a Barb takes 6 s = 180 ticks to train; a slowed building works 9 ticks of every 10, so 200 ticks.
// Also pins "the Fabricator builds faster than any other faction's factory": Fabricator buildRate 1.15, every other factory the stock 1, a Mite (3 s = 90 ticks) done in 78.
import { describe, expect, it } from 'vitest';
import type { PlayerSetup, SimObject } from '../../src';
import { tapOf } from '../../src/tap';
import { tapSlowRate } from '../../src/tap/slow';
import { loadU2050Files, u2050World } from '../fixtures/u2050';

const ND = 1;
const FRAY = 2;
const KILN = 3;
const PLAYERS: PlayerSetup[] = [
  { index: ND, faction: 'u2050.FactionNullDirective', color: 1, money: 100000, relations: [{ with: FRAY, relation: 'enemies' }, { with: KILN, relation: 'enemies' }] },
  { index: FRAY, faction: 'u2050.FactionFray', color: 2, money: 100000, relations: [{ with: KILN, relation: 'enemies' }] },
  { index: KILN, faction: 'u2050.FactionKiln', color: 3, money: 100000 },
];

const place = (hacker: SimObject, target: SimObject): boolean => (hacker.slots.infiltrate as NonNullable<SimObject['slots']['infiltrate']>).execute('tap', target);
const verdict = (hacker: SimObject, target: SimObject): string | null => (hacker.slots.infiltrate as NonNullable<SimObject['slots']['infiltrate']>).validate('tap', target);

/** The ticks the building takes to train one `unit`, counted from the order. Taps the building first when `tapped`. */
function ticksToTrain(owner: number, building: string, unit: string, tapped: boolean, maxTicks = 600): number {
  const w = u2050World(1, undefined, 300, undefined, PLAYERS);
  const b = w.make(building, owner, 500, 100);
  if (owner === ND) for (const y of [200, 260, 320]) w.make('u2050.Reactor', ND, 200, y); // the Null Directive's units draw power: short of it, production slows
  const mite = w.make('u2050.Mite', ND, 100, 100);
  w.run(2);
  if (tapped) {
    expect(place(mite, b)).toBe(true);
    w.run(20); // the Tap settles; the order starts after it
  }
  w.world.enqueue({ type: 'train', player: owner, objects: [b.id], template: unit });
  const start = w.world.tick;
  expect(w.until(() => w.events.some((e) => e.type === 'unitProduced' && e.template === unit), maxTicks)).toBe(true);
  return w.world.tick - start;
}

describe('a Mite taps any building (B3)', () => {
  it('is now allowed into a Fray Camp (it makes no power) and into a Kiln Furnace, and still refused its own side\'s', () => {
    const w = u2050World(1, undefined, 300, undefined, PLAYERS);
    const mite = w.make('u2050.Mite', ND, 100, 100);
    const camp = w.make('u2050.Camp', FRAY, 500, 100);
    const furnace = w.make('u2050.FusionFurnace', KILN, 500, 200);
    const own = w.make('u2050.Reactor', ND, 300, 100);
    w.run(2);
    expect(verdict(mite, camp)).toBeNull();
    expect(verdict(mite, furnace)).toBeNull();
    expect(verdict(mite, own)).toBe('invalidTarget');
  });

  it('the tapper gains 2 power from a Fray Camp and the Fray, who have no grid, are charged nothing', () => {
    const w = u2050World(1, undefined, 300, undefined, PLAYERS);
    const mite = w.make('u2050.Mite', ND, 100, 100);
    const camp = w.make('u2050.Camp', FRAY, 500, 100);
    w.run(2);
    const tapper = w.world.players[ND]!;
    const fray = w.world.players[FRAY]!;
    const supply0 = tapper.energyProduction;
    expect(fray.energyProduction).toBe(0);
    expect(place(mite, camp)).toBe(true);
    w.run(20);
    expect(tapper.energyProduction).toBe(supply0 + 2);
    expect(fray.energyConsumption).toBe(0);
    expect(fray.brownOut).toBe(false);
    expect(tapOf(mite)?.held).toBe(2);
    // the Tap ends with the building: the power is given back
    camp.slots.body?.kill();
    w.run(40);
    expect(tapper.energyProduction).toBe(supply0);
  });

  it('on an owner with a grid the 2 power is taken from that grid and given back when the Tap ends', () => {
    const w = u2050World(1, undefined, 300, undefined, PLAYERS);
    w.make('u2050.FusionFurnace', KILN, 500, 200);
    const mite = w.make('u2050.Mite', ND, 100, 100);
    const plant = w.make('u2050.AssemblyPlant', KILN, 500, 100);
    w.run(2);
    const kiln = w.world.players[KILN]!;
    const demand0 = kiln.energyConsumption;
    expect(kiln.energyProduction).toBeGreaterThan(0);
    expect(place(mite, plant)).toBe(true);
    w.run(20);
    expect(kiln.energyConsumption).toBe(demand0 + 2);
    expect(tapOf(mite)?.charged).toBe(2);
  });

  it('a Fray Camp under a Tap takes 200 ticks to train a Barb that takes 180 free: 10 percent slower', () => {
    const free = ticksToTrain(FRAY, 'u2050.Camp', 'u2050.Barb', false);
    const tapped = ticksToTrain(FRAY, 'u2050.Camp', 'u2050.Barb', true);
    expect(free).toBeGreaterThanOrEqual(180);
    expect(free).toBeLessThanOrEqual(182);
    expect(tapped).toBeGreaterThanOrEqual(200);
    expect(tapped).toBeLessThanOrEqual(202);
  });

  it('a tapped turret keeps its rate at 10 percent: 5 / 0.9 = 5.56 floors back to the 5-tick delay, 240 shots in 1200 ticks as when free', () => {
    const shots = (tapped: boolean): number => {
      const w = u2050World(1, undefined, 300, undefined, PLAYERS);
      const turret = w.make('u2050.RotaryTurret', KILN, 500, 100);
      w.make('u2050.FusionFurnace', KILN, 500, 300); // the turret is a powered structure since the Kiln pass: it needs a plant on its grid to fire
      const mite = w.make('u2050.Mite', ND, 100, 100);
      const dummy = w.make('u2050.Reactor', FRAY, 560, 100); // a Fray building it can hold its fire on for the whole count
      w.run(2);
      if (tapped) expect(place(mite, turret)).toBe(true);
      w.run(20);
      w.world.enqueue({ type: 'attackObject', player: KILN, objects: [turret.id], target: dummy.id });
      const from = w.world.tick;
      w.run(1200);
      return w.events.filter((e) => e.type === 'weaponFired' && e.source === turret.id && e.tick >= from).length;
    };
    const free = shots(false);
    const slowed = shots(true);
    expect(free).toBeGreaterThan(40);
    // the Rotary gun waits 5 ticks between shots; a tenth slower is 5.56, which the weapon's whole-tick delay floors to 5: 240 shots in 1200 ticks, the same as free (at 25 percent it was 6.67, floored to 6: 200 shots)
    expect(slowed).toBe(240);
    expect(free).toBe(240);
  });

  it('power plants keep today\'s behaviour: half the output, no slow', () => {
    const w = u2050World(1, undefined, 300, undefined, PLAYERS);
    const mite = w.make('u2050.Mite', ND, 100, 100);
    const furnace = w.make('u2050.FusionFurnace', KILN, 500, 100);
    w.run(2);
    expect(place(mite, furnace)).toBe(true);
    w.run(20);
    expect(tapOf(mite)?.held).toBe(3);
    for (let i = 0; i < 8; i++) {
      w.run(1);
      expect(tapSlowRate(furnace, w.world.tick)).toBe(1); // a power plant is not slowed
    }
  });
});

describe('the Fabricator is the fastest factory', () => {
  it('its buildRate is 1.15 and no other factory of any faction has one above the stock 1', () => {
    const entries = (loadU2050Files()['objects'] as { entries: { id: string; kinds: string[]; components: { type: string; config: { buildRate?: number } }[] }[] }).entries;
    const factories = entries.filter((o) => o.kinds.includes('structure') && o.components.some((c) => c.type === 'production'));
    const rate = (o: (typeof factories)[number]): number => o.components.find((c) => c.type === 'production')?.config.buildRate ?? 1;
    const fabricator = factories.find((o) => o.id === 'u2050.Fabricator');
    expect(fabricator).toBeDefined();
    expect(rate(fabricator!)).toBe(1.15);
    const others = factories.filter((o) => o.id !== 'u2050.Fabricator');
    expect(others.length).toBeGreaterThan(10);
    for (const o of others) expect(rate(o), o.id).toBe(1);
  });

  it('a Fabricator trains a Mite (3 s, 90 ticks at the stock rate) in 78 ticks', () => {
    const ticks = ticksToTrain(ND, 'u2050.Fabricator', 'u2050.Mite', false);
    expect(ticks).toBeGreaterThanOrEqual(78);
    expect(ticks).toBeLessThanOrEqual(80);
  });
});
