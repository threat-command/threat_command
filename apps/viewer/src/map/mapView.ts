// MapView: shows one loaded map. It owns the `mapRoot` node (EA's Z-up world under a -90 degree rotation about X), the terrain layer (a seam:
// WP-C's TerrainView + WaterView plug in through `terrainFactory`), the object layer, and the camera presets.
import { Camera, TransformNode, Vector3, type ArcRotateCamera } from '@babylonjs/core';
import type { LoadedMap } from '@threat-command/client/data/mapSource';
import type { ViewerScene } from '../render/scene';
import { realTerrainFactory } from '@threat-command/client/map/terrainFactory';
import type { TerrainFactory, TerrainContext } from '@threat-command/client/map/terrainFactory';
import { createMapRoot } from '@threat-command/client/map/terrainView';
import { decodePng } from '@threat-command/formats';
import { gamePose, overviewPose, parsePreset, type CameraPose } from './cameraPresets';
import { ObjectLayer, type ObjectLayerSnapshot } from '@threat-command/client/map/objectLayer';
import type { TerrainLayer, TerrainLayerSnapshot } from '@threat-command/client/map/placeholderTerrain';
import { groundHeight, heightGridFromImage, type HeightGrid } from '@threat-command/client/map/placement';

export { realTerrainFactory };
export type { TerrainContext, TerrainFactory };

export interface MapSnapshot {
  id: string | null;
  cam: string;
  cells: number;
  patches: number;
  textureSlots: number;
  missingSlots: number;
  waterAreasDrawn: number;
  terrain: TerrainLayerSnapshot | null;
  placeable: number;
  prototypes: number;
  instances: number;
  placeholders: number;
  skipped: Record<string, number>;
  problems: ObjectLayerSnapshot['problems'];
  triangles: number;
  recolouredTextures: number;
  timings: { terrainMs: number; objectsMs: number; totalMs: number };
  diagnostics: { error: number; warning: number; info: number };
  errors: string[];
}

export class MapView {
  /** WP-C's TerrainView + WaterView when the map has the images they need (cells.png, terrain types); the flat height-shaded placeholder otherwise (synthetic maps). */
  terrainFactory: TerrainFactory = realTerrainFactory;
  private mapRoot: TransformNode | null = null;
  private terrain: TerrainLayer | null = null;
  private objects: ObjectLayer | null = null;
  private loaded: LoadedMap | null = null;
  private grid: HeightGrid | null = null;
  private cam = 'none';
  private snap: MapSnapshot = emptySnapshot();
  private saved: { lowerRadius: number; upperRadius: number; minZ: number; maxZ: number; fov: number; fovMode: number; lowerBeta: number | null; turntable: boolean } | null = null;
  readonly errors: string[] = [];

  constructor(private readonly vs: ViewerScene) {}

  get active(): boolean { return this.loaded !== null; }
  get mapId(): string | null { return this.loaded?.id ?? null; }

  async load(loaded: LoadedMap, cam = 'overview', onProgress?: (text: string) => void): Promise<MapSnapshot> {
    const t0 = performance.now();
    this.clear();
    this.enterMapMode();
    this.loaded = loaded;
    const { map, look } = loaded;

    const mapRoot = createMapRoot(this.vs.scene); // -90 degrees about X, like every glb root: EA's Z-up world under the scene's Y-up
    this.mapRoot = mapRoot;

    const img = await decodePng(await loaded.mapPack.read(map.heights));
    if (img.width !== map.grid.samplesX || img.height !== map.grid.samplesY) {
      throw new Error(`${map.heights} is ${img.width}x${img.height}, the map says ${map.grid.samplesX}x${map.grid.samplesY}`);
    }
    // first channel of the image (height.png is grey; the synthetic maps use RGBA with equal channels)
    const grey = new Uint8Array(img.width * img.height);
    for (let i = 0; i < grey.length; i++) grey[i] = (img.data as Uint8Array)[i * img.channels] as number;
    const grid = heightGridFromImage(img.width, img.height, map.grid.border, grey);
    this.grid = grid;

    onProgress?.('Building the terrain...');
    const t1 = performance.now();
    this.terrain = await this.terrainFactory({ vs: this.vs, mapRoot, loaded, grid });
    const terrainMs = Math.round(performance.now() - t1);

    const objects = new ObjectLayer(this.vs.scene, mapRoot, loaded.skinPack, true);
    this.objects = objects;
    const t2 = performance.now();
    const o = await objects.build(map, look, grid, (done, total) => onProgress?.(`Building objects ${done}/${total}...`));
    const objectsMs = Math.round(performance.now() - t2);

    const diag = { error: 0, warning: 0, info: 0 };
    for (const d of loaded.diagnostics) diag[d.severity]++;
    const ts = this.terrain.snapshot();
    this.snap = {
      id: loaded.id, cam, cells: (map.grid.samplesX - 1) * (map.grid.samplesY - 1),
      patches: ts.patches, textureSlots: ts.textureSlots, missingSlots: ts.missingSlots, waterAreasDrawn: ts.waterAreasDrawn, terrain: ts,
      placeable: o.placeable, prototypes: o.prototypes, instances: o.instances, placeholders: o.placeholders, skipped: o.skipped, problems: o.problems,
      triangles: o.triangles, recolouredTextures: o.recolouredTextures,
      timings: { terrainMs, objectsMs, totalMs: Math.round(performance.now() - t0) }, diagnostics: diag, errors: [...this.errors, ...o.colourFailures],
    };
    this.setCamera(cam);
    return this.snap;
  }

