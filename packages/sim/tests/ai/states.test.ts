// AI states (plan 6.3, WP-A acceptance criterion 4): every state's rule has a test that fails when the rule is removed.
// They run the real WP-A AI against the contract stand-ins in fixtures/aiFakes.ts (real B and C code comes at integration).
import { describe, expect, it } from 'vitest';
import type { Command, ComponentFactory, Locomotion, LocomotionGoal, LocomotionState, SimEvent, SimObject } from '../../src';
import { hasCondition } from '../../src';
import { MINI_PLAYERS, miniSim, rulesetWithTurrets } from '../fixtures/miniSim';
import { miniStubRuleset as miniRuleset } from '../fixtures/mini';

const P1 = 1;
const P2 = 2;

function ai(o: SimObject) {
  return o.slots.ai as NonNullable<SimObject['slots']['ai']>;
}

function fired(events: readonly SimEvent[]): number {
  return events.filter((e) => e.type === 'weaponFired').length;
}

/** Steps `n` ticks and returns every event. */
function stepAll(sim: ReturnType<typeof miniSim>, n: number): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < n; i++) out.push(...sim.world.step().events);
  return out;
}

function command(sim: ReturnType<typeof miniSim>, c: Command): void {
  sim.world.enqueue(c);
}

/** A locomotion stand-in that reports a fixed state and records the goals it is given. */
function stubLocomotion(state: LocomotionState, goals: LocomotionGoal[]): ComponentFactory {
  return {
    type: 'physics',
    phase: 'physics',
    status: 'partial',
    create(obj) {
      const loco: Locomotion = {
        setGoal: (g) => void goals.push({ ...g }),
        clearGoal: () => {},
        state: () => state,
        faceTowards: () => {},
        path: () => [],
      };
      obj.slots.locomotion = loco;
      return { type: 'physics', key: 'stub', writeHash: () => {} };
    },
  };
}

describe('idle (mood check)', () => {
  it('acquires an enemy inside weapon range at the first mood check (tick 30 = ForceIdle), not before', () => {
    const sim = miniSim();
    const tank = sim.spawn('fx.Crusader', P1, 300, 300);
    sim.spawn('fx.Dummy', P2, 400, 300);
    stepAll(sim, 29);
    expect(ai(tank).stateName()).toBe('idle');
    stepAll(sim, 1);
    expect(ai(tank).stateName()).toBe('attackObject');
  });

  it('does not acquire an enemy outside weapon range, and never pursues one', () => {
    const sim = miniSim();
    const tank = sim.spawn('fx.Crusader', P1, 300, 300);
    sim.spawn('fx.Dummy', P2, 600, 300); // 300 centre to centre, about 254 boundary to boundary: out of range 150
    const events = stepAll(sim, 400);
    expect(fired(events)).toBe(0);
    expect(tank.pos.x).toBe(300);
    expect(ai(tank).stateName()).toBe('idle');
  });

  it('an idle-acquired target that walks out of range is not chased (human idle units hold position)', () => {
    const sim = miniSim();
    const tank = sim.spawn('fx.Crusader', P1, 300, 300);
    const runner = sim.spawn('fx.Runner', P2, 440, 300);
    stepAll(sim, 30);
    expect(ai(tank).stateName()).toBe('attackObject'); // acquired
    command(sim, { type: 'move', player: P2, objects: [runner.id], to: { x: 1100, y: 300 } });
    stepAll(sim, 150);
    expect(tank.pos.x).toBe(300);
    expect(ai(tank).stateName()).toBe('idle');
  });

  it('autoAcquire false in the config disables it', () => {
    const base = miniRuleset();
    const ruleset = {
      ...base,
      objects: base.objects.map((o) =>
        o.id === 'fx.Crusader'
          ? { ...o, components: (o.components ?? []).map((c) => (c.type === 'ai.basic' ? { ...c, config: { autoAcquire: { whenIdle: false } } } : c)) }
          : o,
      ),
    };
    const sim = miniSim({ ruleset });
    const tank = sim.spawn('fx.Crusader', P1, 300, 300);
    sim.spawn('fx.Dummy', P2, 400, 300);
    expect(fired(stepAll(sim, 300))).toBe(0);
    expect(ai(tank).stateName()).toBe('idle');
  });

  it.each([
    [60, 60, 120], // default rate 60 ticks: the second check falls in [60, 120] (rate +- half, first one randomised)
    [180, 120, 240], // moodCheckRateMs 6000 -> 180 ticks: [120, 240]
  ])('the check cadence follows MoodAttackCheckRate (%i ticks): a target appearing after the first check is found in [%i, %i]', (rate, lo, hi) => {
    const base = miniRuleset();
    const ruleset = {
      ...base,
      objects: base.objects.map((o) =>
        o.id === 'fx.Crusader'
          ? { ...o, components: (o.components ?? []).map((c) => (c.type === 'ai.basic' ? { ...c, config: { moodCheckRateMs: (rate / 3) * 100 } } : c)) }
          : o,
      ),
    };
    const sim = miniSim({ ruleset, seed: 5 });
    const tank = sim.spawn('fx.Crusader', P1, 300, 300);
    stepAll(sim, 31); // first check (tick 30) found nothing
    sim.spawn('fx.Dummy', P2, 400, 300);
    let found = -1;
    for (let t = 32; t <= 400 && found < 0; t++) {
      sim.world.step();
      if (ai(tank).stateName() === 'attackObject') found = t;
    }
    expect(found).toBeGreaterThanOrEqual(lo);
    expect(found).toBeLessThanOrEqual(hi);
  });
});

