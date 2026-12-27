// A stock map in the game's scene: the terrain, water and placed objects, drawn by the viewer's own Milestone 3 modules
// (the shared @threat-command/client, decision D8). The viewer's `MapView` is tied to its
// turntable scene, so the game composes the same pieces directly: `createMapRoot` (EA's Z-up world under the scene's Y-up),
// the terrain factory (TerrainView + WaterView) and the object layer.
import type { Scene, TransformNode } from '@babylonjs/core';
import { decodePng } from '@threat-command/formats';
import type { LoadedMap } from '@threat-command/client/data/mapSource';
import { realTerrainFactory } from '@threat-command/client/map/terrainFactory';
import type { TerrainContext } from '@threat-command/client/map/terrainFactory';
import { ObjectLayer } from '@threat-command/client/map/objectLayer';
import type { ObjectLayerSnapshot } from '@threat-command/client/map/objectLayer';
import { MAP_XY_FACTOR, groundHeight, heightGridFromImage, type HeightGrid } from '@threat-command/client/map/placement';
import type { TerrainLayer } from '@threat-command/client/map/placeholderTerrain';
import type { MinimapImage } from '@threat-command/client/map/minimapBake';
import { createMapRoot } from '@threat-command/client/map/terrainView';
import type { Footprint } from '@threat-command/client/map/footprint';
import { RoadLayer } from '@threat-command/client/map/roadLayer';
import { terrainLighting, terrainVertexColors } from '@threat-command/client/map/lighting';
import { BridgeLayer, type BridgeDamage } from '@threat-command/client/map/bridgeLayer';
import { CODE_KIT_TEMPLATES, CodeBridgeKits } from '@threat-command/client/map/bridgeKitArt';
import { ModelLoader } from '@threat-command/client/render/modelLoader';
import type { WorldLookUniforms } from '@threat-command/client/look/worldLook';
import { validateRoadTypes } from '@threat-command/packs';
import { PropLayer, type PropLayerStats } from './propLayer';
import { StandInPropProvider } from './propProvider';
import { RetryLedger } from '../content/retryLedger';
import { onOnline } from '@threat-command/client/content/online';
import { ArtPropProvider, CompositePropProvider, type PropArtSource } from './propArt';
import { PROP_ENTRIES, isPropTemplate } from './propStandIns';
import { SurfaceMap, type Surface } from '@threat-command/client/render/groundMarks';
import { lookLink } from './lookLink';
import { EnvShadowBake, type BakeStats } from './envBake';
import { sunTowardSim, type EnvLook } from '@threat-command/client/look/envLook';
import { atmosphereLook, sunElevationDeg, type Atmosphere } from '@threat-command/client/look/atmosphere';
import { loadEnvGround } from './envGroundAssets';
import { DecorLayer, type DecorStats } from './envDecor';
import { GroundCoverLayer, type CoverStats } from './groundCoverLayer';
import { foliageCode, seasonFromLocation, seasonTake, type SeasonId } from '@threat-command/client/look/season';
import { seasonMask, type SeasonMask } from '@threat-command/client/map/seasonMask';
import { CoverBlockers, type CoverDisc, type CoverRoad } from '@threat-command/client/map/groundCover';
import { MapDecalLayer, type MapDecalStats } from './mapDecals';
import { readMapDecals } from '@threat-command/client/map/mapDecals';
import { readMapDecor } from '@threat-command/client/map/mapDecor';
import { insidePolygon, planDecor, seedOf } from './envDecorPlan';
import type { MapBridgeV3, MapRoadV3 } from '@threat-command/packs';
import type { WaterStyle } from '@threat-command/client/map/water';

export interface MapLayerStats {
  id: string;
  patches: number;
  waterAreasDrawn: number;
  placeable: number;
  instances: number;
  placeholders: number;
  ms: number;
  /** Milestone 3b: road segments and bridges drawn (0 for a map or a pack without them). */
  roadSegments: number;
  bridgesDrawn: number;
  /** The props of a generated 2050 map (docs/plans/map-props-art.md): placements and the thin-instance meshes that draw them. */
  props: PropLayerStats | null;
  /** The real prop art the release had for this map: templates drawn with it, glbs read, texture families (one set each), and what failed (those keep their stand-ins). */
  propArt: { templates: string[]; glbs: number; families: number; failed: string[]; ms: number } | null;
}

