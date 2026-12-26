import type { Deflate } from '@threat-command/formats';
import { formatIssues, stableJson, validateVisualStatesV1 } from '@threat-command/packs';
import type { VisualStatesV1 } from '@threat-command/packs';
import type { ObjectCatalog } from '../catalog/buildUnits';
import type { Diagnostic, GameData } from '../contracts';
import { diagWarning } from '../diagnostics';
import { missingTexturePng } from '../convert/placeholder';
import { parseDrawModule } from '../ini/drawModules';
import type { DrawModuleData } from '../ini/drawModules';
import { buildVisualStatesV1 } from '../skin/visualStates';
import type { PartExtras } from '../skin/visualStates';
import { drawLookups, fieldsOfTable, laserLookOfObject, normalLocomotorName, streamLookOfObject, weaponNamesOf } from '../skin/draw';
import { visualStatesPath } from '../skin/bindings';
import { animationFileStem } from '../source/assetPaths';
import { ConversionSession, MISSING_TEXTURE_ASSET, textureDiagnostics } from './session';
import type { W3dConversion } from './session';

const encoder = new TextEncoder();

/** `zh.AmericaTankCrusader` to `AmericaTankCrusader`; undefined when the id is not a Zero Hour unit id. */
export function objectNameOfUnitId(id: string): string | undefined {
  return id.startsWith('zh.') && id.length > 3 ? id.slice(3) : undefined;
}

/** The unit's effective draw modules (reskins resolved), parsed. undefined when the object does not exist. */
export function unitDrawModules(catalog: ObjectCatalog, objectName: string): DrawModuleData[] | undefined {
  const thing = catalog.objects.get(objectName);
  if (!thing) return undefined;
  return catalog.objects.drawBlocks(thing).map((b) => parseDrawModule(b, thing.file));
}

/** Every model name (lowercase) and animation name (lowercase) the modules reference, in first-seen order. */
export function referencedAssets(modules: readonly DrawModuleData[]): { models: string[]; animations: string[] } {
  const models = new Set<string>();
  const animations = new Set<string>();
  for (const m of modules) {
    for (const s of [...m.states, ...m.transitions]) {
      if (s.model !== null) models.add(s.model);
      for (const a of s.animations) animations.add(a.name);
    }
  }
  return { models: [...models], animations: [...animations] };
}

/** Module diagnostics plus visual-state warnings (strings 'code:detail') as diagnostics. */
export function unitDiagnostics(modules: readonly DrawModuleData[], states: Pick<VisualStatesV1, 'warnings'>): Diagnostic[] {
  const out: Diagnostic[] = [];
  const seen = new Set<string>();
  for (const m of modules) {
    for (const d of m.diagnostics) {
      out.push(d);
      seen.add(`${d.code}: ${d.message}`);
    }
  }
  for (const w of states.warnings) {
    if (seen.has(w)) continue;
    const i = w.indexOf(':');
    out.push(diagWarning(i < 0 ? w : w.slice(0, i), w));
  }
  return out;
}

/**
 * The locomotor look and the laser looks of a unit's weapons (the draw readers' two INI lookups, `skin/draw/lookups.ts`), as the `PartExtras` of its visual states.
 * Empty when the object or the INI files are not there (a synthetic install).
 */
export async function unitExtras(session: ConversionSession, id: string): Promise<{ extras: PartExtras; objectFields: Map<string, string> | undefined }> {
  const name = objectNameOfUnitId(id);
  const catalog = await session.catalog();
  const thing = name === undefined ? undefined : catalog.objects.get(name);
  if (thing === undefined) return { extras: {}, objectFields: undefined };
  const lookups = await drawLookups(session.data.vfs);
  const extras: PartExtras = {};
  const locoName = normalLocomotorName(catalog.objects, thing);
  const loco = locoName === null ? null : lookups.locomotor(locoName);
  if (loco !== null) extras.loco = loco;
  const lasers: NonNullable<PartExtras['weaponLasers']> = {};
  const streams: NonNullable<PartExtras['weaponStreams']> = {};
  for (const w of weaponNamesOf(catalog.objects, thing)) {
    const laserName = lookups.laserOfWeapon(w);
    const look = laserName === null ? null : laserLookOfObject(catalog.objects, laserName);
    if (laserName !== null && look !== null) lasers[w] = { ...look, object: laserName };
    const streamName = lookups.streamOfWeapon(w);
    const sLook = streamName === null ? null : streamLookOfObject(catalog.objects, streamName);
    if (streamName !== null && sLook !== null) streams[w] = { ...sLook, object: streamName };
  }
  if (Object.keys(lasers).length > 0) extras.weaponLasers = lasers;
  if (Object.keys(streams).length > 0) extras.weaponStreams = streams;
  return { extras, objectFields: fieldsOfTable(catalog.objects.fieldsOf(thing)) };
}

/** Builds and validates a unit's visual states (gen.visual-states/1) from lookups on `session`. */
export async function buildUnitStates(session: ConversionSession, id: string, modules: readonly DrawModuleData[]): Promise<VisualStatesV1> {
  const { extras, objectFields } = await unitExtras(session, id);
  const states = buildVisualStatesV1({ id, modules, models: session.modelInfo, clips: session.clipAsset, extras, ...(objectFields === undefined ? {} : { objectFields }) });
  const checked = validateVisualStatesV1(states);
  if (!checked.ok) throw new Error(`visual states for ${id} are invalid:\n${formatIssues(checked.errors)}`);
  return states;
}

