// Owner: WP-C (World look, UI importer, music and audio links). Stub of the Look milestone phase 0, filled by WP-C:
// time of day: the map's object lights replace the studio light for the Zero Hour skin, infantry are lit brighter (x2 at evening and night), the cloud map is off at night; probe P7, mutation C-2.
//
// EA lights every drawable with the map's three object lights for its time of day (`TheGlobalData->m_terrainObjectsLighting`): the ambient of light 0 plus each light's diffuse times
// N.L, no specular. Here that is one hemispheric light whose two colours are that ambient, and three directional lights; the studio light and its image-based environment are put away
// while the map's own lighting is in force and brought back exactly when the map goes or the skin asks for `studio`. The pure parts (`objectLightRig`, `infantryLightScale`,
// `cloudShadowsOn`) carry no Babylon and are unit tested.
import { Color3, DirectionalLight, HemisphericLight, Vector3 } from '@babylonjs/core';
import type { BaseTexture, Light, Scene } from '@babylonjs/core';
import type { EnvironmentV0, LightV0, MapLookV0 } from '@threat-command/packs';
import type { LookFrame, LookLod, LookMapInfo, LookSubsystem, TimeOfDay } from '../look/contracts';
import { lookData } from '../look/lookData';
import type { LookSceneFactory } from '../look/worldLook';

export type Rgb = [number, number, number];

export interface ObjectLightRig {
  /** Ambient of object light 0 (the others' ambient is never used). */
  ambient: Rgb;
  /** Diffuse colour and the direction the light TRAVELS, in Babylon coordinates (sim x, y, z is Babylon x, z, -y). */
  lights: { diffuse: Rgb; direction: Rgb }[];
}

/** The rig of one time of day. `scale` brightens ambient and diffuse alike (1 for everything but infantry). */
export function objectLightRig(lights: readonly LightV0[], scale = 1): ObjectLightRig {
  const first = lights[0];
  const mul = (c: readonly number[]): Rgb => [c[0]! * scale, c[1]! * scale, c[2]! * scale];
  return {
    ambient: first === undefined ? [0, 0, 0] : mul(first.ambient),
    // EA's `lightPos` is the ray to the surface (terrain shading uses dot(-lightPos, n)), so it is the travel direction
    lights: lights.map((l) => ({ diffuse: mul(l.diffuse), direction: [l.direction[0], l.direction[2], -l.direction[1]] as Rgb })),
  };
}

/** `InfantryLight*Scale` of GameData as a multiplier for the time of day; 1 when the skin names none. */
export function infantryLightScale(env: Pick<EnvironmentV0, 'infantryLightScale'> | null, tod: TimeOfDay): number {
  return env?.infantryLightScale[tod] ?? 1;
}

/**
 * Whether the cloud shadow map is drawn: the skin wants it (`offAtNight` keeps it off at night, `HeightMap.cpp` 2012), the detail preset allows it, and the map is not a night map.
 * A night map is dark already and EA skips the pass.
 */
export function cloudShadowsOn(tod: TimeOfDay, lod: Pick<LookLod, 'useCloudMap'>, offAtNight = true): boolean {
  if (!lod.useCloudMap) return false;
  return !(offAtNight && tod === 'night');
}

/**
 * Layer bits: a light reaches a mesh when `mesh.layerMask & light.includeOnlyWithLayerMask` is not 0. Every mesh keeps Babylon's default mask (0x0FFFFFFF, bit 0 set, bit 28 clear), so the
 * normal rig (bit 0) lights it; an infantry mesh gets only INFANTRY_LAYER (bit 28), so only the brighter infantry rig lights it, and the camera is given bit 28 so it still sees it.
 */
export const NORMAL_LAYER = 0x00000001;
export const INFANTRY_LAYER = 0x10000000;

interface Rig { hemi: HemisphericLight; lights: DirectionalLight[] }