/**
 * What an object's art is in a biome: the arid biome (`u2050.arid`) draws the two green bushes as the dry desert shrub. Render only: the sim still sees the palette's template, so the
 * look costs the map no logic identity (docs/plans/map-props-art.md 7).
 */
export function propLookOf(biome: string | null | undefined, template: string): string {
  return biome === 'u2050.arid' && (template === 'u2050.prop.BushLow' || template === 'u2050.prop.BushTall') ? 'u2050.prop.BushDry' : template;
}

/** The painted ground as tracks and footprints meet it in winter: where snow lies thick it is snow, whatever is under it. Ground that is half swept keeps its own print. */
const underSnow = (typeAt: (x: number, y: number) => string | null) => (x: number, y: number): string | null => {
  const type = typeAt(x, y);
  return type !== null && seasonTake('winter', type) >= 0.7 ? 'u2050.terrain.Snow' : type;
};

/** What stands over the ground in a season, from the trees and bushes of a map: the drawn crown reaches further than the trunk the sim knows. */
function crownMask(grid: HeightGrid, props: readonly { template: string; x: number; y: number; scale?: number }[]): SeasonMask | null {
  const crowns = props.flatMap((p) => {
    const e = PROP_ENTRIES[p.template];
    if (e === undefined || foliageCode(p.template, 0) === 1) return [];
    return [{ x: p.x, y: p.y, r: (e.class === 'tree' ? 17 : 7) * (p.scale ?? 1), weight: foliageCode(p.template, 0) < 2 ? 0.4 : 0.9 }];
  });
  return seasonMask((grid.samplesX - 1 - 2 * grid.border) * 10, (grid.samplesY - 1 - 2 * grid.border) * 10, crowns);
}

/** The decor templates that were map objects before the hero maps moved their scatter into the decor list: the ground cover and the tuft planner still keep clear of them. */
const SCATTER_DECOR: ReadonlySet<string> = new Set(['u2050.prop.BushLow', 'u2050.prop.BushTall', 'u2050.prop.RockSmall', 'u2050.prop.StreetLight']);

/** The pauses before prop art that failed to load is asked for again; the last one repeats. The same as the unit art's (app.ts). */
const PROP_RETRY_MS = [2000, 6000, 15000, 40000, 60000];

export class MapLayer {
  private root: TransformNode | null = null;
  private terrain: TerrainLayer | null = null;
  private objects: ObjectLayer | null = null;
  private roads: RoadLayer | null = null;
  private bridges: BridgeLayer | null = null;
  /** The 2050 bridge kit's materials and pieces (made when the map has a 2050 bridge). */
  private codeKits: CodeBridgeKits | null = null;
  private bridgeLoader: ModelLoader | null = null;
  private props: PropLayer | null = null;
  /** The prop art of the loaded map: its family materials are shared by the prop layer and the kit bridges, so it lives until `clear`. */
  private art: ArtPropProvider | null = null;
  stats: MapLayerStats | null = null;
  /** The minimap picture of the loaded map (Milestone 6), null for a map without cells. */
  minimap: MinimapImage | null = null;
  /** The look of the map's water, asked at each load: EA's ('zh') unless the app says the game is the 2050 one (render/water2050.ts). */
  waterStyle: () => WaterStyle = () => 'zh';

