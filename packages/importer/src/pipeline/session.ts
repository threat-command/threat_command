import { readW3d } from '@threat-command/formats';
import type { Deflate, VfsFile, W3dFile, W3dHierarchy } from '@threat-command/formats';
import { loadObjectCatalog } from '../catalog/buildUnits';
import type { ObjectCatalog } from '../catalog/buildUnits';
import type { ConvertedAnimation, ConvertedModel, Diagnostic, GameData, ModelInfo } from '../contracts';
import { convertTexture, textureKey } from '../convert/textures';
import { missingTexturePng } from '../convert/placeholder';
import { convertW3dFile } from '../convert/w3dModel';
import { diagWarning } from '../diagnostics';
import { animationFileStem, resolveModel, resolveTexture } from '../source/assetPaths';

/*
 * The conversion core shared by the batch (`importPacks`) and the viewer's single-unit path
 * (`convertUnit`). Both call the same functions on the same VFS, so the same input gives the same
 * bytes; the only difference is WHICH files get converted.
 *
 * All paths handled here are relative to the SKIN pack root ('models/x.glb', 'textures/x.png').
 */

export const IMPORTER_NAME = 'gen-importer';
/** Keep equal to packages/importer/package.json (a test checks it). */
export const IMPORTER_VERSION = '0.2.0'; // 0.2.0: gen.rules/6 (TP3 hooks and AI button ids)
export const MISSING_TEXTURE_ASSET = 'textures/__missing.png';

export type W3dKind = 'model' | 'animation' | 'hierarchy' | 'box' | 'emitter' | 'other';

/** The result of converting one W3D file. */
export interface W3dConversion {
  /** lowercase file stem, e.g. 'avleopard' */
  stem: string;
  /** normalized VFS key the bytes came from */
  vfsPath: string;
  archive: string;
  kind: W3dKind;
  models: ConvertedModel[];
  animations: ConvertedAnimation[];
  /** skin-pack-relative path to glb bytes, only for outputs that were produced. Empty when bytes were not retained. */
  files: Map<string, Uint8Array>;
  /** the paths `files` holds (or would hold), sorted */
  outputPaths: string[];
  /** every texture name the file's models reference, in first-seen order */
  textureNames: string[];
  /** reader, model and animation diagnostics, each tagged with the file */
  diagnostics: Diagnostic[];
}

export type TextureMeta =
  | { status: 'ok'; key: string; asset: string; source: string; width: number; height: number }
  | { status: 'failed'; key: string; asset: string; source: string; message: string }
  | { status: 'missing' };

export interface TextureResult {
  meta: TextureMeta;
  /** PNG bytes; undefined for a missing texture, or when the caller said it already has them (`skip`) */
  png?: Uint8Array;
}

export interface SessionOptions {
  /** zlib for PNG encoding: `zlibDeflate` in Node, default `zlibStored` in the browser */
  deflate?: Deflate;
  /**
   * Keep converted bytes in memory so a second request is free (default true). The viewer's worker turns
   * this off: it sends bytes to the page and only keeps metadata.
   */
  retainBytes?: boolean;
}

