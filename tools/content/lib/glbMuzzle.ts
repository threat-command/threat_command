// Where a shot leaves a 2050 model, worked out from the model's own geometry (`npm run content -- muzzles`, 2050 look pass 2026-10-23: "a lot of the units' lasers, bullets, etc. look like
// they come from under the unit"). Reads a shipped (meshopt-compressed, quantised) .glb with the decoder `glbBounds` loads.
//
// Every point is kept twice: `at`, in the model's own frame at rest (glTF world space after the root node's frame F: x forward, y up, z to the side), which is what the tests and the report
// read; and `local`, the same point in the rest frame of `follow`, the node that carries it at run time (the turret's pitch or yaw node, the hand bone of a soldier, or the model's root
// node), so the point turns and pitches with its barrel and moves with the animation: the unit layer reads `follow`'s world matrix times `local`.
import { COMPONENT, glbBin, glbJson, multiply, skinMatrices, viewBytes, worldMatrices } from './glbBounds';
import type { Gltf, Mat, MeshoptDecoderLike } from './glbBounds';

export type V3 = [number, number, number];
export type MuzzleSource = 'bone' | 'barrel' | 'turret' | 'weapon' | 'hull' | 'authored';
export interface MuzzlePoint {
  /** Where the point is, model frame at rest, model units. */
  at: V3;
  /** The node that carries it, by the model's own spelling. */
  follow: string;
  /** The point in `follow`'s own rest frame, model units. */
  local: V3;
  source: MuzzleSource;
  /** For `source: 'bone'`: the model's own MUZZLEnn node. */
  bone?: string;
  /** The model has the bone but it is in the wrong place: the data wins over it. */
  override?: boolean;
}
/** The span of a soldier's firing clip that is looped while he shoots (`glbClip.fireWindow`): seconds into the clip. */
export interface FireClip { clip: string; from: number; to: number }
export interface ModelMuzzles {
  /** The model's size at rest, every mesh (skinned ones through their skin), model units. */
  bounds: { min: V3; max: V3 };
  muzzles: MuzzlePoint[];
  /** A soldier: the firing clip and the part of it to hold while he fires (absent for a vehicle, a building, a soldier with no firing clip). */
  fire?: FireClip;
}

/** Names that are not a gun: a rotor tip, a wheel, a flame, smoke, a shadow card. Never the far end of a model. Tested on a mesh's own name and its ancestors', never the model's root. */
export const NOT_A_GUN = /rotor|prop|blade|tire|wheel|tread|exhaust|smoke|fire\d|flash|shadow|wake|dust|glow|light|^arm\d*(_mesh)?$|^boom/i;

export interface Scan {
  g: Gltf;
  bin: Uint8Array;
  world: Mat[];
  parent: number[];
  name: (i: number) => string;
  meshDecoder: MeshoptDecoderLike;
}

export function scanGlb(bytes: Uint8Array, meshopt: MeshoptDecoderLike): Scan {
  const g = glbJson(bytes);
  const parent: number[] = [];
  (g.nodes ?? []).forEach((n, i) => { for (const c of n.children ?? []) parent[c] = i; });
  return { g, bin: glbBin(bytes), world: worldMatrices(g), parent, name: (i) => (g.nodes?.[i] as { name?: string } | undefined)?.name ?? '', meshDecoder: meshopt };
}

const nodeCount = (s: Scan): number => s.g.nodes?.length ?? 0;
export const findNode = (s: Scan, name: string): number => {
  const want = name.toLowerCase();
  for (let i = 0; i < nodeCount(s); i++) if (s.name(i).toLowerCase() === want) return i;
  return -1;
};
export const rootNode = (s: Scan): number => {
  for (let i = 0; i < nodeCount(s); i++) if (s.parent[i] === undefined && s.name(i) !== '') return i;
  return -1;
};
/** Whether node `i` is `anc` or lies under it. */
export function isUnder(s: Scan, i: number, anc: number): boolean {
  for (let k: number | undefined = i; k !== undefined; k = s.parent[k]) if (k === anc) return true;
  return false;
}
/** The names of a node and its ancestors, the model's root excluded. */
function lineage(s: Scan, i: number): string[] {
  const out: string[] = [];
  for (let k: number | undefined = i; k !== undefined && s.parent[k] !== undefined; k = s.parent[k]) { const n = s.name(k); if (n !== '') out.push(n); }
  return out;
}

