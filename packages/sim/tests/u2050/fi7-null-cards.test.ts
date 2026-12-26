// FI-7 N: the Null Directive's power cards Lean Draw and Overclock (Reroute went 2026-11-25) (docs/components/null-cards.md, docs/plans/2050-fi7-powers.md section 4 N) on the committed 2050 rules. The economy
// keeps the raw totals in `PlayerState.powerCards` while an effect runs and writes the effective ones to `energyProduction` / `energyConsumption`; these tests pin that accounting with
// hard-coded numbers. Core 4 out, Reactor 6 out, Fabricator 1 in (a structure's draw), Stalker 2 in, Mite 1 in (a unit's draw); brown-out tiers 1 any deficit, 2 from 4, 3 from 8.
// Scenario proof of each card (timing, the Sentinel, a checkpoint inside each): tools/content/tests/fi7-null-cards.scenario.test.ts.
import { describe, expect, it } from 'vitest';
import { compileContent, rulesetFromFiles } from '../../src';
import { partsU2050 } from '../../src/parts/u2050';
import { loadU2050Files } from '../fixtures/u2050';
import { ND, ndWorld } from '../fixtures/u2050Nd';
import type { NdWorld } from '../fixtures/u2050Nd';

const S = (n: string): string => `u2050.Science_${n}`;
const P = (n: string): string => `u2050.Power_${n}`;
const me = (w: NdWorld) => w.world.players[ND]!;
const eco = (w: NdWorld) => w.world.services.economy;

/** A Core (4 out), a Fabricator (1 in) and three Stalkers (2 in each): demand 7, supply 4, a deficit of 3 (tier 1). */
function lean() {
  const w = ndWorld(1);
  const core = w.make('u2050.Core', ND, 100, 100);
  w.make('u2050.Fabricator', ND, 100, 300);
  const stalkers = [0, 1, 2].map((i) => w.make('u2050.Stalker', ND, 300 + 40 * i, 100));
  w.make('u2050.CommandBunker', 2, 2500, 2500);
  return { w, core, stalkers };
}

/** The card's button on the Core, pressed as a player does: buy the science (the card's wrapper), then the `specialPower` command. */
function press(w: NdWorld, core: { id: number }, card: string, science: string = S(card)): void {
  w.world.enqueue({ type: 'purchaseScience', player: ND, science });
  w.run(2);
  w.world.enqueue({ type: 'specialPower', player: ND, objects: [core.id], power: P(card) });
  w.run(1);
}

describe('Lean Draw', () => {
  it('started, it halves the units\' draw and leaves a structure\'s: demand 7 to 4, no deficit; it ends on the 1800th tick after the start', () => {
    const { w, core } = lean();
    expect([me(w).energyConsumption, me(w).energyProduction, me(w).brownoutTier]).toEqual([7, 4, 1]);
    const t = w.world.tick;
    expect(eco(w).startPowerCard(ND, 'leanDraw', 60, 0)).toBe(true);
    expect([me(w).energyConsumption, me(w).energyProduction, me(w).brownoutTier, me(w).brownOut]).toEqual([4, 4, 0, false]);
    expect(me(w).powerCards).toMatchObject({ leanUntil: t + 1800, rawConsumption: 7, unitDraw: 6 });
    w.run(1799); // through tick t + 1799
    expect(me(w).energyConsumption).toBe(4);
    w.run(1);
    expect(w.world.tick).toBe(t + 1800);
    expect([me(w).energyConsumption, me(w).brownoutTier]).toEqual([7, 1]);
    expect(me(w).powerCards, 'the record goes with the last effect').toBeUndefined();
  });

  it('an odd unit draw is halved rounding down on the sum: three Mites (1 each) give demand 3 - 1 = 2', () => {
    const w = ndWorld(1);
    w.make('u2050.Core', ND, 100, 100);
    for (let i = 0; i < 3; i++) w.make('u2050.Mite', ND, 300 + 40 * i, 100);
    expect(me(w).energyConsumption).toBe(3);
    eco(w).startPowerCard(ND, 'leanDraw', 60, 0);
    expect(me(w).energyConsumption).toBe(2);
  });

  it('a unit that joins during the effect counts for it, and a unit that dies leaves it: the demand follows both', () => {
    const { w, stalkers } = lean();
    eco(w).startPowerCard(ND, 'leanDraw', 60, 0);
    expect(me(w).energyConsumption).toBe(4);
    const late = w.start('u2050.Stalker', ND, 500, 100);
    expect(me(w).energyConsumption, 'an unfinished unit draws nothing').toBe(4);
    w.world.completeConstruction(late, null); // raw 9, units 8, half 4 (the object's parts start on the next tick)
    w.run(1);
    expect(me(w).energyConsumption).toBe(5);
    w.world.destroy(stalkers[0]!.id); // raw 7, units 6, half 3
    w.run(1);
    expect(me(w).energyConsumption).toBe(4);
    expect(me(w).powerCards).toMatchObject({ rawConsumption: 7, unitDraw: 6 });
  });

  it('a second press while it runs keeps the later end and does not halve twice', () => {
    const { w } = lean();
    eco(w).startPowerCard(ND, 'leanDraw', 60, 0);
    w.run(600);
    eco(w).startPowerCard(ND, 'leanDraw', 60, 0);
    expect(me(w).energyConsumption).toBe(4);
    expect(me(w).powerCards!.leanUntil).toBe(w.world.tick + 1800);
  });
});

