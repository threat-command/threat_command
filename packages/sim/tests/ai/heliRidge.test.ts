// Helicopter crossing a ridge (plan 6.2 heli, mutation 14): a Comanche flies a diagonal over a 120-high ridge with the real
// AI, scenario runner and WP-B hover locomotor. This test proves the AI + scenario chain (arrival position and tick). The
// altitude behaviour over a ridge is pinned by WP-B's move tests and `scenarios/synthetic/heli-ridge.json` (altitude checks):
// the real hover controller takes off over about 90 ticks and lags behind a sheer 120-high step, so it has no constant height.
import { describe, expect, it } from 'vitest';
import type { MapSource, ScenarioV0 } from '../../src';
import { compileContent, flat, runScenario } from '../../src';
import { miniParts, miniRuleset } from '../fixtures/miniEngine';

/** 60 x 60 cells; a 100-wide band along x + y = 600 (perpendicular to the flight line) is 120 high. */
function ridgeMap(): MapSource {
  const base = flat(60, 60);
  return { ...base, id: 'test.ridge', height: (i, j) => (Math.abs(i * 10 + j * 10 - 600) <= 70 ? 120 : 0) };
}

const SC: ScenarioV0 = {
  schema: 'gen.scenario/0',
  id: 'fx.heli-ridge',
  description: 'Comanche from (50,50) to (550,550) over a 120-high ridge at x + y = 600. Basis: speed 4 per tick over 707 units arrives by tick ~170.',
  ruleset: { pack: 'fixture:mini', schema: '^1' },
  seed: 1,
  map: { synthetic: { kind: 'ridge', cells: [60, 60], base: 0, height: 120, width: 100, from: [0, 600], to: [600, 0] } },
  players: [{ id: 'usa', faction: 'fx.A' }, { id: 'china', faction: 'fx.B' }],
  objects: [{ ref: 'heli', template: 'fx.Comanche', owner: 'usa', pos: [50, 50], yawDeg: 45 }],
  commands: [{ tick: 1, player: 'usa', type: 'move', objects: ['heli'], to: [550, 550] }],
  run: { maxTicks: 400, until: { allArrived: true } },
  expect: [
    { check: 'position', ref: 'heli', near: [550, 550], within: 5 },
    { check: 'endTick', min: 150, max: 260 },
  ],
};

const content = compileContent(miniRuleset());

describe('Comanche crossing a ridge', () => {
  it('flies over the ridge and arrives', () => {
    const r = runScenario(SC, { content, parts: miniParts });
    expect(r.checks.map((c) => c.detail)).toEqual([expect.any(String), expect.any(String)]);
    expect(r.ok).toBe(true);
  });

  it('the ridge is really in the way: the ground under the flight line reaches 120', () => {
    const m = ridgeMap();
    let max = 0;
    for (let k = 5; k <= 55; k++) max = Math.max(max, m.height(k, k));
    expect(max).toBe(120);
    expect(m.height(5, 5)).toBe(0);
  });
});
