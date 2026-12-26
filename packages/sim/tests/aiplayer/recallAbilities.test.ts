// The Argent Recall rule (aiplayer/doctrine/recallUnits.ts, FI-7 A3). The AI is the real one (`AiPlayer` of Argent, player 1), driven one tick at a time as the controller drives it; the units are
// the 2050 rules (Sabre 1050, Longbow 1350, Ram 700). The power starts on its 90 s reload, so each layout is made after the reload has run (2701 ticks with only the Hub standing). The positive
// layout checks that the press is the one the sim accepts (no `commandRejected`) and that the units end up at the Hub; the controls check the rule stays quiet.
import { describe, expect, it } from 'vitest';
import type { Command, ControllerCtx, SimEvent, SimObject } from '../../src';
import { createReadonlyView, withDoctrine } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { def, scriptedRng } from './harness';
import { u2050World } from '../fixtures/u2050';

const ME = 1; // Argent: the AI
const FOE = 2; // Kiln
const HUB = { x: 400, y: 300 };
const RELOAD_TICKS = 2701;

function game(opts: { science?: boolean } = {}) {
  const w = u2050World(1, undefined, 400);
  if (opts.science !== false) w.world.players[ME]!.sciences.add('u2050.Science_Recall');
  const view = createReadonlyView(w.world);
  const ai = new AiPlayer(ME, 'normal', withDoctrine(def({ faction: 'u2050.FactionArgent' }), ['abilities']));
  const issued: Command[] = [];
  const aiEvents: { type: string; rule?: string; source?: number }[] = [];
  const rng = scriptedRng();
  const ctx = (): ControllerCtx => ({ tick: w.world.tick, world: view, rng, issue: (c) => { issued.push(c); w.world.enqueue(c, 'ai'); }, emit: (e) => { aiEvents.push(e); } });
  ai.ctx = ctx();
  ai.w = view;
  const events: SimEvent[] = [];
  const tick = (n = 1): void => {
    for (let i = 0; i < n; i++) {
      events.push(...w.run(1));
      ai.update(ctx());
    }
  };
  const hub = w.make('u2050.CommandHub', ME, HUB.x, HUB.y);
  tick(RELOAD_TICKS);
  return { ...w, ai, issued, aiEvents, events, tick, hub };
}
type G = ReturnType<typeof game>;

/** An own unit that cannot die in the test, at `share` of its health. */
function wounded(g: G, template: string, x: number, y: number, share: number): SimObject {
  const u = g.make(template, ME, x, y);
  u.slots.body!.maxHealth = 100000;
  u.slots.body!.health = 100000 * share;
  return u;
}
const foes = (g: G, n: number, x = 1650, y = 1500): void => {
  for (let i = 0; i < n; i++) {
    const r = g.make('u2050.Ram', FOE, x + 25 * (i % 5), y + 25 * Math.floor(i / 5));
    r.slots.body!.maxHealth = 100000;
    r.slots.body!.health = 100000;
  }
};
const recalls = (g: G): Command[] => g.issued.filter((c) => c.type === 'specialPower' && c.power === 'u2050.Power_Recall');
const rule = (g: G) => g.aiEvents.filter((e) => e.type === 'aiRule' && e.rule === 'recallUnits');
const rejected = (g: G): SimEvent[] => g.events.filter((e) => e.type === 'commandRejected');
const dist = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.hypot(a.x - b.x, a.y - b.y);

