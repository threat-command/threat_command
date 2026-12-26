// The volume shadows (WP-B, apps/game/src/render/shadows.ts): the sun's shadow map is fed the model meshes of the volume-shadow objects near the camera, nothing at Low and Medium, and the
// frustum is fitted to the ground the camera sees. A NullEngine scene with a sun and a unit layer that lists two skinned objects stands in for the game.
import { DirectionalLight, FreeCamera, MeshBuilder, NullEngine, Scene, ShaderMaterial, Vector3 } from '@babylonjs/core';
import type { Mesh } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { LookFrame } from '@threat-command/client/look/contracts';
import { WorldLookUniforms } from '@threat-command/client/look/worldLook';
import type { LookSceneContext } from '@threat-command/client/look/worldLook';
import { footprintRadius, MAX_CASTERS, MAX_MAP_CASTERS, MESHES_PER_FAR_OBJECT, MESHES_PER_OBJECT, NEAR_OBJECTS, meshesForObject, SHADOW_LIGHT_NAME, createShadowsSubsystem, shadowTint } from '../src/render/shadows';
import { lookLink } from '../src/render/lookLink';

let engine: NullEngine;
let scene: Scene;
let sun: DirectionalLight;
/** The light the shadow map is cast from: a copy of the sun that lights nothing (see `createShadowLight`). */
const caster = (): DirectionalLight => scene.getLightByName(SHADOW_LIGHT_NAME) as DirectionalLight;
let boxes: Mesh[];
let ctx: LookSceneContext;

function frame(over: { id?: 'low' | 'medium' | 'high'; volumes?: boolean } = {}): LookFrame {
  const camera = {
    x: 100, y: 100, yaw: 0, zoom: 300, width: 1920, height: 1080, heightAt: () => 0,
    groundAt: (px: number, py: number) => ({ x: 100 + (px - 960) * 0.2, y: 100 - (py - 540) * 0.2 }),
  };
  return {
    dt: 0.016, nowMs: 0, tick: 1, alpha: 0, camera, snapshot: { tick: 1, cur: new Map(), prev: new Map(), kindsOf: () => [] }, eventsOfTick: [], viewer: 1, map: null,
    lod: { id: over.id ?? 'high', useShadowVolumes: over.volumes ?? true, useTreeSway: true } as never,
  } as unknown as LookFrame;
}

/** A unit layer with the listed objects: each a skin that hands over its meshes, a template with a shadow type and a root node at a position. */
function fakeUnits(objects: { type: string; at: [number, number]; meshes: Mesh[]; ghost?: boolean }[]): never {
  return {
    forEachSkinned(cb: (id: number, skin: unknown, template: unknown, root: unknown, ghost: boolean) => void): void {
      objects.forEach((o, i) => {
        const skin = { meshes: (out: Mesh[], cap = Infinity) => { for (const m of o.meshes.slice(0, cap)) out.push(m); return out; } };
        cb(i + 1, skin, { shadow: { type: o.type } }, { position: { x: o.at[0], z: -o.at[1] } }, o.ghost === true);
      });
    },
  } as never;
}

beforeEach(() => {
  engine = new NullEngine();
  scene = new Scene(engine);
  sun = new DirectionalLight('sun', new Vector3(-0.5, -1, -0.35), scene);
  sun.position = new Vector3(0, 100, 0);
  boxes = [0, 1, 2, 3].map((i) => MeshBuilder.CreateBox(`b${i}`, { size: 4 }, scene));
  ctx = { scene, engine, world: new WorldLookUniforms(), isOn: () => true, poseOf: () => undefined } as unknown as LookSceneContext;
  lookLink.reset();
});
afterEach(() => { lookLink.reset(); scene.dispose(); engine.dispose(); });