function makeRig(scene: Scene, name: string): Rig {
  const hemi = new HemisphericLight(`${name}Ambient`, new Vector3(0, 1, 0), scene);
  hemi.specular = Color3.Black();
  const lights = [0, 1, 2].map((i) => {
    const l = new DirectionalLight(`${name}${i}`, new Vector3(0, -1, 0), scene);
    l.specular = Color3.Black();
    return l;
  });
  return { hemi, lights };
}

function setRig(rig: Rig, r: ObjectLightRig, layer: number): void {
  const [ar, ag, ab] = r.ambient;
  rig.hemi.diffuse.set(ar, ag, ab);
  rig.hemi.groundColor.set(ar, ag, ab);
  rig.hemi.intensity = 1;
  rig.hemi.includeOnlyWithLayerMask = layer;
  rig.lights.forEach((l, i) => {
    const src = r.lights[i];
    if (src === undefined) { l.intensity = 0; return; }
    l.diffuse.set(src.diffuse[0], src.diffuse[1], src.diffuse[2]);
    l.direction.set(src.direction[0], src.direction[1], src.direction[2]);
    l.intensity = 1;
    l.includeOnlyWithLayerMask = layer;
  });
}

interface StudioState { env: BaseTexture | null; envIntensity: number; tone: boolean; exposure: number; hemi: [Light, number, boolean][] }

/** The subsystem: owns the light rigs and puts the studio light away while the map's lighting is in force. */
export class ObjectLightSubsystem implements LookSubsystem {
  readonly id = 'objectLight' as const;
  private readonly normal: Rig;
  private readonly infantry: Rig;
  private studio: StudioState | null = null;
  private active = false;
  private token = 0;
  private look: MapLookV0 | null = null;
  private env: EnvironmentV0 | null = null;
  private tod: TimeOfDay = 'afternoon';
  private override: TimeOfDay | null = null;
  private frames = 0;
  private infantrySeen = new Set<number>();
  private infantryMeshes = 0;

  constructor(private readonly scene: Scene) {
    this.normal = makeRig(scene, 'lookObjectLight');
    this.infantry = makeRig(scene, 'lookInfantryLight');
    for (const l of [this.normal.hemi, ...this.normal.lights, this.infantry.hemi, ...this.infantry.lights]) l.intensity = 0;
    // QA: `__lookC.setTimeOfDay('afternoon')` lights the objects with another time of day's preset (probe P7)
    (globalThis as { __lookC?: unknown }).__lookC = { ...((globalThis as { __lookC?: object }).__lookC ?? {}), setTimeOfDay: (t: TimeOfDay | null) => { this.override = t; this.apply(); }, objectLights: () => this.report() };
  }

  mapChanged(map: LookMapInfo | null): void {
    const token = ++this.token;
    if (map === null) { this.look = null; this.restoreStudio(); return; }
    this.tod = map.timeOfDay;
    void (async () => {
      const [env, look] = await Promise.all([lookData.doc<EnvironmentV0>('environment'), lookData.mapLook(map.id)]);
      if (token !== this.token) return;
      this.env = env;
      this.look = look;
      this.apply();
    })();
  }

  private currentTod(): TimeOfDay { return this.override ?? this.tod; }

  /** Puts the map's lighting in force, or the studio's when the skin or the map says so. */
  private apply(): void {
    const wantMap = this.env?.lighting === 'map' && this.look !== null;
    if (!wantMap) { this.restoreStudio(); return; }
    const tod = this.currentTod();
    const objects = this.look!.lighting[tod].objects;
    this.putStudioAway();
    setRig(this.normal, objectLightRig(objects, 1), NORMAL_LAYER);
    setRig(this.infantry, objectLightRig(objects, infantryLightScale(this.env, tod)), INFANTRY_LAYER);
    this.active = true;
    const cam = this.scene.activeCamera;
    if (cam !== null) cam.layerMask |= INFANTRY_LAYER;
  }

