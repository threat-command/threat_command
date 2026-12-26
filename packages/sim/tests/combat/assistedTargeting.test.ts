// assisted targeting: a battery that fires asks its neighbours to join in. Spec: docs/components/assisted-targeting.md
import { describe, expect, it } from 'vitest';
import type { SimEvent, SimObject } from '../../src';
import { weaponsOf } from '../../src/combat';
import { assistedTargetingOf } from '../../src/combat/assistedTargeting';
import { airWorld } from '../jet/airWorld';
import type { AirWorld } from '../jet/airWorld';

type Fired = Extract<SimEvent, { type: 'weaponFired' }>;
const fired = (events: SimEvent[], by: SimObject): Fired[] => events.filter((e): e is Fired => e.type === 'weaponFired' && e.source === by.id);

/** Player 1 batteries at the given x (y 500) and a tough enemy dummy 200 south of the first. Nobody has an order yet. */
function field(xs: number[]): { w: AirWorld; batteries: SimObject[]; dummy: SimObject } {
  const w = airWorld();
  const batteries = xs.map((x) => w.create('fxb.Battery', 1, x, 500));
  // an enemy that is far enough from every battery to be out of its (idle) acquisition: it is placed inside weapon range but the batteries only see it on an order
  const dummy = w.create('fxb.HeavyDummy', 2, xs[0] as number, 700);
  return { w, batteries, dummy };
}

describe('a battery that fires asks its neighbours', () => {
  it('a neighbour within 200 answers with its assist weapon: the asker fires its primary, the neighbour its secondary, four shots (the assisting clip size)', () => {
    const { w, batteries, dummy } = field([500, 600]);
    const [a, b] = batteries as [SimObject, SimObject];
    w.world.enqueue({ type: 'attackObject', player: 1, objects: [a.id], target: dummy.id });
    const events = w.run(50); // one clip of four, 8 ticks apart
    const fromA = fired(events, a);
    const fromB = fired(events, b);
    expect(fromA.length).toBeGreaterThan(0);
    expect(fromA.every((e) => e.slot === 'primary')).toBe(true);
    expect(fromB.length).toBeGreaterThanOrEqual(4);
    const assist = fromB.filter((e) => e.slot === 'secondary');
    expect(assist).toHaveLength(4);
    expect(assist.every((e) => e.target.kind === 'object' && e.target.id === dummy.id)).toBe(true);
    // the neighbour joined in with the first shot (the request is made as the asker is about to fire)
    expect(assist[0]!.tick).toBeLessThanOrEqual(fromA[0]!.tick + 1);
  });

  it('a battery farther than the request range (200) is not asked', () => {
    const { w, batteries, dummy } = field([500, 600, 760]);
    const [a, , far] = batteries as [SimObject, SimObject, SimObject];
    w.world.enqueue({ type: 'attackObject', player: 1, objects: [a.id], target: dummy.id });
    const events = w.run(120);
    expect(fired(events, far).filter((e) => e.slot === 'secondary')).toHaveLength(0);
  });

  it('only batteries of the same kind and owner are asked', () => {
    const { w, batteries, dummy } = field([500]);
    const a = batteries[0] as SimObject;
    const foreign = w.create('fxb.Battery', 2, 560, 500);
    const other = w.create('fxb.Launcher', 1, 560, 540);
    w.world.enqueue({ type: 'attackObject', player: 1, objects: [a.id], target: dummy.id });
    const events = w.run(120);
    expect(fired(events, foreign).filter((e) => e.slot === 'secondary')).toHaveLength(0);
    expect(fired(events, other)).toHaveLength(0);
  });

  it('a battery whose assist clip is spent (reloading) is not free to help', () => {
    const { w, batteries, dummy } = field([500, 600]);
    const [a, b] = batteries as [SimObject, SimObject];
    expect(assistedTargetingOf(b)!.isFreeToAssist()).toBe(true);
    w.world.enqueue({ type: 'attackObject', player: 1, objects: [a.id], target: dummy.id });
    w.run(40);
    expect(weaponsOf(b)!.status('secondary')).toBe('reloading');
    expect(assistedTargetingOf(b)!.isFreeToAssist()).toBe(false);
  });

  it('the lock is released when the shots are done: the neighbour goes back to choosing its own weapon', () => {
    const { w, batteries, dummy } = field([500, 600]);
    const [a, b] = batteries as [SimObject, SimObject];
    w.world.enqueue({ type: 'attackObject', player: 1, objects: [a.id], target: dummy.id });
    w.run(20);
    expect(weaponsOf(b)!.lockState()).toEqual({ slot: 'secondary', kind: 'temporary' }); // locked on the assist slot while the shots go out
    w.run(40);
    expect(weaponsOf(b)!.lockState()).toBeNull();
  });
});
