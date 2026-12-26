// Pure view logic with no Babylon and no DOM, so it runs under Vitest without WebGL.
import { localName } from '../content/ids';
import { buildEntries, indexUnits, type UnitEntry } from './variations';
import type { AnimationModeV0, AnimRefV0, FactionV0, UnitV0, VisualPartV0, VisualStateV0 } from '@threat-command/packs';

/** Index of the state to show first; -1 when the part has no states. */
export function chooseDefaultState(part: Pick<VisualPartV0, 'states' | 'defaultState'>): number {
  if (part.states.length === 0) return -1;
  const d = part.defaultState;
  return Number.isInteger(d) && d >= 0 && d < part.states.length ? d : 0;
}

/** Human-readable condition chips for a state: one chip per OR alternative. */
export function conditionChips(state: Pick<VisualStateV0, 'conditions'>): string[] {
  return state.conditions.map((set) => (set.length === 0 ? 'default' : set.join(' + ')));
}

export interface PlaybackSettings {
  /** AnimationGroup.start(loop) */
  loop: boolean;
  /** Reverse direction every time the clip ends. */
  pingPong: boolean;
  /** Play from the last frame to the first. */
  reverse: boolean;
  /** Not advanced by time: the transport scrubs it. */
  manual: boolean;
  /** Stay on the last (or first, when reverse) frame at the end instead of resetting. */
  holdEnd: boolean;
}

const MODES: readonly string[] = ['manual', 'loop', 'once', 'pingPong', 'loopBackwards', 'onceBackwards'];

/** Throws on anything that is not an animation mode (a wrong value used to surface later as "animation-failed" on every clip). */
export function assertAnimationMode(mode: string): AnimationModeV0 {
  if (!MODES.includes(mode)) throw new Error(`"${mode}" is not an animation mode (${MODES.join(', ')}); to switch Units/Maps use __gen.mode()`);
  return mode as AnimationModeV0;
}

/** Mode -> playback settings (milestone-1.md section 5.8, UnitView "Animation"). */
export function playbackFor(mode: AnimationModeV0): PlaybackSettings {
  switch (mode) {
    case 'manual': return { loop: false, pingPong: false, reverse: false, manual: true, holdEnd: true };
    case 'loop': return { loop: true, pingPong: false, reverse: false, manual: false, holdEnd: false };
    case 'once': return { loop: false, pingPong: false, reverse: false, manual: false, holdEnd: true };
    case 'pingPong': return { loop: false, pingPong: true, reverse: false, manual: false, holdEnd: false };
    case 'loopBackwards': return { loop: true, pingPong: false, reverse: true, manual: false, holdEnd: false };
    case 'onceBackwards': return { loop: false, pingPong: false, reverse: true, manual: false, holdEnd: true };
  }
}

/** Signed Babylon speed ratio: mid-point of the state's speed range times the transport speed. */
export function speedRatio(range: readonly [number, number], transportSpeed: number, reverse: boolean): number {
  const mid = (range[0] + range[1]) / 2;
  const base = mid > 0 ? mid : 1;
  return (reverse ? -1 : 1) * base * transportSpeed;
}

/** Walk clip rate limits: a teleport or a snapshot hiccup must not spin a cycle dozens of times in one frame. */
export const WALK_RATE_MIN = 0.05;
export const WALK_RATE_MAX = 12;
/** Walk cadence cap in whole cycles per second at normal game speed (1x); `loopSeconds` and the clock's playback speed scale it. */
export const WALK_CYCLES_PER_SECOND_MAX = 4;

/**
 * Playback rate of a walk cycle that keeps its planted foot still: the ground speed over the clip's own foot speed, scaled by the drawn size.
 * `nativeSpeed` is measured from the clip in model units per second (the backward speed of a planted foot), so `nativeSpeed * modelScale` is what
 * the foot covers in the world at rate 1. Returns the state's authored speed factor times that match, clamped and then capped at
 * `WALK_CYCLES_PER_SECOND_MAX` cycles a second (a short clip would otherwise buzz); `loopSeconds` is the clip's length at rate 1 and
 * `playbackSpeed` the clock's playback factor, so the cap scales with 0.5x/1x/2x. 0 when the unit is not moving (a paused match
 * freezes the cycle instead of restarting it).
 */
