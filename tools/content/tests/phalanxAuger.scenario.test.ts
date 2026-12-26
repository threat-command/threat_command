// The Phalanx's shield and hammer and the Auger's drill on the real 2050 rules (docs/plans/null-directive-completion.md WP3 and WP4, docs/components/cover-shield.md): the scenarios
// packages/sim/scenarios/u2050/abilities/{phalanx-shield,auger-drill}.json run on the committed rules (every bound and recorded hash holds), and again on copies of the rules with one mechanism
// taken out (each must fail, and a NAMED check must be the one that does).
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const SHIELD = join(REPO, 'packages/sim/scenarios/u2050/abilities/phalanx-shield.json');
const DRILL = join(REPO, 'packages/sim/scenarios/u2050/abilities/auger-drill.json');
const PACKS = join(REPO, 'content/packs');

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

type Component = { key: string; type: string; config: Record<string, unknown> };
type ObjectEntry = { id: string; components: Component[]; armorSets: { armor: string }[] };
type WeaponEntry = { id: string; targets: string[] };

/** A packs directory holding a copy of the 2050 rules after `edit` changed them; `edit` returns how many things it changed (a mutation that changes nothing proves nothing). */
function mutated(edit: (objects: ObjectEntry[], weapons: WeaponEntry[]) => number): { dir: string; changed: number } {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-phalanx-'));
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

const phalanx = (objects: ObjectEntry[]): ObjectEntry => objects.find((o) => o.id === 'u2050.Phalanx') as ObjectEntry;
const weapon = (weapons: WeaponEntry[], id: string): WeaponEntry => weapons.find((w) => w.id === id) as WeaponEntry;

const MUTATIONS: { scenario: string; id: string; mutation: string; edit: (objects: ObjectEntry[], weapons: WeaponEntry[]) => number; failing: RegExp }[] = [{
  scenario: SHIELD, id: 'u2050.abilities.phalanx-shield',
  mutation: 'the Phalanx has no coverShield component',
  edit: (objects) => { const p = phalanx(objects); const before = p.components.length; p.components = p.components.filter((c) => c.type !== 'coverShield'); return before - p.components.length; },
  failing: /FAIL health: sa health 75, expected 144\.99\.\.145\.01/,
}, {
  scenario: SHIELD, id: 'u2050.abilities.phalanx-shield',
  mutation: 'the cover radius is 10, so the Stalker 30 behind the Phalanx is out of it',
  edit: (objects) => { let n = 0; for (const c of phalanx(objects).components) if (c.type === 'coverShield') { c.config.radius = 10; n++; } return n; },
  failing: /FAIL health: sa health 75, expected 144\.99\.\.145\.01/,
}, {
  scenario: SHIELD, id: 'u2050.abilities.phalanx-shield',
  mutation: 'the Phalanx has the Stalker\'s armour instead of its own',
  edit: (objects) => { const p = phalanx(objects); let n = 0; for (const a of p.armorSets) if (a.armor !== 'u2050.Armor_Infantry') { a.armor = 'u2050.Armor_Infantry'; n++; } return n; },
  failing: /FAIL health: pa health 2[0-9.]+, expected 284\.49\.\.284\.51/,
}, {
  scenario: DRILL, id: 'u2050.abilities.auger-drill',
  mutation: 'the drill may hit any ground target (targets: ground), so the Auger turns on the units',
  edit: (_o, weapons) => { const w = weapon(weapons, 'u2050.Weapon_AugerDrill'); w.targets = ['ground']; return 1; },
  failing: /FAIL position: drillB ends [0-9.]+ from \(700, 600\)/,
}, {
  scenario: DRILL, id: 'u2050.abilities.auger-drill',
  mutation: 'the drill is for vehicles (targets: vehicle), so the structure is left alone',
  edit: (_o, weapons) => { const w = weapon(weapons, 'u2050.Weapon_AugerDrill'); w.targets = ['vehicle']; return 1; },
  failing: /FAIL health: fab health 900, expected 773\.99\.\.774\.01/,
}, {
  scenario: DRILL, id: 'u2050.abilities.auger-drill',
  mutation: 'the hammer may hit any ground target (targets: ground) and the Mite is not hidden (a still Mite is stealthed since FI-5a), so the Phalanx turns on the Mite',
  edit: (objects, weapons) => {
    const w = weapon(weapons, 'u2050.Weapon_PhalanxHammer'); w.targets = ['ground'];
    const mite = objects.find((o) => o.id === 'u2050.Mite') as ObjectEntry; const before = mite.components.length; mite.components = mite.components.filter((c) => c.type !== 'stealth');
    return 1 + before - mite.components.length;
  },
  failing: /FAIL health: mite health [0-9.]+, expected 59\.99\.\.60\.01/,
}];

describe('the Phalanx and the Auger on the real 2050 rules', () => {
  it('the shield scenario passes on the committed rules: every bound and every recorded hash', () => {
    const r = cli([SHIELD, '--packs', PACKS]);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('PASS  u2050.abilities.phalanx-shield');
    expect(r.out).toContain('1 passed, 0 failed, 0 skipped');
    // ten shots of 7: the Stalker with no Phalanx loses 70 (145 down to 75), the covered one nothing, the Phalanx 10 x 7 x 0.15 = 10.5 (295 down to 284.5)
    expect(r.out).toMatch(/health: sa health 145, expected/);
    expect(r.out).toMatch(/health: pa health 284\.50, expected 284\.49\.\.284\.51/);
    expect(r.out).toMatch(/health: sc health 75, expected 74\.99\.\.75\.01/);
    expect(r.out).toMatch(/recorded hashes match \(every 30 ticks\)/);
  }, 120_000);

  it('the drill scenario passes on the committed rules: structure damage 36 a second, units untouched', () => {
    const r = cli([DRILL, '--packs', PACKS]);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('PASS  u2050.abilities.auger-drill');
    // 30 armorPiercing x 0.60 structure armour = 18 a shot, a shot every 15 ticks: 36 a second; the Fabricator's 900 is 774 after the 126 of 7 shots (the Auger's tracked locomotor, 8268bd658, costs the first shot 15 ticks: 756 with the old Loco_LegsSlow, measured)
    expect(r.out).toMatch(/health: fab health 774, expected 773\.99\.\.774\.01/);
    expect(r.out).toMatch(/health: mite health 60, expected/);
    expect(r.out).toMatch(/alive: tote dead, expected dead/);
    expect(r.out).toMatch(/recorded hashes match \(every 30 ticks\)/);
  }, 120_000);

  for (const m of MUTATIONS) {
    it(`fails when ${m.mutation}, on the named check`, () => {
      const { dir, changed } = mutated(m.edit);
      expect(changed, 'the mutation changed nothing: it would prove nothing').toBeGreaterThan(0);
      const r = cli([m.scenario, '--packs', dir]);
      expect(r.code).toBe(1);
      expect(r.out).toContain(`FAIL  ${m.id}`);
      expect(r.out).toMatch(m.failing);
    }, 120_000);
  }
});
