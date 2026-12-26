// Real-data smoke tests for the INI parser, object catalog and rules slice (plan section 7.4), and for the
// resolved rules source (Milestone 2 WP-A). Local only.
// Reads solar.io's Zero Hour install READ ONLY; nothing from it is written, copied or committed. The tests assert
// counts and names, never values taken from the install.
import { blocks, decodeIniText, parseIni } from '@threat-command/formats';
import type { IniBlock } from '@threat-command/formats';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { buildUnits, loadObjectCatalog } from '../../src/catalog/buildUnits';
import type { ObjectCatalog } from '../../src/catalog/buildUnits';
import { fsDirectory } from '../../src/node';
import type { FsDirectory } from '../../src/node';
import { parseDrawModule } from '../../src/ini/drawModules';
import type { DrawModuleData } from '../../src/ini/drawModules';
import { openGameData } from '../../src/source/openGameData';
import type { ModuleMapRow, RulesSource } from '../../src/rules/contracts';
import { loadRulesSource } from '../../src/rules/source/loadRulesSource';
import { BASE, ZH, defineRealGuard, describeReal } from './env';
import type { UnitsFileV0 } from '@threat-command/packs';

defineRealGuard();

// faction / general per plan section 10
const REFERENCE: ReadonlyArray<{ object: string; faction: string; general: string; label: string }> = [
  { object: 'AmericaTankCrusader', faction: 'usa', general: 'zh.FactionAmerica', label: 'Crusader' },
  { object: 'AmericaTankPaladin', faction: 'usa', general: 'zh.FactionAmerica', label: 'Paladin' },
  { object: 'AmericaVehicleComanche', faction: 'usa', general: 'zh.FactionAmerica', label: 'Comanche' },
  { object: 'ChinaTankOverlord', faction: 'china', general: 'zh.FactionChina', label: 'Overlord' },
  { object: 'ChinaTankGattling', faction: 'china', general: 'zh.FactionChina', label: 'Gattling Tank' },
  { object: 'ChinaVehicleHelix', faction: 'china', general: 'zh.FactionChina', label: 'Helix' },
  { object: 'GLAVehicleTechnicalChassisOne', faction: 'gla', general: 'zh.FactionGLA', label: 'Technical' },
  { object: 'GLATankScorpion', faction: 'gla', general: 'zh.FactionGLA', label: 'Scorpion' },
  { object: 'AmericaVehicleDozer', faction: 'usa', general: 'zh.FactionAmerica', label: 'Construction Dozer' },
  { object: 'AmericaInfantryRanger', faction: 'usa', general: 'zh.FactionAmerica', label: 'Ranger' },
];