  /** `worldLook` is the look pass's shared uniforms: the terrain material registers with it (cloud, light map and shadow terms). */
  /** `propArt`: where the real art of the map props comes from (the 2050 release); null draws the stand-ins. Asked at each load, so a release opened later is used. */
  /** `atmosphere`: the 2050 atmosphere preset (`?atmos=`) of the game now shown, null for none (Zero Hour, the menu backdrop): it replaces the baked terrain light and sets the sun the baked shadows and the ground relief take. Asked at each load. */
  /** `envLook`: the 2050 environment look proof (`?envlook=proof`) of the game now shown; null (or every slice off) draws the map as it always was. Asked at each load. */
  constructor(private readonly scene: Scene, private readonly worldLook?: WorldLookUniforms, private readonly propArt: () => PropArtSource | null = () => null, private readonly envLook: () => EnvLook | null = () => null, private readonly atmosphere: (mapId: string, season: SeasonId) => Atmosphere | null = () => null) {}

  /** Whether the game now shown has seasons (the 2050 game; Zero Hour's maps are drawn as they are). Asked at each load. */
  seasons: () => boolean = () => false;
  private shown: SeasonId = 'summer';
  /** The season the loaded map is drawn in. */
  get season(): SeasonId { return this.shown; }

  /** One selection for terrain, live lighting and later shadow rebakes, even after a URL change. */
  private bakedAtmosphere: Atmosphere | null = null;
  get currentAtmosphere(): Atmosphere | null { return this.bakedAtmosphere; }

  /** The baked prop shadows of the environment look proof, while the map has them. */
  private bake: EnvShadowBake | null = null;
  private bakedDestroyed = 0;
  private rebakeAt = 0;
  get bakeStats(): BakeStats | null { return this.bake?.stats ?? null; }
  /** The ground decor of the environment look proof (grass tufts and stones), while the map has it. */
  private decor: DecorLayer | null = null;
  /** The ground cover (grass tufts, wildflowers, weeds, stubble, pebbles, twigs from the terrain paint; map/groundCover.ts), on in every 2050 game unless `?look=-groundCover`. */
  private cover: GroundCoverLayer | null = null;
  /** The adaptive ladder's share of the cover budget; kept here so a map loaded at a low rung starts with it. */
  private coverShare = 1;
  get coverStats(): CoverStats | null { return this.cover?.stats ?? null; }
  setGroundCoverShare(share: number): void { this.coverShare = share; this.cover?.setQuality(share); }
  get decorStats(): DecorStats | null { return this.decor?.stats ?? null; }
  /** The map-placed ground decals (the map's `decals.json`, slice S3 of the Map 01 plan), while the map has some and `?look=-mapdecals` has not turned them off. */
  private mapDecals: MapDecalLayer | null = null;
  /** The lowest quality rung leaves out the `fine` decal kinds; kept here so a map loaded at that rung starts without them. */
  private dropFineDecals = false;
  get mapDecalStats(): MapDecalStats | null { return this.mapDecals?.stats ?? null; }
  setDropFineDecals(drop: boolean): void { this.dropFineDecals = drop; this.mapDecals?.setDropFine(drop); }

