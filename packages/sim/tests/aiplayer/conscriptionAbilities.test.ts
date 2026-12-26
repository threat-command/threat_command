// The Kiln's Conscription rule (aiplayer/doctrine/conscription.ts, FI-7 K2, docs/plans/2050-fi7-powers.md section 4). The AI is the real one (`AiPlayer` of Kiln, player 2), driven one tick at a
// time as the controller drives it; the units and the power are the 2050 rules. Each case is a fixed layout: the positive ones must press (and the sim must accept it: no `commandRejected`, four
// more Levies stand), the controls must stay quiet.
import { describe, expect, it } from 'vitest';
import type { Command, ControllerCtx, SimEvent } from '../../src';
import { createReadonlyView, withDoctrine } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { def, scriptedRng } from './harness';
import { u2050World } from '../fixtures/u2050';

const ME = 2; // Kiln: the AI
const FOE = 1; // Argent
const POWER = 'u2050.Power_Conscription';
const CARD = 'u2050.Science_Card_Standard_R3_Conscription'; // K13: the ladder card, rank 3 of Kiln Standard

function game() {
  const w = u2050World(1);
  const view = createReadonlyView(w.world);
  const ai = new AiPlayer(ME, 'normal', withDoctrine(def({ faction: 'u2050.FactionKiln', teams: [] }), ['abilities']));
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
  /** Gives the Kiln side the Conscription card, as the sim's own purchase (rank 3, then the science). */
  const buyCard = (): void => {
    w.world.enqueue({ type: 'debug.addSkillPoints', player: ME, to: ME, amount: 4000 } as Command, 'player');
    w.run(2);
    w.world.enqueue({ type: 'purchaseScience', player: ME, science: CARD }, 'player');
    w.run(2);
    expect(w.world.players[ME]!.sciences.has(CARD), 'the layout owns the card').toBe(true);
  };
  return { ...w, ai, issued, events, tick, until, buyCard };
}
type G = ReturnType<typeof game>;

const press = (c: Command): c is Extract<Command, { type: 'specialPower' }> => c.type === 'specialPower' && c.power === POWER;
const sturdy = (o: { slots: { body?: { health: number; maxHealth: number } } }): void => {
  o.slots.body!.maxHealth = 100000;
  o.slots.body!.health = 100000;
};
const rejected = (g: G): SimEvent[] => g.events.filter((e) => e.type === 'commandRejected');
const levies = (g: G): number => [...g.world.objects()].filter((o) => o.owner === ME && o.template.id === 'u2050.Levy').length;
/** Long enough for the AI's scan (every 15 ticks, offset by the host's id) to come round several times. */
const SCANS = 60;

/** The Kiln base: the Command Bunker that hosts the power, and a Drill Yard at the west and one at the east, far apart. */
function base(g: G) {
  const bunker = g.make('u2050.CommandBunker', ME, 300, 300);
  const west = g.make('u2050.DrillYard', ME, 500, 300);
  const east = g.make('u2050.DrillYard', ME, 1900, 300);
  return { bunker, west, east };
}
/** Argent Sabres, sturdy so nothing in the layout dies; the layout asserts how much they are worth. */
function sabres(g: G, n: number, x: number, y: number, template = 'u2050.Sabre') {
  const out = Array.from({ length: n }, (_, i) => g.make(template, FOE, x + i * 20, y));
  for (const s of out) sturdy(s);
  return out;
}
const worth = (g: G, os: { owner: number; template: Parameters<G['ai']['w']['queries']['calcCostToBuild']>[1] }[]): number => os.reduce((t, o) => t + g.ai.w.queries.calcCostToBuild(o.owner, o.template), 0);

