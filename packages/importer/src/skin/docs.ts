// Owner: P0 (Look milestone phase 0), frozen after it. The registry of the skin documents the look pass adds (docs/plans/milestone-look.md sections 6 and 9 item 3).
//
// Each entry binds a pack path, a schema validator and a builder. The builders live in files the work packages own (`skin/fx/**` WP-A, `skin/env/**`, `skin/ui/**` and
// `skin/audio/**` WP-C); this file only wires them, once, so no package edits the pipeline or the worker protocol:
//   * `pipeline/importPacks.ts` writes every document of the registry into the skin pack (`writeSkinDocs`);
//   * the browser worker serves any of them on request (`skinDoc`), and any generated file of the skin pack (`skinFile`, `readSkinFile`).
// A builder returns a valid document; until its package fills it, that is an empty one. `gen.visual-states/1` (per object, WP-B) and `gen.map-look/1` (per map, WP-C) are not
// here: they ride on the unit and map conversions that already exist.
import type { CsfTable } from '@threat-command/formats';
import { formatIssues, stableJson } from '@threat-command/packs';
import type { ValidationResult } from '@threat-command/packs';
import {
  validateAudioLinks, validateDamageFx, validateEnvironment, validateFxLists, validateLod, validateMusic, validateObjectFx, validateParticles, validateUiFonts, validateUiLayout, validateUiSchemes,
} from '@threat-command/packs';
import type { GameData } from '../contracts';
import type { ConversionSession } from '../pipeline/session';
import { buildDamageFx } from './fx/damageFx';
import { buildFxLists } from './fx/fxLists';
import { buildObjectFx } from './fx/objectFx';
import { buildParticles } from './fx/particles';
import { buildEnvironment } from './env/environment';
import { buildLod } from './env/lod';
import { buildUiFonts } from './ui/fonts';
import { buildUiSchemes } from './ui/schemes';
import { buildUiLayout, listUiLayouts } from './ui/wnd';
import { buildAudioLinks } from './audio/links';
import { buildMusic } from './audio/music';
import { readMusicFile } from './audio/music';
import { loadMapShared } from '../maps/convertMap';
import { convertTexture } from '../convert/textures';
import { missingTexturePng } from '../convert/placeholder';

/** What a builder may use: the opened install, the conversion session (null where none exists) and the CSF strings (null when the install has none). */
export interface SkinBuildContext {
  data: GameData;
  session: ConversionSession | null;
  text: CsfTable | null;
}

export const SKIN_DOC_IDS = ['particles', 'fxLists', 'damageFx', 'objectFx', 'environment', 'lod', 'uiLayout', 'uiSchemes', 'uiFonts', 'music', 'audioLinks'] as const;
export type SkinDocId = (typeof SKIN_DOC_IDS)[number];
export type SkinOwner = 'A' | 'B' | 'C' | 'D';

export interface SkinDocSpec {
  id: SkinDocId;
  owner: SkinOwner;
  /** The `schema` literal the document carries. */
  schema: string;
  /** Pack path under the skin pack (`fx/particles.json`). A keyed document (`uiLayout`) takes its key (`ui/layouts/<key>.json`). */
  pathOf(key?: string): string;
  /** True when one file exists per key (the `.wnd` layouts). */
  keyed: boolean;
  /** The keys a keyed document has (empty for the others). */
  keys(ctx: SkinBuildContext): Promise<string[]>;
  /** Builds a document, or null when `key` names none. */
  build(ctx: SkinBuildContext, key?: string): Promise<unknown | null>;
  validate(doc: unknown): ValidationResult<unknown>;
  /** Counts for the import report's `totals` (every key is present even when the count is 0). */
  totals(doc: unknown): Record<string, number>;
}

const none = async (): Promise<string[]> => [];
const lengthOf = (v: unknown): number => (Array.isArray(v) ? v.length : 0);
const field = (doc: unknown, k: string): unknown => (doc as Record<string, unknown>)[k];

