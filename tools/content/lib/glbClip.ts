// What a 2050 soldier's firing clip does, read from the shipped animation .glb (`npm run content -- muzzles`, 2050 look pass 2026-10-25: "they partially bend in half and then a bullet comes
// out of their foot"). Two answers come out of it:
//   * `fireWindow`: the span of the clip in which the soldier holds his aim. The `shoot` clip is nine seconds of standing, dropping to a knee, aiming and swaying; the firing condition lasts
//     one tick per shot, so the game played its first frames again and again (the drop, a body folded forward) and went back to idle in between. The window is the settled part, chosen so
//     that looping it shows no jump.
//   * `posedWorld`: every node's world matrix with the clip's tracks laid over the model's own nodes (the game's retargeting is by node name, all tracks), so the weapon's muzzle can be
//     picked in the aim pose, not in the T-pose the weapon mesh was modelled in.
// Pure maths over plain arrays; reading a .glb is `readClips`.
import { COMPONENT, glbBin, glbJson, viewBytes } from './glbBounds';
import type { Mat, MeshoptDecoderLike } from './glbBounds';
import { invertAffine, transform } from './glbMuzzle';
import type { Scan, V3 } from './glbMuzzle';

export type ClipPath = 'translation' | 'rotation' | 'scale';
export interface ClipChannel { node: string; path: ClipPath; times: number[]; values: number[][] }
export interface Clip { name: string; duration: number; channels: ClipChannel[] }

interface AnimJson {
  nodes?: { name?: string }[];
  accessors?: { bufferView?: number; byteOffset?: number; count: number; componentType: number; type: string; normalized?: boolean }[];
  animations?: { name?: string; samplers: { input: number; output: number }[]; channels: { sampler: number; target: { node?: number; path: string } }[] }[];
}
const WIDTH: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

/** Every clip of an animation .glb, tracks keyed by node name. */
export function readClips(bytes: Uint8Array, meshopt?: MeshoptDecoderLike): Clip[] {
  const g = glbJson(bytes);
  const j = g as unknown as AnimJson;
  const bin = glbBin(bytes);
  const read = (i: number): number[][] => {
    const a = j.accessors![i]!;
    const c = COMPONENT[a.componentType]!;
    const w = WIDTH[a.type]!;
    const raw = viewBytes(g, bin, a.bufferView!, meshopt);
    const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    const stride = (g.bufferViews![a.bufferView!] as { byteStride?: number }).byteStride ?? c.bytes * w;
    const k = a.normalized === true ? 1 / c.norm : 1;
    const rows: number[][] = [];
    for (let n = 0; n < a.count; n++) {
      const row: number[] = [];
      for (let q = 0; q < w; q++) row.push(Math.max(-1, c.read(dv, (a.byteOffset ?? 0) + n * stride + q * c.bytes) * k));
      rows.push(row);
    }
    return rows;
  };
  const out: Clip[] = [];
  for (const an of j.animations ?? []) {
    const channels: ClipChannel[] = [];
    let duration = 0;
    for (const ch of an.channels) {
      const path = ch.target.path;
      if ((path !== 'translation' && path !== 'rotation' && path !== 'scale') || ch.target.node === undefined) continue;
      const s = an.samplers[ch.sampler]!;
      const times = read(s.input).map((r) => r[0]!);
      duration = Math.max(duration, times[times.length - 1] ?? 0);
      channels.push({ node: j.nodes?.[ch.target.node]?.name ?? '', path, times, values: read(s.output) });
    }
    out.push({ name: an.name ?? '', duration, channels });
  }
  return out;
}

/** The track's value at time `t` (linear; a rotation is blended and renormalised, which is the same as Babylon's slerp for the small steps between 30 fps keys). */
export function sampleChannel(ch: ClipChannel, t: number): number[] {
  const T = ch.times;
  if (T.length === 0) return [];
  if (t <= T[0]!) return ch.values[0]!;
  if (t >= T[T.length - 1]!) return ch.values[T.length - 1]!;
  let k = 0;
  while (k + 1 < T.length && T[k + 1]! <= t) k++;
  const f = (t - T[k]!) / (T[k + 1]! - T[k]!);
  const a = ch.values[k]!, b = ch.values[k + 1]!;
  if (ch.path !== 'rotation') return a.map((v, i) => v * (1 - f) + b[i]! * f);
  // shortest way round
  const dot = a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]! + a[3]! * b[3]!;
  const sgn = dot < 0 ? -1 : 1;
  const q = a.map((v, i) => v * (1 - f) + sgn * b[i]! * f);
  const len = Math.hypot(q[0]!, q[1]!, q[2]!, q[3]!) || 1;
  return q.map((v) => v / len);
}

