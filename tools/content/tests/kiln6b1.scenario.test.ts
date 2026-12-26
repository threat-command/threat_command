// FI-6b-1 (the Kiln's data and leftovers): every scenario of packages/sim/scenarios/u2050/kiln runs twice, once on the committed rules (it must pass, every recorded hash holding) and once on a copy in which the item
// it proves is put back (it must fail, and a NAMED check must be the one that does). Each mutation is the old ruleset for that one item, written out here as an edit of the copied rules files.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const DIR = join(REPO, 'packages/sim/scenarios/u2050/kiln');
const PACKS = join(REPO, 'content/packs');

type Any = Record<string, any>;

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

/** A copy of the 2050 rules with `edit` applied to the parsed objects and weapons documents. */
function mutated(edit: (objects: Any[], weapons: Any[]) => void): string {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-6b1-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const ofile = join(dir, 'u2050-rules/rules/objects.json');
  const wfile = join(dir, 'u2050-rules/rules/weapons.json');
  const o = JSON.parse(readFileSync(ofile, 'utf8')) as { entries: Any[] };
  const w = JSON.parse(readFileSync(wfile, 'utf8')) as { entries: Any[] };
  edit(o.entries, w.entries);
  writeFileSync(ofile, JSON.stringify(o, null, 2));
  writeFileSync(wfile, JSON.stringify(w, null, 2));
  return dir;
}

const obj = (objects: Any[], id: string): Any => objects.find((x) => x.id === id)!;
const comp = (o: Any, key: string): Any => o.components.find((c: Any) => c.key === key)!;
const copyOf = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

interface Mutation { mutation: string; edit: (objects: Any[], weapons: Any[]) => void; failing: RegExp }

