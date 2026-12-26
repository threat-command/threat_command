// Every committed `fixture:baseC` scenario (WP-C: containers, crates, healing), run in-process: all expectations and recorded
// hashes must hold, twice with the same hashes. The zh twins in scenarios/zh are run by the CLI against a pack (stockMapScenario.test.ts style).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { ScenarioV1 } from '@threat-command/packs/sim';
import { compileContent, parseScenario, runScenario } from '../../src';
import { baseCParts, baseCRuleset } from '../fixtures/baseCEngine';

const root = fileURLToPath(new URL('../../scenarios/synthetic', import.meta.url));
const scenarios = readdirSync(root)
  .filter((f) => f.endsWith('.json'))
  .map((f) => ({ file: f, sc: parseScenario(readFileSync(join(root, f), 'utf8')).scenario as ScenarioV1 }))
  .filter(({ sc }) => sc.ruleset.pack === 'fixture:baseC');

const content = compileContent(baseCRuleset());

describe('fixture:baseC scenarios (in-process)', () => {
  it('finds the three WP-C scenarios', () => {
    expect(scenarios.map((s) => s.file).sort()).toEqual(['m5-c-chinook-transport.json', 'm5-c-crates.json', 'm5-c-heal.json']);
  });

  it.each(scenarios.map((s) => [s.file, s.sc] as const))('%s: every expectation and recorded hash holds', (_file, sc) => {
    const r = runScenario(sc, { content, parts: baseCParts });
    const failing = [...r.checks.filter((c) => !c.ok).map((c) => `${c.check}: ${c.detail}`), ...(r.hashCheck !== null && !r.hashCheck.ok ? [`hashes: ${r.hashCheck.detail}`] : [])];
    expect(failing).toEqual([]);
    expect(r.ok).toBe(true);
    expect(sc.expect?.length ?? 0).toBeGreaterThan(5);
    expect(r.hashCheck).not.toBeNull();
  });

  it('runs the same twice: identical per-tick hashes and final hash', () => {
    for (const { sc } of scenarios) {
      const a = runScenario(sc, { content, parts: baseCParts, hashEvery: 1 });
      const b = runScenario(sc, { content, parts: baseCParts, hashEvery: 1 });
      expect(b.hashes.values).toEqual(a.hashes.values);
      expect(b.finalHash).toBe(a.finalHash);
    }
  });
});
