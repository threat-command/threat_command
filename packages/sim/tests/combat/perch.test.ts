// `perch` and the field landing it uses (FI-6a-9, docs/components/perch.md) on the real 2050 content. The scenario `mantis-perch` pins the range bonus and the ground-target flip end to end;
// these tests pin what a scenario cannot reach: the gate, the controller's states, the verdicts, a checkpoint mid-landing and mid-perch, the RNG stream.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { compileContent, rulesetFromFiles } from '../../src';
import { JetControl, jetControlOf } from '../../src/ai/jet';
import { Perch } from '../../src/combat/perch';
import { partsU2050 } from '../../src/parts/u2050';
import { loadU2050Files, u2050World } from '../fixtures/u2050';

const POWER = 'u2050.Ability_MantisPerch';
const press = (w: ReturnType<typeof u2050World>, o: SimObject): void => {
  w.world.enqueue({ type: 'specialPower', player: o.owner, objects: [o.id], power: POWER } as never);
  w.run(2);
};
const bonus = (o: SimObject): readonly string[] => (o.slots.weapons as unknown as { bonusConditions(): readonly string[] }).bonusConditions();
const ctl = (o: SimObject) => jetControlOf(o)!;

describe('the gate', () => {
  it('the 2050 content registers perch and meshReload; a ruleset without them registers neither', () => {
    const types = (c: ReturnType<typeof compileContent>): string[] => partsU2050(c).factories.map((f) => f.type);
    expect(types(compileContent(rulesetFromFiles(loadU2050Files())))).toEqual(expect.arrayContaining(['perch', 'meshReload']));
    const files = loadU2050Files();
    const objects = files['objects'] as unknown as { entries: { components: { type: string }[] }[] };
    for (const o of objects.entries) o.components = o.components.filter((c) => c.type !== 'perch' && c.type !== 'meshReload');
    const t = types(compileContent(rulesetFromFiles(files)));
    expect(t).not.toContain('perch');
    expect(t).not.toContain('meshReload');
  });

  it('a Zero Hour style aircraft (no fieldLanding in its config) refuses landAt', () => {
    const w = u2050World(5, (files) => {
      const objects = files['objects'] as unknown as { entries: { id: string; components: { type: string; config: Record<string, unknown> }[] }[] }[number] extends never ? never : { entries: { id: string; components: { type: string; config: Record<string, unknown> }[] }[] };
      for (const o of objects.entries) for (const c of o.components) if (c.type === 'ai.jet') delete c.config['fieldLanding'];
    });
    const mantis = w.make('u2050.Mantis', 1, 100, 100, 20);
    w.run(40);
    expect(ctl(mantis).cfg.fieldLanding).toBe(false);
    expect(ctl(mantis).landAt({ x: 100, y: 100, z: 0 })).toBe(false);
    expect(mantis.layer).toBe('air');
  });
});

describe('perch', () => {
  it('a press lands the Mantis (layer ground, on the ground, +40% range condition); a second press lifts it to where it was', () => {
    const w = u2050World(5);
    const mantis = w.make('u2050.Mantis', 1, 100, 100);
    w.run(60);
    const hover = mantis.pos.z;
    expect(hover).toBeGreaterThan(5);
    expect(mantis.layer).toBe('air');
    press(w, mantis);
    expect(ctl(mantis).isFieldLanding()).toBe(true);
    expect(w.until(() => ctl(mantis).isFieldLanded(), 400)).toBe(true);
    w.run(2);
    expect(mantis.layer).toBe('ground');
    expect(mantis.pos.z).toBeLessThan(1.5);
    expect(bonus(mantis)).toContain('perched');
    w.run(40);
    press(w, mantis);
    expect(bonus(mantis)).not.toContain('perched');
    expect(w.until(() => !ctl(mantis).isFieldRising() && mantis.layer === 'air', 400)).toBe(true);
    expect(mantis.pos.z).toBeGreaterThan(hover - 3);
  });

  it('a move order lifts a perched Mantis, ends the condition and then runs the order', () => {
    const w = u2050World(5);
    const mantis = w.make('u2050.Mantis', 1, 100, 100);
    w.run(60);
    press(w, mantis);
    w.until(() => ctl(mantis).isFieldLanded(), 400);
    w.run(40);
    w.world.enqueue({ type: 'move', player: 1, objects: [mantis.id], to: { x: 220, y: 100 } } as never);
    w.run(2);
    expect(bonus(mantis)).not.toContain('perched');
    expect(mantis.layer).toBe('air');
    w.run(300);
    expect(Math.hypot(mantis.pos.x - 220, mantis.pos.y - 100)).toBeLessThan(15);
    expect(mantis.layer).toBe('air');
  });

  it('a refused press (landing in progress) does not start the reload', () => {
    const w = u2050World(5);
    const mantis = w.make('u2050.Mantis', 1, 100, 100);
    w.run(60);
    press(w, mantis);
    expect(ctl(mantis).isFieldLanding()).toBe(true);
    const before = ctl(mantis).currentFlightState();
    w.world.enqueue({ type: 'specialPower', player: 1, objects: [mantis.id], power: POWER } as never);
    w.run(1);
    expect(before).toBe('fieldLand');
    expect(ctl(mantis).isFieldLanded()).toBe(false);
  });
});

