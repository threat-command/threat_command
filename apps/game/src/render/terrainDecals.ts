// Owner: WP-C (World look, UI importer, music and audio links). Stub of the Look milestone phase 0, filled by WP-C: hosts the terrain decal layer (scorch marks from A, tread marks from B) behind the `TerrainDecals` seam.
//
// Scorch marks are drawn as EA draws them: terrain-hugging patches (`map/scorchGeometry.ts`, a port of `updateScorches`) textured from the `EXScorch01` sheet and alpha blended over the ground,
// all in one mesh that is rebuilt on the next frame after a mark is added. The layer is created before the scene exists (the look host builds it), so it finds the scene when the first mark
// arrives and reads terrain heights by casting a ray down on the terrain meshes (`terrain_*`). Tread-mark edges (WP-B) are kept in a bounded ring per object for B's layer and counted; the
// layer draws no tread geometry itself (B's `trackLayer` owns that surface).
//
// A skin may ship a `scorch.json` (`gen.scorch/0`, `scorchGeometry.ts`): the engine-generic pack does, so its marks darken the ground instead of painting black over it, fade away after a while and are
// capped far lower than EA's 500 (2050 audit #1, black holes). The Zero Hour import has none and keeps EA's marks exactly: alpha blended, no fade, 500.
import { Constants, EngineStore, Mesh, Ray, ShaderMaterial, Vector3, VertexBuffer, VertexData } from '@babylonjs/core';
import type { RawTexture, Scene } from '@babylonjs/core';
import type { ScorchKind, TerrainDecals } from '@threat-command/client/look/contracts';
import { lookData } from '@threat-command/client/look/lookData';
import { decodePngBytes, rawTextureOf } from '@threat-command/client/map/lookTextures';
import { BLAST_SCORCH, blastLookOn } from './fx/blastLook';
import { EA_SCORCH_STYLE, addScorchMark, parseScorchStyle, scorchFade, scorchPatch, scorchSlot, stepScorchFades } from '@threat-command/client/map/scorchGeometry';
import type { ScorchMark, ScorchMesh, ScorchSpan, ScorchStyle } from '@threat-command/client/map/scorchGeometry';

const SCORCH_TEXTURE = 'textures/exscorch01.png';
/** The skin's scorch style: present in the engine-generic pack, absent in the Zero Hour import, which keeps EA's marks. */
const SCORCH_STYLE_FILE = 'scorch.json';
/** Seconds between two fade updates of the vertex colours. */
const FADE_STEP = 0.25;

const SCORCH_VERTEX = /* glsl */ `#version 300 es
precision highp float;
in vec3 position;
in vec2 uv;
in vec4 color;
uniform mat4 worldViewProjection;
out vec2 vUv;
out vec4 vColor;
void main() {
  vUv = uv;
  vColor = color;
  gl_Position = worldViewProjection * vec4(position, 1.0);
}
`;
// `ScorchTextureClass::Apply` (TerrainTex.cpp 1106): colour = texture * vertex diffuse, alpha = the texture's alpha, blended SRCALPHA / INVSRCALPHA. The vertex diffuse is the terrain's
// ambient plus half its diffuse; the marks are near black, so it is left at white. The vertex colour's alpha here is the mark's strength (1 for a mark that never fades).
// `multiply` marks darken the ground: the ash colour scaled by the sheet's alpha, multiplied into what is drawn there, so the ground's own colour and the sun's shading show through and the
// mark takes the terrain's tint instead of covering it.
const scorchFragment = (blend: ScorchStyle['blend']): string => /* glsl */ `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vUv;
in vec4 vColor;
uniform sampler2D scorchTex;
out vec4 fragColor;
void main() {
  vec4 t = texture(scorchTex, vUv);
${blend === 'multiply'
  ? '  float k = clamp(t.a * vColor.a, 0.0, 1.0);\n  fragColor = vec4(mix(vec3(1.0), t.rgb, k), 1.0);'
  : '  fragColor = vec4(t.rgb, t.a * vColor.a);'}
}
`;

/**
 * The scorch layer's material: the sheet's own colour and alpha, alpha BLENDED (or, for a skin that asks for it, multiplied into the ground). A `StandardMaterial` whose diffuse texture `hasAlpha`
 * without `useAlphaFromDiffuseTexture` is alpha TESTED in Babylon (cut-off 0.4): every mark became a solid black shape with a hard edge (docs/decisions.md, "Look fixes after the gate").
 */
