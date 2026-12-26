#!/usr/bin/env -S npx tsx
// `threat-command import`: converts a Zero Hour install into the zh-rules and zh-skin packs plus import-report.json.
//
//   threat-command import --data <zhDir> [--base <dir>] --out <packsDir> [--profile stock|installed]
//              [--archives <a.big,b.big,base:W3D.big,...>] [--language English] [--only rules] [--quiet]
//
// `--only rules` writes just the ruleset (zh-rules/rules, provenance, zh-skin/unmapped.json, rules-report.json) in about a
// second, without converting any model or texture.
//
// `threat-command migrate-rules`: converts a gen.rules/0 pack to gen.rules/1 (see rules/migrate.ts).
//
//   threat-command migrate-rules --in <v0PacksDir> --out <v1PacksDir> [--data <zhDir> [--base <dir>] [--profile stock|installed]]
//
// Exit codes: 0 done and no model-bearing file failed and the rules gate held; 1 done but some model-bearing
// file failed or the rules gate failed; 2 usage or I/O error. The data directories are only ever read:
// `--out` must not resolve inside `--data` or `--base`.
//
// `threat-command inventory --look [--check <look-inventory.json>]`: the Look milestone's inventory (look-inventory.md and .json; names and counts only), and with --check a diff against the committed one.
// `threat-command inventory`: writes the behaviour-module inventory (behaviour-inventory.md and .json) for a Zero Hour install.
//
//   threat-command inventory --data <zhDir> [--base <dir>] --out <dir> [--profile stock|installed]
//                 [--archives <a.big,b.big,base:W3D.big,...>] [--language English] [--quiet]
//
// Exit codes: 0 every module type in the data has a MODULE_MAP row; 1 some do not (they are listed);
// 2 usage or I/O error.
import { createHash } from 'node:crypto';
import { mkdir, readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Vfs } from '@threat-command/formats';
import { RULES_SCHEMA, RULES_SCHEMA_V0, stableJson, validateProvenance, validateRulesFile, validateSkinUnmapped } from '@threat-command/packs';
import type { CrateEntryV2, GameDataEntryV2, ProvenanceFileV0, RulesFileV0, RulesFileV2, RulesFileV3, RulesFileV4, RulesFileV5, RulesKindV0, SkinUnmappedFileV0, SkirmishAiEntryV3 } from '@threat-command/packs';
import { RULES_KINDS_V2, RULES_KINDS_V3, RULES_KINDS_V4, RULES_KINDS_V5 } from '@threat-command/packs';
import type { DataDirectory, GameData, ImportProfile, OpenOptions } from './contracts';
import { fsDirectory, fsPackWriter, hashingPackWriter, zlibDeflate } from './node';
import { importPacks, loadSkirmishScripts } from './pipeline/importPacks';
import { IMPORTER_VERSION } from './pipeline/session';
import type { ModuleLookup, RulesSource } from './rules/contracts';
import { buildRuleset } from './rules/buildRuleset';
import { collectInventory } from './rules/inventory/collect';
import { collectLookInventory, diffLookInventory, renderLookInventory } from './skin/inventory/look';
import type { LookInventory } from './skin/inventory/look';
import { renderInventory } from './rules/inventory/render';
import { V0_KINDS, migrateProvenance, migrateRules } from './rules/migrate';
import { V1_KINDS, migrateRulesV1ToV2 } from './rules/migrateV2';
import { drawModels, modelsForConditions } from './rules/map/components/shared';
import { migrateRulesV2ToV3 } from './rules/migrateV3';
import { migrateRulesV3ToV4 } from './rules/migrateV4';
import { migrateRulesV4ToV5 } from './rules/migrateV5';
import { migrateRulesV5ToV6 } from './rules/migrateV6';
import type { MigrateV4Input } from './rules/migrateV4';
import type { MigrateV5Input } from './rules/migrateV5';
import type { MigrateV3Input } from './rules/migrateV3';
import type { MigrateV2Input, RulesFileV1Like } from './rules/migrateV2';
import { boneModelsByObject, loadBones } from './rules/bones';
import { byKindThenId } from './rules/provenance';
import { MODULE_MAP, moduleRow } from './rules/moduleMap';
import { rulesLoadOrder } from './rules/source/iniOrder';
import { loadRulesSource } from './rules/source/loadRulesSource';
import { findBaseDirectory, openGameData } from './source/openGameData';

export class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UsageError';
  }
}

export interface ImportArgs {
  data: string;
  base: string | null;
  out: string;
  profile: ImportProfile;
  archives: string[] | null;
  language: string | null;
  maps: "official" | "all" | "none";
  quiet: boolean;
  /** `rules`: write only the ruleset */
  only: 'rules' | null;
}

export const USAGE = `usage: threat-command import --data <zhDir> [--base <dir>] --out <packsDir> [--profile stock|installed]
                  [--archives <a.big,b.big,base:W3D.big,...>] [--language English] [--maps official|all|none] [--only rules] [--quiet]
       threat-command migrate-rules --in <v0PacksDir> --out <v1PacksDir> [--data <zhDir> [--base <dir>] [--profile stock|installed]]
       threat-command migrate-rules --to 2 --in <v1PacksDir> --out <v2PacksDir> [--data <zhDir> [--base <dir>] [--profile stock|installed]]
       threat-command migrate-rules --to 3 --in <v2PacksDir> --out <v3PacksDir> [--data <zhDir> [--base <dir>] [--profile stock|installed]]
       threat-command migrate-rules --to 4 --in <v3PacksDir> --out <v4PacksDir> [--data <zhDir> [--base <dir>] [--profile stock|installed]]
       threat-command migrate-rules --to 5 --in <v4PacksDir> --out <v5PacksDir> [--data <zhDir> [--base <dir>] [--profile stock|installed]]   (needs WP-D's GLA mappers, GLA milestone)
       threat-command migrate-rules --to 6 --in <v5PacksDir> --out <v6PacksDir>   (complete without the install: hooks and the AI plans' button ids come from the pack)
       threat-command inventory --look --data <zhDir> --out <dir> [--profile stock|installed] [--check <docs/plans/look-inventory.json>]
       threat-command inventory --data <zhDir> [--base <dir>] --out <dir> [--profile stock|installed]
                  [--archives <a.big,b.big,base:W3D.big,...>] [--language English] [--quiet]`;