  async load(given: LoadedMap, onProgress?: (text: string) => void): Promise<MapLayerStats> {
    this.clear();
    const t0 = performance.now();
    // the atmosphere's own terrain light replaces the map look's before anything bakes it (terrain, water and road colours all read `look.lighting`)
    const season: SeasonId = this.seasons() ? seasonFromLocation((given.map as { meta?: { season?: unknown } }).meta?.season) : 'summer';
    this.shown = season;
    const atmos = this.atmosphere(given.id, season);
    this.bakedAtmosphere = atmos;
    const loaded = atmos === null ? given : { ...given, look: atmosphereLook(given.look, atmos) };
    const { map, look } = loaded;
    const root = createMapRoot(this.scene);
    this.root = root;
    const img = await decodePng(await loaded.mapPack.read(map.heights));
    const grey = new Uint8Array(img.width * img.height);
    for (let i = 0; i < grey.length; i++) grey[i] = (img.data as Uint8Array)[i * img.channels] as number;
    const grid = heightGridFromImage(img.width, img.height, map.grid.border, grey);

    onProgress?.('Building the terrain...');
    // the ground relief (slice 4, on in every 2050 game): normal and height pictures for the photographed types the map uses, lit by the same sun as the units (30 degrees with the shadows slice, else 40)
    const proofNow = this.envLook();
    const envGround = proofNow?.has('ground') === true ? await loadEnvGround(sunTowardSim(sunElevationDeg(atmos, proofNow.has('shadows'))), new Set(look.textures.map((t) => t.type))) : null;
    // the map's props, known before the ground is made: in a season the ground under their crowns is another ground
    const placements = map.objects.filter((o) => isPropTemplate(o.object)).map((o, i) => ({ template: propLookOf((map as { meta?: { biome?: string } }).meta?.biome, o.object), x: o.position[0], y: o.position[1], angle: o.angle, uid: `p${i}`, ...(o.scale === undefined ? {} : { scale: o.scale }) }));
    // the map's authored decor (clutter kit, render only: not in `map.objects`, so never in the sim, and not in `placements`, so the scatter planner and the shadow bake do not see it)
    const decorList = await readMapDecor(loaded.mapPack, map.heights);
    const decorPlacements = (decorList ?? []).map((d) => ({ template: `u2050.prop.${d.template}`, x: d.pos[0], y: d.pos[1], angle: d.angle, uid: `d:${d.uid}`, ...(d.scale === undefined ? {} : { scale: d.scale }) }));
    const ctx: TerrainContext = {
      vs: { scene: this.scene }, mapRoot: root, loaded, grid, waterStyle: this.waterStyle(), ...(this.worldLook === undefined ? {} : { worldLook: this.worldLook }),
      ...(envGround === null ? {} : { envGround }),
      ...(season === 'summer' ? {} : { season: { id: season, mask: crownMask(grid, [...placements, ...decorPlacements]) } }),
    };
    this.terrain = await realTerrainFactory(ctx);
    this.minimap = this.terrain.minimap ?? null;

    const objects = new ObjectLayer(this.scene, root, loaded.skinPack);
    this.objects = objects;
    const o: ObjectLayerSnapshot = await objects.build(map, look, grid, (done, total) => onProgress?.(`Building objects ${done}/${total}...`));
    const m3 = map as unknown as { roads?: MapRoadV3[]; bridges?: MapBridgeV3[] };
    // the props' real art, where the release has it (docs/plans/map-props-art.md 0): loaded before the bridges and the prop layer, which take it synchronously
    const source = this.propArt();
    let art: ArtPropProvider | null = null;
    let propArt: MapLayerStats['propArt'] = null;
    if (source !== null && (placements.length > 0 || decorPlacements.length > 0 || (m3.bridges?.length ?? 0) > 0)) {
      onProgress?.('Loading the map props...');
      const t1 = performance.now();
      art = new ArtPropProvider(this.scene, source, season);
      // the 2050 bridges are the code kit's (map-props-art.md 3), so the release's glb kit of `u2050.bridge.Span` is not loaded
      const templates = [...new Set([...placements.map((p) => p.template), ...decorPlacements.map((p) => p.template), ...(m3.bridges ?? []).map((b) => b.template).filter((t) => CODE_KIT_TEMPLATES[t] === undefined)])];
      await art.prepare(templates);
      propArt = { templates: templates.filter((t) => art?.has(t) === true || art?.kit(t) !== null), glbs: art.stats.glbs, families: art.stats.families, failed: art.stats.failed, ms: Math.round(performance.now() - t1) };
      if (art.stats.failed.length > 0) console.warn('map props: art that failed to load keeps its stand-in', art.stats.failed);
    }
    // Milestone 3b: roads on the terrain and the bridge models, from the map's gen.map/3 lists and the pack's roads.json
    let roadSegments = 0;
    let bridgesDrawn = 0;
    if (((m3.roads?.length ?? 0) > 0 || (m3.bridges?.length ?? 0) > 0) && (await loaded.mapPack.has('roads.json'))) {
      const parsed = validateRoadTypes(JSON.parse(new TextDecoder().decode(await loaded.mapPack.read('roads.json'))));
      if (parsed.ok && parsed.value) {
        onProgress?.('Laying roads and bridges...');
        this.roads = new RoadLayer(this.scene, root, loaded.skinPack, season);
        roadSegments = (await this.roads.build(m3.roads ?? [], parsed.value, grid, terrainLighting(look.lighting[look.timeOfDay].terrain))).segments;
        this.bridgeLoader = new ModelLoader(this.scene, loaded.skinPack);
        this.bridges = new BridgeLayer(this.scene, root, this.bridgeLoader);
        // the 2050 templates are drawn from the code kit in every damage state; any other template with a glb kit in the release gets it in its pristine state
        const code = (m3.bridges ?? []).some((b) => CODE_KIT_TEMPLATES[b.template] !== undefined) ? await CodeBridgeKits.create(this.scene, loaded.skinPack) : null;
        this.codeKits = code;
        const kitOf = (t: string, state: BridgeDamage): ReturnType<CodeBridgeKits['kit']> => code?.kit(t, state) ?? (state === 'pristine' ? art?.kit(t) ?? null : null);
        const waterAt = (x: number, y: number): number | null => map.waterAreas.find((a) => insidePolygon(a.points, x, y))?.height ?? null;
        bridgesDrawn = (await this.bridges.build(m3.bridges ?? [], parsed.value, grid, kitOf, waterAt)).drawn;
      }
    }
    // the generated 2050 map's props (trees, rocks, villages, cars, fences): thin instances, drawn here and not by the unit layer
    let propStats: PropLayerStats | null = null;
    if (placements.length > 0 || decorPlacements.length > 0) {
      this.props = new PropLayer(this.scene, root, new CompositePropProvider(art, new StandInPropProvider()), season);
      propStats = this.props.build([...placements, ...decorPlacements], grid);
    }
    this.art = art;
    if (art !== null && art.missing.length > 0) this.retryPropArt(art);
    // the environment look proof's baked prop shadows (slice 3): made once here, drawn by the terrain and road shaders; the props leave the live shadow map (`shadowCasters`)
    const proof = this.envLook();
    if (proof?.has('shadows') === true && this.props !== null && this.worldLook !== undefined) {
      onProgress?.('Baking the prop shadows...');
      const w = (grid.samplesX - 1 - 2 * grid.border) * 10;
      const h = (grid.samplesY - 1 - 2 * grid.border) * 10;
      this.bake = new EnvShadowBake(this.scene, this.worldLook, w, h);
      this.bake.bake(this.props, sunElevationDeg(atmos, true));
      this.bakedDestroyed = this.props.destroyedCount;
    }
    // the environment look proof's ground decor (slice 5): tufts and stones planned from the map's paint, roads, water, props and starts, seeded by the map id
    if (proof?.has('decor') === true && this.terrain.typeAt !== undefined) {
      const typeAt = this.terrain.typeAt;
      const plan = planDecor({
        width: (grid.samplesX - 1 - 2 * grid.border) * 10, height: (grid.samplesY - 1 - 2 * grid.border) * 10,
        typeAt, heightAt: (x, y) => groundHeight(grid, x, y),
        inWater: (x, y) => map.waterAreas.some((a) => insidePolygon(a.points, x, y, 6)),
        roads: m3.roads ?? [], starts: map.startPositions.map((s) => [s[0], s[1]] as const), props: [...placements, ...decorPlacements.filter((p) => SCATTER_DECOR.has(p.template))].map((p) => [p.x, p.y] as const),
      }, proof.decorCount, seedOf(loaded.id));
      this.decor = new DecorLayer(this.scene, root);
      this.decor.build(plan, grid);
    }
    // the terrain's own baked vertex light at each sample, so what lies on the ground is lit as the ground is (slopes, the time of day)
    let baked: Float32Array | null = null;
    const light = (x: number, y: number): readonly [number, number, number] => {
      baked ??= terrainVertexColors(grid.heights, grid.samplesX, grid.samplesY, terrainLighting(look.lighting[look.timeOfDay].terrain));
      const i = Math.min(Math.max(Math.floor(x / MAP_XY_FACTOR + 0.5) + grid.border, 0), grid.samplesX - 1);
      const j = Math.min(Math.max(Math.floor(y / MAP_XY_FACTOR + 0.5) + grid.border, 0), grid.samplesY - 1);
      const k = (j * grid.samplesX + i) * 4;
      return [baked[k] as number, baked[k + 1] as number, baked[k + 2] as number];
    };
    if (this.terrain.typeAt !== undefined) lookLink.ground = { surface: this.surfaces(grid, map.waterAreas, m3, season === 'winter' ? underSnow(this.terrain.typeAt) : this.terrain.typeAt), light };
    // the ground cover: what the paint says grows here, off the roads, water, props and base pads; planned chunk by chunk as the camera reaches them
    if (lookLink.isOn('groundCover') && this.terrain.typeAt !== undefined) {
      const w = (grid.samplesX - 1 - 2 * grid.border) * 10;
      const h = (grid.samplesY - 1 - 2 * grid.border) * 10;
      const roads: CoverRoad[] = (m3.roads ?? []).map((r) => ({ from: r.from, to: r.to, clear: r.type.includes('Asphalt') ? 21 : r.type.includes('Gravel') ? 18 : 22 }));
      for (const b of m3.bridges ?? []) roads.push({ from: b.from, to: b.to, clear: 26 }); // the deck and its abutments
      // the objects, and the scatter pieces that used to be objects (a bush, a small rock, a street light moved to the decor list keeps its patch of bare ground)
      const discs: CoverDisc[] = [...placements, ...decorPlacements.filter((p) => SCATTER_DECOR.has(p.template))].map((p) => {
        const e = PROP_ENTRIES[p.template];
        const k = p.scale === undefined || !Number.isFinite(p.scale) ? 1 : p.scale;
        return { x: p.x, y: p.y, r: e === undefined ? 4 : e.class === 'tree' ? 2.5 : (Math.max(e.geometry.majorRadius, e.geometry.minorRadius) * 0.9 + 2) * k };
      });
      const blockers = new CoverBlockers(w, roads, discs);
      const typeAt = this.terrain.typeAt;
      // water in 8-unit cells, each tested once on demand (a river polygon has hundreds of points): 0 not yet known, 1 water, 2 land
      const wet = new Uint8Array((Math.ceil(w / 8) + 2) * (Math.ceil(h / 8) + 2));
      const wetW = Math.ceil(w / 8) + 2;
      const inWater = (x: number, y: number): boolean => {
        const k = Math.floor(y / 8) * wetW + Math.floor(x / 8);
        let v = wet[k];
        if (v === 0) { v = map.waterAreas.some((a) => insidePolygon(a.points, (Math.floor(x / 8) + 0.5) * 8, (Math.floor(y / 8) + 0.5) * 8, 10)) ? 1 : 2; wet[k] = v; }
        return v === 1;
      };
      this.cover = new GroundCoverLayer(this.scene, root);
      this.cover.build({
        width: w, height: h, typeAt, heightAt: (x, y) => groundHeight(grid, x, y),
        blocked: (x, y) => blockers.blocked(x, y) || inWater(x, y),
        starts: map.startPositions.map((s) => [s[0], s[1]] as const), seed: seedOf(loaded.id), ...(season === 'summer' ? {} : { season }),
      }, { ...(this.worldLook === undefined ? {} : { worldLook: this.worldLook }), light });
      this.cover.setQuality(this.coverShare);
    }
    // the map's authored ground decals (craters, rubble, tyre tracks): one mesh, one draw, from `decals.json` beside the map
    if (lookLink.isOn('mapdecals')) {
      const list = await readMapDecals(loaded.mapPack, map.heights);
      if (list !== null && list.length > 0) {
        this.mapDecals = new MapDecalLayer(this.scene);
        if (!(await this.mapDecals.build(list, grid, loaded.skinPack, this.dropFineDecals))) console.warn('map decals: the skin has no decal atlas, the map is drawn without its decals');
      }
    }
    // the trees, buildings and bridges cast the sun shadow (map-props-art.md 2, 3): the shadow pass asks for them each frame
    lookLink.mapShadows = (out, x, y, r, max) => this.shadowCasters(out, x, y, r, max);
    const ts = this.terrain.snapshot();
    this.stats = {
      id: loaded.id, patches: ts.patches, waterAreasDrawn: ts.waterAreasDrawn, placeable: o.placeable, instances: o.instances,
      placeholders: o.placeholders, ms: Math.round(performance.now() - t0), roadSegments, bridgesDrawn, props: propStats, propArt,
    };
    return this.stats;
  }

