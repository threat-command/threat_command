// The cross-engine proof for deterministic maths (docs/decisions.md "Deterministic maths across engines").
// One input set, computed through `dmath` (and through the engine's own `Math.*` for comparison), in any JavaScript engine. The same file runs in Node (`tools/detmath/detmath.ts`) and
// in a browser page (`apps/game/qa/detmath.html`); the outputs are compared bit for bit. Everything here uses only integer ops, + - * / and exact powers of two to MAKE inputs, so the inputs
// are the same bits in every engine; only the function under test can differ.
import { dmath } from '@threat-command/sim';

type F1 = (x: number) => number;
type F2 = (y: number, x: number) => number;

export interface Fn {
  name: string;
  arity: 1 | 2;
  /** The deterministic version, when the sim has one. */
  det: F1 | F2 | null;
  native: F1 | F2;
  /** The `i`th input (edge cases first, then random over the function's useful range). */
  input(i: number, r: Rng): [number, number];
}

/** xorshift128+ style generator on 32-bit integers; `next()` is a double in [0, 1) with 53 random bits (exact). */
export class Rng {
  private a: number; private b: number; private c: number; private d: number;
  constructor(seed: number) { this.a = seed | 0; this.b = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) | 0; this.c = Math.imul(seed ^ 0xc2b2ae35, 0x27d4eb2f) | 0; this.d = 0x165667b1; for (let i = 0; i < 20; i++) this.u32(); }
  u32(): number {
    let t = this.d; const s = this.a;
    this.d = this.c; this.c = this.b; this.b = s;
    t ^= t << 11; t ^= t >>> 8;
    this.a = (t ^ s ^ (s >>> 19)) | 0;
    return this.a >>> 0;
  }
  next(): number { return ((this.u32() >>> 5) * 67108864 + (this.u32() >>> 6)) / 9007199254740992; }
  int(n: number): number { return this.u32() % n; }
}

const POW2: number[] = [];
{ let p = 1; for (let k = 0; k <= 1100; k++) { POW2.push(p); p *= 2; } }
/** 2^k exactly, |k| <= 1000. */
export const pow2 = (k: number): number => (k >= 0 ? (POW2[k] as number) : 1 / (POW2[-k] as number));

const sgn = (r: Rng): number => (r.u32() & 1 ? -1 : 1);
/** Signed magnitude spread over 2^lo .. 2^hi (built from a mantissa in [1, 2) and an integer power of two, so no `exp`/`log` is needed to make it). */
const spread = (r: Rng, lo: number, hi: number): number => (1 + r.next()) * pow2(lo + r.int(hi - lo + 1)) * sgn(r);
const pos = (r: Rng, lo: number, hi: number): number => Math.abs(spread(r, lo, hi));
const uni = (r: Rng, a: number, b: number): number => a + (b - a) * r.next();

const PI = 3.141592653589793;
const EDGE_ARGS = [0, -0, 1, -1, 0.5, -0.5, 2, -2, PI, -PI, PI / 2, -PI / 2, PI / 4, 3 * PI / 2, 2 * PI, -2 * PI, 1e-300, -1e-300, 5e-324, 1e-8, 1e6, -1e6, 1e7, 1e300, -1e300, Number.MAX_VALUE, Infinity, -Infinity, NaN, 10, 100, 700, -700, 710, -745, 0.9999999999999999, 1.0000000000000002];

function fn(name: string, arity: 1 | 2, det: F1 | F2 | null, native: F1 | F2, gen: (i: number, r: Rng) => [number, number]): Fn {
  return {
    name, arity, det, native,
    input(i, r) {
      if (arity === 1) { const e = EDGE_ARGS[i]; if (e !== undefined) return [e, 0]; }
      else {
        const n = EDGE_ARGS.length;
        if (i < n * 8) return [EDGE_ARGS[Math.floor(i / 8) % n] as number, EDGE_ARGS[(i * 5 + (i >> 3)) % n] as number];
      }
      return gen(i, r);
    },
  };
}

const trig = (i: number, r: Rng): [number, number] => {
  switch (i & 3) {
    case 0: return [uni(r, -PI, PI), 0];
    case 1: return [uni(r, -100, 100), 0];
    case 2: return [uni(r, -1e6, 1e6), 0];
    default: return [spread(r, -26, 20), 0];
  }
};

