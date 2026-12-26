// The TP3 gate, sim half (docs/plans/two-paths.md section 8): the engine-native test game's scenario (packs/tn-rules, tn-maps; the sim's synthetic skirmish re-namespaced) plays two skirmish
// AIs for ten minutes, matches its recorded hashes, and replays from its own command log with the controllers off to the same hashes. The CLI is run as a real subprocess, as
// `npm run scenario -- packages/sim/scenarios/native --packs content/packs --replay` does.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../../../..', import.meta.url));
const CLI = join(ROOT, 'packages/sim/cli/scenario.ts');
const NATIVE = join(ROOT, 'packages/sim/scenarios/native');
const PACKS = join(ROOT, 'content/packs');

function cli(args: string[]) {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

describe('the engine-native game, run from content/packs by the scenario CLI', () => {
  it('plays: the AIs build, train, gather and fight; every expectation and all 600 recorded hashes hold; a second run prints the same', () => {
    const a = cli([NATIVE, '--packs', PACKS]);
    expect(a.err).toBe('');
    expect(a.code).toBe(0);
    expect(a.out).toContain('PASS  native.tn-skirmish-ai');
    expect(a.out).toContain('600 recorded hashes match (every 30 ticks)');
    expect(a.out).toMatch(/\d+ unitProduced events, expected 20\.\.\*/);
    expect(a.out).toContain('1 passed, 0 failed, 0 skipped');
    expect(a.out).not.toMatch(/zh[.-]/);
    expect(cli([NATIVE, '--packs', PACKS]).out).toBe(a.out);
  }, 120_000);

  it('replays from its own command log with the controllers off, to the same 600 hashes and the same final hash', () => {
    const r = cli([NATIVE, '--packs', PACKS, '--replay']);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/replay native\.tn-skirmish-ai: controllers off, \d+ logged commands, 600 recorded hashes match \(every 30 ticks\); final hash [0-9a-f]{8} vs live [0-9a-f]{8}: SAME/);
    const logged = Number(/(\d+) logged commands/.exec(r.out)?.[1]);
    expect(logged).toBeGreaterThan(100); // the AIs' commands are in the log: a replay of nothing would match nothing
  }, 120_000);

  it('fails when a recorded hash is wrong, so the match above proves something', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gen-native-'));
    const file = join(dir, 'drift.json');
    const sc = JSON.parse(readFileSync(join(NATIVE, 'tn-skirmish-ai.json'), 'utf8')) as { hashes: { values: string[] } };
    sc.hashes.values[300] = '00000000';
    writeFileSync(file, JSON.stringify(sc));
    const r = cli([file, '--packs', PACKS]);
    expect(r.code).toBe(1);
    expect(r.out).toContain('FAIL  native.tn-skirmish-ai');
  }, 120_000);

  it('is skipped, and fails under GEN_REAL_REQUIRED, when the game\'s pack is not there', () => {
    const r = cli([NATIVE, '--packs', join(tmpdir(), 'gen-no-such-packs')]);
    expect(r.code).toBe(1);
  }, 120_000);
});
