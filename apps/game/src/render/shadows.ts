// Owner: WP-B (Models in motion, shadows, special draws and road junctions). Volume shadows (SHADOW_VOLUME, 1,314 objects) as a sun shadow map (decision L-S2, docs/plans/milestone-look.md 5.3).
//
// How the first-day check came out: the terrain is a custom `ShaderMaterial`, so Babylon's own shadow receiving (`#include<shadowsFragmentFunctions>` in a StandardMaterial or PBRMaterial) does
// not reach it. The terrain's `LOOK_SHADOW` hook (`lookShadowChunk`) samples the map itself: the sun's `ShadowGenerator` renders the casters (so instancing, node transforms and animation come
// for free), and this subsystem binds the generator's light matrix, depth range and texture to every material registered with the world uniforms (terrain and roads) each frame. The
// alternative the plan names, a separate receiver overlay pass, would draw the terrain twice; the hook costs one texture fetch per pixel (nine with the filter) and nothing else.
//
// One map follows the camera (a CSM with a single cascade): the sun's frustum is fitted to the visible ground around the camera target each frame, so the texel size follows the zoom (about half a
// world unit at the game camera) instead of being spread over the whole map. Casters are the model meshes of the objects whose `shadow.type` is `volume`, within the frustum, nearest
// first and capped, so a big fight costs a bounded number of draw calls. None at Low or Medium detail, as GameLOD.ini says.
import { Constants, DirectionalLight, Mesh, ShadowGenerator, Vector3, Vector4, type AbstractMesh, type Matrix, type Scene } from '@babylonjs/core';
import type { LookFrame, LookSubsystem } from '@threat-command/client/look/contracts';
import type { LookSceneContext, LookSceneFactory, WorldLookValues } from '@threat-command/client/look/worldLook';
import { whiteTexture } from '@threat-command/client/map/lookTextures';
import { DepthBatch } from './depthBatch';
import { attachLookB, frameLookB } from './lookB';
import { lookLink } from './lookLink';
import { readCaps } from './graphicsRecovery';

/** Shadow map size, texels per side. */
export const SHADOW_MAP_SIZE = 2048;
/**
 * The most unit and structure meshes drawn into the map in one frame, one draw call each. The look milestone's budget was +60 draw calls in all (plan 7), with 36 for the map; that left only
 * the nearest handful of vehicles a shadow in a fight, and the shading track (2026-12-05) raised it to 72 after measuring: a shadow-map draw is a depth-only draw of a few hundred
 * triangles (docs/plans/ shading numbers in the commit), and a busy frame casts well under half of this. The sky box (5), the particle buckets (up to 9), the tread marks (2) and the decal
 * shadows (1) are on top of it.
 */
export const MAX_CASTERS = 72;
/**
 * The most map meshes (bridge kit pieces, then the prop meshes of buildings, towers, cars, trees and street furniture; map-props-art.md 2 and 3) drawn into the map in one frame, on top of
 * `MAX_CASTERS`. A prop mesh is one variant part with all its visible instances (thin instances draw together), so this bounds draw calls, not objects: Calder Ford's town and bridgehead
 * views are about 80 to 90 casting meshes (the near level of detail of every tree and building, the cars, the lamps and the far trees). Past the cap `rankCasters` drops the far trees
 * (400 units and more from the camera's ground point) first, then the small furniture.
 */
export const MAX_MAP_CASTERS = 96;
/** The most meshes one object contributes: its biggest (the silhouette), so a many-piece building is a handful of draws. */
export const MESHES_PER_OBJECT = 6;
/** Past the nearest `NEAR_OBJECTS` objects, an object gives its biggest `MESHES_PER_FAR_OBJECT` meshes only (hull and turret: the silhouette), so a big fight shadows every vehicle in view instead of the nearest handful. */
export const NEAR_OBJECTS = 12;
export const MESHES_PER_FAR_OBJECT = 3;
export const meshesForObject = (rank: number): number => (rank < NEAR_OBJECTS ? MESHES_PER_OBJECT : MESHES_PER_FAR_OBJECT);
/** Distance of the light from the camera target along the sun direction, and its depth range. */
const LIGHT_DISTANCE = 600;
const MIN_Z = 100;
const MAX_Z = 1100;

