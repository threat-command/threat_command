// lifetime, deletion and heightDie (EA LifetimeUpdate, DeletionUpdate, HeightDieUpdate).
// Specs: docs/components/lifetime.md, deletion.md, height-die.md.
import { describe, expect, it } from 'vitest';
import type { Component, ComponentFactory, SimEvent } from '../../src';
import { SPHERE_1, makeCombatWorld, spec, unit } from '../fixtures/combat';
import type { CombatWorld } from '../fixtures/combat';

/** Moves the object's z by `dz` per tick, standing in for physics and the locomotor. */
const mover: ComponentFactory = {
  type: 'test.mover',
  phase: 'physics',
  status: 'ported',
  create(obj, config): Component {
    const dz = (config as { dz: number }).dz;
    return { type: 'test.mover', key: 'mover', update: () => { obj.pos.z += dz; return 1; }, writeHash: () => {} };
  },
};

const tpl = (id: string, extra: ReturnType<typeof spec>[], kinds: string[] = ['vehicle']) =>
  ({ ...unit({ id, hp: 100, geometry: SPHERE_1, armor: null, weapon: null, driver: false, extra }), kinds });
const collect = (w: CombatWorld, n: number): SimEvent[] => {
  const out: SimEvent[] = [];
  for (let i = 0; i < n; i++) out.push(...w.world.step().events);
  return out;
};
const at = (evs: SimEvent[], type: SimEvent['type'], id: number): number | undefined =>
  evs.find((e) => e.type === type && ('id' in e ? e.id === id : 'victim' in e && e.victim === id))?.tick;

describe('lifetime', () => {
  it('kills the object when its time is up: a fixed 1000 ms is tick 30, and the death modules run', () => {
    const w = makeCombatWorld({ templates: [tpl('fx.L', [spec('lifetime', { minLifetimeMs: 1000, maxLifetimeMs: 1000 }), spec('death.destroy')])] });
    const o = w.spawn('fx.L', 1, 0, 0);
    const evs = collect(w, 40);
    expect(at(evs, 'objectDied', o.id)).toBe(30);
    expect(at(evs, 'objectDestroyed', o.id)).toBe(30);
    expect(evs.find((e) => e.type === 'objectDied')).toMatchObject({ killer: null, deathType: 'normal' });
  });

  it('a fixed lifetime draws nothing from the RNG; a range draws one integer', () => {
    const w = makeCombatWorld({ templates: [tpl('fx.L', [spec('lifetime', { minLifetimeMs: 1000, maxLifetimeMs: 1000 })]), tpl('fx.R', [spec('lifetime', { minLifetimeMs: 1000, maxLifetimeMs: 2000 })])] });
    const s0 = w.world.rng.getState().join(',');
    w.spawn('fx.L', 1, 0, 0);
    expect(w.world.rng.getState().join(',')).toBe(s0);
    w.spawn('fx.R', 1, 0, 0);
    expect(w.world.rng.getState().join(',')).not.toBe(s0);
  });

  it('300 objects with 1000..2000 ms all die between tick 30 and tick 60 and spread across the range', () => {
    const w = makeCombatWorld({ templates: [tpl('fx.R', [spec('lifetime', { minLifetimeMs: 1000, maxLifetimeMs: 2000 }), spec('death.destroy')])] });
    const os = Array.from({ length: 300 }, (_, i) => w.spawn('fx.R', 1, i, 0));
    const evs = collect(w, 70);
    const ticks = os.map((o) => at(evs, 'objectDied', o.id) as number);
    expect(ticks.every((t) => t !== undefined)).toBe(true);
    expect(Math.min(...ticks)).toBeGreaterThanOrEqual(30);
    expect(Math.max(...ticks)).toBeLessThanOrEqual(60);
    expect(new Set(ticks).size).toBeGreaterThanOrEqual(25);
  });

  it('a lifetime of 0 still lasts one tick', () => {
    const w = makeCombatWorld({ templates: [tpl('fx.Z', [spec('lifetime', { minLifetimeMs: 0, maxLifetimeMs: 0 }), spec('death.destroy')])] });
    const o = w.spawn('fx.Z', 1, 0, 0);
    expect(at(collect(w, 3), 'objectDestroyed', o.id)).toBe(1);
  });

  it('an object without a body is killed through the world instead', () => {
    const t = tpl('fx.NB', [spec('lifetime', { minLifetimeMs: 100, maxLifetimeMs: 100 }), spec('death.destroy')]);
    t.components = t.components.filter((c) => !c.type.startsWith('body.'));
    const w = makeCombatWorld({ templates: [t] });
    const o = w.spawn('fx.NB', 1, 0, 0);
    expect(at(collect(w, 10), 'objectDied', o.id)).toBe(3);
  });
});

