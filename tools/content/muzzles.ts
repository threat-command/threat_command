// `npm run content -- muzzles --index packs/2050-dist/index.json`: where a shot leaves each armed 2050 model, as data (`tools/content/muzzles.json`, `gen.muzzles/0`), read from the shipped models.
// `npm run content -- bind` (and `build`) copies it into `unit-bindings.json`, which the page reads; the tests hold it to the model's bounds. A hand-placed point goes in
// `muzzle-overrides.json` and wins over the one worked out from the geometry (the model's own MUZZLE bone included: `override`).
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { boundsOf, deriveMuzzles, findNode, hullPoints, invertAffine, pointFor, rootNode, round3v, scanGlb, topForward, transform } from './lib/glbMuzzle';
import type { FireClip, ModelMuzzles, MuzzlePoint, TurretNodes, V3 } from './lib/glbMuzzle';
import { TRACKED, fireWindow, poseNodes, posedWorld, readClips } from './lib/glbClip';
import type { Scan } from './lib/glbMuzzle';
import type { MeshoptDecoderLike } from './lib/glbBounds';

export interface MuzzleFile {
  schema: 'gen.muzzles/0';
  /** What `at` and `local` are, so the file explains itself. */
  frame: string;
  /** The content index version the points were read from. */
  index: string;
  /** By art id. */
  models: Record<string, ModelMuzzles>;
  /** Where a supply source's crate pile stands on its deck (`pile-places.json`), by art id: the same `at` / `follow` / `local` as a muzzle point. */
  piles: Record<string, PilePlace>;
  /** Where units leave a structure's model, read off the model's own node (`exitsOfRelease`, `npm run content -- exits`), by art id. Absent in a file made before the war factory. */
  exits?: Record<string, ExitPoint>;
}
/** The node a structure's units leave by (the war factory's `EXIT01`) and where it stands in the model frame at rest (x forward, y up, z to the side), model units. */
export interface ExitPoint { node: string; at: V3 }
export interface PilePlace { at: V3; follow: string; local: V3; note?: string }
export interface PilePlaces { schema: 'gen.pile-places/0'; models: Record<string, { at: V3; note: string }> }
export interface MuzzleOverride {
  /** Why the generated point is not the one wanted. */
  note: string;
  /** The model has a MUZZLE bone in the wrong place: these points win over it at run time. */
  override?: boolean;
  /** Ignore the model's own MUZZLE bones and work the points out of its barrel or turret geometry (the bones are in the wrong place); the points then win over the bones at run time. */
  derive?: boolean;
  /** Each point: where (model frame at rest), and the node that carries it (default: the model's root node). */
  muzzles?: { at?: V3; /** Instead of `at`: the forward-most point among the vertices in the top share of the height (`topForward`). */ topForward?: number; follow?: string }[];
}
export interface MuzzleOverrides { schema: 'gen.muzzle-overrides/0'; models: Record<string, MuzzleOverride> }

export const MUZZLE_FRAME = 'model units, glTF frame at rest (x forward, y up, z to the side); `local` is the point in the rest frame of the node `follow`, which carries it';

interface IndexLike { version: string; packs: Record<string, Record<string, { hash: string }>>; units: Record<string, { pack: string }> }

/** The visual-states document and the first state's model of an art id in a release directory; `fire` is the animation file and clip of its firing state (a soldier's `shoot`), when it has one. */
export function modelOfRelease(indexPath: string, art: string): { bytes: Uint8Array; turret: TurretNodes | null; fire: { bytes: Uint8Array; clip: string } | null } | null {
  const dir = dirname(indexPath);
  const index = JSON.parse(readFileSync(indexPath, 'utf8')) as IndexLike;
  const u = index.units[art];
  if (u === undefined) return null;
  const pack = index.packs[u.pack];
  const vs = pack?.[`visual-states/${art}.json`];
  if (pack === undefined || vs === undefined) return null;
  const doc = JSON.parse(readFileSync(join(dir, 'c', vs.hash), 'utf8')) as { parts: { defaultState: number; states: { conditions: string[][]; model: string | null; animations: { asset: string | null; clip: string }[]; turrets: { yawNode: string | null; pitchNode: string | null }[] }[] }[] };
  const part = doc.parts[0];
  const state = part?.states[part.defaultState];
  const file = state?.model == null ? undefined : pack[state.model];
  if (file === undefined || state === undefined) return null;
  const path = join(dir, 'c', file.hash);
  if (!existsSync(path)) return null;
  const t = state.turrets[0];
  let fire: { bytes: Uint8Array; clip: string } | null = null;
  const firing = part?.states.find((st) => st.conditions.some((c) => c.some((n) => /^firing[ABC]$/.test(n))));
  const ref = firing?.animations.find((a) => a.asset !== null);
  const animFile = ref?.asset == null ? undefined : pack[ref.asset];
  if (ref !== undefined && animFile !== undefined && existsSync(join(dir, 'c', animFile.hash))) fire = { bytes: new Uint8Array(readFileSync(join(dir, 'c', animFile.hash))), clip: ref.clip };
  return { bytes: new Uint8Array(readFileSync(path)), turret: t === undefined ? null : { yaw: t.yawNode, pitch: t.pitchNode }, fire };
}

