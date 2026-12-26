// Owner: render. The look of a structure that has lost power (solar.io, 2026-10-25: "structures dimmed or flickering while underpowered").
//
// What EA does (GeneralsMD, `Object::setDisabled` / `Drawable::updateDrawable`): the sim's `DISABLED_UNDERPOWERED` also sets the drawable's `TINT_STATUS_DISABLED`, and the drawable plays a
// colour-tint envelope toward `DARK_GRAY_DISABLED_COLOR` (-0.5, -0.5, -0.5, "deathly dark grey") with a 30-frame attack and a 30-frame release, sustained for as long as the bit is set. The W3D
// scene adds that tint to the object's lighting, so the model reads dark (not grey, not transparent). A model draw module with `AnimationsRequirePower` (the default) also stops its animations
// (`Drawable::getShouldAnimate`), and the health-bar region gets the disabled icon. There is no flicker in Zero Hour. `offlineFactors` is that darkening as a multiplier; `OFFLINE_FLICKER`
// is the 2050 addition (slow and faint, lights almost out).
//
// What decides it stays in the sim: `Pose.underpowered` is the snapshot bit the sim sets on every `powered` object while its owner is browned out (`world.setDisabled(o, 'underpowered')`).
// Nothing here knows what power is.
//
// Cost and survival (the context-loss and decoy work): no clone, no new material, texture or render pass. Each PBR material of an object that can go offline gets one `MaterialPluginBase`
// (`OfflinePlugin`) that multiplies the final colour and the emissive term by two numbers read per mesh at bind time from `FACTORS`, a CPU-side WeakMap (a mesh to its factors; absent means
// 1, 1: the exact original output). The plugin is attached while the object is powered and healthy, so the shader is compiled with the model and nothing recompiles when the power fails.
// Nothing in it lives in a GPU resource Babylon cannot rebuild: the effect recompiles from its source on a restored context like any other. A stand-in box scales its own diffuse colour.
import { InstancedMesh, MaterialPluginBase, MultiMaterial, PBRMaterial, type AbstractMesh, type Material, type MaterialDefines, type Scene, type SubMesh, type UniformBuffer } from '@babylonjs/core';

export const OFFLINE = {
  /** The darkest the lit body gets (EA: -0.5 added to the lighting of a mid-lit surface leaves a little under half). */
  body: 0.42,
  /** Emissive parts (lights, glows) go out completely. */
  emissive: 0,
  /** Seconds to go from lit to dark and back (EA: 30 frames attack and release at 30 frames a second). */
  rampSeconds: 1,
};

/** The 2050-only flicker: the dark body breathes by `depth` of its range at `hz`, and the lights sputter back to `emissive` of their brightness on the beat. Faint on purpose. */
export const OFFLINE_FLICKER = { hz: 0.55, depth: 0.12, emissive: 0.14 };

export interface OfflineFactors { body: number; emissive: number }

/** One step of the envelope: `level` (0 lit, 1 offline) moves toward its target by `dt` over `rampSeconds`. */
export function offlineLevelStep(level: number, on: boolean, dt: number): number {
  const step = Math.max(dt, 0) / OFFLINE.rampSeconds;
  return on ? Math.min(1, level + step) : Math.max(0, level - step);
}

/** Whether a drawn object is offline now: the sim says underpowered, and it is a finished, living, real-art picture that is not a fogged memory. */
export function offlineWanted(p: { underpowered: boolean; ghost: boolean; dead: boolean }, unfinished: boolean, hologram: boolean, projectile: boolean): boolean {
  return p.underpowered && !p.ghost && !p.dead && !unfinished && !hologram && !projectile;
}

/** The multipliers at an envelope level. `flicker` adds the 2050 look; `phase` (radians, per object) keeps neighbours from pulsing together. */
export function offlineFactors(level: number, nowMs: number, phase: number, flicker: boolean): OfflineFactors {
  const l = Math.min(1, Math.max(0, level));
  let body = 1 - l * (1 - OFFLINE.body);
  let emissive = 1 - l * (1 - OFFLINE.emissive);
  if (flicker && l > 0) {
    const w = 0.5 + 0.5 * Math.sin(2 * Math.PI * OFFLINE_FLICKER.hz * (nowMs / 1000) + phase);
    body *= 1 - OFFLINE_FLICKER.depth * w;
    // lights: dark most of the time, a brief stutter near the top of the beat
    const spark = Math.max(0, (w - 0.8) / 0.2);
    emissive = Math.max(emissive, l * OFFLINE_FLICKER.emissive * spark);
  }
  return { body, emissive };
}

/** A mesh to the factors it draws with. Absent: 1, 1. Weak, so a disposed picture takes its entry with it. */
const FACTORS = new WeakMap<AbstractMesh, OfflineFactors>();

/** What a mesh is drawn with now (QA and tests). */
export function offlineFactorsOf(mesh: AbstractMesh): OfflineFactors { return FACTORS.get(mesh) ?? { body: 1, emissive: 1 }; }

/** A mesh to the colour multiplier it draws with (a binding's `tint`: one art worn by two templates, one of them coloured). Absent: 1, 1, 1. Per mesh, so the shared material stays untinted for its other wearers. */
const TINTS = new WeakMap<AbstractMesh, readonly [number, number, number]>();

