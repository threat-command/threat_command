// The Comet's line-run rule (aiplayer/doctrine/abilities.ts, FI-6a-10, docs/components/line-run.md). The AI is the real one (`AiPlayer` of Argent, player 1), driven one tick at a time as the
// controller drives it; the units and powers are the 2050 rules. The first assertion of each test is that the rule chose to press, and no press the AI makes may be one the sim refuses.
import { describe, expect, it } from 'vitest';
import type { Command, ControllerCtx, ObjectId, SimEvent } from '../../src';
import { createReadonlyView, withDoctrine } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { def, scriptedRng, teamDef } from './harness';
import { u2050World } from '../fixtures/u2050';

const ME = 1; // Argent: the AI
const FOE = 2; // Kiln
const POWER = 'u2050.Ability_CometLineRun';

function game() {
  const w = u2050World(1);
  const view = createReadonlyView(w.world);
  const ai = new AiPlayer(ME, 'normal', withDoctrine(def({ faction: 'u2050.FactionArgent', teams: [teamDef('Squad', { units: [{ template: 'u2050.Comet', min: 1, max: 1 }] })] }), ['abilities']));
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

const press = (c: Command): c is Extract<Command, { type: 'specialPower' }> => c.type === 'specialPower' && c.power === POWER;
const rejected = (g: ReturnType<typeof game>): SimEvent[] => g.events.filter((e) => e.type === 'commandRejected');

/** A Comet at (300, 1000) on a team, and six Kiln Camps in a row at (1000..1400, 1000), a foe cluster (the one made first, at 1240, seeds it; 6 x 425 credits). */
function scene(extra?: (g: ReturnType<typeof game>) => void) {
  const g = game();
  const comet = g.make('u2050.Comet', ME, 300, 1000);
  for (const x of [1240, 1000, 1080, 1160, 1320, 1400]) g.make('u2050.Camp', FOE, x, 1000);
  extra?.(g);
  g.run(60);
  g.team(comet);
  return { g, comet };
}

describe('the Comet rule: line run', () => {
  it('draws a line through the foe cluster from 200 short of it, 400 long, and the sim accepts it', () => {
    const { g, comet } = scene();
    expect(g.until(() => g.issued.some(press), 120), 'the rule gives a line order').toBe(true);
    const c = g.issued.find(press)!;
    expect(c.objects).toEqual([comet.id]);
    // the cluster is seeded at the first Camp made (1240, 1000); the AI's headquarters is taken as the Comet's own spot, due west, so the line runs along y = 1000 from x = 1040 to x = 1440
    const len = Math.hypot(c.to!.x - c.pos!.x, c.to!.y - c.pos!.y);
    expect(len).toBeGreaterThan(399.99);
    expect(len).toBeLessThan(400.01);
    // 200 short of the seed Camp (1240, 1000), then through it: A is 200 from it and the seed is the middle of the line (the Comet, the stand-in headquarters, has drifted a little off due west)
    expect(Math.hypot(c.pos!.x - 1240, c.pos!.y - 1000)).toBeGreaterThan(199.99);
    expect(Math.hypot(c.pos!.x - 1240, c.pos!.y - 1000)).toBeLessThan(200.01);
    expect(Math.hypot(c.to!.x - 1240, c.to!.y - 1000)).toBeLessThan(200.01);
    g.tick(4);
    expect(rejected(g)).toEqual([]);
    expect(g.events.some((e) => e.type === 'specialPowerFired')).toBe(true);
  });

  it('holds when the foe value on the drop points is below the threshold (one cheap object)', () => {
    const g = game();
    const comet = g.make('u2050.Comet', ME, 300, 1000);
    g.make('u2050.Mason', FOE, 1160, 1000);
    g.run(60);
    g.team(comet);
    g.tick(150);
    expect(g.issued.some(press)).toBe(false);
  });

  it('holds when the own value on the drop points outweighs the foes (twice over)', () => {
    const { g } = scene((gg) => {
      for (const x of [1000, 1080, 1160, 1240, 1320, 1400]) for (const y of [1020, 1060]) gg.make('u2050.Camp', ME, x, y);
    });
    g.tick(150);
    expect(g.issued.some(press)).toBe(false);
  });

  it('draws nothing from the logic stream when it holds: the stream is where a game with no foe at all leaves it', () => {
    const left = (withFoe: boolean): number[] => {
      const g = game();
      const comet = g.make('u2050.Comet', ME, 300, 1000);
      if (withFoe) g.make('u2050.Mason', FOE, 1160, 1000);
      g.run(60);
      g.team(comet);
      g.rng.queue.push(1, 2, 3, 4, 5, 6, 7, 8);
      g.tick(100);
      expect(g.issued.some(press)).toBe(false);
      return g.rng.queue;
    };
    expect(left(true)).toEqual(left(false));
  });
});