export function parseImportArgs(argv: readonly string[]): ImportArgs {
  return parseCommonArgs(argv);
}

/** `threat-command inventory` takes the same options as `threat-command import`; `--out` is the directory the two files go in. */
export function parseInventoryArgs(argv: readonly string[]): ImportArgs {
  return parseCommonArgs(argv);
}

function parseCommonArgs(argv: readonly string[]): ImportArgs {
  const values = new Map<string, string>();
  const flags = new Set<string>();
  const valued = new Set(['data', 'base', 'out', 'profile', 'archives', 'language', 'maps', 'only']);
  const boolean = new Set(['quiet']);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] as string;
    if (!a.startsWith('--')) throw new UsageError(`unexpected argument "${a}"`);
    const name = a.slice(2);
    if (boolean.has(name)) {
      flags.add(name);
    } else if (valued.has(name)) {
      const v = argv[++i];
      if (v === undefined || v.startsWith('--')) throw new UsageError(`--${name} needs a value`);
      values.set(name, v);
    } else {
      throw new UsageError(`unknown option --${name}`);
    }
  }
  const data = values.get('data');
  const out = values.get('out');
  if (!data) throw new UsageError('--data is required');
  if (!out) throw new UsageError('--out is required');
  const profile = values.get('profile') ?? 'stock';
  if (profile !== 'stock' && profile !== 'installed') throw new UsageError(`--profile must be stock or installed, not "${profile}"`);
  const maps = values.get('maps') ?? 'official';
  if (maps !== 'official' && maps !== 'all' && maps !== 'none') throw new UsageError(`--maps must be official, all or none, not "${maps}"`);
  const archives = values.get('archives');
  const only = values.get('only');
  if (only !== undefined && only !== 'rules') throw new UsageError(`--only must be rules, not "${only}"`);
  return {
    data,
    base: values.get('base') ?? null,
    out,
    profile,
    archives: archives === undefined ? null : archives.split(',').map((s) => s.trim()).filter((s) => s !== ''),
    language: values.get('language') ?? null,
    maps,
    quiet: flags.has('quiet'),
    only: only === 'rules' ? 'rules' : null,
  };
}

/** realpath of the nearest existing ancestor plus the not-yet-existing rest, so a new output dir can be compared. */
async function resolveReal(path: string): Promise<string> {
  const abs = resolve(path);
  const rest: string[] = [];
  let cur = abs;
  for (;;) {
    try {
      return join(await realpath(cur), ...rest.reverse());
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
      const parent = dirname(cur);
      if (parent === cur) throw e;
      rest.push(basename(cur));
      cur = parent;
    }
  }
}

const isInside = (child: string, parent: string): boolean => child === parent || child.startsWith(parent.endsWith(sep) ? parent : parent + sep);

/** Throws a UsageError when `out` is, or is inside, any of the read-only data directories. */
export async function assertOutputOutsideData(out: string, dataDirs: readonly string[]): Promise<void> {
  const realOut = await resolveReal(out);
  for (const d of dataDirs) {
    const realData = await resolveReal(d);
    if (isInside(realOut, realData)) throw new UsageError(`--out (${realOut}) must not be inside the game data directory ${realData}`);
  }
}

/** Checks that every data directory exists and that `out` is not inside one. Throws UsageError. */
async function checkDirectories(args: ImportArgs): Promise<void> {
  const dataDirs = [args.data, ...(args.base ? [args.base] : [])];
  for (const d of dataDirs) {
    let s;
    try {
      s = await stat(d);
    } catch {
      throw new UsageError(`${d} does not exist`);
    }
    if (!s.isDirectory()) throw new UsageError(`${d} is not a directory`);
  }
  await assertOutputOutsideData(args.out, dataDirs);
}

/** Opens the install (and the base game, explicit or found) and hands it to `fn`; the directories are closed afterwards. */
async function withGameData<T>(args: ImportArgs, log: (line: string) => void, fn: (data: GameData) => Promise<T>): Promise<T> {
  const zh = fsDirectory(args.data);
  const explicitBase: DataDirectory | null = args.base ? fsDirectory(args.base) : null;
  const opened: { close(): Promise<void> }[] = [zh];
  if (explicitBase) opened.push(explicitBase as unknown as { close(): Promise<void> });
  try {
    const base = explicitBase ?? (await findBaseDirectory(zh));
    if (!base && !args.quiet) log('warning: no Generals base directory found (no subfolder with W3D.big); base models will be missing');
    const openOpts: OpenOptions = { profile: args.profile, ...(args.language ? { language: args.language } : {}), ...(args.archives ? { explicitArchives: args.archives } : {}) };
    const data = await openGameData(zh, base, openOpts);
    if (!args.quiet) log(`plan: ${data.plan.archives.length} archives (${data.plan.excluded.length} excluded), ${data.vfs.list('').length} files`);
    return await fn(data);
  } finally {
    await Promise.all(opened.map((d) => d.close()));
  }
}