  /**
   * Art that failed to load (the connection dropped while the map was loading) is asked for again for as long as the map is up: when the browser says it is online
   * again, and after a growing pause, since a failing server says nothing. What arrives replaces its stand-ins in the running match.
   */
  private retryPropArt(art: ArtPropProvider): void {
    const pauses = new RetryLedger(PROP_RETRY_MS, { repeatMs: PROP_RETRY_MS[PROP_RETRY_MS.length - 1] as number });
    let timer: ReturnType<typeof setTimeout> | undefined;
    let busy = false;
    let again = false; // the connection came back while a try was on its way: that try may have been made without it
    const attempt = async (): Promise<void> => {
      if (busy) { again = true; return; }
      busy = true;
      clearTimeout(timer);
      const before = art.missing;
      await art.prepare(before);
      busy = false;
      if (this.art !== art) return;
      const left = art.missing;
      if (left.length < before.length) this.showArrivedArt(art);
      if (left.length === 0) { this.stopPropRetry(); return; }
      if (again) { again = false; void attempt(); return; }
      timer = setTimeout(() => void attempt(), pauses.next('props') as number);
    };
    const off = onOnline(() => void attempt());
    this.stopPropRetry = (): void => { clearTimeout(timer); off(); this.stopPropRetry = () => undefined; };
    timer = setTimeout(() => void attempt(), pauses.next('props') as number);
  }
  private stopPropRetry: () => void = () => undefined;

