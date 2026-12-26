// The ruleset phase of importPacks on the synthetic install (plan sections 6.7, 8.1 "Pipeline"). Stand-in
// mappers and a synthetic module map stand in for WP-B and WP-C; GEN-A-M2-11 runs the default wiring once
// those exist.
import { validateRulesFile } from '@threat-command/packs';
import type { RulesReportV0, UnitsFileV0 } from '@threat-command/packs';
import { describe, expect, it } from 'vitest';
import type { GameData, ImportProfile } from '../../src/contracts';
import { treeHashOf } from '../../src/node/fsPackWriter';
import { importPacks } from '../../src/pipeline/importPacks';
import { SKIN_DOC_TOTAL_KEYS } from '../../src/skin/docs';
import type { ImportResult, RulesImportOptions, RulesValidators } from '../../src/pipeline/importPacks';
import { MemoryPackWriter } from '../../src/pipeline/packWriter';
import { MAPPERS } from '../../src/rules/map/index';
import { MODULE_MAP } from '../../src/rules/moduleMap';
import { loadRulesSource } from '../../src/rules/source/loadRulesSource';
import { findBaseDirectory, openGameData } from '../../src/source/openGameData';
import { completeMapper, domainsOfSource, lazyMapper, mapperTable } from '../rules/fakeMappers';
import { lookup as syntheticModules } from '../rules/source/helpers';
import { memoryDirectory } from '../helpers/memoryDirectory';
import { installTree } from './syntheticInstall';

async function open(profile: ImportProfile): Promise<GameData> {
  const zh = memoryDirectory(installTree(), 'Zero Hour');
  return openGameData(zh, await findBaseDirectory(zh), { profile });
}

const dec = new TextDecoder();
const json = (files: Map<string, Uint8Array>, path: string): unknown => JSON.parse(dec.decode(files.get(path)));
const hex = (b: Uint8Array): string => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
async function sha(b: Uint8Array): Promise<string> {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', b)));
}

/** The skin documents of the look pass the rules import writes (Look phase 0): one file per registry document, none for the keyed `.wnd` layouts while that builder is a stub. */
const SKIN_DOC_FILES = [
  'zh-skin/fx/particles.json', 'zh-skin/fx/fxlists.json', 'zh-skin/fx/damage.json', 'zh-skin/fx/objects.json', 'zh-skin/environment.json', 'zh-skin/lod.json',
  'zh-skin/ui/schemes.json', 'zh-skin/ui/fonts.json', 'zh-skin/audio/music.json', 'zh-skin/audio/links.json',
];

const RULE_FILES = [
  'zh-rules/provenance.json', 'zh-skin/unmapped.json', 'rules-report.json',
  ...['objects', 'weapons', 'armors', 'locomotors', 'upgrades', 'sciences', 'specialPowers', 'commandSets', 'commands', 'objectCreationLists', 'factions', 'gameData', 'crates', 'skirmishAi'].map((k) => `zh-rules/rules/${k}.json`),
];

/** The validators of @threat-command/packs accept only real mapper output; the stand-in mappers' entries are not that shape. */
const passthrough = (): RulesValidators => {
  const ok = (value: unknown) => ({ ok: true as const, errors: [], value: value as never });
  return { rulesFile: ok, skinUnmapped: ok, provenance: ok, rulesReport: ok };
};

async function rulesOptions(profile: ImportProfile, mappers = mapperTable(() => completeMapper(['BuildCost', 'BuildTime', 'KindOf']))): Promise<RulesImportOptions> {
  const src = await loadRulesSource((await open(profile)).vfs, syntheticModules);
  return { mappers, modules: syntheticModules, domains: domainsOfSource(src), validators: passthrough() };
}

async function runRules(profile: ImportProfile, rules?: RulesImportOptions): Promise<{ files: Map<string, Uint8Array>; result: ImportResult }> {
  const data = await open(profile);
  const writer = new MemoryPackWriter();
  const result = await importPacks(data, { writer, profile, rules: rules ?? (await rulesOptions(profile)) });
  return { files: writer.files, result };
}