describe('idle (a structure that cannot reach anything)', () => {
  // The 2050 Relay Pylon carries unit AI so its arc gun can fire in the Defensive mode; outside it the weapon set is empty (range 0). Its mood check used to roll the shared logic RNG,
  // which reshuffled every later roll of the match (the Argent AI lost four-AI openings it won before the pylon had AI).
  const base = miniRuleset();
  const gun = base.weapons!.find((w) => w.id === 'fx.CrusaderGun')!;
  const withPylon = {
    ...base,
    weapons: [...base.weapons!, { ...gun, id: 'fx.NoReach', range: 0 }],
    objects: [
      ...base.objects,
      {
        ...base.objects.find((o) => o.id === 'fx.Crusader')!,
        id: 'fx.Pylon',
        kinds: ['selectable', 'structure', 'canAttack'],
        weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fx.NoReach' }] }],
        locomotorSets: [],
        components: [
          { key: 'body', type: 'body.active', config: { maxHealth: 400, initialHealth: 400 } },
          { key: 'weapons', type: 'fixture.weapons', config: {} },
          { key: 'ai', type: 'ai.basic', config: { autoAcquire: { whenIdle: true } } },
          { key: 'die', type: 'death.destroy', config: {} },
        ],
      },
    ],
  };
  const nextRoll = (withIt: boolean): number => {
    const sim = miniSim({ ruleset: withPylon, seed: 7 });
    if (withIt) sim.spawn('fx.Pylon', P1, 300, 300);
    stepAll(sim, 200);
    return sim.world.rng.int(0, 1_000_000_000);
  };

  it('does not draw from the logic RNG: the next roll is the same with or without it', () => {
    expect(nextRoll(true)).toBe(nextRoll(false));
  });

  it('control: an armed unit does roll at its first mood check, so the comparison above can tell', () => {
    const sim = miniSim({ ruleset: miniRuleset(), seed: 7 });
    const before = (() => {
      const s = miniSim({ ruleset: miniRuleset(), seed: 7 });
      stepAll(s, 200);
      return s.world.rng.int(0, 1_000_000_000);
    })();
    sim.spawn('fx.Crusader', P1, 300, 300);
    stepAll(sim, 200);
    expect(sim.world.rng.int(0, 1_000_000_000)).not.toBe(before);
  });
});