/** What a mesh is tinted with (QA and tests). */
export function tintOf(mesh: AbstractMesh): readonly [number, number, number] { return TINTS.get(mesh) ?? [1, 1, 1]; }

const NO_TINT: readonly [number, number, number] = [1, 1, 1];
const PLUGIN = 'Offline';

class OfflinePlugin extends MaterialPluginBase {
  constructor(material: PBRMaterial) {
    super(material, PLUGIN, 250, { OFFLINE_DIM: false });
    this.registerForExtraEvents = true; // without it `hardBindForSubMesh` is never called and the uniform stays 0 (every structure drew black)
    this._enable(true);
  }

  override getClassName(): string { return 'OfflinePlugin'; }

  override prepareDefines(defines: MaterialDefines): void { defines.OFFLINE_DIM = true; }

  override getUniforms(): { ubo?: { name: string; size?: number; type?: string }[]; fragment?: string } {
    return { ubo: [{ name: 'offlineDim', size: 2, type: 'vec2' }, { name: 'offlineTint', size: 3, type: 'vec3' }], fragment: `#ifdef OFFLINE_DIM\nuniform vec2 offlineDim;\nuniform vec3 offlineTint;\n#endif` };
  }

  /** Per draw, not per material: a shared material is bound again for each mesh that wears it. */
  override hardBindForSubMesh(uniformBuffer: UniformBuffer, _scene: Scene, _engine: unknown, subMesh: SubMesh): void {
    const f = FACTORS.get(subMesh.getRenderingMesh());
    const body = f?.body ?? 1, emissive = f?.emissive ?? 1;
    // Without uniform buffers (this build's PBR) the buffer is not yet bound to this draw's effect when the hard bind runs, so set the effect's uniform directly
    const t = TINTS.get(subMesh.getRenderingMesh()) ?? NO_TINT;
    if (uniformBuffer.useUbo) { uniformBuffer.updateFloat2('offlineDim', body, emissive); uniformBuffer.updateFloat3('offlineTint', t[0], t[1], t[2]); }
    else { subMesh.effect?.setFloat2('offlineDim', body, emissive); subMesh.effect?.setFloat3('offlineTint', t[0], t[1], t[2]); }
  }

  override getCustomCode(shaderType: string): Record<string, string> | null {
    if (shaderType !== 'fragment') return null;
    return {
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: `#ifdef OFFLINE_DIM\nfinalEmissive *= offlineDim.y;\n#endif`,
      CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: `#ifdef OFFLINE_DIM\nfinalColor.rgb *= offlineDim.x * offlineTint;\n#endif`,
    };
  }
}

function pbrsOf(m: Material | null | undefined, out: PBRMaterial[] = []): PBRMaterial[] {
  if (m instanceof PBRMaterial) out.push(m);
  else if (m instanceof MultiMaterial) for (const s of m.subMaterials) pbrsOf(s, out);
  return out;
}

/** Whether a material wears the plugin (QA and tests). */
export function hasOfflinePlugin(m: Material): boolean { return m.pluginManager?.getPlugin(PLUGIN) != null; }

/**
 * The offline look on one view's meshes. `prepare` puts the plugin on each PBR material once (cheap to call on a timer: parts of a model arrive late); `apply` sets the factors every
 * frame; `clear` removes them, and the next draw is the original output bit for bit. An instance of a source mesh (the experimental `?instancing=1`) draws in the source's batch, so it
 * cannot take a value of its own: it is left alone, like the hologram does.
 */
export class OfflineSwap {
  private readonly meshes = new Set<AbstractMesh>();

  /** Meshes carrying factors now. */
  get size(): number { return this.meshes.size; }

  prepare(meshes: readonly AbstractMesh[]): void {
    for (const m of meshes) {
      if (m instanceof InstancedMesh) continue;
      for (const mat of pbrsOf(m.material)) if (!hasOfflinePlugin(mat)) new OfflinePlugin(mat);
    }
  }

  apply(meshes: readonly AbstractMesh[], f: OfflineFactors): void {
    for (const m of this.meshes) if (m.isDisposed()) this.meshes.delete(m); // a part the model replaced
    this.prepare(meshes);
    for (const m of meshes) {
      if (m instanceof InstancedMesh) continue;
      const have = FACTORS.get(m);
      if (have === undefined) FACTORS.set(m, { body: f.body, emissive: f.emissive });
      else { have.body = f.body; have.emissive = f.emissive; }
      this.meshes.add(m);
    }
  }

  clear(): void {
    for (const m of this.meshes) FACTORS.delete(m);
    this.meshes.clear();
  }
}

/** Puts the plugin on materials before their first draw: a building a Blackout may darken must not blink out while its shader is compiled. */
export function prepareOffline(mats: readonly Material[]): void { for (const m of mats) for (const mat of pbrsOf(m)) if (!hasOfflinePlugin(mat)) new OfflinePlugin(mat); }

/** Put a per-mesh colour multiplier on these meshes (and the plugin on their materials, once). Cheap to call every frame; instances of a source mesh draw in its batch and are left alone. */
export function tintMeshes(meshes: readonly AbstractMesh[], rgb: readonly [number, number, number]): void {
  for (const m of meshes) {
    if (m instanceof InstancedMesh) continue;
    for (const mat of pbrsOf(m.material)) if (!hasOfflinePlugin(mat)) new OfflinePlugin(mat);
    TINTS.set(m, rgb);
  }
}
