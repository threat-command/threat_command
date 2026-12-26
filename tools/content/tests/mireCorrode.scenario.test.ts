// The Mire's spray corrodes machines (card B4): the scenario packages/sim/scenarios/u2050/units/fray/mire-corrodes-machines.json runs on the committed rules (every bound and recorded hash
// holds), and again on copies of the rules with one mechanism taken out (each must fail, and a NAMED check must be the one that does). The poison spray the Mire had is unchanged.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const SCENARIO = join(REPO, 'packages/sim/scenarios/u2050/units/fray/mire-corrodes-machines.json');
const PACKS = join(REPO, 'content/packs');

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

type WeaponEntry = { id: string; damage: { primary: number; primaryRadius: number; type: string }; range: number; delayBetweenShotsMs: { min: number }; targets: string[] };
type ObjectEntry = { id: string; weaponSets: { weapons: { slot: string; ref: string }[] }[] };

const readRules = <T>(file: string): T[] => (JSON.parse(readFileSync(join(PACKS, 'u2050-rules/rules', file), 'utf8')) as { entries: T[] }).entries;

/** A packs directory holding a copy of the 2050 rules after `edit` changed them; `edit` returns how many things it changed (a mutation that changes nothing proves nothing). */
function mutated(edit: (objects: ObjectEntry[], weapons: WeaponEntry[]) => number): { dir: string; changed: number } {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-mire-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const objectsPath = join(dir, 'u2050-rules/rules/objects.json');
  const weaponsPath = join(dir, 'u2050-rules/rules/weapons.json');
  const objects = JSON.parse(readFileSync(objectsPath, 'utf8')) as { entries: ObjectEntry[] };
  const weapons = JSON.parse(readFileSync(weaponsPath, 'utf8')) as { entries: WeaponEntry[] };
  const changed = edit(objects.entries, weapons.entries);
  writeFileSync(objectsPath, JSON.stringify(objects, null, 2));
  writeFileSync(weaponsPath, JSON.stringify(weapons, null, 2));
  return { dir, changed };
}

const spray = (weapons: WeaponEntry[]): WeaponEntry => weapons.find((w) => w.id === 'u2050.Weapon_CorrosiveMachines') as WeaponEntry;

const MUTATIONS: { mutation: string; edit: (objects: ObjectEntry[], weapons: WeaponEntry[]) => number; failing: RegExp }[] = [{
  mutation: 'the Mire has no second weapon (the rules before B4): the machines, the structures and the vehicles are left alone',
  edit: (objects) => { let n = 0; for (const s of (objects.find((o) => o.id === 'u2050.Mire') as ObjectEntry).weaponSets) { const b = s.weapons.length; s.weapons = s.weapons.filter((w) => w.slot !== 'secondary'); n += b - s.weapons.length; } return n; },
  failing: /FAIL health: fab health 900, expected 789\.99\.\.790\.01/,
}, {
  mutation: 'the spray does damage a machine armour takes nothing of (poison)',
  edit: (_o, weapons) => { spray(weapons).damage.type = 'poison'; return 1; },
  failing: /FAIL health: fab health 900, expected 789\.99\.\.790\.01/,
}, {
  mutation: 'the spray names no machine kind, so machine infantry is not its target',
  edit: (_o, weapons) => { const w = spray(weapons); const before = w.targets.length; w.targets = w.targets.filter((t) => t !== 'machine'); return before - w.targets.length; },
  failing: /FAIL alive: audit alive, expected dead/,
}, {
  mutation: 'the spray may hit aircraft in the air (airborneVehicle), so the Argent drone and Ferry are corroded',
  edit: (_o, weapons) => { spray(weapons).targets.push('airborneVehicle'); return 1; },
  failing: /FAIL health: drone health [0-9.]+, expected 89\.99\.\.90\.01/,
}];

describe('the Mire\'s spray on the real 2050 rules (card B4)', () => {
  it('the spray weapon is 4.4 unresistable every 12 ticks at range 60 with no radius, aimed at structures, vehicles and machines only; the poison spray is the one the Mire had', () => {
    const weapons = readRules<WeaponEntry>('weapons.json');
    const w = weapons.find((x) => x.id === 'u2050.Weapon_CorrosiveMachines') as WeaponEntry;
    expect(w).toMatchObject({ damage: { primary: 4.4, primaryRadius: 0, type: 'unresistable' }, range: 60, delayBetweenShotsMs: { min: 400 }, targets: ['structure', 'vehicle', 'machine'] });
    const poison = weapons.find((x) => x.id === 'u2050.Weapon_Corrosive') as WeaponEntry;
    expect(poison).toMatchObject({ damage: { primary: 8, primaryRadius: 20, type: 'poison' }, range: 60, delayBetweenShotsMs: { min: 250 }, targets: ['ground'] });
    const mire = readRules<ObjectEntry>('objects.json').find((o) => o.id === 'u2050.Mire') as ObjectEntry;
    expect(mire.weaponSets.map((s) => s.weapons)).toEqual([[{ slot: 'primary', ref: 'u2050.Weapon_Corrosive' }, { slot: 'secondary', ref: 'u2050.Weapon_CorrosiveMachines' }]]);
  });

  it('the scenario passes on the committed rules: every bound and every recorded hash', () => {
    const r = cli([SCENARIO, '--packs', PACKS]);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('PASS  u2050.units.fray.mire-corrodes-machines');
    expect(r.out).toContain('1 passed, 0 failed, 0 skipped');
    // 25 shots of 4.4 in 300 ticks: 110 off each target the spray reaches; the air targets keep what they had
    expect(r.out).toMatch(/health: fab health 790\.00, expected/);
    expect(r.out).toMatch(/health: tote health 90\.00, expected/);
    expect(r.out).toMatch(/health: wall health 440\.00, expected/);
    expect(r.out).toMatch(/health: canopy health 310\.00, expected/);
    expect(r.out).toMatch(/health: drone health 90, expected/);
    expect(r.out).toMatch(/health: ferry health 340, expected/);
    expect(r.out).toMatch(/recorded hashes match \(every 30 ticks\)/);
  }, 120_000);

  for (const m of MUTATIONS) {
    it(`fails when ${m.mutation}`, () => {
      const { dir, changed } = mutated(m.edit);
      expect(changed, 'the mutation changed something').toBeGreaterThan(0);
      const r = cli([SCENARIO, '--packs', dir]);
      expect(r.code).toBe(1);
      expect(r.out).toMatch(m.failing);
    }, 120_000);
  }
});
