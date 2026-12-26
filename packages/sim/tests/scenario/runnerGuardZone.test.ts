// The checks and the command added for the 2050 Guard Area: `travel`, `spread`, `maxExcursion.fromTick` and `guardZone`. Each check has a passing and a failing case against one known run;
// expected values are hand-derived from the scenario (two tanks attack-move 800 east, starting 40 apart), not read back from the sim.
import { describe, expect, it } from 'vitest';
import type { ScenarioV2 } from '@threat-command/packs/sim';
import { validateScenario } from '@threat-command/packs/sim';
import { compileContent, runScenario } from '../../src';
import { miniParts, miniRuleset } from '../fixtures/miniEngine';

const content = compileContent(miniRuleset());

const BASE = {
  schema: 'gen.scenario/5',
  id: 'fx.guardzone-checks',
  description: 'Two Crusaders attack-move 800 east from 40 apart; nothing else is on the map.',
  ruleset: { pack: 'fixture:mini', schema: '^1' },
  seed: 1,
  map: { synthetic: { kind: 'flat', cells: [120, 80], height: 0 } },
  players: [{ id: 'usa', faction: 'fx.A', enemies: ['china'] }, { id: 'china', faction: 'fx.B', enemies: ['usa'] }],
  objects: [
    { ref: 'c1', template: 'fx.Crusader', owner: 'usa', pos: [100, 380] },
    { ref: 'c2', template: 'fx.Crusader', owner: 'usa', pos: [100, 420] },
    { ref: 'r', template: 'fx.Runner', owner: 'china', pos: [700, 100] },
  ],
  commands: [{ tick: 1, player: 'usa', type: 'attackMove', objects: ['c1', 'c2'], to: [900, 400] }],
  run: { maxTicks: 600 },
} as unknown as ScenarioV2;

describe('the Guard Area checks (a passing and a failing case each)', () => {
  const sc = {
    ...BASE,
    expect: [
      { check: 'travel', ref: 'c1', atLeast: 700 }, //                                    0 pass: it walks about 800
      { check: 'travel', ref: 'c1', atLeast: 5000 }, //                                   1 FAIL
      { check: 'travel', ref: 'c1', atLeast: 700, toTick: 10 }, //                        2 FAIL: ten ticks are not 700 units
      { check: 'travel', ref: 'r', atLeast: 1 }, //                                       3 FAIL: the idle Runner stands still
      { check: 'spread', refs: ['c1', 'c2'], atTick: 0, min: 30 }, //                     4 pass: 40 apart at the start
      { check: 'spread', refs: ['c1', 'c2'], atTick: 0, min: 60 }, //                     5 FAIL
      { check: 'spread', refs: ['c1', 'r'], atTick: 0, min: 500 }, //                     6 pass: about 640 apart
      { check: 'maxExcursion', ref: 'c1', from: [900, 400], atMost: 100, fromTick: 590 }, // 7 pass: it is home by then
      { check: 'maxExcursion', ref: 'c1', from: [900, 400], atMost: 100 }, //             8 FAIL: it starts 800 away
    ],
  } as unknown as ScenarioV2;
  const result = runScenario(sc, { content, parts: miniParts });

  it('reports exactly the failing ones, each with a measured value', () => {
    expect(result.checks).toHaveLength(9);
    expect(result.checks.map((c, i) => (c.ok ? -1 : i)).filter((i) => i >= 0)).toEqual([1, 2, 3, 5, 8]);
    expect(result.checks[1]?.detail).toMatch(/^c1 walked \d+(\.\d+)? over ticks 0\.\.600, expected at least 5000$/);
    expect(result.checks[5]?.detail).toMatch(/^2 units were 40 apart on average at tick 0, expected at least 60$/);
  });
});

describe('validation', () => {
  const doc = (expectList: unknown[], commands: unknown[] = []): unknown => ({ ...BASE, commands: [...(BASE.commands as unknown[]), ...commands], expect: expectList });
  const errors = (d: unknown): string[] => { const v = validateScenario(d); return v.ok ? [] : v.errors.map((e) => e.path); };

  it('accepts a guardZone command and the new checks at schema 5', () => {
    expect(errors(doc(
      [{ check: 'travel', ref: 'c1', atLeast: 10 }, { check: 'spread', refs: ['c1', 'c2'], min: 5 }, { check: 'maxExcursion', ref: 'c1', from: [1, 1], atMost: 5, fromTick: 3 }],
      [{ tick: 2, player: 'usa', type: 'guardZone', objects: ['c1'], at: [500, 400], radius: 100 }],
    ))).toEqual([]);
  });

  it.each([
    ['a guardZone with no radius', doc([], [{ tick: 2, player: 'usa', type: 'guardZone', objects: ['c1'], at: [5, 5] }]), 'commands[1].radius'],
    ['a guardZone with a zero radius', doc([], [{ tick: 2, player: 'usa', type: 'guardZone', objects: ['c1'], at: [5, 5], radius: 0 }]), 'commands[1].radius'],
    ['a guardZone with no centre', doc([], [{ tick: 2, player: 'usa', type: 'guardZone', objects: ['c1'], radius: 5 }]), 'commands[1].at'],
    ['a travel with no length', doc([{ check: 'travel', ref: 'c1' }]), 'expect[0].atLeast'],
    ['a spread of one unit', doc([{ check: 'spread', refs: ['c1'], min: 5 }]), 'expect[0].refs'],
    ['a spread of an unknown ref', doc([{ check: 'spread', refs: ['c1', 'nope'], min: 5 }]), 'expect[0].refs[1]'],
  ])('refuses %s', (_name, d, path) => {
    expect(errors(d)).toContain(path);
  });

  it('refuses the new command and checks below schema 5', () => {
    const old = { ...(doc([{ check: 'travel', ref: 'c1', atLeast: 1 }], [{ tick: 2, player: 'usa', type: 'guardZone', objects: ['c1'], at: [5, 5], radius: 9 }]) as object), schema: 'gen.scenario/4' };
    expect(errors(old)).toEqual(expect.arrayContaining(['commands[1].type', 'expect[0].check']));
  });
});
