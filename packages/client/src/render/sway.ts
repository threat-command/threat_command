// Owner: WP-B (Models in motion, shadows, special draws and road junctions). Tree sway: the breeze of `W3DTreeBuffer::updateSway` and `drawTrees` (W3DTreeBuffer.cpp:357-383, :1545-1580). The
// breeze is a table of 100 offsets, a cosine swing of `intensity` around a `lean`, along the wind direction; each of ten sway types steps through it at a slightly different speed and
// strength (`randomness`); every tree has one type. EA's vertex shader moves a vertex by the type's offset times its height above the tree's base. A tree here is a thin instance, so the
// same displacement is a shear folded into its matrix: `x += fx * h`, `y += fy * h`, `z *= 1 + fz`, with h the height above the placement point (the matrix's z axis).
import { seededRandom } from './debris';

export const NUM_SWAY_ENTRIES = 100;
export const MAX_SWAY_TYPES = 10;

export interface Breeze {
  /** Wind direction, radians (0 = +x as EA's comment says; the vector is `(sin, cos)` like the script engine's). */
  direction: number;
  /** How far to sway back and forth, radians. */
  intensity: number;
  /** How far to lean with the wind, radians. */
  lean: number;
  /** 0 = every type alike, 1 = up to 50 percent apart. */
  randomness: number;
  /** Logic frames for one sway forward and back. */
  periodFrames: number;
}

/** `ScriptEngine::init`: the breeze when no script changes it. */
export const DEFAULT_BREEZE: Breeze = { direction: Math.PI / 3, intensity: (0.07 * Math.PI) / 4, lean: (0.07 * Math.PI) / 4, randomness: 0.2, periodFrames: 30 * 5 };

export type Vec3 = [number, number, number];

/** `m_swayOffsets`: for entry i, `angle = lean + intensity * cos(i * 2 PI / 101)`, offset `(dx sin a, dy sin a, cos a - 1)`. */
export function swayTable(b: Breeze): Vec3[] {
  const dx = Math.sin(b.direction);
  const dy = Math.cos(b.direction);
  const out: Vec3[] = [];
  for (let i = 0; i < NUM_SWAY_ENTRIES; i++) {
    const factor = Math.cos((i * 2 * Math.PI) / (NUM_SWAY_ENTRIES + 1));
    const angle = b.lean + b.intensity * factor;
    out.push([dx * Math.sin(angle), dy * Math.sin(angle), Math.cos(angle) - 1]);
  }
  return out;
}

/** The ten sway types of a breeze: each steps through the table at its own speed and strength. */
export class Sway {
  private readonly table: Vec3[];
  private readonly step: number[] = [];
  private readonly factor: number[] = [];
  private readonly offset: number[] = [];

  constructor(readonly breeze: Breeze, seed = 1) {
    this.table = swayTable(breeze);
    const rnd = seededRandom(seed);
    const delta = breeze.randomness * 0.5;
    for (let i = 0; i < MAX_SWAY_TYPES; i++) {
      this.step.push(Math.max(0, (NUM_SWAY_ENTRIES / Math.max(1, breeze.periodFrames)) * (1 - delta + 2 * delta * rnd())));
      this.offset.push(0);
      this.factor.push(1 - delta + 2 * delta * rnd());
    }
  }

  /** Advance by `frames` logic frames (whole or fractional: the offset is continuous). */
  advance(frames: number): void {
    for (let i = 0; i < MAX_SWAY_TYPES; i++) {
      let o = (this.offset[i] as number) + (this.step[i] as number) * frames;
      while (o > NUM_SWAY_ENTRIES - 1) o -= NUM_SWAY_ENTRIES - 1;
      this.offset[i] = o;
    }
  }

