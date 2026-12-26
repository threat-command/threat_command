import { field } from '@threat-command/formats';
import type { IniBlock, IniDocument, Vfs } from '@threat-command/formats';
import type { TimeOfDayV0, WaterSettingsV0, WeatherSnowV0 } from '@threat-command/packs';
import { weatherOfIniDoc } from '../skin/env/weather';
import type { Diagnostic } from '../contracts';
import { diagWarning } from '../diagnostics';
import { fromIniDiagnostic, readIni } from '../ini/iniFiles';
import { resolveTexture } from '../source/assetPaths';
import { textureKey } from '../convert/textures';
import { f32 } from './floats';

/*
 * Water.ini -> zh-skin/water.json, and a map's own `map.ini` WaterTransparency override (plan sections 3.5 and 6.2).
 * Colours are written as 0..1 floats (INI value / 255). Texture names resolve like W3D textures (localised dir, DDS
 * first) and are written under zh-skin/textures/<key>.png by the caller; here they are `textures/<key>.png` pack paths,
 * or null (with a warning) when the file is not in the game data.
 */

const TODS: readonly TimeOfDayV0[] = ['morning', 'afternoon', 'evening', 'night'];

type Rgb = [number, number, number];
type Rgba = [number, number, number, number];

/** `R:200 G:200 B:200 [A:255]` -> 0..1 floats; a missing channel is 0 (alpha: 255). */
export function parseColor(values: readonly string[], alpha: false): Rgb | null;
export function parseColor(values: readonly string[], alpha: true): Rgba | null;
export function parseColor(values: readonly string[], alpha: boolean): Rgb | Rgba | null {
  const ch: Record<string, number> = {};
  for (const v of values) {
    const m = /^([RGBA]):(\d+)$/i.exec(v);
    if (m) ch[m[1]!.toUpperCase()] = Number(m[2]);
  }
  if (ch.R === undefined && ch.G === undefined && ch.B === undefined) return null;
  const c = (k: string, d: number): number => f32((ch[k] ?? d) / 255);
  return alpha ? [c('R', 0), c('G', 0), c('B', 0), c('A', 255)] : [c('R', 0), c('G', 0), c('B', 0)];
}

const yes = (s: string | undefined, fallback: boolean): boolean => (s === undefined ? fallback : /^(yes|true|1)$/i.test(s));
const numberOf = (b: IniBlock, key: string, fallback: number): number => {
  const v = Number(field(b, key)?.values[0]);
  return Number.isFinite(v) ? v : fallback;
};

export interface WaterBuild {
  file: WaterSettingsV0;
  /** texture names (as written in the INI) the file refers to, in first-use order, that resolve in the VFS */
  textureNames: string[];
  diagnostics: Diagnostic[];
}

export function textureRef(vfs: Vfs, language: string, name: string | undefined, out: { names: string[]; diagnostics: Diagnostic[] }, what: string): string | null {
  if (name === undefined || name === '') return null;
  if (!resolveTexture(vfs, name, language)) {
    out.diagnostics.push(diagWarning('missing-water-texture', `${what}: texture ${name} is not in the game data`));
    return null;
  }
  if (!out.names.some((n) => textureKey(n) === textureKey(name))) out.names.push(name);
  return `textures/${textureKey(name)}.png`;
}