/** Exit code of `threat-command import`: 0 only when every model-bearing file converted and the rules gate held. */
export function importExitCode(modelFailed: number | undefined, rulesGateFailed: boolean, mapParseFailures = 0): number {
  return modelFailed === 0 && !rulesGateFailed && mapParseFailures === 0 ? 0 : 1;
}

export async function runImport(args: ImportArgs, log: (line: string) => void = (l) => process.stderr.write(l + '\n')): Promise<number> {
  await checkDirectories(args);
  const started = Date.now();
  return withGameData(args, log, async (data) => {
    const writer = hashingPackWriter(fsPackWriter(args.out));
    let lastPhase = '';
    let lastPct = -1;
    const { report, rules, maps } = await importPacks(data, {
      writer,
      rules: {},
      ...(args.only ? { only: args.only } : {}),
      ...(args.maps === 'none' ? {} : { maps: { scope: args.maps } }),
      profile: args.archives ? 'explicit' : args.profile,
      deflate: zlibDeflate,
      progress: (phase, done, total) => {
        if (args.quiet) return;
        const pct = total === 0 ? 100 : Math.floor((done * 100) / total / 10) * 10;
        if (phase !== lastPhase || pct !== lastPct) {
          lastPhase = phase;
          lastPct = pct;
          log(`${phase}: ${done}/${total}`);
        }
      },
    });

    const seconds = ((Date.now() - started) / 1000).toFixed(1);
    const t = report.totals;
    if (!args.quiet) {
      const worst = report.files
        .filter((f) => f.status === 'failed' || f.status === 'partial')
        .map((f) => ({ f, errors: f.diagnostics.filter((d) => d.severity === 'error').length, warnings: f.diagnostics.filter((d) => d.severity === 'warning').length }))
        .sort((a, b) => (a.f.status === b.f.status ? 0 : a.f.status === 'failed' ? -1 : 1) || b.errors - a.errors || b.warnings - a.warnings || (a.f.path < b.f.path ? -1 : 1))
        .slice(0, 20);
      log(`worst files (${worst.length} shown):`);
      for (const { f, errors, warnings } of worst) {
        const first = f.diagnostics.find((d) => d.severity === 'error') ?? f.diagnostics.find((d) => d.severity === 'warning');
        log(`  ${f.status.padEnd(7)} ${f.kind.padEnd(9)} ${f.path}  (${errors} errors, ${warnings} warnings${first ? `; ${first.code}` : ''})`);
      }
    }
    const totals = Object.entries(t).sort(([a], [b]) => (a < b ? -1 : 1));
    log('totals:');
    for (const [k, v] of totals) log(`  ${k}: ${v}`);
    log(`files written: ${writer.fileCount()}`);
    log(`tree hash: ${writer.treeHash()}`);
    log(`output: ${resolve(args.out)}`);
    log(`wall time: ${seconds} s`);
    if (rules && args.only === 'rules') {
      for (const [k, v] of Object.entries(rules.report.totals).sort(([a], [b]) => (a < b ? -1 : 1))) log(`  ${k}: ${v}`);
      if (rules.gateFailed) log('rules gate FAILED: see rules-report.json (unaccounted lines, unresolved references, module types without a row, unknown keys, error diagnostics)');
      return rules.gateFailed ? 1 : 0;
    }
    if (rules) {
      log('rules totals:');
      for (const [k, v] of Object.entries(rules.report.totals).sort(([a], [b]) => (a < b ? -1 : 1))) log(`  ${k}: ${v}`);
      if (rules.gateFailed) log('rules gate FAILED: see rules-report.json (unaccounted lines, unresolved references, module types without a row, unknown keys, error diagnostics)');
    }
    if (maps && maps.parseFailures > 0) log(`${maps.parseFailures} maps failed to parse: see import-report.json`);
    return importExitCode(t.modelFailed, rules?.gateFailed ?? false, maps?.parseFailures ?? 0);
  });
}

/** First 16 hex of SHA-256 over every rules INI file the importer loads, key then bytes, in game load order. */
export async function dataFingerprint(vfs: Vfs): Promise<string> {
  const hash = createHash('sha256');
  for (const key of rulesLoadOrder(vfs)) {
    hash.update(`${key}\0`);
    hash.update(await vfs.read(key));
  }
  return hash.digest('hex').slice(0, 16);
}

/** `threat-command inventory --look`: writes look-inventory.md and .json into `--out`; with `check` (a committed look-inventory.json) it lists every item whose count moved and exits 1 when any did. */
export async function runLookInventory(args: ImportArgs, check: string | null, log: (line: string) => void = (l) => process.stderr.write(l + '\n')): Promise<number> {
  await checkDirectories(args);
  return withGameData(args, log, async (data) => {
    const inv = await collectLookInventory(data, { generator: `gen ${IMPORTER_VERSION}`, profile: args.archives ? 'explicit' : args.profile });
    const { markdown, json } = renderLookInventory(inv);
    await mkdir(args.out, { recursive: true });
    await writeFile(join(args.out, 'look-inventory.md'), markdown);
    await writeFile(join(args.out, 'look-inventory.json'), json);
    log(`look inventory: ${inv.items.length} items; ${Object.entries(inv.headline).map(([k, v]) => `${k} ${v}`).join(', ')}`);
    log(`output: ${resolve(args.out)}`);
    if (check === null) return 0;
    const committed = JSON.parse(await readFile(check, 'utf8')) as LookInventory;
    const diffs = diffLookInventory(committed, inv);
    if (diffs.length === 0) { log(`look inventory matches ${check}`); return 0; }
    log(`look inventory differs from ${check}:`);
    for (const d of diffs) log(`  ${d}`);
    return 1;
  });
}

