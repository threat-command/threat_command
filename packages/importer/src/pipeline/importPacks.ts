import { ZERO_HOUR_PACK_LAYOUT } from '../packLayout';
import { parseCsf, parseScb } from '@threat-command/formats';
import type { CsfTable, Deflate, ScbFile, Vfs, VfsFile } from '@threat-command/formats';
import {
  formatIssues, sortedRecord, stableJson, validateBindings, validateImportReport, validatePackManifest, validateProvenance,
  validateRulesFile, validateRulesReport, validateSkinUnmapped, validateUnits,
} from '@threat-command/packs';
import type { ImportReportV0, PackManifestV0, ParticlesV0, RulesReportV0, UnitsFileV0, ValidationResult } from '@threat-command/packs';
import { buildUnits } from '../catalog/buildUnits';
import type { Diagnostic, GameData } from '../contracts';
import { diagError, statusOf } from '../diagnostics';
import { buildRuleset } from '../rules/buildRuleset';
import { boneModelsByObject, loadBones } from '../rules/bones';
import type { DomainTable, MapperTable, ModuleLookup } from '../rules/contracts';
import { moduleRow } from '../rules/moduleMap';
import { rulesGateFailed } from '../rules/report';
import { loadRulesSource } from '../rules/source/loadRulesSource';
import { buildBindings, visualStatesPath } from '../skin/bindings';
import { AUDIO_EVENTS_PATH, buildAudio, hasAudioIni } from '../skin/audio';
import { UI_CAMEOS_PATH, UI_IMAGES_PATH, UI_STRINGS_PATH, buildUi, uiAtlasPath } from '../skin/ui/importUi';
import { UI_MULTIPLAYER_PATH } from '../skin/ui/m6';
import { buildAllSkinDocs, skinDocTotals } from '../skin/docs';
import { stripFxLeftovers } from '../skin/fx/leftovers';
import { writeParticleTextures } from '../skin/fx/particles';
import type { UiStepResult } from '../skin/ui/importUi';
import { buildUnitStates, extraTexturePaths, objectNameOfUnitId, unitDiagnostics, unitDrawModules } from './convertUnit';
import type { PackWriter } from './packWriter';
import { IMPORTER_NAME, IMPORTER_VERSION, MISSING_TEXTURE_ASSET, ConversionSession, stemOf, textureDiagnostics } from './session';
import type { W3dConversion } from './session';
import { missingTexturePng } from '../convert/placeholder';
import { importMaps } from './importMaps';

/*
 * The batch: every W3D model and animation in the VFS, the textures they reference, and visual states
 * for every unit, written as the two packs plus the import report (plan sections 5.7 and 5.9).
 *
 *   zh-rules/{pack.json,units.json}
 *   zh-skin/{pack.json,bindings.json,visual-states/<id>.json,models/*.glb,anims/*.glb,textures/*.png}
 *   import-report.json
 *
 * With `opts.rules` it also writes the ruleset (plan sections 4.3 and 6.7):
 *   zh-rules/rules/<kind>.json (eleven), zh-rules/provenance.json, zh-skin/unmapped.json, rules-report.json
 *
 * Deterministic: files are visited in VFS key order, nothing reads a clock or a random source, and every
 * JSON file goes through `stableJson`. Models, animations and textures are written as soon as they are
 * converted, one W3D file at a time.
 */

export const RULES_PACK_ID = ZERO_HOUR_PACK_LAYOUT.rules;
export const SKIN_PACK_ID = ZERO_HOUR_PACK_LAYOUT.skin;
export const REPORT_PATH = 'import-report.json';
export const RULES_REPORT_PATH = 'rules-report.json';

/** The validators the rules outputs go through; the defaults are those of @threat-command/packs. */
export interface RulesValidators {
  rulesFile: typeof validateRulesFile;
  skinUnmapped: typeof validateSkinUnmapped;
  provenance: typeof validateProvenance;
  rulesReport: typeof validateRulesReport;
}

/** Switches the ruleset phase on. Every field defaults to the real implementation. */
export interface RulesImportOptions {
  mappers?: MapperTable;
  modules?: ModuleLookup;
  domains?: DomainTable;
  validators?: RulesValidators;
  /** The ruleset schema to write: 5 (default, the GLA milestone), or 4, 3 or 2 (the previous ones, kept so `migrate-rules --to 3` and `--to 2` can be checked against a fresh import). */
  schema?: 2 | 3 | 4 | 5 | 6;
}

