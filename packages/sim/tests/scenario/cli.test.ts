// `npm run scenario` (plan 10.2, WP-A acceptance criterion 5): exit codes 0/1/2, --record, --json, --trace, GEN_REAL_REQUIRED,
// and two runs giving identical output. The CLI is run as a real subprocess.
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../../../..', import.meta.url));
const CLI = join(ROOT, 'packages/sim/cli/scenario.ts');
const SYNTHETIC = join(ROOT, 'packages/sim/scenarios/synthetic');
const ZH = join(ROOT, 'packages/sim/scenarios/zh');

function cli(args: string[], env: Record<string, string> = {}) {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    env: { ...process.env, GEN_REAL_REQUIRED: '', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs'), ...env },
  });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

describe('scenario CLI exit codes', () => {
  it('0 when every expectation holds', () => {
    const r = cli([join(SYNTHETIC, 'guard.json')]);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('PASS  synthetic.guard-flee');
    expect(r.out).toContain('1 passed, 0 failed, 0 skipped');
  });

  it('1 when an expectation fails, and the output says which and what was measured', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gen-scn-'));
    const file = join(dir, 'fail.json');
    const sc = JSON.parse(readFileSync(join(SYNTHETIC, 'guard.json'), 'utf8')) as { expect: unknown[] };
    sc.expect.push({ check: 'endTick', min: 1, max: 10 });
    writeFileSync(file, JSON.stringify(sc));
    const r = cli([file]);
    expect(r.code).toBe(1);
    expect(r.out).toContain('FAIL  synthetic.guard-flee');
    expect(r.out).toContain('FAIL endTick: ended at tick 500, expected 1..10');
    expect(r.out).toContain('0 passed, 1 failed');
  });

  it('1 when a recorded hash no longer matches', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gen-scn-'));
    const file = join(dir, 'drift.json');
    const sc = JSON.parse(readFileSync(join(SYNTHETIC, 'guard.json'), 'utf8')) as Record<string, unknown>;
    sc.hashes = { every: 100, values: ['00000000'] };
    writeFileSync(file, JSON.stringify(sc));
    const r = cli([file]);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAIL hashes: hash at tick 100 is [0-9a-f]{8}, recorded 00000000/);
  });

  it('2 for usage errors and I/O errors', () => {
    expect(cli([]).code).toBe(2);
    expect(cli(['--bogus', SYNTHETIC]).code).toBe(2);
    expect(cli(['--packs']).code).toBe(2);
    const missing = cli([join(tmpdir(), 'gen-does-not-exist.json')]);
    expect(missing.code).toBe(2);
    expect(missing.err).toContain('cannot read');
    const dir = mkdtempSync(join(tmpdir(), 'gen-scn-'));
    writeFileSync(join(dir, 'bad.json'), '{"schema":"gen.scenario/0"}');
    const bad = cli([join(dir, 'bad.json')]);
    expect(bad.code).toBe(2);
    expect(bad.err).toContain('invalid scenario');
    expect(bad.err).toContain('run.maxTicks');
    writeFileSync(join(dir, 'broken.json'), '{');
    expect(cli([join(dir, 'broken.json')]).code).toBe(2);
  });

  // The whole synthetic directory is 160+ scenarios and about 25 s of one core when the machine is quiet (24 s measured at a load average of 41, one run alone). One test for all of them timed out at
  // the 60 s default whenever the full suite ran beside other workers on a loaded machine (load 40-60), though it passes alone. The cost is the sum of independent scenarios, so the directory is run
  // in chunks of 20 files, each its own test with its own budget: a chunk is about 3 s alone and has 120 s, and a slow machine fails a chunk only when it is 40 times slower than a quiet one. The
  // chunks are cut from the directory listing at run time, so a scenario added tomorrow joins one, and the last test pins that the chunks cover every file.
  const FILES = readdirSync(SYNTHETIC).filter((f) => f.endsWith('.json')).sort();
  const CHUNK = 20;
  const CHUNKS = Array.from({ length: Math.ceil(FILES.length / CHUNK) }, (_, i) => FILES.slice(i * CHUNK, (i + 1) * CHUNK));
  it.each(CHUNKS.map((files, i) => [i + 1, files] as const))('the synthetic directory passes: part %i', (_n, files) => {
    const r = cli(files.map((f) => join(SYNTHETIC, f)));
    expect(r.code, r.out.split('\n').filter((l) => /^(FAIL|ERROR)/.test(l)).join('\n')).toBe(0);
    const passed = Number(/(\d+) passed, 0 failed, 0 skipped/.exec(r.out)?.[1]);
    expect(passed).toBeGreaterThanOrEqual(files.length);
  }, 120_000);

  it('the chunks cover the whole synthetic directory, and it is not a handful', () => {
    expect(CHUNKS.flat().sort()).toEqual(FILES);
    expect(FILES.length).toBeGreaterThanOrEqual(100);
    expect(CHUNKS.length).toBeGreaterThanOrEqual(5);
  });
});

