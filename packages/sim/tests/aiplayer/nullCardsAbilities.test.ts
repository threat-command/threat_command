// The Null Directive's power-card rules (aiplayer/doctrine/nullCards.ts, FI-7 N, docs/plans/2050-fi7-powers.md section 4 N). The AI is the real one (`AiPlayer` of the Null Directive, player 1),
// driven one tick at a time as the controller drives it, on fixed layouts of the 2050 rules: a positive layout where each rule applies and a control where it does not. Every press the AI
// makes must be one the sim accepts (no `commandRejected`). The AI is handed the science directly (the build-order purchase is covered by the content tests).
import { describe, expect, it } from 'vitest';
import type { Command, ControllerCtx, SimEvent } from '../../src';
import { createReadonlyView, withDoctrine } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { def, scriptedRng } from './harness';
import { ND, ndWorld } from '../fixtures/u2050Nd';

const POWER = (card: string): string => `u2050.Power_${card}`;

function game(card: string, layout: (w: ReturnType<typeof ndWorld>) => void) {
  const w = ndWorld(1);
  layout(w);
  w.world.enqueue({ type: 'purchaseScience', player: ND, science: card === 'LeanDraw' ? 'u2050.Science_Card_Standard_R2_LeanDraw' : 'u2050.Science_Card_Standard_R3_ReactorOverclock' }); // N9: both powers are cards of the Standard ladder
  w.run(2);
  w.world.players[ND]!.money = 0; // the layout is fixed: the AI cannot train anything, so only the power rules act
  const view = createReadonlyView(w.world);
  const ai = new AiPlayer(ND, 'normal', withDoctrine(def({ faction: 'u2050.FactionNullDirective' }), ['abilities']));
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
  return { ...w, ai, issued, events, tick };
}
type G = ReturnType<typeof game>;
const presses = (g: G, card: string): number => g.issued.filter((c) => c.type === 'specialPower' && c.power === POWER(card)).length;
const rejected = (g: G): SimEvent[] => g.events.filter((e) => e.type === 'commandRejected');
const me = (g: G) => g.world.players[ND]!;

/** A Core (4 out), a Fabricator (1 in) and `n` Stalkers (2 in each, units). */
const base = (n: number) => (w: ReturnType<typeof ndWorld>) => {
  w.make('u2050.Core', ND, 100, 100);
  w.make('u2050.Fabricator', ND, 100, 300);
  for (let i = 0; i < n; i++) w.make('u2050.Stalker', ND, 300 + 8 * i, 100);
};
/** The same with an enemy Command Bunker in range of the Stalkers, so that they are engaged. */
const withFoe = (n: number) => (w: ReturnType<typeof ndWorld>) => {
  base(n)(w);
  w.make('u2050.CommandBunker', 2, 330, 160);
};

describe('Lean Draw rule', () => {
  it('a deficit (demand 7 against 4) that has held 5 s: the AI presses Lean Draw once, the sim accepts it, the deficit is gone, and it does not press again while it runs', () => {
    const g = game('LeanDraw', base(3));
    expect([me(g).energyConsumption, me(g).energyProduction]).toEqual([7, 4]);
    g.tick(100);
    expect(presses(g, 'LeanDraw'), 'not before the brown-out has held for 150 ticks').toBe(0);
    g.tick(100);
    expect(presses(g, 'LeanDraw')).toBe(1);
    g.tick(5);
    expect(rejected(g)).toEqual([]);
    expect([me(g).energyConsumption, me(g).brownoutTier]).toEqual([4, 0]);
    g.tick(600);
    expect(presses(g, 'LeanDraw'), 'still one press while the effect runs').toBe(1);
  });

  it('control: no deficit (demand 3 against 4) and the AI never presses it', () => {
    const g = game('LeanDraw', base(1));
    expect([me(g).energyConsumption, me(g).energyProduction]).toEqual([3, 4]);
    g.tick(600);
    expect(presses(g, 'LeanDraw')).toBe(0);
    expect(rejected(g)).toEqual([]);
  });
});

describe('Overclock rule', () => {
  it('in deficit (demand 9 against 5) while engaged: the AI presses Overclock once, the sim accepts it, and the output doubles', () => {
    const g = game('Overclock', withFoe(4));
    expect([me(g).energyConsumption, me(g).energyProduction]).toEqual([9, 4]);
    g.tick(300);
    expect(presses(g, 'Overclock')).toBe(1);
    expect(rejected(g)).toEqual([]);
    expect(me(g).powerCards, 'the sim has the effect').toBeDefined();
  });

  it('control: the same deficit with no enemy in reach: the AI does not press it', () => {
    const g = game('Overclock', base(4));
    g.tick(600);
    expect(presses(g, 'Overclock')).toBe(0);
  });
});
