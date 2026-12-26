import type { RawMap } from '@threat-command/formats';
import { CELL_NONE, encodeCell } from '@threat-command/packs';
import type { CellLayer } from '@threat-command/packs';
import type { Diagnostic } from '../contracts';
import { blendShape } from './blendShapes';
import { f32 } from './floats';
import { LimitedDiagnostics } from './limitedDiagnostics';

/*
 * Terrain cells (plan sections 3.4 and 6.3): one cells.png pixel per cell, see @threat-command/packs cellCodec.
 *
 * A cell (x, y) is the square between height samples (x, y) and (x+1, y+1); (x, y) is the index into the full grid,
 * border included, so ndx = y * samplesX + x as in EA. Rows of the result run north to south.
 */

export interface TextureSlot { name: string; tilesAcross: number; /** the class has a `Terrain` definition */ defined: boolean }
export interface CliffUv { slot: number; uv: [number, number, number, number, number, number, number, number] }
export interface CellStats {
  cells: number;
  /** cells whose base, blend or three-way tile is not the tile world-position tiling would pick */
  nonPositional: number;
  /** cells (layers) that refer to a class with no `Terrain` definition, or to a tile in no class */
  undefinedClass: number;
  blendCells: number;
  extraCells: number;
  edgeClassBlends: number;
  geomFlips: number;
  /** cells with a non-zero cliff-info index, and the part of them whose cliff entry matches a tile of the cell */
  cliffInfoCells: number;
  cliffMappedCells: number;
}
export interface CellsResult {
  /** cells across and down (samples - 1) */
  width: number;
  height: number;
  /** RGBA16, `width * height` pixels, row 0 = the northernmost cell row */
  pixels: Uint16Array;
  textures: TextureSlot[];
  cliffUvs: CliffUv[];
  stats: CellStats;
  diagnostics: Diagnostic[];
}

// `WorldHeightMap::getUVForTileIndex`'s old stretch adjustment (DO_OLD_UV is defined in EA's build).
const HEIGHT_SCALE = 0.0625; // MAP_HEIGHT_SCALE / MAP_XY_FACTOR
const STRETCH_LIMIT = 1.5;
const TALL_STRETCH_LIMIT = 2;
const DIAMOND_STRETCH_LIMIT = Math.fround(2.4);

