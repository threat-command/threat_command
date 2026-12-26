// The Jack's Override rule (aiplayer/doctrine/jack.ts, FI-6c-AI R3, docs/components/blink-override.md). The AI is the real one (`AiPlayer` of Fray, player 3), driven one tick at a time as the
// controller drives it; the units and the power are the 2050 rules. Every press the AI makes must be one the sim accepts (no `commandRejected`).
import { describe, expect, it } from 'vitest';
import type { Command, ControllerCtx, SimEvent } from '../../src';
import { createReadonlyView, withDoctrine } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { def, scriptedRng, teamDef } from './harness';
import { u2050World } from '../fixtures/u2050';

const ME = 3; // Fray: the AI
const OVERRIDE = 'u2050.Ability_JackJackOverride';
/** Ticks after which the Override is ready (the reload is 45 s). */
const READY = 1500;

function game() {
  const w = u2050World(1);
  const view = createReadonlyView(w.world);
  const ai = new AiPlayer(ME, 'normal', withDoctrine(def({ faction: 'u2050.FactionFray', teams: [teamDef('Squad', { units: [{ template: 'u2050.Jack', min: 1, max: 1 }] })] }), ['abilities']));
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

const press = (c: Command): c is Extract<Command, { type: 'specialPower' }> => c.type === 'specialPower' && c.power === OVERRIDE;
const sturdy = (o: { slots: { body?: { health: number; maxHealth: number } } }): void => {
  o.slots.body!.maxHealth = 100000;
  o.slots.body!.health = 100000;
};
const rejected = (events: SimEvent[]): SimEvent[] => events.filter((e) => e.type === 'commandRejected');

describe('the Jack rule: Override', () => {
  it('given a Null Directive Stalker and an Argent Sabre in range, it turns the Stalker and never the Sabre', () => {
    const g = game();
    const jack = g.make('u2050.Jack', ME, 500, 500);
    const stalker = g.make('u2050.Stalker', 1, 600, 500);
    const sabre = g.make('u2050.Sabre', 2, 500, 600);
    sturdy(stalker);
    sturdy(sabre);
    g.run(READY);
    expect(g.until(() => g.issued.some(press), 60), 'the rule presses').toBe(true);
    expect(g.issued.find(press)).toMatchObject({ objects: [jack.id], target: stalker.id });
    g.tick(4);
    expect(stalker.owner).toBe(ME);
    expect(sabre.owner).toBe(2);
    expect(g.issued.filter(press).every((c) => c.target !== sabre.id)).toBe(true);
    expect(rejected(g.events)).toEqual([]);
  });

  it('given two machines, it turns the costlier one', () => {
    const g = game();
    const jack = g.make('u2050.Jack', ME, 500, 500);
    const cheap = g.make('u2050.Mite', 1, 590, 500); // nearer
    const dear = g.make('u2050.Phalanx', 1, 500, 640);
    sturdy(cheap);
    sturdy(dear);
    const cost = (o: typeof dear): number => g.ai.w.queries.calcCostToBuild(o.owner, o.template);
    expect(cost(dear), 'the layout has a costlier machine farther off').toBeGreaterThan(cost(cheap));
    g.run(READY);
    expect(g.until(() => g.issued.some(press), 60)).toBe(true);
    expect(g.issued.find(press)).toMatchObject({ objects: [jack.id], target: dear.id });
    g.tick(4);
    expect(dear.owner).toBe(ME);
    expect(rejected(g.events)).toEqual([]);
  });

  it('with only crewed units in range, or the machine out of range, it does not press', () => {
    const g = game();
    g.make('u2050.Jack', ME, 500, 500);
    for (const [t, x, y] of [['u2050.Sabre', 590, 500], ['u2050.Warden', 500, 590]] as const) sturdy(g.make(t, 2, x, y));
    sturdy(g.make('u2050.Stalker', 1, 500, 900)); // a machine, but past the 200 range
    g.run(READY);
    g.tick(240);
    expect(g.issued.filter(press)).toEqual([]);
    expect(rejected(g.events)).toEqual([]);
  });
});