/** Replaceable for tests: the loader is WP-A's, and a synthetic RulesSource stands in for it. */
export interface InventoryDeps { loadRulesSource?: (vfs: Vfs, modules: ModuleLookup) => Promise<RulesSource> }

export async function runInventory(args: ImportArgs, log: (line: string) => void = (l) => process.stderr.write(l + '\n'), deps: InventoryDeps = {}): Promise<number> {
  await checkDirectories(args);
  return withGameData(args, log, async (data) => {
    const source = await (deps.loadRulesSource ?? loadRulesSource)(data.vfs, moduleRow);
    const errors = source.diagnostics.filter((d) => d.severity === 'error').length;
    if (errors > 0) log(`warning: ${errors} error diagnostics while loading the rules`);
    const inv = collectInventory(source, moduleRow, await dataFingerprint(data.vfs), { generator: `gen ${IMPORTER_VERSION}`, profile: args.archives ? 'explicit' : args.profile });
    const { markdown, json } = renderInventory(inv, MODULE_MAP);
    await mkdir(args.out, { recursive: true });
    await writeFile(join(args.out, 'behaviour-inventory.md'), markdown);
    await writeFile(join(args.out, 'behaviour-inventory.json'), json);
    log(`module types used: ${inv.rows.length}, declarations: ${inv.totals.moduleDeclarations}, objects: ${inv.totals.objects}`);
    log(`fingerprint: ${inv.fingerprint}`);
    log(`output: ${resolve(args.out)}`);
    if (inv.missingRows.length > 0) {
      log(`${inv.missingRows.length} module types have no MODULE_MAP row:`);
      for (const z of inv.missingRows) log(`  ${z}`);
      return 1;
    }
    return 0;
  });
}

export interface MigrateArgs {
  in: string;
  out: string;
  data: string | null;
  base: string | null;
  profile: ImportProfile;
  language: string | null;
  /** Target schema: 1 (the default, from a gen.rules/0 pack), 2 (from a gen.rules/1 pack), 3 (from a gen.rules/2 pack) or 4 (from a gen.rules/3 pack). */
  to: 1 | 2 | 3 | 4 | 5 | 6;
}

export function parseMigrateArgs(argv: readonly string[]): MigrateArgs {
  const values = new Map<string, string>();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] as string;
    if (!a.startsWith('--')) throw new UsageError(`unexpected argument "${a}"`);
    const name = a.slice(2);
    if (!['in', 'out', 'data', 'base', 'profile', 'language', 'to'].includes(name)) throw new UsageError(`unknown option --${name}`);
    const v = argv[++i];
    if (v === undefined || v.startsWith('--')) throw new UsageError(`--${name} needs a value`);
    values.set(name, v);
  }
  const input = values.get('in');
  const out = values.get('out');
  if (!input) throw new UsageError('--in is required');
  if (!out) throw new UsageError('--out is required');
  const profile = values.get('profile') ?? 'stock';
  if (profile !== 'stock' && profile !== 'installed') throw new UsageError(`--profile must be stock or installed, not "${profile}"`);
  const to = values.get('to') ?? '1';
  if (to !== '1' && to !== '2' && to !== '3' && to !== '4' && to !== '5' && to !== '6') throw new UsageError(`--to must be 1, 2, 3, 4, 5 or 6, not "${to}"`);
  return { in: input, out, data: values.get('data') ?? null, base: values.get('base') ?? null, profile, language: values.get('language') ?? null, to: to === '6' ? 6 : to === '5' ? 5 : to === '4' ? 4 : to === '3' ? 3 : to === '2' ? 2 : 1 };
}

async function readJson(path: string): Promise<unknown> {
  return JSON.parse(await readFile(path, 'utf8')) as unknown;
}

/**
 * `threat-command migrate-rules`: reads a gen.rules/0 pack, writes the gen.rules/1 ruleset files (rules/*.json, provenance.json,
 * zh-skin/unmapped.json). `gameData` was never in a v0 pack, so it is imported from the install when `--data` is given
 * and written as an empty file otherwise. Other pack files (units, models, textures) are not touched or copied.
 */
