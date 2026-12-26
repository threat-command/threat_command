// Owner: WP-C (World look, UI importer, music and audio links). Stub of the Look milestone phase 0, filled by WP-C:
// the cloud shadow map sliding over terrain and roads (off at night), and the light map switch; the shader bodies are `lookCloudChunk` and `lookLightmapChunk`.
//
// Clouds: `TSCloudMed` (environment.json `clouds.texture`) slides at the document's rate, `lookCloudOffset` wraps in [-1, 1] as `updateNoise1` does, `lookCloudOn` follows
// `cloudShadowsOn` (the skin, the detail preset and the time of day), and `lookCloudTex` is bound on every material that registered with the world uniforms (terrain, roads).
// Light map: EA's stage 3 is the map's macro texture, which the terrain multiplies already; `useLightMap` (Low turns it off) decides whether that term is on, through the terrain's `macroEnabled`.
import type { Material, RawTexture, Scene } from '@babylonjs/core';
import type { EnvironmentV0 } from '@threat-command/packs';
import type { LookFrame, LookLod, LookMapInfo, LookSubsystem, TimeOfDay } from '../look/contracts';
import { lookData } from '../look/lookData';
import type { LookSceneFactory, WorldLookUniforms } from '../look/worldLook';
import { loadSkinTexture, whiteTexture } from './lookTextures';
import { cloudShadowsOn } from './timeOfDay';

/** Wraps a slide offset into [-1, 1] like the game's `while (o > 1) o -= 1; while (o < -1) o += 1`. */
export function wrapOffset(o: number): number {
  while (o > 1) o -= 1;
  while (o < -1) o += 1;
  return o;
}

export class CloudsSubsystem implements LookSubsystem {
  readonly id = 'clouds' as const;
  private tex: RawTexture | null = null;
  private readonly white: RawTexture;
  private unbind: (() => void) | null = null;
  private token = 0;
  private tod: TimeOfDay = 'afternoon';
  private lod: LookLod | null = null;
  private doc: EnvironmentV0['clouds'] = { texture: null, scrollPerSecond: [0, 0], offAtNight: true };
  private clock = 0;
  private offset: [number, number] = [0, 0];

  constructor(private readonly scene: Scene, private readonly world: WorldLookUniforms) {
    this.white = whiteTexture(scene);
    this.unbind = world.addBinder((m) => m.setTexture('lookCloudTex', this.tex ?? this.white));
  }

  mapChanged(map: LookMapInfo | null): void {
    const token = ++this.token;
    this.world.values.cloudOn = false;
    if (map === null) return;
    this.tod = map.timeOfDay;
    void (async () => {
      const env = await lookData.doc<EnvironmentV0>('environment');
      if (token !== this.token || env === null) return;
      this.doc = env.clouds;
      const t = await loadSkinTexture(this.scene, env.clouds.texture);
      if (token !== this.token) { t?.dispose(); return; }
      this.tex?.dispose();
      this.tex = t;
    })();
  }

  lodChanged(lod: LookLod): void { this.lod = lod; }

  /** Whether the map is shown with clouds now. */
  get on(): boolean { return this.tex !== null && cloudShadowsOn(this.tod, this.lod ?? { useCloudMap: true }, this.doc.offAtNight); }

  update(frame: LookFrame): void {
    this.clock += frame.dt;
    const v = this.world.values;
    v.timeSeconds = this.clock;
    this.lod = frame.lod;
    v.cloudOn = this.on;
    if (v.cloudOn) {
      this.offset = [wrapOffset(this.offset[0] + this.doc.scrollPerSecond[0] * frame.dt), wrapOffset(this.offset[1] + this.doc.scrollPerSecond[1] * frame.dt)];
      v.cloudOffset = [this.offset[0], this.offset[1]];
    }
  }

  counters(): Record<string, number> { return { on: this.on ? 1 : 0, offsetX: this.offset[0], offsetY: this.offset[1] }; }

  dispose(): void {
    this.unbind?.();
    this.tex?.dispose();
  }
}

type WithFloats = { _floats?: Record<string, number> };

export class LightMapSubsystem implements LookSubsystem {
  readonly id = 'lightMap' as const;
  private readonly original = new WeakMap<Material, number>();
  private unbind: (() => void) | null = null;
  private on = true;

  constructor(private readonly world: WorldLookUniforms) {
    this.unbind = world.addBinder((m) => {
      let was = this.original.get(m);
      if (was === undefined) { was = (m as unknown as WithFloats)._floats?.macroEnabled ?? 0; this.original.set(m, was); }
      m.setFloat('macroEnabled', this.on ? was : 0);
    });
  }

  lodChanged(lod: LookLod): void { this.on = lod.useLightMap; }

  update(frame: LookFrame): void {
    this.on = frame.lod.useLightMap;
    this.world.values.lightMapOn = this.on;
  }

  counters(): Record<string, number> { return { on: this.on ? 1 : 0 }; }

  dispose(): void { this.unbind?.(); }
}

export const createCloudsSubsystem: LookSceneFactory = (ctx) => new CloudsSubsystem(ctx.scene, ctx.world);
export const createLightMapSubsystem: LookSceneFactory = (ctx) => new LightMapSubsystem(ctx.world);