describe('the command path', () => {
  it('a player who buys Lean Draw and presses it on the Core gets the halved draw; the effect has a record', () => {
    const { w, core } = lean();
    press(w, core, 'LeanDraw', 'u2050.Science_Card_Standard_R2_LeanDraw'); // N9: the power is bought as the Standard ladder's rank 2 card
    expect([me(w).energyConsumption, me(w).brownoutTier]).toEqual([4, 0]);
    expect(me(w).powerCards).toBeDefined();
  });
});

describe('Overclock', () => {
  /** A Core (4), a Reactor (6), a Fabricator (1 in) and four Stalkers (8 in): 10 out, 9 in, no deficit. */
  function plants() {
    const w = ndWorld(1);
    const core = w.make('u2050.Core', ND, 100, 100);
    w.make('u2050.Reactor', ND, 100, 300);
    w.make('u2050.Fabricator', ND, 100, 500);
    for (let i = 0; i < 4; i++) w.make('u2050.Stalker', ND, 260 + 40 * i, 100);
    return { w, core };
  }

  it('doubles the output for 900 ticks, then the plants read 0 for 450, then the plain total is back', () => {
    const { w } = plants();
    expect([me(w).energyProduction, me(w).energyConsumption, me(w).brownoutTier]).toEqual([10, 9, 0]);
    eco(w).startPowerCard(ND, 'overclock', 30, 15);
    expect([me(w).energyProduction, me(w).energyConsumption, me(w).brownoutTier]).toEqual([20, 9, 0]);
    w.run(899);
    expect(me(w).energyProduction, 'doubled through the last tick of the 30 s').toBe(20);
    w.run(1);
    expect([me(w).energyProduction, me(w).energyConsumption, me(w).brownoutTier], 'plants offline at 30 s').toEqual([0, 9, 3]);
    w.run(449);
    expect(me(w).energyProduction, 'still offline on the last tick of the 15 s').toBe(0);
    w.run(1);
    expect([me(w).energyProduction, me(w).brownoutTier, me(w).brownOut], 'back at 45 s').toEqual([10, 0, false]);
    expect(me(w).powerCards).toBeUndefined();
  });

  it('a plant that finishes during the effect counts doubled, one that finishes during the offline time counts from its end, and one that is lost keeps nothing', () => {
    const { w } = plants();
    const early = w.start('u2050.Reactor', ND, 200, 300);
    const late = w.start('u2050.Reactor', ND, 300, 300);
    eco(w).startPowerCard(ND, 'overclock', 30, 15);
    w.world.completeConstruction(early, null); // raw 16
    w.run(1);
    expect(me(w).energyProduction).toBe(32);
    w.run(899); // into the offline time (tick 900)
    expect(me(w).energyProduction).toBe(0);
    w.world.completeConstruction(late, null); // raw 22, still offline
    w.run(1);
    expect(me(w).energyProduction).toBe(0);
    expect(me(w).powerCards).toMatchObject({ rawProduction: 22 });
    w.world.destroy(early.id); // raw 16
    w.run(449); // tick 1350
    expect(me(w).energyProduction, 'the plain total of the plants that are left').toBe(16);
  });

  it('is refused while the last Overclock or its offline time runs, and works again after; the other cards are not refused by it', () => {
    const { w } = plants();
    expect(eco(w).startPowerCard(ND, 'overclock', 30, 15)).toBe(true);
    w.run(100);
    expect(eco(w).startPowerCard(ND, 'overclock', 30, 15), 'during the doubling').toBe(false);
    w.run(800);
    expect(me(w).energyProduction).toBe(0);
    expect(eco(w).startPowerCard(ND, 'overclock', 30, 15), 'during the offline time').toBe(false);
    w.run(600);
    expect(me(w).powerCards).toBeUndefined();
    expect(eco(w).startPowerCard(ND, 'overclock', 30, 15), 'after the offline time').toBe(true);
    expect(me(w).energyProduction).toBe(20);
  });

  it('works through the command: a player who has not bought the card cannot press it', () => {
    const { w, core } = plants();
    w.world.enqueue({ type: 'specialPower', player: ND, objects: [core.id], power: P('Overclock') });
    w.run(3);
    expect(me(w).powerCards, 'no science, no effect').toBeUndefined();
    expect(me(w).energyProduction).toBe(10);
  });
});

