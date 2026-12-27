// Owner: render. The ground-cover layer (solar.io 2026-12-05, "no ground reads bare"): grass tufts, wildflowers, weeds, stubble, pebbles and twigs scattered over the painted ground and faded out
// with distance from the camera. What goes where is `map/groundCover.ts` (pure, deterministic from position, tested); this file draws it: one thin-instance mesh per kind (nine draw calls
// at most, whatever the count), cards and geometry made here from code (nothing outside the project's own procedural sources, so nothing to licence), a chunk cache so the plan of a chunk is
// made once, and a budgeted instance count that the adaptive quality ladder scales down. A gentle wind sways the cards in the vertex shader only, and the shading is the terrain's own (its baked vertex light, cloud shadows, light map and the sun's shadow map), so cover in a building's shadow is dark like the ground beside it. Client only: not in the sim, not pickable,
// casts no shadow, never in a hash.
import { Mesh, RawTexture, ShaderMaterial, Texture, VertexData, type Scene, type TransformNode } from '@babylonjs/core';
import { whiteTexture } from '@threat-command/client/map/lookTextures';
import { LOOK_SHARED_UNIFORMS_GLSL, LOOK_SHARED_UNIFORM_NAMES, spliceChunks, terrainChunks } from '@threat-command/client/map/terrainShaderChunks';
import type { SeasonId } from '@threat-command/client/look/season';
import type { WorldLookUniforms } from '@threat-command/client/look/worldLook';
import { insideFootprint, type Footprint } from '@threat-command/client/map/footprint';
import { CHUNK, COVER_KINDS, DRAW_DISTANCE, F, STRIDE, fadeAt, planChunk, type CoverChunk, type CoverKind, type CoverWorld } from '@threat-command/client/map/groundCover';

/** The most instances drawn at the top quality rung; the ladder's `groundCover` share scales it. */
export const COVER_BUDGET = 36000;
/** Chunks kept planned; past it the cache is emptied (a chunk is cheap to plan again). */
const CACHE_CHUNKS = 900;
/** Milliseconds a frame may spend planning new chunks; the rest follow on the next frames, nearest first. */
const PLAN_MS = 7;

const CARD: Readonly<Partial<Record<CoverKind, readonly [number, number]>>> = {
  tuft: [7, 5], dry: [6, 3.8], flowerW: [6, 5.5], flowerY: [6, 5.5], flowerV: [6, 5.5], weed: [6, 3.6], stubble: [5, 2.4],
};

const hash = (n: number): number => { let h = Math.imul(n + 1, 2654435761); h ^= h >>> 15; h = Math.imul(h, 2246822519); h ^= h >>> 13; return (h >>> 0) / 4294967296; };

interface Palette { root: readonly [number, number, number]; tip: readonly [number, number, number] }
type Greens = Readonly<Record<'green' | 'lush' | 'straw' | 'weed', Palette>>;
/** The colours of what grows, by season: green in summer, ochre and russet in autumn, and in winter dead stalks under frost, about as light as the snow they stand in. */
const GREENS: Readonly<Record<SeasonId, Greens>> = {
  summer: { green: { root: [36, 62, 22], tip: [128, 158, 54] }, lush: { root: [40, 70, 24], tip: [104, 142, 48] }, straw: { root: [96, 80, 44], tip: [186, 166, 98] }, weed: { root: [40, 64, 26], tip: [96, 128, 52] } },
  autumn: { green: { root: [88, 66, 26], tip: [190, 148, 62] }, lush: { root: [82, 72, 28], tip: [160, 138, 56] }, straw: { root: [100, 78, 42], tip: [200, 164, 92] }, weed: { root: [84, 48, 24], tip: [162, 92, 42] } },
  winter: { green: { root: [164, 158, 146], tip: [212, 218, 226] }, lush: { root: [156, 150, 138], tip: [204, 210, 218] }, straw: { root: [170, 160, 142], tip: [214, 214, 212] }, weed: { root: [150, 142, 132], tip: [198, 200, 204] } },
};
const FLOWER_HEAD: Readonly<Record<string, readonly [number, number, number]>> = { flowerW: [222, 218, 204], flowerY: [204, 174, 80], flowerV: [150, 126, 178] };

