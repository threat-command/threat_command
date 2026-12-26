// Generals group test 3 (sim, tester, 2026-12-13): the Argent generals tested together. Four scenarios under packages/sim/scenarios/u2050/generals/sim-*.json: a Hardlight Relay Pylon under a
// Canopy's dome (the dome covers units, not structures: the pylon dies at tick 122 in full, the dome breaks at 262 on the Canopy), Strike Corridor over a dome and a Vigil (the dome soaks four
// bomb hits, the Vigil never fires), Total Network with a Rookery (its drones fire only inside the power, 900 ticks from 100), and a Kiln, a Fray and a Null Directive match with their mode
// upgrades (no general upgrade, no Argent card science; an Argent control buys one). Each runs on the committed rules with its recorded hashes, and the checkpoints taken in the middle of
// the dome break, the Strike Corridor run and the Total Network power restore to the same hashes.
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const DIR = join(REPO, 'packages/sim/scenarios/u2050/generals');
const PACKS = join(REPO, 'content/packs');
const MAP_REFS = join(REPO, 'packages/mapkit/cli/mapRefs.ts');
const S = (name: string): string => join(DIR, `${name}.json`);

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args, '--packs', PACKS, '--map-refs', MAP_REFS], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

describe('Argent generals together (group test 3)', () => {
  it('the four scenarios pass on the committed rules, every recorded hash matching', () => {
    const r = cli(['sim-hardlight-dome-pylon', 'sim-strike-corridor-defended', 'sim-total-network-rookery', 'sim-other-factions-untouched'].map(S));
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('4 passed, 0 failed, 0 skipped');
  }, 120_000);

  it('the pylon run checkpointed while the dome holds the pool (100, 200), and after it breaks with the Canopy taking fire (270, 290), restores to the same hashes', () => {
    const r = cli([S('sim-hardlight-dome-pylon'), '--checkpoint-at', '100,200,270,290', '--checkpoint-continue', '100']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
  }, 120_000);

  it('the Strike Corridor run checkpointed as the bombs fall inside the dome (150) and after the dome breaks (220, 300) restores to the same hashes', () => {
    const r = cli([S('sim-strike-corridor-defended'), '--checkpoint-at', '150,220,300', '--checkpoint-continue', '150']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
  }, 120_000);

  it('the Total Network run checkpointed while the drones fire (150, 500) and one tick before the power ends (1000) restores to the same hashes', () => {
    const r = cli([S('sim-total-network-rookery'), '--checkpoint-at', '150,500,1000', '--checkpoint-continue', '200']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
  }, 120_000);
});