export const transform = (m: Mat, p: V3): V3 => [m[0]! * p[0] + m[4]! * p[1] + m[8]! * p[2] + m[12]!, m[1]! * p[0] + m[5]! * p[1] + m[9]! * p[2] + m[13]!, m[2]! * p[0] + m[6]! * p[1] + m[10]! * p[2] + m[14]!];

/** The inverse of an affine column-major 4x4 (a node's world matrix: rotation, scale, translation). */
export function invertAffine(m: Mat): Mat {
  const a = m[0]!, b = m[4]!, c = m[8]!, d = m[1]!, e = m[5]!, f = m[9]!, g = m[2]!, h = m[6]!, i = m[10]!;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-18) throw new Error('singular node matrix');
  const id = 1 / det;
  const r00 = A * id, r01 = -(b * i - c * h) * id, r02 = (b * f - c * e) * id;
  const r10 = B * id, r11 = (a * i - c * g) * id, r12 = -(a * f - c * d) * id;
  const r20 = C * id, r21 = -(a * h - b * g) * id, r22 = (a * e - b * d) * id;
  const tx = m[12]!, ty = m[13]!, tz = m[14]!;
  return [r00, r10, r20, 0, r01, r11, r21, 0, r02, r12, r22, 0, -(r00 * tx + r01 * ty + r02 * tz), -(r10 * tx + r11 * ty + r12 * tz), -(r20 * tx + r21 * ty + r22 * tz), 1];
}

interface Accessor { bufferView?: number; byteOffset?: number; count?: number; componentType?: number; normalized?: boolean; type?: string }
const WIDTH: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

/** An attribute accessor as rows of numbers (normalised integers scaled to 0..1 / -1..1 when the accessor says so). */
function readAttribute(s: Scan, accessor: number): number[][] {
  const a = s.g.accessors![accessor]! as Accessor;
  const c = COMPONENT[a.componentType ?? 5126]!;
  const width = WIDTH[a.type ?? 'VEC3']!;
  const view = s.g.bufferViews![a.bufferView!]! as { byteStride?: number };
  const raw = viewBytes(s.g, s.bin, a.bufferView!, s.meshDecoder);
  const stride = view.byteStride ?? c.bytes * width;
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const k = a.normalized === true ? 1 / c.norm : 1;
  const rows: number[][] = [];
  for (let v = 0; v < (a.count ?? 0); v++) {
    const row: number[] = [];
    for (let j = 0; j < width; j++) row.push(c.read(dv, (a.byteOffset ?? 0) + v * stride + j * c.bytes) * k);
    rows.push(row);
  }
  return rows;
}

/** One mesh node's vertices in the model frame, and (skinned) the node index of each vertex's strongest joint. */
export interface MeshPoints { node: number; pts: V3[]; joint: number[] | null }

const skinCache = new WeakMap<Scan, Map<number, Mat>>();
function skinMatrixOf(s: Scan, skin: number): Mat {
  let m = skinCache.get(s);
  if (m === undefined) { m = new Map(); skinCache.set(s, m); }
  if (!m.has(skin)) m.set(skin, skinMatrices(s.g, s.world, s.bin, skin, s.meshDecoder)[0]!);
  return m.get(skin)!;
}

export function meshPoints(s: Scan, node: number): MeshPoints[] {
  const n = s.g.nodes![node]!;
  if (n.mesh === undefined) return [];
  // a skinned mesh ignores its own node transform: the first joint's skin matrix places it (every joint agrees in the bind pose, see `skinMatrixSpread`)
  const m = n.skin !== undefined ? skinMatrixOf(s, n.skin) : s.world[node]!;
  const out: MeshPoints[] = [];
  for (const prim of s.g.meshes![n.mesh]!.primitives as { attributes: Record<string, number> }[]) {
    const pos = readAttribute(s, prim.attributes['POSITION']!);
    const pts = pos.map((p) => transform(m, [p[0]!, p[1]!, p[2]!]));
    let joint: number[] | null = null;
    if (n.skin !== undefined && prim.attributes['JOINTS_0'] !== undefined && prim.attributes['WEIGHTS_0'] !== undefined) {
      const js = readAttribute(s, prim.attributes['JOINTS_0']);
      const ws = readAttribute(s, prim.attributes['WEIGHTS_0']);
      const joints = s.g.skins![n.skin]!.joints;
      joint = js.map((row, v) => { let best = 0; for (let k = 1; k < 4; k++) if ((ws[v]![k] ?? 0) > (ws[v]![best] ?? 0)) best = k; return joints[row[best]!]!; });
    }
    out.push({ node, pts, joint });
  }
  return out;
}