function putPx(out: Uint8Array, size: number, x: number, y: number, r: number, g: number, b: number): void {
  if (x < 0 || y < 0 || x >= size || y >= size) return;
  const o = (y * size + x) * 4;
  out[o] = Math.min(255, r); out[o + 1] = Math.min(255, g); out[o + 2] = Math.min(255, b); out[o + 3] = 255;
}

/** Tapered blades from the foot (row 0), dark at the root and light at the tip. */
function blades(out: Uint8Array, size: number, seed: number, count: number, lenMin: number, lenMax: number, spread: number, pal: Palette, widthK = 1): void {
  for (let b = 0; b < count; b++) {
    const s = seed * 131 + b * 7;
    const foot = 0.5 + (hash(s) - 0.5) * spread;
    const len = (lenMin + (lenMax - lenMin) * hash(s + 1)) * size;
    const lean = (hash(s + 2) - 0.5) * 0.6 * size;
    const w0 = (0.05 + 0.05 * hash(s + 3)) * size * widthK;
    const shade = 0.8 + 0.4 * hash(s + 4);
    for (let y = 0; y < len; y++) {
      const t = y / len;
      const cx = foot * size + lean * t * t;
      const half = w0 * (1 - t) * 0.5 + 0.4;
      for (let x = Math.floor(cx - half); x <= Math.ceil(cx + half); x++) {
        if (Math.abs(x + 0.5 - cx) > half) continue;
        putPx(out, size, x, y, (pal.root[0] + (pal.tip[0] - pal.root[0]) * t) * shade, (pal.root[1] + (pal.tip[1] - pal.root[1]) * t) * shade, (pal.root[2] + (pal.tip[2] - pal.root[2]) * t) * shade);
      }
    }
  }
}

/** The pixels of a card of `kind`: RGBA, `size` square, row 0 the foot; everything but the plant is clear. */
export function coverPixels(kind: CoverKind, size: number, season: SeasonId = 'summer'): Uint8Array {
  const { green: GREEN, lush: LUSH, straw: STRAW, weed: WEED } = GREENS[season];
  const out = new Uint8Array(size * size * 4);
  const k = COVER_KINDS.indexOf(kind) * 17;
  switch (kind) {
    case 'tuft': blades(out, size, k, 11, 0.5, 0.95, 0.5, GREEN); blades(out, size, k + 50, 5, 0.3, 0.55, 0.4, LUSH); break;
    case 'dry': blades(out, size, k, 9, 0.45, 0.9, 0.5, STRAW); blades(out, size, k + 50, 3, 0.3, 0.5, 0.4, GREEN); break;
    case 'stubble': blades(out, size, k, 14, 0.18, 0.4, 0.8, STRAW, 0.8); break;
    case 'weed': {
      // broad leaves: each a short fat blade fanned from the foot, with a darker midrib
      for (let l = 0; l < 6; l++) {
        const a = (-0.9 + 1.8 * (l / 5)) + (hash(l + k) - 0.5) * 0.3;
        const len = (0.45 + 0.4 * hash(l + k + 9)) * size;
        for (let y = 0; y < len; y++) {
          const t = y / len;
          const cx = size * 0.5 + Math.tan(a) * y * 0.55;
          const half = Math.sin(Math.PI * Math.min(1, t * 1.15)) * size * 0.075 + 0.4;
          for (let x = Math.floor(cx - half); x <= Math.ceil(cx + half); x++) {
            if (Math.abs(x + 0.5 - cx) > half) continue;
            const rib = Math.abs(x + 0.5 - cx) < 0.6 ? 0.82 : 1;
            const sh = (0.85 + 0.3 * hash(l * 3 + k)) * rib;
            putPx(out, size, x, y, (WEED.root[0] + (WEED.tip[0] - WEED.root[0]) * t) * sh, (WEED.root[1] + (WEED.tip[1] - WEED.root[1]) * t) * sh, (WEED.root[2] + (WEED.tip[2] - WEED.root[2]) * t) * sh);
          }
        }
      }
      break;
    }
    default: {
      // a wildflower: a low tuft of blades and a few thin stems with a small head each, in a muted colour
      blades(out, size, k, 8, 0.3, 0.6, 0.45, GREEN);
      const head = FLOWER_HEAD[kind] ?? [220, 220, 220];
      for (let s = 0; s < 4; s++) {
        const foot = 0.5 + (hash(k + s * 5) - 0.5) * 0.4;
        const len = (0.55 + 0.4 * hash(k + s * 5 + 1)) * size;
        const lean = (hash(k + s * 5 + 2) - 0.5) * 0.3 * size;
        let tx = foot * size, ty = 0;
        for (let y = 0; y < len; y++) {
          const t = y / len;
          tx = foot * size + lean * t;
          ty = y;
          putPx(out, size, Math.floor(tx), y, 58, 92, 36);
        }
        const hs = Math.max(1, Math.round(size * 0.055));
        const sh = 0.84 + 0.2 * hash(k + s * 5 + 3);
        for (let dy = -hs; dy <= hs; dy++) for (let dx = -hs; dx <= hs; dx++) if (dx * dx + dy * dy <= hs * hs + 1) putPx(out, size, Math.floor(tx) + dx, Math.floor(ty) + dy, head[0] * sh, head[1] * sh, head[2] * sh);
      }
    }
  }
  return out;
}

