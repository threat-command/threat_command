// `loiter` (FI-6a-11, docs/components/loiter.md) beyond what the scenarios `shade-loiter` and `shade-loiter-expire` reach: the registration gate, the RNG stream, what a munition picks, and its life-end tick in a save.
import { describe, expect, it } from 'vitest';
import { compileContent, rulesetFromFiles } from '../../src';
import { Loiter } from '../../src/combat/loiter';
import { partsU2050 } from '../../src/parts/u2050';
import { loadU2050Files, u2050World } from '../fixtures/u2050';
import type { RulesFiles } from '../fixtures/u2050';

const MUNITION = 'u2050.ShadeMunition';

const withoutLoiter = (files: RulesFiles): void => {
  const objects = files['objects'] as unknown as { entries: { components: { type: string }[] }[] };
  for (const o of objects.entries) o.components = o.components.filter((c) => c.type !== 'loiter');
};

/** The ids of the objects a ShadeDive missile was fired at, in order, over a run of `n` ticks. */
const dives = (w: ReturnType<typeof u2050World>, n: number): number[] =>
  w.run(n).flatMap((e) => (e.type === 'weaponFired' && e.weapon === 'u2050.Weapon_ShadeDive' && e.target.kind === 'object' ? [e.target.id] : []));

describe('the gate', () => {
  it('the 2050 content registers the component; a ruleset without it registers none', () => {
    const types = (c: ReturnType<typeof compileContent>): string[] => partsU2050(c).factories.map((f) => f.type);
    expect(types(compileContent(rulesetFromFiles(loadU2050Files())))).toContain('loiter');
    const files = loadU2050Files();
    withoutLoiter(files);
    expect(types(compileContent(rulesetFromFiles(files)))).not.toContain('loiter');
  });
});

describe('the logic RNG stream', () => {
  it('four munitions with nothing to decide (a structure and an aircraft in reach, a ground unit out of it) leave the stream where the same world without the component leaves it', () => {
    const state = (strip: boolean): string => {
      const w = u2050World(9, strip ? withoutLoiter : undefined);
      for (let i = 0; i < 4; i++) w.make(MUNITION, 1, 300 + i * 10, 300, 20);
      w.make('u2050.Camp', 2, 360, 300);
      w.make('u2050.Flint', 2, 330, 340);
      w.make('u2050.Ram', 2, 300, 700); // 400 away
      w.run(700); // past the 20 seconds: the munitions are gone and nothing ever fired
      return w.world.rng.getState().join(',');
    };
    expect(state(false)).toBe(state(true));
  });
});

describe('what a munition picks', () => {
  it('dives on the nearest enemy ground unit within 150, never a structure, an aircraft or a friend, and is gone', () => {
    const w = u2050World(11);
    const m = w.make(MUNITION, 1, 300, 300, 20);
    w.make('u2050.Camp', 2, 330, 300); // nearest of all, but a structure
    w.make('u2050.Flint', 2, 310, 300); // an aircraft
    w.make('u2050.Ram', 1, 320, 300); // a friend
    w.make('u2050.Ram', 2, 300, 520); // 220 away: out of reach
    w.make('u2050.Ram', 2, 300, 440); // 140 away
    const near = w.make('u2050.Ram', 2, 400, 300); // 100 away
    expect(dives(w, 40)).toEqual([near.id]);
    // the munition is gone after its dive, and nothing else is fired
    expect(dives(w, 60)).toEqual([]);
    expect(w.world.get(m.id)).toBeUndefined();
  });

  it('a unit that comes into reach later is dived on, and one that stays out of reach for the whole 20 seconds is not', () => {
    const w = u2050World(12);
    w.make(MUNITION, 1, 300, 300, 20);
    const late = w.make('u2050.Ram', 2, 300, 700);
    expect(dives(w, 100)).toEqual([]);
    late.pos.y = 420; // 120 away
    w.world.services.partition.update(late);
    expect(dives(w, 20)).toEqual([late.id]);
  });
});

describe('the life-end tick in a save', () => {
  const restored = (saved: unknown) => {
    const b = u2050World(3);
    b.world.restore(saved as never);
    return b;
  };

  it('a checkpoint taken mid-loiter restores to the same hash and the munition is gone on the same tick', () => {
    const w = u2050World(3);
    const m = w.make(MUNITION, 1, 300, 300, 20);
    w.run(200);
    const saved = JSON.parse(JSON.stringify(w.world.checkpoint())) as ReturnType<typeof w.world.checkpoint>;
    const b = restored(saved);
    expect(b.world.hash()).toBe(w.world.hash());
    const alive = (x: typeof w): boolean => x.world.get(m.id) !== undefined;
    w.run(390);
    b.run(390);
    expect(alive(w)).toBe(true);
    expect(alive(b)).toBe(true);
    w.run(30);
    b.run(30);
    expect(alive(w)).toBe(false);
    expect(alive(b)).toBe(false);
    expect(b.world.hash()).toBe(w.world.hash());
  });

  it('a save that drops the life-end tick is refused at restore', () => {
    const w = u2050World(3);
    w.make(MUNITION, 1, 300, 300, 20);
    w.run(200);
    const cp = JSON.parse(JSON.stringify(w.world.checkpoint({ omit: { match: (v: object) => v instanceof Loiter, field: 'until' } }))) as ReturnType<typeof w.world.checkpoint>;
    expect(() => restored(cp)).toThrow(/the restored world hashes/);
  });
});