export const SKIN_DOCS: Readonly<Record<SkinDocId, SkinDocSpec>> = {
  particles: {
    id: 'particles', owner: 'A', schema: 'gen.particles/0', pathOf: () => 'fx/particles.json', keyed: false, keys: none,
    build: (ctx) => buildParticles(ctx), validate: validateParticles, totals: (d) => ({ fxParticleSystems: lengthOf(field(d, 'systems')) }),
  },
  fxLists: {
    id: 'fxLists', owner: 'A', schema: 'gen.fx/0', pathOf: () => 'fx/fxlists.json', keyed: false, keys: none,
    build: (ctx) => buildFxLists(ctx), validate: validateFxLists, totals: (d) => ({ fxLists: lengthOf(field(d, 'lists')) }),
  },
  damageFx: {
    id: 'damageFx', owner: 'A', schema: 'gen.damage-fx/0', pathOf: () => 'fx/damage.json', keyed: false, keys: none,
    build: (ctx) => buildDamageFx(ctx), validate: validateDamageFx, totals: (d) => ({ fxDamageTemplates: lengthOf(field(d, 'templates')) }),
  },
  objectFx: {
    id: 'objectFx', owner: 'A', schema: 'gen.object-fx/0', pathOf: () => 'fx/objects.json', keyed: false, keys: none,
    build: (ctx) => buildObjectFx(ctx), validate: validateObjectFx,
    totals: (d) => ({ fxWeaponBindings: lengthOf(field(d, 'weapons')), fxObjectBindings: lengthOf(field(d, 'objects')), fxDebrisOcls: lengthOf(field(d, 'debris')) }),
  },
  environment: {
    id: 'environment', owner: 'C', schema: 'gen.environment/0', pathOf: () => 'environment.json', keyed: false, keys: none,
    build: (ctx) => buildEnvironment(ctx), validate: validateEnvironment, totals: () => ({ environmentDocs: 1 }),
  },
  lod: {
    id: 'lod', owner: 'C', schema: 'gen.lod/0', pathOf: () => 'lod.json', keyed: false, keys: none,
    build: (ctx) => buildLod(ctx), validate: validateLod, totals: (d) => ({ lodPresets: lengthOf(field(d, 'presets')) }),
  },
  uiLayout: {
    id: 'uiLayout', owner: 'C', schema: 'gen.ui-layout/0', pathOf: (key) => `ui/layouts/${key ?? ''}.json`, keyed: true, keys: (ctx) => listUiLayouts(ctx),
    build: (ctx, key) => (key === undefined ? Promise.resolve(null) : buildUiLayout(ctx, key)), validate: validateUiLayout,
    totals: (d) => ({ uiLayouts: 1, uiLayoutWindows: lengthOf(field(d, 'windows')) }),
  },
  uiSchemes: {
    id: 'uiSchemes', owner: 'C', schema: 'gen.ui-schemes/0', pathOf: () => 'ui/schemes.json', keyed: false, keys: none,
    build: (ctx) => buildUiSchemes(ctx), validate: validateUiSchemes, totals: (d) => ({ uiSchemes: lengthOf(field(d, 'schemes')) }),
  },
  uiFonts: {
    id: 'uiFonts', owner: 'C', schema: 'gen.ui-fonts/0', pathOf: () => 'ui/fonts.json', keyed: false, keys: none,
    build: (ctx) => buildUiFonts(ctx), validate: validateUiFonts, totals: (d) => ({ uiFonts: lengthOf(field(d, 'fonts')) }),
  },
  music: {
    id: 'music', owner: 'C', schema: 'gen.music/0', pathOf: () => 'audio/music.json', keyed: false, keys: none,
    build: (ctx) => buildMusic(ctx), validate: validateMusic,
    totals: (d) => ({ musicTracks: lengthOf(field(d, 'tracks')), musicPrograms: lengthOf(field(d, 'programs')) }),
  },
  audioLinks: {
    id: 'audioLinks', owner: 'C', schema: 'gen.audio-links/0', pathOf: () => 'audio/links.json', keyed: false, keys: none,
    build: (ctx) => buildAudioLinks(ctx), validate: validateAudioLinks,
    totals: (d) => ({ audioLinkObjects: lengthOf(field(d, 'objects')), audioLinkWeapons: lengthOf(field(d, 'weapons')) }),
  },
};

/** The `totals` keys every skin-document pass reports, in a fixed order, so the report has the same keys whatever the builders produced. */
export const SKIN_DOC_TOTAL_KEYS: readonly string[] = [
  'fxParticleSystems', 'fxLists', 'fxDamageTemplates', 'fxWeaponBindings', 'fxObjectBindings', 'fxDebrisOcls', 'environmentDocs', 'lodPresets', 'uiLayouts', 'uiLayoutWindows',
  'uiSchemes', 'uiFonts', 'musicTracks', 'musicPrograms', 'audioLinkObjects', 'audioLinkWeapons',
];

/** Builds one document and checks it against its validator. A document that fails its own schema is a builder bug: it throws, naming the document and the problems. */
export async function buildSkinDoc(ctx: SkinBuildContext, id: SkinDocId, key?: string): Promise<unknown | null> {
  const spec = SKIN_DOCS[id];
  if (spec === undefined) throw new Error(`no skin document "${id}"`);
  const doc = await spec.build(ctx, key);
  if (doc === null) return null;
  const checked = spec.validate(doc);
  if (!checked.ok) throw new Error(`${spec.pathOf(key)} (${spec.schema}) is invalid:\n${formatIssues(checked.errors)}`);
  return doc;
}

export interface WrittenSkinDoc { path: string; doc: unknown; id: SkinDocId }