/** Three vertical cards crossing at 60 degrees, Z up, the foot at z = 0, normals up so the card is lit like the ground it grows on. */
export function cardVertexData(width: number, height: number): VertexData {
  const positions: number[] = [], normals: number[] = [], uvs: number[] = [], indices: number[] = [];
  for (let c = 0; c < 3; c++) {
    const a = (c * Math.PI) / 3;
    const dx = Math.cos(a) * width * 0.5, dy = Math.sin(a) * width * 0.5;
    const base = positions.length / 3;
    positions.push(-dx, -dy, 0, dx, dy, 0, dx, dy, height, -dx, -dy, height);
    for (let i = 0; i < 4; i++) normals.push(0, 0, 1);
    uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const vd = new VertexData();
  vd.positions = positions; vd.normals = normals; vd.uvs = uvs; vd.indices = indices;
  return vd;
}

/** A pebble: a flattened, jittered icosphere, flat shaded, about 1.2 units across, sitting on the ground. */
export function pebbleVertexData(): VertexData {
  const t = (1 + Math.sqrt(5)) / 2;
  const base: [number, number, number][] = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]];
  const faces = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  const v = base.map((p, i) => {
    const l = Math.hypot(p[0], p[1], p[2]);
    const j = (k: number): number => 0.8 + 0.4 * hash(i * 3 + k + 40);
    return [(p[0] / l) * 0.6 * j(0), (p[1] / l) * 0.5 * j(1), (p[2] / l) * 0.3 * j(2) + 0.12] as [number, number, number];
  });
  const positions: number[] = [], normals: number[] = [], indices: number[] = [];
  const lift = -Math.min(...v.map((p) => p[2])) - 0.02; // the lowest point just under the ground (a pebble is bedded in a little), never a floating one
  const cz = 0.12 + lift;
  for (const q of v) q[2] += lift;
  for (const f of faces) {
    const a = v[f[0]!]!, b = v[f[1]!]!, c = v[f[2]!]!;
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], wx = c[0] - a[0], wy = c[1] - a[1], wz = c[2] - a[2];
    let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    const flip = nx * ((a[0] + b[0] + c[0]) / 3) + ny * ((a[1] + b[1] + c[1]) / 3) + nz * ((a[2] + b[2] + c[2]) / 3 - cz) < 0;
    const k = positions.length / 3;
    for (const p of flip ? [a, c, b] : [a, b, c]) { positions.push(p[0], p[1], p[2]); normals.push(flip ? -nx : nx, flip ? -ny : ny, flip ? -nz : nz); }
    indices.push(k, k + 1, k + 2);
  }
  const vd = new VertexData();
  vd.positions = positions; vd.normals = normals; vd.uvs = new Array<number>((positions.length / 3) * 2).fill(0); vd.indices = indices;
  return vd;
}