describe('the Conscription rule', () => {
  it('defence: enemy units worth 800 or more near the east Yard get the Levies at the east Yard, the Yard nearest to them, and the sim accepts it', () => {
    const g = game();
    const { bunker, east } = base(g);
    const foes = sabres(g, 3, 2200, 300);
    expect(worth(g, foes), 'the layout holds at least 800 of enemy value').toBeGreaterThanOrEqual(800);
    g.buyCard();
    g.run(1850); // a long wait first: the rule must not need a particular moment, only the layout
    const before = levies(g);
    expect(g.until(() => g.issued.some(press), SCANS), 'the rule presses').toBe(true);
    expect(g.issued.find(press)).toMatchObject({ objects: [bunker.id], target: east.id });
    g.tick(3);
    expect(levies(g) - before, 'two batches of two Levies stand').toBe(4);
    expect(rejected(g)).toEqual([]);
  });

  it('control: the same fight worth less than 800 is left alone', () => {
    const g = game();
    base(g);
    const foes = sabres(g, 2, 2200, 300, 'u2050.Warden');
    expect(worth(g, foes), 'the layout holds less than 800 of enemy value').toBeLessThan(800);
    g.buyCard();
    g.run(1850);
    g.tick(SCANS);
    expect(g.issued.filter(press)).toEqual([]);
    expect(levies(g)).toBe(0);
  });

  it('control: 800 or more of enemy value that is more than 700 from every own structure is left alone', () => {
    const g = game();
    base(g);
    const foes = sabres(g, 3, 1300, 1700); // 1400 from the east Yard, farther from the rest
    expect(worth(g, foes)).toBeGreaterThanOrEqual(800);
    g.buyCard();
    g.run(1850);
    g.tick(SCANS);
    expect(g.issued.filter(press)).toEqual([]);
  });

  it('control: a threat with no Drill Yard or Hive to receive the Levies (an Assembly Plant is not one) presses nothing', () => {
    const g = game();
    g.make('u2050.CommandBunker', ME, 300, 300);
    g.make('u2050.AssemblyPlant', ME, 500, 300);
    sabres(g, 3, 700, 300);
    g.buyCard();
    g.run(1850);
    g.tick(SCANS);
    expect(g.issued.filter(press)).toEqual([]);
  });

  it('control: without the card it presses nothing, however big the threat', () => {
    const g = game();
    base(g);
    sabres(g, 3, 2200, 300);
    g.run(1850);
    g.tick(SCANS);
    expect(g.issued.filter(press)).toEqual([]);
  });

  it('forward: a Hive far from home with three Levies fighting beside it gets the Levies, and a Hive with a quiet crew does not', () => {
    const quiet = game();
    base(quiet);
    quiet.make('u2050.Hive', ME, 1500, 1800);
    for (let i = 0; i < 3; i++) quiet.make('u2050.Levy', ME, 1500 + i * 25, 1880);
    quiet.buyCard();
    quiet.run(1850);
    quiet.tick(SCANS);
    expect(quiet.issued.filter(press), 'no fight, no press').toEqual([]);

    const g = game();
    const { bunker } = base(g);
    const hive = g.make('u2050.Hive', ME, 1500, 1800);
    const crew = Array.from({ length: 3 }, (_, i) => g.make('u2050.Levy', ME, 1500 + i * 25, 1880));
    const foe = sabres(g, 1, 1500, 1990, 'u2050.Warden')[0]!;
    expect(worth(g, [foe]), 'the lone enemy is below the defence threshold').toBeLessThan(800);
    for (const l of crew) sturdy(l);
    g.buyCard();
    const before = levies(g);
    g.world.enqueue({ type: 'attackObject', player: ME, objects: crew.map((l) => l.id), target: foe.id }, 'player'); // the crew is in the fight: ordered onto the enemy beside it
    expect(g.until(() => g.issued.some(press), 300), 'the rule presses once the crew is engaged').toBe(true);
    expect(g.issued.find(press)).toMatchObject({ objects: [bunker.id], target: hive.id });
    expect(crew.length).toBe(3);
    g.tick(3);
    expect(levies(g) - before).toBe(4);
    expect(rejected(g)).toEqual([]);
  });
});