export function convertCells(raw: RawMap, isDefined: (className: string) => boolean): CellsResult {
  const hm = raw.heightMap;
  const bt = raw.blendTiles;
  const w = hm.width;
  const h = hm.height;
  const cw = w - 1;
  const ch = h - 1;
  const diags = new LimitedDiagnostics();
  const stats: CellStats = { cells: cw * ch, nonPositional: 0, undefinedClass: 0, blendCells: 0, extraCells: 0, edgeClassBlends: 0, geomFlips: 0, cliffInfoCells: 0, cliffMappedCells: 0 };

  const classes = bt.textureClasses;
  const textures: TextureSlot[] = classes.map((c) => ({ name: c.name, tilesAcross: c.width, defined: isDefined(c.name) }));
  if (classes.length > 255) diags.add('error', 'too-many-texture-classes', `the map has ${classes.length} texture classes; the cell format holds 255`);

  // Tile index -> class, first class in file order wins (EA scans the classes in order).
  let maxTile = -1;
  for (const c of classes) if (c.firstTile >= 0) maxTile = Math.max(maxTile, c.firstTile + c.numTiles - 1);
  const classOfTileTable = new Int16Array(maxTile + 1).fill(-1);
  classes.forEach((c, i) => {
    if (c.firstTile < 0) return;
    for (let t = c.firstTile; t < c.firstTile + c.numTiles; t++) if (classOfTileTable[t] === -1) classOfTileTable[t] = i;
  });
  const classOfTile = (t: number): number => (t >= 0 && t <= maxTile ? classOfTileTable[t]! : -1);

  const warnedClass = new Set<number>();
  const where = (x: number, y: number): string => `cell (${x}, ${y})`;

  /** The slot a tile shows as, or CELL_NONE with a diagnostic: no class, a class without a definition, or a non-positional tile. */
  const slotOf = (tileNdx: number, x: number, y: number, layer: string): number => {
    const cls = classOfTile(tileNdx >> 2);
    if (cls < 0) {
      stats.undefinedClass++;
      diags.add('error', 'tile-without-class', `${where(x, y)} ${layer} tile ${tileNdx >> 2} belongs to no texture class`);
      return CELL_NONE;
    }
    const c = classes[cls]!;
    const W = Math.max(1, c.width);
    const expected = ((c.firstTile + ((x >> 1) % W) + ((y >> 1) % W) * W) << 2) | (x & 1) | ((y & 1) << 1);
    if (tileNdx !== expected) {
      stats.nonPositional++;
      diags.add('error', 'non-positional-cell', `${where(x, y)} ${layer} tile ${tileNdx} is not the tile world-position tiling picks (${expected}) in class ${c.name}`);
      return CELL_NONE;
    }
    if (!textures[cls]!.defined) {
      stats.undefinedClass++;
      if (!warnedClass.has(cls)) {
        warnedClass.add(cls);
        diags.add('warning', 'undefined-terrain-class', `texture class ${c.name} has no Terrain definition; its cells render without a texture (first at ${where(x, y)})`);
      }
      return CELL_NONE;
    }
    return cls;
  };

  const heightAt = (x: number, y: number): number => hm.data[y * w + x]!;

  /** `getUVForTileIndex` (cliff info, then the old stretch adjustment): does EA stretch this cell's texture? */
  const stretched = (x: number, y: number, tileNdx: number): boolean => {
    const ndx = y * w + x;
    const ci = bt.cliffInfoNdx[ndx]!;
    if (ci > 0 && ci < bt.cliffInfo.length) {
      const c1 = classOfTile(tileNdx >> 2);
      if (c1 >= 0) {
        const c = classes[c1]!;
        const t2 = bt.cliffInfo[ci]!.tileIndex >> 2;
        if (t2 >= c.firstTile && t2 < c.firstTile + c.numTiles) return bt.cliffInfo[ci]!.flip !== 0;
      }
    }
    if (classOfTile(tileNdx >> 2) < 0) return false; // missing texture
    if (ndx < hm.data.length - w - 1) {
      const h0 = hm.data[ndx]!;
      const h1 = hm.data[ndx + 1]!;
      const h2 = hm.data[ndx + w + 1]!;
      const h3 = hm.data[ndx + w]!;
      const minH = Math.min(h0, h1, h2, h3);
      const maxH = Math.max(h0, h1, h2, h3);
      const deltaH = maxH - minH;
      const belowLimit = minH + Math.trunc((2 * deltaH + 1) / 3);
      const aboveLimit = minH + Math.trunc((deltaH + 1) / 3);
      let below = 0;
      let above = 0;
      for (const v of [h0, h1, h2, h3]) {
        if (v < belowLimit) below++;
        if (v > aboveLimit) above++;
      }
      if (deltaH * HEIGHT_SCALE < STRETCH_LIMIT) return false;
      // (EA also looks the class up here and gives up when there is none; classOfTile above covers that.)
      if (above !== 1 && below !== 1 && (above !== 2 || below !== 2)) {
        if (deltaH * HEIGHT_SCALE < DIAMOND_STRETCH_LIMIT) return false; // diamond shaped, not stretched enough
      }
      if (below === 1 || above > below) return true;
      if (above === 1 || below > above) return true;
      if (deltaH * HEIGHT_SCALE < TALL_STRETCH_LIMIT) return false; // two up, two down
    }
    return true;
  };

  const cliffUvs: CliffUv[] = [];
  const cliffRemap = new Map<number, number>();
  const pixels = new Uint16Array(cw * ch * 4);

  for (let y = 0; y < ch; y++) {
    const rowOut = (ch - 1 - y) * cw; // north first
    for (let x = 0; x < cw; x++) {
      const ndx = y * w + x;
      const baseTile = bt.tileNdx[ndx]!;
      const base = slotOf(baseTile, x, y, 'base');

      // Blend layer
      let blend: CellLayer | null = null;
      let blendTile = -1;
      let descFlip = false;
      const bi = bt.blendTileNdx[ndx]!;
      if (bi !== 0) {
        const d = bt.blendedTiles[bi];
        if (!d) {
          diags.add('error', 'bad-blend-index', `${where(x, y)} refers to blend descriptor ${bi}, which does not exist`);
        } else {
          blendTile = d.blendNdx;
          const s = blendShape(d);
          if (s.edgeClass) {
            stats.edgeClassBlends++;
            diags.add('error', 'edge-class-blend', `${where(x, y)} uses a custom blend edge class (${d.customBlendEdgeClass}), which is not imported; the blend is left out`);
          } else if (s.corners === 0) {
            diags.add('warning', 'empty-blend', `${where(x, y)} blend descriptor ${bi} sets no shape flag; the blend is left out`);
          } else {
            descFlip = s.flip;
            blend = { slot: slotOf(d.blendNdx, x, y, 'blend'), corners: s.corners, flip: s.flip };
            stats.blendCells++;
          }
        }
      }

      // Three-way layer
      let extra: CellLayer | null = null;
      let extraTile = -1;
      const ei = bt.extraBlendTileNdx[ndx]!;
      if (ei !== 0) {
        const d = bt.blendedTiles[ei];
        if (!d) {
          diags.add('error', 'bad-blend-index', `${where(x, y)} refers to three-way descriptor ${ei}, which does not exist`);
        } else {
          extraTile = d.blendNdx;
          const s = blendShape(d);
          if (s.edgeClass) {
            stats.edgeClassBlends++;
            diags.add('error', 'edge-class-blend', `${where(x, y)} uses a custom blend edge class (${d.customBlendEdgeClass}) in the three-way layer; the blend is left out`);
          } else if (s.corners === 0) {
            diags.add('warning', 'empty-blend', `${where(x, y)} three-way descriptor ${ei} sets no shape flag; the blend is left out`);
          } else {
            extra = { slot: slotOf(d.blendNdx, x, y, 'three-way'), corners: s.corners, flip: s.flip };
            stats.extraCells++;
          }
        }
      }

      // Triangle split of the mesh: the descriptor's flip, or EA's height rule when the cell's texture is stretched.
      const baseDrawnTile = blendTile >= 0 ? blendTile : baseTile;
      let geomFlip = blendTile >= 0 ? descFlip : false;
      if (stretched(x, y, baseDrawnTile)) {
        geomFlip = Math.abs(heightAt(x, y) - heightAt(x + 1, y + 1)) > Math.abs(heightAt(x + 1, y) - heightAt(x, y + 1));
      }
      if (geomFlip) stats.geomFlips++;

      // Cliff UVs
      let cliff = 0;
      const ci = bt.cliffInfoNdx[ndx]!;
      if (ci > 0 && ci < bt.cliffInfo.length) {
        stats.cliffInfoCells++;
        const entry = bt.cliffInfo[ci]!;
        const ecls = classOfTile(entry.tileIndex >> 2);
        const cellClasses = [classOfTile(baseTile >> 2), blendTile >= 0 ? classOfTile(blendTile >> 2) : -1, extraTile >= 0 ? classOfTile(extraTile >> 2) : -1];
        if (ecls >= 0 && cellClasses.includes(ecls)) {
          let mapped = cliffRemap.get(ci);
          if (mapped === undefined) {
            const W = Math.max(1, classes[ecls]!.width);
            const k = 32 / W;
            const uv = entry.uv.map((v, i) => f32(i % 2 === 0 ? v * k : 1 + v * k)) as CliffUv['uv'];
            cliffUvs.push({ slot: ecls, uv });
            mapped = cliffUvs.length;
            cliffRemap.set(ci, mapped);
          }
          cliff = mapped;
          stats.cliffMappedCells++;
        }
      }

      const [r, g, b, a] = encodeCell({ base, geomFlip, blend, extra, cliff });
      const o = (rowOut + x) * 4;
      pixels[o] = r; pixels[o + 1] = g; pixels[o + 2] = b; pixels[o + 3] = a;
    }
  }

  return { width: cw, height: ch, pixels, textures, cliffUvs, stats, diagnostics: diags.finish() };
}
