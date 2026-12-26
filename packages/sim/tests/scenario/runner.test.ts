// The scenario runner: every expectation kind passes and fails on a known run, ending conditions, hash recording and
// comparison, determinism, and the committed fixture scenarios. Expected facts are hand-derived (see each scenario's
// description), not read back from the sim.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { ScenarioV0 } from '@threat-command/packs/sim';
import { compileContent, parseScenario, runScenario, scenarioJson, withRecordedHashes } from '../../src';
import { miniParts, miniRuleset } from '../fixtures/miniEngine';

const content = compileContent(miniRuleset());
const run = (sc: ScenarioV0) => runScenario(sc, { content, parts: miniParts });

const BASE: ScenarioV0 = {
  schema: 'gen.scenario/0',
  id: 'fx.runner-base',
  description: 'Two Crusaders attack-move 800 east past a lone 500 HP Dummy (9 shots), with an idle Runner far away.',
  ruleset: { pack: 'fixture:mini', schema: '^1' },
  seed: 1,
  map: { synthetic: { kind: 'flat', cells: [120, 80], height: 0 } },
  players: [{ id: 'usa', faction: 'fx.A', enemies: ['china'] }, { id: 'china', faction: 'fx.B', enemies: ['usa'] }],
  objects: [
    { ref: 'c1', template: 'fx.Crusader', owner: 'usa', pos: [100, 380] },
    { ref: 'c2', template: 'fx.Crusader', owner: 'usa', pos: [100, 420] },
    { ref: 'lone', template: 'fx.Dummy', owner: 'china', pos: [500, 400] },
    { ref: 'r', template: 'fx.Runner', owner: 'china', pos: [700, 100] },
  ],
  commands: [{ tick: 1, player: 'usa', type: 'attackMove', objects: ['c1', 'c2'], to: [900, 400] }],
  run: { maxTicks: 1000, until: { allArrived: true } },
};

describe('expectation checks (each has a passing and a failing case against one run)', () => {
  const sc: ScenarioV0 = {
    ...BASE,
    expect: [
      { check: 'winner', is: 'usa' }, //                                                   0 FAIL: both sides still have units
      { check: 'alive', ref: 'lone', is: false }, //                                       1 pass
      { check: 'alive', ref: 'r' }, //                                                     2 pass
      { check: 'alive', ref: 'c1', is: false }, //                                         3 FAIL
      { check: 'count', owner: 'usa', alive: true, min: 2, max: 2 }, //                    4 pass
      { check: 'count', owner: 'usa', alive: true, min: 3, max: 4 }, //                    5 FAIL
      { check: 'count', owner: 'china', alive: false, min: 0, max: 0 }, //                 6 pass (the Dummy is a structure, not a unit)
      { check: 'health', ref: 'c1', min: 480, max: 480 }, //                               7 pass
      { check: 'health', ref: 'r', min: 0, max: 10 }, //                                   8 FAIL (1,000,000 HP)
      { check: 'position', ref: 'c1', near: [900, 400], within: 5, byTick: 900 }, //       9 pass
      { check: 'position', ref: 'c1', near: [100, 100], within: 5 }, //                    10 FAIL
      { check: 'position', ref: 'c1', near: [900, 400], within: 50 }, //                   11 pass (end of run: two tanks cannot share the goal cell, the second settles beside it)
      { check: 'endTick', min: 400, max: 800 }, //                                         12 pass (observed 759 with real movement)
      { check: 'endTick', min: 1, max: 100 }, //                                           13 FAIL
      { check: 'event', type: 'weaponFired', min: 9, max: 11 }, //                        14 pass (9 shots kill 500 HP, at most one more in flight with two tanks)
      { check: 'event', type: 'weaponFired', count: 8 }, //                                15 FAIL
      { check: 'event', type: 'weaponFired', min: 1, max: 5 }, //                          16 FAIL
      { check: 'event', type: 'objectDestroyed', min: 1 }, //                              17 pass
      { check: 'pathVia', ref: 'c1', cells: [[10, 38]] }, //                               18 pass (its start cell)
      { check: 'pathVia', ref: 'c1', cells: [[30, 10]] }, //                               19 FAIL
      { check: 'minSeparation', owner: 'usa', distance: 30, fromTick: 0 }, //              20 FAIL (they converge on one goal and settle 26.6 apart)
      { check: 'minSeparation', owner: 'china', distance: 100, fromTick: 0 }, //           21 pass (400 apart)
      { check: 'noIdleStuck', within: 50 }, //                                             22 pass
      { check: 'noIdleStuck', within: 0.1 }, //                                            23 FAIL (idle 43 from the goal)
      { check: 'maxExcursion', ref: 'c1', from: [100, 380], atMost: 1000 }, //             24 pass
      { check: 'maxExcursion', ref: 'c1', from: [100, 380], atMost: 100 }, //              25 FAIL
      { check: 'altitude', ref: 'c1', min: -1, max: 1, fromTick: 0 }, //                   26 pass (flat ground)
      { check: 'altitude', ref: 'c1', min: 5, max: 9, fromTick: 0 }, //                    27 FAIL
    ],
  };
  const result = run(sc);

  it('ends when everyone has arrived', () => {
    expect(result.endReason).toBe('until');
    expect(result.endTick).toBeGreaterThan(400);
    expect(result.endTick).toBeLessThan(800);
  });

  it('reports exactly the failing checks as failing, each with a measured value', () => {
    const failing = result.checks.map((c, i) => (c.ok ? -1 : i)).filter((i) => i >= 0);
    expect(failing).toEqual([0, 3, 5, 8, 10, 13, 15, 16, 19, 20, 23, 25, 27]);
    expect(result.checks).toHaveLength(28);
    for (const c of result.checks) expect(c.detail.length).toBeGreaterThan(10);
    expect(result.checks[0]?.detail).toBe('winner none, expected usa');
    expect(result.ok).toBe(false);
  });

  it('a run with only passing checks is ok', () => {
    const good = run({ ...BASE, expect: (sc.expect ?? []).filter((_, i) => ![0, 3, 5, 8, 10, 13, 15, 16, 19, 20, 23, 25, 27].includes(i)) });
    expect(good.checks.every((c) => c.ok)).toBe(true);
    expect(good.ok).toBe(true);
  });
});

