// Five Fingers Jack witnesses on the real Marrowdyke map (campaign 2.1), with the Null Directive and Kiln AIs running; the CLI runs as a subprocess, as `npm run scenario` does.
// `jack-witness-marrowdyke` (the switch off): four Jacks turn Null Directive machines, move and attack, the machines go back after 30 s and take orders as Null's, re-Jacks follow the reload, and a
// killed held machine is replaced. `jack-theft-marrowdyke` (the mission's theft switch on, set by tools/content/tests/jackTheftProbe.ts): Jacks take Kiln vehicles that stay Fray's.
// Both pass their checkpoints (save and load inside an active Override), and with the switch off the Kiln vehicles are refused, so the theft scenario fails without the probe.
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const WITNESS = join(REPO, 'packages/sim/scenarios/u2050/witness');
const PACKS = join(REPO, 'content/packs');
const REFS = join(REPO, 'packages/mapkit/cli/mapRefs.ts');
const THEFT_PROBE = join(REPO, 'tools/content/tests/jackTheftProbe.ts');
// Outside scenarios/u2050 on purpose: it passes only with the probe (the mission's switch), and the gate's plain u2050 sweep runs no probe.
const THEFT = join(REPO, 'packages/sim/scenarios/probe-only/jack-theft-marrowdyke.json');

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(REPO, 'content/packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

describe('the Jack on Marrowdyke, the switch off (the skirmish Jack)', () => {
  it('turns, moves, attacks, returns and re-Jacks machines with the AIs running; every check is green and the checkpoints inside the Overrides restore', () => {
    const r = cli([join(WITNESS, 'jack-witness-marrowdyke.json'), '--packs', PACKS, '--map-refs', REFS, '--checkpoint-at', '1600,2000,3500,4400', '--checkpoint-continue', '600']);
    expect(r.err).toBe('');
    expect(r.out).toMatch(/^PASS {2}u2050\.units\.fray\.jack-witness-marrowdyke/m);
    expect(r.out).not.toMatch(/^\s+FAIL /m);
    expect(r.out).toMatch(/checkpoints: 4 of 4 reached/);
    expect(r.out).toMatch(/checkpoint conformance: 1 of 1 scenarios pass, 0 fail/);
    expect(r.code).toBe(0);
  }, 300_000);
});

describe('the Jack on Marrowdyke, the theft switch on (Five Fingers P1)', () => {
  it('takes a Kiln Hauler, a Ram and a Thresher; the taken vehicles stay Fray\'s five minutes later, obey orders, a re-Jack follows the reload, and the checkpoints restore', () => {
    const r = cli([THEFT, '--packs', PACKS, '--map-refs', REFS, '--probe', THEFT_PROBE, '--checkpoint-at', '1600,3000,6000', '--checkpoint-continue', '900']);
    expect(r.err).toBe('');
    expect(r.out).toMatch(/^PASS {2}u2050\.witness\.jack-theft-marrowdyke/m);
    expect(r.out).not.toMatch(/^\s+FAIL /m);
    expect(r.out).toMatch(/checkpoint conformance: 1 of 1 scenarios pass, 0 fail/);
    expect(r.code).toBe(0);
  }, 300_000);

  it('without the switch the same scenario fails: the Jack refuses the Kiln vehicles', () => {
    const r = cli([THEFT, '--packs', PACKS, '--map-refs', REFS]);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/^FAIL  u2050\.witness\.jack-theft-marrowdyke/m);
    expect(r.out).toMatch(/FAIL owner: kh1 is owned by c at tick 1450, expected a/);
  }, 300_000);
});