/** Every mesh node at or under `root` (all when -1) whose names say it is not a rotor, wheel, tread, exhaust, shadow card ... */
export function gunMeshNodes(s: Scan, root = -1, filter = true): number[] {
  const out: number[] = [];
  for (let i = 0; i < nodeCount(s); i++) {
    if (s.g.nodes![i]!.mesh === undefined) continue;
    if (root >= 0 && !isUnder(s, i, root)) continue;
    if (filter && lineage(s, i).some((n) => NOT_A_GUN.test(n))) continue;
    out.push(i);
  }
  return out;
}

export function boundsOf(s: Scan): { min: V3; max: V3 } {
  const min: V3 = [Infinity, Infinity, Infinity]; const max: V3 = [-Infinity, -Infinity, -Infinity];
  for (const i of gunMeshNodes(s, -1, false)) for (const mp of meshPoints(s, i)) for (const p of mp.pts) for (let k = 0; k < 3; k++) { if (p[k]! < min[k]!) min[k] = p[k]!; if (p[k]! > max[k]!) max[k] = p[k]!; }
  return { min, max };
}

const r4 = (v: number): number => Math.round(v * 1e4) / 1e4;
export const round3v = (p: V3): V3 => [r4(p[0]), r4(p[1]), r4(p[2])];

/** The centre of the far end (the last `share` of the x span) of a point set: the tip of a barrel, the front of a turret, the nose of a hull. */
export function farEnd(pts: readonly V3[], share = 0.1): V3 {
  let lo = Infinity, hi = -Infinity;
  for (const p of pts) { if (p[0] < lo) lo = p[0]; if (p[0] > hi) hi = p[0]; }
  const cut = hi - Math.max((hi - lo) * share, 1e-4);
  let y = 0, z = 0, n = 0;
  for (const p of pts) if (p[0] >= cut) { y += p[1]; z += p[2]; n++; }
  return [hi, y / n, z / n];
}

export function pointFor(s: Scan, at: V3, follow: number, source: MuzzleSource, extra: Partial<MuzzlePoint> = {}): MuzzlePoint {
  return { at: round3v(at), follow: s.name(follow), local: round3v(transform(invertAffine(s.world[follow]!), at)), source, ...extra };
}

export interface TurretNodes { yaw: string | null; pitch: string | null }