export function createScorchMaterial(scene: Scene, texture: RawTexture, blend: ScorchStyle['blend'] = 'alpha'): ShaderMaterial {
  const mat = new ShaderMaterial('lookScorchMat', scene, { vertexSource: SCORCH_VERTEX, fragmentSource: scorchFragment(blend) }, {
    attributes: ['position', 'uv', 'color'], uniforms: ['worldViewProjection'], samplers: ['scorchTex'], needAlphaBlending: true,
  });
  mat.setTexture('scorchTex', texture);
  mat.backFaceCulling = false;
  mat.disableDepthWrite = true;
  mat.zOffset = -2;
  mat.alphaMode = blend === 'multiply' ? Constants.ALPHA_MULTIPLY : Constants.ALPHA_COMBINE;
  return mat;
}
const TRACK_RING = 256;

/** EA's `GameClientRandomValue(SCORCH_1, SCORCH_4)` for a `random` mark: a repeatable pick from the seed. */
export function randomScorchSlot(seed: number): number {
  let h = (seed ^ 0x9e3779b9) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) % 4;
}

export class BabylonTerrainDecals implements TerrainDecals {
  private readonly marks: ScorchMark[] = [];
  private scene: Scene | null = null;
  private mesh: Mesh | null = null;
  private material: ShaderMaterial | null = null;
  private texture: RawTexture | null = null;
  private textureState: 'none' | 'loading' | 'ready' | 'missing' = 'none';
  private dirty = false;
  /** The skin's scorch style; EA's until the skin's `scorch.json` has been read. */
  private style: ScorchStyle = EA_SCORCH_STYLE;
  /** Seconds, for the marks' ages: wall time unless a test supplies its own clock. */
  clock: () => number = () => performance.now() / 1000;
  /** The patch of each mark, made once (the terrain does not change under it), and the vertex colours of the mesh in the order the marks were laid out. */
  private readonly patches = new Map<ScorchMark, ScorchMesh>();
  private layout: ScorchSpan[] = [];
  private colors: Float32Array = new Float32Array(0);
  private lastFade = -1;
  private scorchCount = 0;
  private edgeCount = 0;
  private readonly tracks = new Map<number, { x: number; y: number; yaw: number; width: number; opacity: number; tick: number }[]>();
  private observer: ReturnType<Scene['onBeforeRenderObservable']['add']> | null = null;

  addScorch(x: number, y: number, radius: number, kind: ScorchKind, _tick: number, seed: number): void {
    const slot = kind === 'random' ? randomScorchSlot(seed) : scorchSlot(kind);
    if (!addScorchMark(this.marks, { x, y, radius, slot, born: this.clock() }, this.style.maxMarks)) return;
    this.scorchCount++;
    this.attach();
    this.dirty = true;
  }

  addTrackEdge(objectId: number, x: number, y: number, yaw: number, width: number, opacity: number, tick: number): void {
    this.edgeCount++;
    const ring = this.tracks.get(objectId) ?? [];
    ring.push({ x, y, yaw, width, opacity, tick });
    if (ring.length > TRACK_RING) ring.shift();
    this.tracks.set(objectId, ring);
  }

  endTrack(objectId: number): void { this.tracks.delete(objectId); }

  /** The edges kept for an object (for the tread layer). */
  trackEdges(objectId: number): readonly { x: number; y: number; yaw: number; width: number; opacity: number; tick: number }[] { return this.tracks.get(objectId) ?? []; }

  clear(): void {
    this.marks.length = 0;
    this.patches.clear();
    this.layout = [];
    this.tracks.clear();
    this.scorchCount = 0;
    this.edgeCount = 0;
    this.dirty = false;
    this.mesh?.dispose();
    this.mesh = null;
  }

  counters(): { scorches: number; trackEdges: number } { return { scorches: this.scorchCount, trackEdges: this.edgeCount }; }

  /** The marks in force and whether the patch mesh exists (QA). */
  report(): { marks: number; mesh: boolean; vertices: number; texture: string; blend: string; maxMarks: number } {
    return { marks: this.marks.length, mesh: this.mesh !== null, vertices: this.mesh?.getTotalVertices() ?? 0, texture: this.textureState, blend: this.style.blend, maxMarks: this.style.maxMarks };
  }

  private attach(): void {
    if (this.scene !== null) return;
    const scene = EngineStore.LastCreatedScene;
    if (scene === null || scene === undefined) return;
    this.scene = scene;
    this.observer = scene.onBeforeRenderObservable.add(() => this.rebuild());
    void this.loadTexture();
  }

