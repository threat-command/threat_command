// The Tick's latch hunt and Detonate threshold (aiplayer/doctrine/latch.ts, FI-6c-AI R1, docs/components/latch.md). The AI is the real one (`AiPlayer` of Fray, player 3), driven one tick at a time
// as the controller drives it; the units and powers are the 2050 rules. The first assertion of each test is that the rule chose to act (or, in a control, that the layout would let it), and no order
// the AI gives may be one the sim refuses. Costs: Ram 700, Hauler 500, Razor 325 (the Rattler, 700 since retune 1, ties the Ram).
import { describe, expect, it } from 'vitest';
import type { Command, ControllerCtx, ObjectId, SimEvent, SimObject } from '../../src';
import { createReadonlyView, withDoctrine } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { latchOf } from '../../src/latch';
import { def, scriptedRng, teamDef } from './harness';
import { u2050World } from '../fixtures/u2050';

const ME = 3; // Fray: the AI
const ARGENT = 1;
const KILN = 2;
const DETONATE = 'u2050.Ability_TickLatch';

function game() {
  const w = u2050World(1);
  const view = createReadonlyView(w.world);
  const ai = new AiPlayer(ME, 'normal', withDoctrine(def({ faction: 'u2050.FactionFray', teams: [teamDef('Squad', { units: [{ template: 'u2050.Tick', min: 1, max: 1 }] })] }), ['abilities']));
  const issued: Command[] = [];
  const rng = scriptedRng([99]);
  const ctx = (): ControllerCtx => ({ tick: w.world.tick, world: view, rng, issue: (c) => { issued.push(c); w.world.enqueue(c, 'ai'); }, emit: () => {} });
  ai.ctx = ctx();
  ai.w = view;
  const events: SimEvent[] = [];
  const tick = (n = 1): void => {
    for (let i = 0; i < n; i++) {
      events.push(...w.run(1));
      ai.update(ctx());
    }
  };
  const team = (...units: { id: ObjectId }[]): void => {
    const inst = ai.teams.createInstance(0, true);
    for (const u of units) ai.teams.join(inst, u.id);
  };
  const until = (done: () => boolean, max: number): boolean => {
    for (let i = 0; i < max; i++) {
      if (done()) return true;
      tick(1);
    }
    return done();
  };
  return { ...w, ai, issued, events, tick, team, until, rng };
}

const latchOrder = (c: Command): boolean => c.type === 'enterAndCollide' && c.kind === 'latch';
const detonate = (c: Command): boolean => c.type === 'specialPower' && c.power === DETONATE;
const rejected = (g: ReturnType<typeof game>): SimEvent[] => g.events.filter((e) => e.type === 'commandRejected');
const hostOf = (t: SimObject): number => latchOf(t)?.vehicle ?? 0;
/** The Tick's hold: 15 s at 30 ticks a second. */
const HOLD = 450;

describe('the Tick rule: the latch hunt', () => {
  it('an idle Tick latches an enemy Ram within reach, and the sim takes the order', () => {
    const g = game();
    const t = g.make('u2050.Tick', ME, 500, 500);
    const ram = g.make('u2050.Ram', KILN, 650, 500);
    g.team(t);
    expect(g.until(() => g.issued.some(latchOrder), 60), 'the rule orders a latch').toBe(true);
    const order = g.issued.find(latchOrder) as Extract<Command, { type: 'enterAndCollide' }>;
    expect(order.objects).toEqual([t.id]);
    expect(order.target).toBe(ram.id);
    expect(g.until(() => hostOf(t) === ram.id, 400), 'the Tick clamps on').toBe(true);
    expect(rejected(g)).toEqual([]);
  });

  it('a Tick that is marching with its wave leaves the march for a Ram in reach', () => {
    const g = game();
    const t = g.make('u2050.Tick', ME, 500, 500);
    const ram = g.make('u2050.Ram', KILN, 600, 520);
    g.team(t);
    g.world.enqueue({ type: 'move', player: ME, objects: [t.id], to: { x: 500, y: 100 } } as Command, 'ai');
    g.tick(2);
    expect(g.until(() => g.issued.some(latchOrder), 60), 'the rule orders a latch').toBe(true);
    expect(g.until(() => hostOf(t) === ram.id, 400)).toBe(true);
  });

  it('a Razor (325) is left alone: no hunt, no clamp', () => {
    const g = game();
    const t = g.make('u2050.Tick', ME, 500, 500);
    const razor = g.make('u2050.Razor', KILN, 560, 500);
    g.team(t);
    g.tick(150);
    expect(g.issued.some(latchOrder)).toBe(false);
    expect(g.issued.some((c) => c.type === 'commandButtonHunt')).toBe(false);
    expect(hostOf(t)).toBe(0);
    expect(razor.slots.body!.health).toBeGreaterThan(0);
  });

  it('picks the Ram over a nearer Razor, and the dearer of two valuable vehicles', () => {
    const g = game();
    const t = g.make('u2050.Tick', ME, 500, 500);
    g.make('u2050.Razor', KILN, 520, 500);
    g.make('u2050.Hauler', ARGENT, 560, 500); // 500
    const ram = g.make('u2050.Ram', KILN, 640, 500); // 700
    g.team(t);
    expect(g.until(() => g.issued.some(latchOrder), 60)).toBe(true);
    expect((g.issued.find(latchOrder) as Extract<Command, { type: 'enterAndCollide' }>).target).toBe(ram.id);
  });

  it('a Ram beyond reach (350) is not hunted', () => {
    const g = game();
    const t = g.make('u2050.Tick', ME, 500, 500);
    g.make('u2050.Ram', KILN, 500, 900);
    g.team(t);
    g.tick(90);
    expect(g.issued.some(latchOrder)).toBe(false);
  });

  it('the pass itself draws nothing from the controller\'s stream: a throwing rng does not break its update', () => {
    const g = game();
    const t = g.make('u2050.Tick', ME, 500, 500);
    g.make('u2050.Ram', KILN, 650, 500);
    g.team(t);
    g.tick(2);
    const pass = g.ai.doctrine.abilities.passes[0]!;
    const throwing = new Proxy(g.rng, { get: () => () => { throw new Error('the pass drew from the stream'); } });
    g.ai.ctx = { ...g.ai.ctx, rng: throwing };
    const issued: Command[] = [];
    for (let i = 0; i < 30; i++) pass.update({ ai: g.ai, tick: g.world.tick + i, issue: (c) => issued.push(c), refused: () => false, rejoin: () => {} });
    expect(issued.some(latchOrder), 'the rule acted while the stream was a trap').toBe(true);
  });
});

