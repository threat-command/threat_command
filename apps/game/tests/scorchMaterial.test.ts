// Scorch marks are soft, alpha blended marks (EXScorch01.tga: `ScorchTextureClass::Apply` blends SRCALPHA / INVSRCALPHA with the texture's alpha). A Babylon StandardMaterial whose diffuse texture
// `hasAlpha` without `useAlphaFromDiffuseTexture` is alpha TESTED, which turned every mark into a solid black shape with a hard edge.
import { Constants, NullEngine, RawTexture, Scene } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createScorchMaterial } from '../src/render/terrainDecals';

let engine: NullEngine;
let scene: Scene;
beforeEach(() => { engine = new NullEngine(); scene = new Scene(engine); });
afterEach(() => { scene.dispose(); engine.dispose(); });

describe('the scorch material', () => {
  const tex = (): RawTexture => RawTexture.CreateRGBATexture(new Uint8Array([24, 24, 24, 90]), 1, 1, scene, false, false, Constants.TEXTURE_BILINEAR_SAMPLINGMODE);

  it('blends the texture\'s alpha: it is not alpha tested', () => {
    const mat = createScorchMaterial(scene, tex());
    expect(mat.needAlphaBlending()).toBe(true);
    expect(mat.needAlphaTesting()).toBe(false);
    expect(mat.alphaMode).toBe(Constants.ALPHA_COMBINE);
  });

  it('a multiply mark darkens the ground by the sheet and is faded by the vertex alpha, with the multiply blend', () => {
    const mat = createScorchMaterial(scene, tex(), 'multiply');
    expect(mat.alphaMode).toBe(Constants.ALPHA_MULTIPLY);
    expect(mat.needAlphaBlending()).toBe(true);
    const frag = (mat as unknown as { _shaderPath: { fragmentSource: string } })._shaderPath.fragmentSource;
    expect(frag).toContain('fragColor = vec4(mix(vec3(1.0), t.rgb, k), 1.0);');
    expect(frag).toContain('t.a * vColor.a');
  });

  it('lies on the ground without writing depth, from both sides', () => {
    const mat = createScorchMaterial(scene, tex());
    expect(mat.disableDepthWrite).toBe(true);
    expect(mat.backFaceCulling).toBe(false);
    expect(mat.zOffset).toBeLessThan(0);
  });

  it('reads the sheet through its one sampler, and takes both colour and alpha from it', () => {
    const mat = createScorchMaterial(scene, tex());
    expect(Object.keys((mat as unknown as { _textures: Record<string, unknown> })._textures)).toEqual(['scorchTex']);
    const frag = (mat as unknown as { _shaderPath: { fragmentSource: string } })._shaderPath.fragmentSource;
    expect(frag).toContain('fragColor = vec4(t.rgb, t.a * vColor.a);');
  });
});
