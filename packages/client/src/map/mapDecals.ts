// Map-placed ground decals (Map 01 build plan, slice S3): the geometry of the authored marks in a map's `decals.json`. Pure (no Babylon). The layer that draws it is
// apps/game/src/render/mapDecals.ts. A stamp becomes a terrain-hugging grid laid over a rotated rectangle; a strip becomes a ribbon along its polyline, cut into pieces one repeat of its
// atlas rectangle long so the picture tiles without a sampler wrap. Heights come from the map's own height array, never from ray casts, so the build needs no scene.
import type { PackSource } from '@threat-command/packs';
import { MAX_MAP_DECALS, MAX_STRIP_POINTS, isDecalStrip, parseMapDecals } from '@threat-command/packs';
import type { MapDecalKindV0, MapDecalKindsV0, MapSrcDecalStampV0, MapSrcDecalStripV0, MapSrcDecalV0 } from '@threat-command/packs';

/** The ground is sampled about every 5 world units (half a terrain cell), so a mark follows a slope instead of bridging it. */
export const DECAL_STEP = 5;
/** Lift above the ground so the mark does not fight the terrain's own triangles (the material's zOffset does the rest). */
export const DECAL_LIFT = 0.1;
/** A strip is built from at most this many samples (a cut-off, `DECAL_STEP` apart), and a mesh from at most this many vertices: the rest of the list is skipped and counted. */
export const MAX_STRIP_SAMPLES = 400;
export const MAX_MESH_VERTICES = 200_000;
/** At most this many grid steps along one side of a stamp. */
const MAX_STEPS = 24;

export interface DecalMeshData {
  /** Babylon space: x, y (up), -sim y. */
  positions: Float32Array;
  uvs: Float32Array;
  /** One strength per vertex: the decal's `alpha`. */
  alphas: Float32Array;
  indices: Uint32Array;
  /** Decals that made geometry, and how many were left out (unknown kind, or a fine kind with `dropFine`). */
  drawn: number;
  skipped: number;
}

export interface DecalBuildOptions {
  kinds: MapDecalKindsV0;
  /** The ground height (sim units) under a sim point. */
  heightAt: (x: number, y: number) => number;
  /** The lowest quality rung leaves out the kinds flagged `fine`. */
  dropFine?: boolean;
}

class Builder {
  positions: number[] = [];
  uvs: number[] = [];
  alphas: number[] = [];
  indices: number[] = [];
  vertex(x: number, y: number, z: number, u: number, v: number, a: number): number {
    this.positions.push(x, z, -y);
    this.uvs.push(u, v);
    this.alphas.push(a);
    return this.alphas.length - 1;
  }
}

/** The atlas coordinates of a point (s, t) in 0..1 of a kind's rectangle; t = 1 is the image's top. */
const atlasUv = (k: MapDecalKindV0, atlas: [number, number], s: number, t: number): [number, number] => [(k.rect[0] + s * k.rect[2]) / atlas[0], (k.rect[1] + (1 - t) * k.rect[3]) / atlas[1]];

function addStamp(b: Builder, d: MapSrcDecalStampV0, k: MapDecalKindV0, atlas: [number, number], heightAt: DecalBuildOptions['heightAt']): void {
  const [w, h] = d.size;
  const nx = Math.max(1, Math.min(MAX_STEPS, Math.ceil(w / DECAL_STEP)));
  const ny = Math.max(1, Math.min(MAX_STEPS, Math.ceil(h / DECAL_STEP)));
  const c = Math.cos(d.angle);
  const s = Math.sin(d.angle);
  const first = b.alphas.length;
  for (let j = 0; j <= ny; j++) {
    for (let i = 0; i <= nx; i++) {
      const lx = (i / nx - 0.5) * w;
      const ly = (j / ny - 0.5) * h;
      const x = d.pos[0] + lx * c - ly * s;
      const y = d.pos[1] + lx * s + ly * c;
      const [u, v] = atlasUv(k, atlas, i / nx, j / ny);
      b.vertex(x, y, heightAt(x, y) + DECAL_LIFT, u, v, d.alpha);
    }
  }
  const row = nx + 1;
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const a = first + j * row + i;
      b.indices.push(a, a + 1, a + row + 1, a, a + row + 1, a + row);
    }
  }
}

/** A moving position along a polyline: queries come in nearly ascending arc length, so the segment index follows them instead of rescanning from the start (O(1) a sample, not O(points)). */
class Cursor {
  private i = 1;
  constructor(private readonly pts: readonly [number, number][], private readonly cum: readonly number[]) {}
  at(q: number): [number, number] {
    const { pts, cum } = this;
    const t = Math.max(0, Math.min(cum[cum.length - 1] as number, q));
    while (this.i < cum.length - 1 && (cum[this.i] as number) < t) this.i++;
    while (this.i > 1 && (cum[this.i - 1] as number) >= t) this.i--;
    const a = pts[this.i - 1] as [number, number];
    const b = pts[this.i] as [number, number];
    const span = (cum[this.i] as number) - (cum[this.i - 1] as number);
    const f = span === 0 ? 0 : (t - (cum[this.i - 1] as number)) / span;
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
  }
}