describe('moveTo', () => {
  it('drives the unit to the point, sets and clears `moving`, then returns to idle', () => {
    const sim = miniSim();
    const tank = sim.spawn('fx.Crusader', P1, 100, 100);
    command(sim, { type: 'move', player: P1, objects: [tank.id], to: { x: 500, y: 100 } });
    stepAll(sim, 20);
    expect(ai(tank).stateName()).toBe('moveTo');
    expect(ai(tank).goal()).toEqual({ kind: 'move', to: { x: 500, y: 100 } });
    expect(hasCondition(tank.conditions, 'moving')).toBe(true);
    stepAll(sim, 260); // 400 units at 2 per tick is 200 ticks
    expect(Math.abs(tank.pos.x - 500)).toBeLessThanOrEqual(1);
    expect(ai(tank).stateName()).toBe('idle');
    expect(ai(tank).goal()).toEqual({ kind: 'idle' });
    expect(hasCondition(tank.conditions, 'moving')).toBe(false);
  });

  it('uses a path request on the ground, a direct line in the air', () => {
    const groundGoals: LocomotionGoal[] = [];
    const air: LocomotionGoal[] = [];
    const g = miniSim({ extraFactories: [stubLocomotion('moving', groundGoals)] });
    const a = miniSim({ extraFactories: [stubLocomotion('moving', air)] });
    const tank = g.spawn('fx.Crusader', P1, 100, 100);
    const heli = a.spawn('fx.Comanche', P1, 100, 100);
    command(g, { type: 'move', player: P1, objects: [tank.id], to: { x: 500, y: 100 } });
    command(a, { type: 'move', player: P1, objects: [heli.id], to: { x: 500, y: 100 } });
    g.world.step();
    a.world.step();
    expect(groundGoals.map((x) => x.mode)).toEqual(['path']);
    expect(air.map((x) => x.mode)).toContain('direct');
    expect(air.every((x) => x.mode === 'direct')).toBe(true);
  });

  it('re-issues the goal (a fresh path request) after being blocked for more than 30 ticks', () => {
    const goals: LocomotionGoal[] = [];
    const sim = miniSim({ extraFactories: [stubLocomotion('blocked', goals)] });
    const tank = sim.spawn('fx.Crusader', P1, 100, 100);
    command(sim, { type: 'move', player: P1, objects: [tank.id], to: { x: 500, y: 100 } });
    stepAll(sim, 25);
    expect(goals).toHaveLength(1);
    stepAll(sim, 15);
    expect(goals.length).toBeGreaterThanOrEqual(2);
    expect(ai(tank).stateName()).toBe('moveTo'); // blocked is not the end of a move
  });

  it('ends the move when the goal is unreachable', () => {
    const sim = miniSim({ extraFactories: [stubLocomotion('unreachable', [])] });
    const tank = sim.spawn('fx.Crusader', P1, 100, 100);
    command(sim, { type: 'move', player: P1, objects: [tank.id], to: { x: 500, y: 100 } });
    stepAll(sim, 3);
    expect(ai(tank).stateName()).toBe('idle');
  });

  it('a unit that cannot move stays idle when ordered to', () => {
    const base = miniRuleset();
    const ruleset = { ...base, objects: base.objects.map((o) => (o.id === 'fx.Crusader' ? { ...o, components: (o.components ?? []).filter((c) => c.type !== 'physics') } : o)) };
    const sim = miniSim({ ruleset });
    const tank = sim.spawn('fx.Crusader', P1, 100, 100);
    command(sim, { type: 'move', player: P1, objects: [tank.id], to: { x: 500, y: 100 } });
    stepAll(sim, 3);
    expect(ai(tank).stateName()).toBe('idle');
  });
});