export function buildWater(doc: IniDocument | undefined, vfs: Vfs, language: string): WaterBuild {
  const out = { names: [] as string[], diagnostics: [] as Diagnostic[] };
  if (doc) for (const d of doc.diagnostics) out.diagnostics.push(fromIniDiagnostic(d));
  else out.diagnostics.push(diagWarning('missing-water-ini', 'data/ini/water.ini is not in the game data; water settings are zero'));

  const sets = {} as WaterSettingsV0['sets'];
  const zero4: Rgba = [0, 0, 0, 0];
  for (const tod of TODS) {
    const block = doc?.blocks.filter((b) => b.type.toLowerCase() === 'waterset' && b.args[0]?.toLowerCase() === tod).at(-1);
    if (!block) {
      if (doc) out.diagnostics.push(diagWarning('missing-water-set', `Water.ini has no WaterSet ${tod.toUpperCase()}`));
      sets[tod] = { skyTexture: null, waterTexture: null, diffuse: zero4, transparentDiffuse: zero4, vertexColors: [zero4, zero4, zero4, zero4], scrollPerMs: [0, 0], skyTexelsPerUnit: 0, repeatCount: 0 };
      continue;
    }
    const color4 = (key: string): Rgba => parseColor(field(block, key)?.values ?? [], true) ?? zero4;
    sets[tod] = {
      skyTexture: textureRef(vfs, language, field(block, 'SkyTexture')?.values[0], out, `WaterSet ${tod}`),
      waterTexture: textureRef(vfs, language, field(block, 'WaterTexture')?.values[0], out, `WaterSet ${tod}`),
      diffuse: color4('DiffuseColor'),
      transparentDiffuse: color4('TransparentDiffuseColor'),
      vertexColors: [color4('Vertex00Color'), color4('Vertex10Color'), color4('Vertex01Color'), color4('Vertex11Color')],
      scrollPerMs: [f32(numberOf(block, 'UScrollPerMS', 0)), f32(numberOf(block, 'VScrollPerMS', 0))],
      skyTexelsPerUnit: f32(numberOf(block, 'SkyTexelsPerUnit', 0)),
      repeatCount: f32(numberOf(block, 'WaterRepeatCount', 0)),
    };
  }

  const tb = doc?.blocks.filter((b) => b.type.toLowerCase() === 'watertransparency').at(-1);
  if (doc && !tb) out.diagnostics.push(diagWarning('missing-water-transparency', 'Water.ini has no WaterTransparency block'));
  const white: Rgb = [1, 1, 1];
  const transparency: WaterSettingsV0['transparency'] = tb
    ? {
        minOpacity: f32(numberOf(tb, 'TransparentWaterMinOpacity', 1)),
        transparentDepth: f32(numberOf(tb, 'TransparentWaterDepth', 3)),
        standingColor: parseColor(field(tb, 'StandingWaterColor')?.values ?? [], false) ?? white,
        standingTexture: textureRef(vfs, language, field(tb, 'StandingWaterTexture')?.values[0], out, 'WaterTransparency'),
        additive: yes(field(tb, 'AdditiveBlending')?.values[0], false),
        radarColor: parseColor(field(tb, 'RadarWaterColor')?.values ?? [], false) ?? [0, 0, 0],
      }
    : { minOpacity: 1, transparentDepth: 3, standingColor: white, standingTexture: null, additive: false, radarColor: [0, 0, 0] };
  return { file: { schema: 'gen.water/0', sets, transparency }, textureNames: out.names, diagnostics: out.diagnostics };
}

export async function loadWaterDoc(vfs: Vfs): Promise<IniDocument | undefined> {
  return readIni(vfs, 'data/ini/water.ini');
}

/** What a map's `map.ini` changes. Only `WaterTransparency` is imported; the other blocks are counted. */
export interface MapIniOverride {
  minOpacity: number | null;
  transparentDepth: number | null;
  color: Rgb | null;
  textureName: string | null;
  additive: boolean | null;
  /** The `Weather` block (Look milestone: snow and rain), null when the map writes none. */
  weather: WeatherSnowV0 | null;
  /** blocks of other types, by lowercase type, not imported */
  ignored: Record<string, number>;
}

export function parseMapIni(doc: IniDocument | undefined): MapIniOverride {
  const o: MapIniOverride = { minOpacity: null, transparentDepth: null, color: null, textureName: null, additive: null, weather: null, ignored: {} };
  if (!doc) return o;
  o.weather = weatherOfIniDoc(doc);
  for (const b of doc.blocks) {
    const type = b.type.toLowerCase();
    if (type === 'weather') continue;
    if (type !== 'watertransparency') {
      o.ignored[type] = (o.ignored[type] ?? 0) + 1;
      continue;
    }
    const minO = field(b, 'TransparentWaterMinOpacity');
    if (minO) o.minOpacity = f32(Number(minO.values[0]));
    const depth = field(b, 'TransparentWaterDepth');
    if (depth) o.transparentDepth = f32(Number(depth.values[0]));
    const col = field(b, 'StandingWaterColor');
    if (col) o.color = parseColor(col.values, false);
    const tex = field(b, 'StandingWaterTexture');
    if (tex?.values[0] !== undefined) o.textureName = tex.values[0];
    const add = field(b, 'AdditiveBlending');
    if (add) o.additive = yes(add.values[0], false);
  }
  return o;
}