  private showArrivedArt(art: ArtPropProvider): void {
    this.props?.reload();
    if (this.bake !== null && this.props !== null) this.bake.bake(this.props, sunElevationDeg(this.bakedAtmosphere, true));
    const s = this.stats?.propArt;
    if (s) { s.glbs = art.stats.glbs; s.families = art.stats.families; s.failed = art.missing; }
  }

  /**
   * The poses the unit layer draws: without the props (they are instances of the prop layer, not views), after telling the prop layer which destroyable ones are still alive.
   * A map with no props returns `poses` itself.
   */
  takeProps<T extends { template: string; x: number; y: number }>(poses: readonly T[]): readonly T[] {
    if (this.props === null) return poses;
    this.props.sync(poses);
    return poses.filter((p) => !isPropTemplate(p.template));
  }

  /** Draws the props near the camera's ground point (the layer culls by distance and does nothing until the view has moved). */
  cullProps(x: number, y: number, radius: number): void {
    this.props?.cull(x, y, radius);
    this.props?.animate(performance.now() / 1000);
    this.decor?.cull(x, y, radius);
    this.cover?.cull(x, y, radius, performance.now() / 1000);
    // a prop that was destroyed takes its baked shadow with it: the mask is made again a moment after the last one fell (no more than once a second and a half)
    if (this.bake !== null && this.props !== null && this.props.destroyedCount !== this.bakedDestroyed) {
      const now = performance.now();
      if (this.rebakeAt === 0) this.rebakeAt = now + 1500;
      else if (now >= this.rebakeAt) { this.bake.bake(this.props, sunElevationDeg(this.bakedAtmosphere, true)); this.bakedDestroyed = this.props.destroyedCount; this.rebakeAt = 0; }
    }
  }

