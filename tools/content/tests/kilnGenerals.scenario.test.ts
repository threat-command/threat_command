// Kiln's three generals on the real 2050 rules (docs/plans/2050-generals-kiln-build.md slice K12): the scenarios packages/sim/scenarios/u2050/generals/{ironclad,ironclad-cool-defences,
// ironclad-cool-defences-heat,host,host-forge-crawler,firestorm,firestorm-fire,standard-kiln}.json run on the committed rules (every bound and recorded hash holds), again on copies of the rules
// with one mechanism taken out (each must fail, and a NAMED check must be the one that does), and with save/load checkpoints taken inside the scorch, the overheat and a hot Levy. Every expected
// number is written out in the scenario files and here. (The Cool defences and Forge Crawler scenarios were Kiln's Defensive and Aggressive mode payoffs, `modes/kiln-*`: they now belong to Ironclad and the Host.)
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const DIR = join(REPO, 'packages/sim/scenarios/u2050/generals');
const SCORCH = join(DIR, 'ironclad-cool-defences.json');
const COOL_HEAT = join(DIR, 'ironclad-cool-defences-heat.json');
const CRAWLER = join(DIR, 'host-forge-crawler.json');
const IRONCLAD = join(DIR, 'ironclad.json');
const HOST = join(DIR, 'host.json');
const FIRESTORM = join(DIR, 'firestorm.json');
const FIRE = join(DIR, 'firestorm-fire.json');
const STANDARD = join(DIR, 'standard-kiln.json');
const PACKS = join(REPO, 'content/packs');

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

type Component = { key: string; type: string; config: Record<string, unknown> };
type ObjectEntry = { id: string; components: Component[]; commandSet?: string };
type ArmorEntry = { id: string; damagePercent: Record<string, number> };
type UpgradeEntry = { id: string; playerEffects?: Record<string, unknown> };

/** A packs directory holding a copy of the 2050 rules after `edit` changed them; `edit` returns how many things it changed (a mutation that changes nothing proves nothing). */
function mutated(edit: (objects: ObjectEntry[], armors: ArmorEntry[], upgrades: UpgradeEntry[]) => number): { dir: string; changed: number } {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-kiln-generals-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const read = <T>(file: string): { path: string; json: { entries: T[] } } => { const path = join(dir, 'u2050-rules/rules', file); return { path, json: JSON.parse(readFileSync(path, 'utf8')) as { entries: T[] } }; };
  const objects = read<ObjectEntry>('objects.json');
  const armors = read<ArmorEntry>('armors.json');
  const upgrades = read<UpgradeEntry>('upgrades.json');
  const changed = edit(objects.json.entries, armors.json.entries, upgrades.json.entries);
  for (const f of [objects, armors, upgrades]) writeFileSync(f.path, JSON.stringify(f.json, null, 2));
  return { dir, changed };
}

const byId = (objects: ObjectEntry[], id: string): ObjectEntry => objects.find((o) => o.id === id) as ObjectEntry;
const drop = (o: ObjectEntry, type: string): number => { const before = o.components.length; o.components = o.components.filter((c) => c.type !== type); return before - o.components.length; };
/** Drops the components of an object whose key is `key` (the general's own effects are keyed `general.<key>.<kind>.<n>`). */
const dropKey = (o: ObjectEntry, key: string): number => { const before = o.components.length; o.components = o.components.filter((c) => c.key !== key); return before - o.components.length; };
const upgradeOf = (upgrades: UpgradeEntry[], id: string): UpgradeEntry => upgrades.find((u) => u.id === id) as UpgradeEntry;