/** The muzzle points a model gets from its geometry, in barrel order; `[]` when it has none to read. The model's own MUZZLEnn nodes first, else the barrel, the turret, the held weapon, the hull. */
export function deriveMuzzles(s: Scan, turret: TurretNodes | null, skipBones = false, aim: Mat[] | null = null): MuzzlePoint[] {
  const root = rootNode(s);
  // 1. the model's own bones
  const bones: number[] = [];
  for (let i = 0; i < nodeCount(s); i++) if (/^muzzle\d*$/i.test(s.name(i))) bones.push(i);
  bones.sort((a, b) => s.name(a).localeCompare(s.name(b)));
  if (bones.length > 0 && !skipBones) {
    return bones.map((i) => {
      const at: V3 = [s.world[i]![12]!, s.world[i]![13]!, s.world[i]![14]!];
      const carrier = turretCarrier(s, i, turret, root);
      return pointFor(s, at, carrier, 'bone', { bone: s.name(i) });
    });
  }
  // 2. a held weapon (the soldiers): the far end of the weapon mesh, on the hand bone that carries most of its tip
  const weapon = findNode(s, 'WEAPON_MESH');
  if (weapon >= 0) {
    const meshes = meshNodesUnder(s, weapon);
    const all: { p: V3; j: number }[] = [];
    for (const i of meshes) for (const mp of meshPoints(s, i)) mp.pts.forEach((p, v) => all.push({ p, j: mp.joint?.[v] ?? root }));
    if (all.length > 0) {
      // the hand bone that carries most of the weapon; the muzzle is the weapon's point farthest from that hand (the grip sits nearer the butt than the muzzle)
      const votes = new Map<number, number>();
      for (const a of all) votes.set(a.j, (votes.get(a.j) ?? 0) + 1);
      let joint = root; let best = -1;
      for (const [j, c] of votes) if (c > best) { best = c; joint = j; }
      // a soldier with an aim pose (his firing clip held): the muzzle is the end of the weapon that the pose carries furthest forward, not the end that lies furthest from the hand in the
      // T-pose the weapon was modelled in (2050 report 2026-10-24: "a bullet comes out of their foot")
      if (aim !== null) {
        const tip = aimedTip(all, (p, j) => transform(multiply(aim[j]!, invertAffine(s.world[j]!)), p));
        if (tip !== null) return [pointFor(s, tip.at, tip.joint, 'weapon')];
      }
      const hand: V3 = [s.world[joint]![12]!, s.world[joint]![13]!, s.world[joint]![14]!];
      let tip: V3 = all[0]!.p; let far = -1;
      let xlo = Infinity, xhi = -Infinity, zlo = Infinity, zhi = -Infinity;
      for (const a of all) { xlo = Math.min(xlo, a.p[0]); xhi = Math.max(xhi, a.p[0]); zlo = Math.min(zlo, a.p[2]); zhi = Math.max(zhi, a.p[2]); }
      if (xhi - xlo >= zhi - zlo) {
        // a weapon that points forward in the bind pose (a launcher on the shoulder): its far end along x
        tip = farEnd(all.map((a) => a.p), 0.08);
      } else {
        for (const a of all) { const d = Math.hypot(a.p[0] - hand[0], a.p[1] - hand[1], a.p[2] - hand[2]); if (d > far) { far = d; tip = a.p; } }
      }
      return [pointFor(s, tip, joint, 'weapon')];
    }
  }
  // 3. the turret: the far end of the barrel, else of the turret
  if (turret !== null) {
    const yaw = turret.yaw === null ? -1 : findNode(s, turret.yaw);
    const pitch = turret.pitch === null ? -1 : findNode(s, turret.pitch);
    const ptsOf = (node: number): V3[] => (node < 0 ? [] : gunMeshNodes(s, node).flatMap((i) => meshPoints(s, i).flatMap((m) => m.pts)));
    const yawPts = ptsOf(yaw);
    const pitchPts = ptsOf(pitch);
    // the tip is the far end of everything the turret carries; the pitch node carries it when its own meshes reach as far (a barrel), else the yaw node does (the Pyre's tube is not under its BARREL node)
    const all = yawPts.length > 0 ? yawPts : pitchPts;
    if (all.length > 0) {
      const tip = farEnd(all, 0.1);
      const barrelReach = pitchPts.length > 0 ? Math.max(...pitchPts.map((p) => p[0])) : -Infinity;
      if (barrelReach >= tip[0] - 0.05) return [pointFor(s, farEnd(pitchPts, 0.1), pitch, 'barrel')];
      return [pointFor(s, tip, yaw >= 0 ? yaw : pitch, 'turret')];
    }
  }
  // 4. the hull
  const pts = gunMeshNodes(s).flatMap((i) => meshPoints(s, i).flatMap((m) => m.pts));
  if (pts.length === 0) return [];
  return [pointFor(s, hullMuzzle(pts), root, 'hull')];
}

/**
 * A model with no turret, barrel or held weapon (a gunship, a jet, a bunker, a launcher truck): the forward-most vertex of its upper half near the centre line. A gun, a rail or a nose
 * is what sticks out forward up there; the bumper, the skirt and the sandbags at the foot (what the bounding box's far end used to pick, 2026-10-22 audit #12) are not.
 */
export function hullMuzzle(pts: readonly V3[]): V3 {
  let ylo = Infinity, yhi = -Infinity, zlo = Infinity, zhi = -Infinity, xlo = Infinity, xhi = -Infinity;
  for (const p of pts) { ylo = Math.min(ylo, p[1]); yhi = Math.max(yhi, p[1]); zlo = Math.min(zlo, p[2]); zhi = Math.max(zhi, p[2]); xlo = Math.min(xlo, p[0]); xhi = Math.max(xhi, p[0]); }
  const zmid = (zlo + zhi) / 2, zhalf = (zhi - zlo) / 2;
  const yCut = ylo + (yhi - ylo) * 0.5;
  let cand = pts.filter((p) => p[1] >= yCut && Math.abs(p[2] - zmid) <= zhalf * 0.3);
  if (cand.length === 0) cand = pts.filter((p) => Math.abs(p[2] - zmid) <= zhalf * 0.3);
  if (cand.length === 0) cand = [...pts];
  let fwd = -Infinity;
  for (const p of cand) fwd = Math.max(fwd, p[0]);
  const cut = fwd - Math.max((xhi - xlo) * 0.04, 1e-4);
  let y = 0, z = 0, n = 0;
  for (const p of cand) if (p[0] >= cut) { y += p[1]; z += p[2]; n++; }
  return [fwd, y / n, z / n];
}

