// `ramCharge` (FI-6b-5, docs/components/ram-charge.md): the Kiln Ram's charge, beyond what the `ram-charge` scenario reaches: the registration gate, the logic RNG stream, how the speed factor composes with a cap (a
// pin, a tow), the object-level crusher level, what the charge leaves alone and how it ends.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { compileContent, rulesetFromFiles } from '../../src';
import { RamCharge } from '../../src/combat/ramCharge';
import { crusherLevelOf } from '../../src/crush/squish';
import type { LocomotionImpl } from '../../src/move/locomotion';
import { partsU2050 } from '../../src/parts/u2050';
import { towOf } from '../../src/scrap/tow';
import { loadU2050Files, u2050World } from '../fixtures/u2050';
import type { RulesFiles } from '../fixtures/u2050';

const withoutCharge = (files: RulesFiles): void => {
  const objects = files['objects'] as unknown as { entries: { components: { type: string }[] }[] };
  for (const o of objects.entries) o.components = o.components.filter((c) => c.type !== 'ramCharge');
};

const charge = (o: SimObject): RamCharge => o.components.find((c): c is RamCharge => c instanceof RamCharge)!;
const press = (o: SimObject): boolean => charge(o).initiate('u2050.Ability_RamCharge', {} as never);
const locomotors = (o: SimObject): { maxSpeed(ds: 'pristine'): number; capSpeedPercent(p: number | null): void }[] => (o.slots.locomotion as LocomotionImpl).set.locomotors as never;
const topSpeed = (o: SimObject): number => locomotors(o)[0]!.maxSpeed('pristine');
const alive = (w: ReturnType<typeof u2050World>, id: number): boolean => w.world.get(id) !== undefined && (w.world.get(id)!.slots.body?.health ?? 0) > 0;

// player 1 is Argent, player 2 is Kiln, they are enemies; the Ram is player 2's and faces +x (yaw 0)

describe('the gate', () => {
  it('the 2050 content registers the component; a ruleset without it registers none (a Zero Hour world gets none)', () => {
    const types = (c: ReturnType<typeof compileContent>): string[] => partsU2050(c).factories.map((f) => f.type);
    expect(types(compileContent(rulesetFromFiles(loadU2050Files())))).toContain('ramCharge');
    const files = loadU2050Files();
    withoutCharge(files);
    expect(types(compileContent(rulesetFromFiles(files)))).not.toContain('ramCharge');
  });
});

describe('the logic RNG stream', () => {
  it('a Ram that never charges, beside a Dart, leaves the stream where the same world without the component leaves it', () => {
    const state = (strip: boolean): string => {
      const w = u2050World(9, strip ? withoutCharge : undefined);
      const ram = w.make('u2050.Ram', 2, 300, 300);
      w.make('u2050.Dart', 1, 340, 300);
      w.world.enqueue({ type: 'move', player: 2, objects: [ram.id], to: { x: 500, y: 300 } });
      w.run(300);
      return w.world.rng.getState().join(',');
    };
    expect(state(false)).toBe(state(true));
  });

  it('a charge that crushes a Dart draws nothing of its own: the stream is the one of a Dart killed by a crush hit', () => {
    const state = (charging: boolean): string => {
      const w = u2050World(9);
      const ram = w.make('u2050.Ram', 2, 300, 300);
      w.make('u2050.Dart', 1, 340, 300);
      if (charging) press(ram);
      w.run(5);
      return w.world.rng.getState().join(',');
    };
    // the crush kills with `crush` damage and the death effects draw only for what the object has; the stream after a charge equals the stream after the same ticks with the Dart killed by hand
    const manual = (): string => {
      const w = u2050World(9);
      w.make('u2050.Ram', 2, 300, 300);
      const dart = w.make('u2050.Dart', 1, 340, 300);
      w.world.damage(dart.id, { source: 0, sourcePlayer: 2, damageType: 'crush', deathType: 'crushed', amount: 1e6 } as never);
      w.run(5);
      return w.world.rng.getState().join(',');
    };
    expect(state(true)).toBe(manual());
  });
});