const MUTATIONS: { scenario: string; id: string; mutation: string; edit: (objects: ObjectEntry[], armors: ArmorEntry[], upgrades: UpgradeEntry[]) => number; failing: RegExp }[] = [{
  scenario: SCORCH, id: 'u2050.generals.ironclad-cool-defences',
  mutation: 'the Rotary Turret has no scorch component',
  edit: (objects) => drop(byId(objects, 'u2050.RotaryTurret'), 'scorchField'),
  failing: /FAIL health: wardenA health 145, expected 13\.79\.\.13\.81/,
}, {
  scenario: SCORCH, id: 'u2050.generals.ironclad-cool-defences',
  mutation: 'the Blockhouse has no scorch component',
  edit: (objects) => drop(byId(objects, 'u2050.Blockhouse'), 'scorchField'),
  failing: /FAIL health: arkHA health 400, expected 367\.19\.\.367\.21/,
}, {
  scenario: SCORCH, id: 'u2050.generals.ironclad-cool-defences',
  mutation: 'the scorch waits for the Host grant instead (the Host\'s defences would scorch, Ironclad\'s do not)',
  edit: (objects) => { let n = 0; for (const id of ['u2050.RotaryTurret', 'u2050.Blockhouse']) for (const c of byId(objects, id).components) if (c.type === 'scorchField') { c.config['requiresUpgrade'] = 'u2050.Upgrade_GeneralHost'; n++; } return n; },
  failing: /FAIL health: wardenA health 145, expected 13\.79\.\.13\.81/,
}, {
  scenario: SCORCH, id: 'u2050.generals.ironclad-cool-defences',
  mutation: 'the vehicle armour takes no flame (the Ark beside the turret is not hurt: the scorch is flame so that vehicles take it)',
  edit: (_o, armors) => { const a = armors.find((x) => x.id === 'u2050.Armor_Vehicle'); if (a === undefined || a.damagePercent['flame'] === 0) return 0; a.damagePercent['flame'] = 0; return 1; },
  failing: /FAIL health: arkA health 400, expected 367\.19\.\.367\.21/,
}, {
  scenario: COOL_HEAT, id: 'u2050.generals.ironclad-cool-defences-heat',
  mutation: 'the Rotary Turret keeps no cool upgrade (it burns itself and its Ram, Ironclad or not)',
  edit: (objects) => { let n = 0; for (const c of byId(objects, 'u2050.RotaryTurret').components) if (c.type === 'heat') { c.config['coolUpgrade'] = ''; n++; } return n; },
  failing: /FAIL health: turretHA health 570, expected 649\.99\.\.650\.01/,
}, {
  scenario: COOL_HEAT, id: 'u2050.generals.ironclad-cool-defences-heat',
  mutation: 'the Blockhouse keeps no cool upgrade',
  edit: (objects) => { let n = 0; for (const c of byId(objects, 'u2050.Blockhouse').components) if (c.type === 'heat') { c.config['coolUpgrade'] = ''; n++; } return n; },
  failing: /FAIL health: houseHA health 780, expected 849\.99\.\.850\.01/,
}, {
  scenario: CRAWLER, id: 'u2050.generals.host-forge-crawler',
  mutation: 'the Forge Crawler has no production module, so it builds nothing',
  edit: (objects) => drop(byId(objects, 'u2050.ForgeCrawler'), 'production'),
  failing: /FAIL position: ramC ends Infinity from \(2100, 500\)/,
}, {
  scenario: CRAWLER, id: 'u2050.generals.host-forge-crawler',
  mutation: 'the Forge Crawler\'s units come out 300 ahead of it instead of at its rear',
  edit: (objects) => { let n = 0; for (const c of byId(objects, 'u2050.ForgeCrawler').components) if (c.type === 'productionExit.queue') { c.config['unitCreatePoint'] = { x: 300, y: 0, z: 0 }; c.config['naturalRallyPoint'] = { x: 320, y: 0, z: 0 }; n++; } return n; },
  failing: /FAIL position: ramC ends [0-9.]+ from \(2100, 500\), expected within 80/,
}];

