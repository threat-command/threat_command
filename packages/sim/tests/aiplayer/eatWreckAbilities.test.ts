// The Magpie's Eat Wreck rule (aiplayer/doctrine/eatWreck.ts, Fray pass item 2, docs/components/eat-wreck.md). The AI is the real one (`AiPlayer` of Fray, player 3), driven one tick at a time as the
// controller drives it; the units and powers are the 2050 rules. Expected numbers are written out by hand: a Magpie has 400 health (under 60% is under 240, a quarter is 100, half of full is 200);
// the power is ready 150 ticks after the Magpie exists. The rule's presses must be ones the sim accepts (no `commandRejected`).
import { describe, expect, it } from 'vitest';
import type { Command, ControllerCtx, ObjectId, SimEvent, SimObject } from '../../src';
import { createReadonlyView, withDoctrine } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { hasStatus } from '../../src/core/status';
import { def, scriptedRng, teamDef } from './harness';
import { u2050World } from '../fixtures/u2050';

const ME = 3; // Fray: the AI
const FOE = 2; // Kiln
const POWER = 'u2050.Ability_MagpieEatWreck';
const READY = 160;

function game() {
  const w = u2050World(1);
  const view = createReadonlyView(w.world);
  const ai = new AiPlayer(ME, 'normal', withDoctrine(def({ faction: 'u2050.FactionFray', teams: [teamDef('Squad', { units: [{ template: 'u2050.Magpie', min: 1, max: 1 }] })] }), ['abilities']));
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
  return { ...w, ai, issued, events, tick, team, until };
}
type G = ReturnType<typeof game>;

const press = (c: Command): c is Extract<Command, { type: 'specialPower' }> => c.type === 'specialPower' && c.power === POWER;
const rejected = (g: G): SimEvent[] => g.events.filter((e) => e.type === 'commandRejected');
const wrecks = (g: G): SimObject[] => g.world.objects().filter((o) => o.template.id === 'u2050.Wreck');
const hp = (o: SimObject): number => o.slots.body!.health;
const setHp = (o: SimObject, v: number): void => { o.slots.body!.health = v; };

/** A Fray Magpie at (500, 500) holding `hurt` health, and a Kiln Ram wreck `gap` east of it, at the tick the power is ready. */
function scene(hurt: number, gap: number) {
  const g = game();
  const magpie = g.make('u2050.Magpie', ME, 500, 500);
  g.make('u2050.Ram', FOE, 500 + gap, 500).slots.body?.kill();
  g.run(READY);
  setHp(magpie, hurt);
  return { g, magpie };
}

describe('the Magpie rule: Eat Wreck', () => {
  it('a Magpie at 150 of 400 with a wreck 100 away eats it, with a press the sim accepts, reserved for the work, and is released at 350 health', () => {
    const { g, magpie } = scene(150, 100);
    g.team(magpie);
    expect(g.until(() => g.issued.some(press), 60), 'the rule gives an Eat Wreck order').toBe(true);
    const order = g.issued.find(press)!;
    expect(order.objects).toEqual([magpie.id]);
    expect(g.world.get(order.target as ObjectId)!.template.id).toBe('u2050.Wreck');
    g.tick(2);
    expect(g.ai.doctrine.abilities.passHolds(magpie.id), 'reserved while it eats').toBe(true);
    expect(g.until(() => wrecks(g).length === 0, 400), 'the wreck is eaten').toBe(true);
    expect(hp(magpie)).toBe(350);
    g.tick(8);
    expect(g.ai.doctrine.abilities.passHolds(magpie.id), 'released when it is done').toBe(false);
    expect(g.ai.doctrine.abilities.openMissions()).toEqual([]);
    expect(rejected(g)).toEqual([]);
  });

  it('does not press or reserve a Magpie during a Hush pulse, then eats when silence ends', () => {
    const { g, magpie } = scene(150, 100);
    const hush = g.make('u2050.Hush', 1, 500, 650);
    g.run(1801);
    g.world.enqueue({ type: 'specialPower', player: 1, objects: [hush.id], power: 'u2050.Ability_HushPulse' });
    g.run(1);
    expect(hasStatus(magpie.status, 'silenced')).toBe(true);
    g.team(magpie);
    g.tick(45);
    expect(g.issued.some(press)).toBe(false);
    expect(g.ai.doctrine.abilities.passHolds(magpie.id)).toBe(false);
    expect(g.until(() => g.issued.some(press), 140)).toBe(true);
    g.tick(2);
    expect(rejected(g)).toEqual([]);
  });

  it('a Magpie at 70% does not eat', () => {
    const { g, magpie } = scene(280, 100);
    g.team(magpie);
    g.tick(120);
    expect(g.issued.some(press)).toBe(false);
    expect(wrecks(g)).toHaveLength(1);
  });

  it('does not go for a wreck more than 150 away', () => {
    const { g, magpie } = scene(150, 200);
    g.team(magpie);
    g.tick(120);
    expect(g.issued.some(press)).toBe(false);
    expect(wrecks(g)).toHaveLength(1);
  });

  it('keeps shooting an armed enemy while above 25% health, and eats once at or under 25%', () => {
    const above = scene(200, 100);
    above.g.make('u2050.Ram', FOE, 500, 620); // an armed enemy in the Magpie's gun range (120 north)
    above.g.run(20); // both sides take aim before the rule first looks
    above.g.team(above.magpie);
    above.g.tick(45);
    expect(above.g.issued.some(press), 'at 50% in a fight: no press').toBe(false);
    const below = scene(90, 100);
    below.g.make('u2050.Ram', FOE, 500, 620);
    below.g.run(20);
    below.g.team(below.magpie);
    expect(below.g.until(() => below.g.issued.some(press), 60), 'at 22%: eats even in a fight').toBe(true);
  });

  it('leaves a wreck with no scrap, and a Magpie whose power is not ready', () => {
    const { g, magpie } = scene(150, 100);
    const w = wrecks(g)[0]!;
    (w.components.find((c) => c.type === 'wreck') as unknown as { scrap: number }).scrap = 0;
    g.team(magpie);
    g.tick(120);
    expect(g.issued.some(press)).toBe(false);
    const fresh = game();
    const m = fresh.make('u2050.Magpie', ME, 500, 500);
    fresh.make('u2050.Ram', FOE, 600, 500).slots.body?.kill();
    fresh.run(20);
    setHp(m, 150);
    fresh.team(m);
    fresh.tick(60);
    expect(fresh.issued.some(press), 'the power is still reloading at tick 80').toBe(false);
  });
});
