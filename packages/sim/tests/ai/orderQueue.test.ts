// The 2050 order queue (Shift) and patrol at unit level, on the mini fixture. The behaviour the scenarios under scenarios/u2050/orders prove on the real 2050 rules
// (in order, cleared by a plain order and by stop, saved mid-queue) is not repeated here; these are the guards the scenarios cannot state.
import { describe, expect, it } from 'vitest';
import { AiMachine } from '../../src/ai/machine';
import { ORDER_QUEUE_LIMIT } from '../../src/contracts';
import type { SimObject } from '../../src';
import { inspect } from '../../src/ui/query';
import { miniSim } from '../fixtures/miniSim';

const P1 = 1;
const P2 = 2;
const ai = (o: SimObject) => o.slots.ai as NonNullable<SimObject['slots']['ai']>;

describe('the order queue', () => {
  it('holds at most EA MAX_WAYPOINTS (16) pending orders and drops the one past it', () => {
    expect(ORDER_QUEUE_LIMIT).toBe(16);
    const m = new AiMachine();
    for (let i = 0; i < ORDER_QUEUE_LIMIT + 1; i++) m.enqueue({ kind: 'move', to: { x: i, y: 0 } });
    expect(m.queued).toHaveLength(ORDER_QUEUE_LIMIT);
    expect(m.queued[ORDER_QUEUE_LIMIT - 1]).toEqual({ kind: 'move', to: { x: ORDER_QUEUE_LIMIT - 1, y: 0 } });
    expect(m.queuePending()).toBe(true);
    m.clearQueue();
    expect(m.queuePending()).toBe(false);
    expect(m.advanceDue).toBe(false);
  });

  it('a patrol through two coincident points, standing on them, keeps looping without recursing', () => {
    const sim = miniSim();
    const t = sim.spawn('fx.Crusader', P1, 600, 400);
    sim.world.enqueue({ type: 'patrol', player: P1, objects: [t.id], points: [{ x: 600, y: 400 }, { x: 600, y: 400 }] });
    // each order ends at once where the unit stands; the advance runs on the next update, so the stack stays flat over many laps
    expect(() => sim.run(200)).not.toThrow();
    expect(ai(t).goal().kind === 'attackMove' || ai(t).goal().kind === 'idle').toBe(true);
    expect(t.pos.x).toBeCloseTo(600, 0);
    expect(t.pos.y).toBeCloseTo(400, 0);
  });

  it('a move then a queued attack-move: the move finishes first, then the unit attack-moves and engages an enemy on the second leg', () => {
    const sim = miniSim();
    const tank = sim.spawn('fx.Crusader', P1, 100, 400);
    const dummy = sim.spawn('fx.Dummy', P2, 500, 400); // on the attack-move leg, 500 from the move's end: out of weapon range until the second leg
    sim.world.enqueue({ type: 'move', player: P1, objects: [tank.id], to: { x: 100, y: 700 } });
    sim.world.enqueue({ type: 'attackMove', player: P1, objects: [tank.id], to: { x: 800, y: 400 }, queue: true });
    let firedOnFirstLeg = 0;
    let reachedMoveEnd = false;
    let attackMoveAfterMove = false;
    let fired = 0;
    for (let t = 1; t <= 1500 && sim.world.get(dummy.id) !== undefined; t++) {
      const shots = sim.world.step().events.filter((e) => e.type === 'weaponFired').length;
      fired += shots;
      if (!reachedMoveEnd && Math.abs(tank.pos.y - 700) <= 2) reachedMoveEnd = true;
      if (reachedMoveEnd && ai(tank).goal().kind === 'attackMove') attackMoveAfterMove = true;
      if (!reachedMoveEnd) firedOnFirstLeg += shots;
    }
    expect(reachedMoveEnd).toBe(true); // the move was not replaced
    expect(firedOnFirstLeg).toBe(0);
    expect(attackMoveAfterMove).toBe(true);
    expect(sim.world.get(dummy.id)).toBeUndefined(); // the second leg engaged and killed it
    expect(fired).toBeGreaterThan(0);
  });

  it('the inspect view reads the queued path and the patrol loop back, and a plain order clears the queued path', () => {
    const sim = miniSim();
    const t = sim.spawn('fx.Crusader', P1, 600, 400);
    sim.world.enqueue({ type: 'move', player: P1, objects: [t.id], to: { x: 700, y: 400 } });
    sim.world.enqueue({ type: 'move', player: P1, objects: [t.id], to: { x: 800, y: 400 }, queue: true });
    sim.run(1);
    expect(inspect(sim.world, t.id)?.queue).toEqual([{ x: 800, y: 400 }]);
    expect(inspect(sim.world, t.id)?.patrol).toBeUndefined();
    // a plain order replaces the order and clears the queue, so the view drops the path
    sim.world.enqueue({ type: 'move', player: P1, objects: [t.id], to: { x: 650, y: 400 } });
    sim.run(1);
    expect(inspect(sim.world, t.id)?.queue).toBeUndefined();
    sim.world.enqueue({ type: 'patrol', player: P1, objects: [t.id], points: [{ x: 300, y: 300 }, { x: 320, y: 300 }] });
    sim.run(1);
    expect(inspect(sim.world, t.id)?.patrol).toEqual([{ x: 300, y: 300 }, { x: 320, y: 300 }]);
  });
});