/** A twig: a thin, slightly bent stick, about 3.4 units long, lying on the ground (two boxes meeting at a small angle). */
export function twigVertexData(): VertexData {
  const positions: number[] = [], normals: number[] = [], indices: number[] = [];
  const box = (x0: number, y0: number, x1: number, y1: number, w: number, h: number): void => {
    const dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy) || 1;
    const px = (-dy / l) * w * 0.5, py = (dx / l) * w * 0.5;
    const a = [x0 + px, y0 + py], b = [x1 + px, y1 + py], c = [x1 - px, y1 - py], d = [x0 - px, y0 - py];
    const quad = (p: number[][], z: number[], n: [number, number, number]): void => {
      const k = positions.length / 3;
      for (let i = 0; i < 4; i++) { positions.push(p[i]![0]!, p[i]![1]!, z[i]!); normals.push(...n); }
      indices.push(k, k + 1, k + 2, k, k + 2, k + 3);
    };
    quad([a, b, c, d], [h, h, h, h], [0, 0, 1]);
    quad([a, d, d, a], [h, h, 0, 0], [0, 0, 1]);
    quad([b, a, a, b], [h, h, 0, 0], [0, 0, 1]);
    quad([c, b, b, c], [h, h, 0, 0], [0, 0, 1]);
    quad([d, c, c, d], [h, h, 0, 0], [0, 0, 1]);
  };
  box(-1.7, -0.1, 0.2, 0.05, 0.28, 0.24);
  box(0.2, 0.05, 1.7, 0.35, 0.22, 0.2);
  const vd = new VertexData();
  vd.positions = positions; vd.normals = normals; vd.uvs = new Array<number>((positions.length / 3) * 2).fill(0); vd.indices = indices;
  return vd;
}

/**
 * The vertex shader, exported so a test can check what it does without a GPU. An instance is placed by its own matrix (sim units, z up), swayed downwind by the square of the height above its
 * foot, and then taken to the scene by the mesh's world matrix (the map root). The shading inputs are taken at the instance's foot, not per fragment, so a tuft is lit or shadowed as a whole.
 * `instanceColor` carries the tint times the terrain's baked vertex light at the foot.
 */
export const COVER_VERTEX = `#version 300 es
precision highp float;
in vec3 position;
in vec3 normal;
in vec2 uv;
in vec4 world0;
in vec4 world1;
in vec4 world2;
in vec4 world3;
in vec4 instanceColor;
uniform mat4 viewProjection;
uniform mat4 world;
uniform float gcTime;
out vec2 vUv;
out vec3 vBase;
out vec2 vGrid;
out vec3 vTint;
void main() {
  mat4 inst = mat4(world0, world1, world2, world3);
  vec4 sim = inst * vec4(position, 1.0);
  float ph = world3.x * 0.043 + world3.y * 0.037;
  float h = max(sim.z - world3.z, 0.0);
  float sw = sin(gcTime * 1.6 + ph) * 0.65 + sin(gcTime * 2.7 + ph * 1.9) * 0.35 + 0.35;
  sim.x += sw * h * h * 0.055;
  sim.y += cos(gcTime * 1.2 + ph * 1.3) * h * h * 0.02;
  float shade = 0.64 + 0.36 * clamp(dot(normalize(mat3(inst) * normal), vec3(0.45, -0.3, 0.84)), 0.0, 1.0);
  vUv = uv;
  vBase = world3.xyz;
  vGrid = world3.xy / 10.0;
  vTint = instanceColor.rgb * shade;
  gl_Position = viewProjection * world * sim;
}`;

/** The fragment shader: the card's picture (alpha tested) times the tint and the terrain's own light terms, in the order the terrain and the roads apply them. */
export function coverFragment(): string {
  return `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vUv;
in vec3 vBase;
in vec2 vGrid;
in vec3 vTint;
uniform sampler2D coverTex;
${LOOK_SHARED_UNIFORMS_GLSL}
${spliceChunks(terrainChunks()).glsl}
out vec4 fragColor;
void main() {
  vec4 t = texture(coverTex, vUv);
  if (t.a < 0.42) discard;
  vec3 col = t.rgb * lookPulseLight(vTint, vBase);
  col = lookLightmap(col, vGrid);
  col = lookCloud(col, vBase.xy);
  col = lookShadow(col, vBase);
  col = lookBake(col, vBase);
  fragColor = vec4(col, 1.0);
}`;
}