describe('importPacks ruleset phase on a synthetic install', () => {
  it('GEN-A-M2-1: two imports give an identical tree hash, rules files included', async () => {
    const a = await runRules('stock');
    const b = await runRules('stock');
    expect([...a.files.keys()].sort()).toEqual([...b.files.keys()].sort());
    for (const path of RULE_FILES) expect(await sha(a.files.get(path) as Uint8Array), path).toBe(await sha(b.files.get(path) as Uint8Array));
    expect(treeHashOf(a.files)).toBe(treeHashOf(b.files));
    expect(a.files.size).toBe(18 + RULE_FILES.length + SKIN_DOC_FILES.length);
  });

  it('GEN-A-M2-2: it writes the fourteen rules files, provenance, skin leftovers and the report beside the milestone 1 tree', async () => {
    const { files } = await runRules('stock');
    for (const path of RULE_FILES) expect(files.has(path), path).toBe(true);
    expect([...files.keys()].filter((k) => k.startsWith('zh-rules/'))).toHaveLength(2 + 14 + 1); // pack.json, units.json, fourteen rules (the thirteen of gen.rules/2 and skirmishAi), provenance
    const text = dec.decode(files.get('zh-rules/rules/objects.json'));
    expect(text.endsWith('}\n')).toBe(true);
    expect(text.split('\n')[1]).toMatch(/^ {2}"schema": "gen\.rules\/6"/);
  });

  it('GEN-A-M2-3: entry counts per kind follow the synthetic INI, including the crate and the built-in upgrades', async () => {
    const { files } = await runRules('stock');
    const ids = (kind: string): string[] => (json(files, `zh-rules/rules/${kind}.json`) as { entries: { id: string }[] }).entries.map((e) => e.id);
    expect(ids('objects')).toEqual(['zh.SalvageCrate', 'zh.UvBare', 'zh.UvJeep', 'zh.UvShared', 'zh.UvTank']);
    expect(ids('weapons')).toEqual(['zh.TankGun']);
    expect(ids('armors')).toEqual(['zh.TankArmor']);
    expect(ids('locomotors')).toEqual(['zh.TankLoco']);
    expect(ids('upgrades')).toEqual(['zh.Upgrade_TankPlating', 'zh.Upgrade_Veterancy_ELITE', 'zh.Upgrade_Veterancy_HEROIC', 'zh.Upgrade_Veterancy_VETERAN']);
    expect(ids('sciences')).toEqual(['zh.SCIENCE_Plating']);
    expect(ids('specialPowers')).toEqual(['zh.SuperBoom']);
    expect(ids('commandSets')).toEqual(['zh.UvTankCommandSet']);
    expect(ids('commands')).toEqual(['zh.Command_BuildTank']);
    expect(ids('objectCreationLists')).toEqual(['zh.OCL_Boom']);
    expect(ids('factions')).toEqual(['zh.FactionAmerica', 'zh.FactionCivilian']);
  });

  it('GEN-A-M2-4: the report accounts for every property line and the gate passes', async () => {
    const { files, result } = await runRules('stock');
    const report = json(files, 'rules-report.json') as RulesReportV0;
    expect(report.totals.propertiesUnaccounted).toBe(0);
    expect(report.totals.propertiesTotal).toBeGreaterThan(60);
    expect(report.unaccounted).toEqual([]);
    expect(report.totals.objects).toBe(5);
    expect(result.rules?.gateFailed).toBe(false);
    expect(result.rules?.report.totals.propertiesTotal).toBe(report.totals.propertiesTotal);
    const keys = Object.keys(report.totals);
    expect(keys).toEqual([...keys].sort()); // the totals record is written with sorted keys
    expect(dec.decode(files.get('rules-report.json'))).not.toMatch(/\d{4}-\d{2}-\d{2}T/);
  });

  it('GEN-A-M2-5: a mapper that skips rest makes the report list the lost lines and fails the gate', async () => {
    const lazy = await runRules('stock', await rulesOptions('stock', mapperTable(() => lazyMapper(['BuildCost', 'BuildTime', 'KindOf']))));
    expect(lazy.result.rules?.gateFailed).toBe(true);
    const report = json(lazy.files, 'rules-report.json') as RulesReportV0;
    expect(report.totals.propertiesUnaccounted).toBeGreaterThan(0);
    // UvTank's ArmorSet (Conditions, DamageFX) is among them, named by file and key
    expect(report.unaccounted.map((u) => u.key)).toContain('DamageFX');
    expect(report.unaccounted.every((u) => u.file.length > 0 && u.line > 0)).toBe(true);
  });

  it('GEN-A-M2-6: a module type missing from the module map fails the gate', async () => {
    const opts = await rulesOptions('stock');
    const gap = await runRules('stock', { ...opts, modules: (zh) => (zh === 'ActiveBody' ? undefined : syntheticModules(zh)) });
    expect(gap.result.rules?.gateFailed).toBe(true);
    expect(gap.result.rules?.report.totals.moduleTypesWithoutRow).toBe(1);
    expect(gap.result.rules?.report.diagnostics.map((d) => d.code)).toContain('module-without-row');
  });

  it('GEN-A-M2-7: without the rules option nothing about rules is written and the result has no rules part', async () => {
    const data = await open('stock');
    const writer = new MemoryPackWriter();
    const result = await importPacks(data, { writer, profile: 'stock' });
    expect(result.rules).toBeUndefined();
    expect([...writer.files.keys()].some((k) => k.includes('/rules/') || k === 'rules-report.json' || k.endsWith('provenance.json') || k.endsWith('unmapped.json'))).toBe(false);
    expect(writer.files.size).toBe(18);
  });

  it('Look P0: the rules import writes the skin documents of the look pass, each valid for its schema, and reports their totals with every key present', async () => {
    const { files, result } = await runRules('stock');
    const expected: Record<string, string> = {
      'zh-skin/fx/particles.json': 'gen.particles/0', 'zh-skin/fx/fxlists.json': 'gen.fx/0', 'zh-skin/fx/damage.json': 'gen.damage-fx/0', 'zh-skin/fx/objects.json': 'gen.object-fx/0',
      'zh-skin/environment.json': 'gen.environment/0', 'zh-skin/lod.json': 'gen.lod/0', 'zh-skin/ui/schemes.json': 'gen.ui-schemes/0', 'zh-skin/ui/fonts.json': 'gen.ui-fonts/0',
      'zh-skin/audio/music.json': 'gen.music/0', 'zh-skin/audio/links.json': 'gen.audio-links/0',
    };
    expect(Object.keys(expected).sort()).toEqual([...SKIN_DOC_FILES].sort());
    for (const [path, schema] of Object.entries(expected)) expect((json(files, path) as { schema: string }).schema, path).toBe(schema);
    expect(files.has('zh-skin/ui/layouts/mainmenu.json')).toBe(false); // the .wnd reader is WP-C's; the stub lists no layout
    const totals = (json(files, 'import-report.json') as { totals: Record<string, number> }).totals;
    const stubCounts: Record<string, number> = { environmentDocs: 1, lodPresets: 3, audioLinkObjects: 1, audioLinkWeapons: 1 }; // never empty: one environment, three presets; the synthetic install's one object with a voice sound and one weapon with a fire sound have links
    // the FX documents are filled (WP-A): their counts are the data's own and are pinned by the FX importer tests
    for (const k of SKIN_DOC_TOTAL_KEYS) { if (k.startsWith('fx')) expect(totals[k], k).toBeGreaterThanOrEqual(0); else expect(totals[k], k).toBe(stubCounts[k] ?? 0); }
    expect(result.report.totals.lodPresets).toBe(3);
  });

  it('Look P0: without the rules option the look documents are not written (they bind to ruleset ids)', async () => {
    const data = await open('stock');
    const writer = new MemoryPackWriter();
    await importPacks(data, { writer, profile: 'stock' });
    expect([...writer.files.keys()].filter((k) => SKIN_DOC_FILES.includes(k))).toEqual([]);
  });

  it('GEN-A-M2-8: the installed profile loads the mod object into the ruleset too; the stock profile ignores it', async () => {
    const stock = await runRules('stock');
    const installed = await runRules('installed');
    const objects = (r: typeof stock): string[] => (json(r.files, 'zh-rules/rules/objects.json') as { entries: { id: string }[] }).entries.map((e) => e.id);
    expect(objects(stock)).not.toContain('zh.ModUnit');
    expect(objects(installed)).toContain('zh.ModUnit');
  });

  it('GEN-A-M2-9: an output the validator rejects stops the import with the file named', async () => {
    const opts = await rulesOptions('stock');
    const picky: RulesValidators = { ...passthrough(), rulesFile: (v) => ({ ok: false, errors: [{ path: '$.kind', message: `bad ${(v as { kind: string }).kind}` }] }) };
    const data = await open('stock');
    await expect(importPacks(data, { writer: new MemoryPackWriter(), profile: 'stock', rules: { ...opts, validators: picky } })).rejects.toThrow(/zh-rules\/rules\/objects\.json is invalid[\s\S]*bad objects/);
  });

  it('GEN-A-M2-10: the crate becomes an object, and the units file still lists only drawable objects', async () => {
    const { files } = await runRules('stock');
    const units = json(files, 'zh-rules/units.json') as UnitsFileV0;
    expect(units.units.map((u) => u.id)).toEqual(['zh.UvTank', 'zh.UvBare', 'zh.UvShared', 'zh.UvJeep']);
    const provenance = json(files, 'zh-rules/provenance.json') as { entries: { id: string; file: string; kind: string }[] };
    const crate = provenance.entries.find((e) => e.id === 'zh.SalvageCrate')!;
    expect([crate.kind, crate.file.replace(/\\/g, '/').toLowerCase()]).toEqual(['objects', 'data/ini/crate.ini']);
  });
});