describe('deletion', () => {
  it('removes the object at its time with no death: no objectDied, and its death modules do not run', () => {
    const w = makeCombatWorld({ templates: [tpl('fx.D', [spec('deletion', { minLifetimeMs: 1000, maxLifetimeMs: 1000 }), spec('death.instant', { ocl: ['ocl.X'] })])] });
    const o = w.spawn('fx.D', 1, 0, 0);
    const evs = collect(w, 40);
    expect(at(evs, 'objectDestroyed', o.id)).toBe(30);
    expect(evs.some((e) => e.type === 'objectDied')).toBe(false);
    expect(evs.some((e) => e.type === 'oclRequested')).toBe(false);
  });

  it('a range of lifetimes is honoured', () => {
    const w = makeCombatWorld({ templates: [tpl('fx.D', [spec('deletion', { minLifetimeMs: 300, maxLifetimeMs: 600 })])] });
    const os = Array.from({ length: 100 }, (_, i) => w.spawn('fx.D', 1, i, 0));
    const evs = collect(w, 30);
    const ticks = os.map((o) => at(evs, 'objectDestroyed', o.id) as number);
    expect(Math.min(...ticks)).toBeGreaterThanOrEqual(9);
    expect(Math.max(...ticks)).toBeLessThanOrEqual(18);
    expect(new Set(ticks).size).toBeGreaterThan(5);
  });
});

describe('heightDie', () => {
  const fall = (cfg: object, startZ: number, dz: number, extra: ReturnType<typeof spec>[] = []) => {
    const w = makeCombatWorld({
      templates: [tpl('fx.H', [spec('test.mover', { dz }), spec('heightDie', cfg), spec('death.destroy'), ...extra])],
      extraFactories: [mover],
    });
    const o = w.world.create('fx.H', 1, { x: 100, y: 100, z: startZ }, 0);
    return { w, o };
  };

  it('dies on the first tick its height is below the target: from 50 at -2 per tick, target 5: z=4 at tick 23', () => {
    const { w, o } = fall({ targetHeight: 5 }, 50, -2);
    const evs = collect(w, 40);
    expect(at(evs, 'objectDied', o.id)).toBe(23); // the mover (physics phase) runs first: after 23 ticks z = 50 - 46 = 4 < 5
  });

  it('onlyWhenMovingDown ignores an object that is below the target but rising', () => {
    const { w, o } = fall({ targetHeight: 100, onlyWhenMovingDown: true }, 10, 1);
    expect(at(collect(w, 20), 'objectDied', o.id)).toBeUndefined();
    const down = fall({ targetHeight: 100, onlyWhenMovingDown: true }, 150, -10);
    expect(at(collect(down.w, 20), 'objectDied', down.o.id)).toBeDefined();
  });

  it('snapToGroundOnDeath puts the object on the terrain; otherwise it dies where it is', () => {
    const snap = fall({ targetHeight: 5, snapToGroundOnDeath: true }, 50, -2);
    collect(snap.w, 30);
    expect(snap.o.pos.z).toBe(0);
    const stay = fall({ targetHeight: 5 }, 50, -2);
    collect(stay.w, 30);
    expect(stay.o.pos.z).toBe(4); // died where it was, one tick below the target height
  });

  it('initialDelay: nothing happens before it ends even if the object is already low', () => {
    const { w, o } = fall({ targetHeight: 100, initialDelayMs: 1000 }, 0, 0);
    const evs = collect(w, 40);
    expect(at(evs, 'objectDied', o.id)).toBe(31); // the delay starts at the first update (tick 1) and lasts 30 ticks
  });

  it('with includesStructures a tall structure underneath raises the death height', () => {
    const w = makeCombatWorld({
      templates: [
        tpl('fx.H', [spec('test.mover', { dz: -1 }), spec('heightDie', { targetHeight: 2, targetHeightIncludesStructures: true }), spec('death.destroy')]),
        { ...unit({ id: 'fx.Tower', hp: 100, geometry: { shape: 'cylinder', majorRadius: 10, minorRadius: 10, height: 30 }, armor: null, weapon: null, driver: false }), kinds: ['structure'] },
      ],
      extraFactories: [mover],
    });
    w.spawn('fx.Tower', 2, 100, 100);
    const o = w.world.create('fx.H', 1, { x: 100, y: 100, z: 40 }, 0);
    const evs = collect(w, 40);
    expect(at(evs, 'objectDied', o.id)).toBe(11); // dies once z < 30 (the tower's top), not once z < 2
  });

  it('an expiry with expiryIsLoss false is not the owner\'s loss (FI-7 Hardline wall); the default counts it as a loss', () => {
    const w = makeCombatWorld({ templates: [tpl('fx.W', [spec('lifetime', { minLifetimeMs: 1000, maxLifetimeMs: 1000, expiryIsLoss: false })]), tpl('fx.C', [spec('lifetime', { minLifetimeMs: 1000, maxLifetimeMs: 1000 })])] });
    const before = w.world.players[1]?.losses ?? 0;
    const wall = w.spawn('fx.W', 1, 0, 0);
    expect(at(collect(w, 40), 'objectDied', wall.id), 'the wall still dies at its time').toBe(30);
    expect(w.world.players[1]?.losses, 'a timed-out wall is no loss').toBe(before);
    w.spawn('fx.C', 1, 0, 0);
    collect(w, 40);
    expect(w.world.players[1]?.losses, 'a counted expiry is a loss, as before').toBe(before + 1);
  });
});
