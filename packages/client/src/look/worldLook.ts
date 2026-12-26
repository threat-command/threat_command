// Owner: P0, frozen after it. `worldLookUniforms` (docs/plans/milestone-look.md 5.4, 9 item 6): the values the world's ground-hugging materials (terrain, WP-C; roads and bridges, WP-B)
// share. The terrain shader declares the five shared uniforms of terrainShaderChunks.ts; this class owns their values and sets them on every registered material each frame, then calls the
// binders the look packages add for the uniforms and samplers they declared in their own chunk.
import type { Engine, Scene, ShaderMaterial } from '@babylonjs/core';
import { Vector2 } from '@babylonjs/core';
import type { LookHostContext, LookPose, LookSubsystem } from './contracts';

export interface WorldLookValues {
  /** Seconds, the client clock (scrolling water and clouds). Under `?freeze=` it is held at the freeze frame's value so captures repeat. */
  timeSeconds: number;
  cloudOn: boolean;
  /** Cloud map offset in texture units; WP-C advances it at EA's rate. */
  cloudOffset: [number, number];
  lightMapOn: boolean;
  shadowOn: boolean;
  /** 0 draws EA's cloud map as it is; 1 draws it tamed (larger, a third of the contrast): the 2050 environment look proof's clouds slice. Set by the app, never by a subsystem. */
  cloudTame: number;
}

export type WorldLookBinder = (material: ShaderMaterial, values: Readonly<WorldLookValues>) => void;

export class WorldLookUniforms {
  readonly values: WorldLookValues = { timeSeconds: 0, cloudOn: false, cloudOffset: [0, 0], lightMapOn: false, shadowOn: false, cloudTame: 0 };
  private readonly materials = new Set<ShaderMaterial>();
  private readonly binders: WorldLookBinder[] = [];
  private readonly offset = new Vector2(0, 0);

  /** A material that declares the shared uniforms (the terrain; WP-B's road material). It is bound on every `apply` until it is unregistered or disposed. */
  registerMaterial(material: ShaderMaterial): () => void {
    this.materials.add(material);
    material.onDisposeObservable.addOnce(() => this.materials.delete(material));
    this.bindOne(material);
    return () => { this.materials.delete(material); };
  }

  /** Adds a binder for a package's own uniforms and samplers; it runs after the shared ones, for every registered material. */
  addBinder(binder: WorldLookBinder): () => void {
    this.binders.push(binder);
    return () => { const i = this.binders.indexOf(binder); if (i >= 0) this.binders.splice(i, 1); };
  }

  /** Sets the shared uniforms and runs the binders on every registered material. Call once per frame, after the subsystems have updated `values`. */
  apply(): void {
    for (const m of this.materials) this.bindOne(m);
  }

  get materialCount(): number { return this.materials.size; }

  private bindOne(m: ShaderMaterial): void {
    const v = this.values;
    m.setFloat('lookTime', v.timeSeconds);
    m.setFloat('lookCloudOn', v.cloudOn ? 1 : 0);
    this.offset.set(v.cloudOffset[0], v.cloudOffset[1]);
    m.setVector2('lookCloudOffset', this.offset);
    m.setFloat('lookLightMapOn', v.lightMapOn ? 1 : 0);
    m.setFloat('lookShadowOn', v.shadowOn ? 1 : 0);
    m.setFloat('lookCloudTame', v.cloudTame);
    for (const b of this.binders) b(m, v);
  }
}

// ---- what a subsystem that draws needs ----

/** The context a subsystem that touches the scene gets: the pure `LookHostContext` plus the scene, the engine and the shared world uniforms. */
export interface LookSceneContext extends LookHostContext {
  readonly scene: Scene;
  readonly engine: Engine;
  readonly world: WorldLookUniforms;
  /** The latest pose of an object (the unit layer draws from the same snapshot). */
  poseOf(id: number): LookPose | undefined;
}
export type LookSceneFactory = (ctx: LookSceneContext) => LookSubsystem | null;
