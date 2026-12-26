// Procedural stand-ins for the map props (docs/plans/map-props-art.md): the art contract's conventions (Y up, pivot at the ground centre of the footprint, front = +Z, 1 unit = 1 world unit),
// built from a few primitives, merged per variant, with a tint flag per part (a part marked `tint` takes the instance's tint; windows, tyres, trunks and glass do not) and a family
// name per part (the unit of texture sharing). Pure: no Babylon, so the shapes are tested for their footprints and heights. `propProvider.ts` turns the parts into Babylon geometry
// and materials; real art replaces the provider, not this file's callers.
import props from '../../../../tools/content/props.json';
import garrisons from '../../../../tools/content/garrisons.json';
import decorProps from '../../../../tools/content/props-decor.json';
import type { PartRole } from './liveTown';

export type PropFamily = 'trees' | 'rocks' | 'village' | 'vehicles' | 'fences' | 'fixtures' | 'clutter' | 'works' | 'cliffs' | 'desert';
/** `lamp`: an unlit emissive surface whose colour is the instance's (a signal lamp, a street lamp's lens); the layer sets it each frame (liveTown.ts). */
export type PropSurface = 'solid' | 'leaf' | 'lamp';

/** One merged part of a variant: flat-shaded triangles with a vertex colour, the family its texture set belongs to, and whether the instance tint applies. */
export interface PropPart {
  family: PropFamily;
  /** `leaf`: crossed cards drawn with an alpha-tested leaf texture (the depth and shadow passes must test the alpha too). */
  surface: PropSurface;
  tint: boolean;
  positions: number[];
  normals: number[];
  uvs: number[];
  indices: number[];
  /** RGBA per vertex. The red channel is the tint weight in real art (1 where the tint applies, 0 on glass, tyres and chrome); a stand-in splits the mask into parts instead. */
  colors: number[];
  /** The animated part this is (docs/plans/map-props-art.md 0, "A living town"): a `rotor` spins about `pivot` (model coordinates, Y up) with its axis along +Z; a `lamp_*` takes the signal's colour. */
  role?: PartRole;
  pivot?: [number, number, number];
}

export interface PropEntry {
  label: string; class: string; family: PropFamily; variants: number; blocking: boolean; hp: number;
  geometry: { shape: 'cylinder' | 'box'; majorRadius: number; minorRadius: number; height: number };
}

/** The template whose model draws `id`: a garrisonable variant (`u2050.garrison.X`, tools/content/garrisons.json) is drawn with its prop's model; any other id is its own. */
export const propModelOf = (id: string): string => (id.startsWith('u2050.garrison.') ? `u2050.prop.${id.slice('u2050.garrison.'.length)}` : id);

export const PROP_ENTRIES: Readonly<Record<string, PropEntry>> = Object.fromEntries([
  ...Object.entries({ ...(props as unknown as { entries: Record<string, PropEntry> }).entries, ...(decorProps as unknown as { entries: Record<string, PropEntry> }).entries }).map(([name, e]) => [`u2050.prop.${name}`, e] as const),
  ...(garrisons as { props: string[] }).props.map((name) => [`u2050.garrison.${name}`, (props as unknown as { entries: Record<string, PropEntry> }).entries[name] as PropEntry] as const),
]);
/** The templates only a map's decor list places (props-decor.json): not ruleset objects, so never in a map's object list. */
export const DECOR_ONLY_TEMPLATES: ReadonlySet<string> = new Set(Object.keys((decorProps as unknown as { entries: Record<string, PropEntry> }).entries).map((n) => `u2050.prop.${n}`));

/** The template ids of the props the generator places. */
export const isPropTemplate = (id: string): boolean => PROP_ENTRIES[id] !== undefined;

/** Distance (world units) past which a class is not drawn (the contract's "distance culling for bushes, rocks and cars"); Infinity draws always. */
export const DRAW_DISTANCE: Readonly<Record<string, number>> = {
  tree: 2200, deadtree: 1800, bush: 480, rock: 560, boulder: 1400, building: 3600, 'building-large': 4200, car: 760, wreck: 760, fence: 900, fixture: 900, tall: 4200, clutter: 460, wall: 760,
};

type RGB = readonly [number, number, number];
const hex = (h: number): RGB => [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];

