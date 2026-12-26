import { field } from '@threat-command/formats';
import type { IniDocument, Vfs } from '@threat-command/formats';
import type { TerrainTypesV0 } from '@threat-command/packs';
import type { Diagnostic } from '../contracts';
import { diagWarning } from '../diagnostics';
import { fromIniDiagnostic, readIni } from '../ini/iniFiles';

/*
 * Terrain.ini -> zh-skin/terrain/types.json (plan section 6.2).
 *
 * EA (`INI::parseTerrain`, TerrainTypes.cpp): `Terrain <name>` finds the entry of that name or creates one that is a copy
 * of `DefaultTerrain`, then parses the block's fields over it. So a repeated block overlays the earlier one field by field,
 * and the last value of a field wins. Default/Terrain.ini loads before Terrain.ini. Names compare case-sensitively there
 * (`AsciiString ==`); the lookup helper below tries the exact name first and falls back to a case-insensitive match.
 */

/** `terrainTypeNames[]` in TerrainTypes.h, in enum order. */
export const TERRAIN_CLASS_TOKENS: readonly string[] = [
  'NONE', 'DESERT_1', 'DESERT_2', 'DESERT_3', 'EASTERN_EUROPE_1', 'EASTERN_EUROPE_2', 'EASTERN_EUROPE_3', 'SWISS_1', 'SWISS_2', 'SWISS_3',
  'SNOW_1', 'SNOW_2', 'SNOW_3', 'DIRT', 'GRASS', 'TRANSITION', 'ROCK', 'SAND', 'CLIFF', 'WOOD', 'BLEND_EDGE', 'DESERT_LIVE', 'DESERT_DRY',
  'SAND_ACCENT', 'BEACH_TROPICAL', 'BEACH_PARK', 'MOUNTAIN_RUGGED', 'GRASS_COBBLESTONE', 'GRASS_ACCENT', 'RESIDENTIAL', 'SNOW_RUGGED',
  'SNOW_FLAT', 'FIELD', 'ASPHALT', 'CONCRETE', 'CHINA', 'ROCK_ACCENT', 'URBAN',
];

/** `DESERT_LIVE` -> `desertLive`, `EASTERN_EUROPE_2` -> `easternEurope2`. */
export function classNameOf(token: string): string {
  return token.toLowerCase().split('_').map((p, i) => (i === 0 || p === '' ? p : p[0]!.toUpperCase() + p.slice(1))).join('');
}

export interface TerrainDef {
  name: string;
  /** file name as written, e.g. 'TTGrasRock01a.tga' */
  texture: string;
  classToken: string;
  blendEdges: boolean;
  restrictConstruction: boolean;
}

const yes = (s: string | undefined, fallback: boolean): boolean => (s === undefined ? fallback : /^(yes|true|1)$/i.test(s));

export function parseTerrainDocs(docs: readonly IniDocument[]): { defs: TerrainDef[]; diagnostics: Diagnostic[] } {
  const diagnostics: Diagnostic[] = [];
  const byName = new Map<string, TerrainDef>();
  const order: TerrainDef[] = [];
  const builtin: TerrainDef = { name: 'DefaultTerrain', texture: '', classToken: 'NONE', blendEdges: false, restrictConstruction: false };
  for (const doc of docs) {
    for (const d of doc.diagnostics) diagnostics.push(fromIniDiagnostic(d));
    for (const block of doc.blocks) {
      if (block.type.toLowerCase() !== 'terrain') continue;
      const name = block.args[0];
      if (name === undefined) {
        diagnostics.push(diagWarning('terrain-without-name', 'Terrain block has no name', { file: doc.file, line: block.line }));
        continue;
      }
      let def = byName.get(name);
      if (!def) {
        const dflt = byName.get('DefaultTerrain') ?? builtin;
        def = { ...dflt, name };
        byName.set(name, def);
        order.push(def);
      }
      const tex = field(block, 'Texture')?.values[0];
      if (tex !== undefined) def.texture = tex;
      const cls = field(block, 'Class')?.values[0];
      if (cls !== undefined) {
        def.classToken = cls.toUpperCase();
        if (!TERRAIN_CLASS_TOKENS.includes(def.classToken)) {
          diagnostics.push(diagWarning('unknown-terrain-class', `Terrain ${name}: Class ${cls} is not a known terrain class`, { file: doc.file, line: block.line }));
        }
      }
      def.blendEdges = yes(field(block, 'BlendEdges')?.values[0], def.blendEdges);
      def.restrictConstruction = yes(field(block, 'RestrictConstruction')?.values[0], def.restrictConstruction);
    }
  }
  return { defs: order, diagnostics };
}