describe('attackObject (approach, aim, fire)', () => {
  it('approaches a target out of range, kills it with ceil(HP / damage) shots, then returns to idle', () => {
    const sim = miniSim();
    const tank = sim.spawn('fx.Crusader', P1, 100, 400);
    const dummy = sim.spawn('fx.Dummy', P2, 500, 400);
    command(sim, { type: 'attackObject', player: P1, objects: [tank.id], target: dummy.id });
    const events = stepAll(sim, 700);
    expect(sim.world.get(dummy.id)).toBeUndefined(); // 500 HP at 60 per shot
    expect(fired(events)).toBe(9);
    expect(tank.pos.x).toBeGreaterThan(100); // it moved up
    expect(tank.pos.x).toBeLessThan(500 - 28 - 18); // and stopped at weapon range, not on top of the target
    expect(ai(tank).stateName()).toBe('idle');
  });

  it('fires only once the body is turned toward the target (180 deg/s: about 30 ticks for a half turn)', () => {
    const sim = miniSim();
    const tank = sim.spawn('fx.Crusader', P1, 100, 400, Math.PI);
    const dummy = sim.spawn('fx.Dummy', P2, 200, 400);
    command(sim, { type: 'attackObject', player: P1, objects: [tank.id], target: dummy.id });
    let first = -1;
    for (let t = 1; t <= 80 && first < 0; t++) if (fired(sim.world.step().events) > 0) first = t;
    expect(first).toBeGreaterThanOrEqual(29);
    expect(first).toBeLessThanOrEqual(34);
  });

  it('with a turret the turret aims and the body does not turn', () => {
    const sim = miniSim({ ruleset: rulesetWithTurrets(), turrets: true });
    const tank = sim.spawn('fx.Crusader', P1, 100, 400, Math.PI);
    const dummy = sim.spawn('fx.Dummy', P2, 200, 400);
    command(sim, { type: 'attackObject', player: P1, objects: [tank.id], target: dummy.id });
    let first = -1;
    for (let t = 1; t <= 80 && first < 0; t++) if (fired(sim.world.step().events) > 0) first = t;
    expect(first).toBeGreaterThan(0);
    expect(tank.yaw).toBe(Math.PI);
    expect(Math.abs(tank.slots.turrets!.yaw[0])).toBeGreaterThan(3); // turned about pi relative to the hull
  });

  it('an explicit attack pursues a moving target', () => {
    const sim = miniSim();
    const tank = sim.spawn('fx.Crusader', P1, 300, 300);
    const runner = sim.spawn('fx.Runner', P2, 440, 300);
    command(sim, { type: 'attackObject', player: P1, objects: [tank.id], target: runner.id });
    command(sim, { type: 'move', player: P2, objects: [runner.id], to: { x: 1100, y: 300 } });
    stepAll(sim, 150);
    expect(tank.pos.x).toBeGreaterThan(450); // 150 ticks at 2 per tick, chasing a 3-per-tick runner
    expect(ai(tank).stateName()).toBe('attackObject');
  });

  it('gives up at once on a target its weapons cannot hit (air target, ground-only gun)', () => {
    const sim = miniSim();
    const tank = sim.spawn('fx.Crusader', P1, 300, 300);
    const heli = sim.spawn('fx.Comanche', P2, 350, 300);
    command(sim, { type: 'attackObject', player: P1, objects: [tank.id], target: heli.id });
    const events = stepAll(sim, 5);
    expect(fired(events)).toBe(0);
    expect(ai(tank).stateName()).toBe('idle');
  });

  it('ends when the target is gone', () => {
    const sim = miniSim();
    const tank = sim.spawn('fx.Crusader', P1, 300, 300);
    const dummy = sim.spawn('fx.Dummy', P2, 400, 300);
    command(sim, { type: 'attackObject', player: P1, objects: [tank.id], target: dummy.id });
    stepAll(sim, 5);
    expect(ai(tank).stateName()).toBe('attackObject');
    command(sim, { type: 'debug.kill', player: P1, objects: [dummy.id] });
    stepAll(sim, 3);
    expect(ai(tank).stateName()).toBe('idle');
  });
});