/** A pure hash to [0, 1): variants differ by it, never by a random stream. */
export function hash01(s: string, k: number): number {
  let h = 2166136261 ^ k;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

class Geo {
  readonly positions: number[] = [];
  readonly normals: number[] = [];
  readonly uvs: number[] = [];
  readonly indices: number[] = [];
  readonly colors: number[] = [];
  role: PartRole | undefined;
  pivot: [number, number, number] | undefined;
  constructor(readonly family: PropFamily, readonly tint: boolean, readonly surface: PropSurface = 'solid') {}

  /** Marks the part as an animated one (its name in the art contract). */
  as(role: PartRole, pivot?: [number, number, number]): this { this.role = role; this.pivot = pivot; return this; }

  /** A closed hexahedron from eight points: pts 0 to 3 a quad in cyclic order, 4 to 7 the matching quad across; every face is turned to look outward. */
  solid(p: readonly (readonly [number, number, number])[], c: RGB): this {
    const mid = [0, 1, 2].map((k) => p.reduce((a, q) => a + (q[k] as number), 0) / 8) as [number, number, number];
    const quads = [[0, 1, 2, 3], [7, 6, 5, 4], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]];
    for (const q of quads) {
      let pts = q.map((i) => p[i] as [number, number, number]);
      const [a, b, d] = pts as [[number, number, number], [number, number, number], [number, number, number]];
      const n0 = (b[1] - a[1]) * (d[2] - a[2]) - (b[2] - a[2]) * (d[1] - a[1]);
      const n1 = (b[2] - a[2]) * (d[0] - a[0]) - (b[0] - a[0]) * (d[2] - a[2]);
      const n2 = (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]);
      const out = n0 * (a[0] - mid[0]) + n1 * (a[1] - mid[1]) + n2 * (a[2] - mid[2]);
      if (out < 0) pts = pts.reverse();
      this.face(pts, c);
    }
    return this;
  }

  /** A square rod of side `w` from `a` to `b` (a lattice leg, a brace, a spoke). */
  strut(a: readonly [number, number, number], b: readonly [number, number, number], w: number, c: RGB): this {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const l = Math.hypot(d[0] as number, d[1] as number, d[2] as number) || 1;
    const dn = d.map((x) => x / l) as [number, number, number];
    const up: [number, number, number] = Math.abs(dn[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    let u: [number, number, number] = [dn[1] * up[2] - dn[2] * up[1], dn[2] * up[0] - dn[0] * up[2], dn[0] * up[1] - dn[1] * up[0]];
    const ul = Math.hypot(u[0], u[1], u[2]) || 1;
    u = [u[0] / ul, u[1] / ul, u[2] / ul];
    const v: [number, number, number] = [dn[1] * u[2] - dn[2] * u[1], dn[2] * u[0] - dn[0] * u[2], dn[0] * u[1] - dn[1] * u[0]];
    const h = w / 2;
    const ring = (o: readonly [number, number, number]): [number, number, number][] => ([[1, 1], [-1, 1], [-1, -1], [1, -1]] as const).map(([i, j]) => [o[0] + (u[0] * i + v[0] * j) * h, o[1] + (u[1] * i + v[1] * j) * h, o[2] + (u[2] * i + v[2] * j) * h] as [number, number, number]);
    return this.solid([...ring(a), ...ring(b)], c);
  }

  /** A flat-shaded triangle fan or list entry: the face normal is computed from the first three points. */
  private face(pts: readonly (readonly [number, number, number])[], c: RGB, uv?: readonly (readonly [number, number])[]): void {
    const [a, b, d] = pts as [readonly [number, number, number], readonly [number, number, number], readonly [number, number, number]];
    const ux = b[0] - a[0]; const uy = b[1] - a[1]; const uz = b[2] - a[2];
    const vx = d[0] - a[0]; const vy = d[1] - a[1]; const vz = d[2] - a[2];
    let nx = uy * vz - uz * vy; let ny = uz * vx - ux * vz; let nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    const base = this.positions.length / 3;
    pts.forEach((p, i) => {
      this.positions.push(p[0], p[1], p[2]);
      this.normals.push(nx, ny, nz);
      const t = uv?.[i] ?? [(i === 1 || i === 2) ? 1 : 0, i >= 2 ? 1 : 0];
      this.uvs.push(t[0], t[1]);
      this.colors.push(c[0], c[1], c[2], 1);
    });
    for (let i = 1; i + 1 < pts.length; i++) this.indices.push(base, base + i, base + i + 1);
  }

  /** An axis-aligned box centred at (cx, cy, cz) with full sizes (sx, sy, sz); `skipBottom` leaves the underside out. */
  box(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, c: RGB, skipBottom = true): this {
    const x0 = cx - sx / 2; const x1 = cx + sx / 2; const y0 = cy - sy / 2; const y1 = cy + sy / 2; const z0 = cz - sz / 2; const z1 = cz + sz / 2;
    this.face([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], c); // +Z front
    this.face([[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], c);
    this.face([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], c); // +X
    this.face([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], c);
    this.face([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], c); // top
    if (!skipBottom) this.face([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], c);
    return this;
  }

  /** A box whose top face is raised to a ridge (a gable roof): the ridge runs along Z, width `sx`, eaves at `y0`, ridge at `y1`. */
  gable(cx: number, y0: number, y1: number, cz: number, sx: number, sz: number, c: RGB): this {
    const x0 = cx - sx / 2; const x1 = cx + sx / 2; const z0 = cz - sz / 2; const z1 = cz + sz / 2;
    this.face([[x0, y0, z1], [x1, y0, z1], [cx, y1, z1]], c);
    this.face([[x1, y0, z0], [x0, y0, z0], [cx, y1, z0]], c);
    this.face([[x0, y0, z0], [x0, y0, z1], [cx, y1, z1], [cx, y1, z0]], c);
    this.face([[x1, y0, z1], [x1, y0, z0], [cx, y1, z0], [cx, y1, z1]], c);
    return this;
  }

  /** A gable roof whose ridge runs along X (a building whose long side faces the street): width `sx` along X, depth `sz`, eaves at `y0`, ridge at `y1`. */
  gableX(cx: number, y0: number, y1: number, cz: number, sx: number, sz: number, c: RGB): this {
    const x0 = cx - sx / 2; const x1 = cx + sx / 2; const z0 = cz - sz / 2; const z1 = cz + sz / 2;
    this.face([[x1, y0, z1], [x1, y0, z0], [x1, y1, cz]], c);
    this.face([[x0, y0, z0], [x0, y0, z1], [x0, y1, cz]], c);
    this.face([[x0, y0, z1], [x1, y0, z1], [x1, y1, cz], [x0, y1, cz]], c);
    this.face([[x1, y0, z0], [x0, y0, z0], [x0, y1, cz], [x1, y1, cz]], c);
    return this;
  }

  /** A cone (or a cylinder when `rTop` is above 0) standing on y = `y0`, `seg` sides. */
  frustum(cx: number, y0: number, cz: number, rBottom: number, rTop: number, h: number, seg: number, c: RGB): this {
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2; const a1 = ((i + 1) / seg) * Math.PI * 2;
      const p0: [number, number, number] = [cx + Math.cos(a0) * rBottom, y0, cz + Math.sin(a0) * rBottom];
      const p1: [number, number, number] = [cx + Math.cos(a1) * rBottom, y0, cz + Math.sin(a1) * rBottom];
      const q1: [number, number, number] = [cx + Math.cos(a1) * rTop, y0 + h, cz + Math.sin(a1) * rTop];
      const q0: [number, number, number] = [cx + Math.cos(a0) * rTop, y0 + h, cz + Math.sin(a0) * rTop];
      if (rTop > 0) this.face([p1, p0, q0, q1], c); else this.face([p1, p0, q0], c);
    }
    return this;
  }

  /** A low-poly lump: an icosphere (80 triangles at one subdivision) squashed to radii (rx, ry, rz) and pushed about by a hash so no two look alike. */
  blob(cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, c: RGB, seed: string, rough = 0.12): this {
    const t = (1 + Math.sqrt(5)) / 2;
    const base: [number, number, number][] = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]];
    const tris: [number, number, number][] = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
    const norm = (p: readonly number[]): [number, number, number] => { const l = Math.hypot(p[0] as number, p[1] as number, p[2] as number); return [(p[0] as number) / l, (p[1] as number) / l, (p[2] as number) / l]; };
    const mid = (a: readonly number[], b: readonly number[]): [number, number, number] => norm([((a[0] as number) + (b[0] as number)) / 2, ((a[1] as number) + (b[1] as number)) / 2, ((a[2] as number) + (b[2] as number)) / 2]);
    const verts = base.map(norm);
    const sub: [[number, number, number], [number, number, number], [number, number, number]][] = [];
    for (const [i, j, k] of tris) {
      const a = verts[i] as [number, number, number]; const b = verts[j] as [number, number, number]; const d = verts[k] as [number, number, number];
      const ab = mid(a, b); const bd = mid(b, d); const da = mid(d, a);
      sub.push([a, ab, da], [ab, b, bd], [da, bd, d], [ab, bd, da]);
    }
    const jitter = (p: readonly number[]): [number, number, number] => {
      const k = Math.round(((p[0] as number) * 31.7 + (p[1] as number) * 17.3 + (p[2] as number) * 7.1) * 1000);
      const j = 1 + (hash01(seed, k) - 0.5) * 2 * rough;
      return [cx + (p[0] as number) * rx * j, cy + (p[1] as number) * ry * j, cz + (p[2] as number) * rz * j];
    };
    for (const [a, b, d] of sub) this.face([jitter(a), jitter(b), jitter(d)], c);
    return this;
  }

  /** Two crossed vertical cards (a leaf card tree crown): `w` wide, `h` tall, the lower edge at `y0`, the second turned `turn` radians. */
  cards(cx: number, y0: number, cz: number, w: number, h: number, turn: number, c: RGB, n = 2): this {
    for (let i = 0; i < n; i++) {
      const a = turn + (i * Math.PI) / n;
      const dx = Math.cos(a) * w / 2; const dz = Math.sin(a) * w / 2;
      const p: [number, number, number][] = [[cx - dx, y0, cz - dz], [cx + dx, y0, cz + dz], [cx + dx, y0 + h, cz + dz], [cx - dx, y0 + h, cz - dz]];
      this.face(p, c, [[0, 0], [1, 0], [1, 1], [0, 1]]);
      this.face([p[1] as [number, number, number], p[0] as [number, number, number], p[3] as [number, number, number], p[2] as [number, number, number]], c, [[1, 0], [0, 0], [0, 1], [1, 1]]);
    }
    return this;
  }

  part(): PropPart {
    return { family: this.family, surface: this.surface, tint: this.tint, positions: this.positions, normals: this.normals, uvs: this.uvs, indices: this.indices, colors: this.colors, ...(this.role === undefined ? {} : { role: this.role }), ...(this.pivot === undefined ? {} : { pivot: this.pivot }) };
  }
}

const BARK = hex(0x5a4330);
const BIRCH_BARK = hex(0xd8d4c8);
const LEAF = hex(0x4d7a3a);
const PINE = hex(0x2f5a34);
const BUSH = hex(0x587f3c);
const DRY_BUSH = hex(0x8c8a5a);
const STONE = hex(0x8a8a86);
const CLIFF_STONE = hex(0x6c6b68);
const WALL = hex(0xe3d9c4);
const ROOF = hex(0x8a4a38);
const ROOF_GREY = hex(0x6f737a);
const GLASS = hex(0x2c3440);
const TYRE = hex(0x1c1c1e);
const CAR_BODY = hex(0xc8c8c8);
const RUST = hex(0x4a3224);
const WOOD = hex(0x7a5c3c);

const last = <T,>(a: T[]): T => a[a.length - 1] as T;