export function walkSpeedRatio(groundSpeed: number, nativeSpeed: number, modelScale: number, baseFactor = 1, loopSeconds = 0, playbackSpeed = 1): number {
  if (!(groundSpeed > 0) || !(nativeSpeed > 0) || !(modelScale > 0)) return 0;
  const rate = (baseFactor * groundSpeed) / (nativeSpeed * modelScale);
  const match = Math.min(WALK_RATE_MAX, Math.max(WALK_RATE_MIN, rate));
  const cap = WALK_CYCLES_PER_SECOND_MAX * loopSeconds * (playbackSpeed > 0 ? playbackSpeed : 1);
  return loopSeconds > 0 ? Math.min(match, cap) : match;
}

/** A node the walk measurement may take for a foot: the generated walkers' `LEG_1..n` joints and the rigged infantry's `L_Foot`/`R_ToeBase`. */
export function isFootNode(name: string): boolean {
  return /^(LEG[_\d]*|[LR]_(Foot|ToeBase))$/i.test(name);
}

/** Next idle animation to play after `current` ends (cycles through idle entries); `current` if none. */
export function nextIdleIndex(animations: readonly Pick<AnimRefV0, 'idle'>[], current: number): number {
  const n = animations.length;
  for (let step = 1; step <= n; step++) {
    const i = (current + step) % n;
    if (animations[i]?.idle) return i;
  }
  return current;
}

export interface RetargetMap {
  /** clip target name -> name of the node to drive in the part. */
  map: Map<string, string>;
  /** clip target names with no node (dropped). */
  missing: string[];
}

/**
 * Retarget by node name: exact match first, then case-insensitive. Clip targets without a
 * node are dropped and counted, never silently ignored (`missing.length` is `missingTargets`).
 */
export function buildRetargetMap(targetNames: Iterable<string>, availableNames: Iterable<string>): RetargetMap {
  const exact = new Set<string>();
  const folded = new Map<string, string>();
  for (const n of availableNames) {
    exact.add(n);
    const f = n.toLowerCase();
    if (!folded.has(f)) folded.set(f, n);
  }
  const map = new Map<string, string>();
  const missing: string[] = [];
  const seen = new Set<string>();
  for (const t of targetNames) {
    if (seen.has(t)) continue;
    seen.add(t);
    const hit = exact.has(t) ? t : folded.get(t.toLowerCase());
    if (hit !== undefined) map.set(t, hit);
    else missing.push(t);
  }
  return { map, missing };
}

export type AttachTarget =
  | { ok: true; targetPart: string; bone: string }
  | { ok: false; reason: string };

/**
 * Where a part attaches. `boneExists(partKey, boneName)` looks the bone up in the target part's
 * loaded model (case-insensitive is the caller's job via `findNodeName`).
 */
export function findAttachTarget(
  parts: readonly Pick<VisualPartV0, 'key' | 'attachTo'>[],
  partKey: string,
  boneExists: (targetPart: string, bone: string) => string | undefined,
): AttachTarget | null {
  const part = parts.find((p) => p.key === partKey);
  if (!part || !part.attachTo) return null;
  const { part: targetPart, bone } = part.attachTo;
  if (!parts.some((p) => p.key === targetPart)) return { ok: false, reason: `attach target part "${targetPart}" does not exist` };
  const actual = boneExists(targetPart, bone);
  if (actual === undefined) return { ok: false, reason: `bone "${bone}" not found in part "${targetPart}"` };
  return { ok: true, targetPart, bone: actual };
}

