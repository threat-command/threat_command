// The Trojan's Detonate rule (aiplayer/doctrine/trojan.ts, FI-6c-AI R7). The AI is the real one (`AiPlayer` of Fray, player 3), driven one tick at a time as the controller drives it; the units
// are the 2050 rules (Trojan 855, Ram 700, Rattler 635, Static 650). The positive layout checks that the press is the one the sim accepts (no `commandRejected`) and that the Trojan blows.
import { describe, expect, it } from 'vitest';
import type { Command, ControllerCtx, SimEvent } from '../../src';
import { createReadonlyView, withDoctrine } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { TrojanDetonate } from '../../src/aiplayer/doctrine/trojan';
import { def, scriptedRng } from './harness';
import { u2050World } from '../fixtures/u2050';

const ME = 3; // Fray: the AI
const FOE = 2; // Kiln

function game() {
  const w = u2050World(1);
  const view = createReadonlyView(w.world);
  const ai = new AiPlayer(ME, 'normal', withDoctrine(def({ faction: 'u2050.FactionFray' }), ['abilities']));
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
  return { ...w, ai, issued, aiEvents, events, tick, ctx, view };
}
type G = ReturnType<typeof game>;

const sturdy = (o: { slots: { body?: { health: number; maxHealth: number } } }): void => {
  o.slots.body!.maxHealth = 100000;
  o.slots.body!.health = 100000;
};
const detonations = (g: G): Command[] => g.issued.filter((c) => c.type === 'fireWeapon');
const rule = (g: G) => g.aiEvents.filter((e) => e.type === 'aiRule' && e.rule === 'trojanDetonate');
const rejected = (g: G): SimEvent[] => g.events.filter((e) => e.type === 'commandRejected');

/** A Trojan at (500, 500) with `n` Kiln Rams around it (all inside 120 of it). */
function layout(g: G, rams: number) {
  const trojan = g.make('u2050.Trojan', ME, 500, 500);
  for (let i = 0; i < rams; i++) sturdy(g.make('u2050.Ram', FOE, 540 + 20 * i, 500 + 15 * i));
  return trojan;
}

describe('the Trojan rule: Detonate', () => {
  it('three Kiln Rams (2100) against one own Rattler (635) in range: it detonates, once, and the sim accepts it', () => {
    const g = game();
    const trojan = layout(g, 3);
    g.make('u2050.Rattler', ME, 460, 500);
    g.tick(40);
    const orders = detonations(g);
    expect(orders, 'the rule gives a Detonate order').toHaveLength(1);
    expect(orders[0]).toMatchObject({ type: 'fireWeapon', player: ME, objects: [trojan.id], slot: 'primary' });
    expect(rule(g)).toEqual([expect.objectContaining({ source: trojan.id })]);
    g.tick(60);
    expect(rejected(g)).toEqual([]);
    expect(g.events.some((e) => e.type === 'objectDied' && e.victim === trojan.id), 'the Trojan blew').toBe(true);
  });

  it('own value at or above the enemy value over 1.5 does not detonate it: three Rams (2100) against three Rattlers (1905)', () => {
    const g = game();
    layout(g, 3);
    for (let i = 0; i < 3; i++) g.make('u2050.Rattler', ME, 460, 480 + 20 * i);
    g.tick(120);
    expect(detonations(g)).toEqual([]);
    expect(rule(g)).toEqual([]);
  });

  it('one Ram (700) is below the 1000 floor, with nothing of its own beside the Trojan', () => {
    const g = game();
    layout(g, 1);
    g.tick(120);
    expect(detonations(g)).toEqual([]);
  });

  it('every enemy inside a Static\'s Faraday field does not draw it (the pulse could not disable them)', () => {
    const g = game();
    layout(g, 3);
    sturdy(g.make('u2050.Static', FOE, 560, 520));
    g.tick(20); // the field's sweep (every 5 ticks) has set the status on the Rams
    expect(g.issued).toEqual([]);
    g.tick(100);
    expect(detonations(g)).toEqual([]);
  });

  it('the same Rams without the Static do draw it (the control of the field layout)', () => {
    const g = game();
    layout(g, 3);
    g.tick(60);
    expect(detonations(g)).toHaveLength(1);
  });

  it('the pass draws nothing from the controller stream, whether it fires or not', () => {
    for (const rams of [0, 3]) {
      const g = game();
      layout(g, rams);
      g.tick(2); // the controller has seen the world once (its own pass has not reached the Trojan yet)
      const noDraw = (): never => { throw new Error('the Trojan rule drew from the controller stream'); };
      const rng = { ...scriptedRng(), int: noDraw, real: noDraw, next32: noDraw };
      g.ai.ctx = { ...g.ctx(), rng };
      g.ai.w = g.view;
      const pass = new TrojanDetonate();
      const sent: Command[] = [];
      for (let t = 0; t < 30; t++) pass.update({ ai: g.ai, tick: t, issue: (c) => sent.push(c), refused: () => false });
      expect(sent.length, `${rams} Rams`).toBe(rams === 0 ? 0 : 1); // asked at its offset once, then held for 60 ticks
    }
  });
});