  private putStudioAway(): void {
    if (this.studio !== null) return;
    const s = this.scene;
    const ip = s.imageProcessingConfiguration;
    // A light restricted to some meshes (`includedOnlyMeshes`) takes no slot of a unit material's four, so it is left alone: the shadow map's light lights nothing and must stay enabled,
    // because Babylon renders a shadow generator's map only while its light is enabled (apps/game/src/render/shadows.ts).
    const others = s.lights.filter((l) => l !== this.normal.hemi && l !== this.infantry.hemi && !this.normal.lights.includes(l as DirectionalLight) && !this.infantry.lights.includes(l as DirectionalLight) && l.includedOnlyMeshes.length === 0);
    this.studio = { env: s.environmentTexture, envIntensity: s.environmentIntensity, tone: ip.toneMappingEnabled, exposure: ip.exposure, hemi: others.map((l) => [l, l.intensity, l.isEnabled(false)] as [Light, number, boolean]) };
    s.environmentTexture = null;
    ip.toneMappingEnabled = false;
    ip.exposure = 1;
    // a disabled light takes no slot of a material's four (an intensity of 0 would still take one)
    for (const l of others) l.setEnabled(false);
  }

  private restoreStudio(): void {
    for (const l of [this.normal.hemi, ...this.normal.lights, this.infantry.hemi, ...this.infantry.lights]) l.intensity = 0;
    this.active = false;
    const st = this.studio;
    if (st === null) return;
    const s = this.scene;
    s.environmentTexture = st.env as never;
    s.environmentIntensity = st.envIntensity;
    s.imageProcessingConfiguration.toneMappingEnabled = st.tone;
    s.imageProcessingConfiguration.exposure = st.exposure;
    for (const [l, i, on] of st.hemi) { l.intensity = i; l.setEnabled(on); }
    this.studio = null;
  }

  update(frame: LookFrame): void {
    if (!this.active) return;
    this.frames++;
    // infantry meshes are created and replaced with the model state, so they are re-swept now and then (and on the frames objects come or go)
    const cur = frame.snapshot.cur;
    if (this.frames % 20 !== 1 && this.infantrySeen.size === cur.size) return;
    this.infantryMeshes = 0;
    this.infantrySeen = new Set();
    const isInfantry = new Map<string, boolean>();
    for (const [id, pose] of cur) {
      this.infantrySeen.add(id);
      let inf = isInfantry.get(pose.template);
      if (inf === undefined) { inf = frame.snapshot.kindsOf(pose.template).includes('infantry'); isInfantry.set(pose.template, inf); }
      if (!inf) continue;
      const root = this.scene.getTransformNodeByName(`obj${id}`);
      if (root === null) continue;
      for (const m of root.getChildMeshes(false)) {
        if (m.layerMask !== INFANTRY_LAYER) m.layerMask = INFANTRY_LAYER;
        this.infantryMeshes++;
      }
    }
  }

  report(): { active: boolean; tod: TimeOfDay; infantryMeshes: number; ambient: Rgb; infantryAmbient: Rgb; studioKept: boolean } {
    const a = this.normal.hemi.diffuse;
    const b = this.infantry.hemi.diffuse;
    return { active: this.active, tod: this.currentTod(), infantryMeshes: this.infantryMeshes, ambient: [a.r, a.g, a.b], infantryAmbient: [b.r, b.g, b.b], studioKept: this.studio !== null };
  }

  counters(): Record<string, number> {
    return { active: this.active ? 1 : 0, infantryMeshes: this.infantryMeshes };
  }

  dispose(): void {
    this.restoreStudio();
    for (const l of [this.normal.hemi, ...this.normal.lights, this.infantry.hemi, ...this.infantry.lights]) l.dispose();
  }
}

export const createObjectLightSubsystem: LookSceneFactory = (ctx) => new ObjectLightSubsystem(ctx.scene);