/** Every function worth comparing. `det` is set for what `dmath` provides; the rest are listed to show which native functions differ between engines (no sim code may call them). */
export const FUNCTIONS: Fn[] = [
  fn('sin', 1, dmath.sin, (x) => Math.sin(x), trig),
  fn('cos', 1, dmath.cos, (x) => Math.cos(x), trig),
  fn('tan', 1, dmath.tan, (x) => Math.tan(x), trig),
  fn('atan', 1, dmath.atan, (x) => Math.atan(x), (_i, r) => [spread(r, -26, 26), 0]),
  fn('atan2', 2, dmath.atan2, (y, x) => Math.atan2(y, x), (i, r) => (i & 1 ? [spread(r, -20, 20), spread(r, -20, 20)] : [uni(r, -1, 1), uni(r, -1, 1)])),
  fn('asin', 1, dmath.asin, (x) => Math.asin(x), (i, r) => [i & 1 ? uni(r, -1, 1) : sgn(r) * (1 - r.next() * 1e-6), 0]),
  fn('acos', 1, dmath.acos, (x) => Math.acos(x), (i, r) => [i & 1 ? uni(r, -1, 1) : sgn(r) * (1 - r.next() * 1e-6), 0]),
  fn('exp', 1, dmath.exp, (x) => Math.exp(x), (i, r) => [i & 1 ? uni(r, -700, 700) : uni(r, -20, 20), 0]),
  fn('log', 1, dmath.log, (x) => Math.log(x), (i, r) => [i & 1 ? pos(r, -1000, 1000) : uni(r, 0.5, 2), 0]),
  fn('pow', 2, dmath.pow, (x, y) => Math.pow(x, y), (i, r) => (i & 1 ? [pos(r, -10, 10), uni(r, -8, 8)] : [spread(r, -3, 6), r.int(41) - 20])),
  fn('hypot', 2, dmath.hypot, (x, y) => Math.hypot(x, y), (_i, r) => [spread(r, -30, 30), spread(r, -30, 30)]),
  // no deterministic version: the engines' own, compared across engines only to show they differ
  fn('cbrt', 1, null, (x) => Math.cbrt(x), (_i, r) => [spread(r, -30, 30), 0]),
  fn('log2', 1, null, (x) => Math.log2(x), (_i, r) => [pos(r, -1000, 1000), 0]),
  fn('log10', 1, null, (x) => Math.log10(x), (_i, r) => [pos(r, -1000, 1000), 0]),
  fn('log1p', 1, null, (x) => Math.log1p(x), (_i, r) => [uni(r, -0.99, 100), 0]),
  fn('expm1', 1, null, (x) => Math.expm1(x), (_i, r) => [uni(r, -20, 20), 0]),
  fn('sinh', 1, null, (x) => Math.sinh(x), (_i, r) => [uni(r, -20, 20), 0]),
  fn('cosh', 1, null, (x) => Math.cosh(x), (_i, r) => [uni(r, -20, 20), 0]),
  fn('tanh', 1, null, (x) => Math.tanh(x), (_i, r) => [uni(r, -20, 20), 0]),
  fn('asinh', 1, null, (x) => Math.asinh(x), (_i, r) => [spread(r, -20, 20), 0]),
  fn('acosh', 1, null, (x) => Math.acosh(x), (_i, r) => [1 + pos(r, -20, 20), 0]),
  fn('atanh', 1, null, (x) => Math.atanh(x), (_i, r) => [uni(r, -0.999999, 0.999999), 0]),
];

export interface Computed {
  n: number;
  seed: number;
  names: string[];
  /** Per function, `n` results of the engine's own `Math.*`. */
  native: Float64Array[];
  /** Per function, `n` results of `dmath` (an empty array when it has none). */
  det: Float64Array[];
}

export function compute(n: number, seed = 20261026): Computed {
  const names: string[] = []; const native: Float64Array[] = []; const det: Float64Array[] = [];
  for (const f of FUNCTIONS) {
    const rng = new Rng(seed ^ (names.length * 0x9e3779b1));
    const nat = new Float64Array(n); const dt = new Float64Array(f.det === null ? 0 : n);
    for (let i = 0; i < n; i++) {
      const [a, b] = f.input(i, rng);
      nat[i] = f.arity === 1 ? (f.native as F1)(a) : (f.native as F2)(a, b);
      if (f.det !== null) dt[i] = f.arity === 1 ? (f.det as F1)(a) : (f.det as F2)(a, b);
    }
    names.push(f.name); native.push(nat); det.push(dt);
  }
  return { n, seed, names, native, det };
}