describe('save and load', () => {
  const copy = (w: NdWorld): ReturnType<NdWorld['world']['checkpoint']> => JSON.parse(JSON.stringify(w.world.checkpoint())) as ReturnType<NdWorld['world']['checkpoint']>;
  /** The same scene the checkpoint was taken in, made again and restored into. */
  function restoredInto(saved: ReturnType<NdWorld['world']['checkpoint']>): NdWorld {
    const b = ndWorld(1);
    b.make('u2050.Core', ND, 100, 100);
    b.make('u2050.Reactor', ND, 100, 300);
    b.make('u2050.Fabricator', ND, 100, 500);
    for (let i = 0; i < 4; i++) b.make('u2050.Stalker', ND, 260 + 40 * i, 100);
    b.world.restore(saved as never);
    return b;
  }
  const scene = () => {
    const w = ndWorld(1);
    w.make('u2050.Core', ND, 100, 100);
    w.make('u2050.Reactor', ND, 100, 300);
    w.make('u2050.Fabricator', ND, 100, 500);
    for (let i = 0; i < 4; i++) w.make('u2050.Stalker', ND, 260 + 40 * i, 100);
    return w;
  };

  it('a checkpoint inside the doubling restores to the same hash, and both worlds then go offline and come back together', () => {
    const w = scene();
    eco(w).startPowerCard(ND, 'overclock', 30, 15);
    eco(w).startPowerCard(ND, 'leanDraw', 60, 0);
    w.run(300);
    const b = restoredInto(copy(w));
    expect(b.world.hash()).toBe(w.world.hash());
    expect(me(b).powerCards).toMatchObject({ overclockUntil: 900, offlineUntil: 1350, leanUntil: 1800 });
    for (const at of [599, 1, 449, 800]) {
      w.run(at);
      b.run(at);
      expect([me(b).energyProduction, me(b).energyConsumption]).toEqual([me(w).energyProduction, me(w).energyConsumption]);
      expect(b.world.hash()).toBe(w.world.hash());
    }
  });

  it('a save without the cards record is caught: the restored world is not the saved one (the effect would never end, or never have begun)', () => {
    const w = scene();
    eco(w).startPowerCard(ND, 'overclock', 30, 15);
    w.run(300);
    const omitted = JSON.parse(JSON.stringify(w.world.checkpoint({ omit: { match: (v: object) => v === w.world.players[ND], field: 'powerCards' } }))) as ReturnType<typeof w.world.checkpoint>;
    let differs = false;
    try {
      const b = restoredInto(omitted);
      differs = b.world.hash() !== w.world.hash();
    } catch {
      differs = true;
    }
    expect(differs, 'a save that leaves out powerCards must not restore to the same hash').toBe(true);
  });
});

describe('the factory exists only for content that configures the component', () => {
  it('the committed rules have it (on the Core); with no object carrying it, the world builds none', () => {
    const files = loadU2050Files();
    expect(partsU2050(compileContent(rulesetFromFiles(files))).factories.map((f) => f.type)).toContain('power.nullCard');
    for (const o of files['objects']!.entries as { components: { type: string }[] }[]) o.components = o.components.filter((c) => c.type !== 'power.nullCard');
    expect(partsU2050(compileContent(rulesetFromFiles(files))).factories.map((f) => f.type)).not.toContain('power.nullCard');
  });
});
