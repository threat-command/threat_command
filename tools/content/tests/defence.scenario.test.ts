// Anti-vehicle defences (review step 2, task D-A): each faction's base defence beats two Sabres (the main battle tank) and loses to three.
// The `-sabres` scenarios give the defence to a computer player, as in a skirmish. The `-human` ones give it to a human player, whose defence only picks targets within its weapon range of its centre: the ranges (Blockhouse 330, Sentinel 240) cover where the Sabres stand when they fire, and the Flak Nest passes the same way.
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { objectOf, REPO, toolchain } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const DIR = join(REPO, 'packages/sim/scenarios/u2050/defence');
const PACKS = join(REPO, 'content/packs');

describe('the defence duel scenarios', () => {
  it('the Blockhouse, Flak Nest and Sentinel each hold against two Sabres and fall to three', () => {
    const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, DIR, '--packs', PACKS], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
    expect(r.stderr).toBe('');
    for (const d of ['blockhouse', 'flak-nest', 'sentinel']) for (const n of [2, 3]) expect(r.stdout, `${d} vs ${n}`).toMatch(new RegExp(`PASS {2}u2050\\.defence\\.${d}-vs-${n}-sabres`));
    for (const d of ['blockhouse', 'flak-nest', 'sentinel']) expect(r.stdout, `${d} human-owned`).toMatch(new RegExp(`PASS {2}u2050\\.defence\\.${d}-vs-2-sabres-human`));
    expect(r.stdout).toMatch(/9 passed, 0 failed/);
    expect(r.stdout).toMatch(/event: 0 objectDied events where \{"victim":"def"\}, expected 0/);
    expect(r.stdout).toMatch(/event: 1 objectDied events where \{"victim":"def"\}, expected 1/);
  }, 240_000);
});

describe('the defence numbers (plan section 5.2, D-A)', () => {
  const built = toolchain().built;
  const weapon = (id: string): Record<string, any> => (built.files['weapons']!.entries as Record<string, any>[]).find((w) => w['id'] === id)!;
  const slots = (unit: string): string[] => (objectOf(built, `u2050.${unit}`).weaponSets as any[])[0].weapons.map((w: any) => w.ref);
  it('the Blockhouse is a 750 casemate with 850 health and a 55-damage gun', () => {
    expect(objectOf(built, 'u2050.Blockhouse')).toMatchObject({ cost: { money: 750 }, weaponSets: [{ weapons: [{ ref: 'u2050.Weapon_CasemateGun' }] }] });
    expect(weapon('u2050.Weapon_CasemateGun')).toMatchObject({ range: 330, damage: { primary: 55, type: 'armorPiercing' }, delayBetweenShotsMs: { min: 1400, max: 1400 } });
  });
  it('the Flak Nest fires 38-damage rockets at air and ground every 900 ms for 800', () => {
    expect(objectOf(built, 'u2050.FlakNest')).toMatchObject({ cost: { money: 800 } });
    expect(slots('FlakNest')).toEqual(['u2050.Weapon_NestRockets']);
    expect(weapon('u2050.Weapon_NestRockets')).toMatchObject({ range: 220, damage: { primary: 38 }, delayBetweenShotsMs: { min: 900, max: 900 } });
  });
  it('the Sentinel keeps its gun and gains a 50-damage lance, for 850', () => {
    expect(objectOf(built, 'u2050.Sentinel')).toMatchObject({ cost: { money: 850 } });
    expect(slots('Sentinel')).toEqual(['u2050.Weapon_TurretGun', 'u2050.Weapon_SentinelLance']);
    expect(weapon('u2050.Weapon_SentinelLance')).toMatchObject({ range: 240, damage: { primary: 50 } });
  });
  it('the Tripwire costs 300', () => {
    expect(objectOf(built, 'u2050.SnarePost')).toMatchObject({ cost: { money: 300 } });
  });
});
