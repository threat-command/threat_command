// Scenarios on a stock map: `{stockMap: "zh.<slug>"}` is resolved by the caller, never by the sim. Synthetic checks of the
// builder, then (skipped without a pack, `GEN_REAL_REQUIRED=1` makes that a failure) the Final Crusade scenario through the
// CLI, whose output the browser's `?scenario=` run must match.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { defaultMapBuilder, flat, stockMapBuilder, stockMapsOf } from '../../src';
import { PACKS_DIR } from '../fixtures/stock';

describe('stockMapBuilder', () => {
  const plain = flat(10, 10, 0);

  it('the default builder refuses a stock map and says what to do', () => {
    expect(() => defaultMapBuilder({ stockMap: 'zh.final-crusade' })).toThrow(/stock map zh\.final-crusade.*stockMapBuilder/);
  });

  it('hands out the map the caller loaded, and builds every other kind as before', () => {
    const b = stockMapBuilder(new Map([['zh.final-crusade', plain]]));
    expect(b({ stockMap: 'zh.final-crusade' })).toBe(plain);
    expect(b({ synthetic: { kind: 'flat', cells: [4, 4], height: 0 } }).samples).toEqual({ x: 5, y: 5 });
  });

  it('names a map that was not loaded', () => {
    expect(() => stockMapBuilder(new Map())({ stockMap: 'zh.tournament-desert' })).toThrow(/zh\.tournament-desert was not loaded/);
  });

  it('stockMapsOf lists the ids a scenario needs', () => {
    expect(stockMapsOf({ stockMap: 'zh.final-crusade' })).toEqual(['zh.final-crusade']);
    expect(stockMapsOf({ synthetic: { kind: 'flat', cells: [4, 4], height: 0 } })).toEqual([]);
  });
});

const ROOT = fileURLToPath(new URL('../../../..', import.meta.url));
const FILE = join(ROOT, 'packages/sim/scenarios/zh/final-crusade-assault.json');
const have = existsSync(join(PACKS_DIR, 'zh-maps', 'maps', 'final-crusade', 'map.json')) && existsSync(join(PACKS_DIR, 'zh-rules', 'rules', 'objects.json'));
if (!have && process.env.GEN_REAL_REQUIRED === '1') throw new Error(`no zh-rules and zh-maps pack under ${PACKS_DIR} (GEN_MAPS_PACKS)`);

describe.skipIf(!have)('Final Crusade assault, headless', () => {
  const run = () => spawnSync(process.execPath, ['--import', 'tsx', join(ROOT, 'packages/sim/cli/scenario.ts'), FILE, '--packs', PACKS_DIR], { cwd: ROOT, encoding: 'utf8' });

  it('passes every expectation and the recorded hashes, twice with the same output', () => {
    const a = run();
    expect(a.stderr).toBe('');
    expect(a.status).toBe(0);
    expect(a.stdout).toContain('PASS  zh.final-crusade-assault');
    expect(a.stdout).toMatch(/ok {3}hashes: \d+ recorded hashes match/);
    expect(run().stdout).toBe(a.stdout);
  }, 120_000);
});