// Once the real validators, mappers and module map are in place this runs the default path end to end
// (importPacks with `rules: {}`), which is what `threat-command import` does. Before that it is skipped.
const stubMapper = ((): boolean => {
  try {
    MAPPERS.science({} as never, {} as never);
    return false;
  } catch (e) {
    return /not implemented/.test((e as Error).message);
  }
})();
const stubValidator = ((): boolean => {
  try {
    validateRulesFile({});
    return false;
  } catch {
    return true;
  }
})();
const integrated = MODULE_MAP.length > 0 && !stubMapper && !stubValidator;

describe.skipIf(!integrated)('importPacks ruleset phase with the real mappers, module map and validators', () => {
  it('GEN-A-M2-11: the default rules path accounts for every property line of the synthetic install', async () => {
    const data = await open('stock');
    const writer = new MemoryPackWriter();
    const result = await importPacks(data, { writer, profile: 'stock', rules: {} });
    expect(result.rules?.report.totals.propertiesUnaccounted).toBe(0);
    expect(result.rules?.report.totals.moduleTypesWithoutRow).toBe(0);
    expect(result.rules?.gateFailed).toBe(false);
    expect(writer.files.has('rules-report.json')).toBe(true);
  });

  it('GEN-A-M2-12: an object gets its faction and general from the PlayerTemplate of its Side, not "unknown"', async () => {
    const data = await open('stock');
    const writer = new MemoryPackWriter();
    await importPacks(data, { writer, profile: 'stock', rules: {} });
    const objects = json(writer.files, 'zh-rules/rules/objects.json') as { entries: { id: string; faction: string; general: string | null }[] };
    const tank = objects.entries.find((e) => e.id === 'zh.UvTank')!;
    expect(tank.faction).toBe('usa');
    expect(tank.general).toBe('zh.FactionAmerica');
    // the object's Side is read by the object mapper before the factions are built only if factions map first
    expect(objects.entries.find((e) => e.id === 'zh.SalvageCrate')!.faction).not.toBe('unknown');
  });

  it('GEN-A-M2-13: the real cursor and the real object mapper agree: draws go to the skin, ArmorSet leftovers to the skin file, and the entry holds neither', async () => {
    const data = await open('stock');
    const writer = new MemoryPackWriter();
    await importPacks(data, { writer, profile: 'stock', rules: {} });
    const skin = json(writer.files, 'zh-skin/unmapped.json') as { entries: { kind: string; id: string; entries: unknown[] }[] };
    const tank = skin.entries.find((e) => e.kind === 'objects' && e.id === 'zh.UvTank')!;
    const text = JSON.stringify(tank.entries);
    expect(text).toContain('W3DModelDraw ModuleTag_01');
    expect(text).not.toContain('DamageFX TankDamageFX'); // consumed by the FX importer (WP-A), so it no longer lingers in the leftovers
    const objects = json(writer.files, 'zh-rules/rules/objects.json') as { entries: { id: string }[] };
    const entryText = JSON.stringify(objects.entries.find((e) => e.id === 'zh.UvTank'));
    expect(entryText).not.toContain('W3DModelDraw');
  });
});