export async function runMigrate(args: MigrateArgs, log: (line: string) => void = (l) => process.stderr.write(l + '\n')): Promise<number> {
  if (resolve(args.in) === resolve(args.out)) throw new UsageError('--out must differ from --in');
  if (args.to === 6) return await runMigrateV6(args, log);
  if (args.to === 5) return await runMigrateV5(args, log);
  if (args.to === 4) return await runMigrateV4(args, log);
  if (args.to === 3) return await runMigrateV3(args, log);
  if (args.to === 2) return await runMigrateV2(args, log);
  const rules = new Map<RulesKindV0, RulesFileV0>();
  for (const kind of V0_KINDS) {
    const file = (await readJson(join(args.in, 'zh-rules', 'rules', `${kind}.json`))) as { schema: string };
    if (file.schema !== RULES_SCHEMA_V0) throw new UsageError(`${kind}.json is ${file.schema}, not ${RULES_SCHEMA_V0}`);
    rules.set(kind, file as unknown as RulesFileV0);
  }
  const migrated = migrateRules({ rules });
  const provenanceV0 = (await readJson(join(args.in, 'zh-rules', 'provenance.json'))) as ProvenanceFileV0;
  let gameData: RulesFileV0 = { schema: 'gen.rules/1', kind: 'gameData', entries: [] };
  let provenance = provenanceV0;
  if (args.data) {
    const dataArgs: ImportArgs = { data: args.data, base: args.base, out: args.out, profile: args.profile, archives: null, language: args.language, maps: 'none', quiet: true, only: null };
    await withGameData(dataArgs, log, async (data) => {
      const source = await loadRulesSource(data.vfs, moduleRow);
      const fresh = buildRuleset(source, { text: null, modules: moduleRow, generator: { name: 'migrate', version: '0' }, schema: 1 });
      gameData = fresh.files.get('gameData') as RulesFileV0;
      provenance = migrateProvenance(provenanceV0, fresh.provenance.entries.filter((e) => e.kind === 'gameData'));
    });
  } else {
    log('warning: no --data given: rules/gameData.json is written empty (a v0 pack never held GameData or AIData)');
  }
  migrated.files.set('gameData', gameData);
  for (const d of migrated.diagnostics) if (d.severity !== 'info') log(`${d.severity}: ${d.message}`);

  await assertOutputOutsideData(args.out, args.data ? [args.data, ...(args.base ? [args.base] : [])] : []);
  const encoder = new TextEncoder();
  const writer = fsPackWriter(args.out);
  let count = 0;
  for (const [kind, file] of migrated.files) {
    const r = validateRulesFile(file);
    if (!r.ok) throw new Error(`rules/${kind}.json is invalid after migration: ${r.errors.slice(0, 5).map((e) => `${e.path} ${e.message}`).join('; ')}`);
    await writer.write(`zh-rules/rules/${kind}.json`, encoder.encode(stableJson(file)));
    count++;
  }
  const prov = validateProvenance(provenance);
  if (!prov.ok) throw new Error(`provenance.json is invalid after migration: ${prov.errors.slice(0, 5).map((e) => `${e.path} ${e.message}`).join('; ')}`);
  await writer.write('zh-rules/provenance.json', encoder.encode(stableJson(provenance)));
  await writer.write('zh-skin/unmapped.json', new Uint8Array(await readFile(join(args.in, 'zh-skin', 'unmapped.json'))));
  log(`migrated ${count} rules files (+ provenance, skin leftovers) to ${resolve(args.out)}`);
  return 0;
}

/**
 * `threat-command migrate-rules --to 2`: reads a gen.rules/1 pack, writes the gen.rules/2 ruleset files (decision M5-D8): rules/*.json
 * (the `crates` kind included), provenance.json and zh-skin/unmapped.json. With `--data` the ranks, the crate data and the
 * model bones come from the install and the result equals a fresh `threat-command import` byte for byte; without it ranks are empty,
 * `crates` is an empty file and dock and container geometry is null, each with a warning.
 */
export async function runMigrateV2(args: MigrateArgs, log: (line: string) => void = (l) => process.stderr.write(l + '\n')): Promise<number> {
  const rules = new Map<string, RulesFileV1Like>();
  for (const kind of V1_KINDS) {
    const file = (await readJson(join(args.in, 'zh-rules', 'rules', `${kind}.json`))) as { schema: string };
    if (file.schema !== RULES_SCHEMA) throw new UsageError(`${kind}.json is ${file.schema}, not ${RULES_SCHEMA}`);
    rules.set(kind, file as unknown as RulesFileV1Like);
  }
  const provenanceV1 = (await readJson(join(args.in, 'zh-rules', 'provenance.json'))) as ProvenanceFileV0;
  const skinV1 = (await readJson(join(args.in, 'zh-skin', 'unmapped.json'))) as SkinUnmappedFileV0;
  let input: MigrateV2Input = { rules, withGeometry: false };
  let installProvenance: ProvenanceFileV0['entries'] = [];
  let installSkin: SkinUnmappedFileV0['entries'] = [];
  if (args.data) {
    const dataArgs: ImportArgs = { data: args.data, base: args.base, out: args.out, profile: args.profile, archives: null, language: args.language, maps: 'none', quiet: true, only: null };
    await withGameData(dataArgs, log, async (data) => {
      const source = await loadRulesSource(data.vfs, moduleRow);
      const models = boneModelsByObject(source, moduleRow);
      const bones = await loadBones(data.vfs, data.language, [...models.values()].flat());
      const fresh = buildRuleset(source, { text: null, modules: moduleRow, generator: { name: 'migrate', version: '0' }, bones, schema: 2 });
      const gameData = (fresh.files.get('gameData') as RulesFileV2).entries[0] as GameDataEntryV2;
      input = {
        rules,
        withGeometry: true,
        geometry: { bones, modelsOf: (id) => models.get(id.replace(/^zh\./, '')) ?? [] },
        fromInstall: { crates: (fresh.files.get('crates') as RulesFileV2).entries as CrateEntryV2[], ranks: gameData.ranks },
      };
      installProvenance = fresh.provenance.entries.filter((e) => e.kind === 'crates');
      installSkin = fresh.skinUnmapped.entries.filter((e) => e.kind === 'crates' || e.kind === 'gameData');
    });
  }
  const migrated = migrateRulesV1ToV2(input);
  for (const d of migrated.diagnostics) log(`${d.severity}: ${d.message}`);

  // skin leftovers: the v1 ones, with the install's gameData and crates entries (ranks' labels) and the creation lists' debris
  const replaced = new Set(installSkin.map((e) => `${e.kind}\u0000${e.id}`));
  const skinEntries = [...skinV1.entries.filter((e) => !replaced.has(`${e.kind}\u0000${e.id}`)), ...installSkin, ...migrated.skin].sort(byKindThenId);
  const skin: SkinUnmappedFileV0 = { schema: 'gen.skin-unmapped/0', entries: skinEntries };
  const provenance: ProvenanceFileV0 = { schema: provenanceV1.schema, entries: [...provenanceV1.entries, ...installProvenance].sort(byKindThenId) };

  await assertOutputOutsideData(args.out, args.data ? [args.data, ...(args.base ? [args.base] : [])] : []);
  const encoder = new TextEncoder();
  const writer = fsPackWriter(args.out);
  let count = 0;
  for (const [kind, file] of migrated.files) {
    const r = validateRulesFile(file);
    if (!r.ok) throw new Error(`rules/${kind}.json is invalid after migration: ${r.errors.slice(0, 5).map((e) => `${e.path} ${e.message}`).join('; ')}`);
    await writer.write(`zh-rules/rules/${kind}.json`, encoder.encode(stableJson(file)));
    count++;
  }
  for (const [name, doc, check] of [
    ['zh-rules/provenance.json', provenance, validateProvenance], ['zh-skin/unmapped.json', skin, validateSkinUnmapped],
  ] as const) {
    const r = check(doc);
    if (!r.ok) throw new Error(`${name} is invalid after migration: ${r.errors.slice(0, 5).map((e) => `${e.path} ${e.message}`).join('; ')}`);
    await writer.write(name, encoder.encode(stableJson(doc)));
  }
  log(`migrated ${count} rules files (+ provenance, skin leftovers) to ${resolve(args.out)}`);
  return 0;
}

