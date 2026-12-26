// Skyward's two new aircraft on the real 2050 rules (docs/plans/2050-generals-build.md, slice U1): the Talon (a cheap interceptor drone: two air-to-air missiles and a nose gun for light ground
// units) and the Stratos (an armed flying Mesh node, fielded from the start since 2026-12-13). Both belong to the Skyward general (slice S4), so the scenarios in packages/sim/scenarios/u2050/generals place them directly.
// The scenarios run on the committed rules (every bound and recorded hash holds), again on copies of the rules with one mechanism taken out (each must fail, and a NAMED check must be the one that
// does), and the toolchain is rebuilt without generals.json to show that the general is what keeps a Standard player from building them. Every expected number is written out here.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildRules } from '../build-rules';
import { FACTIONS, loadFactionDoc } from '../lib/factionDocs';
import { buildModel, loadAssignments } from '../lib/model';
import { clone, entriesOf, objectOf, REPO, toolchain } from './helpers';

type Any = Record<string, any>;

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const DIR = join(REPO, 'packages/sim/scenarios/u2050/generals');
const TALON_AIR = join(DIR, 'talon-air.json');
const TALON_STRAFE = join(DIR, 'talon-strafe.json');
const TALON_RELOAD = join(DIR, 'talon-reload.json');
const STRATOS_LINK = join(DIR, 'stratos-link.json');
const STRATOS_RELOAD = join(DIR, 'stratos-reload.json');
const HIDDEN = join(DIR, 'hidden-not-buildable.json');
const PACKS = join(REPO, 'content/packs');

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

type Component = { key: string; type: string; config: Record<string, unknown> };
type ObjectEntry = { id: string; components: Component[]; weaponSets?: { weapons: { slot: string; ref: string }[] }[] };
type WeaponEntry = { id: string; targets: string[]; damage: { type: string }; autoReload?: string };

