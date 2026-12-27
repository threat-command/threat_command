// TerrainView: terrain plus water for one map (Milestone 3 plan 6.5, WP-C). Everything arrives decoded in a
// TerrainInput (see terrainInput.ts for the helper that reads and decodes it from packs), so this file has no I/O.
import {
  Constants, Mesh, Quaternion, RawTexture, TransformNode, VertexBuffer, VertexData,
  type Scene,
} from '@babylonjs/core';
import { decodeCell } from '@threat-command/packs';
import type { RgbaImage } from '@threat-command/formats';
import type { MapLookV0, MapV0, WaterSettingsV0 } from '@threat-command/packs';
import { terrainLighting, terrainVertexColors, terrainVertexColorsInto } from './lighting';
import { MAP_HEIGHT_SCALE } from './placement';
import type { TerrainLighting } from './lighting';
import { buildTerrainPatch, buildTerrainPatches, PATCH_CELLS } from './terrainMesh';
import type { TerrainGridSpec, TerrainPatchData } from './terrainMesh';
import { createFloatTexture, createTerrainMaterial } from './terrainMaterial';
import { flipRows, packCells, packCliffs, packHeightTexels, packSlotInfo, MAX_SLOTS } from './terrainData';
import { createTerrainTextureArray, packTextureLayers } from './textureArray';
import { reliefLayerOfSlots, withReliefLayers, type EnvGroundInput } from './envGround';
import { WaterView, type WaterSnapshot, type WaterStyle } from './water';
import type { RiverCourse } from './water2050';
import type { WorldLookUniforms } from '../look/worldLook';
import { groundLevels, seasonTake, type SeasonId } from '../look/season';
import type { SeasonMask } from './seasonMask';

/** The decoded data TerrainView needs. Row order of `heights` and `cells` is the PNG order: north first. */
export interface TerrainInput {
  map: MapV0;
  look: MapLookV0;
  /** map.grid.samplesX * samplesY height bytes (height.png). */
  heights: Uint8Array;
  /** (samplesX - 1) * (samplesY - 1) RGBA16 values (cells.png). */
  cells: Uint16Array;
  /** One image per look.textures slot; null when the texture could not be found (the slot shows a checker). */
  slotImages: (RgbaImage | null)[];
  /** The macro (light map) texture, multiplied over the terrain at world UV / 315; null disables it. */
  macroImage: RgbaImage | null;
  /** Water settings and the standing-water texture; null draws the terrain only. */
  water: { settings: WaterSettingsV0; texture: RgbaImage | null } | null;
  /** The river courses beside the map (`rivers.json`, `gen.map-rivers/0`): the 2050 water look's flow. Absent or null: none. */
  rivers?: RiverCourse[] | null;
  /** The ground relief of the 2050 environment look proof (normal and height pictures for three types); absent: the ground is drawn as before. */
  envGround?: EnvGroundInput;
  /** The season the ground and the water are drawn in, with what stands over the ground (seasonMask.ts). Absent: summer, the ground as it always was. */
  season?: { id: SeasonId; mask: SeasonMask | null };
}

export interface TerrainSnapshot {
  cells: number;
  samples: [number, number];
  patches: number;
  patchCells: number;
  textureSlots: number;
  missingSlots: number;
  layerSize: number;
  blendCells: number;
  extraCells: number;
  cliffCells: number;
  /** Cells that reference no texture class (CELL_NONE) and show the placeholder. */
  placeholderCells: number;
  flippedCells: number;
  timeOfDay: string;
  /** Map water areas, and the part of them WaterView drew. */
  waterAreas: number;
  waterAreasDrawn: number;
  water: WaterSnapshot | null;
  buildMs: number;
}

/**
 * The node every map object hangs under. EA world space is Z-up (x east, y north); the scene is Y-up and right-handed,
 * so this root is rotated -90 degrees about X, the same rotation the unit glb roots carry.
 */
