// Every committed `fixture:m6bC` WP-C scenario, run in-process: all expectations and the recorded hashes hold, twice with identical per-tick hashes. Then a wrong expectation on each of
// a few of them, which must fail (the M4 rule: a check that cannot fail proves nothing), and the scenario count (a runner that silently found no files would pass).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { ScenarioCheck, ScenarioV2 } from '@threat-command/packs/sim';
import { compileContent, parseScenario, runScenario } from '../../src';
import { m6bCParts, m6bCRuleset } from '../fixtures/m6bCEngine';

const root = fileURLToPath(new URL('../../scenarios/synthetic', import.meta.url));
const load = (f: string): ScenarioV2 => parseScenario(readFileSync(join(root, f), 'utf8')).scenario as ScenarioV2;
const files = readdirSync(root).filter((f) => f.startsWith('m6b-c-') && f.endsWith('.json')).sort();
const content = compileContent(m6bCRuleset());
const run = (sc: ScenarioV2, hashEvery?: number) => runScenario(sc, { content, parts: m6bCParts, ...(hashEvery === undefined ? {} : { hashEvery }) });

describe('fixture:m6bC scenarios (in-process)', () => {
  it('finds the twenty WP-C scenarios', () => {
    expect(files.length).toBe(20);
  });

  it.each(files)('%s: every expectation and recorded hash holds', (file) => {
    const sc = load(file);
    const r = run(sc);
    const failing = [...r.checks.filter((c) => !c.ok).map((c) => `${c.check}: ${c.detail}`), ...(r.hashCheck !== null && !r.hashCheck.ok ? [`hashes: ${r.hashCheck.detail}`] : [])];
    expect(failing).toEqual([]);
    expect(r.ok).toBe(true);
    expect(sc.hashes?.values.length ?? 0).toBeGreaterThan(0);
    expect(r.checks.length).toBeGreaterThan(0);
  });

  it('runs the same twice: identical per-tick hashes', () => {
    for (const f of ['m6b-c-capture.json', 'm6b-c-drone-operator.json', 'm6b-c-combat-chinook.json', 'm6b-c-troop-crawler.json']) {
      const sc = load(f);
      expect(run(sc, 1).hashes.values).toEqual(run(sc, 1).hashes.values);
    }
  });
});

describe('a wrong expectation fails', () => {
  const only = (f: string, ...checks: ScenarioCheck[]): ScenarioV2 => ({ ...load(f), expect: checks, hashes: undefined }) as ScenarioV2;
  const verdict = (sc: ScenarioV2): boolean[] => run(sc).checks.map((c) => c.ok);

  it('capture: the owner one tick early, the skill points, the power count', () => {
    const f = 'm6b-c-capture.json';
    expect(verdict(only(f, { check: 'owner', ref: 'bld', is: 'usa', atTick: 701 }))).toEqual([false]);
    expect(verdict(only(f, { check: 'rank', player: 'usa', field: 'skillPoints', is: 14, atTick: 750 }))).toEqual([false]);
    expect(verdict(only(f, { check: 'power', player: 'usa', power: 'fxc.PowerCapture', fired: 2 }))).toEqual([false]);
  });

  it('subdual, drones, poison, firestorm', () => {
    expect(verdict(only('m6b-c-ecm-subdual.json', { check: 'object', ref: 'tank', field: 'disabled', is: 0, atTick: 120 }))).toEqual([false]);
    expect(verdict(only('m6b-c-drones.json', { check: 'templateCount', owner: 'usa', template: 'fxc.Drone', min: 1, max: 1, atTick: 110 }))).toEqual([false]);
    expect(verdict(only('m6b-c-poison.json', { check: 'object', ref: 'p', field: 'health', is: 40, atTick: 200 }))).toEqual([false]);
    expect(verdict(only('m6b-c-firestorm.json', { check: 'object', ref: 'tank', field: 'health', is: 360, atTick: 15 }))).toEqual([false]);
  });
});