describe('attackPosition (force fire at the ground)', () => {
  it('moves into range of the point, fires at it, and keeps going until told to stop', () => {
    const sim = miniSim();
    const tank = sim.spawn('fx.Crusader', P1, 100, 100);
    command(sim, { type: 'attackPosition', player: P1, objects: [tank.id], to: { x: 600, y: 100 } });
    const events = stepAll(sim, 400);
    const shots = events.filter((e): e is Extract<SimEvent, { type: 'weaponFired' }> => e.type === 'weaponFired');
    expect(shots.length).toBeGreaterThanOrEqual(3);
    expect(shots.every((s) => s.target.kind === 'position')).toBe(true);
    expect(tank.pos.x).toBeGreaterThan(300);
    expect(ai(tank).stateName()).toBe('attackPosition');
    command(sim, { type: 'stop', player: P1, objects: [tank.id] });
    stepAll(sim, 2);
    expect(ai(tank).stateName()).toBe('idle');
  });
});

describe('attackMove', () => {
  it('stops to kill an enemy in weapon range, then resumes and arrives', () => {
    const sim = miniSim();
    const tank = sim.spawn('fx.Crusader', P1, 100, 400);
    const dummy = sim.spawn('fx.Dummy', P2, 400, 400);
    command(sim, { type: 'attackMove', player: P1, objects: [tank.id], to: { x: 800, y: 400 } });
    let stoppedAt = -1;
    let firedBeforeDeath = 0;
    for (let t = 1; t <= 900; t++) {
      const events = sim.world.step().events;
      firedBeforeDeath += fired(events);
      if (sim.world.get(dummy.id) !== undefined && firedBeforeDeath > 0 && stoppedAt < 0) stoppedAt = tank.pos.x;
      if (ai(tank).stateName() === 'idle' && t > 5) break;
    }
    expect(sim.world.get(dummy.id)).toBeUndefined();
    expect(stoppedAt).toBeGreaterThan(100);
    expect(stoppedAt).toBeLessThan(400 - 28 - 18); // it stopped at range instead of driving into the target
    expect(Math.abs(tank.pos.x - 800)).toBeLessThanOrEqual(1);
    expect(ai(tank).stateName()).toBe('idle');
  });

  it('does not deviate for an enemy out of weapon range', () => {
    const sim = miniSim();
    const tank = sim.spawn('fx.Crusader', P1, 100, 400);
    sim.spawn('fx.Dummy', P2, 500, 640); // 240 off the line: out of the 150 range
    command(sim, { type: 'attackMove', player: P1, objects: [tank.id], to: { x: 800, y: 400 } });
    const events = stepAll(sim, 400);
    expect(fired(events)).toBe(0);
    expect(Math.abs(tank.pos.x - 800)).toBeLessThanOrEqual(1);
    expect(tank.pos.y).toBe(400);
  });
});

describe('guard', () => {
  it('guards an object: follows it when it moves more than two cells and ends up beside it', () => {
    const sim = miniSim();
    const guardee = sim.spawn('fx.Crusader', P1, 300, 300);
    const guard = sim.spawn('fx.Crusader', P1, 260, 300);
    command(sim, { type: 'guardObject', player: P1, objects: [guard.id], target: guardee.id });
    command(sim, { type: 'move', player: P1, objects: [guardee.id], to: { x: 600, y: 500 } });
    stepAll(sim, 500);
    const d = Math.hypot(guard.pos.x - guardee.pos.x, guard.pos.y - guardee.pos.y);
    expect(guardee.pos.x).toBeCloseTo(600, 0);
    expect(d).toBeLessThan(40);
    expect(ai(guard).goal()).toEqual({ kind: 'guardObject', target: guardee.id });
  });

  it('engages an enemy inside the inner range (vision 150 x 1.8 = 270) and ignores one outside it', () => {
    const near = miniSim();
    const g1 = near.spawn('fx.Crusader', P1, 400, 400);
    near.spawn('fx.Dummy', P2, 400 + 250, 400);
    command(near, { type: 'guardPosition', player: P1, objects: [g1.id], at: { x: 400, y: 400 } });
    expect(fired(stepAll(near, 300))).toBeGreaterThan(0);

    const far = miniSim();
    const g2 = far.spawn('fx.Crusader', P1, 400, 400);
    far.spawn('fx.Dummy', P2, 400 + 300, 400); // 300 > 270
    command(far, { type: 'guardPosition', player: P1, objects: [g2.id], at: { x: 400, y: 400 } });
    expect(fired(stepAll(far, 300))).toBe(0);
    expect(g2.pos.x).toBe(400);
  });
});