export function createMapRoot(scene: Scene): TransformNode {
  const root = new TransformNode('mapRoot', scene);
  const s = Math.SQRT1_2;
  root.rotationQuaternion = new Quaternion(-s, 0, 0, s);
  return root;
}

/** What the map editor hands `TerrainView.updateRegion` after an edit (MK-8): the samples that changed and the whole current grids, south-first. */
export interface TerrainRegionUpdate {
  /** Height samples that changed, inclusive. */
  box: { x0: number; y0: number; x1: number; y1: number };
  /** `samplesX * samplesY` height bytes, south-first. */
  heights: Uint8Array;
  /** `(samplesX - 1) * (samplesY - 1)` RGBA16 values per cell, south-first (four per cell). */
  cells: Uint16Array;
}

/** What `load` keeps so that part of the terrain can be redrawn without building it again. */
interface LiveTerrain {
  spec: TerrainGridSpec;
  lighting: TerrainLighting;
  heights: Uint8Array;
  colors: Float32Array;
  texels: Float32Array;
  flips: Uint8Array;
  patches: TerrainPatchData[];
  cellsTex: RawTexture;
  /** The vertex colours' alpha holds the slope (a map with a season). */
  slope: boolean;
}

export class TerrainView {
  readonly water: WaterView;
  private live: LiveTerrain | null = null;
  private meshes: Mesh[] = [];
  private textures: { dispose(): void }[] = [];
  private material: { dispose(): void } | null = null;
  private snap: TerrainSnapshot | null = null;

  /** `waterStyle`: the look of the map's water ('zh', EA's, unless the game asks for the 2050 one). */
  constructor(private readonly scene: Scene, private readonly root: TransformNode, private readonly worldLook?: WorldLookUniforms, private readonly waterStyle: WaterStyle = 'zh') {
    this.water = new WaterView(scene, root, worldLook);
  }