describe('real-data scenarios', () => {
  it('are skipped with a message when the pack is missing, and the skip is a failure under GEN_REAL_REQUIRED=1', () => {
    const skipped = cli([ZH]);
    expect(skipped.code).toBe(0);
    expect(skipped.out).toMatch(/SKIP {2}zh\.crusaders-vs-overlords/);
    expect(skipped.out).toContain('not found');
    const required = cli([ZH], { GEN_REAL_REQUIRED: '1' });
    expect(required.code).toBe(1);
    expect(required.out).toMatch(/FAIL {2}zh\.crusaders-vs-overlords/);
  });
});

describe('--record, --json, --trace', () => {
  it('--record writes hashes into the file, and the next plain run verifies them', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gen-scn-'));
    const file = join(dir, 'g.json');
    copyFileSync(join(SYNTHETIC, 'guard.json'), file);
    expect(JSON.parse(readFileSync(file, 'utf8')).hashes).toBeUndefined();
    const rec = cli([file, '--record']);
    expect(rec.code).toBe(0);
    expect(rec.out).toContain('recorded 16 hashes (every 30)');
    const saved = JSON.parse(readFileSync(file, 'utf8')) as { hashes: { every: number; values: string[] } };
    expect(saved.hashes.every).toBe(30);
    expect(saved.hashes.values).toHaveLength(16); // 500 ticks / 30
    const again = cli([file]);
    expect(again.code).toBe(0);
    expect(again.out).toContain('ok   hashes: 16 recorded hashes match');
    const rerecord = cli([file, '--record']);
    expect((JSON.parse(readFileSync(file, 'utf8')) as typeof saved).hashes.values).toEqual(saved.hashes.values);
    expect(rerecord.code).toBe(0);
  });

  it('two runs print byte-identical output', () => {
    const a = cli([join(SYNTHETIC, 'determinism.json')]);
    const b = cli([join(SYNTHETIC, 'determinism.json')]);
    expect(a.code).toBe(0);
    expect(a.out).toBe(b.out);
  });

  it('--json prints machine-readable results', () => {
    const r = cli([join(SYNTHETIC, 'guard-engage.json'), '--json']);
    const results = JSON.parse(r.out) as { id: string; ok: boolean; finalHash: string; checks: unknown[] }[];
    expect(results).toHaveLength(1);
    expect(results[0]?.id).toBe('synthetic.guard-engage');
    expect(results[0]?.ok).toBe(true);
    expect(results[0]?.finalHash).toMatch(/^[0-9a-f]{8}$/);
  });

  it('--trace prints one line per tick for the named object', () => {
    const r = cli([join(SYNTHETIC, 'guard-engage.json'), '--trace', 'g']);
    const lines = r.out.split('\n').filter((l) => l.startsWith('t') && l.includes(' g pos '));
    expect(lines).toHaveLength(400);
    expect(lines[0]).toMatch(/^t1 g pos \(400\.0, 400\.0, 0\.0\) yaw 0\.000 ai /);
  });
});