/** Case-insensitive node-name lookup that prefers an exact match. */
export function findNodeName(names: Iterable<string>, wanted: string): string | undefined {
  let folded: string | undefined;
  const w = wanted.toLowerCase();
  for (const n of names) {
    if (n === wanted) return n;
    if (folded === undefined && n.toLowerCase() === w) folded = n;
  }
  return folded;
}

export interface HiddenResolution {
  /** Node names (as they exist in the model) that must be disabled. */
  hide: string[];
  /** hiddenNodes entries that match no node in the model: reported, not ignored. */
  unknown: string[];
}

/**
 * A sub-object with several materials is one glTF mesh with several primitives, which the loader instantiates as
 * `<node>_primitive0`, `<node>_primitive1`, ... under a node named `<node>`. Returns the sub-object names plus those
 * parent node names, so `hiddenNodes` (which names the parent) finds multi-material sub-objects.
 */
export function withPrimitiveParents(subObjectNodes: readonly string[]): string[] {
  const out = [...subObjectNodes];
  for (const n of subObjectNodes) {
    const m = /^(.+)_primitive\d+$/.exec(n);
    if (m && !out.includes(m[1]!)) out.push(m[1]!);
  }
  return out;
}

/**
 * The names `hiddenNodes` may use for one mesh. A shipped glb (gltfpack) splits each mesh off its named node into an unnamed child that loads as `node<N>`, so a
 * sub-object such as `CRATE_MESH` is its parent, not the mesh: a mesh with such a generic name is also reachable by its parent's name.
 */
export function meshHideNames(meshName: string, parentName: string | undefined): string[] {
  return /^node\d+$/.test(meshName) && parentName !== undefined && parentName !== '' ? [meshName, parentName] : [meshName];
}

/** Resolves a state's hiddenNodes against the sub-object nodes of the loaded model. */
export function resolveHidden(subObjectNodes: readonly string[], hiddenNodes: readonly string[]): HiddenResolution {
  const hide: string[] = [];
  const unknown: string[] = [];
  for (const h of hiddenNodes) {
    const hit = findNodeName(subObjectNodes, h);
    if (hit === undefined) unknown.push(h);
    else if (!hide.includes(hit)) hide.push(hit);
  }
  return { hide, unknown };
}

// ── unit tree for the left panel ─────────────────────────────────────────────

export interface UnitGroup {
  level: 'faction' | 'general' | 'category';
  key: string;
  label: string;
  /** Units in this group and all below it. */
  count: number;
  children: UnitGroup[];
  /** Top-level units of this group (variation objects nested under a parent are not listed here). */
  units: UnitV0[];
  /** Same as `units`, with display titles and the nested variations. */
  entries: UnitEntry[];
}

const FACTION_ORDER = ['usa', 'china', 'gla'];
const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const factionTitle = (f: string): string => (f === 'usa' ? 'USA' : f === 'gla' ? 'GLA' : f.charAt(0).toUpperCase() + f.slice(1));

export function unitTitle(u: Pick<UnitV0, 'id' | 'label'>): string {
  return u.label ?? localName(u.id);
}

/** Does the unit match every whitespace-separated token of the query (id, label, group names)? */
export function unitMatches(u: UnitV0, generalLabel: string, query: string): boolean {
  const tokens = query.toLowerCase().split(/\s+/).filter((t) => t !== '');
  if (tokens.length === 0) return true;
  const hay = `${u.id} ${u.label ?? ''} ${u.faction} ${generalLabel} ${u.category}`.toLowerCase();
  return tokens.every((t) => hay.includes(t));
}

