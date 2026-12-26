// The AI behaviour hook (Milestone 5 phase 0; plan 5.3; docs/components/ai-states.md "behaviours"): named top-level
// states other packages own, hosted by the M4 machine, with the order source recorded.
import { describe, expect, it } from 'vitest';
import type { AiBehaviour, HashWriter, SimObject } from '../../src';
import { miniSim } from '../fixtures/miniSim';

const P1 = 1;
const ai = (o: SimObject) => o.slots.ai as NonNullable<SimObject['slots']['ai']>;
const SUCCESS = -2;
const CONTINUE = -1;

/** A behaviour that logs its life cycle and succeeds after `ticks` updates. */
function recording(name: string, log: string[], ticks: number): AiBehaviour {
  let n = 0;
  return {
    name,
    onEnter: () => (log.push(`${name}:enter`), CONTINUE),
    update: () => (log.push(`${name}:update`), ++n >= ticks ? SUCCESS : CONTINUE),
    onExit: () => void log.push(`${name}:exit`),
    writeHash: (h: HashWriter) => h.u32(n),
  };
}

describe('AiSlot.run', () => {
  it('runs a behaviour as the current state: enter, updates, then SUCCESS returns to idle through exit', () => {
    const sim = miniSim();
    const tank = sim.spawn('fx.Crusader', P1, 300, 300);
    const log: string[] = [];
    ai(tank).run(recording('work', log, 3), 'player');
    expect(ai(tank).stateName()).toBe('behaviour.work');
    expect(ai(tank).isIdle()).toBe(false);
    sim.run(5);
    expect(log).toEqual(['work:enter', 'work:update', 'work:update', 'work:update', 'work:exit']);
    expect(ai(tank).stateName()).toBe('idle');
    expect(ai(tank).isIdle()).toBe(true);
  });

  it('replacing a behaviour exits the old one first; an ordinary order replaces it too', () => {
    const sim = miniSim();
    const tank = sim.spawn('fx.Crusader', P1, 300, 300);
    const log: string[] = [];
    ai(tank).run(recording('a', log, 100), 'player');
    ai(tank).run(recording('b', log, 100), 'player');
    ai(tank).stop();
    expect(log).toEqual(['a:enter', 'a:exit', 'b:enter', 'b:exit']);
    expect(ai(tank).stateName()).toBe('idle');
  });

  it('records who gave the order: a player command, or the AI (a fresh object and moveOutOfTheWay)', () => {
    const sim = miniSim();
    const tank = sim.spawn('fx.Crusader', P1, 300, 300);
    expect(ai(tank).lastCommandSource()).toBe('ai');
    ai(tank).run(recording('x', [], 100), 'player');
    expect(ai(tank).lastCommandSource()).toBe('player');
    ai(tank).run(recording('y', [], 100), 'ai');
    expect(ai(tank).lastCommandSource()).toBe('ai');
    ai(tank).moveTo({ x: 400, y: 300 });
    expect(ai(tank).lastCommandSource()).toBe('player');
    ai(tank).stop();
    ai(tank).moveOutOfTheWay({ x: 300, y: 300 });
    expect(ai(tank).lastCommandSource()).toBe('ai');
  });

  it('the running behaviour and the source are part of the state hash', () => {
    const a = miniSim();
    const b = miniSim();
    const ta = a.spawn('fx.Crusader', P1, 300, 300);
    b.spawn('fx.Crusader', P1, 300, 300);
    expect(a.world.hash()).toBe(b.world.hash());
    ai(ta).run(recording('x', [], 100), 'player');
    expect(a.world.hash()).not.toBe(b.world.hash());
  });
});

describe('AiSlot.followPath (aiFollowExitProductionPath)', () => {
  it('moves through the points in order and then idles', () => {
    const sim = miniSim();
    const tank = sim.spawn('fx.Crusader', P1, 300, 300);
    ai(tank).followPath([{ x: 330, y: 300 }, { x: 330, y: 340 }, { x: 300, y: 340 }], 'ai');
    expect(ai(tank).stateName()).toBe('behaviour.followPath');
    const visited: string[] = [];
    for (let i = 0; i < 600 && !ai(tank).isIdle(); i++) {
      sim.run(1);
      for (const [name, x, y] of [['a', 330, 300], ['b', 330, 340], ['c', 300, 340]] as const) {
        if (Math.hypot(tank.pos.x - x, tank.pos.y - y) < 3 && !visited.includes(name)) visited.push(name);
      }
    }
    expect(visited).toEqual(['a', 'b', 'c']);
    expect(ai(tank).isIdle()).toBe(true);
    expect(Math.hypot(tank.pos.x - 300, tank.pos.y - 340)).toBeLessThan(3);
  });

  it('an empty path succeeds at once', () => {
    const sim = miniSim();
    const tank = sim.spawn('fx.Crusader', P1, 300, 300);
    ai(tank).followPath([], 'player');
    expect(ai(tank).isIdle()).toBe(true);
  });
});

describe('AiSlot.dock and AiSlot.enter run the behaviour another package registered', () => {
  it('builds it with the object, the world and { target }, and runs it with the given source', () => {
    const sim = miniSim();
    const truck = sim.spawn('fx.Crusader', P1, 300, 300);
    const dockTarget = sim.spawn('fx.Dummy', P1, 400, 300);
    const seen: unknown[] = [];
    sim.world.registerAiBehaviour('dock', (obj, world, arg) => {
      seen.push([obj.id, world === sim.world, arg]);
      return recording('dock', [], 100);
    });
    ai(truck).dock(dockTarget.id, 'player');
    expect(seen).toEqual([[truck.id, true, { target: dockTarget.id }]]);
    expect(ai(truck).stateName()).toBe('behaviour.dock');
    expect(ai(truck).lastCommandSource()).toBe('player');
  });

  it('does nothing when no behaviour of that kind is registered', () => {
    const sim = miniSim();
    const a = sim.spawn('fx.Crusader', P1, 300, 300);
    const b = sim.spawn('fx.Dummy', P1, 400, 300);
    ai(a).enter(b.id, 'player');
    ai(a).dock(b.id, 'ai');
    expect(ai(a).stateName()).toBe('idle');
    expect(sim.world.aiBehaviour('enter')).toBeUndefined();
  });

  it('a later registration replaces an earlier one', () => {
    const sim = miniSim();
    const log: string[] = [];
    sim.world.registerAiBehaviour('enter', () => recording('first', log, 1));
    sim.world.registerAiBehaviour('enter', () => recording('second', log, 1));
    const a = sim.spawn('fx.Crusader', P1, 300, 300);
    ai(a).enter(1, 'player');
    expect(log).toEqual(['second:enter']);
  });
});
