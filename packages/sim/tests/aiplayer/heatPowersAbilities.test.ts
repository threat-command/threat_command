// The Kiln's heat powers: the AI's rules for Coolant Burst and Stoke (aiplayer/doctrine/heatPowers.ts, FI-7 K1, docs/components/heat-set.md). The AI is the real one (`AiPlayer` of Kiln, player 2),
// driven one tick at a time as the controller drives it; the units and powers are the 2050 rules. Each positive layout presses the power once, at the spot the rule chose, and every press
// the AI makes must be one the sim accepts (no `commandRejected`). Each control layout is the same board with one thing short of the rule, and the AI presses nothing.
import { describe, expect, it } from 'vitest';
import type { Command, ControllerCtx, SimEvent } from '../../src';
import { createReadonlyView, withDoctrine } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { heatOf } from '../../src/combat/heat';
import type { SimObject } from '../../src/contracts';
import { def, scriptedRng } from './harness';
import { u2050World } from '../fixtures/u2050';

const ME = 2; // Kiln: the AI
const FOE = 1; // Argent
const COOLANT = 'u2050.Power_CoolantBurst';
const STOKE = 'u2050.Power_Stoke';
/** Ticks after which both heat powers are ready (their reload is 120 s, counted from the bunker's creation). */
const READY = 3700;

function game(seed = 1) {
  const w = u2050World(seed);
  const view = createReadonlyView(w.world);
  const ai = new AiPlayer(ME, 'normal', withDoctrine(def({ faction: 'u2050.FactionKiln' }), ['powers']));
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
type G = ReturnType<typeof game>;

const press = (power: string) => (c: Command): c is Extract<Command, { type: 'specialPower' }> => c.type === 'specialPower' && c.power === power;
const rejected = (g: G): SimEvent[] => g.events.filter((e) => e.type === 'commandRejected');
const sturdy = (o: SimObject): void => {
  o.slots.body!.maxHealth = 100000;
  o.slots.body!.health = 100000;
};
/** A Kiln unit with `heat` at `heat` points, set to fight a foe (an attack order makes it engaged, as the rule reads it). */
function fighting(g: G, x: number, y: number, heat: number, foe: SimObject): SimObject {
  const u = g.make('u2050.Ram', ME, x, y);
  heatOf(u)!.setHeat(heat);
  g.world.enqueue({ type: 'attackObject', player: ME, objects: [u.id], target: foe.id }, 'ai');
  return u;
}

describe('the Kiln heat powers: Coolant Burst and Stoke', () => {
  it('Coolant Burst: three engaged Kiln units within 150, all at 90% of the cap or more, are pressed at their middle', () => {
    const g = game();
    g.make('u2050.CommandBunker', ME, 300, 300);
    g.run(READY);
    g.world.players[ME]!.sciences.add('u2050.Science_CoolantBurst');
    const foe = g.make('u2050.Blockhouse', FOE, 700, 500);
    sturdy(foe);
    const hot = [fighting(g, 500, 500, 100, foe), fighting(g, 540, 500, 100, foe), fighting(g, 520, 540, 100, foe)];
    expect(g.until(() => g.issued.some(press(COOLANT)), 120), 'the rule presses Coolant Burst').toBe(true);
    const order = g.issued.find(press(COOLANT))!;
    expect(order.objects).toHaveLength(1);
    for (const u of hot) expect(Math.hypot(order.pos!.x - u.pos.x, order.pos!.y - u.pos.y), 'every hot unit is inside the radius').toBeLessThanOrEqual(150);
    g.tick(4);
    expect(rejected(g)).toEqual([]);
    expect(g.events.filter((e) => e.type === 'specialPowerFired' && e.power === COOLANT)).toHaveLength(1);
    for (const u of hot) expect(heatOf(u)!.heat, 'the burst took the heat to zero (a shot since then adds one share of 12)').toBeLessThanOrEqual(12);
  });

  it('Coolant Burst holds with two hot units in the fight, or three at 80% of the cap', () => {
    const two = game();
    two.make('u2050.CommandBunker', ME, 300, 300);
    two.run(READY);
    two.world.players[ME]!.sciences.add('u2050.Science_CoolantBurst');
    const foeTwo = two.make('u2050.Blockhouse', FOE, 700, 500);
    sturdy(foeTwo);
    fighting(two, 500, 500, 100, foeTwo);
    fighting(two, 540, 500, 100, foeTwo);
    two.tick(200);
    expect(two.issued.some(press(COOLANT))).toBe(false);

    const cool = game();
    cool.make('u2050.CommandBunker', ME, 300, 300);
    cool.run(READY);
    cool.world.players[ME]!.sciences.add('u2050.Science_CoolantBurst');
    // the foe is out of the Rams' reach, so they hold their heat (a shot would add 12 and carry them over 90%)
    const foeCool = cool.make('u2050.Blockhouse', FOE, 1500, 500);
    sturdy(foeCool);
    for (const [x, y] of [[500, 500], [540, 500], [520, 540]] as const) fighting(cool, x, y, 80, foeCool);
    cool.tick(200);
    expect(cool.issued.some(press(COOLANT))).toBe(false);
  });

  it('Stoke: four engaged cold Kiln units (mean heat 50% of the cap or less, worth 600 or more) are pressed at their middle', () => {
    const g = game();
    g.make('u2050.CommandBunker', ME, 300, 300);
    g.run(READY);
    g.world.players[ME]!.sciences.add('u2050.Science_Stoke');
    const foe = g.make('u2050.Blockhouse', FOE, 700, 500);
    sturdy(foe);
    const cold = [fighting(g, 500, 500, 10, foe), fighting(g, 540, 500, 10, foe), fighting(g, 500, 540, 10, foe), fighting(g, 540, 540, 10, foe)];
    expect(g.until(() => g.issued.some(press(STOKE)), 120), 'the rule presses Stoke').toBe(true);
    const order = g.issued.find(press(STOKE))!;
    for (const u of cold) expect(Math.hypot(order.pos!.x - u.pos.x, order.pos!.y - u.pos.y), 'every cold unit is inside the radius').toBeLessThanOrEqual(150);
    g.tick(4);
    expect(rejected(g)).toEqual([]);
    expect(g.events.filter((e) => e.type === 'specialPowerFired' && e.power === STOKE)).toHaveLength(1);
    for (const u of cold) expect(heatOf(u)!.heat, 'stoked to just below the cap (100 less one shot of 12)').toBeGreaterThanOrEqual(76);
  });

  it('Stoke holds when the four are hot on average (above 50% of the cap)', () => {
    const g = game();
    g.make('u2050.CommandBunker', ME, 300, 300);
    g.run(READY);
    g.world.players[ME]!.sciences.add('u2050.Science_Stoke');
    const foe = g.make('u2050.Blockhouse', FOE, 700, 500);
    sturdy(foe);
    for (const [x, y] of [[500, 500], [540, 500], [500, 540], [540, 540]] as const) fighting(g, x, y, 60, foe);
    g.tick(200);
    expect(g.issued.some(press(STOKE))).toBe(false);
  });
});