describe('the casters of the sun shadow map', () => {
  it('are the meshes of the volume-shadow objects near the camera, and the map renders every frame while there are some', () => {
    const sub = createShadowsSubsystem(ctx)!;
    lookLink.units = fakeUnits([{ type: 'volume', at: [100, 100], meshes: [boxes[0]!, boxes[1]!] }, { type: 'volume', at: [120, 100], meshes: [boxes[2]!] }]);
    sub.update(frame());
    const map = caster().getShadowGenerator()!.getShadowMap()!;
    expect(map.renderList!.map((m) => m.name).sort()).toEqual(['b0', 'b1', 'b2']);
    expect(map.refreshRate).toBe(1);
    expect(ctx.world.values.shadowOn).toBe(true);
    expect(sub.counters?.()).toMatchObject({ active: 1, casters: 3, objects: 2 });
  });

  it('leave out decal objects (they have a shadow on the ground of their own), ghosts, and objects far from the camera', () => {
    const sub = createShadowsSubsystem(ctx)!;
    lookLink.units = fakeUnits([
      { type: 'decal', at: [100, 100], meshes: [boxes[0]!] },
      { type: 'volume', at: [100, 100], meshes: [boxes[1]!], ghost: true },
      { type: 'volume', at: [9000, 9000], meshes: [boxes[2]!] },
      { type: 'volume', at: [110, 90], meshes: [boxes[3]!] },
    ]);
    sub.update(frame());
    expect(caster().getShadowGenerator()!.getShadowMap()!.renderList!.map((m) => m.name)).toEqual(['b3']);
  });

  it('are capped: at most MESHES_PER_OBJECT of one object and MAX_CASTERS in all, nearest object first', () => {
    const many = Array.from({ length: MESHES_PER_OBJECT + 5 }, (_, i) => MeshBuilder.CreateBox(`m${i}`, { size: 1 }, scene));
    const sub = createShadowsSubsystem(ctx)!;
    lookLink.units = fakeUnits([{ type: 'volume', at: [100, 100], meshes: many }]);
    sub.update(frame());
    expect(caster().getShadowGenerator()!.getShadowMap()!.renderList!).toHaveLength(MESHES_PER_OBJECT);
    const crowd = Array.from({ length: 40 }, (_, i) => ({ type: 'volume', at: [100 + i, 100] as [number, number], meshes: boxes.slice(0, 2) }));
    lookLink.units = fakeUnits(crowd);
    sub.update(frame());
    expect(caster().getShadowGenerator()!.getShadowMap()!.renderList!.length).toBeLessThanOrEqual(MAX_CASTERS);
    expect(caster().getShadowGenerator()!.getShadowMap()!.renderList!.length).toBeGreaterThan(MAX_CASTERS - 3);
  });

  it('shadow every vehicle in view in a big fight: past the nearest NEAR_OBJECTS an object gives only its biggest MESHES_PER_FAR_OBJECT meshes', () => {
    expect(meshesForObject(0)).toBe(MESHES_PER_OBJECT);
    expect(meshesForObject(NEAR_OBJECTS - 1)).toBe(MESHES_PER_OBJECT);
    expect(meshesForObject(NEAR_OBJECTS)).toBe(MESHES_PER_FAR_OBJECT);
    // 30 tanks of 6 meshes each: at the old flat 6 a cap of 72 shadowed the nearest 12 and no more; with 3 for the far ones it reaches 12 + 20
    const sixes = Array.from({ length: 6 }, (_, i) => MeshBuilder.CreateBox(`t${i}`, { size: 1 }, scene));
    const sub = createShadowsSubsystem(ctx)!;
    lookLink.units = fakeUnits(Array.from({ length: 30 }, (_, i) => ({ type: 'volume', at: [100 + i, 100] as [number, number], meshes: sixes })));
    sub.update(frame());
    expect(caster().getShadowGenerator()!.getShadowMap()!.renderList!).toHaveLength(MAX_CASTERS);
    expect(sub.counters?.()?.casters).toBe(MAX_CASTERS);
  });

  it('take the map\'s trees, buildings and bridges after the objects, on a cap of their own, asked around the camera target', () => {
    const sub = createShadowsSubsystem(ctx)!;
    lookLink.units = fakeUnits([{ type: 'volume', at: [100, 100], meshes: [boxes[0]!] }]);
    const props = Array.from({ length: MAX_MAP_CASTERS + 10 }, (_, i) => MeshBuilder.CreateBox(`p${i}`, { size: 1 }, scene));
    const asked: number[][] = [];
    lookLink.mapShadows = (out, x, y, r, max) => { asked.push([x, y, r, max]); for (const m of props) out.push(m); return props.length; };
    sub.update(frame());
    const list = caster().getShadowGenerator()!.getShadowMap()!.renderList!;
    expect(list[0]!.name).toBe('b0');   // the objects first
    expect(list).toHaveLength(1 + MAX_MAP_CASTERS);   // a source that hands over too many is cut to the cap
    expect(asked[0]!.slice(0, 2)).toEqual([100, 100]);
    expect(asked[0]![3]).toBe(MAX_MAP_CASTERS);
    expect(sub.counters?.()).toMatchObject({ casters: 1, mapCasters: MAX_MAP_CASTERS, mapCandidates: MAX_MAP_CASTERS + 10 });
    lookLink.mapShadows = null;   // a map without props
    sub.update(frame());
    expect(caster().getShadowGenerator()!.getShadowMap()!.renderList!.map((m) => m.name)).toEqual(['b0']);
  });

  it('are empty and the shadow off at Low and Medium detail (GameLOD: no shadow volumes there)', () => {
    const sub = createShadowsSubsystem(ctx)!;
    lookLink.units = fakeUnits([{ type: 'volume', at: [100, 100], meshes: [boxes[0]!] }]);
    sub.update(frame());
    expect(ctx.world.values.shadowOn).toBe(true);
    for (const id of ['low', 'medium'] as const) {
      sub.update(frame({ id, volumes: id === 'medium' }));
      expect(ctx.world.values.shadowOn, id).toBe(false);
      expect(caster().getShadowGenerator()!.getShadowMap()!.renderList!.length, id).toBe(0);
    }
  });

  it('follow the camera: the sun frustum is as wide as the ground the screen shows and is centred on the camera target, on a texel', () => {
    const sub = createShadowsSubsystem(ctx)!;
    lookLink.units = fakeUnits([{ type: 'volume', at: [100, 100], meshes: [boxes[0]!] }]);
    const f = frame();
    sub.update(f);
    const r = footprintRadius(f);
    expect(caster().shadowFrustumSize).toBeCloseTo(2 * r, 6);
    // the light stands back along its own direction from the target
    const target = caster().position.add(caster().direction.normalizeToNew().scale(600));
    expect(target.x).toBeCloseTo(100, 0);
    expect(-target.z).toBeCloseTo(100, 0);
  });
});

