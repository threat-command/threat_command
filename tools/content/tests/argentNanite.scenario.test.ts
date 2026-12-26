// B6 of the Argent unit pass: the Nanite Cloud's new width and damage (75 a second within 225, docs/components/drone-cloud.md), proved on the real 2050 rules by
// packages/sim/scenarios/u2050/argent/nanite-cloud-fusion-plant.json: a cloud held over a Kiln Fusion Plant destroys it, and the same scenario on main's numbers (7.5 every 15 ticks, radius 150)
// leaves the plant alive on the named check. The committed rules must pass every check and every recorded hash.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const FILE = join(REPO, 'packages/sim/scenarios/u2050/argent/nanite-cloud-fusion-plant.json');
const PACKS = join(REPO, 'content/packs');
const NANITES = 'u2050.Weapon_DroneCloudNanites';

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

type Weapon = { id: string; damage: { primary: number; primaryRadius: number } };

/** A packs directory holding a copy of the 2050 rules with the nanite weapon set to `damage` a shot and `radius`. */
function withNanites(damage: number, radius: number): string {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-nanite-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const file = join(dir, 'u2050-rules/rules/weapons.json');
  const doc = JSON.parse(readFileSync(file, 'utf8')) as { entries: Weapon[] };
  const weapon = doc.entries.find((w) => w.id === NANITES);
  expect(weapon, `${NANITES} is in the rules`).toBeDefined();
  (weapon as Weapon).damage.primary = damage;
  (weapon as Weapon).damage.primaryRadius = radius;
  writeFileSync(file, JSON.stringify(doc, null, 2));
  return dir;
}

describe('the Nanite Cloud at 75 a second within 225: a held cloud destroys a Fusion Plant', () => {
  it('passes on the committed rules, every check and every recorded hash', () => {
    const r = cli([FILE, '--packs', PACKS, '--replay']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('PASS  u2050.argent.nanite-cloud-fusion-plant');
    expect(r.out).toContain('ok   alive: plantIn dead, expected dead');
    expect(r.out).toContain('ok   health: bunkerIn health 1100, expected 1099.99..1100.01');
    expect(r.out).toContain('1 passed, 0 failed, 0 skipped');
  }, 120_000);

  it('fails on main\'s numbers (7.5 every 15 ticks, radius 150): the Fusion Plant is alive at 350', () => {
    const r = cli([FILE, '--packs', withNanites(7.5, 150)]);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAIL alive: plantIn alive, expected dead/);
    expect(r.out).toMatch(/FAIL health: bunkerIn health 2300, expected 1099\.99\.\.1100\.01/);
  }, 120_000);
});
