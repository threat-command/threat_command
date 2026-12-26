// The atmosphere's light on the scene (render/light2050.ts `applyAtmosphereLight`) and its sky dome (map/atmosSky.ts): a preset sets the sun and sky light and the dome, and taking it
// off puts the lights back exactly, so a game without `?atmos=` (and the menu backdrop after one) is what it was.
import { ArcRotateCamera, Color3, DirectionalLight, HemisphericLight, NullEngine, Scene, Vector3 } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ATMOSPHERES, sunTowardBabylon } from '@threat-command/client/look/atmosphere';
import { AtmosSky, ATMOS_SKY_NAME } from '@threat-command/client/map/atmosSky';
import { applyAtmosphereLight, applyLight2050, SUN_2050, sun2050Direction } from '../src/render/light2050';

let engine: NullEngine;
let scene: Scene;
beforeEach(() => {
  engine = new NullEngine();
  scene = new Scene(engine);
  new ArcRotateCamera('c', 0, 1, 10, Vector3.Zero(), scene).maxZ = 8000;
  const hemi = new HemisphericLight('hemi', new Vector3(0.2, 1, 0.1), scene);
  hemi.groundColor = new Color3(0.3, 0.32, 0.34);
  new DirectionalLight('sun', new Vector3(-0.5, -1, -0.35), scene);
});
afterEach(() => { scene.dispose(); engine.dispose(); });

const sun = (): DirectionalLight => scene.getLightByName('sun') as DirectionalLight;
const hemi = (): HemisphericLight => scene.getLightByName('hemi') as HemisphericLight;

describe('applyAtmosphereLight', () => {
  it('golden sets the amber sun at 1.05 times the 2050 sun, the bluish sky light and its strength', () => {
    applyLight2050(scene, ATMOSPHERES.golden.sun.elevationDeg);
    applyAtmosphereLight(scene, ATMOSPHERES.golden);
    expect(sun().diffuse.asArray()).toEqual([1.0, 0.68, 0.41]);
    expect(sun().intensity).toBeCloseTo(SUN_2050.sun * 1.05, 10);
    expect(hemi().diffuse.asArray()).toEqual([0.55, 0.68, 1.0]);
    expect(hemi().groundColor.asArray()).toEqual([0.30, 0.26, 0.22]);
    expect(hemi().intensity).toBe(0.22);
  });

  it('the sun travels along the preset\'s elevation, the same way the sky\'s sun glow points (opposite)', () => {
    applyLight2050(scene, 22);
    const toward = sunTowardBabylon(22);
    const dir = sun2050Direction(22);
    expect([-dir.x, -dir.y, -dir.z].map((v) => Math.round(v * 1e6) / 1e6)).toEqual(toward.map((v) => Math.round(v * 1e6) / 1e6));
    expect(sun().direction.y).toBeCloseTo(-Math.sin((22 * Math.PI) / 180), 10);
  });

  it('null puts the lights back exactly as they were before any atmosphere', () => {
    applyLight2050(scene);
    const before = { sun: sun().diffuse.asArray(), sunI: sun().intensity, hemi: hemi().diffuse.asArray(), ground: hemi().groundColor.asArray(), hemiI: hemi().intensity };
    applyAtmosphereLight(scene, ATMOSPHERES.haze);
    expect(sun().intensity).not.toBe(before.sunI);
    applyLight2050(scene); // the next game start resets the strengths, then
    applyAtmosphereLight(scene, null);
    expect({ sun: sun().diffuse.asArray(), sunI: sun().intensity, hemi: hemi().diffuse.asArray(), ground: hemi().groundColor.asArray(), hemiI: hemi().intensity }).toEqual(before);
  });
});

describe('AtmosSky', () => {
  it('a preset adds one dome and clears to the horizon colour; null removes it; a second apply reuses the dome', () => {
    const sky = new AtmosSky(scene);
    expect(sky.drawn).toBe(false);
    sky.apply(ATMOSPHERES.haze);
    expect(sky.drawn).toBe(true);
    expect(scene.meshes.filter((m) => m.name === ATMOS_SKY_NAME)).toHaveLength(1);
    expect([scene.clearColor.r, scene.clearColor.g, scene.clearColor.b].map((v) => Math.round(v * 100) / 100)).toEqual([0.6, 0.66, 0.68]);
    sky.apply(ATMOSPHERES.golden);
    expect(scene.meshes.filter((m) => m.name === ATMOS_SKY_NAME)).toHaveLength(1);
    sky.apply(null);
    expect(sky.drawn).toBe(false);
    expect(scene.meshes.filter((m) => m.name === ATMOS_SKY_NAME)).toHaveLength(0);
  });

  it('the dome is never a terrain mesh, so the shroud\'s depth pass never draws it (sky pixels have no depth and get no fog) and fits inside the far plane', () => {
    const sky = new AtmosSky(scene);
    sky.apply(ATMOSPHERES.clear);
    const dome = scene.getMeshByName(ATMOS_SKY_NAME)!;
    expect(dome.name.startsWith('terrain_')).toBe(false);
    expect(dome.isPickable).toBe(false);
    expect(dome.infiniteDistance).toBe(true);
    dome.computeWorldMatrix(true);
    expect(dome.getBoundingInfo().boundingSphere.radius).toBeLessThan(8000);
  });
});