describe('stop', () => {
  it('cancels a move at once: the unit stops where it is', () => {
    const sim = miniSim();
    const tank = sim.spawn('fx.Crusader', P1, 100, 100);
    command(sim, { type: 'move', player: P1, objects: [tank.id], to: { x: 900, y: 100 } });
    stepAll(sim, 30);
    command(sim, { type: 'stop', player: P1, objects: [tank.id] });
    stepAll(sim, 2);
    const x = tank.pos.x;
    stepAll(sim, 30);
    expect(tank.pos.x).toBe(x);
    expect(ai(tank).stateName()).toBe('idle');
    expect(ai(tank).goal()).toEqual({ kind: 'idle' });
  });

  it('cancels an attack: no further shots at the target', () => {
    const sim = miniSim();
    const tank = sim.spawn('fx.Crusader', P1, 300, 300);
    const runner = sim.spawn('fx.Runner', P2, 400, 300);
    command(sim, { type: 'attackObject', player: P1, objects: [tank.id], target: runner.id });
    expect(fired(stepAll(sim, 80))).toBeGreaterThan(0);
    command(sim, { type: 'stop', player: P1, objects: [tank.id] });
    stepAll(sim, 2);
    expect(ai(tank).stateName()).toBe('idle');
    // Idle auto-acquire may shoot again later, but not before the force-idle delay (30 ticks) has passed.
    expect(fired(stepAll(sim, 20))).toBe(0);
  });
});

describe('moveOutOfTheWay', () => {
  it('an idle unit steps two cells directly away from the blocker, then is idle again', () => {
    const sim = miniSim();
    const tank = sim.spawn('fx.Crusader', P1, 300, 300);
    ai(tank).moveOutOfTheWay({ x: 280, y: 300 }); // blocker to the west: step east
    stepAll(sim, 40);
    expect(tank.pos.x).toBeCloseTo(320, 0);
    expect(tank.pos.y).toBeCloseTo(300, 0);
    expect(ai(tank).stateName()).toBe('idle');
  });

  it('a unit stepping aside is still idle: EA lays the move over its idle state as a TEMPORARY state, and `isIdle` reads the state underneath (AIStates.cpp:927, AIUpdate.cpp isIdle)', () => {
    const sim = miniSim();
    const tank = sim.spawn('fx.Crusader', P1, 300, 300);
    ai(tank).moveOutOfTheWay({ x: 280, y: 300 });
    stepAll(sim, 3);
    expect(ai(tank).stateName()).toBe('moveOutOfTheWay');
    expect(ai(tank).isIdle()).toBe(true);
    stepAll(sim, 40);
    expect(ai(tank).isIdle()).toBe(true);
  });

  it('is ignored by a unit that is not idle', () => {
    const sim = miniSim();
    const tank = sim.spawn('fx.Crusader', P1, 300, 300);
    command(sim, { type: 'move', player: P1, objects: [tank.id], to: { x: 700, y: 300 } });
    stepAll(sim, 2);
    ai(tank).moveOutOfTheWay({ x: 280, y: 300 });
    expect(ai(tank).stateName()).toBe('moveTo');
  });
});

describe('dead', () => {
  it('a dying unit stops acting and ignores new orders', () => {
    const sim = miniSim();
    const tank = sim.spawn('fx.Crusader', P1, 300, 300);
    sim.spawn('fx.Dummy', P2, 400, 300);
    stepAll(sim, 40);
    expect(ai(tank).stateName()).toBe('attackObject');
    sim.world.kill(tank.id, { damage: { source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: 0, weapon: null }, killer: null });
    expect(ai(tank).stateName()).toBe('dead');
    ai(tank).moveTo({ x: 900, y: 900 });
    expect(ai(tank).stateName()).toBe('dead');
  });
});