/** The merged parts of one variant of a template (docs/plans/map-props-art.md 2). The footprint of every variant matches the template's geometry; heights are within 10% of it. */
export function buildStandInParts(template: string, variant: number): PropPart[] {
  const e = PROP_ENTRIES[template];
  if (e === undefined) throw new Error(`no prop ${template}`);
  const name = propModelOf(template).slice('u2050.prop.'.length);
  const g = e.geometry;
  const r = g.majorRadius;
  const H = g.height;
  const seed = `${template}#${variant}`;
  const vary = (k: number, lo: number, hi: number): number => lo + (hi - lo) * hash01(seed, k);
  const parts: Geo[] = [];
  switch (name) {
    case 'TreePine': {
      const trunk = new Geo('trees', false).frustum(0, 0, 0, r * 0.5, r * 0.35, H * 0.3, 7, BARK);
      const crown = new Geo('trees', true);
      const n = variant === 1 ? 4 : 3;
      const rad = (r * 2.6) * (variant === 2 ? 1.08 : variant === 1 ? 0.92 : 1);
      for (let i = 0; i < n; i++) crown.frustum(0, H * (0.16 + (0.66 * i) / n), 0, rad * (1 - (0.62 * i) / n), 0, H * (0.4 - 0.04 * i) * (3 / n) * 0.8, 9, PINE);
      parts.push(trunk, crown);
      break;
    }
    case 'TreeOak': {
      const trunk = new Geo('trees', false).frustum(0, 0, 0, r * 0.55, r * 0.4, H * 0.42, 7, BARK);
      const crown = new Geo('trees', true);
      const lumps = variant + 1;
      for (let i = 0; i < lumps; i++) {
        const a = (i / lumps) * Math.PI * 2 + vary(i, 0, 1);
        const o = lumps === 1 ? 0 : r * 1.3;
        crown.blob(Math.cos(a) * o, H * 0.62 + (i % 2) * H * 0.04, Math.sin(a) * o, r * 3.2, H * 0.3, r * 3.2, LEAF, `${seed}${i}`);
      }
      parts.push(trunk, crown);
      break;
    }
    case 'TreeBirch': {
      parts.push(new Geo('trees', false).frustum(0, 0, 0, r * 0.4, r * 0.28, H * 0.92, 6, BIRCH_BARK));
      parts.push(new Geo('trees', true, 'leaf').cards(0, H * 0.34, 0, r * 5.4, H * 0.62, vary(0, 0, 3), hex(0x7aa64a), variant === 1 ? 3 : 2));
      break;
    }
    case 'TreeDead': {
      const t = new Geo('trees', false).frustum(0, 0, 0, r * 0.7, r * 0.3, H, 6, hex(0x6a5a4a));
      t.box(r * 1.2, H * 0.62, 0, r * 2.4, r * 0.5, r * 0.5, hex(0x6a5a4a)).box(-r * 1.0, H * 0.78, r * 0.4, r * 2, r * 0.45, r * 0.45, hex(0x6a5a4a));
      if (variant === 1) t.box(0, H * 0.9, -r * 1.1, r * 0.45, r * 0.45, r * 2.2, hex(0x6a5a4a));
      parts.push(t);
      break;
    }
    case 'BushLow': case 'BushTall': {
      parts.push(new Geo('trees', true).blob(0, H * 0.45, 0, r * (1.5 + 0.1 * variant), H * 0.55, r * 1.5, BUSH, seed, 0.2));
      break;
    }
    // the desert shrub (Brightmesa): a low grey-sage mound, the stand-in for the BushDry art
    case 'BushDry': {
      parts.push(new Geo('desert', true).blob(0, H * 0.45, 0, r * (1.4 + 0.1 * variant), H * 0.55, r * 1.4, DRY_BUSH, seed, 0.2));
      break;
    }
    // the cliff rocks (map decor): an angular block with a lower shoulder, a slab of strata, a few loose stones; the real art is the Poly Haven scans
    case 'CliffRock': case 'CliffSlab': case 'Scree': {
      const rk = new Geo('cliffs', true).blob(0, H * 0.4, 0, r * 1.05, H * 0.5, r * (0.8 + 0.1 * variant), CLIFF_STONE, seed, 0.28);
      if (name !== 'Scree') rk.blob(r * 0.6, H * 0.2, -r * 0.45, r * 0.55, H * 0.3, r * 0.5, CLIFF_STONE, `${seed}b`, 0.25);
      else rk.blob(-r * 0.7, H * 0.25, r * 0.5, r * 0.4, H * 0.3, r * 0.4, CLIFF_STONE, `${seed}b`, 0.25).blob(r * 0.2, H * 0.2, r * 0.9, r * 0.3, H * 0.25, r * 0.3, CLIFF_STONE, `${seed}c`, 0.25);
      parts.push(rk);
      break;
    }
    case 'RockSmall': case 'RockMedium': case 'Boulder': {
      const rk = new Geo('rocks', true).blob(0, H * 0.42, 0, r * 1.15, H * 0.5, r * (0.95 + 0.12 * variant), STONE, seed, 0.22);
      if (name !== 'RockSmall') rk.blob(r * 0.7, H * 0.22, -r * 0.5, r * 0.55, H * 0.28, r * 0.5, STONE, `${seed}b`, 0.2);
      parts.push(rk);
      break;
    }
    case 'CivCottage': case 'CivHouse': case 'CivShop': {
      const w = g.minorRadius * 2; const d = r * 2; const wallH = H * 0.7;
      const walls = new Geo('village', true).box(0, wallH / 2, 0, w, wallH, d, name === 'CivShop' ? hex(0xcfc6b0) : WALL);
      const roof = new Geo('village', false).gable(0, wallH, H, 0, w * 1.12, d * 1.06, variant === 0 ? ROOF : variant === 1 ? hex(0x5c6068) : hex(0x6e5a3c));
      const doors = new Geo('village', false).box(0, wallH * 0.32, d / 2 + 0.2, w * 0.18, wallH * 0.62, 0.6, WOOD);
      for (const sx of [-0.3, 0.3]) doors.box(sx * w, wallH * 0.55, d / 2 + 0.2, w * 0.14, wallH * 0.28, 0.6, GLASS);
      doors.box(w / 2 + 0.2, wallH * 0.55, d * 0.15, 0.6, wallH * 0.28, d * 0.14, GLASS).box(-w / 2 - 0.2, wallH * 0.55, d * 0.15, 0.6, wallH * 0.28, d * 0.14, GLASS);
      parts.push(walls, roof, doors);
      break;
    }
    case 'TownHouse': case 'SuburbRanch': case 'SuburbHouse': case 'Farmhouse': case 'RowShop': case 'Barn': {
      // the settlement buildings of generator 1.5.0 (map-props-art.md 4.1): the front (+Z) is the street facade, so the door is on it; a building wider than deep
      // has its ridge along the frontage (X), the town house and the barn along the depth; the row shop is flat-roofed
      const w = g.minorRadius * 2; const d = r * 2;
      const flat = name === 'RowShop';
      const wallH = flat ? H - 1.2 : H * (name === 'SuburbRanch' ? 0.58 : name === 'Barn' ? 0.55 : 0.66);
      const wall = name === 'RowShop' ? hex(0x9a5a44) : name === 'Barn' ? hex(0x8a3a30) : variant === 1 ? hex(0xc9cdb8) : WALL;
      parts.push(new Geo('village', true).box(0, wallH / 2, 0, w, wallH, d, wall));
      const roof = new Geo('village', false);
      if (flat) roof.box(0, H - 0.6, 0, w * 1.02, 1.2, d * 1.02, ROOF_GREY);
      else if (w > d) roof.gableX(0, wallH, H, 0, w * 1.04, d * 1.08, variant === 0 ? ROOF : hex(0x5c6068));
      else roof.gable(0, wallH, H, 0, w * 1.08, d * 1.04, name === 'Barn' ? ROOF_GREY : ROOF);
      parts.push(roof);
      const front = new Geo('village', false);
      const doorW = name === 'Barn' ? w * 0.4 : name === 'RowShop' ? w * 0.86 : w * 0.12;
      const doorH = name === 'Barn' ? wallH * 0.7 : name === 'RowShop' ? wallH * 0.38 : Math.min(wallH * 0.62, 9);
      front.box(0, doorH / 2, d / 2 + 0.2, doorW, doorH, 0.6, name === 'RowShop' ? GLASS : WOOD);
      if (name === 'SuburbRanch' || name === 'SuburbHouse') front.box(w * 0.3, 4.5, d / 2 + 0.2, w * 0.28, 9, 0.6, hex(0xd8d8d4)); // the garage door
      for (const sx of name === 'RowShop' ? [-0.3, 0, 0.3] : [-0.3, 0.3]) front.box(sx * w, wallH * (name === 'RowShop' ? 0.72 : 0.55), d / 2 + 0.2, w * 0.12, wallH * 0.2, 0.6, GLASS);
      parts.push(front);
      break;
    }
    case 'GrainElevator': {
      // a landmark (map 01's Mill Island): two rows of four concrete silos along the depth, the head house tall at the street end (+Z), a shed in front of it
      const w = g.minorRadius * 2; const d = r * 2; const concrete = hex(0xa9acab);
      const silos = new Geo('village', true);
      for (let row = 0; row < 2; row++) for (let i = 0; i < 4; i++) silos.frustum((row - 0.5) * w * 0.4, 0, (i - 1.5) * d * 0.2 - d * 0.04, w * 0.19, w * 0.19, H * 0.86, 10, concrete);
      parts.push(silos);
      parts.push(new Geo('village', false).box(0, H * 0.5, d / 2 - d * 0.1, w * 0.3, H, d * 0.14, hex(0x969a99)).box(0, H * 0.04, d / 2 + 4, w * 0.8, H * 0.08, d * 0.04, ROOF_GREY));
      break;
    }
    case 'Church': {
      const w = g.minorRadius * 2; const d = r * 2;
      const nave = H * 0.34;
      parts.push(new Geo('village', true).box(0, nave / 2, 0, w, nave, d, WALL));
      parts.push(new Geo('village', false).gable(0, nave, nave + w * 0.45, 0, w * 1.06, d * 1.02, ROOF_GREY).box(0, nave * 0.38, d / 2 + 0.2, w * 0.24, nave * 0.7, 0.6, WOOD));
      parts.push(new Geo('village', false).box(0, H * 0.3, d / 2 - w * 0.2, w * 0.4, H * 0.6, w * 0.4, WALL).frustum(0, H * 0.6, d / 2 - w * 0.2, w * 0.3, 0, H * 0.4, 4, ROOF_GREY));
      break;
    }
    case 'WaterTower': {
      const legs = new Geo('village', false);
      for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; legs.frustum(Math.cos(a) * r * 0.75, 0, Math.sin(a) * r * 0.75, 1.2, 0.8, H * 0.62, 5, hex(0x8c9196)); }
      parts.push(legs);
      parts.push(new Geo('village', true).frustum(0, H * 0.62, 0, r * 0.95, r * 0.95, H * 0.28, 12, hex(0xb4b8bc)).frustum(0, H * 0.9, 0, r * 0.95, r * 0.2, H * 0.1, 12, hex(0xb4b8bc)));
      break;
    }
    case 'GasStation': {
      const w = g.minorRadius * 2; const d = r * 2;
      parts.push(new Geo('village', true).box(w * 0.2, H * 0.3, -d * 0.3, w * 0.55, H * 0.6, d * 0.4, hex(0xcfd2d0)));
      const canopy = new Geo('village', false).box(-w * 0.1, H * 0.85, d * 0.22, w * 0.8, H * 0.12, d * 0.5, hex(0x5a6e72));
      for (const sx of [-0.4, 0.2]) canopy.box(sx * w, H * 0.4, d * 0.22, 1.6, H * 0.8, 1.6, hex(0xd8d8d4));
      parts.push(canopy);
      break;
    }
    case 'Supermarket': {
      // a civic building (hand-placed): a low shop box with a glass front on the +Z side
      const w = g.minorRadius * 2; const d = r * 2;
      parts.push(new Geo('village', true).box(0, H * 0.45, 0, w, H * 0.9, d, hex(0xc9b99a)));
      parts.push(new Geo('village', false).box(0, H * 0.94, 0, w * 1.02, H * 0.12, d * 1.02, ROOF_GREY).box(0, H * 0.4, d / 2 + 0.2, w * 0.8, H * 0.6, 0.6, GLASS));
      break;
    }
    case 'Hospital': {
      const w = g.minorRadius * 2; const d = r * 2;
      parts.push(new Geo('village', true).box(-w * 0.1, H * 0.35, 0, w * 0.8, H * 0.7, d, hex(0xcfcbc2)).box(w * 0.35, H * 0.5, -d * 0.1, w * 0.3, H, d * 0.7, hex(0xc3c0b8)));
      parts.push(new Geo('village', false).box(-w * 0.1, H * 0.72, 0, w * 0.82, H * 0.04, d * 1.02, ROOF_GREY).box(-w * 0.28, H * 0.2, d / 2 - d * 0.1, w * 0.36, H * 0.05, d * 0.2, hex(0xe8e6e0)));
      break;
    }
    case 'PoliceStation': case 'FireStation': {
      const w = g.minorRadius * 2; const d = r * 2; const fire = name === 'FireStation';
      parts.push(new Geo('village', true).box(0, H * 0.4, 0, w, H * 0.8, d, hex(fire ? 0xa28068 : 0xb09068)));
      const trim = new Geo('village', false).box(0, H * 0.82, 0, w * 1.02, H * 0.06, d * 1.02, ROOF_GREY);
      if (fire) { trim.box(-w * 0.3, H * 0.9, d / 2 - d * 0.15, w * 0.2, H * 0.2, d * 0.3, hex(0x9a7a64)); for (const sx of [-0.15, 0.1, 0.35]) trim.box(sx * w, H * 0.25, d / 2 + 0.2, w * 0.22, H * 0.4, 0.6, hex(0xc8cccf)); }
      else trim.box(0, H * 0.3, d / 2 + 0.2, w * 0.24, H * 0.4, 0.6, GLASS).box(w * 0.3, H * 0.9, 0, 1.5, H * 0.2, 1.5, hex(0x8a8e92));
      parts.push(trim);
      break;
    }
    case 'PowerPlant': {
      const w = g.minorRadius * 2; const d = r * 2;
      parts.push(new Geo('village', true).box(-w * 0.2, H * 0.22, -d * 0.1, w * 0.5, H * 0.44, d * 0.5, hex(0xa9acab)).box(w * 0.12, H * 0.2, d * 0.32, w * 0.2, H * 0.4, d * 0.2, hex(0xb9bcb8)));
      const stacks = new Geo('village', false);
      for (const sx of [0.1, 0.28]) stacks.frustum(sx * w, 0, -d * 0.2, w * 0.045, w * 0.04, H, 10, hex(0x9a9d9c));
      stacks.box(w * 0.36, H * 0.3, -d * 0.05, w * 0.2, H * 0.6, d * 0.22, hex(0x8c9094)).frustum(w * 0.34, 0, d * 0.32, w * 0.06, w * 0.06, H * 0.25, 10, hex(0xb4b8b6)).box(0, H * 0.01, 0, w, H * 0.02, d, hex(0xb0b0aa));
      parts.push(stacks);
      break;
    }
    case 'WaterTreatment': {
      const w = g.minorRadius * 2; const d = r * 2;
      const tanks = new Geo('village', true);
      for (const sx of [-0.28, 0.28]) tanks.frustum(sx * w, 0, d * 0.22, w * 0.2, w * 0.2, H * 0.55, 14, hex(0xb4b6b0));
      tanks.box(0, H * 0.5, -d * 0.28, w * 0.9, H, d * 0.34, hex(0xbdbfba));
      parts.push(tanks);
      parts.push(new Geo('village', false).frustum(-w * 0.28, H * 0.5, d * 0.22, w * 0.17, w * 0.17, H * 0.05, 14, hex(0x6a766f)).frustum(w * 0.28, H * 0.5, d * 0.22, w * 0.17, w * 0.17, H * 0.05, 14, hex(0x6a766f)).box(0, H * 1.0, -d * 0.28, w * 0.9, H * 0.03, d * 0.34, ROOF_GREY));
      break;
    }
    case 'ParkGazebo': {
      parts.push(new Geo('village', false).frustum(0, 0, 0, r, r, H * 0.1, 12, hex(0xb9b8ae)));
      const posts = new Geo('village', true);
      for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; posts.box(Math.cos(a) * r * 0.78, H * 0.4, Math.sin(a) * r * 0.78, 1, H * 0.6, 1, hex(0x8a7a66)); }
      parts.push(posts);
      parts.push(new Geo('village', false).frustum(0, H * 0.7, 0, r, 0.4, H * 0.3, 6, hex(0x5f5a54)));
      break;
    }
    case 'Playground': {
      const w = g.minorRadius * 2; const d = r * 2;
      parts.push(new Geo('village', false).box(0, H * 0.04, 0, w, H * 0.08, d, hex(0xd8cdb0)).box(-w * 0.2, H * 0.5, -d * 0.2, w * 0.2, H * 0.9, d * 0.2, hex(0x8a7a66)).box(w * 0.3, H * 0.45, d * 0.1, w * 0.3, 1, 1, hex(0x9a9ea0)));
      break;
    }
    // the landmarks of maps 02 to 04 (Hollow Pines, Saltreach, Marrowdyke; map-props-art.md 4.4), hand-placed
    case 'Sawmill': {
      // a long timber mill shed along the depth, the loading bay at the +Z gable end, the sawdust cyclone tall at the back
      const w = g.minorRadius * 2; const d = r * 2; const wallH = H * 0.32;
      parts.push(new Geo('village', true).box(0, wallH / 2, 0, w, wallH, d, hex(0x7a6a58)));
      parts.push(new Geo('village', false).gable(0, wallH, wallH + w * 0.2, 0, w * 1.06, d * 1.02, ROOF_GREY).box(0, wallH * 0.4, d / 2 + 0.2, w * 0.5, wallH * 0.7, 0.6, WOOD)
        .frustum(0, H * 0.5, -d * 0.42, w * 0.18, w * 0.06, H * 0.5, 10, hex(0xa4a8a8)).box(w * 0.55, H * 0.08, d * 0.05, w * 0.3, H * 0.16, d * 0.5, hex(0xa08a66)));
      break;
    }
    case 'FireLookout': {
      // a four-legged steel tower with a glassed cab and a hip roof on top
      const legs = new Geo('village', false); const top = H * 0.82; const c = r * 0.7;
      for (const [sx, sz] of [[1, 1], [-1, 1], [-1, -1], [1, -1]] as [number, number][]) legs.strut([sx * c, 0, sz * c], [sx * c * 0.45, top, sz * c * 0.45], 1.2, hex(0x8c9196));
      parts.push(legs);
      parts.push(new Geo('village', true).box(0, top + H * 0.05, 0, r * 0.8, H * 0.1, r * 0.8, hex(0x8a7a66)).frustum(0, top + H * 0.1, 0, r * 0.62, 0.3, H * 0.08, 4, ROOF_GREY));
      break;
    }
    case 'GantryCrane': {
      // a portal crane: four legs at the back of the footprint, the machinery house on top, the jib raised toward +Z over the quay edge
      const w = g.minorRadius * 2; const d = r * 2; const portal = H * 0.25; const pz = -d * 0.22; const pw = w * 0.36;
      const steel = new Geo('village', false);
      for (const [sx, sz] of [[1, 1], [-1, 1], [-1, -1], [1, -1]] as [number, number][]) steel.box(sx * pw, portal / 2, pz + sz * pw, 2.2, portal, 2.2, hex(0x7c8084));
      steel.box(0, portal, pz, pw * 2.4, 2.5, pw * 2.4, hex(0x7c8084)).strut([0, portal + H * 0.12, pz + pw * 0.5], [0, H * 0.96, d * 0.48], 2.4, hex(0xa8955e));
      parts.push(steel, new Geo('village', true).box(0, portal + H * 0.07, pz - pw * 0.2, pw * 1.6, H * 0.12, pw * 2, hex(0xa8955e)));
      break;
    }
    case 'Lighthouse': {
      // a round tapering tower with a dark band, the lantern and its cap, a store hut at the foot on the +Z side
      parts.push(new Geo('village', true).frustum(0, 0, 0, r * 0.62, r * 0.42, H * 0.38, 14, hex(0xd8d4c8)).frustum(0, H * 0.38, 0, r * 0.42, r * 0.38, H * 0.12, 14, hex(0x7a3e36)).frustum(0, H * 0.5, 0, r * 0.38, r * 0.3, H * 0.32, 14, hex(0xd8d4c8)));
      parts.push(new Geo('village', false).frustum(0, H * 0.82, 0, r * 0.4, r * 0.4, H * 0.02, 14, hex(0x2a2c2e)).frustum(0, H * 0.84, 0, r * 0.26, r * 0.26, H * 0.09, 12, GLASS).frustum(0, H * 0.93, 0, r * 0.28, 0.2, H * 0.07, 12, hex(0x2a2c2e))
        .box(0, H * 0.05, r * 0.7, r * 0.6, H * 0.1, r * 0.5, hex(0x9a968c)));
      break;
    }
    case 'FishingBoat': {
      // a small fishing boat hauled out on keel blocks: the hull along the depth with the bow at +Z, the wheelhouse aft, a short mast
      const w = g.minorRadius * 2; const d = r * 2; const keel = H * 0.08; const hull = H * 0.3;
      parts.push(new Geo('village', true).box(0, keel + hull / 2, -d * 0.04, w * 0.9, hull, d * 0.84, hex(0xd2cdbf)).frustum(0, keel, d * 0.38, w * 0.42, w * 0.08, hull * 1.2, 6, hex(0xd2cdbf)));
      parts.push(new Geo('village', false).box(0, keel / 2, 0, w * 0.3, keel, d * 0.7, hex(0x6a5a4a)).box(0, keel + hull + H * 0.12, -d * 0.24, w * 0.7, H * 0.24, d * 0.22, hex(0x8a8e8c))
        .strut([0, keel + hull, d * 0.08], [0, H, d * 0.08], 0.6, hex(0x6a6e70)));
      break;
    }
    case 'Motel': {
      // a landmark of map 05 (hand-placed): a long two-storey block, the doors and the upper walkway on the +Z front, the office at one end
      const w = g.minorRadius * 2; const d = r * 2;
      parts.push(new Geo('village', true).box(-w * 0.06, H * 0.4, 0, w * 0.88, H * 0.8, d * 0.8, hex(0xd6c7a6)).box(w * 0.44, H * 0.22, d * 0.05, w * 0.12, H * 0.44, d * 0.7, hex(0xcfc4ad)));
      const trim = new Geo('village', false).box(-w * 0.06, H * 0.88, 0, w * 0.9, H * 0.16, d * 0.92, ROOF_GREY).box(-w * 0.06, H * 0.42, d * 0.44, w * 0.88, 1, d * 0.1, hex(0x8a8e92));
      for (let i = 0; i < 10; i++) for (const y of [0.18, 0.6]) trim.box(-w * 0.46 + i * w * 0.09, H * y, d * 0.4 + 0.2, w * 0.03, H * 0.2, 0.6, hex(0x6f8486));
      parts.push(trim);
      break;
    }
    case 'RockCrusher': {
      // a landmark of map 06 (hand-placed): the crusher house on a concrete base, the hopper on its tipping wall at the back, a conveyor gallery out to a stone pile
      const w = g.minorRadius * 2; const d = r * 2;
      parts.push(new Geo('village', true).box(0, H * 0.06, -d * 0.2, w * 0.6, H * 0.12, d * 0.5, hex(0xa9a59c)).box(0, H * 0.4, -d * 0.1, w * 0.28, H * 0.6, d * 0.3, hex(0x9a9d9c)).box(0, H * 0.75, -d * 0.32, w * 0.36, H * 0.14, d * 0.22, hex(0xa8833c)));
      const belt = new Geo('village', false);
      for (let i = 0; i < 6; i++) belt.box(w * 0.04 * i, H * (0.55 - 0.08 * i), d * (0.08 + 0.06 * i), w * 0.06, H * 0.05, d * 0.07, hex(0x8c8a80));
      belt.frustum(w * 0.25, 0, d * 0.38, w * 0.14, 0, H * 0.26, 10, hex(0x9c9a94));
      parts.push(belt);
      break;
    }
    case 'HaulTruck': {
      // a landmark of map 06 (hand-placed): a quarry dump truck, the nose at +Z: the body and its canopy, the cab on the front deck, six big tyres
      const w = g.minorRadius * 2; const d = r * 2;
      parts.push(new Geo('village', true).box(0, H * 0.62, -d * 0.1, w * 0.92, H * 0.4, d * 0.76, hex(0xb89a4a)).box(-w * 0.2, H * 0.6, d * 0.36, w * 0.3, H * 0.24, d * 0.14, hex(0xb89a4a)));
      const tyres = new Geo('village', false);
      for (const [sx, sz] of [[-0.4, 0.3], [0.4, 0.3], [-0.4, -0.25], [0.4, -0.25]] as const) tyres.box(sx * w, H * 0.22, sz * d, w * 0.22, H * 0.44, d * 0.24, hex(0x2a2a2a));
      parts.push(tyres);
      break;
    }
    case 'SolarArray': {
      // a landmark of map 07 (hand-placed): one row section of the solar farm, chained end to end along +Z: posts, a torque tube and a tilted dark panel table
      const w = g.minorRadius * 2; const d = r * 2;
      const posts = new Geo('village', false);
      for (let i = 0; i < 6; i++) posts.box(0, H * 0.3, -d * 0.45 + (i * d * 0.9) / 5, 0.8, H * 0.6, 0.8, hex(0x9a9ea0));
      parts.push(posts);
      parts.push(new Geo('village', false).box(0, H * 0.68, 0, w, H * 0.08, d * 0.99, hex(0x1e2632)));
      break;
    }
    case 'MobileHome': {
      // a landmark of map 07 (hand-placed): a single-wide mobile home, long side with the door at +Z, a low-pitched roof
      const w = g.minorRadius * 2; const d = r * 2;
      parts.push(new Geo('village', true).box(0, H * 0.4, 0, w * 0.96, H * 0.66, d * 0.8, hex(0xd9d2bd)));
      parts.push(new Geo('village', false).gableX(0, H * 0.73, H, 0, w, d * 0.86, ROOF_GREY).box(w * 0.1, H * 0.12, d * 0.48, w * 0.14, H * 0.1, d * 0.16, WOOD));
      break;
    }
    case 'FactoryHall': {
      // a landmark (map 08, Ironvale Yards): a brick hall under a third of the height, its roof, the chimney at a back corner (-Z)
      const w = g.minorRadius * 2; const d = r * 2; const hall = H * 0.28;
      parts.push(new Geo('village', true).box(0, hall / 2, 0, w, hall, d, hex(0x7a5a46)));
      const roof = new Geo('village', false).gable(0, hall, hall + H * 0.07, 0, w * 1.02, d * 1.02, ROOF_GREY);
      roof.frustum(-w * 0.35, 0, -d * 0.4, w * 0.09, w * 0.06, H, 10, hex(0x6e4c3c));
      parts.push(roof);
      break;
    }
    case 'TurbineHall': {
      // a landmark (map 09, Coldwater Basin): a tall concrete hall, its long side the front (+Z), three penstocks along the ground at the back
      const w = g.minorRadius * 2; const d = r * 2;
      parts.push(new Geo('village', true).box(0, H * 0.4, d * 0.1, w * 0.86, H * 0.8, d * 0.5, hex(0xc4c6c2)));
      const pipes = new Geo('village', false).gable(0, H * 0.8, H, d * 0.1, w * 0.88, d * 0.52, ROOF_GREY);
      for (const sx of [-0.2, 0, 0.2]) pipes.box(sx * w, H * 0.12, -d * 0.32, w * 0.07, H * 0.16, d * 0.36, hex(0x7a8070));
      parts.push(pipes);
      break;
    }
    case 'SkiLodge': {
      // a landmark (map 10, Hollowmere): a stone and timber chalet, the glass gable end the front (+Z), a low wing at one side
      const w = g.minorRadius * 2; const d = r * 2; const eave = H * 0.45;
      parts.push(new Geo('village', true).box(w * 0.1, eave / 2, 0, w * 0.75, eave, d, hex(0x6e5a48)).box(-w * 0.36, H * 0.12, d * 0.1, w * 0.26, H * 0.24, d * 0.6, hex(0x8a8682)));
      parts.push(new Geo('village', false).gable(w * 0.1, eave, H, 0, w * 0.82, d * 1.04, ROOF_GREY).box(w * 0.1, eave * 0.75, d / 2 + 0.2, w * 0.5, eave * 0.4, 0.6, GLASS));
      break;
    }
    case 'Locomotive': case 'FreightWagon': {
      // map 08's train on the rails: a long body on two bogies; the locomotive's cab at the front (+Z), the wagon's two containers
      const w = g.minorRadius * 2; const L = r * 2; const deck = H * 0.3;
      const bogies = new Geo('vehicles', false);
      for (const sz of [-0.32, 0.32]) bogies.box(0, deck / 2, sz * L, w * 0.8, deck, L * 0.18, TYRE);
      const body = new Geo('vehicles', true);
      if (name === 'Locomotive') body.box(0, deck + (H - deck) * 0.42, -L * 0.06, w * 0.8, (H - deck) * 0.84, L * 0.82, hex(0x5c6368)).box(0, deck + (H - deck) * 0.5, L * 0.4, w, H - deck, L * 0.16, hex(0x5c6368));
      else for (const sz of [-0.25, 0.25]) body.box(0, deck + (H - deck) / 2, sz * L, w, H - deck, L * 0.48, sz < 0 ? hex(0x7a5040) : hex(0x5e6a74));
      parts.push(bogies, body);
      break;
    }
    // the second round of landmarks for maps 05 to 10 (map-props-art.md 4.7), hand-placed
    case 'Billboard': {
      // map 05: a picture panel across the frontage high on one round pole, its face (+Z) to the traffic
      const w = g.minorRadius * 2; const d = r * 2;
      parts.push(new Geo('village', false).frustum(0, 0, 0, 1.6, 1.4, H * 0.62, 8, hex(0x8c9196)).box(0, H * 0.6, 0, w, 1, d * 0.9, hex(0x7c8084)));
      parts.push(new Geo('village', false).box(0, H * 0.8, 0, w * 0.96, H * 0.36, 1.2, hex(0x9fae8a)));
      break;
    }
    case 'Conveyor': {
      // map 06: one level section of an overland belt along its depth on three A-frame trestles, a hood over half the belt
      const w = g.minorRadius * 2; const d = r * 2; const belt = H * 0.62;
      const legs = new Geo('village', false);
      for (const sz of [-0.38, 0, 0.38]) for (const sx of [-1, 1]) legs.strut([sx * w * 0.42, 0, sz * d], [sx * w * 0.2, belt, sz * d], 0.8, hex(0x7c6a5a));
      legs.box(0, belt, 0, w * 0.6, H * 0.1, d, hex(0x8c8a80)).box(0, belt + H * 0.12, -d * 0.25, w * 0.62, H * 0.2, d * 0.5, hex(0x9a9d9c));
      parts.push(legs);
      break;
    }
    case 'SiteOffice': {
      // map 06: two storeys of stacked site cabins, the doors and the stair on the long +Z side
      const w = g.minorRadius * 2; const d = r * 2;
      parts.push(new Geo('village', true).box(0, H * 0.25, 0, w * 0.92, H * 0.46, d * 0.86, hex(0xb4beb4)).box(0, H * 0.73, 0, w * 0.92, H * 0.46, d * 0.86, hex(0xb4beb4)));
      parts.push(new Geo('village', false).box(0, H * 0.5, d * 0.47, w * 0.9, 0.6, d * 0.1, hex(0x8a8e92)).strut([-w * 0.46, 0, d * 0.47], [-w * 0.3, H * 0.5, d * 0.47], 1.4, hex(0x8a8e92)));
      break;
    }
    case 'Substation': {
      // map 07: a gravel slab with two transformers, the control house at one side and a row of lattice gantries
      const w = g.minorRadius * 2; const d = r * 2;
      const kit = new Geo('village', false).box(0, H * 0.01, 0, w, H * 0.02, d, hex(0xa8a49a));
      for (const sx of [-0.25, 0.05]) kit.box(sx * w, H * 0.12, d * 0.15, w * 0.14, H * 0.24, d * 0.14, hex(0x8c9094));
      for (const sx of [-0.4, -0.1, 0.2]) kit.box(sx * w, H * 0.4, -d * 0.1, 1.2, H * 0.8, 1.2, hex(0x9a9ea0));
      kit.box(-0.1 * w, H * 0.78, -d * 0.1, w * 0.62, 1.2, 1.2, hex(0x9a9ea0));
      parts.push(kit, new Geo('village', true).box(w * 0.34, H * 0.12, d * 0.25, w * 0.24, H * 0.24, d * 0.3, hex(0xd0ccc0)));
      break;
    }
    case 'TankFarm': {
      // map 07: three squat tanks of three sizes inside a low bund wall
      const w = g.minorRadius * 2; const d = r * 2;
      parts.push(new Geo('village', false).box(0, H * 0.04, 0, w, H * 0.08, d, hex(0xaaa69c)));
      const tanks = new Geo('village', true);
      for (const [sx, sz, rr, hh] of [[-0.22, 0.05, 0.22, 0.9], [0.16, -0.15, 0.17, 0.8], [0.3, 0.22, 0.13, 0.7]] as const) tanks.frustum(sx * w, 0, sz * d, rr * w, rr * w * 0.98, H * hh, 14, hex(0xd8d2c2));
      parts.push(tanks);
      break;
    }
    case 'Smokestack': {
      // map 08: a tall round brick chimney on a square plinth
      parts.push(new Geo('village', true).box(0, H * 0.06, 0, r * 1.6, H * 0.12, r * 1.6, hex(0x7a5040)).frustum(0, H * 0.12, 0, r * 0.62, r * 0.4, H * 0.88, 12, hex(0x6e4c3c)));
      break;
    }
    case 'PowerPylon': {
      // map 09: a four-legged lattice tower tapering to a waist, three cross arms across the frontage
      const w = g.minorRadius * 2; const steel = new Geo('village', false); const c = r * 0.8;
      for (const [sx, sz] of [[1, 1], [-1, 1], [-1, -1], [1, -1]] as [number, number][]) steel.strut([sx * c, 0, sz * c], [sx * c * 0.25, H * 0.95, sz * c * 0.25], 1, hex(0x8c9196));
      for (const [y, f] of [[0.62, 1], [0.75, 0.8], [0.88, 0.6]] as const) steel.box(0, H * y, 0, w * f, 1.2, 1.4, hex(0x8c9196));
      parts.push(steel);
      break;
    }
    case 'ChairliftPylon': {
      // map 10: one round steel column, a cross arm across the frontage, the sheave trains at its ends and the cut rope running along the line (+Z)
      const w = g.minorRadius * 2; const d = r * 2;
      parts.push(new Geo('village', false).box(0, H * 0.03, 0, w * 0.3, H * 0.06, w * 0.3, hex(0xb8b6b0)).frustum(0, 0, 0, 1.3, 1.1, H * 0.9, 8, hex(0x8c9196))
        .box(0, H * 0.9, 0, w, 1.4, 1.6, hex(0x8c9196)).box(-w * 0.42, H * 0.86, 0, w * 0.16, 1, 1.4, hex(0x4a4e52)).box(w * 0.42, H * 0.86, 0, w * 0.16, 1, 1.4, hex(0x4a4e52))
        .box(-w * 0.42, H * 0.84, 0, 0.6, 0.6, d * 0.9, hex(0x4a4e52)).box(w * 0.42, H * 0.84, 0, 0.6, 0.6, d * 0.9, hex(0x4a4e52)));
      break;
    }
    case 'Snowplough': {
      // map 10: a three-axle truck, the cab and the plough blade at the +Z end, the spreader body behind
      const w = g.minorRadius * 2; const d = r * 2;
      parts.push(new Geo('village', true).box(0, H * 0.55, d * 0.22, w * 0.8, H * 0.5, d * 0.2, hex(0xa87c40)).box(0, H * 0.55, -d * 0.18, w * 0.8, H * 0.5, d * 0.5, hex(0x4a4e52)));
      const run = new Geo('village', false).box(0, H * 0.2, d * 0.45, w, H * 0.34, d * 0.06, hex(0x9a9ea0));
      for (const sz of [0.2, -0.15, -0.32]) run.box(0, H * 0.16, sz * d, w * 0.9, H * 0.32, d * 0.1, TYRE);
      parts.push(run);
      break;
    }
    case 'CivWarehouse': {
      const w = g.minorRadius * 2; const d = r * 2;
      parts.push(new Geo('village', true).box(0, H * 0.4, 0, w, H * 0.8, d, hex(0xb9bcc0)));
      parts.push(new Geo('village', false).gable(0, H * 0.8, H, 0, w * 1.04, d * 1.02, ROOF_GREY).box(0, H * 0.28, d / 2 + 0.2, w * 0.5, H * 0.5, 0.6, hex(0x4a5460)));
      break;
    }
    case 'CivBlock': {
      const w = g.minorRadius * 2; const d = r * 2;
      const wallsGeo = new Geo('village', true).box(0, H / 2, 0, w, H, d, variant === 0 ? hex(0xcdc3b2) : hex(0xb4b9c0));
      const win = new Geo('village', false);
      const rows = 6;
      for (let i = 0; i < rows; i++) for (const sx of [-0.3, 0.05, 0.3]) {
        win.box(sx * w, H * (0.12 + (0.78 * i) / rows), d / 2 + 0.2, w * 0.16, H * 0.07, 0.6, GLASS).box(sx * w, H * (0.12 + (0.78 * i) / rows), -d / 2 - 0.2, w * 0.16, H * 0.07, 0.6, GLASS);
      }
      win.box(0, H + 1.5, 0, w * 0.5, 3, d * 0.5, ROOF_GREY);
      parts.push(wallsGeo, win);
      break;
    }
    case 'CarSedan': case 'CarTruck': case 'CarWreck': {
      const w = g.minorRadius * 2; const L = r * 2;
      const wreck = name === 'CarWreck';
      const bodyH = H * (name === 'CarTruck' ? 0.5 : 0.52);
      const body = new Geo('vehicles', !wreck).box(0, H * 0.22 + bodyH / 2, 0, w, bodyH, L, wreck ? RUST : CAR_BODY);
      const cab = new Geo('vehicles', false);
      if (name === 'CarTruck') {
        body.box(0, H * 0.22 + bodyH + H * 0.2, -L * 0.2, w * 0.98, H * 0.4, L * 0.55, wreck ? RUST : CAR_BODY);
        cab.box(0, H * 0.22 + bodyH + H * 0.22, L * 0.28, w * 0.9, H * 0.38, L * 0.26, GLASS);
      } else {
        const cabH = H * (wreck ? 0.18 : 0.3);
        cab.box(0, H * 0.22 + bodyH + cabH / 2, -L * 0.04, w * 0.86, cabH, L * 0.46, wreck ? hex(0x2a2018) : GLASS);
      }
      const wheels = new Geo('vehicles', false);
      for (const sx of [-1, 1]) for (const sz of [-0.32, 0.32]) wheels.box(sx * (w / 2 - 0.2), H * 0.2, sz * L, 1.2, H * 0.4, H * 0.4, TYRE);
      parts.push(body, cab, wheels);
      break;
    }
    case 'FenceSegment': {
      const L = r * 2;
      const f = new Geo('fences', false);
      const post = variant === 0 ? hex(0x9a9a98) : WOOD;
      for (let i = 0; i <= 4; i++) f.box(0, H * 0.5, -L / 2 + (L * i) / 4, 1.4, H, 1.4, post);
      if (variant === 0) for (const y of [0.25, 0.55, 0.85]) f.box(0, H * y, 0, 0.3, 0.3, L, hex(0xb8b8b4));
      else for (const y of [0.35, 0.75]) f.box(0, H * y, 0, 0.8, H * 0.14, L, WOOD);
      parts.push(f);
      break;
    }
    case 'StreetLight': {
      // a pole, an arm over the street (+Z) and a lamp head: the lens (`lamp_light`) is emissive and always on
      const steel = hex(0x59625f);
      const pole = new Geo('fixtures', false).frustum(0, 0, 0, 1.5, 1.5, 1.4, 8, steel).frustum(0, 1.4, 0, 0.95, 0.55, H - 3.4, 8, steel);
      pole.box(0, H - 2.4, 3.6, 0.7, 0.7, 7.6, steel).box(0, H - 2.9, 7.6, 2.4, 0.9, 4.6, hex(0x6b7370));
      parts.push(pole, new Geo('fixtures', false, 'lamp').box(0, H - 3.5, 7.6, 1.9, 0.3, 3.8, [1, 1, 1]).as('lamp_light'));
      break;
    }
    case 'TrafficLight': {
      // a pole, a mast arm over the lane (+Z) and a three-lamp head hanging from it, facing the traffic that comes from +Z
      const steel = hex(0x5d6562); const housing = hex(0x2c3130);
      const pole = new Geo('fixtures', false).frustum(0, 0, 0, 1.2, 1.2, 1, 8, steel).frustum(0, 1, 0, 0.75, 0.55, H - 3.2, 8, steel);
      pole.box(0, H - 2.1, 4.4, 0.6, 0.6, 9, steel).box(0, H - 5.6, 9, 2.4, 6.8, 2.2, housing);
      for (const dy of [2.2, 0, -2.2]) pole.box(0, H - 5.6 + dy + 1, 10.2, 1.9, 0.22, 1.1, housing);
      parts.push(pole);
      const lamp = (role: 'lamp_red' | 'lamp_amber' | 'lamp_green', dy: number): Geo => new Geo('fixtures', false, 'lamp').box(0, H - 5.6 + dy, 10.2, 1.6, 1.6, 0.4, [1, 1, 1]).as(role);
      parts.push(lamp('lamp_red', 2.2), lamp('lamp_amber', 0), lamp('lamp_green', -2.2));
      break;
    }
    case 'WindTurbine': {
      // a tapered white tower, a nacelle, and a three-blade rotor (`rotor`) whose axis is +Z through the hub
      const white = hex(0xd8dbda);
      const hubY = H * 0.78; const hubZ = 6;
      const tower = new Geo('fixtures', false).frustum(0, 0, 0, 3.4, 1.9, hubY - 1.6, 16, white);
      tower.box(0, hubY, -0.4, 3.6, 3.6, 9.4, hex(0xe2e4e3)).frustum(0, 0, 0, 4.2, 3.4, 1.4, 16, hex(0x9a9e9c));
      parts.push(tower);
      const rotor = new Geo('fixtures', false).as('rotor', [0, hubY, hubZ]);
      rotor.blob(0, hubY, hubZ + 0.4, 2, 2, 2.5, hex(0xe6e8e7), seed, 0);
      for (let b = 0; b < 3; b++) {
        const th = (b * Math.PI * 2) / 3;
        const dx = Math.sin(th); const dy = Math.cos(th); const ex = Math.cos(th); const ey = -Math.sin(th);
        const at = (r: number, side: number, z: number): [number, number, number] => [dx * r + ex * side, hubY + dy * r + ey * side, hubZ + z];
        // root chord 3.2 with the blade's thick edge to the front, tip chord 0.7
        rotor.solid([at(1.6, 1.5, -0.5), at(40, 0.45, -0.1), at(40, -0.25, -0.1), at(1.6, -1.7, -0.5), at(1.6, 1.5, 0.6), at(40, 0.45, 0.15), at(40, -0.25, 0.15), at(1.6, -1.7, 0.6)], white);
      }
      parts.push(rotor);
      break;
    }
    case 'FarmWindmill': {
      // an American farm windmill: a four-legged lattice tower, a gear head with a tail vane, and a multi-blade wheel (`rotor`)
      const zinc = hex(0x8b9193); const paint = hex(0x8a4a3c);
      const towerH = H * 0.74; const baseW = 5.2; const topW = 1.9;
      const half = (y: number): number => baseW + (topW - baseW) * (y / towerH);
      const lat = new Geo('fixtures', false);
      const corners: [number, number][] = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
      for (const [sx, sz] of corners) lat.strut([sx * baseW, 0, sz * baseW], [sx * topW, towerH, sz * topW], 0.6, zinc);
      const levels = [0, 0.3, 0.58, 0.82, 1];
      levels.forEach((l, li) => {
        const y = l * towerH; const h = half(y);
        if (li > 0) corners.forEach(([sx, sz], k) => { const [nx, nz] = corners[(k + 1) % 4] as [number, number]; lat.strut([sx * h, y, sz * h], [nx * h, y, nz * h], 0.4, zinc); });
        if (li < levels.length - 1) {
          const y2 = (levels[li + 1] as number) * towerH; const h2 = half(y2);
          corners.forEach(([sx, sz], k) => { const [nx, nz] = corners[(k + 1) % 4] as [number, number]; lat.strut([sx * h, y, sz * h], [nx * h2, y2, nz * h2], 0.3, zinc); });
        }
      });
      lat.box(0, towerH + 0.4, 0, topW * 2 + 1.2, 0.8, topW * 2 + 1.2, hex(0x6d7274));
      parts.push(lat);
      const hubY = towerH + 3.4; const hubZ = 3.6; const R = 11.6;
      const head = new Geo('fixtures', false).box(0, towerH + 2.2, 0.4, 2, 2.6, 4.4, hex(0x4f5659)).strut([0, hubY - 1.2, -1.5], [0, hubY - 1.2, -12], 0.5, zinc).box(0, hubY - 0.6, -10.8, 0.35, 5.2, 6.8, paint);
      parts.push(head);
      const wheel = new Geo('fixtures', false).as('rotor', [0, hubY, hubZ]);
      const slats = 20;
      for (let b = 0; b < slats; b++) {
        const th = (b / slats) * Math.PI * 2;
        const dx = Math.sin(th); const dy = Math.cos(th); const ex = Math.cos(th); const ey = -Math.sin(th);
        const at = (r: number, side: number, z: number): [number, number, number] => [dx * r + ex * side, hubY + dy * r + ey * side, hubZ + z];
        wheel.solid([at(3.6, 0.7, -0.45), at(R, 1.1, -0.45), at(R, -1.1, 0.45), at(3.6, -0.7, 0.45), at(3.6, 0.7, -0.3), at(R, 1.1, -0.3), at(R, -1.1, 0.6), at(3.6, -0.7, 0.6)], hex(0x9aa09f));
        const th2 = ((b + 1) / slats) * Math.PI * 2;
        wheel.strut(at(R, 0, 0), [Math.sin(th2) * R, hubY + Math.cos(th2) * R, hubZ], 0.35, zinc);
        if (b % 4 === 0) wheel.strut([0, hubY, hubZ], at(R, 0, 0), 0.4, zinc);
      }
      wheel.blob(0, hubY, hubZ, 1.5, 1.5, 1.7, hex(0x4f5659), seed, 0);
      parts.push(wheel);
      break;
    }
    // the clutter kit (map-props-art.md 7): plain shapes in the colours of the art, never drawn when the release has the art
    case 'Barrel': {
      const barrel = new Geo('clutter', false).frustum(0, 0, 0, r, r, H, 8, hex(0x5a4a42));
      barrel.frustum(0, H * 0.42, 0, r * 1.04, r * 1.04, H * 0.1, 8, hex(0x3e3732));
      parts.push(barrel);
      break;
    }
    case 'Crate': parts.push(new Geo('clutter', false).box(0, H / 2, 0, g.minorRadius * 2, H, r * 2, hex(0x8a6d4a))); break;
    case 'Pallet': {
      const w = g.minorRadius * 2; const d = r * 2;
      parts.push(new Geo('works', false).box(0, H * 0.8, 0, w, H * 0.3, d, hex(0xb59a72)).box(0, H * 0.35, 0, w * 0.9, H * 0.5, d * 0.85, hex(0x8a7352)));
      break;
    }
    case 'Bench': {
      const w = g.minorRadius * 2; const d = r * 2;
      parts.push(new Geo('clutter', false).box(0, H * 0.45, 0, w, H * 0.1, d * 0.8, hex(0x8a5a3c)).box(0, H * 0.72, -d * 0.4, w, H * 0.4, d * 0.12, hex(0x8a5a3c)).box(-w * 0.4, H * 0.2, 0, w * 0.08, H * 0.4, d * 0.8, hex(0x3a3c3e)).box(w * 0.4, H * 0.2, 0, w * 0.08, H * 0.4, d * 0.8, hex(0x3a3c3e)));
      break;
    }
    case 'PicnicTable': {
      const w = g.minorRadius * 2; const d = r * 2;
      parts.push(new Geo('clutter', false).box(0, H * 0.8, 0, w * 0.55, H * 0.12, d, hex(0x7a5c3c)).box(-w * 0.38, H * 0.45, 0, w * 0.16, H * 0.1, d, hex(0x7a5c3c)).box(w * 0.38, H * 0.45, 0, w * 0.16, H * 0.1, d, hex(0x7a5c3c)));
      break;
    }
    case 'Planter': {
      const w = g.minorRadius * 2; const d = r * 2;
      parts.push(new Geo('clutter', false).box(0, H * 0.4, 0, w, H * 0.8, d, hex(0x7a6448)), new Geo('clutter', false).box(0, H * 0.82, 0, w * 0.9, H * 0.14, d * 0.9, hex(0x3d4a2c)));
      break;
    }
    case 'TrashBin': parts.push(new Geo('clutter', false).frustum(0, 0, 0, r, r * 0.9, H, 8, hex(0x6b6e6e))); break;
    case 'TrashBags': parts.push(new Geo('clutter', false).blob(0, H * 0.45, 0, r, H * 0.5, r, hex(0x1e2022), `${seed}`, 0.12)); break;
    case 'Tyre': parts.push(new Geo('clutter', false).frustum(0, 0, 0, r, r * 0.95, H, 10, hex(0x1c1c1e))); break;
    case 'PropaneTank': parts.push(new Geo('clutter', false).frustum(0, 0, 0, r, r, H * 0.85, 8, hex(0x8a4a3e)).frustum(0, H * 0.85, 0, r * 0.4, r * 0.3, H * 0.15, 6, hex(0x5a5e60))); break;
    case 'UtilityBox': parts.push(new Geo('clutter', false).box(0, H / 2, 0, g.minorRadius * 2, H, r * 2, hex(0x8a9498))); break;
    case 'Mailbox': {
      parts.push(new Geo('works', false).box(0, H * 0.4, 0, 0.5, H * 0.8, 0.5, hex(0x8a7352)).box(0, H * 0.88, 0, g.minorRadius * 1.6, H * 0.22, r * 1.9, hex(0x30415c)));
      break;
    }
    case 'Hydrant': parts.push(new Geo('clutter', false).frustum(0, 0, 0, r * 0.7, r * 0.6, H * 0.8, 8, hex(0x8a4a3e)).frustum(0, H * 0.8, 0, r * 0.6, 0, H * 0.2, 8, hex(0x8a4a3e))); break;
    case 'RubbleHeap': {
      const heap = new Geo('works', false);
      heap.blob(0, H * 0.34, 0, r * 0.8, H * 0.3, r * 0.8, hex(0x7a756c), seed, 0.35).blob(r * 0.3, H * 0.22, r * 0.2, r * 0.45, H * 0.22, r * 0.4, hex(0x6a625a), `${seed}b`, 0.35);
      parts.push(heap);
      break;
    }
    case 'UtilityPole': {
      const pole = new Geo('clutter', false).frustum(0, 0, 0, 1, 0.7, H, 6, hex(0x5a4a3a));
      pole.box(0, H * 0.93, 0, 8, 0.7, 0.7, hex(0x5a4a3a)).box(0, H * 0.68, 0, 2.4, 3, 2.4, hex(0x555a5c));
      parts.push(pole);
      break;
    }
    case 'StoneWall': parts.push(new Geo('works', false).box(0, H / 2, 0, g.minorRadius * 2, H, r * 2, hex(0x8a8680))); break;
    case 'Hedge': parts.push(new Geo('works', false).box(0, H / 2, 0, g.minorRadius * 2, H, r * 2, hex(0x3e5a2c))); break;
    case 'Sandbags': parts.push(new Geo('works', false).box(0, H / 2, 0, g.minorRadius * 2, H, r * 2, hex(0x8f8668))); break;
    case 'ConcreteBarrier': parts.push(new Geo('works', false).box(0, H / 2, 0, g.minorRadius * 2, H, r * 2, hex(0x9a9a96))); break;
    case 'PicketFence': {
      const L = r * 2;
      const f = new Geo('works', false);
      for (let i = 0; i <= 4; i++) f.box(0, H * 0.5, -L / 2 + (L * i) / 4, 1, H, 1, hex(0xd8d6cc));
      for (const y of [0.3, 0.65]) f.box(0.6, H * y, 0, 0.5, 0.6, L, hex(0xcfcdc2));
      f.box(1, H * 0.45, 0, 0.4, H * 0.8, L, hex(0xdcdad0));
      parts.push(f);
      break;
    }
    default: throw new Error(`no stand-in shape for ${template}`);
  }
  void last;
  return parts.map((p) => p.part());
}