/** Column-major matrix of translation, rotation (x, y, z, w) and scale. */
export function trsMatrix(t: readonly number[], r: readonly number[], s: readonly number[]): Mat {
  const [x, y, z, w] = [r[0]!, r[1]!, r[2]!, r[3]!];
  const [sx, sy, sz] = [s[0]!, s[1]!, s[2]!];
  return [
    (1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
    2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
    2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
    t[0]!, t[1]!, t[2]!, 1,
  ];
}

const mul = (a: Mat, b: Mat): Mat => {
  const o = new Array<number>(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r]! += a[k * 4 + r]! * b[c * 4 + k]!;
  return o;
};

/** A node of the model as the posing needs it: its parent, its name and its rest transform. */
export interface PoseNode { parent: number; name: string; t: number[]; r: number[]; s: number[] }

/** The nodes of a scanned model, for `posedWorld`. */
export function poseNodes(s: Scan): PoseNode[] {
  return (s.g.nodes ?? []).map((n, i) => {
    if (n.matrix !== undefined) throw new Error(`node ${s.name(i)} has a matrix: poses need TRS nodes`);
    return { parent: s.parent[i] ?? -1, name: s.name(i), t: n.translation ?? [0, 0, 0], r: n.rotation ?? [0, 0, 0, 1], s: n.scale ?? [1, 1, 1] };
  });
}

/** Every node's world matrix with the clip's tracks at time `t` laid over the nodes of the same name (the rest transform for a track-less node). */
export function posedWorld(nodes: readonly PoseNode[], clip: Clip, t: number): Mat[] {
  const byName = new Map<string, number>();
  nodes.forEach((n, i) => { if (n.name !== '' && !byName.has(n.name)) byName.set(n.name, i); });
  const local = nodes.map((n) => ({ t: n.t, r: n.r, s: n.s }));
  for (const ch of clip.channels) {
    const i = byName.get(ch.node);
    if (i === undefined) continue;
    const v = sampleChannel(ch, t);
    if (v.length === 0) continue;
    local[i] = { ...local[i]!, [ch.path === 'translation' ? 't' : ch.path === 'rotation' ? 'r' : 's']: v };
  }
  const world: (Mat | undefined)[] = [];
  const at = (i: number): Mat => {
    const have = world[i];
    if (have !== undefined) return have;
    const n = local[i]!;
    const m = trsMatrix(n.t, n.r, n.s);
    const p = nodes[i]!.parent;
    const w = p >= 0 ? mul(at(p), m) : m;
    world[i] = w;
    return w;
  };
  return nodes.map((_, i) => at(i));
}

/** Where a point fixed to node `node` at rest is when the pose has the node at `posed` (`restWorld` is its rest world matrix). */
export function carried(p: V3, restWorld: Mat, posed: Mat): V3 {
  return transform(mul(posed, invertAffine(restWorld)), p);
}

/** The bones whose movement says the soldier has stopped moving into his aim. */
export const TRACKED = ['Pelvis', 'Head', 'R_Hand', 'L_Hand', 'R_Foot', 'L_Foot'];

export interface FireWindow { from: number; to: number }

/**
 * The span of a firing clip to loop while the soldier shoots. `track(t)` gives the positions of the tracked bones at time `t` (pelvis first, head second), in metres:
 *   * the clip settles once the pelvis and the head have stayed within a tenth of the way they travelled of where they end up, to the end;
 *   * the window starts a half second after that and is `length` long (the clip's rest, when it is shorter), at the start that makes the first and last pose most alike (the seam of the loop);
 * null when the clip never settles or is too short to hold a window.
 */
export function fireWindow(track: (t: number) => V3[], duration: number, length = 1.5, step = 0.05): FireWindow | null {
  if (!(duration > 0)) return null;
  const n = Math.floor(duration / step);
  const samples: V3[][] = [];
  for (let i = 0; i <= n; i++) samples.push(track(Math.min(duration, i * step)));
  const last = samples[samples.length - 1]!;
  const tracked = [0, 1].filter((k) => last[k] !== undefined);
  if (tracked.length === 0) return null;
  // the height of the tracked bones (y up) at the start and at the end, and how far each is allowed to be from the end
  const tol = tracked.map((k) => Math.max(0.02, 0.1 * Math.abs(samples[0]![k]![1] - last[k]![1])));
  let settle = n;
  for (let i = n; i >= 0; i--) {
    const ok = tracked.every((k, q) => Math.abs(samples[i]![k]![1] - last[k]![1]) <= tol[q]!);
    if (!ok) break;
    settle = i;
  }
  if (settle >= n) return null;
  const t0 = Math.min(duration, settle * step + 0.5);
  if (duration - t0 < 0.5) return null;
  const len = Math.min(length, duration - t0);
  let best = -1, bestErr = Infinity;
  for (let s = t0; s + len <= duration + 1e-9; s += 0.25) {
    const a = track(s), b = track(s + len);
    let err = 0;
    for (let k = 0; k < a.length; k++) err += Math.hypot(a[k]![0] - b[k]![0], a[k]![1] - b[k]![1], a[k]![2] - b[k]![2]);
    if (err < bestErr - 1e-9) { bestErr = err; best = s; }
  }
  if (best < 0) return null;
  const r2 = (v: number): number => Math.round(v * 100) / 100;
  return { from: r2(best), to: r2(best + len) };
}