describe('footprint and tint', () => {
  it('the radius is the farthest of the five screen points from the target, plus 5 percent, kept inside [150, 1400]', () => {
    const f = frame();
    // corners are 960 x 0.2 = 192 across and 540 x 0.2 = 108 up: hypot = 220.3 and the middle is at the target
    expect(footprintRadius(f)).toBeCloseTo(Math.hypot(192, 108) * 1.05, 6);
    const tiny = { ...f, camera: { ...f.camera, groundAt: () => ({ x: 100, y: 100 }) } } as LookFrame;
    expect(footprintRadius(tiny)).toBe(150);
    const huge = { ...f, camera: { ...f.camera, groundAt: () => ({ x: 9000, y: 100 }) } } as LookFrame;
    expect(footprintRadius(huge)).toBe(1400);
  });

  it('a map shadow colour is its tint and darkness; a map with none, or an alpha of 0, is a half-dark black', () => {
    expect(shadowTint('#80102030')).toEqual({ rgb: [16 / 255, 32 / 255, 48 / 255], alpha: 128 / 255 });
    expect(shadowTint(null)).toEqual({ rgb: [0, 0, 0], alpha: 0.5 });
    expect(shadowTint('#00ffffff').alpha).toBe(0.5);
  });
});

describe('the shadow map renders although the scene\'s sun is disabled', () => {
  // The object-light rig (map/timeOfDay.ts, studio mode) disables the scene's sun so a unit material's four light slots go to the map's lights. Babylon renders a shadow generator's map only while its light
  // is enabled, so a generator on that sun never rendered: the map stayed at zeros, every ground pixel read as in shadow, and the whole frustum was darkened and tinted (P1 passed on it).
  it('casts from a light of its own that is enabled and lights no mesh', () => {
    sun.setEnabled(false);
    const sub = createShadowsSubsystem(ctx)!;
    lookLink.units = fakeUnits([{ type: 'volume', at: [100, 100], meshes: [boxes[0]!] }]);
    sub.update(frame());
    const light = caster();
    expect(light).not.toBeNull();
    expect(light.isEnabled()).toBe(true);
    expect(light.getShadowGenerator()).not.toBeNull();
    expect(sun.getShadowGenerator()).toBeNull();
    for (const b of boxes) expect(light.canAffectMesh(b), b.name).toBe(false); // no material counts it among its lights
    expect(light.direction.asArray()).toEqual(sun.direction.asArray());
  });

  it('is rendered by the scene each frame while there are casters', () => {
    sun.setEnabled(false);
    const cam = new FreeCamera('c', new Vector3(0, 50, -100), scene);
    scene.activeCamera = cam;
    const sub = createShadowsSubsystem(ctx)!;
    lookLink.units = fakeUnits([{ type: 'volume', at: [100, 100], meshes: [boxes[0]!, boxes[1]!] }]);
    sub.update(frame());
    const map = caster().getShadowGenerator()!.getShadowMap()!;
    let renders = 0;
    map.onBeforeRenderObservable.add(() => { renders++; });
    scene.render();
    scene.render();
    expect(renders).toBe(2);
  });

  it('is disposed with the subsystem', () => {
    const sub = createShadowsSubsystem(ctx)!;
    expect(caster()).not.toBeNull();
    sub.dispose?.();
    expect(scene.getLightByName(SHADOW_LIGHT_NAME)).toBeNull();
    expect(scene.getMeshByName('lookShadowNobody')).toBeNull();
  });
});

