// Every committed WP-C synthetic scenario (`gla-c-*`, `gla-ai-*`), run in-process: all expectations and recorded hashes hold, a second run gives the same per-tick hashes (the command-replay equivalence of
// decision M6-D1 is the CLI's `--replay`, run in the done condition). Then each kind of check used with a wrong expectation must fail.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { ScenarioCheck, ScenarioV2 } from '@threat-command/packs/sim';
import { compileContent, parseScenario, runScenario } from '../../src';
import { glaCParts, glaCRuleset } from '../fixtures/glaCEngine';
import { glaCAiParts, glaCAiRuleset } from '../fixtures/glaCAiEngine';
import { glaWParts, glaWRuleset } from '../fixtures/glaWEngine';

const root = fileURLToPath(new URL('../../scenarios/synthetic', import.meta.url));
const load = (f: string): ScenarioV2 => parseScenario(readFileSync(join(root, f), 'utf8')).scenario as ScenarioV2;
const files = readdirSync(root).filter((f) => (f.startsWith('gla-c-') || f.startsWith('gla-ai-')) && f.endsWith('.json')).sort();
const worlds = {
  'fixture:glaC': { content: compileContent(glaCRuleset()), parts: glaCParts },
  'fixture:glaCAi': { content: compileContent(glaCAiRuleset()), parts: glaCAiParts },
  'fixture:glaW': { content: compileContent(glaWRuleset()), parts: glaWParts },
} as const;
const run = (sc: ScenarioV2, extra: { hashEvery?: number } = {}) => {
  const w = worlds[sc.ruleset.pack as keyof typeof worlds];
  return runScenario(sc, { content: w.content, parts: w.parts, ...extra });
};

describe('the WP-C scenarios (in-process)', () => {
  it('finds the 11 mechanism scenarios and the 5 AI ones', () => {
    expect(files).toEqual([
      'gla-ai-disguise.json', 'gla-ai-kinds.json', 'gla-ai-tunnel-guard.json', 'gla-ai-vs-china.json', 'gla-ai-worker-split.json',
      'gla-c-booby-trap.json', 'gla-c-car-bomb.json', 'gla-c-disguise.json', 'gla-c-hijack.json', 'gla-c-sabotage-command-center.json', 'gla-c-sabotage-factory.json',
      'gla-c-sabotage-fake.json', 'gla-c-sabotage-internet.json', 'gla-c-sabotage-power.json', 'gla-c-sabotage-superweapon.json', 'gla-c-sabotage-supply.json',
    ]);
  });

  it.each(files)('%s: every expectation and recorded hash holds', (file) => {
    const sc = load(file);
    const r = run(sc);
    const failing = [...r.checks.filter((c) => !c.ok).map((c) => `${c.check}: ${c.detail}`), ...(r.hashCheck !== null && !r.hashCheck.ok ? [`hashes: ${r.hashCheck.detail}`] : [])];
    expect(failing).toEqual([]);
    expect(r.ok).toBe(true);
    expect(sc.hashes?.values.length ?? 0).toBeGreaterThan(0);
  });

  it('runs the same twice: identical per-tick hashes (the short scenarios; the long game is checked by the CLI)', () => {
    for (const file of files.filter((f) => f !== 'gla-ai-vs-china.json')) {
      const sc = load(file);
      expect(run(sc, { hashEvery: 1 }).hashes.values).toEqual(run(sc, { hashEvery: 1 }).hashes.values);
    }
  });
});

describe('each check the scenarios use can fail', () => {
  const only = (sc: ScenarioV2, ...cs: ScenarioCheck[]): ScenarioV2 => ({ ...sc, expect: cs, hashes: undefined }) as ScenarioV2;
  const verdict = (sc: ScenarioV2): boolean[] => run(sc).checks.map((c) => c.ok);

  it('disguise: the wrong template, the wrong viewer, the wrong moment', () => {
    const sc = load('gla-c-disguise.json');
    expect(verdict(only(sc, { check: 'disguise', viewer: 'usa', ref: 'truckA', as: 'fxgc.Crusader', atTick: 60 }))).toEqual([true]);
    expect(verdict(only(sc, { check: 'disguise', viewer: 'usa', ref: 'truckA', as: 'fx.Tank', atTick: 60 }))).toEqual([false]);
    expect(verdict(only(sc, { check: 'disguise', viewer: 'gla', ref: 'truckA', as: 'fxgc.Crusader', atTick: 60 }))).toEqual([false]);
    expect(verdict(only(sc, { check: 'disguise', viewer: 'usa', ref: 'truckA', as: 'fxgc.Crusader', atTick: 20 }))).toEqual([false]);
  });
  it('the sabotage numbers: the wrong amount stolen and the wrong window both fail', () => {
    const supply = load('gla-c-sabotage-supply.json');
    expect(verdict(only(supply, { check: 'money', player: 'gla', is: 6000, atTick: 280 }))).toEqual([true]);
    expect(verdict(only(supply, { check: 'money', player: 'gla', is: 5000, atTick: 280 }))).toEqual([false]);
    const power = load('gla-c-sabotage-power.json');
    expect(verdict(only(power, { check: 'player', player: 'usa', field: 'brownOut', is: true, atTick: 1250 }))).toEqual([false]);
  });
  it('the AI bounds: an event that did not happen, a count that is wrong', () => {
    const kinds = load('gla-ai-kinds.json');
    expect(verdict(only(kinds, { check: 'aiEvent', player: 'gla', type: 'aiCounter', where: { name: '_FIRED', value: 2 }, nth: 1, minTick: 1, maxTick: 3600 }))).toEqual([false]);
    expect(verdict(only(kinds, { check: 'event', type: 'specialPowerCompleted', where: { player: 1 }, count: 2 }))).toEqual([false]);
  });
});
