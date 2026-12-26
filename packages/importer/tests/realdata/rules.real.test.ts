// The Milestone 2 gate on solar.io's stock install (plan section 7, criteria 1 and 2, and section 8.2 `rules.real`), extended for
// gen.rules/1 (Milestone 4 plan section 15 WP-D acceptance 1 and 2): typed component configs for all 2,114 objects, the gameData
// kind, and `migrate-rules` equal to a fresh v1 import.
// Runs the same import as `threat-command import --profile stock` (importPacks with `rules: {}`, so the real mappers, module
// map and @threat-command/packs validators) and inspects what it writes. Local only; reads the install READ ONLY.
import { stableJson, validateProvenance, validateRulesFile, validateRulesReport, validateSkinUnmapped } from '@threat-command/packs';
import type { GameDataEntryV0, LocomotorEntryV0, ObjectEntryV0, ProvenanceFileV0, RulesFileV0, RulesKindV2, RulesReportV0, WeaponEntryV0 } from '@threat-command/packs';
import { SIM_COMPONENT_TYPES, isSimComponentTypeV2, validateComponentConfig } from '@threat-command/packs/sim';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { GameData } from '../../src/contracts';
import { fsDirectory, zlibDeflate } from '../../src/node';
import type { FsDirectory } from '../../src/node';
import { importPacks } from '../../src/pipeline/importPacks';
import type { ImportResult } from '../../src/pipeline/importPacks';
import { buildRuleset } from '../../src/rules/buildRuleset';
import { V0_KINDS, migrateRules } from '../../src/rules/migrate';
import { MODULE_MAP, moduleRow } from '../../src/rules/moduleMap';
import { loadRulesSource } from '../../src/rules/source/loadRulesSource';
import { openGameData } from '../../src/source/openGameData';
import { BASE, ZH, defineRealGuard, describeReal } from './env';

defineRealGuard();

const KEEP = /^(zh-rules\/rules\/[a-zA-Z]+\.json|zh-rules\/provenance\.json|zh-skin\/unmapped\.json|zh-skin\/ui\/cameos\.json|rules-report\.json)$/;
const COUNTS: Record<RulesKindV2, number> = {
  objects: 2114, weapons: 363, armors: 53, locomotors: 182, upgrades: 84, sciences: 96, specialPowers: 79,
  commandSets: 472, commands: 820, objectCreationLists: 294, factions: 15, gameData: 1, crates: 9,
};

