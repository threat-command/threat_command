// FI-7 S3 / superweapons v2: the Fray's Contagion (docs/components/contagion.md) on the real 2050 rules. It is a computer virus: the Hailstorm structure's power makes a seed at the target; the seed
// infects the machines (kind vehicle or machine: vehicles, aircraft, drones, robots) of an enemy within 120. An infected machine is shut down for 3 s (the `hacked` disable), takes 20 a second for 12 s
// and each second infects up to 2 more within 80, to the fourth generation. Soldiers, structures, helpers and the caster's own machines are untouched; a Faraday field stops the shutdown, not the damage;
// a machine in a transport keeps taking damage and does not spread.
import { describe, expect, it } from 'vitest';
import { disabledBit } from '@threat-command/packs/sim';
import type { SimObject } from '../../src';
import { hasStatus } from '../../src/core/status';
import { u2050World } from '../fixtures/u2050';

const KILN = 2;
const FRAY = 3;
const POWER = 'u2050.Power_Contagion';
/** The power is ready this many ticks after the launcher stands (210 s). */
const READY = 6310;
const HIGH = 100000;
/** 12 hits of 20. */
const TAKEN = 240;

type G = ReturnType<typeof u2050World>;

function cast(g: G, x: number, y: number, launcher: SimObject): void {
  g.run(READY);
  g.world.enqueue({ type: 'specialPower', player: FRAY, objects: [launcher.id], power: POWER, pos: { x, y } });
}
const hp = (o: SimObject): number => o.slots.body?.health ?? 0;
const sturdy = (o: SimObject): SimObject => {
  o.slots.body!.maxHealth = HIGH;
  o.slots.body!.health = HIGH;
  return o;
};
const hacked = (o: SimObject): boolean => ((o.disabled[0] ?? 0) & (1 << disabledBit('hacked'))) !== 0;
const infected = (o: SimObject): boolean => hasStatus(o.status, 'infected');
const rejected = (g: G): number => g.events.filter((e) => e.type === 'commandRejected').length;
const row = (g: G, n: number, x0: number, y0: number, gap: number, owner = KILN, type = 'u2050.Ram'): SimObject[] =>
  Array.from({ length: n }, (_, i) => sturdy(g.make(type, owner, x0 + i * gap, y0)));