describe('run conditions', () => {
  it('anyPlayerHasNoUnits ends the run when a side is wiped out, and names the winner', () => {
    const sc = parseScenario(readFileSync(fileURLToPath(new URL('../../scenarios/synthetic/crusaders-vs-overlords.json', import.meta.url)), 'utf8')).scenario as ScenarioV0;
    const r = run({ ...sc, hashes: undefined as never });
    expect(r.endReason).toBe('until');
    expect(r.winner).toBe('china');
    expect(r.endTick).toBeLessThan(2700);
  });

  it('maxTicks ends a run that never satisfies its condition', () => {
    const r = run({ ...BASE, commands: [], run: { maxTicks: 50, until: { anyPlayerHasNoUnits: true } } });
    expect(r.endReason).toBe('maxTicks');
    expect(r.endTick).toBe(50);
  });

  it('commands run on the tick named: a move at tick 10 starts moving at tick 10, not before', () => {
    const sc: ScenarioV0 = {
      ...BASE,
      commands: [{ tick: 10, player: 'usa', type: 'move', objects: ['c1'], to: [900, 380] }],
      run: { maxTicks: 30 },
      expect: [{ check: 'position', ref: 'c1', near: [100, 380], within: 0.001, byTick: 9 }, { check: 'position', ref: 'c1', near: [100, 380], within: 1 }],
    };
    const r = run(sc);
    expect(r.checks.map((c) => c.ok)).toEqual([true, false]); // at the end of the run it has left the start
  });

  it('an unknown template is an error, not a silent skip', () => {
    expect(() => run({ ...BASE, objects: [{ ref: 'z', template: 'fx.Nope', owner: 'usa', pos: [1, 1] }], commands: [] })).toThrow(/unknown template/);
  });

  it('a map recipe other than flat is built by the default builder (WP-B `fromSimMap`); a bad recipe is an error', () => {
    // WP-B's builders are in the default builder now, so no MapBuilder has to be passed for a ridge
    const ridge = { ...BASE, commands: [], run: { maxTicks: 3 }, map: { synthetic: { kind: 'ridge' as const, cells: [10, 10] as [number, number], base: 0, height: 5, width: 5, from: [0, 0] as [number, number], to: [50, 50] as [number, number] } } };
    expect(run(ridge).endTick).toBe(3);
    expect(() => run({ ...ridge, map: { synthetic: { kind: 'nonsense' } } as never })).toThrow();
  });
});

describe('hashes', () => {
  const sc = { ...BASE, run: { maxTicks: 150 }, expect: [] } as ScenarioV0;

  it('are sampled every N ticks (default 30), after tick N, 2N ...', () => {
    const r = run(sc);
    expect(r.hashes.every).toBe(30);
    expect(r.hashes.values).toHaveLength(5);
    expect(r.hashes.values.every((h) => /^[0-9a-f]{8}$/.test(h))).toBe(true);
    expect(new Set(r.hashes.values).size).toBe(5); // the state changes every sample
    expect(r.finalHash).toMatch(/^[0-9a-f]{8}$/);
  });

  it('two runs of the same scenario give identical results', () => {
    expect(JSON.stringify(run(sc))).toBe(JSON.stringify(run(sc)));
  });

  it('a different seed or a different command changes the hashes', () => {
    const base = run(sc).hashes.values;
    expect(run({ ...sc, seed: 2 }).hashes.values).not.toEqual(base);
    expect(run({ ...sc, commands: [{ tick: 1, player: 'usa', type: 'move', objects: ['c1'], to: [100, 700] }] }).hashes.values).not.toEqual(base);
  });

  it('recording writes hashes that a later run verifies; a tampered one fails and names the tick', () => {
    const recorded = withRecordedHashes(sc, run(sc));
    const r = run(recorded);
    expect(r.hashCheck).toEqual({ ok: true, detail: '5 recorded hashes match (every 30 ticks)' });
    expect(r.ok).toBe(true);
    const tampered = { ...recorded, hashes: { every: 30, values: recorded.hashes!.values.map((h, i) => (i === 2 ? '00000000' : h)) } };
    const bad = run(tampered);
    expect(bad.hashCheck?.ok).toBe(false);
    expect(bad.hashCheck?.detail).toContain('tick 90');
    expect(bad.ok).toBe(false);
  });

  it('a run that ends before the recorded samples fails the hash check', () => {
    const recorded = withRecordedHashes(sc, run(sc));
    const short = run({ ...recorded, run: { maxTicks: 40 } });
    expect(short.hashCheck?.ok).toBe(false);
    expect(short.hashCheck?.detail).toContain('missing');
  });

  it('scenarioJson is stable pretty JSON with a trailing newline', () => {
    const text = scenarioJson(sc);
    expect(text.endsWith('}\n')).toBe(true);
    expect(JSON.parse(text)).toEqual(JSON.parse(JSON.stringify(sc)));
  });
});