/** The point at arc length `s` and the unit direction there (the chord of 2 units either side, so a corner turns smoothly). */
function along(c: Cursor, s: number): { x: number; y: number; dx: number; dy: number } {
  const p0 = c.at(s - 2);
  const p = c.at(s);
  const p1 = c.at(s + 2);
  let dx = p1[0] - p0[0];
  let dy = p1[1] - p0[1];
  const len = Math.hypot(dx, dy) || 1;
  dx /= len;
  dy /= len;
  return { x: p[0], y: p[1], dx, dy };
}

function addStrip(b: Builder, d: MapSrcDecalStripV0, k: MapDecalKindV0, atlas: [number, number], heightAt: DecalBuildOptions['heightAt']): void {
  const pts = d.points.slice(0, MAX_STRIP_POINTS);
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push((cum[i - 1] as number) + Math.hypot((pts[i] as [number, number])[0] - (pts[i - 1] as [number, number])[0], (pts[i] as [number, number])[1] - (pts[i - 1] as [number, number])[1]));
  // a strip longer than MAX_STRIP_SAMPLES samples is cut there: a hand-edited decals.json cannot make one decal build without bound
  const total = Math.min(cum[cum.length - 1] as number, MAX_STRIP_SAMPLES * DECAL_STEP);
  if (total < 0.01) return;
  const cursor = new Cursor(pts as [number, number][], cum);
  const repeat = Math.max(1, k.size[1]); // a skin's own catalogue is untrusted too: a repeat of 0 would never advance
  const half = d.width / 2;
  for (let start = 0; start < total - 0.01; start += repeat) {
    const end = Math.min(total, start + repeat);
    const n = Math.max(1, Math.ceil((end - start) / DECAL_STEP));
    const first = b.alphas.length;
    for (let i = 0; i <= n; i++) {
      const s = start + ((end - start) * i) / n;
      const p = along(cursor, s);
      const t = (s - start) / repeat; // 0 at the repeat's start; a last piece shorter than one repeat shows only the first part of the picture
      for (const side of [-1, 1]) {
        const x = p.x - p.dy * half * side;
        const y = p.y + p.dx * half * side;
        const [u, v] = atlasUv(k, atlas, side < 0 ? 0 : 1, 1 - t);
        b.vertex(x, y, heightAt(x, y) + DECAL_LIFT, u, v, d.alpha);
      }
    }
    for (let i = 0; i < n; i++) {
      const a = first + i * 2;
      b.indices.push(a, a + 1, a + 3, a, a + 3, a + 2);
    }
  }
}

/** The one mesh of a map's decals, in the list's order. A decal whose kind the catalogue does not have (a skin older than the map) is skipped and counted. */
export function buildDecalMesh(decals: readonly MapSrcDecalV0[], o: DecalBuildOptions): DecalMeshData {
  const byId = new Map(o.kinds.kinds.map((k) => [k.id, k] as const));
  const b = new Builder();
  let drawn = 0;
  let skipped = 0;
  for (const [n, d] of decals.entries()) {
    const k = byId.get(d.kind);
    if (n >= MAX_MAP_DECALS || b.alphas.length >= MAX_MESH_VERTICES) { skipped++; continue; }
    if (k === undefined || (o.dropFine === true && k.fine) || isDecalStrip(d) !== (k.shape === 'strip')) { skipped++; continue; }
    if (isDecalStrip(d)) addStrip(b, d, k, o.kinds.atlas.size, o.heightAt);
    else addStamp(b, d, k, o.kinds.atlas.size, o.heightAt);
    drawn++;
  }
  return { positions: new Float32Array(b.positions), uvs: new Float32Array(b.uvs), alphas: new Float32Array(b.alphas), indices: new Uint32Array(b.indices), drawn, skipped };
}

/** Bytes of vertex and index data the mesh holds (position 12, uv 8, strength 4 per vertex; 4 per index): what the GPU keeps besides the atlas. */
export const decalMeshBytes = (m: DecalMeshData): number => m.positions.byteLength + m.uvs.byteLength + m.alphas.byteLength + m.indices.byteLength;

/** `maps/<slug>/decals.json` beside the height image (the map compiler writes it only when the source has decals): the decals, or null when absent or unreadable. */
export async function readMapDecals(maps: PackSource, heightsPath: string): Promise<MapSrcDecalV0[] | null> {
  const slash = heightsPath.lastIndexOf('/');
  const path = `${slash < 0 ? '' : heightsPath.slice(0, slash + 1)}decals.json`;
  try {
    if (!(await maps.has(path))) return null;
    return parseMapDecals(JSON.parse(new TextDecoder().decode(await maps.read(path))));
  } catch {
    return null;
  }
}
