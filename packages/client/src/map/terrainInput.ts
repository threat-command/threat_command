// Reads a map's terrain data out of packs and decodes it into the TerrainInput that TerrainView takes
// (Milestone 3 WP-C). The PNG decoder is injectable: it defaults to @threat-command/formats decodePng (WP-A).
import { decodePng, type RawImage, type RgbaImage } from '@threat-command/formats';
import type { MapLookV0, MapV0, PackSource, TerrainTypesV0, WaterSettingsV0 } from '@threat-command/packs';
import type { TerrainInput } from './terrainView';
import { parseRivers, type RiverCourse } from './water2050';

export type DecodePng = (bytes: Uint8Array) => Promise<RawImage>;

/** An 8-bit grey, grey+alpha, RGB or RGBA PNG as RGBA8 (row 0 = top). */
export function rawToRgba(img: RawImage): RgbaImage {
  if (img.bitDepth !== 8) throw new RangeError(`expected an 8-bit image, got ${img.bitDepth}-bit`);
  const n = img.width * img.height;
  const out = new Uint8Array(n * 4);
  const d = img.data as Uint8Array;
  // Written straight into `out`, a channel layout a loop: a temporary array a pixel (`out.set([r, g, b, a], ...)`) cost seconds on a 4096 x 4096 image.
  switch (img.channels) {
    case 1: for (let i = 0, o = 0; i < n; i++, o += 4) { const g = d[i]!; out[o] = g; out[o + 1] = g; out[o + 2] = g; out[o + 3] = 255; } break;
    case 2: for (let i = 0, o = 0; i < n; i++, o += 4) { const g = d[i * 2]!; out[o] = g; out[o + 1] = g; out[o + 2] = g; out[o + 3] = d[i * 2 + 1]!; } break;
    case 3: for (let i = 0, o = 0; i < n; i++, o += 4) { out[o] = d[i * 3]!; out[o + 1] = d[i * 3 + 1]!; out[o + 2] = d[i * 3 + 2]!; out[o + 3] = 255; } break;
    default: out.set(d.subarray(0, n * 4));
  }
  return { width: img.width, height: img.height, data: out };
}

async function tryImage(pack: PackSource, path: string | null, decode: DecodePng): Promise<RgbaImage | null> {
  if (!path) return null;
  try { return rawToRgba(await decode(await pack.read(path))); } catch { return null; }
}

export interface LoadTerrainArgs {
  /** The `maps` pack (height.png, cells.png) and the skin pack (terrain textures, water and macro textures). */
  maps: PackSource;
  skin: PackSource;
  map: MapV0;
  look: MapLookV0;
  types: TerrainTypesV0;
  /** gen.water/0 from the skin; null renders without water. */
  water: WaterSettingsV0 | null;
  decode?: DecodePng;
}

/** Terrain slots whose texture cannot be read come back as null (TerrainView shows the checker and counts them missing). */
export async function loadTerrainInput(a: LoadTerrainArgs): Promise<TerrainInput> {
  const decode = a.decode ?? decodePng;
  const heightImg = await decode(await a.maps.read(a.map.heights));
  const cellsImg = await decode(await a.maps.read(a.look.cells));
  if (heightImg.bitDepth !== 8 || heightImg.channels !== 1) throw new RangeError('height.png must be 8-bit grey');
  if (cellsImg.bitDepth !== 16 || cellsImg.channels !== 4) throw new RangeError('cells.png must be 16-bit RGBA');
  const slotImages = await Promise.all(a.look.textures.map((t) => tryImage(a.skin, a.types.types.find((x) => x.id === t.type)?.texture ?? null, decode)));
  const waterTexturePath = a.look.water.texture ?? a.water?.transparency.standingTexture ?? null;
  return {
    rivers: await readRivers(a.maps, a.map.heights),
    map: a.map, look: a.look,
    heights: heightImg.data as Uint8Array,
    cells: cellsImg.data as Uint16Array,
    slotImages,
    macroImage: await tryImage(a.skin, a.look.macroTexture, decode),
    water: a.water ? { settings: a.water, texture: await tryImage(a.skin, waterTexturePath, decode) } : null,
  };
}

/** The river courses beside a map (`maps/<slug>/rivers.json`, next to the height image; the map compiler writes it only when the map has a river): null when absent or unreadable. */
export async function readRivers(maps: PackSource, heightsPath: string): Promise<RiverCourse[] | null> {
  const slash = heightsPath.lastIndexOf('/');
  const path = `${slash < 0 ? '' : heightsPath.slice(0, slash + 1)}rivers.json`;
  try {
    if (!(await maps.has(path))) return null;
    return parseRivers(JSON.parse(new TextDecoder().decode(await maps.read(path))));
  } catch {
    return null;
  }
}
