// The Lancer's Overwatch rule with vehicles (aiplayer/doctrine/abilities.ts, card B2, docs/components/overwatch.md). The AI is the real one (`AiPlayer` of Argent, player 1), driven one tick at a time as the
// controller drives it; the units and powers are the 2050 rules. A vehicle within twice the Lancer's range turns the stance on, infantry within its range keeps it off, and the vehicle that then walks in
// takes the primed (double) missile. The first assertion of each test is that the rule chose to act (or not to), and no press the AI makes may be one the sim refuses.
import { describe, expect, it } from 'vitest';
import type { Command, ControllerCtx, ObjectId, SimEvent } from '../../src';
import { createReadonlyView, withDoctrine } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { overwatchOf } from '../../src/combat/overwatch';
import { def, scriptedRng, teamDef } from './harness';
import { u2050World } from '../fixtures/u2050';

const ME = 1; // Argent: the AI
const FOE = 2; // Kiln
const POWER = 'u2050.Ability_LancerOverwatch';
/** The Lancer's missile range, from the rules (the AI turns the stance on within twice this). */
const RANGE = 175;

function game() {
  const w = u2050World(1);
  const view = createReadonlyView(w.world);
  const ai = new AiPlayer(ME, 'normal', withDoctrine(def({ faction: 'u2050.FactionArgent', teams: [teamDef('Squad', { units: [{ template: 'u2050.Lancer', min: 1, max: 1 }] })] }), ['abilities']));
  const issued: Command[] = [];
  const rng = scriptedRng();
  const ctx = (): ControllerCtx => ({ tick: w.world.tick, world: view, rng, issue: (c) => { issued.push(c); w.world.enqueue(c, 'ai'); }, emit: () => undefined });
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

const press = (c: Command): boolean => c.type === 'specialPower' && c.power === POWER;
const rejected = (g: ReturnType<typeof game>): SimEvent[] => g.events.filter((e) => e.type === 'commandRejected');
/** The power's first reload. */
const READY = 60;

describe('the Lancer rule: Overwatch', () => {
  it('an idle Lancer turns the stance on for a vehicle within one and a quarter times its range, and the vehicle that then walks in takes the primed missile', () => {
    const g = game();
    const l = g.make('u2050.Lancer', ME, 500, 500);
    const h = g.make('u2050.Hauler', FOE, 500, 500 + 1.25 * RANGE - 20); // outside the range, inside one and a quarter times the range
    g.run(READY);
    g.team(l);
    expect(g.until(() => g.issued.some(press), 90), 'the rule gives an Overwatch order').toBe(true);
    expect(g.issued.find(press)!.objects).toEqual([l.id]);
    g.tick(2);
    expect(overwatchOf(l)!.watching()).toBe(true);
    g.tick(120); // primed 90 ticks after the press, with nothing in range to fire at
    expect(overwatchOf(l)!.isPrimed()).toBe(true);
    expect(g.events.filter((e) => e.type === 'weaponFired')).toEqual([]);
    g.world.enqueue({ type: 'move', player: FOE, objects: [h.id], to: { x: 500, y: 500 + 100 } } as never);
    g.tick(300);
    const hits = g.events.filter((e) => e.type === 'damaged' && (e as { victim: number }).victim === h.id) as unknown as { amount: number }[];
    expect(hits.length).toBeGreaterThanOrEqual(2);
    expect(hits[0]!.amount).toBe(110); // the primed missile: double the 55 of a plain one
    expect(hits[1]!.amount).toBe(55);
    expect(rejected(g)).toEqual([]);
  });

  it('infantry within its range keeps the stance off, a vehicle or not (it keeps its guns for the foot soldier)', () => {
    const g = game();
    const l = g.make('u2050.Lancer', ME, 500, 500);
    g.make('u2050.Hauler', FOE, 500, 500 + 1.25 * RANGE - 20);
    g.make('u2050.Tinker', FOE, 500 + 100, 500);
    g.run(READY);
    g.team(l);
    g.tick(150);
    expect(g.issued.some(press)).toBe(false);
    expect(overwatchOf(l)!.watching()).toBe(false);
  });

  it('a vehicle further off than one and a quarter times its range does not turn it on (it is not about to come into reach)', () => {
    const g = game();
    const l = g.make('u2050.Lancer', ME, 500, 500);
    g.make('u2050.Hauler', FOE, 500, 500 + 2 * RANGE - 20); // inside twice the range, where an aircraft would turn it on
    g.run(READY);
    g.team(l);
    g.tick(150);
    expect(g.issued.some(press)).toBe(false);
    expect(overwatchOf(l)!.watching()).toBe(false);
  });

  it('a lone infantryman, however near, does not turn it on', () => {
    const g = game();
    const l = g.make('u2050.Lancer', ME, 500, 500);
    g.make('u2050.Tinker', FOE, 500, 500 + 1.25 * RANGE - 20);
    g.run(READY);
    g.team(l);
    g.tick(150);
    expect(g.issued.some(press)).toBe(false);
  });

  it('a vehicle beyond twice the range turns a stance that is on off again, and one inside it does not', () => {
    const g = game();
    const l = g.make('u2050.Lancer', ME, 500, 300);
    const h = g.make('u2050.Hauler', FOE, 500, 300 + 1.25 * RANGE - 20);
    g.run(READY);
    g.team(l);
    expect(g.until(() => overwatchOf(l)!.watching(), 120)).toBe(true);
    g.world.enqueue({ type: 'move', player: FOE, objects: [h.id], to: { x: 500, y: 300 + 1.7 * RANGE } } as never);
    g.tick(200);
    expect(overwatchOf(l)!.watching(), 'a vehicle inside twice the range keeps it on').toBe(true);
    g.world.enqueue({ type: 'move', player: FOE, objects: [h.id], to: { x: 500, y: 300 + 2 * RANGE + 200 } } as never);
    expect(g.until(() => !overwatchOf(l)!.watching(), 600), 'with the vehicle gone it comes off').toBe(true);
    expect(rejected(g)).toEqual([]);
  });
});
