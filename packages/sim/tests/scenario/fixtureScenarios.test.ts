// Every committed `fixture:mini` scenario with a flat map, run in-process: all expectations and recorded hashes must hold.
// (Scenarios needing WP-B map recipes or the real ruleset run at integration; the CLI tests cover the whole directory.)
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { ScenarioV0 } from '@threat-command/packs/sim';
import { compileContent, parseScenario, runScenario } from '../../src';
import { miniParts, miniRuleset } from '../fixtures/miniEngine';

const root = fileURLToPath(new URL('../../scenarios/synthetic', import.meta.url));
const scenarios = readdirSync(root)
  .filter((f) => f.endsWith('.json'))
  .map((f) => ({ file: f, sc: parseScenario(readFileSync(join(root, f), 'utf8')).scenario as ScenarioV0 }))
  .filter(({ sc }) => sc.ruleset.pack === 'fixture:mini' && 'synthetic' in sc.map && sc.map.synthetic.kind === 'flat');

const content = compileContent(miniRuleset());

describe('fixture:mini scenarios (in-process)', () => {
  it('finds the committed scenarios', () => {
    expect(scenarios.map((s) => s.file).sort()).toEqual(
      expect.arrayContaining(['attack-move.json', 'crusaders-vs-overlords.json', 'determinism.json', 'guard-engage.json', 'guard.json', 'stress-200.json']),
    );
  });

  it.each(scenarios.map((s) => [s.file, s.sc] as const))('%s: every expectation holds', (_file, sc) => {
    const r = runScenario(sc, { content, ruleset: miniRuleset(), parts: miniParts }); // the ruleset is for the m7 scenarios, which run on a private compile of it
    const failing = [...r.checks.filter((c) => !c.ok).map((c) => `${c.check}: ${c.detail}`), ...(r.hashCheck !== null && !r.hashCheck.ok ? [`hashes: ${r.hashCheck.detail}`] : [])];
    expect(failing).toEqual([]);
    expect(r.ok).toBe(true);
    expect(sc.expect?.length ?? 0).toBeGreaterThan(0);
  });

  it('recorded hashes exist for the determinism and crusaders scenarios (golden data)', () => {
    for (const name of ['determinism.json', 'crusaders-vs-overlords.json']) {
      const sc = scenarios.find((s) => s.file === name)?.sc;
      expect(sc?.hashes?.values.length ?? 0).toBeGreaterThanOrEqual(10);
    }
  });
});
