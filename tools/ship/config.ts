// The ship configuration (`gen.ship-config/0`): which codec every texture gets. The codec is a per-asset setting (plan 12.1, question Q12): a default per texture class for the
// game-zoom models and for the optional close-up models, then overrides by unit, level of detail and class. The LAST matching override wins, so a file reads top to bottom.
import { createHash } from 'node:crypto';
import type { TextureClass } from './glb';

/** `etc1s`: small, lossy (Basis ETC1S). `uastc`: near-lossless, about 5x larger (Basis UASTC + Zstandard). `source`: the original JPEG/PNG, untouched (no GPU-compressed texture). */
export type TextureCodec = 'etc1s' | 'uastc' | 'source';
export type ModelLod = 'game' | 'closeup';
export const CODECS: readonly TextureCodec[] = ['etc1s', 'uastc', 'source'];
export const CLASSES: readonly TextureClass[] = ['color', 'normal', 'attrib'];

export interface TextureSetting { codec: TextureCodec; /** gltfpack -tq, 1 to 10 */ quality?: number }

export interface ShipConfig {
  schema: 'gen.ship-config/0';
  textures: {
    game: Record<TextureClass, TextureSetting>;
    closeup: Record<TextureClass, TextureSetting>;
    /** Longest side in pixels (gltfpack -tl); 0 = keep. */
    maxSize?: { game?: number; closeup?: number };
    /** A smaller cap for some model files, by their path in the pack (`*` globs), e.g. wrecks: the last match wins. */
    maxSizeOverrides?: { path: string; game?: number; closeup?: number }[];
  };
  overrides: { unit?: string; lod?: ModelLod; class?: TextureClass; codec: TextureCodec; quality?: number }[];
}

export const DEFAULT_QUALITY: Record<Exclude<TextureCodec, 'source'>, number> = { etc1s: 8, uastc: 8 };

export function validateShipConfig(v: unknown): ShipConfig {
  const fail = (m: string): never => { throw new Error(`ship config: ${m}`); };
  const o = v as Partial<ShipConfig> | null;
  if (o === null || typeof o !== 'object' || o.schema !== 'gen.ship-config/0') fail('expected schema "gen.ship-config/0"');
  const t = (o as ShipConfig).textures;
  if (typeof t !== 'object' || t === null) fail('missing "textures"');
  for (const lod of ['game', 'closeup'] as const) {
    for (const cls of CLASSES) {
      const s = t[lod]?.[cls];
      if (s === undefined || !CODECS.includes(s.codec)) fail(`textures.${lod}.${cls}.codec must be one of ${CODECS.join(', ')}`);
      if (s.quality !== undefined && !(s.quality >= 1 && s.quality <= 10)) fail(`textures.${lod}.${cls}.quality must be 1 to 10`);
    }
  }
  for (const [i, r] of ((o as ShipConfig).overrides ?? []).entries()) {
    if (!CODECS.includes(r.codec)) fail(`overrides[${i}].codec must be one of ${CODECS.join(', ')}`);
    if (r.lod !== undefined && r.lod !== 'game' && r.lod !== 'closeup') fail(`overrides[${i}].lod must be game or closeup`);
    if (r.class !== undefined && !CLASSES.includes(r.class)) fail(`overrides[${i}].class must be one of ${CLASSES.join(', ')}`);
    if (r.quality !== undefined && !(r.quality >= 1 && r.quality <= 10)) fail(`overrides[${i}].quality must be 1 to 10`);
  }
  return { ...(o as ShipConfig), overrides: (o as ShipConfig).overrides ?? [] };
}

/** `*` matches any run of characters; no other pattern syntax. */
export function globMatch(pattern: string, text: string): boolean {
  const re = new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`);
  return re.test(text);
}

/** The texture size cap for one model file at one level of detail: the release's cap, lowered by the last `maxSizeOverrides` entry whose path matches (0 = keep). */
export function maxSizeFor(cfg: ShipConfig, path: string, lod: ModelLod): number {
  let size = cfg.textures.maxSize?.[lod] ?? 0;
  for (const r of cfg.textures.maxSizeOverrides ?? []) if (globMatch(r.path, path) && r[lod] !== undefined) size = r[lod]!;
  return size;
}

/** The setting for one class of one unit's models at one level of detail. */
export function resolveSetting(cfg: ShipConfig, unit: string, lod: ModelLod, cls: TextureClass): Required<TextureSetting> {
  let s: TextureSetting = cfg.textures[lod][cls];
  for (const r of cfg.overrides) {
    if (r.unit !== undefined && !globMatch(r.unit, unit)) continue;
    if (r.lod !== undefined && r.lod !== lod) continue;
    if (r.class !== undefined && r.class !== cls) continue;
    s = { codec: r.codec, ...(r.quality !== undefined ? { quality: r.quality } : s.quality !== undefined ? { quality: s.quality } : {}) };
  }
  return { codec: s.codec, quality: s.quality ?? (s.codec === 'source' ? 0 : DEFAULT_QUALITY[s.codec]) };
}

/** The settings of the three classes together, as one value (the model cache key and the report read it). */
export function resolveAll(cfg: ShipConfig, unit: string, lod: ModelLod): Record<TextureClass, Required<TextureSetting>> {
  return { color: resolveSetting(cfg, unit, lod, 'color'), normal: resolveSetting(cfg, unit, lod, 'normal'), attrib: resolveSetting(cfg, unit, lod, 'attrib') };
}

/** A configuration with every class set to one codec: the `--codec` flag and the Sabre comparison use it. `mixed` is the plan's recommendation. */
export function uniformConfig(base: ShipConfig, codec: TextureCodec | 'mixed'): ShipConfig {
  if (codec === 'mixed') return { ...base, overrides: [] };
  const all: Record<TextureClass, TextureSetting> = { color: { codec }, normal: { codec }, attrib: { codec } };
  return { ...base, textures: { ...base.textures, game: all, closeup: all }, overrides: [] };
}

export function configDigest(cfg: ShipConfig): string {
  return createHash('sha256').update(JSON.stringify(cfg)).digest('hex').slice(0, 16);
}
