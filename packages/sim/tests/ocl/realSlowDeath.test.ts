// The M4 slow death on the real ruleset now makes what its creation lists name (skipped without a pack, see fixtures/realC.ts).
// EA data: a Crusader's slow death creates the hulk `DeadCrusaderHulk` (a dead tank: no collision, an inactive body, a 1.5 second
// lifetime); the Overlord's creates `ChinaTankOverlordDeadHull` and `ChinaTankOverlordBarrelDebris`.
import { describe, expect, it } from 'vitest';
import type { SimEvent, SimObject } from '../../src';
import { haveRealRules, realWorld } from '../fixtures/realC';

describe.skipIf(!haveRealRules)('slow death on the real ruleset (GEN-C-D5)', () => {
  it('a Crusader leaves a hulk, reports its lists, and the hulk is no target for the enemy', () => {
    const { world, make } = realWorld(2);
    const tank = make('zh.AmericaTankCrusader', 1, 400, 400);
    const foe = make('zh.AmericaTankCrusader', 2, 480, 400);
    const before = new Set(world.objects().map((o) => o.id));
    world.enqueue({ type: 'debug.kill', player: 1, objects: [tank.id] });
    const requested: string[] = [];
    let hulk: SimObject | undefined;
    for (let t = 0; t < 120; t++) {
      for (const e of world.step().events as SimEvent[]) if (e.type === 'oclRequested' && e.source === tank.id) requested.push(e.ocl);
      hulk ??= world.objects().find((o) => !before.has(o.id) && o.template.id === 'zh.DeadCrusaderHulk');
    }
    expect(requested.length).toBeGreaterThanOrEqual(1);
    expect(hulk).toBeDefined();
    expect((hulk as SimObject).owner).toBe(1); // the dead tank's player
    // the enemy tank has a gun and the hulk is in range, but a body with no health cannot be damaged, so it is not a target
    expect(foe.slots.weapons?.chooseFor({ kind: 'object', id: (hulk as SimObject).id })).toBeNull();
  });

  it('an Overlord leaves its hull and a barrel', () => {
    const { world, make } = realWorld(2);
    const ov = make('zh.ChinaTankOverlord', 2, 400, 400);
    world.enqueue({ type: 'debug.kill', player: 1, objects: [ov.id] });
    const made = new Set<string>();
    for (let t = 0; t < 400; t++) for (const e of world.step().events as SimEvent[]) if (e.type === 'objectCreated') made.add(e.template);
    // lifetimes may have removed them again by now, so look at what was ever created
    expect(made.has('zh.ChinaTankOverlordDeadHull')).toBe(true);
    expect(made.has('zh.ChinaTankOverlordBarrelDebris')).toBe(true);
  });
});