/** `RenderTargetTexture.refreshRate`: 0 renders once, 1 on every frame. */
const ONCE = 0;
const EVERY_FRAME = 1;

/** The darkness and tint of a shadow from the map's `#aarrggbb` shadow colour; a map with none gets a half-dark black. */
export function shadowTint(shadowColor: string | null): { rgb: [number, number, number]; alpha: number } {
  const m = shadowColor === null ? null : /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(shadowColor);
  if (m === null) return { rgb: [0, 0, 0], alpha: 0.5 };
  const a = parseInt(m[1] as string, 16) / 255;
  return { rgb: [parseInt(m[2] as string, 16) / 255, parseInt(m[3] as string, 16) / 255, parseInt(m[4] as string, 16) / 255], alpha: a === 0 ? 0.5 : a };
}

/** The radius of the visible ground around the camera target, from where the four corners and the middle of the screen hit the ground; clamped to [150, 1400]. */
export function footprintRadius(frame: LookFrame): number {
  const c = frame.camera;
  const pts: ({ x: number; y: number } | null)[] = [c.groundAt(0, 0), c.groundAt(c.width, 0), c.groundAt(0, c.height), c.groundAt(c.width, c.height), c.groundAt(c.width / 2, c.height / 2)];
  let r = 0;
  for (const p of pts) if (p !== null) r = Math.max(r, Math.hypot(p.x - c.x, p.y - c.y));
  // the horizon corners give no ground point: fall back to the zoom
  if (pts[0] === null || pts[1] === null) r = Math.max(r, c.zoom * 0.9);
  return Math.max(150, Math.min(1400, r * 1.05));
}

/** The name of the light the shadow map is cast from (not the scene's own `sun`: see `createShadowLight`). */
export const SHADOW_LIGHT_NAME = 'lookShadowSun';

/**
 * The light the shadow map is cast from: a copy of the scene's sun that lights nothing. Babylon renders a shadow generator's map only while its light `isEnabled()`, and the map's object-light
 * rig (`map/timeOfDay.ts`, studio mode) disables the scene's sun so the four light slots of a unit's material go to the map's own lights. A generator on that sun never rendered: the map stayed
 * at its initial zeros, every ground pixel inside the fitted frustum read as "in shadow", and the ground was darkened and tinted by the map's shadow colour over the whole frustum, with a hard edge
 * where the frustum ends (docs/decisions.md, "Look fixes after the gate"). This light is enabled, so its map renders, and `includedOnlyMeshes` holds one hidden mesh, so no material counts it.
 */
export function createShadowLight(scene: Scene, sun: DirectionalLight): { light: DirectionalLight; nobody: Mesh } {
  const light = new DirectionalLight(SHADOW_LIGHT_NAME, sun.direction.clone(), scene);
  light.position = sun.position.clone();
  const nobody = new Mesh('lookShadowNobody', scene);
  nobody.setEnabled(false);
  nobody.isPickable = false;
  light.includedOnlyMeshes = [nobody];
  return { light, nobody };
}

export const createShadowsSubsystem: LookSceneFactory = (ctx) => {
  attachLookB(ctx);
  const sun = ctx.scene.getLightByName('sun');
  if (!(sun instanceof DirectionalLight)) return null; // no sun to cast from: nothing to draw
  return new Shadows(ctx, sun);
};

class Shadows implements LookSubsystem {
  readonly id = 'shadows' as const;
  private gen: ShadowGenerator | null = null;
  private active = false;
  private casters = 0;
  private candidates = 0;
  private mapCasters = 0;
  private mapCandidates = 0;
  private tint = shadowTint(null);
  private readonly unbind: () => void;
  private readonly tmp: AbstractMesh[] = [];
  private lastRadius = 0;
  private floatMap = true;
  private rebuilds = 0;
  private readonly batch: DepthBatch;
  /** The materials whose `lookShadowMap` sampler holds the generator's map. */
  private readonly bound = new Set<import('@babylonjs/core').ShaderMaterial>();

