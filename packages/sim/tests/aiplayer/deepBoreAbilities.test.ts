// The Kiln Fusion Silo's Deep Bore rule (aiplayer/doctrine/deepBore.ts, FI-7 S2, docs/components/bore.md). The AI is the real one (`AiPlayer` of Kiln, player 2), driven one tick at a time as the
// controller drives it; the structures and the powers are the 2050 rules. The first assertion is that the rule chose to press, and no press the AI makes may be one the sim refuses.
import { describe, expect, it } from 'vitest';
import type { Command, ControllerCtx, SimEvent } from '../../src';
import { createReadonlyView, withDoctrine } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { hasStatus } from '../../src/core/status';
import { def, scriptedRng } from './harness';
import { u2050World } from '../fixtures/u2050';

const ME = 2; // Kiln: the AI
const FOE = 1; // Argent
const POWER = 'u2050.Power_DeepBore';

/** The power's reload is zeroed in memory (its real 300 s would outlast these scenes); nothing else about the content changes. */
const instantReload = (files: Parameters<NonNullable<Parameters<typeof u2050World>[1]>>[0]): void => {
  const power = (files.specialPowers!.entries as { id: string; reloadMs: number }[]).find((p) => p.id === POWER)!;
  power.reloadMs = 0;
};

function game() {
  const w = u2050World(1, instantReload);
  const view = createReadonlyView(w.world);
  const ai = new AiPlayer(ME, 'normal', withDoctrine(def({ faction: 'u2050.FactionKiln' }), ['abilities']));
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
  return { ...w, ai, issued, events, tick, until };
}

const press = (c: Command): c is Extract<Command, { type: 'specialPower' }> => c.type === 'specialPower' && c.power === POWER;
const rejected = (events: SimEvent[]): SimEvent[] => events.filter((e) => e.type === 'commandRejected');

/** A Kiln silo at (300, 1000) with its furnace beside it (the power), and the Argent structures the test places. */
function scene(foes: (g: ReturnType<typeof game>) => void) {
  const g = game();
  const silo = g.make('u2050.FusionSilo', ME, 300, 1000);
  g.make('u2050.FusionFurnace', ME, 300, 1160);
  foes(g);
  g.run(60);
  return { g, silo };
}

describe('the Deep Bore rule: the line that collapses the most enemy structure value', () => {
  it('draws the line through the production row (two Foundries, 3600) over the lone Depot (1700) on another line, and the sim accepts it', () => {
    const { g, silo } = scene((gg) => {
      gg.make('u2050.Foundry', FOE, 900, 1000);
      gg.make('u2050.Foundry', FOE, 1100, 1000);
      gg.make('u2050.Depot', FOE, 1000, 1400);
    });
    expect(g.until(() => g.issued.some(press), 150), 'the rule gives a line order').toBe(true);
    const c = g.issued.find(press)!;
    expect(c.objects).toEqual([silo.id]);
    // the line lies along y = 1000 from the silo's side, through both Foundries and not through the Depot's row at y = 1400
    expect(c.pos!.y).toBe(1000);
    expect(c.to!.y).toBe(1000);
    expect(c.pos!.x).toBeLessThan(c.to!.x);
    expect(Math.min(c.pos!.x, c.to!.x)).toBeLessThanOrEqual(900);
    expect(Math.max(c.pos!.x, c.to!.x)).toBeGreaterThanOrEqual(1100);
    expect(c.to!.x - c.pos!.x).toBeLessThanOrEqual(1200);
    g.tick(4);
    expect(rejected(g.events)).toEqual([]);
    expect(g.events.some((e) => e.type === 'specialPowerFired')).toBe(true);
  });

  it('still requests Deep Bore from a silenced silo because it is a player power', () => {
    const { g, silo } = scene((gg) => {
      gg.make('u2050.Foundry', FOE, 900, 1000);
      gg.make('u2050.Foundry', FOE, 1100, 1000);
    });
    const hush = g.make('u2050.Hush', FOE, 300, 840);
    g.run(1801);
    g.world.enqueue({ type: 'specialPower', player: FOE, objects: [hush.id], power: 'u2050.Ability_HushPulse' });
    g.run(1);
    expect(hasStatus(silo.status, 'silenced')).toBe(true);
    g.tick(16);
    expect(hasStatus(silo.status, 'silenced')).toBe(true);
    expect(g.issued.filter(press)).toMatchObject([{ objects: [silo.id] }]);
    expect(g.events.filter((e) => e.type === 'specialPowerFired' && e.power === POWER)).toHaveLength(1);
    expect(rejected(g.events)).toEqual([]);
  });

  it('stays quiet while the enemy structure value a line could collapse is below 3000 (a Depot and a Camp: 2125)', () => {
    const { g } = scene((gg) => {
      gg.make('u2050.Depot', FOE, 900, 1000);
      gg.make('u2050.Camp', FOE, 1100, 1000);
    });
    g.tick(200);
    expect(g.issued.some(press)).toBe(false);
    expect(g.events.some((e) => e.type === 'specialPowerFired')).toBe(false);
  });

  // Two rows of equal structure value (two Foundries each, 3600): row A along y = 1000, row B on the 45 degree ray from the silo. The Foundries are created A first, so A wins a tie.
  const rows = (gg: ReturnType<typeof game>): void => {
    gg.make('u2050.Foundry', FOE, 900, 1000);
    gg.make('u2050.Foundry', FOE, 1100, 1000);
    gg.make('u2050.Foundry', FOE, 900, 1600);
    gg.make('u2050.Foundry', FOE, 1100, 1800);
  };
  const lineOf = (c: Extract<Command, { type: 'specialPower' }>): number => (c.to!.y - c.pos!.y) / (c.to!.x - c.pos!.x);

  it('with two rows of equal building value, takes the row the enemy soldiers and tanks stand on (the bore takes a fifth of their health)', () => {
    const { g } = scene((gg) => {
      rows(gg);
      for (const [x, y] of [[1000, 1700], [1040, 1740], [960, 1660], [1080, 1780]] as const) gg.make('u2050.Sabre', FOE, x!, y!);
    });
    expect(g.until(() => g.issued.some(press), 200)).toBe(true);
    const c = g.issued.find(press)!;
    expect(lineOf(c)).toBeCloseTo(1, 5); // row B, the diagonal; row A (the tie winner without the units) is flat
    g.tick(4);
    expect(rejected(g.events)).toEqual([]);
  });

  it('keeps the tie in favour of the first row when no unit stands on either', () => {
    const { g } = scene(rows);
    expect(g.until(() => g.issued.some(press), 200)).toBe(true);
    expect(lineOf(g.issued.find(press)!)).toBeCloseTo(0, 5);
  });

  it('shuns a row its own units stand on (the bore takes a fifth of their health too)', () => {
    const { g } = scene((gg) => {
      rows(gg);
      for (const [x, y] of [[1000, 1000], [1040, 1000], [960, 1000], [1080, 1000]] as const) gg.make('u2050.Sabre', ME, x!, y!);
    });
    expect(g.until(() => g.issued.some(press), 200)).toBe(true);
    expect(lineOf(g.issued.find(press)!)).toBeCloseTo(1, 5);
  });
});