/** The destroyed look of a template that can be destroyed: rubble for a building, a burnt shell for a car. null: nothing to swap (the instance is hidden). */
export function buildWreckParts(template: string): PropPart[] | null {
  const e = PROP_ENTRIES[template];
  if (e === undefined || e.hp <= 0) return null;
  const g = e.geometry;
  const w = g.minorRadius * 2; const d = g.majorRadius * 2;
  if (e.class === 'car') return [new Geo('vehicles', false).box(0, g.height * 0.2, 0, w, g.height * 0.4, d, RUST).box(0, g.height * 0.4, 0, w * 0.7, g.height * 0.14, d * 0.4, hex(0x2a2018)).part()];
  const rubble = new Geo('village', false);
  rubble.blob(0, g.height * 0.1, 0, w * 0.55, g.height * 0.14, d * 0.55, hex(0x6a625a), `${template}wreck`, 0.3);
  rubble.box(w * 0.2, g.height * 0.12, d * 0.1, w * 0.3, g.height * 0.2, d * 0.25, hex(0x4a3c34));
  return [rubble.part()];
}

/** A leaf-card texture: soft round leaf clusters on a transparent ground, as RGBA bytes (`size` square). The alpha channel is what the depth and shadow passes test. */
export function leafCardPixels(size: number): Uint8Array {
  const out = new Uint8Array(size * size * 4);
  const blobs: [number, number, number][] = [];
  for (let i = 0; i < 28; i++) blobs.push([hash01('leaf', i * 3) * size, hash01('leaf', i * 3 + 1) * size * 0.9 + size * 0.05, size * (0.07 + 0.08 * hash01('leaf', i * 3 + 2))]);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let a = 0;
    for (const [bx, by, br] of blobs) if ((x - bx) * (x - bx) + (y - by) * (y - by) < br * br) { a = 255; break; }
    // a ragged fringe: the card's own edge is dissolved so it never reads as a rectangle
    const edge = Math.min(x, size - 1 - x, y, size - 1 - y) / (size * 0.12);
    if (edge < 1 && hash01('fringe', x * 977 + y) > edge) a = 0;
    const shade = 150 + Math.round(70 * hash01('shade', Math.floor(x / 5) * 131 + Math.floor(y / 5)));
    const k = (y * size + x) * 4;
    out[k] = shade; out[k + 1] = Math.min(255, shade + 20); out[k + 2] = shade - 40; out[k + 3] = a;
  }
  return out;
}

/** Footprint radius a prop is placed with by the generator (the larger half extent), for the tests that tie the stand-ins to the rules. */
export const footprintRadiusOf = (id: string): number => {
  const e = PROP_ENTRIES[id];
  return e === undefined ? 0 : Math.max(e.geometry.majorRadius, e.geometry.minorRadius);
};

export const COLOURS = { LEAF, PINE, BUSH, STONE, WALL, ROOF, GLASS, TYRE, CAR_BODY, BARK, WOOD } as const;
