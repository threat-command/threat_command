// Owner: render. The Fray decoy look (solar.io, 2026-10-25): a decoy structure is a hologram to its owner and the owner's allies, the real building to everyone else.
//
// What a decoy IS stays in the sim: the template's `fsFake` kind (the ruleset flag the client already holds in `TemplateInfo.kinds`) and the template a Make Real replaces it with. This
// module only decides how to draw it. `hologramFor` is the rule; `HologramSwap` puts one shared material on a view's meshes and takes it off again, restoring each mesh's own material
// exactly; `createHologramMaterial` is the one shader for every hologram on screen.
//
// Cost and survival (the context-loss work): one `ShaderMaterial` for the whole layer, no per-object material, texture or clone; a hologram mesh is drawn once with that material instead of
// once with its own, so there is no extra render pass and no extra draw call. Nothing in it lives in a GPU resource Babylon cannot rebuild: the effect recompiles from its source on a restored
// context like every other ShaderMaterial in the scene, and the swap itself is CPU state (a mesh to its original material).
import { Constants, ShaderMaterial, Vector3, Vector4, type AbstractMesh, type Material, type Scene } from '@babylonjs/core';

/** The template kind the ruleset gives a fake (decoy) structure. */
export const DECOY_KIND = 'fsFake';
/** The template kind of a Ghost Army decoy unit (FI-7 R2, `u2050.Ghost`): the same rule, the same look (FI-7 slice E). */
export const GHOST_ARMY_KIND = 'ghost';

/**
 * Whether an object is drawn as a hologram for this viewer: a decoy template (`fsFake`, or a Ghost Army unit's `ghost`) whose owner is the viewer or the viewer's ally. An enemy, a neutral
 * and an observer see the real art, so to them a decoy is a unit like any other; the fogged last-seen picture of a structure (`ghost`, the argument) keeps its grey look. A decoy that Make
 * Real replaced has a real template, so it is false here and the art switches back by itself.
 */
export function hologramFor(kinds: readonly string[] | undefined, owner: number, isFriend: (owner: number) => boolean, ghost: boolean): boolean {
  if (ghost || kinds === undefined || !(kinds.includes(DECOY_KIND) || kinds.includes(GHOST_ARMY_KIND))) return false;
  return isFriend(owner);
}

/** The look, in one place: the icons' see-through acid green (`docs/skins/2050/fray/icon512/upgrade-decoy-mode.webp`). */
export const HOLOGRAM = {
  /** Body colour (linear rgb) and the paler colour the edge brightens to. */
  body: [0.55, 1.0, 0.5] as const,
  edge: [0.85, 1.0, 0.8] as const,
  /** Alpha of the see-through body, and what the edge and the scan lines add. */
  baseAlpha: 0.1,
  edgeAlpha: 0.6,
  scanAlpha: 0.22,
  /** Scan lines: one every `scanPeriod` world units of height, moving up at `scanSpeed` units per second (slow). */
  scanPeriod: 5,
  scanSpeed: 6,
};

const VERTEX = `#version 300 es
precision highp float;
in vec3 position;
in vec3 normal;
uniform mat4 world;
uniform mat4 worldView;
uniform mat4 worldViewProjection;
out vec3 vViewNormal;
out vec3 vViewPos;
out float vWorldY;
void main() {
  vec4 p = vec4(position, 1.0);
  vViewPos = (worldView * p).xyz;
  vViewNormal = mat3(worldView) * normal;
  vWorldY = (world * p).y;
  gl_Position = worldViewProjection * p;
}`;

const FRAGMENT = `#version 300 es
precision highp float;
in vec3 vViewNormal;
in vec3 vViewPos;
in float vWorldY;
uniform float time;
uniform vec3 bodyColor;
uniform vec3 edgeColor;
uniform vec4 alphas; // base, edge, scan, scan frequency (radians per world unit)
uniform float scanSpeed;
out vec4 fragColor;
void main() {
  vec3 n = normalize(vViewNormal);
  vec3 v = normalize(-vViewPos);
  float fres = pow(1.0 - abs(dot(n, v)), 2.2);
  float scan = smoothstep(0.55, 1.0, 0.5 + 0.5 * sin(alphas.w * (vWorldY - time * scanSpeed)));
  float a = alphas.x + alphas.y * fres + alphas.z * scan;
  vec3 c = mix(bodyColor, edgeColor, clamp(fres + scan * 0.35, 0.0, 1.0));
  fragColor = vec4(c, clamp(a, 0.0, 0.85));
}`;

/** The one hologram material of a scene. Not owned by any view: disposed with the layer (`UnitLayer.dispose`), never with a model. */
export function createHologramMaterial(scene: Scene): ShaderMaterial {
  const m = new ShaderMaterial('hologram', scene, { vertexSource: VERTEX, fragmentSource: FRAGMENT }, {
    attributes: ['position', 'normal'],
    uniforms: ['world', 'worldView', 'worldViewProjection', 'time', 'bodyColor', 'edgeColor', 'alphas', 'scanSpeed'],
    needAlphaBlending: true,
  });
  m.alphaMode = Constants.ALPHA_COMBINE;
  m.backFaceCulling = false;
  m.disableDepthWrite = true;
  m.setVector3('bodyColor', new Vector3(...HOLOGRAM.body));
  m.setVector3('edgeColor', new Vector3(...HOLOGRAM.edge));
  m.setVector4('alphas', new Vector4(HOLOGRAM.baseAlpha, HOLOGRAM.edgeAlpha, HOLOGRAM.scanAlpha, (2 * Math.PI) / HOLOGRAM.scanPeriod));
  m.setFloat('scanSpeed', HOLOGRAM.scanSpeed);
  m.setFloat('time', 0);
  return m;
}

/**
 * The swap on one view: each mesh that wears the hologram material and the material it wore before. `on` is cheap to call every frame (parts of a model arrive late, so it picks up
 * what is new); `off` puts every surviving mesh's own material back, exactly the object it had.
 */
export class HologramSwap {
  private readonly originals = new Map<AbstractMesh, Material | null>();

  /** Meshes currently wearing the hologram. */
  get size(): number { return this.originals.size; }

  on(meshes: readonly AbstractMesh[], holo: Material): void {
    for (const [m] of this.originals) if (m.isDisposed()) this.originals.delete(m); // a part the model replaced
    for (const m of meshes) {
      if (m.material === holo || this.originals.has(m) || m.getClassName() === 'InstancedMesh') continue; // an instance draws its source's material: not ours to change
      this.originals.set(m, m.material);
      m.material = holo;
    }
  }

  off(): void {
    for (const [m, original] of this.originals) if (!m.isDisposed()) m.material = original;
    this.originals.clear();
  }
}
