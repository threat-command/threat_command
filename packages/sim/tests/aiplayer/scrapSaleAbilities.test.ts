// The Fray Chop Shop's Sell Scrap toggle (aiplayer/doctrine/scrapSale.ts, FI-6c-AI R8, docs/plans/fi-6c-ai.md section 3). The AI is the real one (`AiPlayer` of Fray, player 3), driven one
// tick at a time as the controller drives it; the units and powers are the 2050 rules. Every press the AI makes must be one the sim accepts (no `commandRejected`).
import { describe, expect, it } from 'vitest';
import type { Command, ControllerCtx, ObjectId, SimEvent } from '../../src';
import { createReadonlyView, withDoctrine } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { hasStatus } from '../../src/core/status';
import { def, scriptedRng } from './harness';
import { u2050World } from '../fixtures/u2050';

const FRAY = 3;
const SELL = 'u2050.Ability_ChopShopSellScrap';

function game() {
  const w = u2050World(1);
  const view = createReadonlyView(w.world);
  const ai = new AiPlayer(FRAY, 'normal', withDoctrine(def({ faction: 'u2050.FactionFray' }), ['abilities']));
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
  return { ...w, ai, issued, events, tick, until, rng };
}
type G = ReturnType<typeof game>;

const press = (c: Command): c is Extract<Command, { type: 'specialPower' }> => c.type === 'specialPower' && c.power === SELL;
const presses = (g: G): number => g.issued.filter(press).length;
const rejected = (g: G): SimEvent[] => g.events.filter((e) => e.type === 'commandRejected');
const setScrap = (g: G, n: number): void => {
  (g.world.players[FRAY] as { scrap?: number }).scrap = n;
};
/** Whether the sim's sale is on: the Chop Shop's exchange component, read as the doctrine reads a component. */
const selling = (o: { components: readonly { type: string }[] }): boolean =>
  (o.components.find((c) => c.type === 'exchange') as unknown as { selling(): boolean }).selling();

describe('the Chop Shop rule: Sell Scrap toggle', () => {
  it('on: at 800 scrap the AI turns the sale on, and money rises; at 500 it does not', () => {
    const g = game();
    const shop = g.make('u2050.ChopShop', FRAY, 500, 500);
    g.run(60); // the toggle is ready one second after the Chop Shop stands
    setScrap(g, 500);
    g.tick(120);
    expect(presses(g), 'at 500 scrap the rule stays quiet').toBe(0);
    setScrap(g, 800);
    expect(g.until(() => presses(g) > 0, 60), 'at 800 scrap the rule presses Sell Scrap').toBe(true);
    g.tick(4);
    expect(rejected(g)).toEqual([]);
    expect(selling(shop), 'the sim has the sale on').toBe(true);
    const money0 = g.world.players[FRAY]!.money;
    g.tick(60);
    expect(g.world.players[FRAY]!.money - money0, 'money rises while the sale is on').toBeGreaterThan(0);
  });

  it('off: with a Sling on the side, 400 scrap turns the sale off again; without one the sale stays on', () => {
    const g = game();
    const shop = g.make('u2050.ChopShop', FRAY, 500, 500);
    g.run(60);
    setScrap(g, 800);
    expect(g.until(() => presses(g) === 1, 60), 'the sale is turned on').toBe(true);
    g.tick(40);
    setScrap(g, 400);
    g.tick(1000); // well past the 30 s press gap: with no scrap-firing unit the sale is left on
    expect(presses(g), 'no Sling: 400 scrap does not turn it off').toBe(1);
    expect(selling(shop)).toBe(true);
    g.make('u2050.Sling', FRAY, 600, 600);
    expect(g.until(() => presses(g) === 2, 60), 'with a Sling, 400 scrap turns it off').toBe(true);
    g.tick(4);
    expect(selling(shop)).toBe(false);
    expect(rejected(g)).toEqual([]);
  });

  it('defers both sale toggles during a Hush pulse and presses after silence ends', () => {
    const g = game();
    const shop = g.make('u2050.ChopShop', FRAY, 500, 500);
    g.make('u2050.Sling', FRAY, 600, 600);
    const first = g.make('u2050.Hush', 1, 500, 650);
    const second = g.make('u2050.Hush', 1, 650, 500);
    g.run(1801);
    const pulse = (hush: { id: ObjectId }): void => {
      g.world.enqueue({ type: 'specialPower', player: 1, objects: [hush.id], power: 'u2050.Ability_HushPulse' });
      g.run(1);
      expect(hasStatus(shop.status, 'silenced')).toBe(true);
    };
    const toggleAfterPulse = (before: number, on: boolean): void => {
      g.tick(45);
      expect(presses(g)).toBe(before);
      expect(selling(shop)).toBe(!on);
      expect(g.until(() => presses(g) === before + 1, 140)).toBe(true);
      g.tick(4);
      expect(selling(shop)).toBe(on);
      expect(rejected(g)).toEqual([]);
    };
    pulse(first);
    setScrap(g, 800);
    toggleAfterPulse(0, true);
    g.run(910); // let the press gap pass without running the AI
    pulse(second);
    setScrap(g, 400);
    toggleAfterPulse(1, false);
  });

  it('hysteresis: scrap swinging between 800 and 300 every second makes at most 2 presses in 60 s', () => {
    const g = game();
    g.make('u2050.ChopShop', FRAY, 500, 500);
    g.make('u2050.Sling', FRAY, 600, 600);
    g.run(60);
    for (let s = 0; s < 60; s++) {
      setScrap(g, s % 2 === 0 ? 800 : 300);
      g.tick(30);
    }
    expect(presses(g), 'the rule acts on the swing').toBeGreaterThanOrEqual(1);
    expect(presses(g), 'and no more than 2 presses in the 60 s').toBeLessThanOrEqual(2);
    expect(rejected(g)).toEqual([]);
  });
});