  private async loadTexture(): Promise<void> {
    if (this.scene === null || this.textureState !== 'none') return;
    this.textureState = 'loading';
    const bytes = await lookData.file(SCORCH_TEXTURE);
    if (bytes === null || this.scene === null) { this.textureState = 'missing'; return; }
    try {
      const styleBytes = await lookData.file(SCORCH_STYLE_FILE);
      if (styleBytes !== null) {
        try { this.style = parseScorchStyle(JSON.parse(new TextDecoder().decode(styleBytes))); } catch { this.style = EA_SCORCH_STYLE; }
        if (blastLookOn()) this.style = { ...this.style, ...BLAST_SCORCH }; // ?blasts=big (2050): marks that stay (render/fx/blastLook.ts)
        // marks made before the style arrived follow it too: the oldest go down to its cap
        while (this.marks.length > this.style.maxMarks) this.marks.shift();
      }
      this.texture = rawTextureOf(this.scene, await decodePngBytes(bytes), { wrap: false });
      this.textureState = 'ready';
      this.dirty = true;
    } catch { this.textureState = 'missing'; }
  }

  private terrainMeshes(scene: Scene): Mesh[] {
    return scene.meshes.filter((m): m is Mesh => m.name.startsWith('terrain_') && m.isEnabled());
  }

  /** The marks' strengths for the vertex colours; a mark that has faded away is dropped (the mesh is then rebuilt, otherwise only the colour buffer changes). */
  private updateFades(): void {
    if (this.mesh === null || this.layout.length === 0) return;
    const now = this.clock();
    if (now - this.lastFade < FADE_STEP) return;
    this.lastFade = now;
    const { gone, changed } = stepScorchFades(this.layout, this.colors, now, this.style);
    for (const m of gone) {
      const i = this.marks.indexOf(m);
      if (i >= 0) this.marks.splice(i, 1);
      this.patches.delete(m);
      this.dirty = true;
    }
    if (changed && !this.dirty) this.mesh.updateVerticesData(VertexBuffer.ColorKind, this.colors);
  }

  private rebuild(): void {
    const scene = this.scene;
    if (scene === null || this.textureState !== 'ready' || this.texture === null) return;
    this.updateFades();
    if (!this.dirty) return;
    const meshes = this.terrainMeshes(scene);
    if (meshes.length === 0) return;
    this.dirty = false;
    const origin = new Vector3();
    const down = new Vector3(0, -1, 0);
    const ray = new Ray(origin, down, 20000);
    // terrain height under a sim point: a ray down through the terrain meshes (sim x, y, z is Babylon x, z, -y)
    const heightAt = (x: number, y: number): number => {
      origin.set(x, 10000, -y);
      const hit = scene.pickWithRay(ray, (m) => meshes.includes(m as Mesh));
      return hit?.pickedPoint?.y ?? 0;
    };
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const colors: number[] = [];
    const layout: typeof this.layout = [];
    const now = this.clock();
    for (const m of this.marks) {
      let p = this.patches.get(m);
      if (p === undefined) { p = scorchPatch(m, heightAt, [-1000, -1000, 100000, 100000]); this.patches.set(m, p); }
      const base = positions.length / 3;
      for (let i = 0; i < p.positions.length; i += 3) positions.push(p.positions[i]!, p.positions[i + 2]!, -p.positions[i + 1]!);
      uvs.push(...p.uvs);
      for (const i of p.indices) indices.push(base + i);
      const a = scorchFade(now - (m.born ?? now), this.style);
      for (let i = 0; i < p.positions.length; i += 3) colors.push(1, 1, 1, a);
      layout.push({ mark: m, first: base, count: p.positions.length / 3 });
    }
    this.mesh?.dispose();
    this.layout = layout;
    this.colors = new Float32Array(colors);
    if (positions.length === 0) { this.mesh = null; return; }
    const mesh = new Mesh('lookScorch', scene);
    const vd = new VertexData();
    vd.positions = positions;
    vd.uvs = uvs;
    vd.indices = indices;
    vd.colors = colors;
    vd.normals = new Array<number>(positions.length).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0));
    vd.applyToMesh(mesh, true);
    if (this.material === null) this.material = createScorchMaterial(scene, this.texture, this.style.blend);
    mesh.material = this.material;
    mesh.isPickable = false;
    mesh.alphaIndex = 5;
    this.mesh = mesh;
  }

  dispose(): void {
    if (this.observer !== null && this.scene !== null) this.scene.onBeforeRenderObservable.remove(this.observer);
    this.clear();
    this.material?.dispose();
    this.texture?.dispose();
  }
}


/** The decal layer: scorch marks are drawn on the terrain, track edges are kept for WP-B's layer. */
export function createTerrainDecals(): TerrainDecals {
  return new BabylonTerrainDecals();
}