export interface ImportOptions {
  writer: PackWriter;
  /** recorded in the report: 'stock', 'installed' or 'explicit' */
  profile: string;
  /** zlib for PNG encoding: `zlibDeflate` from '@threat-command/importer/node' for the CLI; default `zlibStored` */
  deflate?: Deflate;
  progress?: (phase: string, done: number, total: number) => void;
  /** write the ruleset (zh-rules/rules/*, provenance, skin leftovers, rules-report.json) too */
  rules?: RulesImportOptions;
  /**
   * `rules`: write only the ruleset (about a second instead of the 30 s of models and textures): zh-rules/pack.json,
   * rules/*.json, provenance.json, zh-skin/unmapped.json and rules-report.json. Needs `rules`.
   */
  only?: 'rules';
  /** write the maps pack (zh-maps, terrain types, water) too; `scope` as in `listMaps` */
  maps?: { scope: 'official' | 'all' };
  /**
   * Resume support for the player's full install (docs/plans/two-paths.md 5.1 step 5): a W3D file or a unit whose outputs an earlier run finished is skipped, and every finished one is
   * marked after its files are written. Absent, the batch runs from the start exactly as before. A resumed run's report lists only what it did itself.
   */
  resume?: { done(stage: 'w3d' | 'unit', key: string): boolean; mark(stage: 'w3d' | 'unit', key: string): void | Promise<void> };
}

export interface ImportResult {
  report: ImportReportV0;
  /** number of files written, including the report */
  filesWritten: number;
  /**
   * Present when `opts.rules` was given. `gateFailed` is true when a property line was left unaccounted for
   * or a module type has no row in the module map: the CLI must exit 1 (plan section 6.7).
   */
  rules?: { report: RulesReportV0; gateFailed: boolean };
  /** Present when `opts.maps` was given. The CLI exits 1 when a map failed to parse. */
  maps?: { parseFailures: number };
  /** Present when the install has cameos or mapped images: the skin UI step (`zh-skin/ui/*`, `zh-skin/strings/en.json`). */
  ui?: Pick<UiStepResult, 'totals' | 'problems'>;
}

const DEFAULT_VALIDATORS: RulesValidators = {
  rulesFile: validateRulesFile, skinUnmapped: validateSkinUnmapped, provenance: validateProvenance, rulesReport: validateRulesReport,
};

function mustBeValid<T>(path: string, r: ValidationResult<T>): void {
  if (!r.ok) throw new Error(`${path} is invalid:\n${formatIssues(r.errors)}`);
}

type ReportFile = ImportReportV0['files'][number];
type ReportDiagnostic = ReportFile['diagnostics'][number];

const encoder = new TextEncoder();

const toReportDiagnostics = (list: readonly Diagnostic[]): ReportDiagnostic[] =>
  list.map((d) => ({
    severity: d.severity,
    code: d.code,
    message: d.file === undefined ? d.message : `${d.message} [${d.file}${d.line === undefined ? '' : `:${d.line}`}]`,
  }));

/** failed: nothing usable came out; partial: it came out with errors or warnings; ok otherwise. */
function fileStatus(conv: W3dConversion, diagnostics: readonly Diagnostic[]): ReportFile['status'] {
  const diag = statusOf(diagnostics);
  switch (conv.kind) {
    case 'model':
      return conv.models.some((m) => m.glb.length > 0) ? (diag === 'ok' ? 'ok' : 'partial') : 'failed';
    case 'animation':
      return conv.animations.some((a) => a.glb.length > 0) ? (diag === 'ok' ? 'ok' : 'partial') : 'failed';
    default:
      return diag === 'failed' ? 'failed' : 'skipped';
  }
}

const isW3d = (f: VfsFile): boolean => f.key.endsWith('.w3d');
const isDirectChild = (f: VfsFile, prefix: string): boolean => !f.key.slice(prefix.length).includes('/');

/** Loads the CSF string table of the language, or null when the install has none. */
export async function loadText(vfs: Vfs, language: string): Promise<CsfTable | null> {
  const csfPath = `data/${language.toLowerCase()}/generals.csf`;
  if (!vfs.get(csfPath)) return null;
  try {
    return parseCsf(await vfs.read(csfPath));
  } catch {
    return null;
  }
}