const SCENARIOS: Record<string, Mutation[]> = {
  'hive-empty.json': [{
    mutation: 'the Hive is built with eight Levies inside again',
    edit: (objects) => { comp(obj(objects, 'u2050.Hive'), 'contain').config.initialPayload = { object: 'u2050.Levy', count: 8 }; },
    failing: /FAIL garrison: hive holds \d+ occupants at tick 20, expected 0/,
  }],
  'hive-no-detector.json': [{
    mutation: 'the Hive gets the Static\'s detector',
    edit: (objects) => { obj(objects, 'u2050.Hive').components.push(copyOf(comp(obj(objects, 'u2050.Static'), 'ab.StaticDetector.0'))); },
    failing: /FAIL stealth: a perceives gl as detected at tick 150, expected stealthed/,
  }],
  'static-detects-unarmed.json': [{
    mutation: 'the Static gets a weapon again (the Thresher\'s)',
    edit: (objects) => { obj(objects, 'u2050.Static').weaponSets = copyOf(obj(objects, 'u2050.Thresher').weaponSets); },
    failing: /FAIL event: \d+ weaponFired events where \{"source":"st"\}, expected 0/,
  }],
  'hark-no-transport.json': [{
    mutation: 'the Hark gets a transport container again (the Hive\'s)',
    edit: (objects) => { const c = copyOf(comp(obj(objects, 'u2050.Hive'), 'contain')); c.config.containMax = 2; obj(objects, 'u2050.Hark').components.push(c); },
    failing: /FAIL contained: lv is inside hk at tick 300, expected not inside/,
  }],
  'bison-one-vehicle.json': [{
    mutation: 'the Bison has room for two vehicles',
    edit: (objects) => { comp(obj(objects, 'u2050.Bison'), 'contain').config.containMax = 8; },
    failing: /FAIL contained: s2 is inside bs at tick 400, expected not inside/,
  }],
  'bison-refuses-infantry.json': [{
    mutation: 'the Bison admits infantry again',
    edit: (objects) => { comp(obj(objects, 'u2050.Bison'), 'contain').config.allowInsideKindOf = ['infantry', 'vehicle']; },
    failing: /FAIL contained: lv is inside bs at tick 300, expected not inside/,
  }],
  'brand-ai-purge.json': [{
    mutation: 'the Brand has no Thermal Purge component',
    edit: (objects) => { const b = obj(objects, 'u2050.Brand'); b.components = b.components.filter((c: Any) => c.type !== 'power.thermalPurge'); },
    failing: /FAIL event: 0 specialPowerFired events where \{"source":"brand","power":"u2050\.Ability_BrandThermalPurge"\}, expected 1/,
  }],
  'brand-flame-purge.json': [
    {
      mutation: 'the Brand flamer does not splash nearby enemies',
      edit: (_o, weapons) => { weapons.find((w) => w.id === 'u2050.Weapon_Flamer')!.damage.secondary = 0; },
      failing: /FAIL object: side health 90 at tick 6, expected 85\.19\.\.85\.21/,
    },
    {
      mutation: 'Thermal Purge does not damage enemies',
      edit: (_o, weapons) => { weapons.find((w) => w.id === 'u2050.Weapon_BrandThermalPurgeBlast')!.damage.primary = 0; },
      failing: /FAIL object: near health 90 at tick 361, expected 25\.99\.\.26\.01/,
    },
  ],
  'breaker-thermite.json': [
    {
      mutation: 'the charge does no damage',
      edit: (_o, weapons) => { weapons.find((w) => w.id === 'u2050.Weapon_BreakerThermiteBlast')!.damage.primary = 0; },
      failing: /FAIL exists: argent has 1 u2050\.Rigger at tick 1500, expected 0\.\.0/,
    },
    {
      mutation: 'the Breaker has no Thermite Charge ability component',
      edit: (objects) => { const b = obj(objects, 'u2050.Breaker'); b.components = b.components.filter((c: Any) => c.type !== 'specialAbility'); },
      failing: /FAIL event: 0 specialPowerFired events where \{"source":"breaker","power":"u2050\.Ability_BreakerThermite"\}, expected 1/,
    },
  ],
  'ember-short-range.json': [{
    mutation: 'the mortar has the old artillery reach (360, minimum 100)',
    edit: (_o, weapons) => { const w = weapons.find((x) => x.id === 'u2050.Weapon_Artillery')!; w.range = 360; w.minRange = 100; },
    failing: /FAIL event: \d+ weaponFired events where \{"source":"em"\} in ticks 0\.\.30, expected 0/,
  }],
  'thresher-flak.json': [
    {
      mutation: 'the Thresher fires the rotary gun again',
      edit: (objects) => { for (const w of obj(objects, 'u2050.Thresher').weaponSets[0].weapons) w.ref = 'u2050.Weapon_RotaryGun'; },
      failing: /FAIL event: 0 weaponFired events where \{"source":"th","weapon":"u2050.Weapon_FlakBurst"\}, expected 5\.\.\*/,
    },
    {
      mutation: 'the flak cannot hit air',
      edit: (_o, weapons) => { weapons.find((x) => x.id === 'u2050.Weapon_FlakBurst')!.targets = ['ground']; },
      failing: /FAIL event: 0 damaged events where \{"victim":"fe"\}, expected 1\.\.\*/,
    },
  ],
  'anvil-crush-wall.json': [
    {
      mutation: 'the Anvil has no blade',
      edit: (objects) => { const a = obj(objects, 'u2050.Anvil'); a.components = a.components.filter((c: Any) => c.key !== 'ab.AnvilBlade.0'); },
      failing: /FAIL alive: wl alive, expected dead/,
    },
    {
      // the scenario's second check: the wall must die of a `crush` damage event (the blade), so a dead wall alone is not enough
      mutation: 'the Anvil has no blade (no crush damage event on the wall)',
      edit: (objects) => { const a = obj(objects, 'u2050.Anvil'); a.components = a.components.filter((c: Any) => c.key !== 'ab.AnvilBlade.0'); },
      failing: /FAIL event: 0 damaged events where \{"victim":"wl","damageType":"crush"\}, expected 1\.\.\*/,
    },
    {
      mutation: 'the Anvil\'s crusher level is only 2, the wall\'s crushable level',
      edit: (objects) => { obj(objects, 'u2050.Anvil').crush.crusherLevel = 2; },
      failing: /FAIL alive: wl alive, expected dead/,
    },
  ],
  'anvil-crush-tank-trap.json': [
    {
      mutation: 'the Anvil has no blade',
      edit: (objects) => { const a = obj(objects, 'u2050.Anvil'); a.components = a.components.filter((c: Any) => c.key !== 'ab.AnvilBlade.0'); },
      failing: /FAIL alive: tt alive, expected dead/,
    },
    {
      mutation: 'the Anvil has no blade (no crush damage event on the trap)',
      edit: (objects) => { const a = obj(objects, 'u2050.Anvil'); a.components = a.components.filter((c: Any) => c.key !== 'ab.AnvilBlade.0'); },
      failing: /FAIL event: 0 damaged events where \{"victim":"tt","damageType":"crush"\}, expected 1\.\.\*/,
    },
  ],
  'anvil-crush-wreck.json': [{
    mutation: 'the Anvil has no blade (the wreck stands its 90 to 120 seconds)',
    edit: (objects) => { const a = obj(objects, 'u2050.Anvil'); a.components = a.components.filter((c: Any) => c.key !== 'ab.AnvilBlade.0'); },
    failing: /FAIL exists: neutral has 1 u2050\.Wreck at tick 450, expected 0/,
  }],
  'pyre-shell-over-wall.json': [{
    mutation: 'the shell collides with structures again (the default mask)',
    edit: (_o, weapons) => { weapons.find((x) => x.id === 'u2050.Weapon_HeavyArtillery')!.projectileCollidesWith = ['structures']; },
    failing: /FAIL object: cp health [\d.]+ at tick 200, expected 1000\.\.1000/,
  }],
  'pyre-slag.json': [
    {
      mutation: 'the shell leaves nothing at the impact (its detonation list is gone)',
      edit: (_o, weapons) => { delete weapons.find((x) => x.id === 'u2050.Weapon_HeavyArtillery')!.projectileDetonationOcl; },
      failing: /FAIL health: shop health 840, expected 755\.\.757/,
    },
    {
      mutation: 'the Slag has no slow (the slowField component is gone)',
      edit: (objects) => { const f = obj(objects, 'u2050.Field_Slag'); f.components = f.components.filter((c: Any) => c.type !== 'slowField'); },
      failing: /FAIL position: slowed ends [\d.]+ from \(825\.5, 900\), expected within 15/,
    },
    {
      mutation: 'the Slag burns infantry (the beam hits every armour)',
      edit: (_o, weapons) => { weapons.find((x) => x.id === 'u2050.Weapon_FieldSlagBurn')!.damage.type = 'unresistable'; },
      failing: /FAIL health: foot health [\d.]+, expected 90\.\.90/,
    },
  ],
};