/** The names of the extra textures a v1 document refers to beyond its models': the decal shadow, the track marks, the beams (as skin paths, 'textures/<key>.png'). */
export function extraTexturePaths(doc: VisualStatesV1): string[] {
  const out = new Set<string>();
  if (doc.shadow.texture !== null) out.add(doc.shadow.texture);
  for (const p of doc.parts) {
    if (p.trackMarks?.asset) out.add(p.trackMarks.asset);
    if (p.note !== undefined && p.note.startsWith('{')) {
      try {
        const n = JSON.parse(p.note) as { laser?: { texture?: string | null }; stream?: { texture?: string | null }; weaponLasers?: Record<string, { texture?: string | null }>; weaponStreams?: Record<string, { texture?: string | null }> };
        for (const t of [n.laser?.texture, n.stream?.texture, ...Object.values(n.weaponLasers ?? {}).map((l) => l.texture), ...Object.values(n.weaponStreams ?? {}).map((l) => l.texture)]) if (typeof t === 'string') out.add(t);
      } catch { /* a note that is not JSON is only text */ }
    }
  }
  return [...out].sort();
}

export interface ConvertUnitOptions {
  /** Reuse a session (caches, catalog). Without one, a throwaway session is made and the catalog is loaded again. */
  session?: ConversionSession;
  /** zlib for PNG encoding when no session is given */
  deflate?: Deflate;
  /** Skin-pack paths the caller already holds; their bytes are left out of `files` (visual states are never skipped). */
  skip?: ReadonlySet<string>;
  progress?: (phase: string, done: number, total: number) => void;
}

export interface UnitConversion {
  id: string;
  /** skin-pack-relative path to bytes: visual-states, models, anims, textures */
  files: Map<string, Uint8Array>;
  visualStates: VisualStatesV1;
  diagnostics: Diagnostic[];
}

/**
 * Converts one unit: its visual states plus the models, animations and textures they reference. The
 * files are exactly the ones `importPacks` writes for this unit, byte for byte (same deflate).
 * A unit that cannot be found is an error; missing or failed assets only show up as diagnostics.
 */
export async function convertUnit(data: GameData, id: string, opts: ConvertUnitOptions = {}): Promise<UnitConversion> {
  const session = opts.session ?? new ConversionSession(data, opts.deflate ? { deflate: opts.deflate } : {});
  if (session.data !== data) throw new Error('convertUnit: the session was made for different game data');
  const skip = opts.skip;
  const progress = opts.progress ?? (() => undefined);

  const name = objectNameOfUnitId(id);
  if (name === undefined) throw new Error(`not a Zero Hour unit id: ${id}`);
  progress('catalog', 0, 1);
  const catalog = await session.catalog();
  const modules = unitDrawModules(catalog, name);
  if (!modules) throw new Error(`unknown unit ${id}`);

  const refs = referencedAssets(modules);
  const diagnostics: Diagnostic[] = [];
  const files = new Map<string, Uint8Array>();
  const take = (path: string, bytes: Uint8Array | undefined): void => {
    if (bytes && !skip?.has(path)) files.set(path, bytes);
  };

  // models
  const stems = new Map<string, W3dConversion>();
  const stemNames = [...new Set([...refs.models, ...refs.animations.map(animationFileStem)])];
  const modelStems = new Set(refs.models);
  let done = 0;
  for (const stem of stemNames) {
    progress(modelStems.has(stem) ? 'models' : 'animations', done++, stemNames.length);
    const conv = await session.ensureStem(stem, skip);
    if (conv) {
      stems.set(stem, conv);
      diagnostics.push(...conv.diagnostics);
    }
  }
  progress('models', stemNames.length, stemNames.length);

  const states = await buildUnitStates(session, id, modules);
  diagnostics.push(...unitDiagnostics(modules, states));

  // glb outputs the states actually reference
  const textureNames: string[] = [];
  for (const m of refs.models) {
    const conv = stems.get(m);
    const model = conv?.models.find((x) => x.info.key === m && x.glb.length > 0);
    if (!conv || !model) continue;
    take(model.info.asset, conv.files.get(model.info.asset));
    textureNames.push(...model.textureNames);
  }
  for (const a of refs.animations) {
    const asset = session.clipAsset(a);
    const conv = stems.get(animationFileStem(a));
    if (asset !== undefined && conv) take(asset, conv.files.get(asset));
  }

  // textures
  const uniqueTextures = [...new Map(textureNames.map((t) => [t.toLowerCase(), t])).values()];
  let needsMissing = false;
  for (let i = 0; i < uniqueTextures.length; i++) {
    progress('textures', i, uniqueTextures.length);
    const name2 = uniqueTextures[i] as string;
    const t = await session.texture(name2, skip);
    diagnostics.push(...textureDiagnostics(name2, t.meta));
    if (t.meta.status === 'missing') needsMissing = true;
    else take(t.meta.asset, t.png);
  }
  // the pictures the v1 document names beyond the models': decal shadow, track marks, beams
  for (const path of extraTexturePaths(states)) {
    const stem = path.replace(/^textures\//, '').replace(/\.png$/, '');
    const t = await session.texture(stem, skip);
    diagnostics.push(...textureDiagnostics(stem, t.meta));
    if (t.meta.status !== 'missing') take(t.meta.asset, t.png);
  }
  if (needsMissing) take(MISSING_TEXTURE_ASSET, missingTexturePng());
  progress('textures', uniqueTextures.length, uniqueTextures.length);

  files.set(visualStatesPath(id), encoder.encode(stableJson(states)));
  return { id, files, visualStates: states, diagnostics: dedupe(diagnostics) };
}

function dedupe(list: Diagnostic[]): Diagnostic[] {
  const seen = new Set<string>();
  return list.filter((d) => {
    const k = `${d.severity}|${d.code}|${d.file ?? ''}|${d.line ?? ''}|${d.message}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