export interface CoverStats {
  /** Instances drawn now, over all kinds, and the draw calls that took (a kind with none is not drawn). */
  instances: number;
  drawCalls: number;
  perKind: Partial<Record<CoverKind, number>>;
  chunksPlanned: number;
  chunksCached: number;
  /** Milliseconds of the last pass that refilled the buffers (planning new chunks included). */
  lastComposeMs: number;
  /** Texture memory of the cards, kilobytes (with mip levels), and the instance buffers' size, kilobytes (matrix and colour at capacity). */
  textureKb: number;
  bufferKb: number;
  quality: number;
}

const WHITE: readonly [number, number, number] = [1, 1, 1];
const keyOf = (cx: number, cy: number): number => (cy + 64) * 4096 + (cx + 64);

/** The chunk without the instances inside any of the footprints (a few units of margin round each). */
export function withoutFootprints(chunk: CoverChunk, fps: readonly Footprint[]): CoverChunk {
  const out: CoverChunk = { kinds: {}, count: 0 };
  for (const kind of COVER_KINDS) {
    const data = chunk.kinds[kind];
    if (data === undefined) continue;
    const keep: number[] = [];
    for (let i = 0; i < data.length; i += STRIDE) {
      const x = data[i + F.x] as number, y = data[i + F.y] as number;
      if (fps.some((f) => insideFootprint(f, x, y, 3))) continue;
      for (let k = 0; k < STRIDE; k++) keep.push(data[i + k] as number);
    }
    if (keep.length > 0) { out.kinds[kind] = Float32Array.from(keep); out.count += keep.length / STRIDE; }
  }
  return out;
}

interface KindGroup { kind: CoverKind; mesh: Mesh; capacity: number; matrices: Float32Array | null; colors: Float32Array | null; n: number }

export class GroundCoverLayer {
  private readonly groups: KindGroup[] = [];
  private readonly materials: ShaderMaterial[] = [];
  private readonly unregister: (() => void)[] = [];
  private readonly textures: RawTexture[] = [];
  private readonly cache = new Map<number, CoverChunk>();
  /** The structures built since the map loaded, by the chunks they touch: a chunk's cover is filtered against them once, when it is planned. */
  private readonly hiddenBy = new Map<number, Footprint[]>();
  private world: CoverWorld | null = null;
  private light: ((x: number, y: number) => readonly [number, number, number]) | null = null;
  private last: { x: number; y: number; r: number } | null = null;
  private dirty = true;
  private pending = false;
  private share = 1;
  private planned = 0;
  stats: CoverStats = { instances: 0, drawCalls: 0, perKind: {}, chunksPlanned: 0, chunksCached: 0, lastComposeMs: 0, textureKb: 0, bufferKb: 0, quality: 1 };

  constructor(private readonly scene: Scene, private readonly parent: TransformNode) {}

  /** Makes the meshes for `world`; the instances come as the camera asks for them. `worldLook` binds the terrain's shared light terms (shadow map, clouds, light map); `light` is the terrain's baked light at a point. */
  build(world: CoverWorld, opts: { worldLook?: WorldLookUniforms; light?: (x: number, y: number) => readonly [number, number, number] } = {}): void {
    this.world = world;
    this.light = opts.light ?? null;
    let texKb = 0;
    const chunks = spliceChunks(terrainChunks());
    const white = whiteTexture(this.scene);
    const fragmentSource = coverFragment();
    for (const kind of COVER_KINDS) {
      const mesh = new Mesh(`cover:${kind}`, this.scene);
      const card = CARD[kind];
      (card !== undefined ? cardVertexData(card[0], card[1]) : kind === 'pebble' ? pebbleVertexData() : twigVertexData()).applyToMesh(mesh);
      const std = new ShaderMaterial(`cover:${kind}`, this.scene, { vertexSource: COVER_VERTEX, fragmentSource }, {
        attributes: ['position', 'normal', 'uv', 'world0', 'world1', 'world2', 'world3', 'instanceColor'],
        uniforms: ['viewProjection', 'world', 'gcTime', ...LOOK_SHARED_UNIFORM_NAMES, ...chunks.uniforms], samplers: ['coverTex', ...chunks.samplers],
      });
      for (const name of chunks.samplers) std.setTexture(name, white); // the chunk samplers are bound from the start (see createTerrainMaterial)
      std.backFaceCulling = false;
      if (card !== undefined) {
        const size = 64;
        const tex = RawTexture.CreateRGBATexture(coverPixels(kind, size, world.season), size, size, this.scene, true, false, Texture.TRILINEAR_SAMPLINGMODE);
        tex.hasAlpha = true;
        tex.wrapU = Texture.CLAMP_ADDRESSMODE;
        tex.wrapV = Texture.CLAMP_ADDRESSMODE;
        std.setTexture('coverTex', tex);
        this.textures.push(tex);
        texKb += (size * size * 4 * 4) / 3 / 1024;
      } else std.setTexture('coverTex', white);
      std.setFloat('gcTime', 0);
      if (opts.worldLook !== undefined) this.unregister.push(opts.worldLook.registerMaterial(std));
      mesh.material = std;
      mesh.parent = this.parent;
      mesh.isPickable = false;
      mesh.doNotSyncBoundingInfo = true;
      mesh.alwaysSelectAsActiveMesh = true;
      mesh.thinInstanceCount = 0;
      mesh.setEnabled(false);
      this.materials.push(std);
      this.groups.push({ kind, mesh, capacity: 0, matrices: null, colors: null, n: 0 });
    }
    this.stats = { ...this.stats, textureKb: Math.round(texKb * 10) / 10 };
    this.dirty = true;
  }