  /** What the ground is made of at a point: the paint, the roads over it, the bridges over those (a deck is not the ground, so nothing marks there) and the water. */
  private surfaces(grid: HeightGrid, water: LoadedMap['map']['waterAreas'], m3: { roads?: MapRoadV3[]; bridges?: MapBridgeV3[] }, typeAt: (x: number, y: number) => string | null): (x: number, y: number) => Surface {
    const map = new SurfaceMap({
      width: (grid.samplesX - 1 - 2 * grid.border) * 10, height: (grid.samplesY - 1 - 2 * grid.border) * 10, typeAt,
      // a water area reaches under its banks: only ground below its surface is wet
      inWater: (x, y) => water.some((a) => insidePolygon(a.points, x, y, 2) && groundHeight(grid, x, y) < a.height + 0.5),
      roads: [
        ...(m3.roads ?? []).map((r) => ({ from: r.from, to: r.to, half: r.type.includes('Gravel') ? 13 : 16, surface: r.type.includes('Gravel') ? 'firm' as const : r.type.includes('Dirt') ? 'dirt' as const : 'paved' as const })),
        ...(m3.bridges ?? []).map((b) => ({ from: b.from, to: b.to, half: 24, surface: 'none' as const })),
      ],
    });
    return (x, y) => map.at(x, y);
  }