  snapshot(): MapSnapshot { return { ...this.snap, cam: this.cam, errors: [...this.snap.errors, ...this.errors] }; }

  /** Ground height at an EA position (the same lookup the objects use). */
  groundAt(x: number, y: number): number { return this.grid ? groundHeight(this.grid, x, y) : 0; }

  /** `overview`, `game`, or `start1`..`start8`. A start spot the map does not have falls back to the overview and says so. */
  setCamera(preset: string): void {
    const loaded = this.loaded;
    if (!loaded) throw new Error('no map loaded');
    const p = parsePreset(preset);
    if (!p) throw new Error(`unknown camera preset "${preset}" (overview, game, start1..start8)`);
    let pose: CameraPose;
    if (p.kind === 'start') {
      const sp = loaded.map.startPositions[p.index];
      if (!sp) { this.errors.push(`map has no start position ${p.index + 1}; showing the overview`); pose = this.overview(); this.cam = 'overview'; this.apply(pose); return; }
      pose = gamePose([sp[0], sp[1], this.groundAt(sp[0], sp[1])]);
    } else pose = this.overview();
    this.cam = preset;
    this.apply(pose);
  }

  private overview(): CameraPose {
    const loaded = this.loaded as LoadedMap;
    const b = loaded.map.boundaries[0] ?? [loaded.map.grid.samplesX - 1 - 2 * loaded.map.grid.border, loaded.map.grid.samplesY - 1 - 2 * loaded.map.grid.border];
    const w = b[0] * loaded.map.grid.cellSize, h = b[1] * loaded.map.grid.cellSize;
    const aspect = this.vs.engine.getRenderWidth() / Math.max(1, this.vs.engine.getRenderHeight());
    return overviewPose(w, h, aspect, this.groundAt(w / 2, h / 2));
  }

  private apply(pose: CameraPose): void {
    const cam: ArcRotateCamera = this.vs.camera;
    cam.fovMode = Camera.FOVMODE_HORIZONTAL_FIXED;
    cam.fov = pose.hfov;
    cam.setTarget(new Vector3(pose.target[0], pose.target[1], pose.target[2]));
    cam.alpha = pose.alpha; cam.beta = pose.beta; cam.radius = pose.radius;
  }

  /** Reads one pixel of the rendered canvas (CSS pixel coordinates, origin top-left). */
  async pixel(x: number, y: number): Promise<[number, number, number, number]> {
    const e = this.vs.engine;
    const c = this.vs.canvas;
    const bx = Math.min(e.getRenderWidth() - 1, Math.max(0, Math.round((x * e.getRenderWidth()) / c.clientWidth)));
    const by = Math.min(e.getRenderHeight() - 1, Math.max(0, e.getRenderHeight() - 1 - Math.round((y * e.getRenderHeight()) / c.clientHeight)));
    this.vs.scene.render();
    const px = (await e.readPixels(bx, by, 1, 1)) as Uint8Array;
    return [px[0] as number, px[1] as number, px[2] as number, px[3] as number];
  }

  private enterMapMode(): void {
    const cam = this.vs.camera;
    if (!this.saved) {
      this.saved = {
        lowerRadius: cam.lowerRadiusLimit ?? 0, upperRadius: cam.upperRadiusLimit ?? 0, minZ: cam.minZ, maxZ: cam.maxZ, fov: cam.fov, fovMode: cam.fovMode,
        lowerBeta: cam.lowerBetaLimit, turntable: cam.useAutoRotationBehavior,
      };
    }
    this.vs.setTurntable(false);
    this.vs.setGrid(false);
    this.vs.setAxes(false);
    cam.lowerRadiusLimit = 5; cam.upperRadiusLimit = 12000;
    cam.minZ = 2; cam.maxZ = 30000;
    cam.lowerBetaLimit = 0.005;
    cam.wheelPrecision = 0.5;
    cam.panningSensibility = 4;
  }

  /** Back to the unit view's camera settings. */
  leave(): void {
    this.clear();
    const cam = this.vs.camera;
    const s = this.saved;
    if (s) {
      cam.lowerRadiusLimit = s.lowerRadius; cam.upperRadiusLimit = s.upperRadius; cam.minZ = s.minZ; cam.maxZ = s.maxZ; cam.fov = s.fov; cam.fovMode = s.fovMode;
      cam.lowerBetaLimit = s.lowerBeta; cam.wheelPrecision = 20; cam.panningSensibility = 1000;
      this.vs.setTurntable(s.turntable);
      this.saved = null;
    }
    this.vs.setGrid(true);
  }

  clear(): void {
    this.objects?.dispose(); this.objects = null;
    this.terrain?.dispose(); this.terrain = null;
    this.mapRoot?.dispose(false, false); this.mapRoot = null;
    this.loaded = null; this.grid = null; this.cam = 'none';
    this.snap = emptySnapshot();
    this.errors.length = 0;
  }
}

function emptySnapshot(): MapSnapshot {
  return {
    id: null, cam: 'none', cells: 0, patches: 0, textureSlots: 0, missingSlots: 0, waterAreasDrawn: 0, terrain: null, placeable: 0, prototypes: 0, instances: 0,
    placeholders: 0, skipped: {}, problems: [], triangles: 0, recolouredTextures: 0, timings: { terrainMs: 0, objectsMs: 0, totalMs: 0 },
    diagnostics: { error: 0, warning: 0, info: 0 }, errors: [],
  };
}