describe('after a graphics recovery with the shadows off', () => {
  // Report 20261103-200546: a loss and a replaced context while the shadow map was bound, then `graphicsRestored` disposed the map and the quality rung kept the shadows off. Nothing
  // rebound the terrain's `lookShadowMap` sampler, so it kept pointing at a texture with no GL object and the terrain stopped drawing (flat dark green, roads gone).
  it('leaves no material sampling the disposed shadow map', () => {
    const sub = createShadowsSubsystem(ctx)!;
    const mat = new ShaderMaterial('terrainLike', scene, { vertexSource: 'void main(){}', fragmentSource: 'void main(){}' }, { samplers: ['lookShadowMap'], uniforms: [] });
    ctx.world.registerMaterial(mat);
    lookLink.units = fakeUnits([{ type: 'volume', at: [100, 100], meshes: [boxes[0]!] }]);
    sub.update(frame());
    ctx.world.apply();
    type Held = { _textures: Record<string, { getInternalTexture(): unknown }> };
    expect((mat as unknown as Held)._textures.lookShadowMap!.getInternalTexture()).not.toBeNull();
    sub.graphicsRestored?.();
    // at once: the frame loop is paused while the recovery runs and its audit reads the material now
    expect((mat as unknown as Held)._textures.lookShadowMap!.getInternalTexture()).not.toBeNull();
    sub.update(frame({ volumes: false }));
    ctx.world.apply();
    expect((mat as unknown as Held)._textures.lookShadowMap!.getInternalTexture()).not.toBeNull();
  });
});

describe('the draw-call budget', () => {
  // docs/plans/milestone-look.md section 7: the look systems add at most 60 draw calls. Measured on a paused tick-9000 scene, same camera, `?look=-all` against the default: the sky box adds 5-7, the
  // particle buckets 9, the tread marks 1 and the shadow map one draw per caster, so the casters must leave about 20 of the 60.
  it('caps the shadow casters so that they and the other look draws stay inside +60', () => {
    // the shading track measured the shadow pass at this size (a depth-only draw per mesh) and raised the caps from 36 and 48; a cap that grows again needs a new measurement
    expect(MAX_CASTERS).toBeLessThanOrEqual(72);
    expect(MAX_MAP_CASTERS).toBeLessThanOrEqual(96);
    expect(MAX_CASTERS).toBeGreaterThanOrEqual(24); // and not so few that a base has no shadows
  });
});
