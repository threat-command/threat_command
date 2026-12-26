// The Mantis's Perch rule and the Shrike's trip to the Mesh (aiplayer/doctrine/abilities.ts, FI-6a-9, docs/components/perch.md). The AI is the real one (`AiPlayer` of Argent, player 1), driven one tick at
// a time as the controller drives it; the units and powers are the 2050 rules. The first assertion of each test is that the rule chose to act, and no press the AI makes may be one the sim refuses.
import { describe, expect, it } from 'vitest';
import type { Command, ControllerCtx, ObjectId, SimEvent } from '../../src';
import { createReadonlyView, withDoctrine } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { jetControlOf } from '../../src/ai/jet';
import { def, scriptedRng, teamDef } from './harness';
import { u2050World } from '../fixtures/u2050';

const ME = 1; // Argent: the AI
const FOE = 2; // Kiln
const PERCH = 'u2050.Ability_MantisPerch';

function game(unit: string) {
  const w = u2050World(1);
  const view = createReadonlyView(w.world);
  const ai = new AiPlayer(ME, 'normal', withDoctrine(def({ faction: 'u2050.FactionArgent', teams: [teamDef('Squad', { units: [{ template: unit, min: 1, max: 1 }] })] }), ['abilities']));
  const issued: Command[] = [];
  const aiEvents: { type: string; player?: number; rule?: string; source?: number }[] = [];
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
  return { ...w, ai, issued, events, aiEvents, tick, team, until, rng };
}

const perchPress = (c: Command): boolean => c.type === 'specialPower' && c.power === PERCH;
const rejected = (g: ReturnType<typeof game>): SimEvent[] => g.events.filter((e) => e.type === 'commandRejected');
/** The Mantis's power is ready (the reload is 1 s) and its jet is airborne. */
const READY = 120;

describe('the Mantis rule: Perch', () => {
  it('an idle Mantis with no enemy in sight perches where it hovers, and the sim lands it', () => {
    const g = game('u2050.Mantis');
    const m = g.make('u2050.Mantis', ME, 500, 500);
    g.run(READY);
    g.team(m);
    expect(g.until(() => g.issued.some(perchPress), 90), 'the rule gives a Perch order').toBe(true);
    expect(g.issued.find(perchPress)!.objects).toEqual([m.id]);
    expect(g.until(() => jetControlOf(m)!.isFieldLanded(), 400)).toBe(true);
    expect(m.layer).toBe('ground');
    expect(rejected(g)).toEqual([]);
  });

  it('a perched Mantis stays down: the rule does not press the toggle again and lift it', () => {
    const g = game('u2050.Mantis');
    const m = g.make('u2050.Mantis', ME, 500, 500);
    g.run(READY);
    g.team(m);
    g.until(() => jetControlOf(m)!.isFieldLanded(), 500);
    const presses = g.issued.filter(perchPress).length;
    g.tick(300);
    expect(g.issued.filter(perchPress)).toHaveLength(presses);
    expect(jetControlOf(m)!.isFieldLanded()).toBe(true);
    expect(rejected(g)).toEqual([]);
  });

  it('holds while an enemy anti-air stands within the perched range plus 100', () => {
    const g = game('u2050.Mantis');
    const m = g.make('u2050.Mantis', ME, 500, 500);
    g.make('u2050.Lumen', FOE, 500, 750); // an anti-air laser 250 away: inside 160 x 1.4 + 100
    g.run(READY);
    g.team(m);
    g.tick(150);
    expect(g.issued.some(perchPress)).toBe(false);
    expect(jetControlOf(m)!.isFieldLanded()).toBe(false);
  });

  it('does not hold for an enemy anti-air that is far beyond the margin', () => {
    const g = game('u2050.Mantis');
    const m = g.make('u2050.Mantis', ME, 500, 500);
    g.make('u2050.Lumen', FOE, 500, 1100); // 600 away
    g.run(READY);
    g.team(m);
    expect(g.until(() => g.issued.some(perchPress), 90)).toBe(true);
  });
});

describe('the Shrike rule: the trip to the Mesh', () => {
  /** A Shrike in the air with its clip empty, an own Command Hub (the Mesh) 600 away and a power plant for it. */
  const emptyShrike = () => {
    const g = game('u2050.Shrike');
    g.make('u2050.FusionPlant', ME, 100, 100);
    const hub = g.make('u2050.CommandHub', ME, 900, 500);
    const s = g.make('u2050.Shrike', ME, 300, 500);
    g.run(120);
    (s.slots.weapons as unknown as { setClipPercentFull(slot: string, p: number, instantly: boolean): void }).setClipPercentFull('primary', 0, true);
    g.team(s);
    return { g, s, hub };
  };

  it('an empty Shrike is sent to the Mesh, never home, and reloads there', () => {
    const { g, s, hub } = emptyShrike();
    const ammo = (): number => (s.slots.weapons as unknown as { ammoOf(slot: string): { remaining: number } }).ammoOf('primary').remaining;
    expect(ammo()).toBe(0);
    expect(g.until(() => g.issued.some((c) => c.type === 'move' && c.objects.includes(s.id)), 90), 'the rule orders a move').toBe(true);
    const move = g.issued.find((c) => c.type === 'move' && c.objects.includes(s.id)) as Extract<Command, { type: 'move' }>;
    expect(Math.hypot(move.to.x - hub.pos.x, move.to.y - hub.pos.y)).toBeLessThan(1);
    expect(g.until(() => ammo() >= 1, 1500), 'it regains a round in the Mesh').toBe(true);
    expect(s.layer).toBe('air');
    expect(rejected(g)).toEqual([]);
    // the trip is told once as an `aiRule` event (the faction-use gate counts rules that are not powers), at the tick of the order
    const told = g.aiEvents.filter((e) => e.type === 'aiRule');
    expect(told).toHaveLength(1);
    expect(told[0]).toMatchObject({ type: 'aiRule', player: ME, rule: 'meshRefill', source: s.id });
  });

  it('with no Mesh node of its own, the empty Shrike is left where it is (no order, no flight home)', () => {
    const g = game('u2050.Shrike');
    const s = g.make('u2050.Shrike', ME, 300, 500);
    g.run(120);
    (s.slots.weapons as unknown as { setClipPercentFull(slot: string, p: number, instantly: boolean): void }).setClipPercentFull('primary', 0, true);
    g.team(s);
    g.tick(150);
    expect(g.issued.some((c) => c.type === 'move' && c.objects.includes(s.id))).toBe(false);
    expect(g.aiEvents.filter((e) => e.type === 'aiRule')).toEqual([]);
    expect(s.layer).toBe('air');
  });
});
