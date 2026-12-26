// The aircraft sortie scenarios (review step 2, tasks A0 and A): each jet takes off, fires its sortie, lands, re-arms and flies again, and the numbers per sortie are the plan's section 4.4.
// A failed recorded hash is not a failure here (task R re-records them); every bound has to hold.
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { objectOf, REPO, toolchain } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const DIR = join(REPO, 'packages/sim/scenarios/u2050/air');
const PACKS = join(REPO, 'content/packs');

describe('the aircraft sortie scenarios', () => {
  it('Shrike, Shade, Flint and Comet each fly their order as one sortie, re-arm and fly again', () => {
    const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, DIR, '--packs', PACKS], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
    expect(r.stderr).toBe('');
    for (const id of ['jet-resortie', 'shade-resortie', 'flint-resortie', 'comet-resortie']) expect(r.stdout, id).toContain(`u2050.air.${id}`);
    const failures = r.stdout.split('\n').filter((l) => /^\s+FAIL /.test(l) && !/FAIL hashes:/.test(l));
    expect(failures).toEqual([]);
    expect(r.stdout).toMatch(/event: 10 tookOff events, expected 10/);
    expect(r.stdout).toMatch(/event: 20 weaponFired events where \{"source":"jet"\}, expected 20/);
    expect(r.stdout).toMatch(/event: 10 weaponFired events where \{"source":"jet"\}, expected 10/);
    expect(r.stdout).toMatch(/event: 4 weaponFired events where \{"source":"jet"\}, expected 4/);
  }, 240_000);
});

describe('the per-sortie numbers of the aircraft (plan section 4.4)', () => {
  const built = toolchain().built;
  const weapon = (id: string): Record<string, any> => (built.files['weapons']!.entries as Record<string, any>[]).find((w) => w['id'] === id)!;
  const primary = (unit: string): Record<string, any> => {
    const set = (objectOf(built, `u2050.${unit}`).weaponSets as any[])[0];
    return weapon(set.weapons[0].ref);
  };
  it('Shrike carries four 46-damage missiles per sortie (the 40 of plan section 4.4, plus the balance pass\'s 15%)', () => {
    expect(primary('Shrike')).toMatchObject({ clipSize: 4, damage: { primary: 46 } });
  });
  it('Shade carries two 30-damage strike missiles with a 15 blast radius, each releasing four loitering munitions (FI-6a-11)', () => {
    expect(primary('Shade')).toMatchObject({ clipSize: 2, damage: { primary: 30, primaryRadius: 15 } });
  });
  it('Flint carries four 34.5-damage flame rockets with a 25 blast radius (30 plus the balance pass\'s 15%)', () => {
    expect(primary('Flint')).toMatchObject({ clipSize: 4, damage: { primary: 34.5, primaryRadius: 25, type: 'flame' } });
  });
  it('Comet drops one 400-damage bomb with a 60 blast radius, from a weapon of its own', () => {
    expect(primary('Comet')).toMatchObject({ id: 'u2050.Weapon_CometBomb', clipSize: 1, damage: { primary: 400, primaryRadius: 60 } });
  });
  it('Mantis is a gunship that fires 11.5 explosion every 300 ms out to 160 (10 plus the balance pass\'s 15%)', () => {
    expect(primary('Mantis')).toMatchObject({ range: 160, damage: { primary: 11.5, type: 'explosion' }, delayBetweenShotsMs: { min: 300, max: 300 } });
  });
});
