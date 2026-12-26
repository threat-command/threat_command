// The Contagion rule (aiplayer/doctrine/contagion.ts, FI-7 S3, docs/components/contagion.md). The AI is the real one (`AiPlayer` of the Fray, player 3) with the `powers` feature, driven one tick at
// a time as the controller drives it; the units and the power are the 2050 rules. Contagion is a computer virus: it fires the power at the richest crowd of the enemy's machines (vehicles, aircraft,
// drones, robots) within the cast radius (worth at least 2000), at a spot the sim accepts, and stays quiet on an army of soldiers of any worth (the virus ignores them; the AI asks the sim's own
// predicate), on a crowd that is too small and on a crowd inside transports. The first assertion of each test is that the rule chose its own target.
import { describe, expect, it } from 'vitest';
import type { Command, ControllerCtx, SimEvent } from '../../src';
import { createReadonlyView, withDoctrine } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { hasStatus } from '../../src/core/status';
import { def, scriptedRng } from './harness';
import { u2050World } from '../fixtures/u2050';

const ME = 3; // Fray: the AI
const FOE = 2; // Kiln
const POWER = 'u2050.Power_Contagion';
/** The power is ready 210 s after the Hailstorm stands. */
const READY = 6310;

function game() {
  const w = u2050World(1);
  const view = createReadonlyView(w.world);
  const ai = new AiPlayer(ME, 'normal', withDoctrine(def({ faction: 'u2050.FactionFray', teams: [] }), ['powers']));
  const issued: Command[] = [];
  const rng = scriptedRng();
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
  const until = (done: () => boolean, max: number): boolean => {
    for (let i = 0; i < max; i++) {
      if (done()) return true;
      tick(1);
    }
    return done();
  };
  return { ...w, ai, issued, events, tick, until };
}

const press = (c: Command): c is Extract<Command, { type: 'specialPower' }> => c.type === 'specialPower' && c.power === POWER;
const rejected = (events: SimEvent[]): SimEvent[] => events.filter((e) => e.type === 'commandRejected');

describe('the Contagion rule', () => {
  it('fires at a crowd of vehicles worth at least 2000 inside the cast radius, at a spot the sim accepts, and the crowd is infected', () => {
    const g = game();
    g.make('u2050.Hailstorm', ME, 100, 100);
    g.run(READY);
    const crowd = [0, 1, 2, 3].map((i) => g.make('u2050.Ram', FOE, 1000 + i * 40, 1000)); // 4 x 700 = 2800
    for (const s of crowd) { s.slots.body!.maxHealth = 100000; s.slots.body!.health = 100000; }
    expect(g.until(() => g.issued.some(press), 120), 'the rule gives a Contagion order').toBe(true);
    const order = g.issued.find(press)!;
    expect(Math.hypot(order.pos!.x - 1060, order.pos!.y - 1000), 'aimed at the crowd, on one of its machines').toBeLessThanOrEqual(60);
    g.tick(40);
    expect(crowd.some((s) => hasStatus(s.status, 'infected'))).toBe(true);
    expect(rejected(g.events)).toEqual([]);
  });

  it('holds on an army of infantry of any worth: the virus would ignore every soldier', () => {
    const g = game();
    g.make('u2050.Hailstorm', ME, 100, 100);
    g.run(READY);
    for (let i = 0; i < 16; i++) g.make('u2050.Levy', FOE, 1000 + (i % 8) * 20, 1000 + Math.floor(i / 8) * 20); // 16 x 260 = 4160 of soldiers
    for (let i = 0; i < 4; i++) g.make('u2050.Barb', FOE, 1000 + i * 20, 1100);
    g.tick(240);
    expect(g.issued.some(press), 'no press on soldiers').toBe(false);
  });

  it('holds on a crowd of machines worth less than 2000', () => {
    const g = game();
    g.make('u2050.Hailstorm', ME, 100, 100);
    g.run(READY);
    g.make('u2050.Ram', FOE, 1000, 1000);
    g.make('u2050.Ram', FOE, 1040, 1000); // 2 x 700 = 1400
    g.make('u2050.Stalker', FOE, 1080, 1000); // and 150
    g.tick(240);
    expect(g.issued.some(press)).toBe(false);
  });

  it('holds on machines that stand inside a transport', () => {
    const g = game();
    g.make('u2050.Hailstorm', ME, 100, 100);
    g.run(READY);
    const ark = g.make('u2050.Ark', FOE, 1000, 1000);
    const riders = [0, 1, 2, 3].map((i) => g.make('u2050.Stalker', FOE, 1000 + i * 5, 1020));
    for (const s of riders) g.world.enqueue({ type: 'enter', player: FOE, objects: [s.id], target: ark.id });
    expect(g.until(() => riders.every((s) => s.containedBy !== null) || g.issued.some(press), 900)).toBe(true);
    expect(g.issued.some(press), 'no press while the machines are inside').toBe(false);
  });
});