  /** The offset of a sway type now: the table interpolated at the type's position, times the type's strength. */
  factorOf(type: number): Vec3 {
    const t = ((type % MAX_SWAY_TYPES) + MAX_SWAY_TYPES) % MAX_SWAY_TYPES;
    const o = this.offset[t] as number;
    const lo = Math.floor(o);
    if (lo < 0 || lo + 1 >= NUM_SWAY_ENTRIES) return [0, 0, 0];
    const f2 = o - lo;
    const a = this.table[lo] as Vec3;
    const b = this.table[lo + 1] as Vec3;
    const k = this.factor[t] as number;
    return [(a[0] * (1 - f2) + b[0] * f2) * k, (a[1] * (1 - f2) + b[1] * f2) * k, (a[2] * (1 - f2) + b[2] * f2) * k];
  }
}

/**
 * The matrix of a swaying instance: `base` is the 16 floats of the placement (Babylon's row-vector layout, translation in the last row); the shear makes a point at height h above the
 * placement move by `(fx h, fy h, fz h)`. Writes the 16 floats to `out` at `at`. The translation row is unchanged: the foot stays put.
 */
export function swayMatrix(base: ArrayLike<number>, from: number, f: Vec3, out: Float32Array, at: number): void {
  for (let i = 0; i < 3; i++) {
    const m0 = base[from + 4 * i] as number;
    const m1 = base[from + 4 * i + 1] as number;
    const m2 = base[from + 4 * i + 2] as number;
    out[at + 4 * i] = m0 + f[0] * m2;
    out[at + 4 * i + 1] = m1 + f[1] * m2;
    out[at + 4 * i + 2] = m2 * (1 + f[2]);
    out[at + 4 * i + 3] = base[from + 4 * i + 3] as number;
  }
  out[at + 12] = base[from + 12] as number;
  out[at + 13] = base[from + 13] as number;
  out[at + 14] = base[from + 14] as number;
  out[at + 15] = base[from + 15] as number;
}

/** A set of tree instances the object layer registered: the matrices it draws from (live: a hidden tree is zeroed in it) and the callback that uploads them. */
export interface TreeSet { matrices: Float32Array; refresh(): void }

/** The trees of the map being shown. The object layer registers its tree sets here; `step` moves them (the look pass calls it once a frame). */
export class TreeSway {
  private readonly sets: { set: TreeSet; base: Float32Array; types: Uint8Array }[] = [];
  private sway = new Sway(DEFAULT_BREEZE);
  private restored = true;

  add(set: TreeSet): void {
    const n = set.matrices.length / 16;
    const rnd = seededRandom(0x5eed + this.sets.length * 7919 + n);
    const types = new Uint8Array(n);
    for (let i = 0; i < n; i++) types[i] = Math.floor(rnd() * MAX_SWAY_TYPES);
    this.sets.push({ set, base: new Float32Array(set.matrices), types });
    this.restored = false;
  }

  clear(): void { this.sets.length = 0; }
  get count(): number { return this.sets.reduce((n, s) => n + s.types.length, 0); }

  setBreeze(b: Breeze): void { this.sway = new Sway(b); }

  /**
   * One render frame: with `on` the trees sway by `frames` logic frames more; off, they are put back upright once. Hidden instances (a zero matrix, cleared for construction)
   * stay hidden.
   */
  step(on: boolean, frames: number): void {
    if (!on) {
      if (!this.restored) { this.write(null); this.restored = true; }
      return;
    }
    this.sway.advance(frames);
    this.write(this.sway);
    this.restored = false;
  }

  private write(sway: Sway | null): void {
    const factors: Vec3[] = [];
    if (sway !== null) for (let t = 0; t < MAX_SWAY_TYPES; t++) factors.push(sway.factorOf(t));
    for (const { set, base, types } of this.sets) {
      const m = set.matrices;
      for (let i = 0; i < types.length; i++) {
        if (m[i * 16 + 15] === 0) continue; // hidden (cleared for construction): stays hidden
        if (sway === null) m.set(base.subarray(i * 16, i * 16 + 16), i * 16);
        else swayMatrix(base, i * 16, factors[types[i] as number] as Vec3, m, i * 16);
      }
      set.refresh();
    }
  }
}

/** The look pass's trees. */
export const treeSway = new TreeSway();
