// The Wraith's Blink and Override rules (aiplayer/doctrine/abilities.ts, FI-6a-7, docs/components/blink-override.md). The AI is the real one (`AiPlayer` of Argent, player 1), driven one tick at a
// time as the controller drives it; the units and powers are the 2050 rules. The first assertion of each test is that the rule chose its own target, and every press the AI makes must be one the
// sim accepts (no `commandRejected`).
import { describe, expect, it } from 'vitest';
import type { Command, ControllerCtx, ObjectId, SimEvent } from '../../src';
import { createReadonlyView, withDoctrine } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { def, scriptedRng, teamDef } from './harness';
import { u2050World } from '../fixtures/u2050';

const ME = 1; // Argent: the AI
const FOE = 2; // Kiln
const BLINK = 'u2050.Ability_WraithBlink';
const OVERRIDE = 'u2050.Ability_WraithOverride';
/** Ticks after which both powers are ready (the longer reload is 60 s). */
const READY = 1850;

function game() {
  const w = u2050World(1);
  const view = createReadonlyView(w.world);
  const ai = new AiPlayer(ME, 'normal', withDoctrine(def({ faction: 'u2050.FactionArgent', teams: [teamDef('Squad', { units: [{ template: 'u2050.Wraith', min: 1, max: 1 }] })] }), ['abilities']));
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
type G = ReturnType<typeof game>;

const press = (power: string) => (c: Command): c is Extract<Command, { type: 'specialPower' }> => c.type === 'specialPower' && c.power === power;
const sturdy = (o: { slots: { body?: { health: number; maxHealth: number } } }): void => {
  o.slots.body!.maxHealth = 100000;
  o.slots.body!.health = 100000;
};
const rejected = (g: G): SimEvent[] => g.events.filter((e) => e.type === 'commandRejected');

describe('the Wraith rules: Blink and Override', () => {
  it('escape: below 40% health with an armed enemy within 150, it blinks away from it, to a point the sim accepts', () => {
    const g = game();
    g.run(700); // the Blink reload is 20 s
    const wraith = g.make('u2050.Wraith', ME, 500, 500);
    g.run(700);
    const foe = g.make('u2050.Ram', FOE, 600, 500);
    sturdy(foe);
    g.team(wraith);
    wraith.slots.body!.health = wraith.slots.body!.maxHealth * 0.3;
    expect(g.until(() => g.issued.some(press(BLINK)), 60), 'the rule gives a Blink order').toBe(true);
    const order = g.issued.find(press(BLINK))!;
    expect(order.objects).toEqual([wraith.id]);
    expect(order.pos!.x, 'it goes away from the foe, which stands east').toBeLessThan(500);
    g.tick(4);
    expect(g.events.filter((e) => e.type === 'teleported')).toHaveLength(1);
    expect(rejected(g)).toEqual([]);
  });

  it('escape holds at full health with the same foe beside it, and with a weak unit and no foe near', () => {
    const g = game();
    g.run(700);
    const wraith = g.make('u2050.Wraith', ME, 500, 500);
    g.run(700);
    const foe = g.make('u2050.Ram', FOE, 600, 500);
    sturdy(foe);
    g.team(wraith);
    g.tick(120);
    expect(g.issued.some(press(BLINK))).toBe(false);
    wraith.slots.body!.health = wraith.slots.body!.maxHealth * 0.3;
    foe.pos.x = 900; // out of the escape range
    g.tick(120);
    expect(g.issued.some(press(BLINK))).toBe(false);
  });

  it('approach: a defence past Override range with two of its own units inside its range is blinked at, then turned (the most costly defence first)', () => {
    const g = game();
    const wraith = g.make('u2050.Wraith', ME, 330, 500);
    const hold = g.make('u2050.Blockhouse', FOE, 600, 500);
    sturdy(hold);
    const own = [0, 1].map((i) => g.make('u2050.Sabre', ME, 560, 480 + i * 40));
    for (const s of own) sturdy(s);
    g.run(READY); // the Override is ready 60 s after the Wraith exists
    g.team(wraith, ...own);
    expect(g.until(() => g.issued.some(press(BLINK)), 60), 'the rule blinks in').toBe(true);
    const blink = g.issued.find(press(BLINK))!;
    expect(Math.hypot(blink.pos!.x - 600, blink.pos!.y - 500), 'to a point inside Override range of the defence').toBeLessThanOrEqual(170);
    expect(g.until(() => g.issued.some(press(OVERRIDE)), 60), 'then turns it').toBe(true);
    expect(g.issued.find(press(OVERRIDE))).toMatchObject({ objects: [wraith.id], target: hold.id });
    g.tick(4);
    expect(hold.owner).toBe(ME);
    expect(rejected(g)).toEqual([]);
  });

  it('holds with only one own unit in the defence\'s range, or with the Override still reloading', () => {
    const one = game();
    const w1 = one.make('u2050.Wraith', ME, 330, 500);
    sturdy(one.make('u2050.Blockhouse', FOE, 600, 500));
    const s1 = one.make('u2050.Sabre', ME, 560, 500);
    sturdy(s1);
    one.run(READY);
    one.team(w1, s1);
    one.tick(200);
    expect(one.issued.some(press(BLINK))).toBe(false);
    expect(one.issued.some(press(OVERRIDE))).toBe(false);

    const early = game();
    const w2 = early.make('u2050.Wraith', ME, 330, 500);
    sturdy(early.make('u2050.Blockhouse', FOE, 600, 500));
    const own = [0, 1].map((i) => early.make('u2050.Sabre', ME, 560, 480 + i * 40));
    for (const s of own) sturdy(s);
    early.run(700); // the Blink is ready, the Override is not (60 s)
    early.team(w2, ...own);
    early.tick(200);
    expect(early.issued.some(press(BLINK))).toBe(false);
    expect(early.issued.some(press(OVERRIDE))).toBe(false);
  });

  it('with nothing to decide it gives no order and draws as much from the random stream as the same game without a Wraith', () => {
    const drawn = (withWraith: boolean): { draws: number; g: G } => {
      const g = game();
      const wraith = withWraith ? g.make('u2050.Wraith', ME, 500, 500) : undefined;
      g.run(READY);
      if (wraith !== undefined) g.team(wraith);
      g.rng.queue.push(...Array.from({ length: 50 }, (_v, i) => i + 1));
      g.tick(200);
      return { draws: 50 - g.rng.queue.length, g };
    };
    const a = drawn(true);
    expect(a.g.issued.filter((c) => c.type === 'specialPower')).toEqual([]);
    expect(rejected(a.g)).toEqual([]);
    expect(a.draws).toBe(drawn(false).draws);
  });
});