const stemOf = (key: string): string => key.replace(/^.*\//, '').replace(/\.[^.]*$/, '').toLowerCase();

function classify(file: W3dFile): W3dKind {
  if (file.meshes.length > 0 || file.hlods.length > 0) return 'model';
  if (file.animations.length > 0) return 'animation';
  if (file.hierarchies.length > 0) return 'hierarchy';
  if (file.boxes.length > 0) return 'box';
  if (file.diagnostics.some((d) => d.code === 'emitter-skipped')) return 'emitter';
  return 'other';
}

export class ConversionSession {
  readonly language: string;
  private readonly deflate: Deflate | undefined;
  private readonly retain: boolean;
  private catalogPromise: Promise<ObjectCatalog> | null = null;
  /** lowercase hierarchy name to hierarchy; null = looked for and not found */
  private readonly hierarchies = new Map<string, W3dHierarchy | null>();
  /** stem to its conversion; null = no such file */
  private readonly stems = new Map<string, W3dConversion | null>();
  private readonly modelsByStem = new Map<string, Map<string, ModelInfo>>();
  private readonly clipsByStem = new Map<string, Map<string, string>>();
  private readonly textures = new Map<string, { meta: TextureMeta; png?: Uint8Array }>();

  constructor(readonly data: GameData, opts: SessionOptions = {}) {
    this.language = data.language;
    this.deflate = opts.deflate;
    this.retain = opts.retainBytes ?? true;
  }

  catalog(): Promise<ObjectCatalog> {
    this.catalogPromise ??= loadObjectCatalog(this.data.vfs, this.language);
    return this.catalogPromise;
  }

  // ── lookups used by buildVisualStates ─────────────────────────────────────────

  /** The converted model for an INI model name (lowercase), if it exists and converted. */
  modelInfo = (name: string): ModelInfo | undefined => this.modelsByStem.get(name)?.get(name);

  /** The pack asset of a clip (lowercase 'h.a'): the animation file named by the text after the first dot must hold it. */
  clipAsset = (clip: string): string | undefined => this.clipsByStem.get(animationFileStem(clip))?.get(clip);

  // ── W3D files ────────────────────────────────────────────────────────────────

  private async loadHierarchies(file: W3dFile): Promise<void> {
    const own = new Set(file.hierarchies.map((h) => h.name.toLowerCase()));
    const wanted = new Set<string>();
    for (const h of file.hlods) wanted.add(h.hierarchyName.toLowerCase());
    for (const a of file.animations) wanted.add(a.hierarchyName.toLowerCase());
    for (const name of [...wanted].sort()) {
      if (name === '' || own.has(name) || this.hierarchies.has(name)) continue;
      const found = resolveModel(this.data.vfs, name, this.language);
      if (!found) {
        this.hierarchies.set(name, null);
        continue;
      }
      const parsed = readW3d(await this.data.vfs.read(found.vfsPath), found.vfsPath);
      for (const h of parsed.hierarchies) this.hierarchies.set(h.name.toLowerCase(), h);
      if (!this.hierarchies.has(name)) this.hierarchies.set(name, null);
    }
  }

  /** Reads, parses and converts one W3D file from the VFS. Registers its models and clips for lookups. */
  async convertFile(file: Pick<VfsFile, 'key' | 'archive'>): Promise<W3dConversion> {
    const bytes = await this.data.vfs.read(file.key);
    const parsed = readW3d(bytes, file.key);
    await this.loadHierarchies(parsed);
    const out = convertW3dFile(parsed, (n) => this.hierarchies.get(n.toLowerCase()) ?? undefined, {
      textureUri: (n) => (resolveTexture(this.data.vfs, n, this.language) ? `../textures/${textureKey(n)}.png` : `../${MISSING_TEXTURE_ASSET}`),
      generator: `${IMPORTER_NAME} ${IMPORTER_VERSION}`,
    });

    const tag = (d: Diagnostic): Diagnostic => (d.file === undefined ? { ...d, file: file.key } : d);
    const diagnostics: Diagnostic[] = [...out.diagnostics.map(tag)];
    const files = new Map<string, Uint8Array>();
    const textureNames: string[] = [];
    const seenTextures = new Set<string>();
    for (const m of out.models) {
      diagnostics.push(...m.diagnostics.map(tag));
      if (m.glb.length > 0) files.set(m.info.asset, m.glb);
      for (const t of m.textureNames) {
        if (!seenTextures.has(t.toLowerCase())) {
          seenTextures.add(t.toLowerCase());
          textureNames.push(t);
        }
      }
    }
    for (const a of out.animations) {
      diagnostics.push(...a.diagnostics.map(tag));
      if (a.glb.length > 0) files.set(a.asset, a.glb);
    }

    const stem = stemOf(file.key);
    const conv: W3dConversion = {
      stem,
      vfsPath: file.key,
      archive: file.archive,
      kind: classify(parsed),
      models: out.models,
      animations: out.animations,
      files,
      outputPaths: [...files.keys()].sort(),
      textureNames,
      diagnostics,
    };
    this.register(conv);
    return conv;
  }

  private register(conv: W3dConversion): void {
    const models = new Map<string, ModelInfo>();
    for (const m of conv.models) if (m.glb.length > 0) models.set(m.info.key, m.info);
    this.modelsByStem.set(conv.stem, models);
    const clips = new Map<string, string>();
    for (const a of conv.animations) if (a.glb.length > 0) clips.set(a.clip, a.asset);
    this.clipsByStem.set(conv.stem, clips);
  }

  /**
   * The conversion of the W3D file named `stem` (an INI model name or the text after an animation's first
   * dot), or null when the VFS has no such file. With `skip` (output paths the caller already has) a
   * cached conversion is returned without its bytes when nothing new is needed.
   */
  async ensureStem(stem: string, skip?: ReadonlySet<string>): Promise<W3dConversion | null> {
    const key = stem.toLowerCase();
    const cached = this.stems.get(key);
    if (cached === null) return null;
    if (cached !== undefined && (this.retain || cached.outputPaths.every((p) => skip?.has(p)))) return cached;
    const found = resolveModel(this.data.vfs, key, this.language);
    const file = found ? this.data.vfs.get(found.vfsPath) : undefined;
    if (!file) {
      this.stems.set(key, null);
      return null;
    }
    const conv = await this.convertFile(file);
    this.stems.set(key, this.retain ? conv : { ...conv, files: new Map() });
    return conv;
  }

  // ── textures ─────────────────────────────────────────────────────────────────

  /**
   * Resolves and converts the texture a W3D names. A texture that decodes badly is replaced by the
   * missing-texture checker under its own key, so the glb's reference stays valid, and is reported
   * `failed`. `skip` lists asset paths the caller already has (bytes are then not returned).
   */
  async texture(name: string, skip?: ReadonlySet<string>): Promise<TextureResult> {
    const found = resolveTexture(this.data.vfs, name, this.language);
    if (!found) return { meta: { status: 'missing' } };
    const key = textureKey(name);
    const asset = `textures/${key}.png`;
    const cached = this.textures.get(key);
    if (cached && (cached.png || skip?.has(asset))) return cached;

    let meta: TextureMeta;
    let png: Uint8Array;
    try {
      const t = convertTexture(name, found.vfsPath, await this.data.vfs.read(found.vfsPath), this.deflate);
      meta = { status: 'ok', key, asset, source: found.vfsPath, width: t.width, height: t.height };
      png = t.png;
    } catch (e) {
      meta = { status: 'failed', key, asset, source: found.vfsPath, message: e instanceof Error ? e.message : String(e) };
      png = missingTexturePng();
    }
    const result: TextureResult = this.retain ? { meta, png } : { meta };
    this.textures.set(key, result);
    return { meta, png };
  }
}

/** Texture problems as diagnostics on the model that references the texture. */
export function textureDiagnostics(name: string, meta: TextureMeta, file?: string): Diagnostic[] {
  const where = file === undefined ? undefined : { file };
  if (meta.status === 'missing') return [diagWarning('missing-texture', `texture ${name} is not in the game data; a placeholder is used`, where)];
  if (meta.status === 'failed') return [diagWarning('texture-failed', `texture ${name} (${meta.source}) could not be decoded: ${meta.message}`, where)];
  return [];
}

export { stemOf };
