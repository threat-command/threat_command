// The 2050 game's unit light (solar.io, 2026-10-24, the look review's sun C). The studio light the game starts with puts a high sun behind the
// default camera and a strong fill, so the PBR units read flat; a lower sun from behind and to the right of the camera, with less fill and a
// little contrast, gives their panels and seams a lit side and a shaded side, as their Blender renders have. The Zero Hour game keeps its own.
import { Color3, Vector3, type Light, type Scene } from '@babylonjs/core';
import { SHADOW_LIGHT_NAME } from './shadows';
import { SUN_BEARING_DEG } from '@threat-command/client/look/envLook';
import type { Atmosphere } from '@threat-command/client/look/atmosphere';

/** Sun elevation above the ground, and its bearing from the default camera's view (the camera looks along -z): 0 behind the camera, 180 facing it. */
export const SUN_2050 = { elevationDeg: 40, bearingDeg: SUN_BEARING_DEG, sun: 2.6, hemi: 0.05, environment: 0.5, contrast: 1.15 } as const;

/** The direction the 2050 sun's light travels (Babylon axes). */
export function sun2050Direction(elevationDeg: number = SUN_2050.elevationDeg): Vector3 {
  const a = (SUN_2050.bearingDeg * Math.PI) / 180;
  const e = (elevationDeg * Math.PI) / 180;
  return new Vector3(-Math.sin(a) * Math.cos(e), -Math.sin(e), -Math.cos(a) * Math.cos(e));
}

/** Sets the 2050 light on the scene: the sun and the shadow map's light share the direction. */
export function applyLight2050(scene: Scene, elevationDeg: number = SUN_2050.elevationDeg): void {
  const dir = sun2050Direction(elevationDeg);
  for (const l of scene.lights) {
    if (l.name === 'sun' || l.name === SHADOW_LIGHT_NAME) (l as unknown as { direction: Vector3 }).direction.copyFrom(dir);
    if (l.name === 'sun') l.intensity = SUN_2050.sun;
    if (l.name === 'hemi') l.intensity = SUN_2050.hemi;
  }
  scene.environmentIntensity = SUN_2050.environment;
  scene.imageProcessingConfiguration.contrast = SUN_2050.contrast;
}

/** The way a map look's light travels (EA lightPos: x east, y north, z up) as a Babylon direction (y up, z south). */
export function lightPosDirection(d: readonly [number, number, number]): Vector3 {
  return new Vector3(d[0], d[2], -d[1]).normalize();
}

/** Points the sun and the shadow map's light along `dir`, their strengths unchanged: the 2050 menu's backdrop, whose trees and houses take the light its ground was baked with. */
export function aimSun(scene: Scene, dir: Vector3): void {
  for (const l of scene.lights) if (l.name === 'sun' || l.name === SHADOW_LIGHT_NAME) (l as unknown as { direction: Vector3 }).direction.copyFrom(dir);
}

/** What the sun and the hemisphere light were before an atmosphere touched them, so the no-atmosphere game (and the menu backdrop after a game) gets them back exactly. */
const untouched = new WeakMap<Light, { diffuse: Color3; ground: Color3 | null; intensity: number }>();

/**
 * The 2050 atmosphere's light (look/atmosphere.ts) on the scene, after `applyLight2050` (which sets the direction and the base strengths): the sun's colour and strength, the sky light's
 * colour, ground colour and strength. `null` restores what the lights were. The direction and the shadow light's follow `applyLight2050(scene, atmos.sun.elevationDeg)`; exposure,
 * contrast and tone mapping are not touched.
 */
export function applyAtmosphereLight(scene: Scene, atmos: Atmosphere | null): void {
  for (const l of scene.lights) {
    if (l.name !== 'sun' && l.name !== 'hemi') continue;
    const hemi = l as unknown as { groundColor?: Color3 };
    if (!untouched.has(l)) untouched.set(l, { diffuse: l.diffuse.clone(), ground: hemi.groundColor?.clone() ?? null, intensity: l.intensity });
    const was = untouched.get(l) as { diffuse: Color3; ground: Color3 | null; intensity: number };
    if (atmos === null) {
      l.diffuse = was.diffuse.clone();
      if (hemi.groundColor !== undefined && was.ground !== null) hemi.groundColor = was.ground.clone();
      l.intensity = was.intensity;
      continue;
    }
    if (l.name === 'sun') {
      l.diffuse = new Color3(...atmos.sun.color);
      l.intensity = SUN_2050.sun * atmos.sun.intensity;
    } else {
      l.diffuse = new Color3(...atmos.hemi.color);
      if (hemi.groundColor !== undefined) hemi.groundColor = new Color3(...atmos.hemi.ground);
      l.intensity = atmos.hemi.intensity;
    }
  }
}