describe('ai.transport and the AiSlot surface', () => {
  it('ai.transport behaves as basic AI (the Overlord acquires a target and fights)', () => {
    const sim = miniSim();
    const overlord = sim.spawn('fx.Overlord', P1, 300, 300);
    expect(overlord.components.some((c) => c.type === 'ai.transport')).toBe(true);
    sim.spawn('fx.Dummy', P2, 400, 300);
    expect(fired(stepAll(sim, 120))).toBeGreaterThan(0);
  });

  it('goal() reports each commanded goal', () => {
    const sim = miniSim();
    const a = sim.spawn('fx.Crusader', P1, 300, 300);
    const b = sim.spawn('fx.Dummy', P2, 700, 700);
    ai(a).moveTo({ x: 10, y: 20 });
    expect(ai(a).goal()).toEqual({ kind: 'move', to: { x: 10, y: 20 } });
    ai(a).attackMove({ x: 11, y: 21 });
    expect(ai(a).goal()).toEqual({ kind: 'attackMove', to: { x: 11, y: 21 } });
    ai(a).attackObject(b.id);
    expect(ai(a).goal()).toEqual({ kind: 'attackObject', target: b.id });
    ai(a).attackPosition({ x: 12, y: 22 });
    expect(ai(a).goal()).toEqual({ kind: 'attackPosition', to: { x: 12, y: 22 } });
    ai(a).guardPosition({ x: 13, y: 23 });
    expect(ai(a).goal()).toEqual({ kind: 'guardPosition', at: { x: 13, y: 23 } });
    ai(a).stop();
    expect(ai(a).goal()).toEqual({ kind: 'idle' });
  });

  it('the AI state is part of the world hash (guard point alone changes it)', () => {
    const mk = (x: number) => {
      const sim = miniSim();
      const t = sim.spawn('fx.Crusader', P1, 300, 300);
      ai(t).guardPosition({ x, y: 300 });
      return sim.world.hash();
    };
    expect(mk(300)).toBe(mk(300));
    expect(mk(301)).not.toBe(mk(300));
  });
});

describe('helicopter mode (ai.jet)', () => {
  it('starts in the air layer and holds a hover goal at its own position while idle', () => {
    const goals: LocomotionGoal[] = [];
    const sim = miniSim({ extraFactories: [stubLocomotion('arrived', goals)] });
    const heli = sim.spawn('fx.Comanche', P1, 300, 300);
    expect(heli.layer).toBe('air');
    sim.world.step();
    const hover = goals.find((g) => g.pos.x === 300 && g.pos.y === 300);
    expect(hover?.mode).toBe('direct');
  });

  it('attacks while hovering: it stops moving in range and keeps a hover goal at its own position', () => {
    const goals: LocomotionGoal[] = [];
    const sim = miniSim({ extraFactories: [stubLocomotion('arrived', goals)] });
    const heli = sim.spawn('fx.Comanche', P1, 300, 300);
    sim.spawn('fx.Dummy', P2, 380, 300);
    stepAll(sim, 50);
    expect(ai(heli).stateName()).toBe('attackObject');
    const last = goals[goals.length - 1] as LocomotionGoal;
    expect(last.mode).toBe('direct');
    expect({ x: last.pos.x, y: last.pos.y }).toEqual({ x: heli.pos.x, y: heli.pos.y });
  });
});

describe('players', () => {
  it('uses the world relationship: it never acquires allies or neutrals', () => {
    const sim = miniSim({ players: [...MINI_PLAYERS, { index: 3, faction: 'fx.C', color: 3 }] });
    const tank = sim.spawn('fx.Crusader', P1, 300, 300);
    sim.spawn('fx.Dummy', 3, 400, 300); // neutral to player 1
    expect(fired(stepAll(sim, 200))).toBe(0);
    expect(ai(tank).stateName()).toBe('idle');
  });
});
