// The 2050 unit light (render/light2050.ts): sun C of the 2026-10-24 look review, applied to the sun and to the shadow map's light.
import { DirectionalLight, HemisphericLight, NullEngine, Scene, Vector3 } from '@babylonjs/core';
import { describe, expect, it } from 'vitest';
import { applyLight2050, sun2050Direction } from '../src/render/light2050';
import { SHADOW_LIGHT_NAME } from '../src/render/shadows';

describe('2050 light', () => {
  it('the sun comes from 40 degrees up, behind and to the right of the default camera (which looks along -z)', () => {
    const d = sun2050Direction();
    expect(d.y).toBeCloseTo(-0.6428, 3);   // travels down at 40 degrees
    expect(d.z).toBeCloseTo(0.6943, 3);    // toward the camera: the light is behind the units as the camera sees them
    expect(d.x).toBeCloseTo(-0.3237, 3);   // from the right
  });

  it('sets the sun, the shadow light, the fill and the environment', () => {
    const scene = new Scene(new NullEngine());
    const sun = new DirectionalLight('sun', new Vector3(-0.5, -1, -0.35), scene);
    const shadow = new DirectionalLight(SHADOW_LIGHT_NAME, new Vector3(-0.5, -1, -0.35), scene);
    const hemi = new HemisphericLight('hemi', new Vector3(0, 1, 0), scene);
    applyLight2050(scene);
    for (const l of [sun, shadow]) {
      expect(l.direction.x).toBeCloseTo(-0.3237, 3);
      expect(l.direction.y).toBeCloseTo(-0.6428, 3);
      expect(l.direction.z).toBeCloseTo(0.6943, 3);
    }
    expect(sun.intensity).toBe(2.6);
    expect(hemi.intensity).toBe(0.05);
    expect(scene.environmentIntensity).toBe(0.5);
    expect(scene.imageProcessingConfiguration.contrast).toBe(1.15);
  });
});