describe('the Tick rule: Detonate', () => {
  /** A Tick already latched onto a Ram at (600, 500), with `around` more enemy vehicles at the given offsets from the Ram. */
  const latched = (around: readonly { dx: number; dy: number; template?: string }[] = [], health?: number) => {
    const g = game();
    const t = g.make('u2050.Tick', ME, 560, 500);
    const ram = g.make('u2050.Ram', KILN, 600, 500);
    for (const a of around) g.make(a.template ?? 'u2050.Rattler', KILN, 600 + a.dx, 500 + a.dy); // the Ram's own side: nothing shoots the Ram, so its health is the one the test sets
    if (health !== undefined) (ram.slots.body as unknown as { health: number }).health = health;
    g.run(2);
    const infiltrate = t.slots.infiltrate as unknown as { execute(kind: string, target: SimObject): boolean };
    expect(infiltrate.execute('latch', ram), 'the sim latches the Tick').toBe(true);
    expect(hostOf(t)).toBe(ram.id);
    return { g, t, ram };
  };

  it('with two enemy Rattlers within 40 of the Ram, it presses Detonate well before the 15 s hold ends', () => {
    const { g, t } = latched([{ dx: 20, dy: 0 }, { dx: -20, dy: 10 }]);
    const before = g.world.objects().filter((o) => o.owner === KILN).map((o) => o.slots.body!.health);
    expect(g.until(() => g.issued.some(detonate), 60), 'the rule presses Detonate').toBe(true);
    expect(g.world.tick).toBeLessThan(100);
    expect(g.issued.find(detonate)!.objects).toEqual([t.id]);
    g.tick(3);
    expect(hostOf(t)).toBe(0);
    const after = g.world.objects().filter((o) => o.owner === KILN).map((o) => o.slots.body!.health);
    expect(after.every((h, i) => h < (before[i] as number)), 'the blast hurt the Ram and both Rattlers').toBe(true);
    expect(rejected(g)).toEqual([]);
  });

  it('alone on a full-health Ram, it does not press: the hold runs to 15 s and the Tick blows by itself', () => {
    const { g, t } = latched();
    g.tick(HOLD - 40);
    expect(g.issued.some(detonate)).toBe(false);
    expect(hostOf(t)).not.toBe(0);
    g.tick(80);
    expect(hostOf(t)).toBe(0);
    expect(g.issued.some(detonate)).toBe(false);
  });

  it('enemy value beyond the blast radius (40) does not count', () => {
    const { g } = latched([{ dx: 70, dy: 0 }, { dx: 0, dy: 70 }]);
    g.tick(HOLD - 40);
    expect(g.issued.some(detonate)).toBe(false);
  });

  it('cheap enemies in the radius (under 500 together) do not count', () => {
    const { g } = latched([{ dx: 20, dy: 0, template: 'u2050.Razor' }]);
    g.tick(HOLD - 40);
    expect(g.issued.some(detonate)).toBe(false);
  });

  it('on a Ram one point above the blast damage (271), it holds: the blast would not kill it', () => {
    const { g, t } = latched([], 271);
    g.tick(HOLD - 40);
    expect(g.issued.some(detonate)).toBe(false);
    expect(hostOf(t)).not.toBe(0);
  });

  it('on a Ram below the blast damage (270), it presses at once: the blast kills the host', () => {
    const { g, ram } = latched([], 200);
    expect(g.until(() => g.issued.some(detonate), 60), 'the rule presses Detonate').toBe(true);
    g.tick(3);
    expect(ram.slots.body!.health).toBeLessThanOrEqual(0);
    expect(rejected(g)).toEqual([]);
  });

  it('a disabled Tick does not press Detonate; it presses once the disable ends', () => {
    const { g, t } = latched([{ dx: 20, dy: 0 }, { dx: -20, dy: 10 }]);
    g.world.setDisabled(t, 'held', true);
    g.tick(20);
    expect(g.issued.some(detonate), 'the Tick is disabled: no Detonate').toBe(false);
    g.world.setDisabled(t, 'held', false);
    expect(g.until(() => g.issued.some(detonate), 60), 'pressed once the disable ends').toBe(true);
  });
});