  /** Builds the terrain meshes, materials and (when `input.water` is set) the water. Replaces anything loaded before. */
  load(input: TerrainInput): TerrainSnapshot {
    const started = performance.now();
    this.dispose();
    const { map, look } = input;
    const { samplesX, samplesY, border } = map.grid;
    if (look.textures.length > MAX_SLOTS) throw new RangeError(`map uses ${look.textures.length} texture slots, the format allows ${MAX_SLOTS}`);
    const cellsX = samplesX - 1;
    const cellsY = samplesY - 1;

    const heightsSouth = flipRows(input.heights, samplesX, samplesY);
    const packed = packCells(input.cells, cellsX, cellsY);
    const lighting = terrainLighting(look.lighting[look.timeOfDay].terrain);
    const season = input.season === undefined || input.season.id === 'summer' ? null : { id: input.season.id, mask: input.season.mask };
    const colors = terrainVertexColors(heightsSouth, samplesX, samplesY, lighting, season !== null);
    const patches = buildTerrainPatches({ samplesX, samplesY, border }, heightsSouth, packed.flips, colors);

    const layers = packTextureLayers(input.slotImages.length >= look.textures.length ? input.slotImages : [...input.slotImages, ...new Array(look.textures.length - input.slotImages.length).fill(null)]);
    const terrainTex = createTerrainTextureArray(this.scene, layers);
    const cellsTex = createFloatTexture(this.scene, packed.texels, cellsX, cellsY);
    const cliffs = packCliffs(look.cliffUvs);
    const cliffsTex = createFloatTexture(this.scene, cliffs.texels, cliffs.width, cliffs.height);
    const present = look.textures.map((_, i) => !layers.missing.includes(i));
    const reliefLayers = input.envGround === undefined ? [] : reliefLayerOfSlots(look.textures, input.envGround.types);
    const slotInfoTex = createFloatTexture(this.scene, withReliefLayers(packSlotInfo(look.textures, present, season === null ? undefined : (t) => seasonTake(season.id, t)), reliefLayers), MAX_SLOTS, 1);
    // the relief array: a few small layers, mipmapped like the colours; bound as a stand-in (the colour array) wherever the ground has none
    const reliefTex = input.envGround !== undefined && reliefLayers.some((l) => l >= 0) ? createTerrainTextureArray(this.scene, packTextureLayers(input.envGround.layers, 512)) : null;
    let macroTex: RawTexture | null = null;
    if (input.macroImage) {
      macroTex = RawTexture.CreateRGBATexture(input.macroImage.data, input.macroImage.width, input.macroImage.height, this.scene, true, false, Constants.TEXTURE_TRILINEAR_SAMPLINGMODE);
      macroTex.wrapU = Constants.TEXTURE_WRAP_ADDRESSMODE;
      macroTex.wrapV = Constants.TEXTURE_WRAP_ADDRESSMODE;
      macroTex.anisotropicFilteringLevel = 4;
    }
    this.textures.push(terrainTex, cellsTex, cliffsTex, slotInfoTex);
    if (reliefTex) this.textures.push(reliefTex);
    if (macroTex) this.textures.push(macroTex);

    let maskTex: RawTexture | null = null;
    if (season !== null) {
      const m = season.mask ?? { data: new Uint8Array(1), width: 1, height: 1 };
      maskTex = RawTexture.CreateRTexture(m.data, m.width, m.height, this.scene, false, false, Constants.TEXTURE_BILINEAR_SAMPLINGMODE);
      maskTex.wrapU = Constants.TEXTURE_CLAMP_ADDRESSMODE;
      maskTex.wrapV = Constants.TEXTURE_CLAMP_ADDRESSMODE;
      this.textures.push(maskTex);
    }

    const mat = createTerrainMaterial(this.scene, {
      terrain: terrainTex, cells: cellsTex, cliffs: cliffsTex, slotInfo: slotInfoTex, macro: macroTex,
      cellCount: [cellsX, cellsY], border, layerCount: look.textures.length,
      ...(reliefTex !== null && input.envGround !== undefined ? { relief: { texture: reliefTex, sun: input.envGround.sun } } : {}),
      ...(season === null || maskTex === null ? {} : { season: { id: season.id, mask: maskTex, world: [(cellsX - 2 * border) * 10, (cellsY - 2 * border) * 10] as const, levels: groundLevels(heightsSouth, samplesX, samplesY, border, MAP_HEIGHT_SCALE) } }),
    }, this.worldLook);
    this.material = mat;

    this.live = { spec: { samplesX, samplesY, border }, lighting, heights: heightsSouth, colors, texels: packed.texels, flips: packed.flips, patches, cellsTex, slope: season !== null };
    patches.forEach((p, n) => {
      const mesh = new Mesh(`terrain_${n}`, this.scene);
      const vd = new VertexData();
      vd.positions = p.positions;
      vd.colors = p.colors;
      vd.indices = p.indices;
      // updatable: the map editor redraws the patches an edit touched (updateRegion)
      vd.applyToMesh(mesh, true);
      mesh.material = mat;
      mesh.parent = this.root;
      mesh.isPickable = false;
      this.meshes.push(mesh);
    });

    let water: WaterSnapshot | null = null;
    if (input.water && map.waterAreas.length > 0) {
      const heightTex = createFloatTexture(this.scene, packHeightTexels(heightsSouth), samplesX, samplesY);
      this.textures.push(heightTex);
      this.water.load({
        areas: map.waterAreas, look, settings: input.water.settings, texture: input.water.texture,
        grid: { samplesX, samplesY, border }, heightTexture: heightTex, cellsTexture: cellsTex,
        style: this.waterStyle, heights: heightsSouth, rivers: input.rivers ?? [], ...(season === null ? {} : { season: season.id }),
      });
      water = this.water.snapshot();
    }

    this.snap = {
      cells: packed.stats.cells,
      samples: [samplesX, samplesY],
      patches: patches.length,
      patchCells: PATCH_CELLS,
      textureSlots: look.textures.length,
      missingSlots: layers.missing.length,
      layerSize: layers.size,
      blendCells: packed.stats.blend,
      extraCells: packed.stats.extra,
      cliffCells: packed.stats.cliff,
      placeholderCells: packed.stats.none,
      flippedCells: packed.stats.flipped,
      timeOfDay: look.timeOfDay,
      waterAreas: map.waterAreas.length,
      waterAreasDrawn: water?.drawn ?? 0,
      water,
      buildMs: performance.now() - started,
    };
    return this.snap;
  }