  /** Whether the props and bridges cast the sun shadow (`?propshadow=off` measures the map without it). */
  propShadows = true;

  /**
   * The sun shadow casters of the map (the shadow pass reads them through `lookLink.mapShadows`): the bridges near (x, y) first, then the prop meshes that cast, at most `max` in all.
   * Returns how many could have cast.
   */
  shadowCasters(out: import('@babylonjs/core').AbstractMesh[], x: number, y: number, radius: number, max: number): number {
    if (!this.propShadows) return 0;
    const before = out.length;
    const bridges = this.bridges?.casters(out, x, y, radius, max) ?? 0;
    // the props' shadows are baked into the ground when the environment look proof is on; then only the bridges are live casters
    const props = this.bake !== null ? 0 : this.props?.casters(out, Math.max(0, max - (out.length - before))) ?? 0;
    return bridges + props;
  }

  /** The prop layer's meshes (the shadow pass and the draw-call audit read them); empty without props. */
  get propMeshes(): readonly import('@babylonjs/core').Mesh[] { return this.props?.meshes ?? []; }

  /** Hides the placed scenery standing in a footprint the sim cleared for construction (event `clearedForConstruction`). */
  hideScenery(f: Footprint): number {
    this.decor?.hideWithin(f);
    this.cover?.hideWithin(f);
    return this.objects?.hideWithin(f) ?? 0;
  }

  /** The damage state of the bridge nearest (x, y) (its sim object's position): swaps the model drawn. */
  setBridgeState(x: number, y: number, state: BridgeDamage): void {
    const b = this.bridges;
    if (!b) return;
    const i = b.indexNear(x, y);
    if (i >= 0) void b.setState(i, state);
  }

  /** Pins the water's animation clock (seconds) for repeatable pictures and look comparisons; null returns to the real clock. */
  setWaterTime(seconds: number | null): void { this.terrain?.setWaterTime?.(seconds); }

  clear(): void {
    this.stopPropRetry();
    this.bakedAtmosphere = null;
    if (lookLink.mapShadows !== null) lookLink.mapShadows = null;
    lookLink.ground = null;
    this.roads?.dispose(); this.roads = null;
    this.bridges?.dispose(); this.bridges = null;
    this.codeKits?.dispose(); this.codeKits = null;
    this.bridgeLoader?.dispose(); this.bridgeLoader = null;
    this.bake?.dispose(); this.bake = null; this.rebakeAt = 0;
    this.decor?.dispose(); this.decor = null;
    this.cover?.dispose(); this.cover = null;
    this.mapDecals?.dispose(); this.mapDecals = null;
    this.props?.dispose(); this.props = null;
    this.art?.dispose(); this.art = null;
    this.objects?.dispose(); this.objects = null;
    this.terrain?.dispose(); this.terrain = null;
    this.root?.dispose(false, false); this.root = null;
    this.stats = null;
    this.minimap = null;
  }
}
