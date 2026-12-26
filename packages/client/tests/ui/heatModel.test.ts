// Kiln's heat bar as the person reads it (docs/plans/2050-faction-identity.md 4.2; src/ui/heatModel.ts): the snapshot byte, the tier colour steps, and the panel's words.
import { describe, expect, it } from 'vitest';
import { heatGroupLine, heatReadout, heatTier, heatTone, heatToneRgb, unpackHeat } from '../../src/ui/heatModel';
import type { HeatFacts } from '../../src/ui/heatModel';

/** The shipped Kiln numbers (tools/content/archetypes/components.json `heat`, abilities.json `heat` rows). */
const KILN: HeatFacts = { tiers: [0.25, 0.5, 0.75], bonus: [10, 20, 30], resume: 0.5, burn: 10, coolantFactor: 0.5 };

describe('the snapshot heat byte', () => {
  it('is no heat at 0, the percent of the cap plus one, and 128 on top while overheated', () => {
    expect(unpackHeat(0)).toBeNull();
    expect(unpackHeat(1)).toEqual({ fill: 0, over: false });
    expect(unpackHeat(65)).toEqual({ fill: 0.64, over: false });
    expect(unpackHeat(101)).toEqual({ fill: 1, over: false });
    // overheated and cooling: 80 percent of the cap
    expect(unpackHeat(128 + 81)).toEqual({ fill: 0.8, over: true });
  });
});

describe('the tier steps', () => {
  it('counts the tiers reached, and an overheated object fires at the top one', () => {
    expect(heatTier({ fill: 0.2, over: false }, KILN.tiers)).toBe(0);
    expect(heatTier({ fill: 0.25, over: false }, KILN.tiers)).toBe(1);
    expect(heatTier({ fill: 0.6, over: false }, KILN.tiers)).toBe(2);
    expect(heatTier({ fill: 0.99, over: false }, KILN.tiers)).toBe(3);
    expect(heatTier({ fill: 0.55, over: true }, KILN.tiers)).toBe(3);
  });

  it('colours each step, and red only for the overheat', () => {
    expect([0, 0.3, 0.5, 0.8].map((fill) => heatTone({ fill, over: false }, KILN.tiers))).toEqual(['cool', 'warm', 'hot', 'max']);
    expect(heatTone({ fill: 0.6, over: true }, KILN.tiers)).toBe('over');
    expect(heatToneRgb('warm').map((c) => Math.round(c * 255))).toEqual([0xf2, 0xc4, 0x43]);
    expect(heatToneRgb('over').map((c) => Math.round(c * 255))).toEqual([0xf0, 0x47, 0x3a]);
  });
});

describe('the panel line', () => {
  it('says nothing beyond the percent while cold, then the extra damage of the tier reached', () => {
    expect(heatReadout({ fill: 0.1, over: false }, KILN, { coolant: false })).toMatchObject({ value: '10%', note: '', tone: 'cool', resume: null, coolant: false, ticks: [0.25, 0.5, 0.75] });
    expect(heatReadout({ fill: 0.64, over: false }, KILN, { coolant: false })).toMatchObject({ value: '64%', note: '+20% damage', tone: 'hot' });
    expect(heatReadout({ fill: 0.8, over: false }, KILN, null).note).toBe('+30% damage');
  });

  it('while overheated: burning until the cool-down point, which the bar marks', () => {
    const r = heatReadout({ fill: 0.9, over: true }, KILN, { coolant: false });
    expect(r).toMatchObject({ note: 'Burning until 50%', tone: 'over', resume: 0.5, over: true });
    expect(r.title).toBe('Overheated: it takes 10 damage a second, and the heat units close to it take part of that, until it cools to 50%.');
  });

  it('names Coolant for the person\'s own unit and halves the burn it quotes; another player\'s upgrades are not told', () => {
    const mine = heatReadout({ fill: 1, over: true }, KILN, { coolant: true });
    expect(mine.coolant).toBe(true);
    expect(mine.title).toBe('Overheated: it takes 5 damage a second, and the heat units close to it take part of that, until it cools to 50%. Coolant halves the burn.');
    expect(heatReadout({ fill: 1, over: true }, KILN, null).coolant).toBe(false);
  });

  it('a group counts its overheated units, and says nothing when none is', () => {
    expect(heatGroupLine([{ fill: 0.4, over: false }, { fill: 1, over: true }, { fill: 0.7, over: true }])).toBe('2 of 3 overheated');
    expect(heatGroupLine([{ fill: 0.4, over: false }])).toBeNull();
    expect(heatGroupLine([])).toBeNull();
  });
});