  /**
   * Redraws what an edit changed, without building the terrain again (docs/plans/maps-2050.md 5.4): the heights and vertex light of the box grown by one sample, the blend data of the
   * cells it touches, and the 64 x 64 cell patches that contain them. Returns the number of patches rebuilt. The texture list and the grid size cannot change here: `load` again.
   */
  updateRegion(u: TerrainRegionUpdate): number {
    const live = this.live;
    if (live === null) throw new Error('no terrain loaded');
    const { samplesX, samplesY } = live.spec;
    const cellsX = samplesX - 1;
    const cellsY = samplesY - 1;
    if (u.heights.length !== samplesX * samplesY || u.cells.length !== cellsX * cellsY * 4) throw new RangeError('the grids do not match the loaded terrain');
    const clampI = (v: number, hi: number): number => Math.min(hi, Math.max(0, v));
    const g = { x0: clampI(u.box.x0 - 1, samplesX - 1), y0: clampI(u.box.y0 - 1, samplesY - 1), x1: clampI(u.box.x1 + 1, samplesX - 1), y1: clampI(u.box.y1 + 1, samplesY - 1) };
    for (let j = g.y0; j <= g.y1; j++) live.heights.set(u.heights.subarray(j * samplesX + g.x0, j * samplesX + g.x1 + 1), j * samplesX + g.x0);
    // the light of a sample depends on its neighbours, so the ring is recomputed too
    terrainVertexColorsInto(live.colors, live.heights, samplesX, samplesY, live.lighting, g, live.slope);
    // cells that have a changed corner (the box grown by one sample) and their blend data
    const c = { x0: clampI(g.x0 - 1, cellsX - 1), y0: clampI(g.y0 - 1, cellsY - 1), x1: clampI(g.x1, cellsX - 1), y1: clampI(g.y1, cellsY - 1) };
    for (let j = c.y0; j <= c.y1; j++) {
      for (let i = c.x0; i <= c.x1; i++) {
        const k = (j * cellsX + i) * 4;
        for (let n = 0; n < 4; n++) live.texels[k + n] = u.cells[k + n]!;
        live.flips[j * cellsX + i] = decodeCell(u.cells[k]!, u.cells[k + 1]!, u.cells[k + 2]!, u.cells[k + 3]!).geomFlip ? 1 : 0;
      }
    }
    live.cellsTex.update(live.texels);
    let rebuilt = 0;
    live.patches.forEach((p, n) => {
      if (p.cellX0 > c.x1 || p.cellX0 + p.cellsX - 1 < c.x0 || p.cellY0 > c.y1 || p.cellY0 + p.cellsY - 1 < c.y0) return;
      const next = buildTerrainPatch(live.spec, live.heights, live.flips, live.colors, p.cellX0, p.cellY0, p.cellsX, p.cellsY);
      live.patches[n] = next;
      const mesh = this.meshes[n];
      if (mesh === undefined) return;
      mesh.updateVerticesData(VertexBuffer.PositionKind, next.positions);
      mesh.updateVerticesData(VertexBuffer.ColorKind, next.colors);
      mesh.updateIndices(next.indices);
      mesh.refreshBoundingInfo();
      rebuilt++;
    });
    return rebuilt;
  }

  snapshot(): TerrainSnapshot {
    if (!this.snap) throw new Error('no terrain loaded');
    return { ...this.snap, water: this.water.snapshot() };
  }

  dispose(): void {
    this.water.dispose();
    for (const m of this.meshes) m.dispose();
    this.meshes = [];
    this.material?.dispose();
    this.material = null;
    for (const t of this.textures) t.dispose();
    this.textures = [];
    this.snap = null;
    this.live = null;
  }
}