/**
 * A soldier's firing clip, the span of it to hold, and the model's nodes with that clip laid over them (`posedWorld` at the middle of the span): the pose the weapon's muzzle is read in. Only a
 * model with a held weapon (`WEAPON_MESH`) has one; null for the rest and for a clip that never settles.
 */
export function aimOf(s: Scan, fire: { bytes: Uint8Array; clip: string } | null, meshopt: MeshoptDecoderLike): { fire: FireClip; pose: number[][] } | null {
  if (fire === null || findNode(s, 'WEAPON_MESH') < 0) return null;
  const clip = readClips(fire.bytes, meshopt).find((c) => c.name.toLowerCase() === fire.clip.toLowerCase());
  if (clip === undefined) return null;
  const nodes = poseNodes(s);
  const tracked = TRACKED.map((n) => findNode(s, n));
  const track = (t: number): V3[] => {
    const w = posedWorld(nodes, clip, t);
    return tracked.map((i) => (i < 0 ? ([0, 0, 0] as V3) : ([w[i]![12]!, w[i]![13]!, w[i]![14]!] as V3)));
  };
  const win = fireWindow(track, clip.duration);
  if (win === null) return null;
  return { fire: { clip: clip.name, from: win.from, to: win.to }, pose: posedWorld(nodes, clip, (win.from + win.to) / 2) };
}

export function muzzlesOfRelease(indexPath: string, arts: readonly string[], overrides: MuzzleOverrides | null, meshopt: MeshoptDecoderLike, places: PilePlaces | null = null): { file: MuzzleFile; missing: string[] } {
  const index = JSON.parse(readFileSync(indexPath, 'utf8')) as IndexLike;
  const models: Record<string, ModelMuzzles> = {};
  const missing: string[] = [];
  for (const art of [...new Set(arts)].sort()) {
    const m = modelOfRelease(indexPath, art);
    if (m === null) { missing.push(art); continue; }
    const s = scanGlb(m.bytes, meshopt);
    const o = overrides?.models[art];
    const aim = aimOf(s, m.fire, meshopt);
    let muzzles = deriveMuzzles(s, m.turret, o?.derive === true, aim?.pose ?? null);
    if (o !== undefined && o.derive === true) muzzles = muzzles.map((p) => ({ ...p, override: true }));
    else if (o !== undefined) {
      const root = rootNode(s);
      muzzles = (o.muzzles ?? []).map((p): MuzzlePoint => {
        const follow = p.follow === undefined ? root : findNode(s, p.follow);
        if (follow < 0) throw new Error(`${art}: override follows "${p.follow}", which the model does not have`);
        const at = p.at ?? topForward(hullPoints(s), p.topForward ?? 0.1);
        return pointFor(s, at, follow, 'authored', o.override === true ? { override: true } : {});
      });
    }
    if (muzzles.length === 0) { missing.push(art); continue; }
    const b = boundsOf(s);
    models[art] = { bounds: { min: round3v(b.min), max: round3v(b.max) }, muzzles, ...(aim === null ? {} : { fire: aim.fire }) };
  }
  const piles: Record<string, PilePlace> = {};
  for (const [art, p] of Object.entries(places?.models ?? {}).sort(([a], [b]) => (a < b ? -1 : 1))) {
    const m = modelOfRelease(indexPath, art);
    if (m === null) { missing.push(art); continue; }
    const s = scanGlb(m.bytes, meshopt);
    const root = rootNode(s);
    const pt = pointFor(s, p.at, root, 'authored');
    piles[art] = { at: pt.at, follow: pt.follow, local: pt.local, note: p.note };
  }
  return { file: { schema: 'gen.muzzles/0', frame: MUZZLE_FRAME, index: index.version, models, piles }, missing };
}

/**
 * Where units leave each structure in `wanted` (art id and the name of the model's exit node): the node's rest position in the model frame, read from the shipped model, so a remade model that
 * keeps the node moves the door's spawn point with it. An art whose model lacks the node is listed in `missing`.
 */
export function exitsOfRelease(indexPath: string, wanted: readonly { art: string; node: string }[], meshopt: MeshoptDecoderLike): { exits: Record<string, ExitPoint>; missing: string[] } {
  const exits: Record<string, ExitPoint> = {};
  const missing: string[] = [];
  for (const { art, node } of [...wanted].sort((a, b) => (a.art < b.art ? -1 : 1))) {
    const m = modelOfRelease(indexPath, art);
    const s = m === null ? null : scanGlb(m.bytes, meshopt);
    const i = s === null ? -1 : findNode(s, node);
    if (s === null || i < 0) { missing.push(`${art} (${node})`); continue; }
    const w = s.world[i]!;
    exits[art] = { node: s.name(i), at: round3v([w[12]!, w[13]!, w[14]!]) };
  }
  return { exits, missing };
}

