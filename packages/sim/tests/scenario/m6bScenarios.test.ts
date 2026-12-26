// Every committed `fixture:m6b` phase 0 scenario, run in-process: all expectations and recorded hashes hold. Then each new check kind with a wrong expectation, which must fail
// (the M4 rule: a check that cannot fail proves nothing).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { ScenarioCheck, ScenarioV2 } from '@threat-command/packs/sim';
import { compileContent, parseScenario, runScenario } from '../../src';
import { m6bParts, m6bRuleset } from '../fixtures/m6bEngine';

const root = fileURLToPath(new URL('../../scenarios/synthetic', import.meta.url));
const load = (f: string): ScenarioV2 => parseScenario(readFileSync(join(root, f), 'utf8')).scenario as ScenarioV2;
const all = readdirSync(root).filter((f) => f.startsWith('m6b-p0-') && f.endsWith('.json')).map((f) => ({ file: f, sc: load(f) }));
const content = compileContent(m6bRuleset());
const run = (sc: ScenarioV2) => runScenario(sc, { content, parts: m6bParts });

describe('fixture:m6b scenarios (in-process)', () => {
  it('finds the three phase 0 scenarios', () => {
    expect(all.map((s) => s.file).sort()).toEqual(['m6b-p0-gated-power.json', 'm6b-p0-named-refs.json', 'm6b-p0-shared-timer.json']);
  });

  it.each(all.map((s) => [s.file, s.sc] as const))('%s: every expectation and recorded hash holds', (_file, sc) => {
    const r = run(sc);
    const failing = [...r.checks.filter((c) => !c.ok).map((c) => `${c.check}: ${c.detail}`), ...(r.hashCheck !== null && !r.hashCheck.ok ? [`hashes: ${r.hashCheck.detail}`] : [])];
    expect(failing).toEqual([]);
    expect(r.ok).toBe(true);
    expect(sc.hashes?.values.length ?? 0).toBeGreaterThan(0);
  });

  it('runs the same twice: identical per-tick hashes', () => {
    for (const { sc } of all) {
      const a = runScenario(sc, { content, parts: m6bParts, hashEvery: 1 });
      const b = runScenario(sc, { content, parts: m6bParts, hashEvery: 1 });
      expect(b.hashes.values).toEqual(a.hashes.values);
    }
  });
});

describe('each new check kind can fail', () => {
  const shared = load('m6b-p0-shared-timer.json');
  const named = load('m6b-p0-named-refs.json');
  const gated = load('m6b-p0-gated-power.json');
  const only = (sc: ScenarioV2, ...checks: ScenarioCheck[]): ScenarioV2 => ({ ...sc, expect: checks, hashes: undefined }) as ScenarioV2;
  const verdict = (sc: ScenarioV2): boolean[] => run(sc).checks.map((c) => c.ok);

  it('power ready / fired / readyAtTick', () => {
    expect(verdict(only(shared, { check: 'power', player: 'usa', power: 'fx.PowerStrike', ready: true, atTick: 300 }))).toEqual([false]);
    expect(verdict(only(shared, { check: 'power', player: 'usa', power: 'fx.PowerStrike', fired: 3 }))).toEqual([false]);
    expect(verdict(only(gated, { check: 'power', player: 'usa', power: 'fx.PowerBeam', readyAtTick: 7200, after: 50 }))).toEqual([false]);
    expect(verdict(only(gated, { check: 'power', player: 'usa', power: 'fx.PowerBeam', readyAtTick: 100, after: 50 }))).toEqual([true]);
  });

  it('science, rank, owner and garrison', () => {
    expect(verdict(only(shared, { check: 'science', player: 'usa', science: 'fx.SciStrike', owns: false, atTick: 101 }))).toEqual([false]);
    expect(verdict(only(shared, { check: 'rank', player: 'usa', field: 'purchasePoints', is: 1, atTick: 101 }))).toEqual([false]);
    expect(verdict(only(named, { check: 'owner', ref: '@Bunker One', is: 'usa' }))).toEqual([false]);
    expect(verdict(only(named, { check: 'garrison', ref: '@Bunker One', count: 1 }))).toEqual([false]);
  });

  it('stealth: an unstealthed object is visible to its enemy (stealth itself is WP-B\'s), and the other two states fail', () => {
    expect(verdict(only(named, { check: 'stealth', viewer: 'usa', ref: '@Bunker One', is: 'visible', atTick: 5 }))).toEqual([true]);
    expect(verdict(only(named, { check: 'stealth', viewer: 'usa', ref: '@Bunker One', is: 'stealthed', atTick: 5 }))).toEqual([false]);
    expect(verdict(only(named, { check: 'stealth', viewer: 'usa', ref: '@Bunker One', is: 'detected', atTick: 5 }))).toEqual([false]);
  });

  it('an unknown @name fails the run loudly, not silently', () => {
    const r = run(only(named, { check: 'owner', ref: '@Nobody', is: 'china' }));
    expect(r.ok).toBe(false);
  });
});