/** The install's loose skirmish script file, `Data/Scripts/SkirmishScripts.scb` (not in any archive), parsed; null when the install has none, an error when it does not parse. */
export const SKIRMISH_SCRIPTS_PATH = 'Data/Scripts/SkirmishScripts.scb';
export async function loadSkirmishScripts(data: Pick<GameData, 'readLoose'>): Promise<ScbFile | null> {
  if (data.readLoose === undefined) return null;
  const bytes = await data.readLoose(SKIRMISH_SCRIPTS_PATH);
  if (bytes === null) return null;
  try {
    return await parseScb(bytes);
  } catch (e) {
    // a script file that does not parse is the one import failure of the skirmish AI step (plan 7.3 item 4): the import stops
    throw new Error(`${SKIRMISH_SCRIPTS_PATH} could not be read: ${(e as Error).message}`);
  }
}

/** The ruleset phase (plan sections 4.3 and 6.7): load, map, validate, write; shared by the full import and `--only rules`. */
async function writeRuleset(
  vfs: Vfs,
  language: string,
  scripts: ScbFile | null,
  text: CsfTable | null,
  ro: RulesImportOptions,
  writeJson: (path: string, value: unknown) => Promise<void>,
  generator: { name: string; version: string },
  uiStep: UiStepContext,
): Promise<{ rules: NonNullable<ImportResult['rules']>; ui: ImportResult['ui'] }> {
  const validators = ro.validators ?? DEFAULT_VALIDATORS;
  const modules = ro.modules ?? moduleRow;
  const source = await loadRulesSource(vfs, modules);
  // dock and container geometry: the bones of the models those objects draw (decision M5-D2)
  const bones = await loadBones(vfs, language, [...boneModelsByObject(source, modules).values()].flat(), source.diagnostics);
  const build = buildRuleset(source, {
    text,
    modules,
    generator,
    bones,
    scripts,
    ...(ro.schema !== undefined ? { schema: ro.schema } : {}),
    ...(ro.mappers ? { mappers: ro.mappers } : {}),
    ...(ro.domains ? { domains: ro.domains } : {}),
  });
  for (const [kind, file] of build.files) {
    const path = `${RULES_PACK_ID}/rules/${kind}.json`;
    mustBeValid(path, validators.rulesFile(file));
    await writeJson(path, file);
  }
  mustBeValid(`${RULES_PACK_ID}/provenance.json`, validators.provenance(build.provenance));
  await writeJson(`${RULES_PACK_ID}/provenance.json`, build.provenance);
  // skin UI: cameos and labels leave the leftovers for ui/cameos.json (nothing is counted twice)
  const ui = await buildUi(vfs, uiStep.language, text, build.skinUnmapped, uiStep.deflate);
  const hasUi = ui.cameos.cameos.length > 0 || ui.images.images.length > 0;
  // the FX lines (weapons, debris, the FX modules of objects) moved into the fx documents leave the leftovers too
  const leftovers = stripFxLeftovers(hasUi ? ui.leftovers : build.skinUnmapped).leftovers;
  mustBeValid(`${SKIN_PACK_ID}/unmapped.json`, validators.skinUnmapped(leftovers));
  await writeJson(`${SKIN_PACK_ID}/unmapped.json`, leftovers);
  if (hasUi) {
    await writeJson(`${SKIN_PACK_ID}/${UI_IMAGES_PATH}`, ui.images);
    await writeJson(`${SKIN_PACK_ID}/${UI_CAMEOS_PATH}`, ui.cameos);
    await writeJson(`${SKIN_PACK_ID}/${UI_STRINGS_PATH}`, ui.strings);
    if (ui.multiplayer !== null) await writeJson(`${SKIN_PACK_ID}/${UI_MULTIPLAYER_PATH}`, ui.multiplayer);
    for (const [id, png] of ui.atlasPngs) await uiStep.writeBytes(`${SKIN_PACK_ID}/${uiAtlasPath(id)}`, png);
  }
  mustBeValid(RULES_REPORT_PATH, validators.rulesReport(build.report));
  await writeJson(RULES_REPORT_PATH, { ...build.report, totals: sortedRecord(build.report.totals) });
  return { rules: { report: build.report, gateFailed: rulesGateFailed(build.report) }, ui: hasUi ? { totals: ui.totals, problems: ui.problems } : undefined };
}

/** What the UI step needs from the caller: the language, zlib for the atlas PNGs and a binary writer. */
interface UiStepContext {
  language: string;
  deflate: Deflate | undefined;
  writeBytes: (path: string, bytes: Uint8Array) => Promise<void>;
}