/** faction -> general -> category -> units, filtered by `query`, with counts. */
export function groupUnits(units: readonly UnitV0[], factions: readonly FactionV0[], query = ''): UnitGroup[] {
  const byId = indexUnits(units);
  const generals = new Map(factions.map((f) => [f.id, f]));
  const generalLabel = (id: string): string => generals.get(id)?.label ?? localName(id);
  const byFaction = new Map<string, Map<string, Map<string, UnitV0[]>>>();
  for (const u of units) {
    const g = byFaction.get(u.faction) ?? new Map<string, Map<string, UnitV0[]>>();
    byFaction.set(u.faction, g);
    const c = g.get(u.general) ?? new Map<string, UnitV0[]>();
    g.set(u.general, c);
    const list = c.get(u.category) ?? [];
    c.set(u.category, list);
    list.push(u);
  }
  const factionKeys = [...byFaction.keys()].sort((a, b) => {
    const ia = FACTION_ORDER.indexOf(a);
    const ib = FACTION_ORDER.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || cmp(a, b);
  });
  return factionKeys.map((fk): UnitGroup => {
    const gens = byFaction.get(fk) as Map<string, Map<string, UnitV0[]>>;
    const genKeys = [...gens.keys()].sort((a, b) =>
      Number(generals.get(b)?.isBase ?? false) - Number(generals.get(a)?.isBase ?? false) || cmp(generalLabel(a), generalLabel(b)));
    const children = genKeys.map((gk): UnitGroup => {
      const cats = gens.get(gk) as Map<string, UnitV0[]>;
      const catGroups = [...cats.keys()].sort(cmp).map((ck): UnitGroup => {
        // Nest variations first, then filter: an entry stays when it or any of its variations matches.
        const entries = buildEntries(cats.get(ck) as UnitV0[], byId)
          .filter((e) => [e.unit, ...e.variations].some((x) => unitMatches(x, generalLabel(x.general), query)))
          .sort((a, b) => cmp(a.title.toLowerCase(), b.title.toLowerCase()));
        return { level: 'category', key: `${fk}/${gk}/${ck}`, label: ck, count: entries.length, children: [], units: entries.map((e) => e.unit), entries };
      }).filter((c) => c.count > 0);
      return { level: 'general', key: `${fk}/${gk}`, label: generalLabel(gk), count: catGroups.reduce((n, c) => n + c.count, 0), children: catGroups, units: [], entries: [] };
    }).filter((g) => g.count > 0);
    return { level: 'faction', key: fk, label: factionTitle(fk), count: children.reduce((n, c) => n + c.count, 0), children, units: [], entries: [] };
  }).filter((f) => f.count > 0);
}

// ── glTF material extras (`extras.gen`, milestone-1.md section 5.5) ──────────

export interface GenMaterialFlags {
  blend: 'add' | 'multiply' | 'screen' | null;
  depthWrite: boolean;
  teamColor: 'mesh' | 'texture' | null;
  uvScroll: [number, number] | null;
}

/** Reads `extras.gen` of a material (or null/undefined) defensively; unknown values are ignored. */
export function genMaterialFlags(extras: unknown): GenMaterialFlags {
  const gen = (extras as { gen?: Record<string, unknown> } | null | undefined)?.gen ?? {};
  const blend = gen.blend === 'add' || gen.blend === 'multiply' || gen.blend === 'screen' ? gen.blend : null;
  const teamColor = gen.teamColor === 'mesh' || gen.teamColor === 'texture' ? gen.teamColor : null;
  const s = gen.uvScroll;
  const uvScroll = Array.isArray(s) && s.length === 2 && s.every((n) => typeof n === 'number' && Number.isFinite(n)) ? ([s[0], s[1]] as [number, number]) : null;
  return { blend, depthWrite: gen.depthWrite !== false, teamColor, uvScroll };
}

/** Headlight sub-objects are lit exactly when the drawable's model-condition flags carry NIGHT (`W3DModelDraw` 3186: `m_hideHeadlights = !c.test(MODELCONDITION_NIGHT)`); `nightBit` is the bit index of NIGHT. */
export function headlightsLit(flags: ArrayLike<number>, nightBit: number): boolean {
  return (((flags[nightBit >> 5] ?? 0) >>> (nightBit & 31)) & 1) === 1;
}