  private readonly sun: DirectionalLight;
  private readonly nobody: Mesh;

  constructor(private readonly ctx: LookSceneContext, scenesSun: DirectionalLight) {
    const made = createShadowLight(ctx.scene, scenesSun);
    this.sun = made.light;
    this.nobody = made.nobody;
    this.unbind = ctx.world.addBinder((m, v) => this.bind(m, v));
    this.batch = new DepthBatch(ctx.scene, 'lookShadow', (sub) => this.gen?.isReady(sub, true, false) === true);
  }

  mapChanged(map: { shadowColor: string | null } | null): void {
    this.tint = shadowTint(map?.shadowColor ?? null);
  }

  private ensure(): ShadowGenerator {
    if (this.gen !== null) return this.gen;
    // One channel where the map is a float: the terrain shader reads `.r` of it, and RGBA32F is 64 MB at 2048 x 2048 against 16 MB as R32F. The packed RGBA8 fallback (a context that
    // renders to no float) needs all four channels.
    const caps = readCaps(this.ctx.engine);
    const gen = new ShadowGenerator(SHADOW_MAP_SIZE, this.sun, true, null, caps.floatRender || caps.halfFloatRender);
    gen.bias = 0;
    gen.normalBias = 0;
    gen.forceBackFacesOnly = false;
    const rtt = gen.getShadowMap();
    if (rtt !== null) {
      rtt.refreshRate = EVERY_FRAME;
      rtt.renderList = [];
      // copies of one part are drawn once; `renderList` stays the list of casters
      rtt.getCustomRenderList = (_layer, list, length) => (list === null ? null : this.batch.merge(list, length));
      // the texture holds a float where the device renders to one; a packed RGBA8 otherwise
      this.floatMap = rtt.textureType === Constants.TEXTURETYPE_FLOAT || rtt.textureType === Constants.TEXTURETYPE_HALF_FLOAT;
    }
    this.gen = gen;
    return gen;
  }

  /**
   * After a context loss and restore: the generator's map type (float, half float or packed RGBA8) was chosen against the old context's capabilities and its framebuffer is incomplete if
   * the new one renders to fewer. Drop it; `ensure` makes a new one against the capabilities as they are, and `floatMap` (what the terrain shader decodes) follows from it.
   */
  graphicsRestored(): void {
    try { this.gen?.dispose(); } catch { /* it may hold objects of the dead context */ }
    this.gen = null;
    this.batch.clear();
    this.rebuilds++;
    // The frame loop is paused while the recovery runs, so the next `bind` is too late: the materials that held the disposed map get the stand-in now (the recovery audit reads them).
    for (const m of this.bound) m.setTexture('lookShadowMap', whiteTexture(this.ctx.scene));
    this.bound.clear();
  }

  private bind(m: import('@babylonjs/core').ShaderMaterial, _v: Readonly<WorldLookValues>): void {
    const gen = this.gen;
    const rtt = this.active && gen !== null ? gen.getShadowMap() : null;
    if (gen === null || rtt === null) {
      // Nothing to sample: a material that still holds a map that was disposed (a recovery drops the generator, `graphicsRestored`) gets the white stand-in back. A sampler left on a texture
      // with no GL object made the terrain stop drawing altogether (report 20261103-200546).
      if (this.bound.delete(m)) m.setTexture('lookShadowMap', whiteTexture(this.ctx.scene));
      return;
    }
    this.bound.add(m);
    const cam = this.ctx.scene.activeCamera;
    const mat: Matrix = gen.getTransformMatrix();
    m.setMatrix('lookShadowMatrix', mat);
    m.setVector4('lookShadowDepth', new Vector4(this.sun.getDepthMinZ(cam), this.sun.getDepthMinZ(cam) + this.sun.getDepthMaxZ(cam), 1 / SHADOW_MAP_SIZE, this.floatMap ? 0 : 1));
    m.setVector4('lookShadowColor', new Vector4(this.tint.rgb[0], this.tint.rgb[1], this.tint.rgb[2], this.tint.alpha));
    m.setVector4('lookShadowParams', new Vector4(this.floatMap ? 4e-7 : 1e-6, 0, 0, 0));
    m.setTexture('lookShadowMap', rtt);
  }

