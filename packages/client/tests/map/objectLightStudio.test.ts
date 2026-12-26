// The object-light rig puts the studio lights away while the map's lighting is in force: a disabled light takes no slot of a unit material's four. It must leave alone a light that lights no
// mesh (`includedOnlyMeshes`): the shadow map's light. Babylon renders a shadow generator's map only while its light is enabled, and the rig disabled every light that was not its own, so the
// shadow map never rendered and the whole ground inside the shadow frustum read as "in shadow" (darkened and tinted, with a hard edge at the frustum's end).
import { DirectionalLight, FreeCamera, HemisphericLight, Mesh, NullEngine, Scene, Vector3 } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setLookDataSource } from '../../src/look/lookData';
import type { LookSceneContext } from '../../src/look/worldLook';
import { createObjectLightSubsystem } from '../../src/map/timeOfDay';

let engine: NullEngine;
let scene: Scene;

const light = (ambient: [number, number, number], diffuse: [number, number, number], direction: [number, number, number]) => ({ ambient, diffuse, direction });
const objects = [light([0.5, 0.4, 0.3], [0.9, 0.7, 0.6], [-0.5, 0.25, -0.75]), light([0, 0, 0], [0, 0, 0], [0, 0, -1]), light([0, 0, 0], [0, 0, 0], [0, 0, -1])];
const look = { lighting: { morning: { objects, terrain: [] }, afternoon: { objects, terrain: [] }, evening: { objects, terrain: [] }, night: { objects, terrain: [] } } };

beforeEach(() => {
  engine = new NullEngine();
  scene = new Scene(engine);
  scene.activeCamera = new FreeCamera('cam', new Vector3(0, 10, -10), scene);
  setLookDataSource({
    skinDoc: () => Promise.resolve({ lighting: 'map', infantryLightScale: { morning: 1, afternoon: 1, evening: 2, night: 2 } }),
    skinFile: () => Promise.resolve(null),
    mapLook: () => Promise.resolve(look as never),
  });
});
afterEach(() => { setLookDataSource(null); scene.dispose(); engine.dispose(); });

const flush = async (): Promise<void> => { for (let i = 0; i < 6; i++) await Promise.resolve(); };

describe('the object-light rig and the lights it leaves alone', () => {
  it('disables the studio lights, but not a light that is restricted to no mesh', async () => {
    const hemi = new HemisphericLight('hemi', new Vector3(0, 1, 0), scene);
    const sun = new DirectionalLight('sun', new Vector3(-0.5, -1, -0.35), scene);
    const shadowLight = new DirectionalLight('lookShadowSun', new Vector3(-0.5, -1, -0.35), scene);
    const nobody = new Mesh('nobody', scene);
    shadowLight.includedOnlyMeshes = [nobody];
    const sub = createObjectLightSubsystem({ scene } as unknown as LookSceneContext)!;
    sub.mapChanged?.({ id: 'zh.test', timeOfDay: 'afternoon', shadowColor: null, snowy: false } as never);
    await flush();
    expect(sun.isEnabled(), 'the studio sun is put away').toBe(false);
    expect(hemi.isEnabled(), 'the studio hemisphere is put away').toBe(false);
    expect(shadowLight.isEnabled(), 'the shadow map\'s light stays enabled').toBe(true);
    sub.mapChanged?.(null);
    expect(sun.isEnabled(), 'the studio is restored with the map gone').toBe(true);
    expect(shadowLight.isEnabled()).toBe(true);
    sub.dispose?.();
  });
});
