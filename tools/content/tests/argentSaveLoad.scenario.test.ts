// QA (generals track, 2050 rules): save and load across the Argent slices built apart. A checkpoint is taken, restored into a fresh world, run on beside the original, and compared hash for hash.
// The escort laser's projectile field (`aimedAt`) and the ablative layer's counter are both state the checkpoint must carry. Each mutation (the field left out of the checkpoint) must fail on a named state difference.
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const PACKS = join(REPO, 'content/packs');
const VIGIL = join(REPO, 'packages/sim/scenarios/u2050/argent/vigil-point-defence.json');
const VIGIL_TALON = join(REPO, 'packages/sim/scenarios/u2050/argent/vigil-talon-escort.json');
const ABLATIVE = join(REPO, 'packages/sim/scenarios/u2050/air/ablative-airframes.json');
const COMET_ABLATIVE = join(REPO, 'packages/sim/scenarios/u2050/air/comet-ablative-cover.json');

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

describe('save and load across the Argent slices', () => {
  it('a Vigil escort run checkpointed while missiles are in flight toward a friend restores to the same hashes', () => {
    const r = cli([VIGIL, '--packs', PACKS, '--checkpoint-at', '20,40,60,80,100,120', '--checkpoint-continue', '300']);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/checkpoints: 6 of 6 reached/);
    expect(r.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
  }, 300_000);

  it('the same run with the projectile\'s aimedAt left out of the checkpoint fails at tick 40 on the missile\'s aimedAt (the field is what the escort rule reads)', () => {
    const r = cli([VIGIL, '--packs', PACKS, '--checkpoint-at', '20,40,60,80,100,120', '--checkpoint-continue', '300', '--checkpoint-omit', 'ai.missile.aimedAt']);
    expect(r.code).not.toBe(0);
    expect(r.out).toContain('FAIL checkpoint at tick 40');
    expect(r.out).toMatch(/components\[1\]\(ai\.missile\)\.aimedAt: \d+ \(original\) vs "missing" \(restored\)/);
  }, 300_000);

  it('a Vigil escort run with a Talon missile aimed at a friend Talon restores to the same hashes', () => {
    const r = cli([VIGIL_TALON, '--packs', PACKS, '--checkpoint-at', '5,12,17,25,60', '--checkpoint-continue', '200']);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/checkpoints: 5 of 5 reached/);
    expect(r.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
  }, 300_000);

  it('an ablative layer checkpointed after it has been used up (ticks 815, 816) and before the renewal restores to the same hashes; with the layer left out it fails on the layer', () => {
    const ok = cli([ABLATIVE, '--packs', PACKS, '--checkpoint-at', '805,815,816,900,2400,2401', '--checkpoint-continue', '300']);
    expect(ok.code).toBe(0);
    expect(ok.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
    const bad = cli([ABLATIVE, '--packs', PACKS, '--checkpoint-at', '815,816', '--checkpoint-continue', '300', '--checkpoint-omit', 'upgrade.ablativeLayer.layer']);
    expect(bad.code).not.toBe(0);
    expect(bad.out).toMatch(/upgrade\.ablativeLayer\)\.layer: 0 \(original\) vs "missing"/);
  }, 600_000);

  it('a Comet holding Ablative Airframes through a covered sortie restores to the same hashes', () => {
    const r = cli([COMET_ABLATIVE, '--packs', PACKS, '--checkpoint-at', '900,1100,1200,1300,1450,2300', '--checkpoint-continue', '300']);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/checkpoints: 6 of 6 reached/);
    expect(r.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
  }, 600_000);
});