/** Whether `local` carried by `follow` gives `at` again (the pair a hand edit can break). */
export function pairAgrees(restWorld: number[], p: { at: V3; local: V3 }, tol = 2e-3): boolean {
  const w = transform(restWorld, p.local);
  return Math.hypot(w[0] - p.at[0], w[1] - p.at[1], w[2] - p.at[2]) <= tol;
}
export const invert = invertAffine;

/** The art ids of the ruleset's armed objects (a weapon in any weapon set), through `artOf` (an object's binding). */
export function armedArt(objects: readonly Record<string, unknown>[], artOf: (id: string) => string | undefined): string[] {
  const out: string[] = [];
  for (const o of objects) {
    const sets = (o['weaponSets'] ?? []) as { weapons?: unknown[] }[];
    if (!sets.some((w) => (w.weapons?.length ?? 0) > 0)) continue;
    const art = artOf(String(o['id']));
    if (art !== undefined) out.push(art);
  }
  return out;
}

const f2 = (v: number): string => v.toFixed(2);
const vec = (p: readonly number[]): string => `(${f2(p[0]!)}, ${f2(p[1]!)}, ${f2(p[2]!)})`;

/**
 * `npm run content -- muzzle-report`: every armed 2050 object, its weapons, where its shots left the model until the 2050 look pass (the run-time hull rule: the far end of the model's
 * bounding box at 0.6 of its height, for a model with no MUZZLE bone; the model's own bone otherwise) and where they leave now. Model units and world units (x the binding's scale).
 */
export function muzzleReport(objects: readonly Record<string, unknown>[], bindings: Record<string, { art: string; scale: number; muzzle?: { bounds: { min: V3; max: V3 }; points: { at: V3; follow: string; source: string; bone?: string; override?: boolean }[] } }>): string {
  const rows: string[] = [];
  let changed = 0;
  for (const o of [...objects].sort((a, b) => (String(a['id']) < String(b['id']) ? -1 : 1))) {
    const sets = (o['weaponSets'] ?? []) as { weapons?: { ref: string }[] }[];
    const weapons = [...new Set(sets.flatMap((w) => (w.weapons ?? []).map((x) => x.ref.replace('u2050.Weapon_', ''))))];
    if (weapons.length === 0) continue;
    const id = String(o['id']);
    const b = bindings[id];
    if (b?.muzzle === undefined) { rows.push(`| ${id.replace('u2050.', '')} | ${weapons.join(', ')} | no model | | | |`); continue; }
    const m = b.muzzle;
    m.points.forEach((p, i) => {
      const hadBone = p.source === 'bone' && p.override !== true;
      const old: V3 = hadBone ? p.at : [m.bounds.max[0], m.bounds.min[1] + (m.bounds.max[1] - m.bounds.min[1]) * 0.6, (m.bounds.min[2] + m.bounds.max[2]) / 2];
      const same = hadBone || p.source === 'turret' || p.source === 'barrel';
      if (!same) changed++;
      const world = (q: readonly number[]): string => vec(q.map((v) => v * b.scale));
      rows.push(`| ${i === 0 ? id.replace('u2050.', '') : ''} | ${i === 0 ? weapons.join(', ') : ''} | ${vec(old)} -> ${world(old)} | ${vec(p.at)} -> ${world(p.at)} | ${p.source}${p.override === true ? ' (wins over the bone)' : ''}: ${p.follow} | ${same ? 'same rule as before' : 'moved'} |`);
    });
  }
  return [
    '# 2050 muzzle audit',
    '',
    'Where a shot leaves each armed 2050 model. "Before" is what the unit layer did until the 2050 look pass: the model\'s own MUZZLE bone where it had one, else the far end of the model\'s bounding box along the aim at 0.6 of its height',
    '(outside the silhouette for a round hull, at the foot of a bunker, at a rotor tip). "Now" is `unit-bindings.json` `muzzle` (`npm run content -- muzzles`): the barrel tip, the turret front, the soldier\'s hand and weapon, or a hand-placed',
    'point (`tools/content/muzzle-overrides.json`). Model frame: x forward, y up, z to the side; model units -> world units (x the binding scale). The carrier is the node the point follows, so it turns and pitches with the barrel.',
    '',
    `${rows.length} rows; ${changed} points moved (a model with its own bone in the right place, or a turret/barrel point, is the same rule as before).`,
    '',
    '| unit | weapons | before (model -> world) | now (model -> world) | source: carrier | |',
    '|---|---|---|---|---|---|',
    ...rows,
    '',
  ].join('\n');
}
