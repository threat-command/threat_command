// The 2050 gate, sim half (docs/plans/two-paths.md TP5): Argent against Kiln, skirmish AI against skirmish AI, on a generated 2-player and a generated 4-player map, from the committed u2050
// ruleset alone. The CLI is run as a real subprocess, as `npm run scenario -- packages/sim/scenarios/u2050 --packs content/packs --map-refs packages/mapkit/cli/mapRefs.ts` does.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const DIR = join(REPO, 'packages/sim/scenarios/u2050');
/** The two skirmish matches; the ability scenarios under `abilities/` have their own tests (abilities.scenario.test.ts). */
const MATCHES = [join(DIR, 's-2p-12.json'), join(DIR, 's-4p-22.json')];
const PACKS = join(REPO, 'content/packs');
const REFS = join(REPO, 'packages/mapkit/cli/mapRefs.ts');

function cli(args: string[]) {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

const scenarioCopy = (file: string, edit: (s: any) => void): string => {
  const sc = JSON.parse(readFileSync(join(DIR, file), 'utf8'));
  edit(sc);
  const path = join(mkdtempSync(join(tmpdir(), 'gen-u2050-')), file);
  writeFileSync(path, JSON.stringify(sc));
  return path;
};

describe('the 2050 skirmish scenarios, run from content/packs by the scenario CLI', () => {
  it('play: both sides build, gather, train and fight; every bound and all 600 recorded hashes of each match hold; a second run prints the same', () => {
    const a = cli([...MATCHES, '--packs', PACKS, '--map-refs', REFS]);
    expect(a.err).toBe('');
    expect(a.code).toBe(0);
    expect(a.out).toContain('PASS  u2050.argent-vs-kiln-2p');
    expect(a.out).toContain('PASS  u2050.argent-vs-kiln-4p');
    expect(a.out.match(/600 recorded hashes match \(every 30 ticks\)/g)?.length).toBe(2);
    expect(a.out).toMatch(/\d+ supplyDelivered events, expected \d+\.\.\*/);
    expect(a.out).toMatch(/exists: a has \d+ u2050\.Ferry at tick 4500/);
    expect(a.out).toMatch(/exists: b has \d+ u2050\.Hauler at tick 4500/);
    expect(a.out).toMatch(/exists: d has \d+ u2050\.AssemblyPlant at tick 4500/);
    expect(a.out).toContain('2 passed, 0 failed, 0 skipped');
    expect(a.out).not.toMatch(/zh[.-]/);
    expect(cli([...MATCHES, '--packs', PACKS, '--map-refs', REFS]).out).toBe(a.out);
  }, 180_000);

  it('replay from their own command logs with the controllers off, to the same hashes and the same final hash', () => {
    const r = cli([...MATCHES, '--packs', PACKS, '--map-refs', REFS, '--replay']);
    expect(r.code).toBe(0);
    expect(r.out.match(/controllers off, \d+ logged commands, 600 recorded hashes match \(every 30 ticks\); final hash [0-9a-f]{8} vs live [0-9a-f]{8}: SAME/g)?.length).toBe(2);
    const logged = [...r.out.matchAll(/(\d+) logged commands/g)].map((m) => Number(m[1]));
    for (const n of logged) expect(n).toBeGreaterThan(50); // the AIs' commands are in the log: a replay of nothing would match nothing (Phase J: the 2-player match logs 99 now that the Argent ends it early, was 110; this is a non-empty guard, not a bound on the AI)
  }, 180_000);

  it('fail when a recorded hash is wrong, so the matches above prove something', () => {
    const path = scenarioCopy('s-2p-12.json', (s) => { s.hashes.values[300] = '00000000'; });
    const r = cli([path, '--packs', PACKS, '--map-refs', REFS]);
    expect(r.code).toBe(1);
    expect(r.out).toContain('FAIL  u2050.argent-vs-kiln-2p');
  }, 120_000);

  it('fail when a behavioural bound is not met: a side that had to field a thousand Rams', () => {
    const path = scenarioCopy('s-2p-12.json', (s) => { delete s.hashes; s.expect.find((e: any) => e.where?.template === 'u2050.Ram').min = 1000; });
    const r = cli([path, '--packs', PACKS, '--map-refs', REFS]);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAIL .*unitProduced events where \{"template":"u2050\.Ram"\}, expected 1000\.\.\*/);
  }, 120_000);

  it('are refused when the map is not the one they were recorded on, naming both hashes', () => {
    const path = scenarioCopy('s-2p-12.json', (s) => { s.map.logicHash = 'a'.repeat(64); });
    const r = cli([path, '--packs', PACKS, '--map-refs', REFS]);
    expect(r.code).not.toBe(0);
    expect(r.out + r.err).toMatch(/aaaaaaaa/);
  }, 120_000);

  it('are skipped, and fail under GEN_REAL_REQUIRED, when the game\'s pack is not there', () => {
    const r = cli([...MATCHES, '--packs', join(tmpdir(), 'gen-no-such-packs'), '--map-refs', REFS]);
    expect(r.code).toBe(1);
  }, 120_000);
});
