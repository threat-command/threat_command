// Shared importer contract types (Phase 0, frozen). See docs/plans/milestone-1.md section 4.3.
import type { ByteSource, Vfs, W3dFile, W3dHierarchy, Deflate } from '@threat-command/formats';

export type { ByteSource, Vfs, W3dFile };

export interface Diagnostic { severity: 'error' | 'warning' | 'info'; code: string; message: string; file?: string; line?: number }
export interface DataDirectory {
  readonly name: string;
  /** `mtime` (ms since the epoch) is optional: the load cache folds it into the install fingerprint when a directory can tell it. */
  list(): Promise<ReadonlyArray<{ name: string; kind: 'file' | 'directory'; size?: number; mtime?: number }>>;
  openFile(name: string): Promise<ByteSource>;
  openDirectory(name: string): Promise<DataDirectory>;
}
export type ImportProfile = 'stock' | 'installed';
export interface LoadPlanEntry { file: string; dir: 'zh' | 'base'; sortName: string; substitutedFor?: string; /** a stock-profile `X.big.bak` added at X.big's sort position because the install has no `X.big` (PatchWindow.big.bak) */ addedFromBak?: boolean }
export interface LoadPlan { archives: LoadPlanEntry[] /* priority order */; excluded: { file: string; dir: 'zh' | 'base'; reason: string }[] }
export interface OpenOptions { profile: ImportProfile; language?: string /* 'English' */; explicitArchives?: string[] /* overrides profile; names in priority order, 'base:' prefix for base dir */ }
export interface GameData {
  vfs: Vfs;
  plan: LoadPlan;
  language: string;
  /**
   * Reads a loose file of the install by its path under the install directory (`Data/Scripts/SkirmishScripts.scb`, case-insensitive; the Zero Hour
   * directory first, then the base game's), or null when there is none. Absent on a `GameData` built from archives alone (tests, the browser).
   */
  readLoose?: (path: string) => Promise<Uint8Array | null>;
}

// produced by convert/ (WP-B), consumed by skin/visualStates (WP-A) and pipeline
export interface ModelSubObject { name: string /* part after '.' */; fullName: string; node: string /* glTF node name */; bone: number; kind: 'mesh' | 'skin' | 'box'; hiddenByDefault: boolean }
export interface ModelInfo { key: string /* lowercase model name */; asset: string /* 'models/<key>.glb' */; hierarchy: string | null; bones: { name: string; node: string; parent: number }[]; subObjects: ModelSubObject[] }
export interface ConvertedModel { info: ModelInfo; glb: Uint8Array; textureNames: string[] /* as referenced in W3D */; diagnostics: Diagnostic[] }
export interface ConvertedAnimation { asset: string /* 'anims/<filestem>.glb' */; clip: string /* lowercase 'h.a' */; hierarchy: string; frames: number; fps: number; glb: Uint8Array; diagnostics: Diagnostic[] }
export interface HierarchyLookup { (name: string): W3dHierarchy | undefined }
export interface ConvertOptions { textureUri: (textureName: string) => string /* e.g. '../textures/avleopard.png' */; generator: string }
export interface ConvertedTexture { key: string; asset: string /* 'textures/<key>.png' */; png: Uint8Array; width: number; height: number; source: string /* vfs path */ }

export type { Deflate };
