// The Fray AI's use of Scrap Rain and Bolt-on (FI-7 R1; doctrine/scrapRain.ts and the `scrapRepair` row of doctrine/powers.ts). The AI is the real one (`AiPlayer` of the Fray, player 3), driven one tick
// at a time as the controller drives it; the units and powers are the 2050 rules. Each rule has a positive layout and control layouts in which it must stay quiet, and no order the AI gives may be
// one the sim refuses.
import { describe, expect, it } from 'vitest';
import type { Command, ControllerCtx, SimEvent } from '../../src';
import { createReadonlyView, withDoctrine } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { def, scriptedRng } from './harness';
import { u2050World } from '../fixtures/u2050';

const ME = 3; // Fray: the AI
const RAIN = 'u2050.Power_ScrapRain';
const BOLT = 'u2050.Power_BoltOn';

function game(scrap: number, sciences: string[]) {
  const w = u2050World(1);
  const hideout = w.make('u2050.Hideout', ME, 400, 400);
  for (const s of sciences) w.world.players[ME]!.sciences.add(s);
  w.world.players[ME]!.scrap = scrap;
  return { w, hideout };
}

/** The AI for the world, warmed up (a power's reload runs from the day its host stands) and driven by `tick`. */
function drive(w: ReturnType<typeof u2050World>, features: ('abilities' | 'powers')[], warm = 2800) {
  w.run(warm);
  const view = createReadonlyView(w.world);
  const ai = new AiPlayer(ME, 'normal', withDoctrine(def({ faction: 'u2050.FactionFray', teams: [] }), features));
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
  return { issued, events, tick, until };
}

const pressOf = (power: string) => (c: Command): c is Extract<Command, { type: 'specialPower' }> => c.type === 'specialPower' && c.power === power;
const rejected = (events: SimEvent[]): SimEvent[] => events.filter((e) => e.type === 'commandRejected');

describe('Scrap Rain (doctrine/scrapRain.ts)', () => {
  const rainScene = (scrap: number, extra?: (w: ReturnType<typeof u2050World>) => void, sciences = ['u2050.Science_ScrapRain'], tinker = true) => {
    const g = game(scrap, sciences);
    g.w.make('u2050.ChopShop', ME, 400, 600);
    if (tinker) g.w.make('u2050.Tinker', ME, 500, 700);
    extra?.(g.w);
    return { g, d: drive(g.w, ['abilities']) };
  };

  it('short of scrap with a Tinker standing, it drops the rain at the nearest free spot 120 east of the Chop Shop, and the sim accepts it', () => {
    const { g, d } = rainScene(100);
    expect(d.until(() => d.issued.some(pressOf(RAIN)), 90), 'the rule gives a press').toBe(true);
    const c = d.issued.find(pressOf(RAIN))!;
    expect(c.objects).toEqual([g.hideout.id]);
    expect(c.pos).toEqual({ x: 520, y: 600 });
    d.tick(4);
    expect(rejected(d.events)).toEqual([]);
    expect(g.w.world.objects().filter((o) => o.template.id === 'u2050.ScrapRainPile').length).toBe(5);
  });

  it('a structure standing on that spot moves the drop to the next free one (a Kiln Camp at (520, 600) sends it to 120 south-east of the shop)', () => {
    const { d } = rainScene(100, (w) => { w.make('u2050.Camp', 2, 520, 600); });
    expect(d.until(() => d.issued.some(pressOf(RAIN)), 90)).toBe(true);
    const c = d.issued.find(pressOf(RAIN))!;
    expect(c.pos!.x).toBeCloseTo(400 + 120 * 0.7071067811865476, 9);
    expect(c.pos!.y).toBeCloseTo(600 + 120 * 0.7071067811865476, 9);
    d.tick(4);
    expect(rejected(d.events)).toEqual([]);
  });

  it('holds at 300 scrap or more', () => {
    const { d } = rainScene(300);
    d.tick(150);
    expect(d.issued.some(pressOf(RAIN))).toBe(false);
  });

  it('holds with no Tinker or War Rig to take the piles', () => {
    const { d } = rainScene(100, undefined, ['u2050.Science_ScrapRain'], false);
    d.tick(150);
    expect(d.issued.some(pressOf(RAIN))).toBe(false);
  });

  it('holds without the card (the power is locked)', () => {
    const { d } = rainScene(100, undefined, []);
    d.tick(150);
    expect(d.issued.some(pressOf(RAIN))).toBe(false);
    expect(rejected(d.events)).toEqual([]);
  });

  it('holds with no Chop Shop to rain beside', () => {
    const g = game(100, ['u2050.Science_ScrapRain']);
    g.w.make('u2050.Tinker', ME, 500, 700);
    const d = drive(g.w, ['abilities']);
    d.tick(150);
    expect(d.issued.some(pressOf(RAIN))).toBe(false);
  });
});

describe('Bolt-on (the `scrapRepair` row of doctrine/powers.ts)', () => {
  const boltScene = (scrap: number, health: number, warm = 1800) => {
    const g = game(scrap, ['u2050.Science_BoltOn']);
    for (const [x, y] of [[800, 800], [840, 800]] as const) {
      const r = g.w.make('u2050.Rattler', ME, x, y);
      r.slots.body!.health = health;
    }
    return { g, d: drive(g.w, ['powers'], warm) };
  };

  it('two Rattlers at 100 of 240 health with 100 scrap: it presses on them, the sim accepts it, and they are repaired', () => {
    const { g, d } = boltScene(100, 100);
    expect(d.until(() => d.issued.some(pressOf(BOLT)), 400), 'the rule gives a press').toBe(true);
    const c = d.issued.find(pressOf(BOLT))!;
    expect(c.objects).toEqual([g.hideout.id]);
    expect(c.pos!.y).toBe(800);
    expect(c.pos!.x === 800 || c.pos!.x === 840).toBe(true);
    d.tick(250);
    expect(rejected(d.events)).toEqual([]);
    const healths = g.w.world.objects().filter((o) => o.template.id === 'u2050.Rattler').map((o) => o.slots.body!.health);
    expect(healths.every((h) => h > 100)).toBe(true);
  });

  it('with 40 scrap the sim would refuse the press, so the AI makes none and nothing is refused', () => {
    const { d } = boltScene(40, 100);
    d.tick(400);
    expect(d.issued.some(pressOf(BOLT))).toBe(false);
    expect(rejected(d.events)).toEqual([]);
  });

  it('holds when the Rattlers are at full health', () => {
    const { d } = boltScene(100, 240);
    d.tick(400);
    expect(d.issued.some(pressOf(BOLT))).toBe(false);
  });
});
