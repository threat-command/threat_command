// Audit root cause 7: the art a match needs is fetched on the load screen, not streamed mid-match. `preloadPlan` picks it from the rules.
import { describe, expect, it } from 'vitest';
import { preloadPlan, PRELOAD_BUDGET_BYTES, scenarioArtTemplates } from '../src/content/preload';
import type { PreloadInput } from '../src/content/preload';

const MB = 1_000_000;
const rules = {
  factions: [
    { id: 'f.A', startingBuilding: 'a.Hub', startingUnits: ['a.Builder'] },
    { id: 'f.K', startingBuilding: 'k.Hub', startingUnits: ['k.Builder'] },
  ],
  objects: [
    { id: 'a.Hub', commandSet: 'a.HubSet', cost: { money: 0 } },
    { id: 'a.Builder', commandSet: 'a.BuilderSet', cost: { money: 500 } },
    { id: 'a.Plant', commandSet: null, cost: { money: 800 } },
    { id: 'a.Barracks', commandSet: null, cost: { money: 600 } },
    { id: 'a.Tank', commandSet: null, cost: { money: 900 } },
    { id: 'k.Hub', commandSet: null, cost: { money: 0 } },
    { id: 'k.Builder', commandSet: null, cost: { money: 500 } },
  ],
  commandSets: [
    { id: 'a.HubSet', slots: [{ command: 'c.TrainBuilder' }, { command: 'c.Rally' }] },
    { id: 'a.BuilderSet', slots: [{ command: 'c.BuildPlant' }, { command: 'c.BuildBarracks' }, { command: 'c.BuildTank' }] },
  ],
  commands: [
    { id: 'c.TrainBuilder', action: 'unitBuild', object: 'a.Builder' },
    { id: 'c.Rally', action: 'setRallyPoint', object: null },
    { id: 'c.BuildPlant', action: 'dozerConstruct', object: 'a.Plant' },
    { id: 'c.BuildBarracks', action: 'dozerConstruct', object: 'a.Barracks' },
    { id: 'c.BuildTank', action: 'unitBuild', object: 'a.Tank' },
  ],
};
const input = (over: Partial<PreloadInput> = {}): PreloadInput => ({
  slotFactions: ['f.A', 'f.K'], ...rules, mapTemplates: ['m.Dock', 'a.Hub'], bytesOf: () => 30 * MB, ...over,
});

describe('preloadPlan', () => {
  it('always loads every player\'s start building and units and the map\'s objects, once each, first', () => {
    const plan = preloadPlan(input({ budget: 0 }));
    expect(plan.always).toEqual(['a.Hub', 'a.Builder', 'k.Hub', 'k.Builder', 'm.Dock']);
    expect(plan.tierOne).toEqual([]);
    expect(plan.templates).toEqual(plan.always);
  });

  it('adds what the start objects build or train, cheapest first, ignoring commands that build nothing', () => {
    const plan = preloadPlan(input());
    expect(plan.tierOne).toEqual(['a.Barracks', 'a.Plant', 'a.Tank']);
    expect(plan.templates).toEqual([...plan.always, 'a.Barracks', 'a.Plant', 'a.Tank']);
    expect(plan.streamed).toEqual([]);
  });

  it('stops at the byte budget and leaves the rest to stream; a template whose group is already counted is free', () => {
    const budgeted = preloadPlan(input({ budget: 70 * MB }));
    expect(budgeted.tierOne).toEqual(['a.Barracks', 'a.Plant']);
    expect(budgeted.streamed).toEqual(['a.Tank']);
    const shared = preloadPlan(input({ budget: 0, groupOf: (t) => (t === 'a.Tank' || t === 'a.Hub' ? 'g.shared' : t) }));
    expect(shared.tierOne).toEqual(['a.Tank']); // its group is the Hub's, already loaded
  });

  it('skips a faction the rules do not know and a start with no building', () => {
    const plan = preloadPlan(input({ slotFactions: ['f.A', 'f.Nope'], budget: 0 }));
    expect(plan.always).toEqual(['a.Hub', 'a.Builder', 'm.Dock']);
  });

  it('the default budget is the documented 200 MB', () => {
    expect(PRELOAD_BUDGET_BYTES).toBe(196_000_000);
  });
});

describe('scenarioArtTemplates', () => {
  it('lists each template a scenario places once, then the map\'s own objects not already named', () => {
    const placed = [{ template: 'u2050.Ram' }, { template: 'u2050.Ram' }, { template: 'u2050.Depot' }];
    expect(scenarioArtTemplates(placed, [{ object: 'm.Dock' }, { object: 'u2050.Depot' }])).toEqual(['u2050.Ram', 'u2050.Depot', 'm.Dock']);
    expect(scenarioArtTemplates([], [])).toEqual([]);
  });
});