const FILES = Object.keys(SCENARIOS).sort();

describe('the Kiln 6b-1 scenarios on the real 2050 rules', () => {
  it('are exactly the scenarios the mutations below cover', () => {
    expect(readdirSync(DIR).filter((f) => f.endsWith('.json')).sort()).toEqual(FILES);
    expect(FILES.length).toBe(16);
  });

  it('pass on the committed rules, every bound and every recorded hash', () => {
    const r = cli([...FILES.map((f) => join(DIR, f)), '--packs', PACKS]);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    for (const f of FILES) expect(r.out, f).toContain(`PASS  u2050.kiln.${f.replace('.json', '')}`);
    expect(r.out).toContain('16 passed, 0 failed, 0 skipped');
    // Every scenario records hashes now: the two Brand scenarios were re-recorded with the Kiln generals (K11), 14 before.
    expect(r.out.match(/recorded hashes match \(every 30 ticks\)/g)?.length).toBe(16);
  }, 240_000);

  for (const [file, mutations] of Object.entries(SCENARIOS)) {
    for (const m of mutations) {
      it(`${file} fails when ${m.mutation}, on the named check`, () => {
        const r = cli([join(DIR, file), '--packs', mutated(m.edit)]);
        expect(r.code).toBe(1);
        expect(r.out).toContain(`FAIL  u2050.kiln.${file.replace('.json', '')}`);
        expect(r.out).toMatch(m.failing);
      }, 120_000);
    }
  }

  it('a checkpoint taken while the Anvil drives up to the wall, and one taken as the Ember closes in, restore to the same hashes and run on identically', () => {
    const r = cli([join(DIR, 'anvil-crush-wall.json'), join(DIR, 'ember-short-range.json'), '--packs', PACKS, '--checkpoint-at', '60,120,250', '--checkpoint-continue', '150']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('checkpoint conformance: 2 of 2 scenarios pass, 0 fail');
  }, 240_000);
});