describe('Contagion', () => {
  it('infects a crowd of vehicles, robots and aircraft, shuts each down for exactly 3 s (on at +60 ticks, off at +100) and burns exactly 12 hits of 20; the seed ends and the reload starts', () => {
    const g = u2050World(1);
    const launcher = g.make('u2050.Hailstorm', FRAY, 100, 100);
    const crowd = [...row(g, 4, 1000, 1000, 50), ...row(g, 2, 1000, 1050, 50, KILN, 'u2050.Stalker'), ...row(g, 2, 1000, 1100, 50, KILN, 'u2050.Shrike')];
    cast(g, 1050, 1030, launcher);
    g.run(60);
    expect(crowd.map(infected), 'all eight machines were infected at once').toEqual(Array(8).fill(true));
    expect(crowd.map(hacked), 'all eight are shut down 2 s in').toEqual(Array(8).fill(true));
    g.run(40);
    expect(crowd.map(hacked), 'the shutdown is over at 3 s, with the damage still running').toEqual(Array(8).fill(false));
    expect(crowd.map(infected)).toEqual(Array(8).fill(true));
    g.run(15 * 30);
    for (const m of crowd) expect(hp(m), `machine ${m.template.id}`).toBe(HIGH - TAKEN);
    expect(crowd.some(infected), 'the status ends with the infection').toBe(false);
    expect(rejected(g)).toBe(0);
    expect(g.events.filter((e) => e.type === 'specialPowerCompleted')).toHaveLength(1);
  });

  it('a 200-health machine does not survive the 12 hits', () => {
    const g = u2050World(1);
    const launcher = g.make('u2050.Hailstorm', FRAY, 100, 100);
    const ram = g.make('u2050.Ram', KILN, 1000, 1000);
    ram.slots.body!.maxHealth = 200;
    ram.slots.body!.health = 200;
    cast(g, 1000, 1000, launcher);
    g.run(15 * 30);
    expect(hp(ram)).toBe(0);
  });

  it('never infects or shuts down a soldier, a building, the caster\'s own machine or a Nanite Cloud helper, on any tick, though they stand in the crowd', () => {
    const g = u2050World(1);
    const launcher = g.make('u2050.Hailstorm', FRAY, 100, 100);
    const crowd = row(g, 4, 1000, 1000, 40);
    const levy = sturdy(g.make('u2050.Levy', KILN, 1020, 1030));
    const barb = sturdy(g.make('u2050.Barb', KILN, 1060, 1030));
    const house = sturdy(g.make('u2050.Blockhouse', KILN, 1100, 1050));
    const own = sturdy(g.make('u2050.Hauler', FRAY, 1140, 1010)); // unarmed, so nothing but the virus could hurt the soldiers
    const cloud = g.make('u2050.DroneCloudSwarm', KILN, 1040, 1000);
    cast(g, 1060, 1010, launcher);
    let others = 0;
    let hit = 0;
    for (let i = 0; i < 15 * 30; i++) {
      g.run(1);
      others += [levy, barb, house, own, cloud].filter((o) => infected(o) || hacked(o)).length;
      hit = Math.max(hit, crowd.filter(infected).length);
    }
    expect(hit, 'the vehicles were infected').toBe(4);
    expect(others, 'the soldiers, the building, the own Hauler and the cloud were never infected nor shut down').toBe(0);
  });

  it('jumps along a line of vehicles 70 apart, one generation a second, and stops after the fourth: the machines 0 to 5 take exactly 12 hits of 20, the 6th and 7th are never touched', () => {
    const g = u2050World(1);
    const launcher = g.make('u2050.Hailstorm', FRAY, 100, 100);
    // the cast radius (120) takes the vehicles at 0 and 70 (generation 0); the one at 70 infects 140 (1), 210 (2), 280 (3) and 350 (4); a generation-4 machine does not spread
    const line = row(g, 8, 1000, 1000, 70);
    cast(g, 1000, 1000, launcher);
    g.run(3);
    expect(line.map(infected)).toEqual([true, true, false, false, false, false, false, false]);
    g.run(60);
    expect(line.map(infected)).toEqual([true, true, true, true, false, false, false, false]);
    g.run(20 * 30);
    expect(line.map(hp)).toEqual([...Array(6).fill(HIGH - TAKEN), HIGH, HIGH]);
    expect(line.some(infected), 'the status is gone with the infection').toBe(false);
  });

  it('a machine outside the radius with no infected machine within 80 is never infected', () => {
    const g = u2050World(1);
    const launcher = g.make('u2050.Hailstorm', FRAY, 100, 100);
    const inside = sturdy(g.make('u2050.Ram', KILN, 1000, 1000));
    const apart = sturdy(g.make('u2050.Ram', KILN, 1000 + 125, 1000)); // 125 from the target and from the Ram: outside the cast and the jump
    cast(g, 1000, 1000, launcher);
    g.run(20 * 30);
    expect(hp(inside)).toBe(HIGH - TAKEN);
    expect(hp(apart)).toBe(HIGH);
  });

  it('a vehicle in its owner\'s Faraday field is infected and burned but never shut down; one outside the field is shut down', () => {
    const g = u2050World(1);
    const launcher = g.make('u2050.Hailstorm', FRAY, 100, 100);
    const shielded = sturdy(g.make('u2050.Ram', KILN, 1000, 1000));
    const bare = sturdy(g.make('u2050.Ram', KILN, 1000 + 180, 1000)); // 180 from the Static: outside its 150 field
    const stat = sturdy(g.make('u2050.Static', KILN, 1000, 1080));
    cast(g, 1080, 1010, launcher);
    g.run(7);
    expect(hasStatus(shielded.status, 'faraday'), 'the Static\'s field covers the Ram').toBe(true);
    expect(hasStatus(bare.status, 'faraday')).toBe(false);
    let shut = 0;
    let bareShut = 0;
    for (let i = 0; i < 4 * 30; i++) {
      g.run(1);
      if (hacked(shielded)) shut++;
      if (hacked(bare)) bareShut++;
    }
    expect(infected(shielded), 'the shielded Ram caught the virus').toBe(true);
    expect(shut, 'never shut down').toBe(0);
    expect(bareShut, 'the bare Ram was shut down').toBeGreaterThan(0);
    g.run(15 * 30);
    expect(hp(shielded)).toBe(HIGH - TAKEN);
    expect(hp(stat), 'the Static itself, in its own field').toBe(HIGH - TAKEN);
  });

  it('a machine that boards a transport after infection keeps taking damage there: a shut-down machine cannot board until 3 s are up, then it does, and the 12 hits still land', () => {
    const g = u2050World(1);
    const launcher = g.make('u2050.Hailstorm', FRAY, 100, 100);
    const sick = sturdy(g.make('u2050.Stalker', KILN, 1000, 1060)); // within the cast: infected at once, and shut down for 3 s
    const ark = sturdy(g.make('u2050.Ark', KILN, 1000, 1110)); // within the cast too
    cast(g, 1000, 1000, launcher);
    g.run(2);
    expect(infected(sick)).toBe(true);
    expect(hacked(sick), 'shut down, so it cannot board yet').toBe(true);
    g.run(90 - 2);
    g.world.enqueue({ type: 'enter', player: KILN, objects: [sick.id], target: ark.id });
    expect(g.until(() => sick.containedBy !== null, 240), 'the Stalker boarded once the shutdown ended').toBe(true);
    const was = hp(sick);
    g.run(20 * 30);
    expect(hp(sick), 'damage went on inside').toBeLessThan(was);
    expect(hp(sick)).toBe(HIGH - TAKEN);
  });

  it('a machine already inside a transport is not infected, though its transport is', () => {
    const g = u2050World(1);
    const launcher = g.make('u2050.Hailstorm', FRAY, 100, 100);
    const ark = sturdy(g.make('u2050.Ark', KILN, 1000, 1000));
    const rider = sturdy(g.make('u2050.Stalker', KILN, 1000, 1030));
    g.world.enqueue({ type: 'enter', player: KILN, objects: [rider.id], target: ark.id });
    expect(g.until(() => rider.containedBy !== null, 900)).toBe(true);
    cast(g, 1000, 1000, launcher);
    g.run(10);
    expect(infected(ark), 'the transport is a vehicle in the open').toBe(true);
    expect(infected(rider)).toBe(false);
    g.run(20 * 30);
    expect(hp(rider)).toBe(HIGH);
    expect(hp(ark)).toBe(HIGH - TAKEN);
  });

  it('a cast on soldiers alone does nothing and ends at once', () => {
    const g = u2050World(1);
    const launcher = g.make('u2050.Hailstorm', FRAY, 100, 100);
    const soldiers = [0, 1, 2].map((i) => sturdy(g.make('u2050.Levy', KILN, 1000 + i * 20, 1000)));
    cast(g, 1020, 1000, launcher);
    g.run(5);
    expect(g.events.filter((e) => e.type === 'specialPowerCompleted')).toHaveLength(1);
    g.run(20 * 30);
    expect(soldiers.map(hp)).toEqual([HIGH, HIGH, HIGH]);
    expect(rejected(g)).toBe(0);
  });

  it('two casts on one machine: the infected status stays until the later infection ends, not the earlier one', () => {
    const g = u2050World(1);
    const first = g.make('u2050.Hailstorm', FRAY, 100, 100);
    const second = g.make('u2050.Hailstorm', FRAY, 100, 400);
    const ram = sturdy(g.make('u2050.Ram', KILN, 1000, 1000));
    g.run(READY);
    g.world.enqueue({ type: 'specialPower', player: FRAY, objects: [first.id], power: POWER, pos: { x: 1000, y: 1000 } });
    g.run(120); // the second cast lands 4 s after the first
    g.world.enqueue({ type: 'specialPower', player: FRAY, objects: [second.id], power: POWER, pos: { x: 1000, y: 1000 } });
    g.run(10);
    expect(infected(ram)).toBe(true);
    g.run(260); // 390 ticks after the first cast: its 12 s (360 ticks) are over, the second one's (360 from tick 121) are not
    expect(hp(ram), 'both viruses burned it: 12 hits of the first, and the second one is part way through').toBeLessThan(HIGH - TAKEN);
    expect(infected(ram), 'the second infection is still live').toBe(true);
    g.run(120); // 510 ticks after the first cast: the second ends too
    expect(infected(ram)).toBe(false);
    expect(hp(ram)).toBe(HIGH - 2 * TAKEN);
  });
});