/** Builds every document of the registry (every key of the keyed ones), in registry order. */
export async function buildAllSkinDocs(ctx: SkinBuildContext): Promise<WrittenSkinDoc[]> {
  const out: WrittenSkinDoc[] = [];
  for (const id of SKIN_DOC_IDS) {
    const spec = SKIN_DOCS[id];
    const keys = spec.keyed ? [...(await spec.keys(ctx))].sort() : [undefined];
    for (const key of keys) {
      const doc = await buildSkinDoc(ctx, id, key);
      if (doc !== null) out.push({ path: spec.pathOf(key), doc, id });
    }
  }
  return out;
}

/** The import report's totals for a set of documents: every key of `SKIN_DOC_TOTAL_KEYS` present, summed over keyed documents. */
export function skinDocTotals(docs: readonly WrittenSkinDoc[]): Record<string, number> {
  const totals: Record<string, number> = Object.fromEntries(SKIN_DOC_TOTAL_KEYS.map((k) => [k, 0]));
  for (const w of docs) for (const [k, v] of Object.entries(SKIN_DOCS[w.id].totals(w.doc))) totals[k] = (totals[k] ?? 0) + v;
  return totals;
}

// ---- generated files of the skin pack, on request ----

/**
 * A generated binary file of the skin pack, produced on demand for the browser worker (`skinFile`). The first resolver whose `prefix` the path starts with answers; a resolver returns
 * null when the install has no such file. Textures are P0's (real code); music is WP-C's.
 */
export interface SkinFileResolver {
  prefix: string;
  owner: SkinOwner | 'P0';
  read(ctx: SkinBuildContext, path: string): Promise<Uint8Array | null>;
}

const MODEL = /^models\/([a-z0-9_.-]+)\.glb$/;
const modelBytes = new Map<string, Uint8Array>();
async function readModelFile(ctx: SkinBuildContext, path: string): Promise<Uint8Array | null> {
  const m = MODEL.exec(path);
  if (m === null || ctx.session === null) return null;
  const hit = modelBytes.get(path);
  if (hit !== undefined) return hit.slice();
  const conv = await ctx.session.ensureStem(m[1] as string);
  const bytes = conv?.files.get(path);
  if (bytes === undefined) return null;
  modelBytes.set(path, bytes);
  return bytes.slice();
}

/**
 * `terrain/types.json` and `terrain/<stem>.png`: the install's terrain types and their textures, converted on first request. A map that did not come from the install (a generated or
 * core map played in the Zero Hour game) names these types, and the install is the only place their textures exist.
 */
async function readTerrainFile(ctx: SkinBuildContext, path: string): Promise<Uint8Array | null> {
  const shared = await loadMapShared(ctx.data.vfs, ctx.data.language);
  if (path === 'terrain/types.json') return new TextEncoder().encode(stableJson(shared.terrain.file));
  const key = shared.terrain.textures.get(path);
  if (key === undefined) return null;
  try {
    return convertTexture(path.slice('terrain/'.length, -'.png'.length), key, await ctx.data.vfs.read(key)).png;
  } catch {
    return missingTexturePng();
  }
}

const STEM = /^textures\/([a-z0-9_.-]+)\.png$/;

export const SKIN_FILE_RESOLVERS: readonly SkinFileResolver[] = [
  {
    // `textures/<key>.png`: any texture of the install by its lowercase stem, converted from the TGA or DDS on first request (particle textures, sky, water and snow textures).
    prefix: 'textures/', owner: 'P0',
    async read(ctx, path) {
      const m = STEM.exec(path);
      if (m === null || ctx.session === null) return null;
      const r = await ctx.session.texture(`${m[1]}.tga`);
      // a copy: the worker transfers the buffer of what it answers, and the session keeps its own bytes for the next request of the same texture
      return r.meta.status === 'missing' || r.png === undefined ? null : r.png.slice();
    },
  },
  { prefix: 'terrain/', owner: 'P0', read: (ctx, path) => readTerrainFile(ctx, path) },
  { prefix: 'audio/music/', owner: 'C', read: (ctx, path) => readMusicFile(ctx, path) },
  // `models/<stem>.glb`: a W3D model of the install converted on first request (the sky box); its textures are `../textures/<name>.png`, served by the resolver above.
  { prefix: 'models/', owner: 'C', read: (ctx, path) => readModelFile(ctx, path) },
];

/** A generated file of the skin pack by its pack-relative path, or null when no resolver has it. */
export async function readSkinFile(ctx: SkinBuildContext, path: string): Promise<Uint8Array | null> {
  if (path.startsWith('/') || path.includes('..')) return null;
  const resolver = SKIN_FILE_RESOLVERS.find((r) => path.startsWith(r.prefix));
  return resolver === undefined ? null : resolver.read(ctx, path);
}