/**
 * `threat-command migrate-rules --to 3`: reads a gen.rules/2 pack, writes the gen.rules/3 ruleset files (decision M6-D3): rules/*.json (`skirmishAi` included),
 * provenance.json and zh-skin/unmapped.json. With `--data` the skirmish AI comes from the install's `SkirmishScripts.scb` and the airfields' parking
 * geometry from the model bones, and the result equals a fresh `threat-command import` byte for byte; without it `skirmishAi.json` is empty and the geometry absent.
 */
export async function runMigrateV3(args: MigrateArgs, log: (line: string) => void = (l) => process.stderr.write(l + '\n')): Promise<number> {
  const rules = new Map<string, RulesFileV2>();
  for (const kind of RULES_KINDS_V2) {
    const file = (await readJson(join(args.in, 'zh-rules', 'rules', `${kind}.json`))) as { schema: string };
    if (file.schema !== 'gen.rules/2') throw new UsageError(`${kind}.json is ${file.schema}, not gen.rules/2`);
    rules.set(kind, file as unknown as RulesFileV2);
  }
  const provenanceV2 = (await readJson(join(args.in, 'zh-rules', 'provenance.json'))) as ProvenanceFileV0;
  let input: MigrateV3Input = { rules };
  let installProvenance: ProvenanceFileV0['entries'] = [];
  if (args.data) {
    const dataArgs: ImportArgs = { data: args.data, base: args.base, out: args.out, profile: args.profile, archives: null, language: args.language, maps: 'none', quiet: true, only: null };
    await withGameData(dataArgs, log, async (data) => {
      const source = await loadRulesSource(data.vfs, moduleRow);
      const models = boneModelsByObject(source, moduleRow);
      const bones = await loadBones(data.vfs, data.language, [...models.values()].flat());
      const scripts = await loadSkirmishScripts(data);
      const fresh = buildRuleset(source, { text: null, modules: moduleRow, generator: { name: 'migrate', version: '0' }, bones, scripts, schema: 3 });
      input = {
        rules,
        geometry: { bones, modelsOf: (id) => models.get(id.replace(/^zh\./, '')) ?? [] },
        fromInstall: { skirmishAi: (fresh.files.get('skirmishAi')?.entries ?? []) as SkirmishAiEntryV3[] },
      };
      installProvenance = fresh.provenance.entries.filter((e) => e.kind === 'skirmishAi');
    });
  }
  const migrated = migrateRulesV2ToV3(input);
  for (const d of migrated.diagnostics) log(`${d.severity}: ${d.message}`);

  const provenance: ProvenanceFileV0 = { schema: provenanceV2.schema, entries: [...provenanceV2.entries, ...installProvenance].sort(byKindThenId) };
  await assertOutputOutsideData(args.out, args.data ? [args.data, ...(args.base ? [args.base] : [])] : []);
  const encoder = new TextEncoder();
  const writer = fsPackWriter(args.out);
  let count = 0;
  for (const [kind, file] of migrated.files) {
    const r = validateRulesFile(file);
    if (!r.ok) throw new Error(`rules/${kind}.json is invalid after migration: ${r.errors.slice(0, 5).map((e) => `${e.path} ${e.message}`).join('; ')}`);
    await writer.write(`zh-rules/rules/${kind}.json`, encoder.encode(stableJson(file)));
    count++;
  }
  const prov = validateProvenance(provenance);
  if (!prov.ok) throw new Error(`provenance.json is invalid after migration: ${prov.errors.slice(0, 5).map((e) => `${e.path} ${e.message}`).join('; ')}`);
  await writer.write('zh-rules/provenance.json', encoder.encode(stableJson(provenance)));
  // the skin leftovers do not change at schema 3 (no mapper moves a line to the skin)
  await writer.write('zh-skin/unmapped.json', new Uint8Array(await readFile(join(args.in, 'zh-skin', 'unmapped.json'))));
  log(`migrated ${count} rules files (+ provenance, skin leftovers) to ${resolve(args.out)}`);
  return 0;
}