describe('the Recall rule', () => {
  it('two Sabres under 40% health 1700 from the Hub in a lost fight (5 Rams, 3500, against 2100): one press naming both, the sim accepts it, and they stand at the Hub', () => {
    const g = game();
    const a = wounded(g, 'u2050.Sabre', 1500, 1500, 0.3);
    const b = wounded(g, 'u2050.Sabre', 1520, 1500, 0.2);
    foes(g, 5);
    g.tick(60);
    const orders = recalls(g);
    expect(orders, 'the rule gives one Recall order').toHaveLength(1);
    expect(orders[0]).toMatchObject({ type: 'specialPower', player: ME, objects: [g.hub.id], power: 'u2050.Power_Recall', objs: [a.id, b.id] });
    expect(rule(g)).toEqual([expect.objectContaining({ source: g.hub.id })]);
    expect(rejected(g)).toEqual([]);
    expect([a, b].map((u) => dist(u.pos, HUB) <= 120)).toEqual([true, true]);
  });

  it('at most six go, the most valuable first: seven wounded Sabres (1050) and a Longbow (1350) send the Longbow and the first five Sabres', () => {
    const g = game();
    const sabres = Array.from({ length: 7 }, (_, i) => wounded(g, 'u2050.Sabre', 1400 + 30 * i, 1500, 0.3));
    const longbow = wounded(g, 'u2050.Longbow', 1400, 1540, 0.3);
    foes(g, 21, 1600, 1450); // 21 Rams at 630: 13230 against 8700 (1.5 x 8700 = 13050)
    g.tick(60);
    const orders = recalls(g);
    expect(orders).toHaveLength(1);
    expect((orders[0] as { objs: number[] }).objs).toEqual([longbow.id, ...sabres.slice(0, 5).map((s) => s.id)]);
    expect(rejected(g)).toEqual([]);
  });

  it('control: a fight that is not lost (2 Rams, 1260, against 2100) is left alone', () => {
    const g = game();
    wounded(g, 'u2050.Sabre', 1500, 1500, 0.3);
    wounded(g, 'u2050.Sabre', 1520, 1500, 0.3);
    foes(g, 2);
    g.tick(120);
    expect(recalls(g)).toEqual([]);
    expect(rule(g)).toEqual([]);
  });

  it('control: wounded units within 800 of the Hub are left alone, however lost the fight', () => {
    const g = game();
    wounded(g, 'u2050.Sabre', 1100, 300, 0.3);
    foes(g, 5, 1250, 300);
    g.tick(120);
    expect(recalls(g)).toEqual([]);
  });

  it('a wounded Sabre 1000 from the Hub (between 800 and the old 1200) in a lost fight is recalled: the fights of a real match are 800 to 1200 from the Hub far more often than beyond', () => {
    const g = game();
    const sabre = wounded(g, 'u2050.Sabre', 1400, 300, 0.3);
    foes(g, 5, 1550, 300);
    g.tick(120);
    expect(recalls(g)).toHaveLength(1);
    expect(dist(g.world.get(sabre.id)!.pos, HUB), 'it stands at the Hub').toBeLessThan(300);
  });

  it('control: units at 60% health in a lost fight are left alone', () => {
    const g = game();
    wounded(g, 'u2050.Sabre', 1500, 1500, 0.6);
    foes(g, 5);
    g.tick(120);
    expect(recalls(g)).toEqual([]);
  });

  it('control: without the science the rule does not press', () => {
    const g = game({ science: false });
    wounded(g, 'u2050.Sabre', 1500, 1500, 0.3);
    foes(g, 5);
    g.tick(120);
    expect(recalls(g)).toEqual([]);
  });
  it('a disabled Command Hub presses nothing; the Recall comes once the disable ends', () => {
    const g = game();
    g.world.setDisabled(g.hub, 'held', true);
    const a = wounded(g, 'u2050.Sabre', 1500, 1500, 0.3);
    const b = wounded(g, 'u2050.Sabre', 1520, 1500, 0.2);
    foes(g, 5);
    g.tick(60);
    expect(recalls(g), 'the hub is disabled: no order').toEqual([]);
    g.world.setDisabled(g.hub, 'held', false);
    g.tick(60);
    expect(recalls(g)).toHaveLength(1);
    expect(recalls(g)[0]).toMatchObject({ objs: [a.id, b.id] });
    expect(rejected(g)).toEqual([]);
  });
});