describe('the Ironclad and Host payoffs on the real 2050 rules', () => {
  it('pass on the committed rules: every bound and every recorded hash', () => {
    const r = cli([SCORCH, COOL_HEAT, '--packs', PACKS]);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('2 passed, 0 failed, 0 skipped');
    // the numbers the bounds pin: after 4 s beside an Ironclad Rotary Turret the Warden has 13.8 of 145, the Ark 367.2 of 400; the Standard twin's units lose nothing; at tick 600 the Ironclad turret has 650 of 650 and its Ram 413 (10 percent over 375), the Standard turret 570 and its Ram 355
    expect(r.out).toMatch(/health: wardenA health 13\.80, expected 13\.79\.\.13\.81/);
    expect(r.out).toMatch(/health: arkC health 400, expected/);
    expect(r.out).toMatch(/health: turretHA health 650, expected/);
    expect(r.out).toMatch(/health: turretHC health 570, expected/);
    expect(r.out).toMatch(/health: ramTA health 415, expected/);
  }, 240_000);

  it('the Forge Crawler passes on the committed rules', () => {
    const r = cli([CRAWLER, '--packs', PACKS]);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('1 passed, 0 failed, 0 skipped');
  }, 240_000);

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

  it('checkpoints taken inside the scorch (tick 90) and the overheat (tick 300) restore and replay to the same hash', () => {
    const r = cli([SCORCH, COOL_HEAT, '--packs', PACKS, '--checkpoint-at', '90,300', '--checkpoint-continue', '300']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('checkpoint conformance: 2 of 2 scenarios pass, 0 fail');
  }, 240_000);
});


// the three generals' own payoffs: each mutation takes one mechanism out of the rules and must fail the check that names it
const GENERAL_MUTATIONS: { scenario: string; id: string; mutation: string; edit: (objects: ObjectEntry[], armors: ArmorEntry[], upgrades: UpgradeEntry[]) => number; failing: RegExp }[] = [{
  scenario: IRONCLAD, id: 'u2050.generals.ironclad',
  mutation: 'the Ironclad Thresher gets no extra health',
  edit: (objects) => dropKey(byId(objects, 'u2050.Thresher'), 'general.ironclad.health.0'),
  failing: /FAIL health: thrA health 350, expected 437\.99\.\.438\.01/,
}, {
  scenario: IRONCLAD, id: 'u2050.generals.ironclad',
  mutation: 'Ironclad vehicles are not slower',
  edit: (objects) => dropKey(byId(objects, 'u2050.Ram'), 'general.ironclad.speed.0'),
  failing: /FAIL position: ramA ends [0-9.]+ from \(1495, 700\), expected within 6/,
}, {
  scenario: IRONCLAD, id: 'u2050.generals.ironclad',
  mutation: 'the Airstrip keeps the Flint and the Bison for Ironclad (its command set swap is gone)',
  edit: (objects) => dropKey(byId(objects, 'u2050.Airstrip'), 'general.ironclad.commandSet'),
  failing: /FAIL event: 1 commandRejected events where \{"reason":"notInCommandSet","player":1\}, expected 3/,
}, {
  scenario: HOST, id: 'u2050.generals.host',
  mutation: 'the Host\'s Levies come one order at a time (no quantity)',
  edit: (_o, _a, upgrades) => { const e = upgradeOf(upgrades, 'u2050.Upgrade_GeneralHost').playerEffects as Record<string, unknown>; const had = (e['quantity'] as unknown[]).length; delete e['quantity']; return had; },
  failing: /FAIL (exists: a has [0-9]+ u2050\.Levy at tick 600, expected 3|templateCount: a has [0-9]+ u2050\.Levy at tick 160, expected 3\.\.3)/,
}, {
  scenario: HOST, id: 'u2050.generals.host',
  mutation: 'the Host\'s Levies are born cold (no heat.start reader)',
  edit: (objects) => { let n = 0; for (const c of byId(objects, 'u2050.Levy').components) if (c.type === 'heat' && c.config['startFactor'] !== undefined) { delete c.config['startFactor']; n++; } return n; },
  failing: /FAIL object: levyA heat 0 at tick 140, expected 49\.9\.\.50\.1/,
}, {
  scenario: HOST, id: 'u2050.generals.host',
  mutation: 'the Host\'s Levies are no faster to build',
  edit: (_o, _a, upgrades) => { const e = upgradeOf(upgrades, 'u2050.Upgrade_GeneralHost').playerEffects as Record<string, unknown>; const had = (e['buildTime'] as unknown[]).length; delete e['buildTime']; return had; },
  failing: /FAIL templateCount: a has [0-9]+ u2050\.Levy at tick 160, expected 3\.\.3/,
}, {
  scenario: HOST, id: 'u2050.generals.host',
  mutation: 'Standard builds the Forge Crawler (the Assembly Plant keeps the Host\'s command set)',
  edit: (objects) => { const o = byId(objects, 'u2050.AssemblyPlant'); o.commandSet = 'u2050.Set_AssemblyPlant_Host'; return 1; },
  failing: /FAIL event: 0 commandRejected events where \{"reason":"notInCommandSet","player":2\}, expected 1/,
}, {
  scenario: FIRESTORM, id: 'u2050.generals.firestorm',
  mutation: 'the Firestorm Flint costs the Standard price',
  edit: (_o, _a, upgrades) => { const e = upgradeOf(upgrades, 'u2050.Upgrade_GeneralFirestorm').playerEffects as Record<string, unknown>; const had = (e['cost'] as unknown[]).length; delete e['cost']; return had; },
  failing: /FAIL money: a money 99195 at tick 600, expected 99355\.5\.\.99356\.5/,
}, {
  scenario: FIRESTORM, id: 'u2050.generals.firestorm',
  mutation: 'Firestorm vehicles keep their full health',
  edit: (objects) => dropKey(byId(objects, 'u2050.Ram'), 'general.firestorm.health.0'),
  failing: /FAIL health: ramA health 415, expected 373\.99\.\.374\.01/,
}, {
  scenario: FIRESTORM, id: 'u2050.generals.firestorm',
  mutation: 'the Assembly Plant keeps the Hive for Firestorm (its command set swap is gone)',
  edit: (objects) => dropKey(byId(objects, 'u2050.AssemblyPlant'), 'general.firestorm.commandSet'),
  failing: /FAIL event: 0 commandRejected events where \{"reason":"notInCommandSet","player":1\}, expected 2|FAIL event: [0-9]+ commandRejected events where \{"reason":"notInCommandSet","player":1\}, expected 2/,
}, {
  scenario: FIRE, id: 'u2050.generals.firestorm-fire',
  mutation: 'Firestorm\'s own fire heats nothing (no fire.friendlyHeat)',
  edit: (_o, _a, upgrades) => { const f = upgradeOf(upgrades, 'u2050.Upgrade_GeneralFirestorm').playerEffects?.['factors'] as Record<string, number>; const had = f['fire.friendlyHeat'] === undefined ? 0 : 1; delete f['fire.friendlyHeat']; return had; },
  failing: /FAIL object: ram heat 0 at tick 9200, expected 90\.\.100/,
}, {
  scenario: FIRE, id: 'u2050.generals.firestorm-fire',
  mutation: 'Firestorm\'s fire does not last twice as long (no fire.duration)',
  edit: (_o, _a, upgrades) => { const f = upgradeOf(upgrades, 'u2050.Upgrade_GeneralFirestorm').playerEffects?.['factors'] as Record<string, number>; const had = f['fire.duration'] === undefined ? 0 : 1; delete f['fire.duration']; return had; },
  failing: /FAIL templateCount: b has 0 u2050\.FirebreakSegment at tick 9970, expected 16\.\.16/,
}, {
  scenario: STANDARD, id: 'u2050.generals.standard-kiln',
  mutation: 'a player with no general builds the Forge Crawler (the Assembly Plant keeps the Host\'s command set and the Crawler asks for nothing)',
  edit: (objects) => { byId(objects, 'u2050.AssemblyPlant').commandSet = 'u2050.Set_AssemblyPlant_Host'; (byId(objects, 'u2050.ForgeCrawler') as unknown as { prerequisites: unknown[] }).prerequisites = []; return 1; },
  failing: /FAIL event: [0-9]+ commandRejected events where \{"reason":"notInCommandSet","player":1\}, expected 1/,
}];

describe('Kiln\'s generals on the real 2050 rules (K12)', () => {
  it('pass on the committed rules: every bound and every recorded hash', () => {
    const r = cli([IRONCLAD, HOST, FIRESTORM, FIRE, STANDARD, '--packs', PACKS]);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('5 passed, 0 failed, 0 skipped');
    // the numbers the bounds pin: an Ironclad Ram has the Standard 415 health and is 595 along when the Standard one is 662; a Host order is 3 Levies at 50 heat against 2 cold; the Firestorm Flint costs 716
    // (99,356 left of 100,000), its Ram has 374 health; its own fire leaves its Ram untouched with 95 heat at tick 9200 and 125 (the raised cap) at 9500
    expect(r.out).toMatch(/health: ramA health 415, expected/);
    expect(r.out).toMatch(/health: thrA health 438, expected/); // 350 plus 25 percent
    expect(r.out).toMatch(/object: levyA heat 50 at tick 140/);
    expect(r.out).toMatch(/money: a money 99356 at tick 600/);
    expect(r.out).toMatch(/object: ram heat 125 at tick 9500/);
  }, 480_000);

  for (const m of GENERAL_MUTATIONS) {
    it(`fails when ${m.mutation}, on the named check`, () => {
      const { dir, changed } = mutated(m.edit);
      expect(changed, 'the mutation changed nothing: it would prove nothing').toBeGreaterThan(0);
      const r = cli([m.scenario, '--packs', dir]);
      expect(r.code).toBe(1);
      expect(r.out).toContain(`FAIL  ${m.id}`);
      expect(r.out).toMatch(m.failing);
    }, 240_000);
  }

  it('checkpoints taken inside the Levy production (tick 100) and the overheat (tick 9300) restore and replay to the same hash', () => {
    const r = cli([HOST, FIRE, '--packs', PACKS, '--checkpoint-at', '100,9300', '--checkpoint-continue', '300']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('checkpoint conformance: 2 of 2 scenarios pass, 0 fail');
  }, 480_000);
});