/** The forward-most point among the vertices in the top `yShare` of the model's height (a gun on a roof, the tip of a raised launcher or missile): the centre of the far 4 percent of them. */
export function topForward(pts: readonly V3[], yShare: number): V3 {
  let ylo = Infinity, yhi = -Infinity, xlo = Infinity, xhi = -Infinity;
  for (const p of pts) { ylo = Math.min(ylo, p[1]); yhi = Math.max(yhi, p[1]); xlo = Math.min(xlo, p[0]); xhi = Math.max(xhi, p[0]); }
  const cand = pts.filter((p) => p[1] >= yhi - (yhi - ylo) * yShare);
  let fwd = -Infinity;
  for (const p of cand) fwd = Math.max(fwd, p[0]);
  const cut = fwd - Math.max((xhi - xlo) * 0.03, 1e-4);
  let y = 0, z = 0, n = 0;
  for (const p of cand) if (p[0] >= cut) { y += p[1]; z += p[2]; n++; }
  return [fwd, y / n, z / n];
}

/** The hull's vertices (rotors, wheels, tracks ... left out), model frame. */
export function hullPoints(s: Scan): V3[] {
  return gunMeshNodes(s).flatMap((i) => meshPoints(s, i).flatMap((m) => m.pts));
}

function meshNodesUnder(s: Scan, node: number): number[] {
  const out: number[] = [];
  const walk = (i: number): void => { if (s.g.nodes![i]!.mesh !== undefined) out.push(i); for (const c of s.g.nodes![i]!.children ?? []) walk(c); };
  walk(node);
  // a skinned weapon mesh hangs beside its group node (it is the group node's child); an empty group means the group's mesh nodes are children of the model's root
  return out;
}

/** The node a bone is carried by: the turret's pitch node, else its yaw node, when the bone lies under one; else the model's root node. */
function turretCarrier(s: Scan, bone: number, turret: TurretNodes | null, root: number): number {
  if (turret !== null) {
    const pitch = turret.pitch === null ? -1 : findNode(s, turret.pitch);
    const yaw = turret.yaw === null ? -1 : findNode(s, turret.yaw);
    if (pitch >= 0 && isUnder(s, bone, pitch)) return pitch;
    if (yaw >= 0 && isUnder(s, bone, yaw)) return yaw;
  }
  return root;
}

/**
 * The muzzle of a held weapon in an aim pose. `all` is the weapon's vertices at rest with the joint that carries each; `carry` says where the pose puts a vertex. The tip is the average of the
 * vertices within `share` of the weapon's length of the furthest-forward one (x forward in the model frame, which is the way the soldier shoots), as a bind-pose point on the joint that
 * carries most of them. null for an empty weapon.
 */
export function aimedTip(all: readonly { p: V3; j: number }[], carry: (p: V3, j: number) => V3, share = 0.06): { at: V3; joint: number } | null {
  if (all.length === 0) return null;
  const moved = all.map((a) => carry(a.p, a.j));
  let hi = -Infinity, lo = Infinity;
  for (const m of moved) { if (m[0] > hi) hi = m[0]; if (m[0] < lo) lo = m[0]; }
  const cut = hi - Math.max((hi - lo) * share, 1e-4);
  const sum: V3 = [0, 0, 0];
  const votes = new Map<number, number>();
  let n = 0;
  moved.forEach((m, i) => {
    if (m[0] < cut) return;
    const a = all[i]!;
    sum[0] += a.p[0]; sum[1] += a.p[1]; sum[2] += a.p[2]; n++;
    votes.set(a.j, (votes.get(a.j) ?? 0) + 1);
  });
  let joint = all[0]!.j, best = -1;
  for (const [j, c] of votes) if (c > best) { best = c; joint = j; }
  return { at: [sum[0] / n, sum[1] / n, sum[2] / n], joint };
}

/** Worldspace multiply helper for tests. */
export const mul = multiply;