  /** The ladder's share (0 to 1) of the budget: 0 draws nothing. */
  setQuality(share: number): void {
    const s = Math.max(0, Math.min(1, share));
    if (s === this.share) return;
    this.share = s;
    this.dirty = true;
  }

  /** A structure was built here: cover under its footprint (and a few units round it) goes. The chunks it touches are planned again, filtered. */
  hideWithin(f: Footprint): void {
    const r = f.halfX + f.halfY + 4;
    for (let j = Math.floor((f.center.y - r) / CHUNK); j <= Math.floor((f.center.y + r) / CHUNK); j++) for (let i = Math.floor((f.center.x - r) / CHUNK); i <= Math.floor((f.center.x + r) / CHUNK); i++) {
      const key = keyOf(i, j);
      const l = this.hiddenBy.get(key);
      if (l === undefined) this.hiddenBy.set(key, [f]); else l.push(f);
      this.cache.delete(key);
    }
    this.dirty = true;
  }

  private chunkOf(cx: number, cy: number): CoverChunk | null {
    const key = keyOf(cx, cy);
    const have = this.cache.get(key);
    if (have !== undefined) return have;
    if (this.world === null) return null;
    let c = planChunk(this.world, cx, cy);
    const gone = this.hiddenBy.get(key);
    if (gone !== undefined) c = withoutFootprints(c, gone);
    if (this.cache.size >= CACHE_CHUNKS) this.cache.clear();
    this.cache.set(key, c);
    this.planned++;
    return c;
  }

