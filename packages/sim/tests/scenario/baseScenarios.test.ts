// Every committed `fixture:base` scenario, run in-process: all expectations and recorded hashes must hold (Milestone 5).
// The phase 0 ones prove the kernel hooks end to end: disabled scheduling (the Patriot), the economy and construction completion.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { ScenarioV1 } from '@threat-command/packs/sim';
import { compileContent, parseScenario, runScenario } from '../../src';
import { baseParts, baseRuleset } from '../fixtures/baseEngine';

const root = fileURLToPath(new URL('../../scenarios/synthetic', import.meta.url));
const scenarios = readdirSync(root)
  .filter((f) => f.endsWith('.json'))
  .map((f) => ({ file: f, sc: parseScenario(readFileSync(join(root, f), 'utf8')).scenario as ScenarioV1 }))
  .filter(({ sc }) => sc.ruleset.pack === 'fixture:base');

const content = compileContent(baseRuleset());

describe('fixture:base scenarios (in-process)', () => {
  it('finds the committed phase 0 scenarios', () => {
    expect(scenarios.map((s) => s.file).sort()).toEqual(expect.arrayContaining(['m5-p0-economy.json', 'm5-p0-patriot-powered.json', 'm5-p0-patriot-unpowered.json']));
  });

  it.each(scenarios.map((s) => [s.file, s.sc] as const))('%s: every expectation holds', (_file, sc) => {
    const r = runScenario(sc, { content, ruleset: baseRuleset(), parts: baseParts });
    const failing = [...r.checks.filter((c) => !c.ok).map((c) => `${c.check}: ${c.detail}`), ...(r.hashCheck !== null && !r.hashCheck.ok ? [`hashes: ${r.hashCheck.detail}`] : [])];
    expect(failing).toEqual([]);
    expect(r.ok).toBe(true);
    expect(sc.expect?.length ?? 0).toBeGreaterThan(0);
  });

  it('runs the same twice: identical per-tick hashes and final hash', () => {
    for (const { sc } of scenarios) {
      const a = runScenario(sc, { content, ruleset: baseRuleset(), parts: baseParts, hashEvery: 1 });
      const b = runScenario(sc, { content, ruleset: baseRuleset(), parts: baseParts, hashEvery: 1 });
      expect(b.hashes.values).toEqual(a.hashes.values);
      expect(b.finalHash).toBe(a.finalHash);
    }
  });
});