/**
 * `threat-command migrate-rules --to 4`: reads a gen.rules/3 pack, writes the gen.rules/4 ruleset files (decision M6b-D2): rules/*.json, provenance.json and the skin
 * leftovers (the special powers' radius and the creation lists' decals move in or out of them). With `--data` the garrisons' fire points come from the model
 * bones and the result equals a fresh `threat-command import` byte for byte; without it a garrison has no fire points, with a warning.
 */
export async function runMigrateV4(args: MigrateArgs, log: (line: string) => void = (l) => process.stderr.write(l + '\n')): Promise<number> {
  const rules = new Map<string, RulesFileV3>();
  for (const kind of RULES_KINDS_V3) {
    const file = (await readJson(join(args.in, 'zh-rules', 'rules', `${kind}.json`))) as { schema: string };
    if (file.schema !== 'gen.rules/3') throw new UsageError(`${kind}.json is ${file.schema}, not gen.rules/3`);
    rules.set(kind, file as unknown as RulesFileV3);
  }
  const provenanceV3 = (await readJson(join(args.in, 'zh-rules', 'provenance.json'))) as ProvenanceFileV0;
  const skinV3 = (await readJson(join(args.in, 'zh-skin', 'unmapped.json'))) as SkinUnmappedFileV0;
  let input: MigrateV4Input = { rules, skin: skinV3 };
  if (args.data) {
    const dataArgs: ImportArgs = { data: args.data, base: args.base, out: args.out, profile: args.profile, archives: null, language: args.language, maps: 'none', quiet: true, only: null };
    await withGameData(dataArgs, log, async (data) => {
      const source = await loadRulesSource(data.vfs, moduleRow);
      const models = boneModelsByObject(source, moduleRow);
      const bones = await loadBones(data.vfs, data.language, [...models.values()].flat());
      const entries = new Map(source.entries.filter((e) => e.kind === 'object').map((e) => [e.name, e]));
      input = {
        rules,
        skin: skinV3,
        geometry: {
          bones,
          modelsOf: (id) => drawModels(entries.get(id.replace(/^zh\./, ''))!),
          stateModelsOf: (id, conditions) => modelsForConditions(entries.get(id.replace(/^zh\./, ''))!, conditions),
        },
      };
    });
  }
  const migrated = migrateRulesV3ToV4(input);
  for (const d of migrated.diagnostics) log(`${d.severity}: ${d.message}`);

  await assertOutputOutsideData(args.out, args.data ? [args.data, ...(args.base ? [args.base] : [])] : []);
  const encoder = new TextEncoder();
  const writer = fsPackWriter(args.out);
  let count = 0;
  for (const [kind, file] of migrated.files) {
    const r = validateRulesFile(file);
    if (!r.ok) throw new Error(`rules/${kind}.json is invalid after migration: ${r.errors.slice(0, 5).map((e) => `${e.path} ${e.message}`).join('; ')}`);
    await writer.write(`zh-rules/rules/${kind}.json`, encoder.encode(stableJson(file)));
    count++;
  }
  const prov = validateProvenance(provenanceV3);
  if (!prov.ok) throw new Error(`provenance.json is invalid after migration: ${prov.errors.slice(0, 5).map((e) => `${e.path} ${e.message}`).join('; ')}`);
  await writer.write('zh-rules/provenance.json', encoder.encode(stableJson(provenanceV3)));
  const skin = validateSkinUnmapped(migrated.skin);
  if (!skin.ok) throw new Error(`zh-skin/unmapped.json is invalid after migration: ${skin.errors.slice(0, 5).map((e) => `${e.path} ${e.message}`).join('; ')}`);
  await writer.write('zh-skin/unmapped.json', encoder.encode(stableJson(migrated.skin)));
  log(`migrated ${count} rules files (+ provenance, skin leftovers) to ${resolve(args.out)}`);
  return 0;
}

/**
 * `threat-command migrate-rules --to 5` (GLA milestone, decision G-D1): reads a gen.rules/4 pack, writes gen.rules/5 (rules/*.json; provenance.json and the skin leftovers do not change). With
 * `--data` the spawn-point exits get their `SpawnPoint*` bones from the models and the skirmish AI is recompiled from the install's scripts (a v4 pack dropped the nine GLA script
 * kinds), and the result equals a fresh `threat-command import` byte for byte; without it both are as in the v4 pack, with a warning.
 */
