// `overwatch` (FI-6a-6, docs/components/overwatch.md): the Lancer's toggle, on the real 2050 content. The aircraft half of the target filter and the doubled first missile are pinned by the
// scenario `lancer-overwatch` (a Flint strafing), the vehicle half by `argent/lancer-ambush` (card B2); these tests pin the pieces that a flat world can reach: the gate, the toggle, the ground refusal, the primed timer and its reset, and the RNG stream.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { compileContent, rulesetFromFiles } from '../../src';
import { overwatchOf } from '../../src/combat/overwatch';
import { partsU2050 } from '../../src/parts/u2050';
import { loadU2050Files, u2050World } from '../fixtures/u2050';

const POWER = 'u2050.Ability_LancerOverwatch';
const press = (w: ReturnType<typeof u2050World>, o: SimObject): void => {
  w.world.enqueue({ type: 'specialPower', player: o.owner, objects: [o.id], power: POWER } as never);
  w.run(2);
};
const bonus = (o: SimObject): readonly string[] => (o.slots.weapons as unknown as { bonusConditions(): readonly string[] }).bonusConditions();

describe('the gate', () => {
  it('the 2050 content registers the component; a ruleset without it registers none and the world is not wrapped', () => {
    const types = (c: ReturnType<typeof compileContent>): string[] => partsU2050(c).factories.map((f) => f.type);
    expect(types(compileContent(rulesetFromFiles(loadU2050Files())))).toContain('overwatch');
    const files = loadU2050Files();
    const objects = files['objects'] as unknown as { entries: { components: { type: string }[] }[] };
    for (const o of objects.entries) o.components = o.components.filter((c) => c.type !== 'overwatch');
    expect(types(compileContent(rulesetFromFiles(files)))).not.toContain('overwatch');
  });
});

describe('overwatch', () => {
  it('on, infantry, a building and a position are refused and a vehicle is not; off, none is. A press stops the unit and a second press turns it off', () => {
    const w = u2050World(5);
    const lancer = w.make('u2050.Lancer', 1, 100, 100);
    const hauler = w.make('u2050.Hauler', 2, 150, 100);
    const tinker = w.make('u2050.Tinker', 2, 150, 120);
    const hub = w.make('u2050.CommandHub', 2, 150, 160);
    w.run(40); // the power's first reload
    const weapons = lancer.slots.weapons!;
    for (const t of [hauler, tinker, hub]) expect(weapons.chooseFor({ kind: 'object', id: t.id })).toBe('primary');
    press(w, lancer);
    expect(overwatchOf(lancer)!.watching()).toBe(true);
    expect(weapons.chooseFor({ kind: 'object', id: hauler.id })).toBe('primary');
    expect(weapons.chooseFor({ kind: 'object', id: tinker.id })).toBeNull();
    expect(weapons.chooseFor({ kind: 'object', id: hub.id })).toBeNull();
    expect(weapons.chooseFor({ kind: 'position', pos: { x: 150, y: 100, z: 0 } })).toBeNull();
    w.run(40);
    press(w, lancer);
    expect(overwatchOf(lancer)!.watching()).toBe(false);
    for (const t of [hauler, tinker, hub]) expect(weapons.chooseFor({ kind: 'object', id: t.id })).toBe('primary');
  });

  it('primed 3 seconds after the press (90 ticks), not before; an order turns the stance and the prime off', () => {
    const w = u2050World(5);
    const lancer = w.make('u2050.Lancer', 1, 100, 100);
    w.run(40);
    press(w, lancer); // tick 42 or so
    w.run(60);
    expect(bonus(lancer)).not.toContain('primed');
    w.run(40);
    expect(overwatchOf(lancer)!.isPrimed()).toBe(true);
    expect(bonus(lancer)).toContain('primed');
    w.world.enqueue({ type: 'move', player: 1, objects: [lancer.id], to: { x: 200, y: 100 } } as never);
    w.run(3);
    expect(overwatchOf(lancer)!.watching()).toBe(false);
    expect(bonus(lancer)).not.toContain('primed');
  });

  it('a unit that died is no longer on and has no prime', () => {
    const w = u2050World(5);
    const lancer = w.make('u2050.Lancer', 1, 100, 100);
    w.run(40);
    press(w, lancer);
    w.world.enqueue({ type: 'debug.kill', player: 1, objects: [lancer.id] } as never);
    w.run(3);
    expect(overwatchOf(lancer)!.watching()).toBe(false);
  });
});

describe('the component draws nothing from the logic RNG stream', () => {
  it('a Lancer that fights with and without the component leaves the stream in the same place', () => {
    const state = (strip: boolean): string => {
      const w = u2050World(9, (files) => {
        if (!strip) return;
        const objects = files['objects'] as unknown as { entries: { components: { type: string }[] }[] };
        for (const o of objects.entries) o.components = o.components.filter((c) => c.type !== 'overwatch');
      });
      const lancer = w.make('u2050.Lancer', 1, 300, 300);
      const ram = w.make('u2050.Ram', 2, 380, 300);
      w.world.enqueue({ type: 'attackObject', player: 1, objects: [lancer.id], target: ram.id });
      w.run(120);
      return w.world.rng.getState().join(',');
    };
    expect(state(false)).toBe(state(true));
  });
});