/** The bytes the Node side writes and the browser side reads: for each function, the native results then the deterministic ones. */
export function toBytes(c: Computed): Uint8Array {
  let total = 0;
  for (let k = 0; k < c.names.length; k++) total += (c.native[k] as Float64Array).length + (c.det[k] as Float64Array).length;
  const out = new Float64Array(total); let at = 0;
  for (let k = 0; k < c.names.length; k++) { out.set(c.native[k] as Float64Array, at); at += c.n; out.set(c.det[k] as Float64Array, at); at += (c.det[k] as Float64Array).length; }
  return new Uint8Array(out.buffer);
}

export function fromBytes(bytes: Uint8Array, n: number, seed: number): Computed {
  const all = new Float64Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const names: string[] = []; const native: Float64Array[] = []; const det: Float64Array[] = []; let at = 0;
  for (const f of FUNCTIONS) {
    native.push(all.slice(at, at + n)); at += n;
    const m = f.det === null ? 0 : n;
    det.push(all.slice(at, at + m)); at += m;
    names.push(f.name);
  }
  return { n, seed, names, native, det };
}

const bits = new DataView(new ArrayBuffer(8));
/** Same IEEE bits (every NaN counts as one value). */
export function sameBits(a: number, b: number): boolean {
  if (a !== a) return b !== b;
  bits.setFloat64(0, a); const ah = bits.getUint32(0), al = bits.getUint32(4);
  bits.setFloat64(0, b);
  return ah === bits.getUint32(0) && al === bits.getUint32(4);
}

export interface FnReport { name: string; n: number; nativeDiffer: number; nativeFirst: string | null; detDiffer: number | null; detFirst: string | null }

/** `mine` (this engine) against `ref` (the other engine): how many results differ bit for bit, for `Math.*` and for `dmath`. */
export function compare(mine: Computed, ref: Computed): FnReport[] {
  const out: FnReport[] = [];
  const show = (x: number): string => `${x} [${(bits.setFloat64(0, x), bits.getUint32(0).toString(16).padStart(8, '0') + bits.getUint32(4).toString(16).padStart(8, '0'))}]`;
  for (let k = 0; k < mine.names.length; k++) {
    const f = FUNCTIONS[k] as Fn;
    const rng = new Rng(mine.seed ^ (k * 0x9e3779b1));
    const a = mine.native[k] as Float64Array, b = ref.native[k] as Float64Array;
    const da = mine.det[k] as Float64Array, db = ref.det[k] as Float64Array;
    let nd = 0, dd = 0; let nf: string | null = null, df: string | null = null;
    for (let i = 0; i < mine.n; i++) {
      const [x, y] = f.input(i, rng);
      if (!sameBits(a[i] as number, b[i] as number)) { nd++; nf ??= `${f.name}(${f.arity === 2 ? `${x}, ${y}` : x}): ${show(a[i] as number)} here, ${show(b[i] as number)} there`; }
      if (da.length > 0 && !sameBits(da[i] as number, db[i] as number)) { dd++; df ??= `${f.name}(${f.arity === 2 ? `${x}, ${y}` : x}): ${show(da[i] as number)} here, ${show(db[i] as number)} there`; }
    }
    out.push({ name: f.name, n: mine.n, nativeDiffer: nd, nativeFirst: nf, detDiffer: f.det === null ? null : dd, detFirst: df });
  }
  return out;
}

/** A 32-bit FNV-1a over the bits of an array (a compact fingerprint for the committed golden test). */
export function fingerprint(a: Float64Array): string {
  let h = 0x811c9dc5;
  const v = new DataView(new ArrayBuffer(8));
  for (let i = 0; i < a.length; i++) {
    const x = a[i] as number;
    v.setFloat64(0, x !== x ? NaN : x);
    for (let j = 0; j < 8; j++) { h ^= v.getUint8(j); h = Math.imul(h, 0x01000193); }
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}