  update(frame: LookFrame): void {
    frameLookB(this.ctx, frame);
    const volumes = frame.lod.useShadowVolumes && frame.lod.id !== 'low' && frame.lod.id !== 'medium';
    const units = lookLink.units;
    if (!volumes || units === null) { this.setActive(false); return; }
    const gen = this.ensure();
    const rtt = gen.getShadowMap();
    if (rtt === null) return;
    // fit the sun's frustum to the ground around the camera target
    const c = frame.camera;
    const radius = footprintRadius(frame);
    this.lastRadius = radius;
    const dir = this.sun.direction.normalizeToNew();
    const texel = (2 * radius) / SHADOW_MAP_SIZE;
    const cx = Math.round(c.x / texel) * texel;
    const cy = Math.round(c.y / texel) * texel;
    const target = new Vector3(cx, c.heightAt(c.x, c.y), -cy);
    this.sun.position = target.subtract(dir.scale(LIGHT_DISTANCE));
    this.sun.shadowFrustumSize = 2 * radius;
    this.sun.shadowMinZ = MIN_Z;
    this.sun.shadowMaxZ = MAX_Z;
    // the casters: the model meshes of the volume-shadow objects near the camera target, nearest first
    const list: { d: number; skin: import('./skin').SkinInstance }[] = [];
    let seen = 0;
    units.forEachSkinned((id, skin, template, root, ghost, hologram) => {
      if (ghost || hologram || template.shadow.type !== 'volume') return; // a hologram casts no shadow
      const d = Math.hypot(root.position.x - c.x, -root.position.z - c.y);
      seen++;
      if (d > radius * 1.1) return;
      list.push({ d, skin });
    });
    this.candidates = seen;
    list.sort((a, b) => a.d - b.d);
    const meshes = this.tmp;
    meshes.length = 0;
    for (let i = 0; i < list.length; i++) {
      if (meshes.length >= MAX_CASTERS) break;
      list[i]!.skin.meshes(meshes, meshesForObject(i));
    }
    if (meshes.length > MAX_CASTERS) meshes.length = MAX_CASTERS;
    this.casters = meshes.length;
    // the map's trees, buildings and bridges, after the objects and capped on their own
    const before = meshes.length;
    this.mapCandidates = lookLink.mapShadows?.(meshes, c.x, c.y, radius, MAX_MAP_CASTERS) ?? 0;
    if (meshes.length > before + MAX_MAP_CASTERS) meshes.length = before + MAX_MAP_CASTERS;
    this.mapCasters = meshes.length - before;
    rtt.renderList = meshes.slice();
    this.setActive(true);
  }

  private setActive(on: boolean): void {
    this.active = on;
    this.ctx.world.values.shadowOn = on;
    const rtt = this.gen?.getShadowMap();
    if (rtt && !on) { rtt.renderList = []; rtt.refreshRate = ONCE; }
    else if (rtt && on && rtt.refreshRate !== EVERY_FRAME) rtt.refreshRate = EVERY_FRAME;
  }

  counters(): Readonly<Record<string, number>> {
    return { active: this.active ? 1 : 0, casters: this.casters, objects: this.candidates, mapCasters: this.mapCasters, mapCandidates: this.mapCandidates, radius: Math.round(this.lastRadius), float: this.floatMap ? 1 : 0, mapSize: SHADOW_MAP_SIZE, rebuilds: this.rebuilds };
  }

  dispose(): void {
    this.unbind();
    this.ctx.world.values.shadowOn = false;
    this.gen?.dispose();
    this.gen = null;
    this.batch.clear();
    this.sun.dispose();
    this.nobody.dispose();
  }
}