describe('the speed factor and the caps', () => {
  it('a charge doubles the top speed, and the end of the charge gives it back', () => {
    const w = u2050World(11);
    const ram = w.make('u2050.Ram', 2, 300, 300);
    const base = topSpeed(ram);
    expect(press(ram)).toBe(true);
    expect(topSpeed(ram)).toBeCloseTo(base * 2, 9);
    w.run(89);
    expect(topSpeed(ram)).toBeCloseTo(base * 2, 9);
    w.run(2);
    expect(topSpeed(ram)).toBeCloseTo(base, 9);
    expect(charge(ram).charging()).toBe(false);
  });

  it('a pin (cap 0) holds a charging Ram where it is, and a tow cap of 70% holds it to 70% of the normal speed, not 140%', () => {
    const w = u2050World(12);
    const ram = w.make('u2050.Ram', 2, 300, 300);
    const base = topSpeed(ram);
    press(ram);
    for (const l of locomotors(ram)) l.capSpeedPercent(0);
    expect(topSpeed(ram)).toBe(0);
    const tow = towOf(w.make('u2050.Bandit', 3, 900, 900))!; // the 70 % is the Bandit's real tow cap (FI-6c-4), not a number written here
    expect(tow.capPercent()).toBeCloseTo(70, 9);
    for (const l of locomotors(ram)) l.capSpeedPercent(tow.capPercent());
    expect(topSpeed(ram)).toBeCloseTo(base * 0.7, 9);
    for (const l of locomotors(ram)) l.capSpeedPercent(null);
    expect(topSpeed(ram)).toBeCloseTo(base * 2, 9);
  });
});

describe('the crusher level and what the charge crushes', () => {
  it('the object-level crusher level is given for the charge only', () => {
    const w = u2050World(13, (files) => {
      const objects = files['objects'] as unknown as { entries: { id: string; crush: { crusherLevel: number } }[] };
      for (const o of objects.entries) if (o.id === 'u2050.Ram') o.crush.crusherLevel = 1;
    });
    const ram = w.make('u2050.Ram', 2, 300, 300);
    expect(crusherLevelOf(ram)).toBe(1);
    press(ram);
    expect(crusherLevelOf(ram)).toBe(2);
    w.run(91);
    expect(crusherLevelOf(ram)).toBe(1);
  });

  it('a charging Ram crushes a Dart in front of its nose, and an uncharged one does not', () => {
    const w = u2050World(14);
    const charging = w.make('u2050.Ram', 2, 300, 300);
    const dart = w.make('u2050.Dart', 1, 330, 300);
    const idle = w.make('u2050.Ram', 2, 300, 100);
    const dart2 = w.make('u2050.Dart', 1, 330, 100);
    press(charging);
    w.run(5);
    expect(alive(w, dart.id)).toBe(false);
    expect(alive(w, dart2.id)).toBe(true);
    void idle;
  });

  it('it leaves alone a Dart behind it, one to its side, an ally\'s Dart, a vehicle of its own level (a Ram, crushable level 2) and a structure', () => {
    const w = u2050World(15);
    const ram = w.make('u2050.Ram', 2, 300, 300);
    const behind = w.make('u2050.Dart', 1, 250, 300);
    const side = w.make('u2050.Dart', 1, 310, 360);
    const heavy = w.make('u2050.Ram', 1, 335, 300);
    const wall = w.make('u2050.ArgentWall', 1, 335, 330);
    press(ram);
    w.run(10);
    for (const o of [behind, side, heavy, wall]) expect(alive(w, o.id), `${o.template.id} at ${o.pos.x},${o.pos.y}`).toBe(true);
  });

  it('a Dart of its own side is not crushed', () => {
    const w = u2050World(16);
    const ram = w.make('u2050.Ram', 2, 300, 300);
    const friend = w.make('u2050.Dart', 2, 330, 300);
    press(ram);
    w.run(10);
    expect(alive(w, friend.id)).toBe(true);
  });

  it('the charge ends when the Ram dies, and the press is refused while charging', () => {
    const w = u2050World(17);
    const ram = w.make('u2050.Ram', 2, 300, 300);
    expect(press(ram)).toBe(true);
    expect(press(ram)).toBe(false);
    w.world.damage(ram.id, { source: 0, sourcePlayer: 1, damageType: 'unresistable', deathType: 'normal', amount: 1e6 } as never);
    w.run(3);
    expect(charge(ram).charging()).toBe(false);
  });
});
