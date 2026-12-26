// The packed-depth path of the shroud (render/shroudLayer.ts): a context that cannot render to a float target gets a depth map of `gl_FragCoord.z` packed into RGBA8, and the
// shader turns it back into a distance along the view direction. The arithmetic is checked here against Babylon's own perspective projection, and the RGBA8 packing round trip
// (Babylon's `pack` / `unpack` of the depth renderer) at the precision the fog needs. What the real shader does with it is compared with the float path in the browser
// (docs/client/context-loss.md).
import { Matrix, Vector3 } from '@babylonjs/core';
import { describe, expect, it } from 'vitest';
import { DEPTH_SCALE, packedDepthToViewDistance } from '../src/render/shroudLayer';

const NEAR = 5;
const FAR = 8000; // the game camera's range (scene.ts)

/** `gl_FragCoord.z` of a point `d` in front of the camera, through Babylon's right-handed perspective matrix (the scene is right handed; WebGL depth range 0..1). */
function fragCoordZ(d: number, fov = 0.67, aspect = 1.78): number {
  const m = Matrix.PerspectiveFovRH(fov, aspect, NEAR, FAR);
  const ndc = Vector3.TransformCoordinates(new Vector3(0, 0, -d), m);
  return ndc.z * 0.5 + 0.5;
}

/** Babylon's `pack` (ShadersInclude/packingFunctions) as the GPU runs it, each channel stored in 8 bits. */
function pack(depth: number): number[] {
  const shift = [255 * 255 * 255, 255 * 255, 255, 1];
  const fract = (x: number): number => x - Math.floor(x);
  const r = shift.map((s) => fract(depth * s)) as [number, number, number, number];
  const out = [r[0], r[1] - r[0] / 255, r[2] - r[1] / 255, r[3] - r[2] / 255];
  return out.map((c) => Math.round(c * 255) / 255);
}
const unpack = (c: number[]): number => (c[0] as number) / (255 * 255 * 255) + (c[1] as number) / (255 * 255) + (c[2] as number) / 255 + (c[3] as number);

describe('packed shroud depth', () => {
  it('turns gl_FragCoord.z back into the distance it came from, across the camera range', () => {
    for (const d of [5.5, 20, 100, 232, 400, 747, 1500, 3000, 7999]) {
      const back = packedDepthToViewDistance(fragCoordZ(d), NEAR, FAR);
      expect(Math.abs(back - d) / d).toBeLessThan(1e-4); // Babylon's matrix is single precision: the error grows with the distance
    }
  });

  it('does not depend on the field of view or the aspect (the terms of the matrix in z are the same)', () => {
    for (const fov of [0.4, 0.67, 1.1]) for (const aspect of [1, 1.78, 2.4]) {
      expect(packedDepthToViewDistance(fragCoordZ(750, fov, aspect), NEAR, FAR)).toBeCloseTo(750, 1);
    }
  });

  it('survives the RGBA8 packing at a precision far finer than a fog cell (10 world units)', () => {
    for (const d of [30, 232, 747, 2000]) {
      const through = unpack(pack(fragCoordZ(d)));
      expect(Math.abs(packedDepthToViewDistance(through, NEAR, FAR) - d)).toBeLessThan(0.5);
    }
  });

  it('the half-size depth map holds a quarter of the pixels of the full-size one', () => {
    expect(DEPTH_SCALE * DEPTH_SCALE).toBe(0.25);
  });
});
