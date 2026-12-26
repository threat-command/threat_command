import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs script, no types
import { formatSlowList } from '../../scripts/slow-list.mjs';
// @ts-expect-error plain .mjs script, no types
import { parseArgs } from '../../scripts/test-full.mjs';
// @ts-expect-error plain .mjs script, no types
import { fileSeconds, globToRegExp, loadSets, listTestFiles, parseSlowList, partition, slowFiles, thresholdSeconds } from '../../scripts/lib/testSets.mjs';

const root = join(import.meta.dirname, '..', '..');

/** Test files found without the glob code under test: every `*.test.ts` below the four test roots. */
function testFilesByWalking(): string[] {
  const out: string[] = [];
  for (const base of ['packages', 'apps', 'tools']) {
    for (const pkg of readdirSync(join(root, base), { withFileTypes: true })) {
      if (!pkg.isDirectory()) continue;
      const dir = join(root, base, pkg.name, 'tests');
      try {
        for (const f of readdirSync(dir, { recursive: true }) as string[]) if (f.endsWith('.test.ts') && !f.includes('node_modules')) out.push(`${base}/${pkg.name}/tests/${f}`);
      } catch {
        /* a package with no tests directory */
      }
    }
  }
  for (const f of readdirSync(join(root, 'tests'), { recursive: true }) as string[]) if (f.endsWith('.test.ts')) out.push(`tests/${f}`);
  return out.sort();
}

describe('the fast set and the gate set cover every test file exactly once', () => {
  const { fast, gate, unmatched } = loadSets(root);
  const all = testFilesByWalking();

  it('every line of tests/slow-tests.txt matches a test file (a renamed or deleted slow test would silently leave the gate)', () => {
    expect(unmatched).toEqual([]);
  });

  it('no test file is in both sets, and none is in neither', () => {
    expect(fast.filter((f: string) => gate.includes(f))).toEqual([]);
    expect([...fast, ...gate].sort()).toEqual(all);
    expect(fast.length + gate.length).toBe(all.length);
    expect(gate.length).toBeGreaterThan(0);
    expect(fast.length).toBeGreaterThan(gate.length);
  });

  it('the files found by the config glob are the files found by walking the tree', () => {
    expect(listTestFiles(root)).toEqual(all);
  });
});

describe('the slow list and the sets', () => {
  it('a list line is a path or glob; blank lines and # lines are not entries', () => {
    expect(parseSlowList('# group\n\na/b.test.ts\n  c/*.test.ts  \n# more\n')).toEqual(['a/b.test.ts', 'c/*.test.ts']);
  });

  it('globs: * stays in one directory, ** crosses them, dots are literal', () => {
    const m = (g: string, p: string) => globToRegExp(g).test(p);
    expect(m('packages/*/tests/**/*.test.ts', 'packages/sim/tests/a.test.ts')).toBe(true);
    expect(m('packages/*/tests/**/*.test.ts', 'packages/sim/tests/x/y/a.test.ts')).toBe(true);
    expect(m('packages/*/tests/**/*.test.ts', 'packages/sim/src/tests/a.test.ts')).toBe(false);
    expect(m('tools/*/tests/*.test.ts', 'tools/content/tests/x/a.test.ts')).toBe(false);
    expect(m('a/b.test.ts', 'a/bxtest.ts')).toBe(false);
  });

  it('partition: matching files are the gate, the rest are fast, an entry that matches nothing is reported', () => {
    const files = ['a/1.test.ts', 'a/2.test.ts', 'b/3.test.ts', 'b/4.test.ts'];
    const r = partition(files, ['a/1.test.ts', 'b/*.test.ts', 'gone/5.test.ts']);
    expect(r.gate).toEqual(['a/1.test.ts', 'b/3.test.ts', 'b/4.test.ts']);
    expect(r.fast).toEqual(['a/2.test.ts']);
    expect(r.unmatched).toEqual(['gone/5.test.ts']);
    // two entries naming one file put it in the gate once
    expect(partition(files, ['a/1.test.ts', 'a/*.test.ts']).gate).toEqual(['a/1.test.ts', 'a/2.test.ts']);
  });
});

const result = (name: string, startTime: number, endTime: number, durations: number[] = []) => ({
  name: join(root, name),
  startTime,
  endTime,
  assertionResults: durations.map((duration) => ({ duration })),
});

describe('finding the files that took long in a report', () => {
  const report = {
    testResults: [
      result('packages/a/tests/quick.test.ts', 0, 3_000, [1000]),
      result('packages/a/tests/span.test.ts', 0, 25_000, [100]),
      result('packages/a/tests/summed.test.ts', 0, 1_000, [15_000, 10_000]),
      result('packages/a/tests/edge.test.ts', 0, 20_000),
      result('packages/a/tests/long.test.ts', 0, 130_000, [130_000]),
    ],
  };

  it('a file counts for the larger of its span and its summed test durations, in seconds', () => {
    expect(fileSeconds(report.testResults[1])).toBe(25);
    expect(fileSeconds(report.testResults[2])).toBe(25);
  });

  it('files at or over the threshold come back slowest first, relative to the root', () => {
    expect(slowFiles(report, 20, root).map((f: { file: string }) => f.file)).toEqual([
      'packages/a/tests/long.test.ts',
      'packages/a/tests/span.test.ts',
      'packages/a/tests/summed.test.ts',
      'packages/a/tests/edge.test.ts',
    ]);
    expect(slowFiles(report, 120, root).map((f: { file: string }) => f.file)).toEqual(['packages/a/tests/long.test.ts']);
  });

  it('the slow-list command prints a comment line and the paths, sorted', () => {
    expect(formatSlowList(report, 25, root).text).toBe(
      '# Measured: 3 file(s) at or over 25 s of test time in one run\npackages/a/tests/long.test.ts\npackages/a/tests/span.test.ts\npackages/a/tests/summed.test.ts\n',
    );
  });

  it('the threshold is 20 s unless TEST_SLOW_SECONDS holds a positive number', () => {
    expect(thresholdSeconds({})).toBe(20);
    expect(thresholdSeconds({ TEST_SLOW_SECONDS: '45' })).toBe(45);
    expect(thresholdSeconds({ TEST_SLOW_SECONDS: 'soon' })).toBe(20);
    expect(thresholdSeconds({ TEST_SLOW_SECONDS: '0' })).toBe(20);
  });
});

describe('the test commands take --set and pass the rest to vitest', () => {
  it('no --set means everything; --set takes fast, gate or all', () => {
    expect(parseArgs([])).toEqual({ set: 'all', extra: [] });
    expect(parseArgs(['--set', 'fast'])).toEqual({ set: 'fast', extra: [] });
    expect(parseArgs(['--set', 'gate', 'packages/sim', '--bail'])).toEqual({ set: 'gate', extra: ['packages/sim', '--bail'] });
    expect(parseArgs(['packages/sim', '--set', 'fast'])).toEqual({ set: 'fast', extra: ['packages/sim'] });
    expect(() => parseArgs(['--set', 'slow'])).toThrow(/fast, gate or all/);
    expect(() => parseArgs(['--set'])).toThrow(/fast, gate or all/);
  });
});