  /** Fills the instance buffers with the cover near the camera's ground point. Cheap to call every frame: nothing happens until the camera has moved 14 units, the radius changed, or chunks are still being planned. */
  cull(cx: number, cy: number, radius: number, seconds: number): void {
    for (const m of this.materials) m.setFloat('gcTime', seconds);
    const world = this.world;
    if (world === null) return;
    const l = this.last;
    if (!this.dirty && !this.pending && l !== null && Math.hypot(cx - l.x, cy - l.y) < 14 && Math.abs(radius - l.r) < 0.08 * l.r) return;
    this.last = { x: cx, y: cy, r: radius };
    this.dirty = false;
    const t0 = performance.now();
    const budget = Math.floor(COVER_BUDGET * this.share);
    const reach = Math.min(radius, Math.max(...Object.values(DRAW_DISTANCE)));
    for (const g of this.groups) g.n = 0;
    let total = 0;
    this.pending = false;
    if (budget > 0) {
      const reachC = reach + CHUNK * 0.71;
      const list: { cx: number; cy: number; d: number }[] = [];
      for (let j = Math.floor((cy - reachC) / CHUNK); j <= Math.floor((cy + reachC) / CHUNK); j++) for (let i = Math.floor((cx - reachC) / CHUNK); i <= Math.floor((cx + reachC) / CHUNK); i++) {
        const d = Math.hypot((i + 0.5) * CHUNK - cx, (j + 0.5) * CHUNK - cy);
        if (d <= reachC) list.push({ cx: i, cy: j, d });
      }
      list.sort((a, b) => a.d - b.d);
      let planSpent = 0;
      for (const c of list) {
        if (total >= budget) break;
        let chunk = this.cache.get(keyOf(c.cx, c.cy));
        if (chunk === undefined) {
          if (planSpent > PLAN_MS) { this.pending = true; continue; }
          const p0 = performance.now();
          chunk = this.chunkOf(c.cx, c.cy) ?? undefined;
          planSpent += performance.now() - p0;
          if (chunk === undefined) continue;
        }
        for (const g of this.groups) {
          const data = chunk.kinds[g.kind];
          if (data === undefined) continue;
          const room = budget - total;
          const count = data.length / STRIDE;
          this.ensure(g, g.n + Math.min(count, room));
          const mb = g.matrices as Float32Array, cb = g.colors as Float32Array;
          for (let i = 0; i < count && total < budget; i++) {
            const o = i * STRIDE;
            const x = data[o + F.x] as number, y = data[o + F.y] as number, u = data[o + F.u] as number;
            if (u >= this.share) continue;
            const dx = x - cx, dy = y - cy;
            const f = fadeAt(g.kind, Math.hypot(dx, dy), u);
            if (f === 0) continue;
            const s = (data[o + F.scale] as number) * f;
            const c0 = (data[o + F.c] as number) * s, s0 = (data[o + F.s] as number) * s;
            const m = g.n * 16;
            mb[m] = c0; mb[m + 1] = s0; mb[m + 2] = 0; mb[m + 3] = 0;
            mb[m + 4] = -s0; mb[m + 5] = c0; mb[m + 6] = 0; mb[m + 7] = 0;
            mb[m + 8] = 0; mb[m + 9] = 0; mb[m + 10] = s; mb[m + 11] = 0;
            mb[m + 12] = x; mb[m + 13] = y; mb[m + 14] = data[o + F.z] as number; mb[m + 15] = 1;
            const k = g.n * 4;
            const lt = this.light === null ? WHITE : this.light(x, y);
            cb[k] = (data[o + F.r] as number) * lt[0]; cb[k + 1] = (data[o + F.g] as number) * lt[1]; cb[k + 2] = (data[o + F.b] as number) * lt[2]; cb[k + 3] = 1;
            g.n++; total++;
          }
        }
      }
    }
    const perKind: Partial<Record<CoverKind, number>> = {};
    let calls = 0, bufBytes = 0;
    for (const g of this.groups) {
      g.mesh.thinInstanceCount = g.n;
      if (g.n > 0) { g.mesh.thinInstanceBufferUpdated('matrix'); g.mesh.thinInstanceBufferUpdated('color'); calls++; perKind[g.kind] = g.n; }
      g.mesh.setEnabled(g.n > 0);
      bufBytes += g.capacity * 80;
    }
    this.stats = { ...this.stats, instances: total, drawCalls: calls, perKind, chunksPlanned: this.planned, chunksCached: this.cache.size, lastComposeMs: Math.round((performance.now() - t0) * 10) / 10, bufferKb: Math.round(bufBytes / 1024), quality: this.share };
  }

  private ensure(g: KindGroup, n: number): void {
    if (g.capacity >= n && g.matrices !== null) return;
    const old = { m: g.matrices, c: g.colors, n: g.n };
    g.capacity = Math.max(256, Math.ceil(n * 1.5));
    g.matrices = new Float32Array(g.capacity * 16);
    g.colors = new Float32Array(g.capacity * 4);
    if (old.m !== null && old.c !== null) { g.matrices.set(old.m.subarray(0, old.n * 16)); g.colors.set(old.c.subarray(0, old.n * 4)); }
    g.mesh.thinInstanceSetBuffer('matrix', g.matrices, 16, false);
    g.mesh.thinInstanceSetBuffer('color', g.colors, 4, false);
  }

  dispose(): void {
    for (const g of this.groups) g.mesh.dispose(false, false);
    this.groups.length = 0;
    for (const m of this.materials) m.dispose(false, false);
    this.materials.length = 0;
    for (const u of this.unregister) u();
    this.unregister.length = 0;
    for (const t of this.textures) t.dispose();
    this.textures.length = 0;
    this.cache.clear();
    this.world = null;
  }
}