/** A packs directory holding a copy of the 2050 rules after `edit` changed them; `edit` returns how many things it changed (a mutation that changes nothing proves nothing). */
function mutated(edit: (objects: ObjectEntry[], weapons: WeaponEntry[]) => number): { dir: string; changed: number } {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-u1-'));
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

const byId = <T extends { id: string }>(rows: T[], id: string): T => rows.find((o) => o.id === id) as T;
const auraOf = (o: ObjectEntry): Component[] => o.components.filter((c) => c.type === 'aura');
const allAuras = (objects: ObjectEntry[]): Component[] => objects.flatMap((o) => auraOf(o));

const MUTATIONS: { scenario: string; id: string; mutation: string; edit: (objects: ObjectEntry[], weapons: WeaponEntry[]) => number; failing: RegExp }[] = [{
  scenario: TALON_AIR, id: 'u2050.generals.talon-air',
  mutation: 'the Talon missile hits ground targets only, so it cannot shoot at the Flint',
  edit: (_o, ws) => { const w = byId(ws, 'u2050.Weapon_TalonMissile'); const n = w.targets.length; w.targets = ['ground']; return n; },
  failing: /FAIL event: 0 weaponFired events where \{"weapon":"u2050.Weapon_TalonMissile","slot":"primary"\}, expected 6/,
}, {
  scenario: TALON_AIR, id: 'u2050.generals.talon-air',
  mutation: 'the Talon missile does 10 a hit, so six of them leave the Flint alive',
  edit: (_o, ws) => { const w = byId(ws, 'u2050.Weapon_TalonMissile') as WeaponEntry & { damage: { primary: number } }; w.damage.primary = 10; return 1; },
  failing: /FAIL alive: flint /,
}, {
  scenario: TALON_STRAFE, id: 'u2050.generals.talon-strafe',
  mutation: 'the Talon has no nose gun in its weapon set, so it cannot hurt the Levy',
  edit: (objects) => { const t = byId(objects, 'u2050.Talon'); let n = 0; for (const s of t.weaponSets ?? []) { const before = s.weapons.length; s.weapons = s.weapons.filter((w) => w.slot !== 'secondary'); n += before - s.weapons.length; } return n; },
  failing: /FAIL alive: levy /,
}, {
  scenario: TALON_STRAFE, id: 'u2050.generals.talon-strafe',
  mutation: 'the nose gun is armour-piercing, so it is no longer the light-unit weapon and the Anvil is hurt',
  edit: (_o, ws) => { const w = byId(ws, 'u2050.Weapon_TalonGun'); w.damage.type = 'armorPiercing'; return 1; },
  failing: /FAIL health: anvil /,
}, {
  scenario: TALON_STRAFE, id: 'u2050.generals.talon-strafe',
  mutation: 'the missile may hit the ground, so the Talon fires it at the Levy',
  edit: (_o, ws) => { const w = byId(ws, 'u2050.Weapon_TalonMissile'); w.targets = ['ground', 'airborneVehicle']; return 1; },
  failing: /FAIL event: \d+ weaponFired events where \{"weapon":"u2050.Weapon_TalonMissile"\}, expected 0/,
}, {
  scenario: TALON_RELOAD, id: 'u2050.generals.talon-reload',
  mutation: 'the Talon missile never returns to base (autoReload no), so the empty Talon stays up and never lands to re-arm',
  edit: (_o, ws) => { const w = byId(ws, 'u2050.Weapon_TalonMissile'); w.autoReload = 'no'; return 1; },
  failing: /FAIL event: 0 landed events where \{"aircraft":"talon","airfield":"fd"\} in ticks 0\.\.899, expected 1/,
}, {
  scenario: STRATOS_LINK, id: 'u2050.generals.stratos-link',
  mutation: 'the Stratos has no aura, so it carries no Mesh and the Longbow beside it has the plain range',
  edit: (objects) => { const s = byId(objects, 'u2050.Stratos'); const before = s.components.length; s.components = s.components.filter((c) => c.type !== 'aura'); return before - s.components.length; },
  failing: /FAIL event: 0 weaponFired events where \{"source":"longbow"\} in ticks 0\.\.30, expected 1\.\.\*/,
}, {
  scenario: STRATOS_LINK, id: 'u2050.generals.stratos-link',
  mutation: 'the Stratos joins only through a Command Hub (the ground nodes\' rule), so away from the Hub it links nothing',
  edit: (objects) => { const cs = auraOf(byId(objects, 'u2050.Stratos')); for (const c of cs) c.config['anchor'] = 'u2050.CommandHub'; return cs.length; },
  failing: /FAIL event: 0 weaponFired events where \{"source":"longbow"\} in ticks 0\.\.30, expected 1\.\.\*/,
}, {
  scenario: STRATOS_LINK, id: 'u2050.generals.stratos-link',
  mutation: 'the Mesh covers the whole map, so the link outlasts the Stratos that left and the Longbow fires the second time from where it stands',
  edit: (objects) => { const cs = allAuras(objects); for (const c of cs) { c.config['radius'] = 100000; c.config['reach'] = 100000; } return cs.length; },
  failing: /FAIL travel: longbow walked 0 over ticks 600\.\.900, expected at least 20/,
}, {
  scenario: STRATOS_RELOAD, id: 'u2050.generals.stratos-reload',
  mutation: 'the Stratos has no aura, so the Shrike beside it never regains a round',
  edit: (objects) => { const s = byId(objects, 'u2050.Stratos'); const before = s.components.length; s.components = s.components.filter((c) => c.type !== 'aura'); return before - s.components.length; },
  failing: /FAIL event: 0 weaponFired events where \{"source":"s1"\} in ticks 201\.\.300, expected 1/,
}, {
  scenario: STRATOS_RELOAD, id: 'u2050.generals.stratos-reload',
  mutation: 'the Mesh covers the whole map, so the Shrike stays linked after the Stratos is dead',
  edit: (objects) => { const cs = allAuras(objects); for (const c of cs) { c.config['radius'] = 100000; c.config['reach'] = 100000; } return cs.length; },
  failing: /FAIL event: \d+ weaponFired events where \{"source":"s1"\} in ticks 301\.\.800, expected 0/,
}];

describe('the Talon and the Stratos on the real 2050 rules (slice U1)', () => {
  it('the six scenarios pass on the committed rules: Talons shoot down a Flint, a Talon strafes a Levy and spares a tank, a Talon flies home to re-arm and flies again, a Stratos links a Longbow and a Shrike away from the Hub and the link goes with it, and a player cannot build either', () => {
    const ids = ['talon-air', 'talon-strafe', 'talon-reload', 'stratos-link', 'stratos-reload', 'hidden-not-buildable'];
    const r = cli([...ids.map((id) => join(DIR, `${id}.json`)), '--packs', PACKS]); // these six by name: other slices keep their scenarios in the same folder
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    for (const id of ids) expect(r.out).toContain(`PASS  u2050.generals.${id}`);
    expect(r.out).toContain('6 passed, 0 failed, 0 skipped');
    expect(r.out).toMatch(/recorded hashes match \(every 30 ticks\)/);
  }, 300_000);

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

  it('a checkpoint taken while the Shrike reloads under the Stratos (tick 250) restores to the same game and runs on identically', () => {
    const r = cli([STRATOS_RELOAD, '--packs', PACKS, '--checkpoint-at', '250', '--checkpoint-continue', '300']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/checkpoints: 1 of 1 reached/);
    expect(r.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
  }, 120_000);
});

describe('the Talon and the Stratos in the built rules', () => {
  const buttons = (built: ReturnType<typeof toolchain>['built']): string[] => (entriesOf(built, 'commandSets') as Any[]).flatMap((s) => s.slots.map((x: Any) => x.command as string));
  const weaponOf = (id: string): Any => entriesOf(toolchain().built, 'weapons').find((w) => w['id'] === id) as Any;

  it('the Talon is a $650 aircraft of 150 health with a missile pair (aircraft only, 2 in a clip, 48 each) and a nose gun (ground only, small arms 7), the cheap one next to the Shrike, Mantis and Lumen', () => {
    const { built } = toolchain();
    const t = objectOf(built, 'u2050.Talon');
    expect(t.cost).toEqual({ money: 650, buildTimeSec: 8, refund: 0 });
    expect(t.kinds).toEqual(expect.arrayContaining(['aircraft', 'canAttack', 'machine']));
    expect((t.components as Any[]).find((c) => c.type === 'body.active')!.config.maxHealth).toBe(150);
    expect(t.weaponSets[0].weapons).toEqual([{ slot: 'primary', ref: 'u2050.Weapon_TalonMissile' }, { slot: 'secondary', ref: 'u2050.Weapon_TalonGun' }]);
    expect(weaponOf('u2050.Weapon_TalonMissile')).toMatchObject({ targets: ['airborneVehicle', 'airborneInfantry'], clipSize: 2, autoReload: 'returnToBase', damage: { primary: 48, type: 'jetMissiles' } });
    expect(weaponOf('u2050.Weapon_TalonGun')).toMatchObject({ targets: ['ground'], clipSize: 0, damage: { primary: 7, type: 'smallArms' } });
    expect([1275, 1105, 1360].map((c) => c > t.cost.money)).toEqual([true, true, true]); // Shrike, Mantis, Lumen
    expect(objectOf(built, 'u2050.Shrike').cost.money).toBe(1275);
    expect(objectOf(built, 'u2050.Mantis').cost.money).toBe(1105);
    expect(objectOf(built, 'u2050.Lumen').cost.money).toBe(1360);
  });

  it('the Stratos is a $900 armed aircraft of 300 health whose Mesh node is its own anchor, 250 around it, with two light guns and a detector', () => {
    const { built } = toolchain();
    const s = objectOf(built, 'u2050.Stratos');
    expect(s.cost).toEqual({ money: 900, buildTimeSec: 14, refund: 0 });
    expect(s.kinds).toEqual(expect.arrayContaining(['aircraft', 'machine', 'canAttack']));
    expect(s.weaponSets).toEqual([{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'u2050.Weapon_StratosGun' }], shareReloadTime: false, lockSharedAcrossSets: false, unmapped: [] }]);
    expect((s.components as Any[]).find((c) => c.type === 'body.active')!.config.maxHealth).toBe(300);
    const aura = (s.components as Any[]).filter((c) => c.type === 'aura');
    expect(aura).toHaveLength(1);
    expect(aura[0].config).toMatchObject({ condition: 'mesh', radius: 250, anchor: 'u2050.Stratos' });
    const detector = (s.components as Any[]).find((c) => c.type === 'stealthDetector')!;
    expect(detector.key).toBe('ab.StratosDetector.0');
    expect(detector.config).toMatchObject({ detectionRange: 0, detectionRateMs: 500 });
    expect((s.components as Any[]).some((c) => c.type === 'stealth')).toBe(false);
  });

  it('both are the Skyward general\'s: on no base bar, on the Skyward Flight Deck bar, behind the general, and no longer hidden', () => {
    const { built } = toolchain();
    const bar = (id: string): string[] => (entriesOf(built, 'commandSets').find((s) => s['id'] === id) as Any).slots.map((x: Any) => x.command);
    expect(bar('u2050.Set_FlightDeck')).not.toContain('u2050.Cmd_TrainTalon');
    expect(bar('u2050.Set_FlightDeck')).not.toContain('u2050.Cmd_TrainStratos');
    expect(bar('u2050.Set_FlightDeck_Skyward')).toEqual(expect.arrayContaining(['u2050.Cmd_TrainTalon', 'u2050.Cmd_TrainStratos', 'u2050.Cmd_TrainShrike']));
    expect(objectOf(built, 'u2050.Talon').prerequisites).toEqual([{ upgrade: 'u2050.Upgrade_GeneralSkyward' }]);
    expect(objectOf(built, 'u2050.Stratos').prerequisites).toEqual([{ upgrade: 'u2050.Upgrade_GeneralSkyward' }]);
    for (const id of ['u2050.Talon', 'u2050.Stratos']) {
      expect(objectOf(built, id).buildable, id).toBe('yes');
      expect(objectOf(built, id).general, id).toBe('u2050.GeneralSkyward');
      expect(built.report.hidden.some((h) => h.id === id), id).toBe(false);
    }
  });

  it('without generals.json the base Flight Deck trains both: the general is what keeps a Standard player from building them', () => {
    const { lib } = toolchain();
    const docs = Object.fromEntries(FACTIONS.map((s) => [s, loadFactionDoc(REPO, s)])) as Parameters<typeof buildModel>[0];
    const open = buildRules({ lib, models: buildModel(docs, clone(loadAssignments(REPO))) });
    const deck = (entriesOf(open, 'commandSets').find((s) => s['id'] === 'u2050.Set_FlightDeck') as Any).slots.map((x: Any) => x.command);
    expect(deck).toEqual(expect.arrayContaining(['u2050.Cmd_TrainTalon', 'u2050.Cmd_TrainStratos']));
    expect(objectOf(open, 'u2050.Talon').prerequisites).toEqual([]);
  });
});