describeReal('real data: the Milestone 2 gate on the stock install', () => {
  let zh: FsDirectory;
  let base: FsDirectory;
  let data: GameData;
  let result: ImportResult;
  const written = new Map<string, unknown>();
  const dec = new TextDecoder();

  beforeAll(async () => {
    zh = fsDirectory(ZH!);
    base = fsDirectory(BASE!);
    data = await openGameData(zh, base, { profile: 'stock' });
    result = await importPacks(data, {
      profile: 'stock',
      deflate: zlibDeflate,
      rules: { schema: 2 }, // these gates are the Milestone 2/4/5 ones: gen.rules/2; gen.rules/3 is m6.real.test.ts
      writer: {
        async write(path, bytes) {
          if (KEEP.test(path)) written.set(path, JSON.parse(dec.decode(bytes)));
        },
      },
    });
  }, 600_000);
  afterAll(async () => {
    await zh?.close();
    await base?.close();
  });

  const report = (): RulesReportV0 => written.get('rules-report.json') as RulesReportV0;
  const file = (kind: string): RulesFileV0 => written.get(`zh-rules/rules/${kind}.json`) as RulesFileV0;

  it('GEN-C-R1: thirteen rules/*.json files (the twelve kinds and `crates`) validate with the criterion-1 entry counts', () => {
    expect([...written.keys()].filter((p) => p.startsWith('zh-rules/rules/')).sort()).toEqual(Object.keys(COUNTS).sort().map((k) => `zh-rules/rules/${k}.json`));
    for (const [kind, n] of Object.entries(COUNTS)) {
      const f = file(kind);
      expect(validateRulesFile(f), kind).toMatchObject({ ok: true, errors: [] });
      expect(f.entries.length, kind).toBe(n);
    }
    expect(validateProvenance(written.get('zh-rules/provenance.json'))).toMatchObject({ ok: true });
    expect(validateSkinUnmapped(written.get('zh-skin/unmapped.json'))).toMatchObject({ ok: true });
    expect(validateRulesReport(report())).toMatchObject({ ok: true });
    expect((written.get('zh-rules/provenance.json') as ProvenanceFileV0).entries).toHaveLength(Object.values(COUNTS).reduce((a, b) => a + b, 0));
  });

  it('GEN-C-R2: the report: nothing unaccounted, nothing unresolved, every module type has a row, no unknown key, no error, 237,359 lines (235,658 of M2 plus GameData.ini and AIData.ini plus Rank.ini and the 9 CrateData blocks of Crate.ini)', () => {
    const t = report().totals;
    expect(t.propertiesTotal).toBe(237359);
    expect(t.propertiesUnaccounted).toBe(0);
    expect(t.refsUnresolved).toBe(0);
    expect(t.moduleTypesWithoutRow).toBe(0);
    expect(t.unknownKeys).toBe(0);
    expect(t.diagnosticsErrors).toBe(0);
    expect(report().diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(report().unaccounted).toEqual([]);
    expect(report().unresolvedRefs).toEqual([]);
    // the four dispositions add up to the total
    expect((t.propertiesNative ?? 0) + (t.propertiesUnmapped ?? 0) + (t.propertiesSkin ?? 0) + (t.propertiesSuperseded ?? 0)).toBe(237359);
    expect(t.propertiesNative).toBeGreaterThan(60000);
    expect(t.propertiesSkin).toBeGreaterThan(100000);
    // and the gate the CLI exits on
    expect(result.rules?.gateFailed).toBe(false);
  });

  it('GEN-C-R3: every object has exactly one body.* component, and the 333 non-reskin objects with no Body of their own got body.inactive from DefaultThingTemplate', () => {
    const prov = new Map((written.get('zh-rules/provenance.json') as ProvenanceFileV0).entries.filter((e) => e.kind === 'objects').map((e) => [e.id, e]));
    let inactiveFromDefault = 0;
    for (const e of file('objects').entries as { id: string; components: { key: string; type: string }[] }[]) {
      const bodies = e.components.filter((c) => c.type.startsWith('body.'));
      expect(bodies.length, e.id).toBe(1);
      const p = prov.get(e.id)!;
      if (p.copiedFrom === 'DefaultThingTemplate' && bodies[0]!.type === 'body.inactive') {
        const site = p.components.find((c) => c.key === bodies[0]!.key)!;
        if (/default[\\/]object\.ini$/i.test(site.file)) inactiveFromDefault++;
      }
    }
    expect(inactiveFromDefault).toBe(333);
  });

  it('GEN-C-R4: 223 registered module types, 205 used; the 18 unused appear in no entry', async () => {
    expect(MODULE_MAP).toHaveLength(223);
    const source = await loadRulesSource(data.vfs, moduleRow);
    const used = new Set(source.entries.flatMap((e) => e.modules.map((m) => m.zh)));
    expect(used.size).toBe(205);
    for (const z of used) expect(moduleRow(z), `module type ${z} has a row`).toBeDefined();
    const unused = MODULE_MAP.map((r) => r.zh).filter((z) => !used.has(z));
    expect(unused).toHaveLength(18);
    // none is the source type of a component, none heads a module block in the leftovers
    const prov = written.get('zh-rules/provenance.json') as ProvenanceFileV0;
    const sourceTypes = new Set(prov.entries.flatMap((e) => e.components.map((c) => c.sourceType)));
    for (const z of unused) expect(sourceTypes.has(z), z).toBe(false);
    const skinText = JSON.stringify(written.get('zh-skin/unmapped.json'));
    const rulesText = [...written.entries()].filter(([p]) => p.startsWith('zh-rules/rules/')).map(([, v]) => JSON.stringify(v)).join('\n');
    for (const z of unused) {
      const header = new RegExp(`"block":"(Behavior|Body|Draw|ClientUpdate) ${z}[ "]`);
      expect(header.test(skinText) || header.test(rulesText), z).toBe(false);
    }
  });

  it('GEN-C-R5: the three dead upgrade references of the stock data are not resolved references: they stay verbatim in unmapped, and the report has no unresolved ref', () => {
    const dead = ['Upgrade_AmericaHallfireDrone', 'Upgrade_ChinaWGUraniumShells', 'Upgrade_ChinaFusionReactors'];
    const upgradeIds = new Set(file('upgrades').entries.map((e) => e.id));
    for (const d of dead) expect(upgradeIds.has(`zh.${d}`), d).toBe(false);
    // the dead names sit in the objects' UpgradeCameo lines, which now live in ui/cameos.json
    const text = JSON.stringify([file('objects'), written.get('zh-skin/unmapped.json'), written.get('zh-skin/ui/cameos.json')]);
    for (const d of dead) expect(text.includes(d), d).toBe(true); // kept, not dropped
    expect(report().unresolvedRefs.filter((r) => dead.some((d) => r.target.includes(d)))).toEqual([]);
  });
  // ── gen.rules/1 (Milestone 4 WP-D acceptance 1 and 2) ─────────────────────────────────────

  const objects = (): ObjectEntryV0[] => file('objects').entries as unknown as ObjectEntryV0[];

  it('GEN-D-R1: every component of an M4 type in all 2,114 objects has a typed config that validates, and every M4 type occurs', () => {
    expect(objects()).toHaveLength(2114);
    const seen = new Map<string, number>();
    for (const o of objects()) {
      for (const c of o.components) {
        if (isSimComponentTypeV2(c.type)) continue; // the M5 types are covered by econ.real.test.ts
        if (!(SIM_COMPONENT_TYPES as readonly string[]).includes(c.type) && !c.type.startsWith('body.')) {
          expect(c.config, `${o.id} ${c.type} is outside the M4 and M5 sets and keeps config {}`).toEqual({});
          continue;
        }
        const v = validateComponentConfig(c.type, c.config);
        expect(v.errors, `${o.id} ${c.key} ${c.type}`).toEqual([]);
        expect(Object.keys(c.config).length, `${o.id} ${c.type} has a native config`).toBeGreaterThan(0);
        seen.set(c.type, (seen.get(c.type) ?? 0) + 1);
      }
    }
    for (const t of SIM_COMPONENT_TYPES) expect(seen.get(t) ?? 0, `${t} occurs in the stock data`).toBeGreaterThan(0);
    expect([...seen.values()].reduce((a, b) => a + b, 0)).toBeGreaterThan(5000);
  });

  it('GEN-D-R2: the keys the mappers consume are gone from `unmapped` (mutation 16 on real data)', () => {
    const consumed: Record<string, RegExp> = {
      'ai.basic': /"(TurretTurnRate|ControlledWeaponSlots|AutoAcquireEnemiesWhenIdle|MoodAttackCheckRate)[ "]/,
      'ai.transport': /"(TurretTurnRate|ControlledWeaponSlots|AutoAcquireEnemiesWhenIdle)[ "]/,
      'physics': /"(Mass|ForwardFriction|AllowBouncing|KillWhenRestingOnGround)[ "]/,
      'slowDeath.basic': /"(DestructionDelay|SinkRate|DeathTypes|ProbabilityModifier|FX|OCL)[ "]/,
      'lifetime': /"(MinLifetime|MaxLifetime)[ "]/, 'deletion': /"(MinLifetime|MaxLifetime)[ "]/,
      'body.active': /"(MaxHealth|InitialHealth|SubdualDamageCap)[ "]/,
      'dumbProjectile': /"(FirstHeight|SecondHeight|FirstPercentIndent)[ "]/,
      'death.destroy': /"(DeathTypes|RequiredStatus)[ "]/,
    };
    const hit = new Map<string, number>();
    for (const o of objects()) {
      for (const c of o.components) {
        const re = consumed[c.type];
        if (!re) continue;
        hit.set(c.type, (hit.get(c.type) ?? 0) + 1);
        expect(re.test(JSON.stringify(c.unmapped)), `${o.id} ${c.type} still has a consumed key in unmapped`).toBe(false);
      }
    }
    expect(hit.size).toBe(Object.keys(consumed).length);
  });

  it('GEN-D-R3: hand-typed spot values, read from the raw INI by eye, for components, weapon and locomotor natives, and gameData', () => {
    const crusader = objects().find((o) => o.id === 'zh.AmericaTankCrusader')!;
    const ai = crusader.components.find((c) => c.type === 'ai.basic')!.config as { turrets: { turnRateDegPerSec: number; controlledSlots: string[] }[]; autoAcquire: { whenIdle: boolean } };
    expect(ai.turrets).toHaveLength(1);
    expect(ai.turrets[0]!.turnRateDegPerSec).toBe(180);
    expect(ai.turrets[0]!.controlledSlots).toEqual(['primary']);
    expect(ai.autoAcquire.whenIdle).toBe(true);
    expect(crusader.components.find((c) => c.type === 'body.active')!.config).toEqual({
      maxHealth: 480, initialHealth: 480, subdualDamageCap: 960, subdualHealRateMs: 500, subdualHealAmount: 50,
    });
    expect((crusader.components.find((c) => c.type === 'physics')!.config as { mass: number }).mass).toBe(50);

    const gun = file('weapons').entries.find((e) => e.id === 'zh.OverlordTankGun') as unknown as WeaponEntryV0;
    expect(gun.scatter).toEqual({ radius: 0, vsInfantry: 10, targetScalar: 0, targets: [] });
    expect(gun.targetPitch).toEqual({ minDeg: -15, maxDeg: 15 });
    expect(gun.projectileCollidesWith).toEqual(['structures', 'walls']);

    const heli = file('locomotors').entries.find((e) => e.id === 'zh.ComancheLocomotor') as unknown as LocomotorEntryV0;
    expect([heli.appearance, heli.zAxis, heli.preferredHeight]).toEqual(['hover', 'surfaceRelativeHeight', 100]);

    const gd = file('gameData').entries[0] as unknown as GameDataEntryV0;
    expect(gd).toMatchObject({
      id: 'zh.GameData', gravity: -64, unitDamagedThreshold: 0.7, unitReallyDamagedThreshold: 0.35, partitionCellSize: 40,
      healthBonusPercent: { regular: 100, veteran: 120, elite: 130, heroic: 150 },
    });
    expect(gd.ai).toMatchObject({ infantryPathfindDiameter: 6, vehiclePathfindDiameter: 6, guardInnerModifierHuman: 1.8, guardOuterModifierHuman: 2.2, guardChaseUnitsDurationMs: 10000, wallHeight: 43 });
    const vet = (c: string, f: string): number | undefined => gd.weaponBonuses.find((b) => b.condition === c && b.field === f)?.percent;
    expect([vet('veteran', 'rateOfFire'), vet('veteran', 'damage'), vet('elite', 'rateOfFire'), vet('hero', 'damage')]).toEqual([120, 110, 140, 130]);
  });

  it('GEN-D-R4: migrate-rules on a v0 build of the install equals the fresh v1 build, file for file, byte for byte', async () => {
    const source = await loadRulesSource(data.vfs, moduleRow);
    const gen = { name: 'gen-importer', version: 'test' };
    const v0 = buildRuleset(source, { text: null, modules: moduleRow, generator: gen, schema: 0 });
    const v1 = buildRuleset(source, { text: null, modules: moduleRow, generator: gen, schema: 1 });
    expect(v0.files.size).toBe(11);
    expect([...v0.files.values()].every((f) => (f.schema as string) === 'gen.rules/0')).toBe(true);
    const migrated = migrateRules({ rules: v0.files as never });
    expect(migrated.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    for (const kind of V0_KINDS) {
      const a = stableJson(migrated.files.get(kind));
      const b = stableJson(v1.files.get(kind));
      expect(a.length, kind).toBeGreaterThan(100);
      expect(a === b, `${kind}.json migrated equals fresh`).toBe(true);
    }
    // v0 really carried no typed configs: the proof the comparison is not between two v1 outputs
    const v0tank = (v0.files.get('objects')!.entries as unknown as ObjectEntryV0[]).find((o) => o.id === 'zh.AmericaTankCrusader')!;
    expect(v0tank.components.find((c) => c.type === 'ai.basic')!.config).toEqual({});
    expect(v1.files.has('gameData')).toBe(true);
  });
});