/** `--only rules`: the ruleset and nothing else. */
async function importRulesOnly(data: GameData, opts: ImportOptions): Promise<ImportResult> {
  const { writer } = opts;
  const progress = opts.progress ?? (() => undefined);
  let filesWritten = 0;
  const writeJson = async (path: string, value: unknown): Promise<void> => {
    await writer.write(path, encoder.encode(stableJson(value)));
    filesWritten++;
  };
  const generator = { name: IMPORTER_NAME, version: IMPORTER_VERSION };
  const manifest: PackManifestV0 = { schema: 'gen.pack/0', id: RULES_PACK_ID, kind: 'ruleset', version: IMPORTER_VERSION, dependencies: [], generator };
  const checked = validatePackManifest(manifest);
  if (!checked.ok) throw new Error(`${manifest.id}/pack.json is invalid:\n${formatIssues(checked.errors)}`);
  await writeJson(`${RULES_PACK_ID}/pack.json`, manifest);
  progress('rules', 0, 1);
  const text = await loadText(data.vfs, data.language);
  const writeBytes = async (path: string, bytes: Uint8Array): Promise<void> => {
    await writer.write(path, bytes);
    filesWritten++;
  };
  const scripts = await loadSkirmishScripts(data);
  const { rules, ui } = await writeRuleset(data.vfs, data.language, scripts, text, opts.rules ?? {}, writeJson, generator, { language: data.language, deflate: opts.deflate, writeBytes });
  progress('rules', 1, 1);
  const report: ImportReportV0 = { schema: 'gen.import-report/0', generator, profile: opts.profile, archives: [], excluded: [], totals: {}, files: [], objects: [] };
  return { report, filesWritten, rules, ...(ui ? { ui } : {}) };
}