describe('save and load', () => {
  const scene = () => {
    const w = u2050World(7);
    const mantis = w.make('u2050.Mantis', 1, 100, 100);
    w.run(60);
    return { w, mantis };
  };
  const restored = (saved: unknown, id: number) => {
    const b = u2050World(7);
    b.world.restore(saved as never);
    return { b, mantis: b.world.objects().find((o) => o.id === id) as SimObject };
  };

  it('mid-landing: the restored world has the same hash and lands on the same tick', () => {
    const { w, mantis } = scene();
    press(w, mantis);
    w.run(10);
    expect(ctl(mantis).isFieldLanding()).toBe(true);
    expect(ctl(mantis).isFieldLanded()).toBe(false);
    const saved = JSON.parse(JSON.stringify(w.world.checkpoint())) as ReturnType<typeof w.world.checkpoint>;
    const { b, mantis: m2 } = restored(saved, mantis.id);
    expect(b.world.hash()).toBe(w.world.hash());
    expect(ctl(m2).isFieldLanding()).toBe(true);
    w.run(150);
    b.run(150);
    expect(ctl(mantis).isFieldLanded()).toBe(true);
    expect(ctl(m2).isFieldLanded()).toBe(true);
    expect(m2.layer).toBe('ground');
    expect(bonus(m2)).toContain('perched');
    expect(b.world.hash()).toBe(w.world.hash());
  });

  it('perched: the restored world has the same hash, still perched, and lifts on the same order', () => {
    const { w, mantis } = scene();
    press(w, mantis);
    w.until(() => ctl(mantis).isFieldLanded(), 400);
    w.run(30);
    const saved = JSON.parse(JSON.stringify(w.world.checkpoint())) as ReturnType<typeof w.world.checkpoint>;
    const { b, mantis: m2 } = restored(saved, mantis.id);
    expect(b.world.hash()).toBe(w.world.hash());
    expect(ctl(m2).isFieldLanded()).toBe(true);
    expect(m2.layer).toBe('ground');
    expect(bonus(m2)).toContain('perched');
    for (const x of [w, b]) x.world.enqueue({ type: 'move', player: 1, objects: [mantis.id], to: { x: 200, y: 140 } } as never);
    w.run(200);
    b.run(200);
    expect(m2.layer).toBe('air');
    expect(bonus(m2)).not.toContain('perched');
    expect(b.world.hash()).toBe(w.world.hash());
  });
});

describe('a save that drops the state is caught by name (mutation of the protecting mechanism)', () => {
  const hashes = (omit?: { match(v: object): boolean; field: string }): { saved: string; restored: string } => {
    const w = u2050World(7);
    const mantis = w.make('u2050.Mantis', 1, 100, 100);
    w.run(60);
    press(w, mantis);
    w.until(() => ctl(mantis).isFieldLanded(), 400);
    w.run(30);
    const cp = JSON.parse(JSON.stringify(w.world.checkpoint(omit === undefined ? {} : { omit }))) as ReturnType<typeof w.world.checkpoint>;
    const b = u2050World(7);
    b.world.restore(cp as never);
    return { saved: w.world.hash(), restored: b.world.hash() };
  };

  it('with everything saved the hashes are equal', () => {
    const h = hashes();
    expect(h.restored).toBe(h.saved);
  });

  it('a save without the controller landed flag is refused at restore (the flag is what keeps the aircraft down)', () => {
    expect(() => hashes({ match: (v) => v instanceof JetControl, field: 'fieldLanded' })).toThrow(/the restored world hashes/);
  });

  it('a save without the perch phase is refused at restore (the condition and the lift rule hang on it)', () => {
    expect(() => hashes({ match: (v) => v instanceof Perch, field: 'phase' })).toThrow(/the restored world hashes/);
  });
});

describe('the component draws nothing from the logic RNG stream', () => {
  it('a Mantis that perches and lifts leaves the stream where a Mantis that only hovers leaves it', () => {
    const state = (doPerch: boolean): string => {
      const w = u2050World(9);
      const mantis = w.make('u2050.Mantis', 1, 100, 100);
      w.run(60);
      if (doPerch) {
        press(w, mantis);
        w.until(() => ctl(mantis).isFieldLanded(), 400);
        w.run(30);
        press(w, mantis);
        w.run(100);
      } else w.run(270);
      return JSON.stringify((w.world.checkpoint() as unknown as { rng?: unknown }).rng ?? null);
    };
    expect(state(true)).toBe(state(false));
  });
});
