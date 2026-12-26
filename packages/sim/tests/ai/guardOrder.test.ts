// solar.io's bug 4: "the guard button doesn't work". EA's guard machine starts at inner -> outer -> return (AIGuard.cpp:182-192): ordered to guard a spot, a unit WALKS there
// and then holds it. Ours started idle, so a unit told to guard a distant point stood still. The modes: without pursuit never leaves the inner range
// (AIGuard.cpp:512), flying-units-only looks for flying enemies only (AIGuard.cpp:284).
import { describe, expect, it } from 'vitest';
import type { Command, SimEvent, SimObject } from '../../src';
import { miniSim } from '../fixtures/miniSim';

const P1 = 1;
const P2 = 2;
const fired = (events: readonly SimEvent[]): number => events.filter((e) => e.type === 'weaponFired').length;
function stepAll(sim: ReturnType<typeof miniSim>, n: number): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < n; i++) out.push(...sim.world.step().events);
  return out;
}
const ai = (o: SimObject) => o.slots.ai as NonNullable<SimObject['slots']['ai']>;

describe('guard order', () => {
  it('a unit ordered to guard a point 300 away walks there, then holds it', () => {
    const sim = miniSim();
    const tank = sim.spawn('fx.Crusader', P1, 200, 400);
    sim.world.enqueue({ type: 'guardPosition', player: P1, objects: [tank.id], at: { x: 500, y: 400 } } as Command);
    stepAll(sim, 400);
    expect(Math.hypot(tank.pos.x - 500, tank.pos.y - 400)).toBeLessThan(25);
    expect(ai(tank).goal()).toEqual({ kind: 'guardPosition', at: { x: 500, y: 400 } });
    expect(ai(tank).stateName()).toBe('guard');
  });

  it('a unit that is already at the point stays', () => {
    const sim = miniSim();
    const tank = sim.spawn('fx.Crusader', P1, 400, 400);
    sim.world.enqueue({ type: 'guardPosition', player: P1, objects: [tank.id], at: { x: 400, y: 400 } } as Command);
    stepAll(sim, 100);
    expect(Math.hypot(tank.pos.x - 400, tank.pos.y - 400)).toBeLessThan(5);
  });

  it('flying units only: a ground enemy in the inner range is left alone, and without that mode it is shot', () => {
    const normal = miniSim();
    const a = normal.spawn('fx.Crusader', P1, 400, 400);
    normal.spawn('fx.Dummy', P2, 400 + 200, 400);
    normal.world.enqueue({ type: 'guardPosition', player: P1, objects: [a.id], at: { x: 400, y: 400 } } as Command);
    expect(fired(stepAll(normal, 300))).toBeGreaterThan(0);

    const flying = miniSim();
    const b = flying.spawn('fx.Crusader', P1, 400, 400);
    flying.spawn('fx.Dummy', P2, 400 + 200, 400);
    flying.world.enqueue({ type: 'guardPosition', player: P1, objects: [b.id], at: { x: 400, y: 400 }, mode: 'flyingUnitsOnly' } as Command);
    expect(fired(stepAll(flying, 300))).toBe(0);
  });

  it('without pursuit: an enemy that backs out of the inner range is not chased into the outer range', () => {
    const run = (mode: 'normal' | 'withoutPursuit') => {
      const sim = miniSim();
      const g = sim.spawn('fx.Crusader', P1, 400, 400);
      const enemy = sim.spawn('fx.Dummy', P2, 400 + 250, 400); // inside the inner range (270)
      sim.world.enqueue({ type: 'guardPosition', player: P1, objects: [g.id], at: { x: 400, y: 400 }, ...(mode === 'normal' ? {} : { mode }) } as Command);
      stepAll(sim, 40);
      enemy.pos.x = 400 + 330; // moved to the outer range (vision 150 x 2.2 = 330): beyond the inner one
      stepAll(sim, 120);
      return g.pos.x;
    };
    expect(run('normal')).toBeGreaterThan(405); // it goes after the target
    expect(run('withoutPursuit')).toBeLessThan(405); // it does not
  });
});