export async function importPacks(data: GameData, opts: ImportOptions): Promise<ImportResult> {
  if (opts.only === 'rules') return importRulesOnly(data, opts);
  const { writer } = opts;
  const progress = opts.progress ?? (() => undefined);
  const session = new ConversionSession(data, { ...(opts.deflate ? { deflate: opts.deflate } : {}), retainBytes: false });
  const vfs = data.vfs;
  let filesWritten = 0;
  const write = async (path: string, bytes: Uint8Array): Promise<void> => {
    await writer.write(path, bytes);
    filesWritten++;
  };
  const writeJson = (path: string, value: unknown): Promise<void> => write(path, encoder.encode(stableJson(value)));
  const generator = { name: IMPORTER_NAME, version: IMPORTER_VERSION };

  // ── which W3D files ────────────────────────────────────────────────────────
  const plainPrefix = 'art/w3d/';
  const localPrefix = `data/${data.language.toLowerCase()}/art/w3d/`;
  const chosen = new Map<string, VfsFile>();
  const skippedRecords: ReportFile[] = [];
  const skip = (f: VfsFile, code: string, message: string): void => {
    skippedRecords.push({ path: f.key, archive: f.archive, kind: 'other', status: 'skipped', outputs: [], diagnostics: [{ severity: 'info', code, message }] });
  };
  for (const [prefix, list] of [[plainPrefix, vfs.list(plainPrefix)], [localPrefix, vfs.list(localPrefix)]] as const) {
    for (const f of list) {
      if (!isW3d(f)) continue;
      if (!isDirectChild(f, prefix)) {
        skip(f, 'nested-path', 'only files directly inside the W3D directory are converted');
        continue;
      }
      const stem = stemOf(f.key);
      const earlier = chosen.get(stem);
      if (earlier) {
        // The localized directory is what the game loads first, so it wins the output name.
        skip(earlier, 'shadowed-by-localized', `${f.key} supplies the same name and is the one the game loads`);
      }
      chosen.set(stem, f);
    }
  }
  const w3dFiles = [...chosen.values()].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));

  // ── convert and write models, animations, textures ────────────────────────
  const totals: Record<string, number> = {};
  const bump = (k: string, n = 1): void => void (totals[k] = (totals[k] ?? 0) + n);
  const reportFiles: ReportFile[] = [];
  const textureRecords = new Map<string, ReportFile>();
  const writtenAssets = new Set<string>();
  const skinPath = (p: string): string => `${SKIN_PACK_ID}/${p}`;

  let done = 0;
  for (const file of w3dFiles) {
    progress('w3d', done++, w3dFiles.length);
    const conv = await session.convertFile(file);
    // a resumed run still converts the model (the session's later lookups depend on it: a unit's visual state finds some models only after their file was converted) but writes nothing
    if (opts.resume?.done('w3d', file.key)) continue;
    const diagnostics = [...conv.diagnostics];
    const outputs: string[] = [];

    for (const path of conv.outputPaths) {
      if (writtenAssets.has(path)) {
        diagnostics.push(diagError('output-collision', `${path} was already written by another file; this file's copy is not written`, { file: file.key }));
        bump('outputCollisions');
        continue;
      }
      writtenAssets.add(path);
      await write(skinPath(path), conv.files.get(path) as Uint8Array);
      outputs.push(skinPath(path));
      bump(path.startsWith('models/') ? 'modelsWritten' : 'animsWritten');
    }

    for (const name of conv.textureNames) {
      const t = await session.texture(name, writtenAssets);
      diagnostics.push(...textureDiagnostics(name, t.meta, file.key));
      const key = t.meta.status === 'missing' ? `missing:${name.toLowerCase()}` : t.meta.asset;
      if (textureRecords.has(key)) continue;
      if (t.meta.status === 'missing') {
        bump('texturesMissing');
        textureRecords.set(key, { path: `art/textures/${name.toLowerCase()}`, archive: '', kind: 'texture', status: 'skipped', outputs: [], diagnostics: [{ severity: 'warning', code: 'missing-texture', message: `${name} is not in the game data (first referenced by ${file.key})` }] });
        continue;
      }
      writtenAssets.add(t.meta.asset);
      await write(skinPath(t.meta.asset), t.png as Uint8Array);
      bump('texturesWritten');
      const src = vfs.get(t.meta.source);
      const failure = t.meta.status === 'failed' ? t.meta.message : null;
      const failed = failure !== null;
      if (failed) bump('texturesFailed');
      textureRecords.set(key, {
        path: t.meta.source,
        archive: src?.archive ?? '',
        kind: 'texture',
        status: failed ? 'failed' : 'ok',
        outputs: [skinPath(t.meta.asset)],
        diagnostics: failed ? [{ severity: 'error', code: 'texture-failed', message: `${failure}; a placeholder is written instead` }] : [],
      });
    }

    const status = fileStatus(conv, diagnostics);
    const kindKey = { model: 'model', animation: 'anim', hierarchy: 'hierarchy', box: 'box', emitter: 'emitter', other: 'other' }[conv.kind];
    bump(`${kindKey}Files`);
    if (conv.kind === 'model' || conv.kind === 'animation') bump(`${kindKey}${status === 'ok' ? 'Ok' : status === 'partial' ? 'Partial' : 'Failed'}`);
    reportFiles.push({ path: file.key, archive: file.archive, kind: conv.kind, status, outputs, diagnostics: toReportDiagnostics(diagnostics) });
    await opts.resume?.mark('w3d', file.key);
  }
  progress('w3d', w3dFiles.length, w3dFiles.length);
  bump('w3dFiles', w3dFiles.length);
  bump('w3dShadowed', skippedRecords.filter((r) => r.diagnostics[0]?.code === 'shadowed-by-localized').length);
  for (const k of ['modelFiles', 'modelOk', 'modelPartial', 'modelFailed', 'animFiles', 'animOk', 'animPartial', 'animFailed', 'hierarchyFiles', 'boxFiles', 'emitterFiles', 'otherFiles', 'modelsWritten', 'animsWritten', 'texturesWritten', 'texturesMissing', 'texturesFailed', 'outputCollisions']) bump(k, 0);

  await write(skinPath(MISSING_TEXTURE_ASSET), missingTexturePng());

  // ── rules and skin: units, bindings, visual states ────────────────────────
  progress('units', 0, 1);
  const catalog = await session.catalog();
  const built = buildUnits(catalog);
  const unitsFile: UnitsFileV0 = built.file;
  const unitsChecked = validateUnits(unitsFile);
  if (!unitsChecked.ok) throw new Error(`units.json is invalid:\n${formatIssues(unitsChecked.errors)}`);

  const reportObjects: ImportReportV0['objects'] = [];
  const unitCount = unitsFile.units.length;
  for (let i = 0; i < unitCount; i++) {
    progress('visual-states', i, unitCount);
    const unit = unitsFile.units[i]!;
    if (opts.resume?.done('unit', unit.id)) continue;
    const name = objectNameOfUnitId(unit.id) as string;
    const modules = unitDrawModules(catalog, name) ?? [];
    const states = await buildUnitStates(session, unit.id, modules);
    await writeJson(skinPath(visualStatesPath(unit.id)), states);
    // the decal shadow, track mark and beam pictures the v1 document names beyond the models' textures
    for (const texPath of extraTexturePaths(states)) {
      if (writtenAssets.has(texPath)) continue;
      const t = await session.texture(texPath.replace(/^textures\//, '').replace(/\.png$/, ''), writtenAssets);
      if (t.meta.status === 'missing') continue;
      writtenAssets.add(t.meta.asset);
      await write(skinPath(t.meta.asset), t.png as Uint8Array);
      bump('texturesWritten');
    }
    const diagnostics = unitDiagnostics(modules, states);
    const status = statusOf(diagnostics);
    reportObjects.push({ id: unit.id, status, diagnostics: toReportDiagnostics(diagnostics) });
    await opts.resume?.mark('unit', unit.id);
    bump(status === 'ok' ? 'unitsOk' : status === 'partial' ? 'unitsPartial' : 'unitsFailed');
  }
  progress('visual-states', unitCount, unitCount);
  bump('units', unitCount);
  bump('factions', unitsFile.factions.length);
  for (const k of ['unitsOk', 'unitsPartial', 'unitsFailed']) bump(k, 0);

  const bindings = buildBindings(unitsFile.units.map((u) => u.id));
  const bindingsChecked = validateBindings(bindings);
  if (!bindingsChecked.ok) throw new Error(`bindings.json is invalid:\n${formatIssues(bindingsChecked.errors)}`);

  const rulesManifest: PackManifestV0 = { schema: 'gen.pack/0', id: RULES_PACK_ID, kind: 'ruleset', version: IMPORTER_VERSION, dependencies: [], generator };
  const skinManifest: PackManifestV0 = { schema: 'gen.pack/0', id: SKIN_PACK_ID, kind: 'skin', version: IMPORTER_VERSION, dependencies: [{ id: RULES_PACK_ID, version: IMPORTER_VERSION }], generator };
  for (const m of [rulesManifest, skinManifest]) {
    const r = validatePackManifest(m);
    if (!r.ok) throw new Error(`${m.id}/pack.json is invalid:\n${formatIssues(r.errors)}`);
  }
  await writeJson(`${RULES_PACK_ID}/pack.json`, rulesManifest);
  await writeJson(`${RULES_PACK_ID}/units.json`, unitsFile);
  await writeJson(`${SKIN_PACK_ID}/pack.json`, skinManifest);
  await writeJson(`${SKIN_PACK_ID}/bindings.json`, { schema: bindings.schema, bindings: sortedRecord(bindings.bindings) });

  // ── ruleset ────────────────────────────────────────────────────────────────
  let rulesResult: ImportResult['rules'];
  let uiResult: ImportResult['ui'];
  if (opts.rules) {
    progress('rules', 0, 1);
    const scripts = await loadSkirmishScripts(data);
    const r = await writeRuleset(vfs, data.language, scripts, catalog.text, opts.rules, writeJson, generator, { language: data.language, deflate: opts.deflate, writeBytes: write });
    rulesResult = r.rules;
    uiResult = r.ui;
    if (uiResult) for (const [k, v] of Object.entries(uiResult.totals)) bump(k, v);
    progress('rules', 1, 1);
  }

  // ── audio ──────────────────────────────────────────────────────────────────
  // the sound events and the samples they play (Milestone 6); a install without the sound INIs (a synthetic one) writes none
  if (opts.rules && hasAudioIni(vfs)) {
    progress('audio', 0, 1);
    const audio = await buildAudio(vfs, data.language, (path, bytes) => write(skinPath(path), bytes));
    await writeJson(skinPath(AUDIO_EVENTS_PATH), audio.events);
    for (const [k, v] of Object.entries(audio.totals)) bump(k, v);
    const problems: Diagnostic[] = [
      ...audio.problems.missing.slice(0, 50).map((m) => diagError('audio-missing-sample', `no sample file for ${m}`)),
      ...audio.problems.unsupported.slice(0, 50).map((m) => diagError('audio-unsupported-sample', m)),
    ];
    reportFiles.push({
      path: 'data/audio', archive: '', kind: 'other', status: audio.problems.unsupported.length > 0 ? 'partial' : 'ok', outputs: [skinPath(AUDIO_EVENTS_PATH)],
      diagnostics: toReportDiagnostics(problems.map((d) => ({ ...d, severity: 'warning' as const }))),
    });
    progress('audio', 1, 1);
  }

  // ── the look pass's skin documents (Look milestone: fx, environment, lod, ui layouts and schemes, fonts, music, audio links) ─────────────────────────────────
  // Wired once through the registry in skin/docs.ts; each builder is a work package's. A builder that has nothing yet returns a valid empty document.
  if (opts.rules) {
    progress('skin-docs', 0, 1);
    const docs = await buildAllSkinDocs({ data, session, text: catalog.text });
    for (const d of docs) await writeJson(skinPath(d.path), d.doc);
    for (const [k, v] of Object.entries(skinDocTotals(docs))) bump(k, v);
    // the particle textures the fx documents name (80 `ParticleName`s, 74 of them in the install)
    const particles = docs.find((d) => d.id === 'particles');
    if (particles) {
      const t = await writeParticleTextures(particles.doc as ParticlesV0, session, writtenAssets, async (asset, png) => { await write(skinPath(asset), png); });
      bump('particleTexturesWritten', t.written);
      bump('particleTexturesMissing', t.missing);
    }
    progress('skin-docs', 1, 1);
  }

  // ── maps ───────────────────────────────────────────────────────────────────
  let mapsResult: ImportResult['maps'];
  if (opts.maps) {
    const already = new Set<string>([...writtenAssets].map(skinPath));
    already.add(skinPath(MISSING_TEXTURE_ASSET));
    const m = await importMaps(data, session, { scope: opts.maps.scope, writer, ...(opts.deflate ? { deflate: opts.deflate } : {}), alreadyWritten: already, progress });
    filesWritten += m.filesWritten;
    for (const [k, v] of Object.entries(m.totals)) bump(k, v);
    for (const r of m.records) {
      reportFiles.push({ path: r.path, archive: r.archive, kind: 'other', status: r.status, outputs: r.outputs, diagnostics: toReportDiagnostics(r.diagnostics) });
    }
    mapsResult = { parseFailures: m.parseFailures };
  }

  // ── report ─────────────────────────────────────────────────────────────────
  const entriesByArchive = new Map<string, number>();
  for (const f of vfs.list('')) entriesByArchive.set(f.archive, (entriesByArchive.get(f.archive) ?? 0) + 1);
  const catalogDiagnostics = [...catalog.diagnostics, ...built.diagnostics];
  const catalogRecord: ReportFile = {
    path: 'data/ini',
    archive: '',
    kind: 'other',
    status: statusOf(catalogDiagnostics) === 'ok' ? 'ok' : statusOf(catalogDiagnostics),
    outputs: [`${RULES_PACK_ID}/units.json`],
    diagnostics: toReportDiagnostics(catalogDiagnostics),
  };
  bump('archives', data.plan.archives.length);
  bump('archivesExcluded', data.plan.excluded.length);
  bump('catalogErrors', catalogDiagnostics.filter((d) => d.severity === 'error').length);
  bump('catalogWarnings', catalogDiagnostics.filter((d) => d.severity === 'warning').length);

  const byPath = (a: ReportFile, b: ReportFile): number => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  const report: ImportReportV0 = {
    schema: 'gen.import-report/0',
    generator,
    profile: opts.profile,
    archives: data.plan.archives.map((a) => ({ file: a.file, dir: a.dir, entries: entriesByArchive.get(a.dir === 'base' ? `base:${a.file}` : a.file) ?? 0 })),
    excluded: data.plan.excluded.map((e) => ({ file: e.file, reason: e.reason })),
    totals,
    files: [...reportFiles, ...[...textureRecords.values()].sort(byPath), ...skippedRecords.sort(byPath), catalogRecord],
    objects: reportObjects,
  };
  const reportChecked = validateImportReport(report);
  if (!reportChecked.ok) throw new Error(`import-report.json is invalid:\n${formatIssues(reportChecked.errors)}`);
  await writeJson(REPORT_PATH, { ...report, totals: sortedRecord(report.totals) });
  return { report, filesWritten, ...(rulesResult ? { rules: rulesResult } : {}), ...(mapsResult ? { maps: mapsResult } : {}), ...(uiResult ? { ui: uiResult } : {}) };
}