export async function loadTerrainDocs(vfs: Vfs): Promise<IniDocument[]> {
  const docs: IniDocument[] = [];
  for (const path of ['data/ini/default/terrain.ini', 'data/ini/terrain.ini']) {
    const doc = await readIni(vfs, path);
    if (doc) docs.push(doc);
  }
  return docs;
}

/** Exact name first, then case-insensitive (EA compares exactly; map files are consistent with the INI in stock). */
export function findTerrain(defs: readonly TerrainDef[], name: string): TerrainDef | undefined {
  return defs.find((d) => d.name === name) ?? defs.find((d) => d.name.toLowerCase() === name.toLowerCase());
}

/** Lowercase file stem: `TTGrasRock01a.tga` -> `ttgrasrock01a`. */
export const textureStem = (file: string): string => file.replace(/^.*[\\/]/, '').replace(/\.[^.]*$/, '').toLowerCase();

/** Pack path (inside zh-skin) of a terrain texture's PNG. */
export const terrainPngPath = (texture: string): string => `terrain/${textureStem(texture)}.png`;

/** VFS key of a terrain texture: terrain textures resolve from `art/terrain/<texture>` only (no localised or DDS lookup). */
export const terrainVfsKey = (texture: string): string => `art/terrain/${texture.replace(/^.*[\\/]/, '').toLowerCase()}`;

/** Width of a TGA from its header (bytes 12-13, little endian). */
export function tgaWidth(bytes: Uint8Array): number {
  return bytes.length >= 14 ? bytes[12]! | (bytes[13]! << 8) : 0;
}

export interface TerrainTypesBuild {
  file: TerrainTypesV0;
  /** skin-relative PNG path -> the VFS key of the TGA it is made from; only textures that exist */
  textures: Map<string, string>;
  diagnostics: Diagnostic[];
}

/** `tilesAcross` per type needs the TGA width, which is read from the VFS (headers only matter, the bytes are not decoded). */
export async function buildTerrainTypes(vfs: Vfs, defs: readonly TerrainDef[], tgaSize?: (vfsKey: string) => Promise<number>): Promise<TerrainTypesBuild> {
  const diagnostics: Diagnostic[] = [];
  const textures = new Map<string, string>();
  const widthOf = tgaSize ?? (async (key: string): Promise<number> => tgaWidth(await vfs.read(key)));
  const types: TerrainTypesV0['types'] = [];
  for (const d of [...defs].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
    const key = d.texture === '' ? undefined : terrainVfsKey(d.texture);
    const found = key !== undefined && vfs.get(key) !== undefined;
    let tilesAcross = 0;
    if (found) {
      tilesAcross = Math.min(10, Math.floor((await widthOf(key)) / 64));
      textures.set(terrainPngPath(d.texture), key);
    } else {
      diagnostics.push(diagWarning('missing-terrain-texture', `Terrain ${d.name}: texture ${d.texture === '' ? '(none)' : d.texture} is not in the game data`));
    }
    types.push({
      id: `zh.${d.name}`,
      texture: found ? terrainPngPath(d.texture) : null,
      tilesAcross,
      className: classNameOf(d.classToken),
      blendEdges: d.blendEdges,
      restrictConstruction: d.restrictConstruction,
    });
  }
  return { file: { schema: 'gen.terrain-types/0', types }, textures, diagnostics };
}
