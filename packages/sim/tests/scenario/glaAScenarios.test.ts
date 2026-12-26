// Every committed WP-A synthetic scenario (packages/sim/scenarios/synthetic/gla-a-*.json, written by scripts/make-gla-a-scenarios.mjs), run in-process on `fixture:glaA`: every hand-typed
// expectation and every recorded hash holds, and a run twice gives identical per-tick hashes.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { ScenarioV2 } from '@threat-command/packs/sim';
import { compileContent, parseScenario, runScenario } from '../../src';
import { glaAParts, glaARuleset } from '../fixtures/glaAEngine';

const root = fileURLToPath(new URL('../../scenarios/synthetic', import.meta.url));
const files = readdirSync(root).filter((f) => f.startsWith('gla-a-') && f.endsWith('.json')).sort();
const load = (f: string): ScenarioV2 => parseScenario(readFileSync(join(root, f), 'utf8')).scenario as ScenarioV2;
const content = compileContent(glaARuleset());
const run = (sc: ScenarioV2, extra: { hashEvery?: number } = {}) => runScenario(sc, { content, parts: glaAParts, ...extra });

describe('fixture:glaA scenarios (in-process)', () => {
  it('finds the WP-A synthetic scenarios, each on fixture:glaA with expectations and recorded hashes', () => {
    expect(files.length).toBeGreaterThanOrEqual(25);
    for (const f of files) {
      const sc = load(f);
      expect(sc.ruleset.pack, f).toBe('fixture:glaA');
      expect((sc.expect ?? []).length, f).toBeGreaterThan(0);
      expect(sc.hashes?.values.length ?? 0, f).toBeGreaterThan(0);
      expect(sc.description.length, f).toBeGreaterThan(80);
    }
  });

  it.each(files)('%s: every expectation and recorded hash holds', (f) => {
    const r = run(load(f));
    const failing = [...r.checks.filter((c) => !c.ok).map((c) => `${c.check}: ${c.detail}`), ...(r.hashCheck !== null && !r.hashCheck.ok ? [`hashes: ${r.hashCheck.detail}`] : [])];
    expect(failing).toEqual([]);
    expect(r.ok).toBe(true);
  });

  it('runs the same twice: identical per-tick hashes (a short and a long scenario)', () => {
    for (const f of ['gla-a-hole-rebuild.json', 'gla-a-salvage.json']) {
      const sc = load(f);
      const a = run(sc, { hashEvery: 1 });
      const b = run(sc, { hashEvery: 1 });
      expect(b.hashes.values, f).toEqual(a.hashes.values);
    }
  });
});
