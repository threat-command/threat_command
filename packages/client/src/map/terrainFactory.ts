// The real terrain for a loaded map: WP-C's TerrainView (and its WaterView) fed from the map and skin packs, or the flat
// height-shaded placeholder when the map has no cell image (synthetic maps). Shared by the viewer's MapView and the game's
// MapLayer; it only needs a Babylon scene, not the viewer's own scene class.
import type { Scene, TransformNode } from '@babylonjs/core';
import type { TerrainTypesV0, WaterSettingsV0 } from '@threat-command/packs';
import type { LoadedMap } from '../data/mapSource';
import { buildPlaceholderTerrain } from './placeholderTerrain';
import type { TerrainLayer } from './placeholderTerrain';
import type { HeightGrid } from './placement';
import { bakeMinimap } from './minimapBake';
import { loadTerrainInput } from './terrainInput';
import { TerrainView } from './terrainView';
import type { WorldLookUniforms } from '../look/worldLook';
import type { WaterStyle } from './water';
import type { EnvGroundInput } from './envGround';
import type { TerrainInput } from './terrainView';

const dec = new TextDecoder();

async function readJson<T>(pack: LoadedMap['skinPack'], path: string): Promise<T | null> {
  if (!(await pack.has(path))) return null;
  return JSON.parse(dec.decode(await pack.read(path))) as T;
}

/** What a terrain implementation gets. `vs` is anything that owns a scene (the viewer's `ViewerScene`, the game's `GameScene`). */
export interface TerrainContext {
  vs: { readonly scene: Scene };
  mapRoot: TransformNode;
  loaded: LoadedMap;
  grid: HeightGrid;
  /** The look pass's shared uniforms (cloud, light map and shadow terms); absent in the viewer, which draws the terrain as before. */
  worldLook?: WorldLookUniforms;
  /** The look of the map's water: 'zh' (EA's, the default) or '2050' (the 2050 game's, water2050.ts). */
  waterStyle?: WaterStyle;
  /** The ground relief of the 2050 environment look proof (slice 4); absent: the terrain is drawn as before. */
  envGround?: EnvGroundInput;
  /** The season the map is drawn in and what stands over its ground; absent: summer. */
  season?: NonNullable<TerrainInput['season']>;
}
export type TerrainFactory = (ctx: TerrainContext) => Promise<TerrainLayer> | TerrainLayer;

export const realTerrainFactory: TerrainFactory = async (ctx) => {
  const { loaded, grid } = ctx;
  if (!(await loaded.mapPack.has(loaded.look.cells))) return buildPlaceholderTerrain(ctx.vs.scene, ctx.mapRoot, grid);
  const types = (await readJson<TerrainTypesV0>(loaded.skinPack, 'terrain/types.json')) ?? { schema: 'gen.terrain-types/0' as const, types: [] };
  const water = await readJson<WaterSettingsV0>(loaded.skinPack, 'water.json');
  const input = await loadTerrainInput({ maps: loaded.mapPack, skin: loaded.skinPack, map: loaded.map, look: loaded.look, types, water });
  const view = new TerrainView(ctx.vs.scene, ctx.mapRoot, ctx.worldLook, ctx.waterStyle ?? 'zh');
  view.load({ ...input, ...(ctx.envGround === undefined ? {} : { envGround: ctx.envGround }), ...(ctx.season === undefined ? {} : { season: ctx.season }) });
  return {
    snapshot: () => ({ ...view.snapshot(), kind: 'terrain-view' }),
    dispose: () => view.dispose(),
    setWaterTime: (seconds) => view.water.setTime(seconds),
    minimap: bakeMinimap({ map: input.map, heights: input.heights, cells: input.cells, slotImages: input.slotImages, ...(ctx.season === undefined ? {} : { season: { id: ctx.season.id, types: input.look.textures.map((t) => t.type) } }) }),
    typeAt: (x, y) => {
      // cells.png is north first, `border` cells wide around the playable area: the cell of a sim point is (x / 10 + border, y / 10 + border) counted from the south
      const { samplesX, samplesY, border } = input.map.grid;
      const cx = Math.floor(x / 10) + border;
      const cy = Math.floor(y / 10) + border;
      if (cx < 0 || cy < 0 || cx >= samplesX - 1 || cy >= samplesY - 1) return null;
      const row = samplesY - 2 - cy;
      const slot = (input.cells[(row * (samplesX - 1) + cx) * 4] as number) & 0xff;
      return input.look.textures[slot]?.type ?? null;
    },
  };
};