export async function runMigrateV5(args: MigrateArgs, log: (line: string) => void = (l) => process.stderr.write(l + '\n')): Promise<number> {
  const rules = new Map<string, RulesFileV4>();
  for (const kind of RULES_KINDS_V4) {
    const file = (await readJson(join(args.in, 'zh-rules', 'rules', `${kind}.json`))) as { schema: string };
    if (file.schema !== 'gen.rules/4') throw new UsageError(`${kind}.json is ${file.schema}, not gen.rules/4`);
    rules.set(kind, file as unknown as RulesFileV4);
  }
  let input: MigrateV5Input = { rules };
  if (args.data) {
    const dataArgs: ImportArgs = { data: args.data, base: args.base, out: args.out, profile: args.profile, archives: null, language: args.language, maps: 'none', quiet: true, only: null };
    await withGameData(dataArgs, log, async (data) => {
      const source = await loadRulesSource(data.vfs, moduleRow);
      const models = boneModelsByObject(source, moduleRow);
      const bones = await loadBones(data.vfs, data.language, [...models.values()].flat());
      const entries = new Map(source.entries.filter((e) => e.kind === 'object').map((e) => [e.name, e]));
      const scripts = await loadSkirmishScripts(data);
      // the AI file of a fresh compile at schema 5: the only thing a v4 pack cannot give back
      const fresh = buildRuleset(source, { text: null, modules: moduleRow, generator: { name: 'migrate', version: '0' }, bones, scripts, schema: 5 });
      const skirmishAi = fresh.files.get('skirmishAi') as unknown as RulesFileV5 | undefined;
      input = {
        rules,
        geometry: { bones, modelsOf: (id) => drawModels(entries.get(id.replace(/^zh\./, ''))!) },
        ...(skirmishAi ? { skirmishAi } : {}),
      };
    });
  }
  const migrated = migrateRulesV4ToV5(input);
  for (const d of migrated.diagnostics) log(`${d.severity}: ${d.message}`);
  if (migrated.pendingComponents > 0) throw new UsageError(`migrate-rules --to 5: ${migrated.pendingComponents} GLA components still have an empty config`);
  await assertOutputOutsideData(args.out, args.data ? [args.data, ...(args.base ? [args.base] : [])] : []);
  const encoder = new TextEncoder();
  const writer = fsPackWriter(args.out);
  let count = 0;
  for (const [kind, file] of migrated.files) {
    const r = validateRulesFile(file);
    if (!r.ok) throw new Error(`rules/${kind}.json is invalid after migration: ${r.errors.slice(0, 5).map((e) => `${e.path} ${e.message}`).join('; ')}`);
    await writer.write(`zh-rules/rules/${kind}.json`, encoder.encode(stableJson(file)));
    count++;
  }
  await writer.write('zh-rules/provenance.json', new Uint8Array(await readFile(join(args.in, 'zh-rules', 'provenance.json'))));
  await writer.write('zh-skin/unmapped.json', new Uint8Array(await readFile(join(args.in, 'zh-skin', 'unmapped.json'))));
  log(`migrated ${count} rules files (+ provenance, skin leftovers) to ${resolve(args.out)}`);
  return 0;
}

/**
 * `threat-command migrate-rules --to 6` (two-paths TP3, docs/formats/ruleset-v6.md): reads a gen.rules/5 pack, writes gen.rules/6 (rules/*.json; provenance.json and the skin leftovers do
 * not change). Needs no install: the hooks and the AI plans' command-button ids are derived from the pack, and the result equals a fresh `threat-command import` byte for byte.
 */
export async function runMigrateV6(args: MigrateArgs, log: (line: string) => void = (l) => process.stderr.write(l + '\n')): Promise<number> {
  const rules = new Map<string, RulesFileV5>();
  for (const kind of RULES_KINDS_V5) {
    const file = (await readJson(join(args.in, 'zh-rules', 'rules', `${kind}.json`))) as { schema: string };
    if (file.schema !== 'gen.rules/5') throw new UsageError(`${kind}.json is ${file.schema}, not gen.rules/5`);
    rules.set(kind, file as unknown as RulesFileV5);
  }
  const migrated = migrateRulesV5ToV6(rules);
  for (const d of migrated.diagnostics) log(`${d.severity}: ${d.message}`);
  await assertOutputOutsideData(args.out, args.data ? [args.data, ...(args.base ? [args.base] : [])] : []);
  const encoder = new TextEncoder();
  const writer = fsPackWriter(args.out);
  let count = 0;
  for (const [kind, file] of migrated.files) {
    const r = validateRulesFile(file);
    if (!r.ok) throw new Error(`rules/${kind}.json is invalid after migration: ${r.errors.slice(0, 5).map((e) => `${e.path} ${e.message}`).join('; ')}`);
    await writer.write(`zh-rules/rules/${kind}.json`, encoder.encode(stableJson(file)));
    count++;
  }
  await writer.write('zh-rules/provenance.json', new Uint8Array(await readFile(join(args.in, 'zh-rules', 'provenance.json'))));
  await writer.write('zh-skin/unmapped.json', new Uint8Array(await readFile(join(args.in, 'zh-skin', 'unmapped.json'))));
  log(`migrated ${count} rules files (+ provenance, skin leftovers) to ${resolve(args.out)}; ${migrated.buttonsResolved} command-button arguments resolved`);
  return 0;
}

export async function main(argv: readonly string[]): Promise<number> {
  const [command, ...rest] = argv;
  try {
    if (command === undefined || command === '--help' || command === '-h') {
      process.stderr.write(USAGE + '\n');
      return command === undefined ? 2 : 0;
    }
    if (command === 'inventory' && rest.includes('--look')) {
      const check = rest.includes('--check') ? (rest[rest.indexOf('--check') + 1] ?? null) : null;
      if (rest.includes('--check') && (check === null || check.startsWith('--'))) throw new UsageError('--check needs a file');
      const plain = rest.filter((a, i) => a !== '--look' && a !== '--check' && !(i > 0 && rest[i - 1] === '--check'));
      return await runLookInventory(parseInventoryArgs(plain), check);
    }
    if (command === 'inventory') return await runInventory(parseInventoryArgs(rest));
    if (command === 'migrate-rules') return await runMigrate(parseMigrateArgs(rest));
    if (command !== 'import') throw new UsageError(`unknown command "${command}"`);
    return await runImport(parseImportArgs(rest));
  } catch (e) {
    if (e instanceof UsageError) {
      process.stderr.write(`gen: ${e.message}\n${USAGE}\n`);
    } else {
      process.stderr.write(`gen: ${e instanceof Error ? (e.stack ?? e.message) : String(e)}\n`);
    }
    return 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2));
}
