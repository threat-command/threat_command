// Studio light, shared by the viewer and the game: image-based lighting from a studio HDRI plus neutral PBR tone
// mapping, so PBR unit packs read as they do in their concept renders. Without an environment, PBR metal has nothing to
// reflect and renders dull and dark. The terrain is a ShaderMaterial with baked vertex light, so it is unaffected.
import { HDRCubeTexture, ImageProcessingConfiguration, type DirectionalLight, type HemisphericLight, type Scene } from '@babylonjs/core';

const STUDIO_HDR = new URL('./env/studio_small_09_1k.hdr', import.meta.url).href;

/** Light levels with the studio environment on; the HDRI supplies the fill the hemisphere light gave before. */
export const STUDIO_LEVELS = { environmentIntensity: 1.0, exposure: 1.15, hemi: 0.2, sun: 1.8 } as const;

export function studioEnvironment(scene: Scene): HDRCubeTexture {
  const env = new HDRCubeTexture(STUDIO_HDR, scene, 256, false, true, false, true);
  // After a context restore Babylon rebuilds this float cube from its stored data and calls glGenerateMipmap on it, which the browser rejects ("GL_INVALID_OPERATION: Texture format
  // does not support mipmap generation", report 20261106-205800). The prefiltered levels were made on the first load; a rebuild must not try to generate them again.
  env.onLoadObservable.add(() => { const t = env.getInternalTexture(); if (t !== null) t.generateMipMaps = false; });
  return env;
}

/** Turns studio light on (env given) or back to the plain two-light setup (env null, with that setup's intensities). */
export function applyStudioLight(scene: Scene, env: HDRCubeTexture | null, hemi: HemisphericLight, sun: DirectionalLight,
  plain: { hemi: number; sun: number }): void {
  const ip = scene.imageProcessingConfiguration;
  scene.environmentTexture = env;
  if (env) {
    scene.environmentIntensity = STUDIO_LEVELS.environmentIntensity;
    ip.toneMappingEnabled = true;
    ip.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_KHR_PBR_NEUTRAL;
    ip.exposure = STUDIO_LEVELS.exposure;
    hemi.intensity = STUDIO_LEVELS.hemi;
    sun.intensity = STUDIO_LEVELS.sun;
  } else {
    ip.toneMappingEnabled = false;
    ip.exposure = 1;
    hemi.intensity = plain.hemi;
    sun.intensity = plain.sun;
  }
}