describeReal('real data: stock INI catalog', () => {
  let zh: FsDirectory;
  let base: FsDirectory;
  let cat: ObjectCatalog;
  let units: UnitsFileV0;
  let unitDiagnostics: ReturnType<typeof buildUnits>['diagnostics'];

  beforeAll(async () => {
    zh = fsDirectory(ZH!);
    base = fsDirectory(BASE!);
    const gd = await openGameData(zh, base, { profile: 'stock' });
    cat = await loadObjectCatalog(gd.vfs, gd.language);
    const built = buildUnits(cat);
    units = built.file;
    unitDiagnostics = built.diagnostics;
  });
  afterAll(async () => {
    await zh?.close();
    await base?.close();
  });

  const modulesOf = (name: string): DrawModuleData[] => {
    const t = cat.objects.get(name)!;
    return cat.objects.drawBlocks(t).map((b) => parseDrawModule(b, t.file));
  };

  it('GEN-A4: Default, Object and PlayerTemplate INI parse with 0 diagnostics of any severity', () => {
    expect(cat.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(cat.diagnostics).toEqual([]);
  });

  it('GEN-A4: 2,114 objects (1,868 Object + 11 crates from Crate.ini + 235 ObjectReskin) plus DefaultThingTemplate', () => {
    expect(cat.objects.defaultThing?.name).toBe('DefaultThingTemplate');
    expect(cat.objects.things).toHaveLength(2114);
    expect(cat.objects.things.filter((t) => t.isReskin)).toHaveLength(235);
    expect(cat.objects.things.filter((t) => !t.isReskin)).toHaveLength(1879);
    const crates = cat.objects.things.filter((t) => t.file.toLowerCase().endsWith('crate.ini'));
    expect(crates).toHaveLength(11);
    expect(cat.objects.things.slice(-11)).toEqual(crates); // Crate.ini is read after Object/*
    expect(cat.playerTemplates.length).toBeGreaterThan(10);
  });

  it('the string table loaded: thousands of labels', () => {
    expect(cat.text?.size).toBeGreaterThan(6000);
  });

  it('every raw Draw block has the module type counts of plan section 3.5', () => {
    const counts = new Map<string, number>();
    const all = [...cat.objects.things, ...(cat.objects.defaultThing ? [cat.objects.defaultThing] : [])];
    for (const t of all) for (const b of blocks(t.block, 'Draw')) counts.set(b.args[0]!, (counts.get(b.args[0]!) ?? 0) + 1);
    const n = (type: string): number => counts.get(type) ?? 0;
    expect(n('W3DModelDraw')).toBe(2327); // 2,317 in Object/* plus the 10 crates in Crate.ini
    expect(n('W3DTruckDraw')).toBe(118);
    expect(n('W3DTankDraw')).toBe(75);
    expect(n('W3DTreeDraw')).toBe(128);
    expect(n('W3DDefaultDraw')).toBe(150);
    expect(n('W3DDependencyModelDraw')).toBe(26);
    expect(n('W3DOverlordTankDraw') + n('W3DOverlordTruckDraw') + n('W3DOverlordAircraftDraw')).toBe(22);
    expect(n('W3DTankTruckDraw')).toBe(7);
    expect(n('W3DSupplyDraw')).toBe(5);
    expect(n('W3DPoliceCarDraw')).toBe(3);
    expect(n('W3DLaserDraw')).toBe(25);
    expect(n('W3DProjectileStreamDraw')).toBe(7);
    expect(n('W3DTracerDraw') + n('W3DRopeDraw') + n('W3DDebrisDraw')).toBe(3);
  });

  it('every draw module of every object parses with 0 errors (only unsupported-draw warnings)', () => {
    const codes = new Map<string, number>();
    let modules = 0;
    for (const t of cat.objects.things) {
      for (const b of cat.objects.drawBlocks(t)) {
        modules++;
        for (const d of parseDrawModule(b, t.file).diagnostics) {
          expect(d.severity, `${t.name}: ${d.code} ${d.message}`).toBe('warning');
          codes.set(d.code, (codes.get(d.code) ?? 0) + 1);
        }
      }
    }
    expect(modules).toBeGreaterThan(2800);
    expect([...codes]).toEqual([['unsupported-draw', 35]]); // laser 25 + projectile stream 7 + tracer, rope, debris
  });

  it('GEN-A4: the 10 reference units resolve to faction, general and a real label', () => {
    for (const ref of REFERENCE) {
      const u = units.units.find((x) => x.id === `zh.${ref.object}`);
      expect(u, ref.object).toBeDefined();
      expect([u!.faction, u!.general], ref.object).toEqual([ref.faction, ref.general]);
      expect(u!.label, ref.object).toBe(ref.label);
      expect(u!.label!.startsWith('OBJECT:')).toBe(false);
    }
    expect(unitDiagnostics.filter((d) => d.code === 'unknown-side')).toEqual([]);
  });

  it('GEN-A4: reference draw-module and state counts match plan section 10', () => {
    const stateCount = (m: DrawModuleData): number => m.states.length + m.transitions.length;
    const aliases = (m: DrawModuleData): number => m.states.reduce((a, s) => a + s.conditions.length - 1, 0);

    const technical = modulesOf('GLAVehicleTechnicalChassisOne');
    expect(technical.map((m) => m.type)).toEqual(['W3DTruckDraw', 'W3DModelDraw']);
    expect(technical[1]!.attachToBoneInAnotherModule).toBe('dum_turret');
    expect(technical[0]!.states.map((s) => s.model)).toEqual(['uvtechtrck', 'uvtechtrck_d', 'uvtechtrck_d']);

    // One module each; the plan counts a transition as a state.
    expect(modulesOf('AmericaTankCrusader').map(stateCount)).toEqual([3]);
    expect(modulesOf('AmericaTankPaladin').map(stateCount)).toEqual([3]);
    expect(modulesOf('AmericaVehicleComanche').map(stateCount)).toEqual([6]);
    expect(modulesOf('ChinaTankOverlord').map(stateCount)).toEqual([3]);
    expect(modulesOf('ChinaTankGattling').map(stateCount)).toEqual([10]);
    expect(modulesOf('ChinaVehicleHelix').map(stateCount)).toEqual([7]);
    expect(modulesOf('AmericaVehicleDozer').map(stateCount)).toEqual([6]);
    const scorpion = modulesOf('GLATankScorpion');
    expect([scorpion.length, stateCount(scorpion[0]!), aliases(scorpion[0]!)]).toEqual([1, 10, 3]);
    const ranger = modulesOf('AmericaInfantryRanger');
    expect([ranger.length, stateCount(ranger[0]!), aliases(ranger[0]!)]).toEqual([1, 43, 19]);
    // 41 distinct clips across states and transitions
    const clips = new Set([...ranger[0]!.states, ...ranger[0]!.transitions].flatMap((s) => s.animations.map((a) => a.name)));
    expect(clips.size).toBe(41);

    // Paladin has no DefaultConditionState: its first state is the NONE one.
    expect(modulesOf('AmericaTankPaladin')[0]!.states[0]!.conditions).toEqual([[]]);
    // Crusader: its tank turret bone.
    expect(modulesOf('AmericaTankCrusader')[0]!.states[0]!.turrets[0]).toMatchObject({ slot: 'main', yawBone: 'turret' });
  });

  it('GEN-A4: a reskin that declares a Draw replaces the parent draws (Technical chassis two uses the van)', () => {
    const two = cat.objects.get('GLAVehicleTechnicalChassisTwo')!;
    expect(two.isReskin).toBe(true);
    expect(two.parent).toBe('GLAVehicleTechnicalChassisOne');
    const models = modulesOf('GLAVehicleTechnicalChassisTwo').map((m) => [...new Set(m.states.map((s) => s.model))]);
    expect(models[0]).toEqual(['uvtechvan', 'uvtechvan_d']);
    expect(models).toHaveLength(2);
  });

  it('the Technical parent lists its three chassis as variations', () => {
    const t = units.units.find((u) => u.id === 'zh.GLAVehicleTechnical')!;
    expect(t.variations).toEqual(['zh.GLAVehicleTechnicalChassisOne', 'zh.GLAVehicleTechnicalChassisTwo', 'zh.GLAVehicleTechnicalChassisThree']);
  });

  it('general variants group under their own general', () => {
    const find = (id: string) => units.units.find((u) => u.id === id)!;
    expect(find('zh.Lazr_AmericaTankCrusader').general).toBe('zh.FactionAmericaLaserGeneral');
    expect(find('zh.AirF_AmericaVehicleComanche').general).toBe('zh.FactionAmericaAirForceGeneral');
    expect(find('zh.Infa_ChinaInfantryMiniGunner').general).toBe('zh.FactionChinaInfantryGeneral');
    for (const id of ['zh.Lazr_AmericaTankCrusader', 'zh.AirF_AmericaVehicleComanche']) expect(find(id).faction).toBe('usa');
  });

  it('factions: the 3 base factions are isBase and playable; the 9 generals and the Boss are playable but not base', () => {
    const base3 = units.factions.filter((f) => f.isBase && f.playable);
    expect(base3.map((f) => f.id).sort()).toEqual(['zh.FactionAmerica', 'zh.FactionChina', 'zh.FactionGLA']);
    const generals = units.factions.filter((f) => f.playable && !f.isBase);
    expect(generals.map((f) => f.id).sort()).toEqual([
      'zh.FactionAmericaAirForceGeneral', 'zh.FactionAmericaLaserGeneral', 'zh.FactionAmericaSuperWeaponGeneral',
      'zh.FactionBossGeneral', 'zh.FactionChinaInfantryGeneral', 'zh.FactionChinaNukeGeneral', 'zh.FactionChinaTankGeneral',
      'zh.FactionGLADemolitionGeneral', 'zh.FactionGLAStealthGeneral', 'zh.FactionGLAToxinGeneral',
    ]);
    expect(units.factions).toHaveLength(15);
    expect(units.factions.every((f) => f.label !== null)).toBe(true);
    // Boss is a China-based template; Civilian and Observer are the only non-playable templates.
    expect(units.factions.find((f) => f.id === 'zh.FactionBossGeneral')?.faction).toBe('china');
    expect(units.factions.filter((f) => !f.playable).map((f) => f.id).sort()).toEqual(['zh.FactionCivilian', 'zh.FactionObserver']);
  });

  it('categories cover vehicles, infantry, aircraft and structures', () => {
    const cats = new Set(units.units.map((u) => u.category));
    for (const c of ['vehicle', 'infantry', 'aircraft', 'structure']) expect(cats.has(c), c).toBe(true);
    expect(units.units.length).toBe(2114);
  });
});

// ── Milestone 2 WP-A: the resolved rules source ─────────────────────────────────────────────────────────
//
// The module map is WP-C's. Until it is merged these tests use a coarse stand-in that is exact for the one
// interface the assertions below depend on (body vs not body) and for the draw/die/update split; the
// finer masks (damage, upgrade, create ...) only matter for which default modules survive, which the real
// module map and WP-C's rules.real test check.

const IN_SCOPE = new Set(['object', 'objectreskin', 'weapon', 'armor', 'locomotor', 'upgrade', 'science', 'specialpower', 'commandset', 'commandbutton', 'objectcreationlist', 'playertemplate']);
const BODY = /^(Active|Inactive|Structure|Immortal|Highlander|HiveStructure|Undead)Body$/;
const coarse = (zh: string): ModuleMapRow => ({
  zh,
  slot: BODY.test(zh) ? 'body' : /Draw$/.test(zh) ? 'draw' : 'behavior',
  interfaces: BODY.test(zh) ? ['body'] : /Draw$/.test(zh) ? ['draw'] : zh === 'DestroyDie' || /Die$/.test(zh) ? ['die'] : zh === 'AutoHealBehavior' ? ['update', 'upgrade', 'damage'] : ['update'],
  isAi: /AIUpdate/.test(zh) || zh === 'AIUpdateInterface',
  type: 'x', domain: 'rules', status: 'unported', effort: 'S', eaLoc: 0, source: '', cards: [],
});

const fieldCount = (b: IniBlock): number => b.entries.reduce((n, e) => n + (e.kind === 'field' ? 1 : fieldCount(e)), 0);

describeReal('real data: resolved rules source (WP-A)', () => {
  let zhDir: FsDirectory;
  let baseDir: FsDirectory;
  let src: RulesSource;
  let independentLines = 0;
  const count = (kind: string): number => src.entries.filter((e) => e.kind === kind).length;

  beforeAll(async () => {
    zhDir = fsDirectory(ZH!);
    baseDir = fsDirectory(BASE!);
    const gd = await openGameData(zhDir, baseDir, { profile: 'stock' });
    src = await loadRulesSource(gd.vfs, coarse);
    // Independent count: every .ini under data/ini, parsed on its own, field lines of the in-scope block types.
    for (const f of gd.vfs.list('data/ini/')) {
      if (!f.key.endsWith('.ini')) continue;
      const doc = parseIni(decodeIniText(await gd.vfs.read(f.key)), f.key);
      for (const b of doc.blocks) if (IN_SCOPE.has(b.type.toLowerCase())) independentLines += fieldCount(b);
    }
  });
  afterAll(async () => {
    await zhDir?.close();
    await baseDir?.close();
  });

  const objects = (): RulesSource['entries'] => src.entries.filter((e) => e.kind === 'object');

  it('GEN-A-M2-R1: entry counts are the plan section 7 numbers', () => {
    expect({
      objects: count('object'), weapons: count('weapon'), armors: count('armor'), locomotors: count('locomotor'), upgrades: count('upgrade'),
      sciences: count('science'), specialPowers: count('specialPower'), commandSets: count('commandSet'), commands: count('command'),
      objectCreationLists: count('objectCreationList'), factions: count('faction'),
    }).toEqual({
      objects: 2114, weapons: 363, armors: 53, locomotors: 182, upgrades: 84, sciences: 96, specialPowers: 79, commandSets: 472,
      commands: 820, objectCreationLists: 294, factions: 15,
    });
    expect(src.entries.filter((e) => e.kind === 'upgrade' && e.builtin).map((e) => e.name)).toEqual(['Upgrade_Veterancy_ELITE', 'Upgrade_Veterancy_HEROIC', 'Upgrade_Veterancy_VETERAN']);
    expect(src.entries.some((e) => /^Default(ThingTemplate|Upgrade|SpecialPower)$/.test(e.name))).toBe(false);
  });

  it('GEN-A-M2-R2: no error and no warning diagnostics; the only note is the redefined OCL (the CrateData blocks, once left for later, load as of Milestone 5)', () => {
    expect(src.diagnostics.filter((d) => d.severity !== 'info')).toEqual([]);
    expect(src.diagnostics.map((d) => `${d.code}`).sort()).toEqual(['redefined']);
  });

  it('GEN-A-M2-R3: 235,658 property lines, equal to an independent count (the probe\'s 235,707 minus 29 CrateData and 20 Rank lines)', () => {
    // GameData.ini, AIData.ini and Rank.ini (store `gameData`) and the CrateData blocks (store `crateData`, Milestone 5) are counted separately from the M2 stores
    const m2 = src.properties.filter((p) => p.store !== 'gameData' && p.store !== 'crateData');
    expect(m2).toHaveLength(235658);
    expect(src.properties.filter((p) => p.store === 'crateData')).toHaveLength(29);
    expect(src.properties.length - m2.length).toBeGreaterThan(1500);
    expect(independentLines).toBe(235658);
    const lines = new Set(src.properties.map((p) => `${p.file}:${p.line}`));
    expect(lines.size).toBe(src.properties.length);
    expect(src.superseded.length).toBeGreaterThan(1000);
    expect(src.superseded.every((s) => lines.has(`${s.file}:${s.line}`))).toBe(true);
  });

  it('GEN-A-M2-R4: every object has exactly one body; the objects that declare none keep the default InactiveBody', () => {
    for (const e of objects()) expect(e.modules.filter((m) => m.slot === 'body'), e.name).toHaveLength(1);
    const ownBody = (e: RulesSource['entries'][number]): boolean => e.modules.some((m) => m.slot === 'body' && !m.inherited);
    const plain = objects().filter((e) => e.copiedFrom === 'DefaultThingTemplate' && !ownBody(e));
    expect(plain).toHaveLength(333);
    for (const e of plain) expect(e.modules.find((m) => m.slot === 'body')?.zh, e.name).toBe('InactiveBody');
  });

  it('GEN-A-M2-R5: a reskin keeps its parent\'s non-draw modules, and replaces the parent\'s draws only when it declares one', () => {
    const byName = new Map(objects().map((e) => [e.name, e]));
    const reskins = objects().filter((e) => e.copiedFrom !== null && e.copiedFrom !== 'DefaultThingTemplate');
    expect(reskins).toHaveLength(235);
    let declaredDraw = 0;
    for (const r of reskins) {
      const p = byName.get(r.copiedFrom!)!;
      expect(p, `${r.name} parent ${r.copiedFrom}`).toBeDefined();
      const nonDraw = (e: typeof r): string[] => e.modules.filter((m) => m.slot !== 'draw').map((m) => m.tag);
      expect(nonDraw(r), r.name).toEqual(nonDraw(p));
      const draws = r.modules.filter((m) => m.slot === 'draw');
      if (draws.some((m) => !m.inherited)) {
        declaredDraw++;
        expect(draws.every((m) => !m.inherited), r.name).toBe(true);
      } else {
        expect(draws.map((m) => m.tag), r.name).toEqual(p.modules.filter((m) => m.slot === 'draw').map((m) => m.tag));
      }
    }
    expect(declaredDraw).toBeGreaterThan(100);
  });

  it('GEN-A-M2-R6: the 11 crates are objects loaded from Crate.ini', () => {
    expect(objects().filter((e) => e.source.file.toLowerCase().endsWith('crate.ini'))).toHaveLength(11);
  });

  it('GEN-A-M2-R7: no object has two AI modules, and every Locomotor line has an AI module to belong to', () => {
    for (const e of objects()) {
      expect(e.modules.filter((m) => /AIUpdate/.test(m.zh)).length, e.name).toBeLessThanOrEqual(1);
      if (e.fields.some((f) => f.node.key.toLowerCase() === 'locomotor')) expect(e.modules.some((m) => /AIUpdate/.test(m.zh)), e.name).toBe(true);
    }
  });

  it('GEN-A-M2-R8: the upgrade defined twice and the OCL defined twice are one entry each, with one redefinition', () => {
    const up = src.entries.find((e) => e.kind === 'upgrade' && e.name === 'SupW_Upgrade_AmericaPointDefenseDrone')!;
    expect(up.redefinedAt).toHaveLength(1);
    expect(up.copiedFrom).toBe('DefaultUpgrade');
    expect(src.entries.filter((e) => e.redefinedAt.length > 0 && e.kind !== 'gameData').map((e) => e.name).sort()).toEqual(['Nuke_SUPERWEAPON_ChinaCarpetBomb', 'SupW_Upgrade_AmericaPointDefenseDrone']);
  });

  it('GEN-A-M2-R9: keys that repeat inside one object block resolve to one winner, except Locomotor (one per set) and KindOf (bit flags)', () => {
    for (const e of objects()) {
      const seen = new Map<string, number>();
      for (const f of e.fields) seen.set(f.node.key.toLowerCase(), (seen.get(f.node.key.toLowerCase()) ?? 0) + 1);
      for (const [key, n] of seen) {
        if (key === 'locomotor' || key === 'kindof') continue;
        expect(n, `${e.name} ${key}`).toBe(1);
      }
      const sets = e.fields.filter((f) => f.node.key.toLowerCase() === 'locomotor').map((f) => f.node.values[0]);
      expect(new Set(sets).size, e.name).toBe(sets.length);
    }
  });
});
