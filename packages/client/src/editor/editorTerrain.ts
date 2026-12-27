// The editor's ground (docs/plans/maps-2050.md MK-8, 5.4): the game's own TerrainView, fed from the source folder the model holds instead of from a compiled pack, and redrawn in part
// after each edit through the `updateRegion` seam. The height bytes and blend data come from `@threat-command/mapkit`'s derivation (the compiler's own), so the editor shows the ground the
// compiler will make.

import type { Scene, TransformNode } from '@babylonjs/core';
import { decodePng } from '@threat-command/formats';
import type { RgbaImage } from '@threat-command/formats';
import { cellData, cellDataRegion, heightBytes, heightBytesRegion } from '@threat-command/mapkit';
import type { MapSrcFolder, SampleBox } from '@threat-command/mapkit';
import type { MapLookV0, MapV0, PackSource, TerrainTypesV0 } from '@threat-command/packs';
import type { WorldLookUniforms } from '../look/worldLook';
import { flipRows } from '../map/terrainData';
import { rawToRgba } from '../map/terrainInput';
import { TerrainView } from '../map/terrainView';

const dec = new TextDecoder();

/** The parts of a compiled look the ground needs besides the texture list (lighting, shadow colour, macro texture); a compile of the open map supplies them. */
export type LookTemplate = Pick<MapLookV0, 'lighting' | 'macroTexture' | 'cliffUvs' | 'water'> & { shadowColor?: MapLookV0['shadowColor'] };

async function readImage(skin: PackSource, path: string | null): Promise<RgbaImage | null> {
  if (path === null || !(await skin.has(path))) return null;
  try { return rawToRgba(await decodePng(await skin.read(path))); } catch { return null; }
}

export class EditorTerrain {
  private view: TerrainView | null = null;
  /** The runtime heights and blend data the view was last given, south-first: the arrays an update patches. */
  h8: Uint8Array = new Uint8Array(0);
  cells: Uint16Array = new Uint16Array(0);
  /** The terrain types the skin offers, for the texture list's "add". */
  types: TerrainTypesV0['types'] = [];
  private loadedKey = '';

  constructor(private readonly scene: Scene, private readonly root: TransformNode, private readonly skin: PackSource, private readonly worldLook?: WorldLookUniforms) {}

  /** What a texture-list or size change needs: a different key means `load` again. */
  static keyOf(f: MapSrcFolder): string {
    const g = f.doc.grid;
    return `${g.samplesX}x${g.samplesY}:${g.border}:${f.doc.meta.timeOfDay}:${f.doc.meta.season ?? ''}:${f.doc.textures.map((t) => `${t.type}/${t.tilesAcross}`).join(',')}`;
  }

  get needsReload(): boolean { return this.view === null; }

  keyMatches(f: MapSrcFolder): boolean { return this.view !== null && this.loadedKey === EditorTerrain.keyOf(f); }

  /** Builds the ground for a folder. Replaces what was shown. */
  async load(f: MapSrcFolder, look: LookTemplate): Promise<void> {
    this.view?.dispose();
    const g = f.doc.grid;
    this.h8 = heightBytes(f);
    this.cells = cellData(f, this.h8).cells;
    const typesBytes = (await this.skin.has('terrain/types.json')) ? await this.skin.read('terrain/types.json') : null;
    const types: TerrainTypesV0 = typesBytes === null ? { schema: 'gen.terrain-types/0', types: [] } : (JSON.parse(dec.decode(typesBytes)) as TerrainTypesV0);
    this.types = types.types;
    const slotImages = await Promise.all(f.doc.textures.map((t) => readImage(this.skin, types.types.find((x) => x.id === t.type)?.texture ?? null)));
    const macroImage = await readImage(this.skin, look.macroTexture);
    const fullLook = { ...look, textures: f.doc.textures.map((t) => ({ type: t.type, tilesAcross: t.tilesAcross })), timeOfDay: f.doc.meta.timeOfDay, cliffUvs: [] } as unknown as MapLookV0;
    const map = { grid: { samplesX: g.samplesX, samplesY: g.samplesY, cellSize: 10, heightStep: 0.625, border: g.border }, waterAreas: [] } as unknown as MapV0;
    const view = new TerrainView(this.scene, this.root, this.worldLook);
    view.load({
      map, look: fullLook, heights: flipRows(this.h8 as Uint8Array<ArrayBuffer>, g.samplesX, g.samplesY), cells: flipRows(this.cells as Uint16Array<ArrayBuffer>, (g.samplesX - 1) * 4, g.samplesY - 1),
      slotImages, macroImage, water: null, ...(f.doc.meta.season === undefined ? {} : { season: { id: f.doc.meta.season, mask: null } }),
    });
    this.view = view;
    this.loadedKey = EditorTerrain.keyOf(f);
  }

  /** Redraws what a raster edit changed. */
  update(f: MapSrcFolder, box: SampleBox, layer: 'height' | 'paint'): number {
    if (this.view === null) return 0;
    if (layer === 'height') heightBytesRegion(f, box, this.h8);
    cellDataRegion(f, this.h8, box, this.cells);
    return this.view.updateRegion({ box, heights: this.h8, cells: this.cells });
  }

  get snapshot(): ReturnType<TerrainView['snapshot']> | null { return this.view === null ? null : this.view.snapshot(); }

  dispose(): void {
    this.view?.dispose();
    this.view = null;
  }
}
