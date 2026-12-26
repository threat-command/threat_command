// "GL_INVALID_OPERATION: glDrawElements: Two textures of different types use the same sampler location" (a warning, 256 of them at start-up, every draw that logs it fails): the terrain program
// declares a sampler2DArray (`terrain`) beside plain sampler2Ds, and a sampler2D nobody has set reads unit 0, where the array is bound. The look chunks' samplers (shadow map, cloud map) were set by
// binders that run later, or never (Low and Medium, `?look=-shadows`, `-clouds`). Every declared sampler must have a texture the moment the material exists.
import { Constants, NullEngine, RawTexture, Scene } from '@babylonjs/core';
import type { RawTexture2DArray, ShaderMaterial } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTerrainMaterial, terrainFragmentSource } from '@threat-command/client/map/terrainMaterial';
import { spliceChunks, terrainChunks } from '@threat-command/client/map/terrainShaderChunks';

let engine: NullEngine;
let scene: Scene;
beforeEach(() => { engine = new NullEngine(); scene = new Scene(engine); });
afterEach(() => { scene.dispose(); engine.dispose(); });

const tex = (): RawTexture => RawTexture.CreateRGBATexture(new Uint8Array([1, 2, 3, 255]), 1, 1, scene, false, false, Constants.TEXTURE_NEAREST_SAMPLINGMODE);

/** The names of the `uniform sampler...` declarations of a GLSL source. */
const declared = (glsl: string): string[] => [...glsl.matchAll(/uniform\s+sampler\w+\s+(\w+)\s*;/g)].map((m) => m[1] as string);

describe('the terrain material binds every sampler it declares', () => {
  it('including the look chunks\' shadow and cloud samplers, before any binder has run (no shadow map, no cloud subsystem)', () => {
    const mat = createTerrainMaterial(scene, { terrain: tex() as unknown as RawTexture2DArray, cells: tex(), cliffs: tex(), slotInfo: tex(), macro: null, cellCount: [4, 4], border: 0, layerCount: 1 });
    const bound = new Set(Object.keys((mat as unknown as { _textures: Record<string, unknown> })._textures));
    const names = declared(terrainFragmentSource());
    expect(names.length).toBeGreaterThanOrEqual(7);
    for (const name of names) expect(bound.has(name), `sampler ${name} is unset: it would read unit 0 (the sampler2DArray)`).toBe(true);
    // the chunks' own list agrees with what the GLSL declares
    for (const name of spliceChunks(terrainChunks()).samplers) expect(names).toContain(name);
    void (mat as ShaderMaterial);
  });
});
