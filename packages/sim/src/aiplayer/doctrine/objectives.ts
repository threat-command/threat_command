// What the AI knows about the capturable map structures (docs/components/objective.md; slice O10b of the 2050 objectives AI). Two reads, both from the rules and the world, never from a name:
//
//   objectiveGuns    the structures that will fire on this player by themselves, from `objectiveThreat` (objectives/hostility.ts, the targeting's own rule): an unheld cannon or drone tower, a held one
//                    whose holder is not on this player's side. The abilities rules count them as guns, and `pictureOf` (taps.ts) draws their discs, so a route keeps out of them.
//   capturersNeeded  how many capturers of one kind must press at the same moment for one of them to finish a structure that shoots at it: the structure's weapon against the capturer's armour
//                    and health, over the time the capturer is in reach of it (the walk from where it stands, then the capture or the claim).
//
//   laneExposure     how much of an approach path lies inside those discs, which lane of a target is the least exposed (`approachLabel`, behaviours/index.ts), and the waypoint to stage
//                    at when the nearest one is inside a disc (`teamMoveToApproachPath`). O10c.
//
// A map with no objective structure has none of either: `objectiveGuns` is empty and `capturersNeeded` answers 1 for a structure with no weapon, so a map that has none (Zero Hour,
// 2050 maps of generator 1.8.0) takes no new decision. No random draw; ascending id; no state.

import type { HoldToClaimConfig, SpecialAbilityConfig } from '@threat-command/packs/sim';
import type { HashWriter, ObjectId, ObjectView, SimObject, SpecialPowerDef, Vec2, WeaponDef, World } from '../../contracts';
import { WEAPON_SLOTS } from '../../contracts';
import { weaponsOf } from '../../combat/slots';
import { atan2, cos, hypot, sin } from '../../math/dmath';
import type { LocomotionImpl } from '../../move/locomotion';
import { objectiveConfigOf, objectiveThreat } from '../../objectives/hostility';
import type { ObjectiveReach } from '../../objectives/hostility';
import { boundingCircleRadius } from '../../spatial/geometry';
import { createPathProbe } from '../../path/probe';
import type { PathProbe } from '../../path/probe';
import { persistClasses } from '../../persist/registry';
import { isAlive, isStructure, isUnderConstruction, isUnit } from '../objects';
import type { AiPlayer } from '../player';
import type { TeamInstance } from '../state';
import { closestOnPath, pathWaypoints, shieldHides, walkPath } from '../world';
import { capabilityOf, TICKS_PER_SECOND, weaponCap, weaponShot } from './capability';
import { canPress, dist2, isEngaged, near, pressOf, readySlot } from './kilnShared';
import type { DoctrinePass, PassContext, PassMission } from './passes';
import { enemyObjects, perceives } from './threat';

/** A circle on the map (the same shape as taps.ts's `Disc`). */
export interface ObjectiveDisc { readonly x: number; readonly y: number; readonly r: number }

/** Capturers sent together at a structure that shoots stand within this of each other (world units): they arrive within a second of one another. */
export const CREW_RADIUS = 60;

/** The extra seconds a capture is counted to last: the sim's capture and claim land on a beat, not on the second. */
export const CAPTURE_SLACK_SECONDS = 0.5;

const radiusOf = (o: ObjectView): number => boundingCircleRadius(o.geometry);

// persist: cache - per AiPlayer and tick, rebuilt from the world on a miss; a load makes a new AiPlayer, so it never reads a stale entry
const gunCache = new WeakMap<AiPlayer, { tick: number; guns: readonly ObjectView[] }>();

/** Whether `o` will fire on this player by itself (an objective structure: `objectiveThreat`). The cheap template test comes first, so every other object is one lookup. */
export function isObjectiveGun(ai: AiPlayer, o: ObjectView): boolean {
  if (objectiveConfigOf(o.template) === null || !isStructure(o) || !isAlive(o) || isUnderConstruction(o)) return false;
  return objectiveThreat(ai.w as unknown as World, o as unknown as SimObject, ai.player) !== null;
}

/** The structures that will fire on this player, in id order. Empty on a map with no objective structure. */
export function objectiveGuns(ai: AiPlayer): readonly ObjectView[] {
  const hit = gunCache.get(ai);
  if (hit !== undefined && hit.tick === ai.tick) return hit.guns;
  const guns = [...ai.w.objects()].filter((o) => isObjectiveGun(ai, o)).sort((a, b) => a.id - b.id);
  gunCache.set(ai, { tick: ai.tick, guns });
  return guns;
}

/** The reach of each gun of `objectiveGuns` as a disc: its range, the structure's own radius (the reach is measured between bounding circles) and `margin`. `except`: a structure left out (the one a mission goes to). */
export function hostileGunDiscs(ai: AiPlayer, margin: number, except?: number): ObjectiveDisc[] {
  const out: ObjectiveDisc[] = [];
  for (const o of objectiveGuns(ai)) {
    if (o.id === except) continue;
    const reach = objectiveThreat(ai.w as unknown as World, o as unknown as SimObject, ai.player);
    if (reach !== null) out.push({ x: o.pos.x, y: o.pos.y, r: reach.range + radiusOf(o) + margin });
  }
  return out;
}

/** The weapon the structure fires now: the longest-ranged of the set in use (the one `objectiveThreat` reports). */
function liveWeapon(o: ObjectView): WeaponDef | null {
  const weapons = weaponsOf(o as unknown as SimObject);
  let best: WeaponDef | null = null;
  if (weapons === undefined) return null;
  for (const slot of WEAPON_SLOTS) {
    const def = weapons.def(slot);
    if (def !== null && (best === null || def.range > best.range || (def.range === best.range && def.minRange < best.minRange))) best = def;
  }
  return best;
}

interface Capture {
  /** Seconds the capturer must stand beside the structure. */
  readonly seconds: number;
  /** How close it stands (the gap between bounding circles). */
  readonly touch: number;
}

/** The capturer's own way to take a structure, read from its components: the hold-to-claim (the structure's `claimSeconds`, else the unit's own, over the crews factor), else the infantry capture's preparation. Null: it has none. */
function captureOf(ai: AiPlayer, capturer: ObjectView, structure: ObjectView): Capture | null {
  const claim = capturer.template.components.find((c) => c.type === 'holdToClaim');
  if (claim !== undefined) {
    const cfg = claim.config as unknown as HoldToClaimConfig;
    const own = (objectiveConfigOf(structure.template)?.claimSeconds ?? cfg.seconds);
    const crews = cfg.crewsUpgrade !== '' && ai.w.players[capturer.owner]?.upgrades.has(cfg.crewsUpgrade) === true;
    return { seconds: crews && cfg.crewsFactor > 0 ? own / cfg.crewsFactor : own, touch: cfg.standRange };
  }
  for (const c of capturer.template.components) {
    if (c.type !== 'specialAbility') continue;
    const cfg = c.config as unknown as SpecialAbilityConfig & { preparationTimeTicks?: number };
    const power = cfg.specialPower === null ? undefined : ai.w.content.specialPowers.get(cfg.specialPower);
    if (power?.power !== 'infantryCaptureBuilding') continue;
    return { seconds: (cfg.preparationTimeTicks ?? 0) / TICKS_PER_SECOND, touch: cfg.startAbilityRange };
  }
  return null;
}

/** The capturer's top speed, world units a second (0 when its rules name none). */
function speedOf(ai: AiPlayer, capturer: ObjectView): number {
  const set = capturer.template.locomotorSets?.[0];
  const ref = set?.refs[0];
  const loco = ref === undefined ? undefined : ai.w.content.locomotors?.get(ref);
  return (loco?.speed ?? 0) * TICKS_PER_SECOND;
}

/**
 * How many capturers of `capturer`'s kind must take `structure` together for one to finish it, counting the shots the structure fires while they are in reach.
 *
 *   exposure   the walk from where the capturer stands to its stand point, over the part of it between the structure's range and its minimum range, plus the capture itself unless the stand
 *              point lies inside the minimum range (a gun cannot shoot what is that close). A capturer already inside the minimum range is not shot at all.
 *   shots      one at once, then one every shot interval of the weapon.
 *   deaths     the shots the structure fires while the capturers are in reach, each at one capturer, over what a capturer takes (its health over the shot's damage to its armour).
 *   answer     deaths + 1: the last one stands to the end.
 *
 * A weapon whose shot has a blast kills every capturer standing in it together: a group has no answer to it, the answer is `Infinity`. The count is conservative (the structure kills one unit at a
 * time, with no pause); the sim's own count with the units pressing together is no more than this, which `tests/aiplayer/objectivesAi.test.ts` checks per kind of capturer. A structure that does not fire
 * on the capturer, or a capturer that is never in reach, needs 1.
 */
export function capturersNeeded(ai: AiPlayer, capturer: ObjectView, structure: ObjectView): number {
  const reach = objectiveThreat(ai.w as unknown as World, structure as unknown as SimObject, capturer.owner);
  const weapon = reach === null ? null : liveWeapon(structure);
  const capture = captureOf(ai, capturer, structure);
  if (reach === null || weapon === null || capture === null) return 1;
  const cap = capabilityOf(capturer.template, ai.w.content);
  const armor = cap.armor === null ? undefined : ai.w.content.armors?.get(cap.armor);
  const wc = weaponCap(weapon);
  const shot = weaponShot(wc, armor, cap.infantry ? 'infantry' : 'vehicle');
  if (!(shot > 0) || !(cap.hp > 0)) return 1;
  const dx = capturer.pos.x - structure.pos.x;
  const dy = capturer.pos.y - structure.pos.y;
  const gap = Math.sqrt(dx * dx + dy * dy) - radiusOf(capturer) - radiusOf(structure);
  const standsSafe = capture.touch < reach.minRange;
  const inReach = gap < reach.minRange ? 0 : Math.min(gap, reach.range) - Math.max(capture.touch, reach.minRange);
  const speed = speedOf(ai, capturer);
  // the crew is spread over `CREW_RADIUS`: the last of them walks in that much later, and the structure has been firing at the first all that time
  const walk = inReach > 0 ? (speed > 0 ? (inReach + CREW_RADIUS) / speed : Number.POSITIVE_INFINITY) : 0;
  const exposure = walk + (standsSafe ? 0 : capture.seconds);
  if (!(exposure > 0)) return 1;
  if (weapon.primaryRadius > 0) return Number.POSITIVE_INFINITY;
  const seconds = exposure + CAPTURE_SLACK_SECONDS;
  const interval = Math.max(1, wc.shotTicks) / TICKS_PER_SECOND;
  const shots = Math.floor(seconds / interval) + 1;
  return Math.floor((shots * shot) / cap.hp) + 1;
}

/** The approach path labels a map offers per target (`Center2`, `Flank2`, `Backdoor2`: the role, then the target's start index plus one). */
export const APPROACH_ROLES: readonly string[] = ['Center', 'Flank', 'Backdoor'];

/** A team keeps the lane it was first ordered along for this long after its last order along it (ticks): a wave on the march is never moved to another lane because a structure changed hands. */
export const LANE_MEMO_TICKS = 300 * TICKS_PER_SECOND;

/**
 * A lane replaces the script's only when it has this much less path inside the guns' reach (world units, a few seconds' walk): where every lane is exposed (the centre of a small map), a gain
 * of tens of units is no reason to walk a different, longer way; the script's lane stays, as on a tie.
 */
export const EXPOSURE_TIE = 150;

/**
 * The angle between the gathering points of a hold-to-claim crew on a structure that fires but does not blast (45°). The claim sends each Levy to the same stand radius along
 * its own bearing, so a crew that gathers on one point has its stand points collapsed into one goal cell: the pathfinder spreads the rest outward, and the outermost can land just outside the
 * stand band, where they stand without claiming (a Kiln drone-tower crew stalls at 225/300). A 45° gap on the gathering ring keeps adjacent stand points a unit footprint apart
 * (22.8 units on the 2050 drone tower), so each claims a cell of its own; the fan is capped at a half circle as the crew grows.
 */
export const CLAIM_FAN_STEP = Math.PI / 4;

/** The length of the polyline `points` that lies inside any of `discs`, overlapping discs counted once. */
export function exposedLength(points: readonly Vec2[], discs: readonly ObjectiveDisc[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1] as Vec2;
    const b = points[i] as Vec2;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.sqrt(dx * dx + dy * dy);
    if (!(len > 0)) continue;
    const spans: [number, number][] = [];
    for (const c of discs) {
      // |a + t d - c|^2 <= r^2, t in [0, 1]
      const fx = a.x - c.x;
      const fy = a.y - c.y;
      const qa = dx * dx + dy * dy;
      const qb = 2 * (fx * dx + fy * dy);
      const qc = fx * fx + fy * fy - c.r * c.r;
      const disc = qb * qb - 4 * qa * qc;
      if (disc <= 0) continue;
      const root = Math.sqrt(disc);
      const t0 = Math.max(0, (-qb - root) / (2 * qa));
      const t1 = Math.min(1, (-qb + root) / (2 * qa));
      if (t1 > t0) spans.push([t0, t1]);
    }
    spans.sort((x, y) => x[0] - y[0]);
    let end = 0;
    for (const [t0, t1] of spans) {
      const from = Math.max(t0, end);
      if (t1 > from) total += (t1 - from) * len;
      end = Math.max(end, t1);
    }
  }
  return total;
}

/** Whether the map has an objective structure at all (held, unheld or destroyed-and-gone excluded): without one, no order is changed and no state is kept. */
export function hasObjectives(ai: AiPlayer): boolean {
  for (const o of ai.w.objects()) if (objectiveConfigOf(o.template) !== null && isStructure(o) && isAlive(o)) return true;
  return false;
}

/**
 * The approach path to take to target `target` (the zero-based start index plus one) for a script that named `role` (`Center`): the lane the map offers (`Center{n}`, `Flank{n}`, `Backdoor{n}`)
 * with the least length inside the guns' discs (`hostileGunDiscs`) along the way a team at `mid` goes: the straight leg to the waypoint of the lane nearest it (what a move order does), then the path
 * from there to its end (what a follow order does). The script's own lane wins a tie, and a map with no gun on it never leaves it (so Zero Hour and the maps of generator 1.8.0 take no new
 * decision). This is the choice; `approachLabel` (behaviours/index.ts) makes it once per team and target and keeps it (`TeamInstance.lane`).
 */
export function leastExposedLane(ai: AiPlayer, role: string, target: number, mid: Vec2, margin: number): string {
  const named = `${role}${target}`;
  if (!APPROACH_ROLES.includes(role)) return named;
  const discs = hostileGunDiscs(ai, margin);
  if (discs.length === 0) return named;
  const lanes: { label: string; exposure: number }[] = [];
  for (const r of APPROACH_ROLES) {
    const label = `${r}${target}`;
    const way = closestOnPath(ai.w, label, mid);
    if (way !== undefined) lanes.push({ label, exposure: exposedLength([mid, ...walkPath(ai.w, way)], discs) });
  }
  let best = lanes.find((l) => l.label === named);
  for (const l of lanes) if (best === undefined || l.exposure < best.exposure - EXPOSURE_TIE) best = l;
  return best === undefined ? named : best.label;
}

/** Where a team ordered to stage on `label` goes: the waypoint of it nearest `mid`, or, when that one lies inside a gun's disc, the nearest one outside every disc (the first of them on a tie). Undefined: no such path. */
export function stagingWaypoint(ai: AiPlayer, label: string, mid: Vec2, margin: number): Vec2 | undefined {
  const near = closestOnPath(ai.w, label, mid);
  if (near === undefined) return undefined;
  const discs = hostileGunDiscs(ai, margin);
  const inside = (p: Vec2): boolean => discs.some((c) => (p.x - c.x) * (p.x - c.x) + (p.y - c.y) * (p.y - c.y) <= c.r * c.r);
  if (!inside(near.pos)) return { x: near.pos.x, y: near.pos.y };
  let best: Vec2 | undefined;
  let bestD = Number.POSITIVE_INFINITY;
  for (const wp of pathWaypoints(ai.w, label)) {
    if (inside(wp.pos)) continue;
    const d = (wp.pos.x - mid.x) * (wp.pos.x - mid.x) + (wp.pos.y - mid.y) * (wp.pos.y - mid.y);
    if (d < bestD) {
      bestD = d;
      best = { x: wp.pos.x, y: wp.pos.y };
    }
  }
  return best ?? { x: near.pos.x, y: near.pos.y };
}

// ---- ObjectivePass (O10d) ---------------------------------------------------------------------------------------------------------------------------------------

/** The most capturers one structure may take. Measured on the 2050 rules (`tests/aiplayer/objectivePass.test.ts`): a drone tower needs 3 to 6 of one kind together and the cannon 3 to 5; a faction whose count is above this does not go. */
export const MAX_CREW = 6;
/** A crew gathers this far outside the structure's reach before it presses, so nobody is shot while the rest walk up. */
export const GATHER_MARGIN = 120;
/** A capturer is at its gathering point within this (world units), or idle within `ARRIVE_IDLE`. */
const ARRIVE = 70;
const ARRIVE_IDLE = 100;
/** Five seconds without making headway outside the arrival band, not five seconds from launch. */
const GATHER_STALL_TICKS = 150;
const GATHER_PROGRESS = 2;
/** A crew member that has reached its point waits this long (30 s) for the rest; then the mission ends and it rejoins, so no unit stands idle outside the base for the balance harness's minute. */
const GATHER_WAIT_TICKS = 900;
/** A structure with an armed enemy this close is left alone, and a mission whose structure gets one this close is dropped. */
const DANGER = 300;
/** An armed enemy this close to one of the crew, before it has pressed, drops the mission: it is in a fight on the way. */
const FIGHT = 250;
/** Armed enemies (units or structures) this close to a structure it would take make it too hot to start for. */
const GUARDED = 400;
/** A structure that was dropped, or whose unit's press was refused, is left alone this long (20 s); one that cost the crew a unit, 90 s. */
const COOLDOWN = 600;
const LOSS_COOLDOWN = 2700;
/** The time a crew has to take the structure once it has pressed (60 s). */
const PRESS_TICKS = 1800;
/** The gathering and the walk to it: a share of the walk at the crew's speed, plus slack (50 s). */
const WALK_SHARE = 1.5;
const WALK_SLACK = 1500;
const SCAN_TICKS = 15;
/** A structure no crew could be planned for (a route under another gun, none at all) is not planned again this long (60 s). */
const PLAN_COOLDOWN = 1800;
/** The longest walk a mission may need (the pathfinder's length at the crew's speed, with `WALK_SHARE`): 2 minutes, so a mission ends within the balance harness's mission limit. */
const MAX_WALK_TICKS = 3600;
/** A wave's capturers clear a gun within this of its lane, when the wave is within `CLEAR_REACH` of it. */
const LANE_REACH = 350;
const CLEAR_REACH = 1000;
/** A garrison-clearing unit engages an occupied building this far beyond its garrison-clearing weapon's reach (world units), so it stops before the occupants can fire back. */
const GARRISON_MARGIN = 100;
/** A garrison-clearing mission is dropped after this long (90 s), whatever the building is doing: the unit rejoins its team. */
const GARRISON_TICKS = 2700;
/** The margin added to a gun's reach when a mission checks other guns (the same as taps.ts `GUN_MARGIN`; taps.ts imports this file, so it is repeated rather than imported). */
const LOCAL_MARGIN = 40;

/** What each kind of structure is worth to hold (the role is the structure's own `objective` config), before distance: a thing that pays or builds first. */
const VALUE: Readonly<Record<string, number>> = { solar: 100, factory: 100, droneTower: 70, cannon: 50 };

interface CrewUnit {
  unit: ObjectId;
  /** Where it gathers (a gun) or goes first. */
  gx: number;
  gy: number;
  /** The last progress tick and the best remaining distance on the current path. */
  progress?: { tick: number; best: number | null; pathX: number; pathY: number };
  /** The tick it first stood at its gathering point while the rest of the crew was still coming (it is idle there). */
  waitingSince?: number;
}
interface ObjMission {
  building: ObjectId;
  /** `stand`: sent from base or an idle team; `clear`: detached from a marching wave. */
  kind: string;
  power: string;
  start: number;
  /** The tick the mission is dropped at (moves to the press window when the crew presses). */
  deadline: number;
  /** `gather` (walking to the gathering points) or `press` (pressed; the capture or the claim runs). */
  phase: string;
  /** Who held the structure when the mission began (0: nobody). The mission is over when it changes hands. */
  from: number;
  /** The crew a gun needs together; 1 for a structure that does not shoot. */
  need: number;
  /** Crew members lost so far. */
  lost: number;
  crew: CrewUnit[];
}
interface Shun { id: ObjectId; until: number }
/** O10e: a unit with a garrison-clearing weapon holds on an enemy-occupied building until it is empty. */
interface GarrisonMission { unit: ObjectId; building: ObjectId; start: number; deadline: number }

const holdConfig = (u: ObjectView): HoldToClaimConfig | undefined =>
  u.template.components.find((c) => c.type === 'holdToClaim')?.config as unknown as HoldToClaimConfig | undefined;

/** Only a non-blasting gun's hold-to-claim crew can safely lose a gathering point or a member. */
function usesClaimGather(s: ObjectView, units: readonly ObjectView[]): boolean {
  const weapon = liveWeapon(s);
  return weapon !== null && weapon.primaryRadius === 0 && weapon.secondaryRadius === 0 && units.every((u) => holdConfig(u) !== undefined);
}

/** Can the smaller crew outlast the gun? Each death consumes whole shots (overkill does not carry over). */
function canFinishClaim(ai: AiPlayer, s: ObjectView, units: readonly ObjectView[]): boolean {
  if (units.length === 0) return false;
  const reach = objectiveThreat(ai.w as unknown as World, s as unknown as SimObject, ai.player);
  const weapon = liveWeapon(s);
  if (reach === null || weapon === null) return true;
  const wc = weaponCap(weapon);
  const edge = radiusOf(s);
  let exposureTicks = 0;
  let hitsToKillCrew = 0;
  for (const u of units) {
    const cfg = holdConfig(u) as HoldToClaimConfig;
    const cap = capabilityOf(u.template, ai.w.content);
    const armor = cap.armor === null ? undefined : ai.w.content.armors?.get(cap.armor);
    const shot = weaponShot(wc, armor, cap.infantry ? 'infantry' : 'vehicle');
    if (!(shot > 0)) return true;
    hitsToKillCrew += Math.ceil((u.slots.body?.health ?? cap.hp) / shot);
    // ClaimBoard needs a whole number of scans; the first scan can be a full scan interval after arrival.
    const goal = Math.round((objectiveConfigOf(s.template)?.claimSeconds ?? cfg.seconds) * TICKS_PER_SECOND);
    const crews = cfg.crewsUpgrade !== '' && ai.w.players[u.owner]?.upgrades.has(cfg.crewsUpgrade) === true;
    const factor = crews && cfg.crewsFactor > 0 ? cfg.crewsFactor : 1;
    const holdTicks = Math.ceil(goal / (cfg.scanTicks * factor)) * cfg.scanTicks;
    // HoldToClaimBody.standPoint stops one third of the stand band off the edge. Use the actual firing gap,
    // plus the in-range approach at top speed, not the full crew planner's spread and generic capture slack.
    const distance = hypot(u.pos.x - s.pos.x, u.pos.y - s.pos.y);
    const standOffset = distance <= edge + cfg.standRange ? distance - edge : cfg.standRange / 3;
    const standGap = Math.max(0, standOffset - radiusOf(u));
    const startGap = Math.max(0, distance - edge - radiusOf(u));
    const inReach = Math.max(0, Math.min(reach.range, startGap) - Math.max(reach.minRange, standGap));
    const speed = speedOf(ai, u);
    const walkTicks = inReach === 0 ? 0 : Math.ceil(inReach * TICKS_PER_SECOND / speed);
    exposureTicks = Math.max(exposureTicks, walkTicks + (standGap >= reach.minRange && standGap <= reach.range ? holdTicks : 0));
  }
  const shots = Math.ceil(exposureTicks / Math.max(1, wc.shotTicks)); // one at entry, none after the claim
  return shots < hitsToKillCrew;
}

function hasArrived(c: CrewUnit, u: ObjectView): boolean {
  const point = { x: c.gx, y: c.gy };
  return near(u.pos, point, ARRIVE) || (near(u.pos, point, ARRIVE_IDLE) && (u.slots.ai === undefined || u.slots.ai.isIdle()));
}

/** A detour may head away from the goal; judge motion along its path, not by distance to the gathering point. */
function stalled(c: CrewUnit, u: ObjectView, tick: number, start: number): boolean {
  const progress = c.progress ??= { tick: start, best: null, pathX: 0, pathY: 0 };
  if (hasArrived(c, u)) { progress.tick = tick; progress.best = null; return false; }
  const loco = u.slots.locomotion as LocomotionImpl | undefined;
  const path = loco?.currentPath?.();
  const distance = loco?.distanceToGoal?.() ?? Infinity;
  if (path != null && Number.isFinite(distance)) {
    const x = path.x[0] as number;
    const y = path.y[0] as number;
    // Replanning while stationary is not progress. Compare distances only on the same route origin.
    if (progress.best === null || x !== progress.pathX || y !== progress.pathY) {
      progress.best = distance;
      progress.pathX = x;
      progress.pathY = y;
    } else if (distance <= progress.best - GATHER_PROGRESS) {
      progress.best = distance;
      progress.tick = tick;
    }
  }
  return tick - progress.tick >= GATHER_STALL_TICKS;
}

/** The way a unit takes a structure: the power's id, from its hold-to-claim or its capture ability. Null: the unit has none. */
function capturePowerOf(ai: AiPlayer, u: ObjectView): SpecialPowerDef | null {
  for (const c of u.template.components) {
    let id: string | null = null;
    if (c.type === 'holdToClaim') id = (c.config as unknown as HoldToClaimConfig).specialPower;
    else if (c.type === 'specialAbility') {
      const cfg = c.config as unknown as SpecialAbilityConfig;
      const power = cfg.specialPower === null ? undefined : ai.w.content.specialPowers.get(cfg.specialPower);
      if (power?.power === 'infantryCaptureBuilding' || power?.power === 'stealthCaptureBuilding') id = power.id;
    }
    const def = id === null ? undefined : ai.w.content.specialPowers.get(id);
    if (def !== undefined) return def;
  }
  return null;
}

/** The owner a structure has when nobody is inside it (a garrison hands it to its first occupant meanwhile). */
const baseOwnerOf = (b: ObjectView): number => (b.slots.garrison as unknown as { baseOwner?(): number } | undefined)?.baseOwner?.() ?? b.owner;

const isObjective = (o: ObjectView): boolean => objectiveConfigOf(o.template) !== null && isStructure(o) && isAlive(o) && !isUnderConstruction(o);

/**
 * How many capturers must go together at `structure` for one to finish it. `capturersNeeded` where the structure's shot does not blast; a shell that does (the cannon) kills what it lands on, one
 * capturer per shell when they cross its ring on bearings far enough apart, and nobody once inside the minimum range, where the capture stands: the shells fired while the crew crosses from the
 * edge of the range to the minimum range, plus one. `Infinity` for a blast that cannot be outwalked (no safe place to stand) or a capturer with no speed.
 */
export function crewNeeded(ai: AiPlayer, capturer: ObjectView, structure: ObjectView): number {
  const n = capturersNeeded(ai, capturer, structure);
  if (Number.isFinite(n)) return n;
  const reach = objectiveThreat(ai.w as unknown as World, structure as unknown as SimObject, capturer.owner);
  const weapon = reach === null ? null : liveWeapon(structure);
  const capture = captureOf(ai, capturer, structure);
  if (reach === null || weapon === null || capture === null || !(capture.touch < reach.minRange)) return Number.POSITIVE_INFINITY;
  const cap = capabilityOf(capturer.template, ai.w.content);
  const armor = cap.armor === null ? undefined : ai.w.content.armors?.get(cap.armor);
  const wc = weaponCap(weapon);
  const shot = weaponShot(wc, armor, cap.infantry ? 'infantry' : 'vehicle');
  const speed = speedOf(ai, capturer);
  if (!(speed > 0) || !(shot > 0) || !(cap.hp > 0)) return Number.POSITIVE_INFINITY;
  const seconds = (reach.range - reach.minRange) / speed + CAPTURE_SLACK_SECONDS;
  const interval = Math.max(1, wc.shotTicks) / TICKS_PER_SECOND;
  const shots = Math.floor(seconds / interval) + 1;
  // a shell kills one capturer when it does at least its health, a fraction of one otherwise
  return (shot >= cap.hp ? shots : Math.floor((shots * shot) / cap.hp)) + 1;
}

// persist: derived - a map's path probe, built once from the immutable map on first use
const probes = new WeakMap<object, PathProbe>();

/** The pathfinder's own route for a ground unit from `from` to `to` on the map's terrain (cell centres, the two ends included) and its length, or null when there is none. */
function walkOf(ai: AiPlayer, from: Vec2, to: Vec2): { points: Vec2[]; length: number } | null {
  const map = ai.w.map as object;
  let probe = probes.get(map);
  if (probe === undefined) { probe = createPathProbe(ai.w.map); probes.set(map, probe); }
  const r = probe.search(from, to);
  return r.status === 'found' ? { points: [{ x: from.x, y: from.y }, ...r.points, { x: to.x, y: to.y }], length: r.length } : null;
}

const centroid = (us: readonly { pos: Vec2 }[]): Vec2 => {
  let x = 0;
  let y = 0;
  for (const u of us) { x += u.pos.x; y += u.pos.y; }
  return { x: x / us.length, y: y / us.length };
};

/** Whether `route` is a real route that crosses none of `discs` (the planning's route test). */
function clearOf(route: { points: Vec2[] } | null, discs: readonly ObjectiveDisc[]): route is { points: Vec2[]; length: number } {
  return route !== null && exposedLength(route.points, discs) === 0;
}

/** The point at `r` from `c` on the bearing `theta`. */
const onBearing = (c: Vec2, theta: number, r: number): Vec2 => ({ x: c.x + cos(theta) * r, y: c.y + sin(theta) * r });

export class ObjectivePass implements DoctrinePass {
  readonly name = 'objectives';
  private open: ObjMission[] = [];
  /** Units whose press was refused. */
  private quiet: Shun[] = [];
  /** Structures a mission was dropped on. */
  private shunned: Shun[] = [];
  /** Units clearing a garrisoned building (O10e). */
  private garrison: GarrisonMission[] = [];

  holds(id: ObjectId): boolean {
    return this.open.some((m) => m.crew.some((c) => c.unit === id)) || this.garrison.some((m) => m.unit === id);
  }

  missions(): readonly PassMission[] {
    const out: PassMission[] = [];
    for (const m of this.open) for (const c of m.crew) out.push({ pass: this.name, unit: c.unit, start: m.start });
    for (const m of this.garrison) out.push({ pass: this.name, unit: m.unit, start: m.start });
    return out;
  }

  update(ctx: PassContext): void {
    const ai = ctx.ai;
    this.quiet = this.quiet.filter((c) => c.until > ctx.tick);
    this.shunned = this.shunned.filter((c) => c.until > ctx.tick);
    if (this.open.length > 0) this.advance(ctx);
    if (this.garrison.length > 0) this.advanceGarrison(ctx);
    // Easy and Easiest keep the lone-capturer and lane rules but run no missions (docs/components/ai-doctrine-passes.md)
    if (ai.difficulty === 'easy' || (ctx.tick + ai.player) % SCAN_TICKS !== 0) return;
    this.startGarrisonClear(ctx); // O10e: a town building on the march is a garrison job even on a map with no objective structure
    if (!hasObjectives(ai)) return;
    const unfree = (m: ObjMission): boolean => m.kind === 'stand';
    if (!this.open.some(unfree)) this.startStandalone(ctx);
    this.startClearing(ctx);
  }

  private armedFoes(ctx: PassContext): ObjectView[] {
    const ai = ctx.ai;
    return enemyObjects(ai).filter((o) => perceives(o) && o.containedBy === null && capabilityOf(o.template, ai.w.content).weapons.length > 0);
  }

  /**
   * Whether the armed enemies in `near` stop a running mission. An enemy capturer is the other side of the same race for the structure, not a reason to leave it: two crews that press in the
   * same few seconds would each see the other's units close in and both go home, and nobody would hold it. So the capturers among them count only when there are more of them than the live
   * crew (`crew`), when they win the race and the crew is better away. Anything else armed counts as it always did. (A mission is only started where no armed enemy stands within `GUARDED`.)
   */
  private stopped(ctx: PassContext, near: readonly ObjectView[], crew: number): boolean {
    const racers = near.filter((e) => capturePowerOf(ctx.ai, e) !== null).length;
    return near.length > racers || racers > crew;
  }

  private end(ctx: PassContext, m: ObjMission, shun: number, why = ''): void {
    void why;
    this.open = this.open.filter((x) => x !== m);
    if (shun > 0) this.shunned.push({ id: m.building, until: ctx.tick + shun });
    for (const c of m.crew) {
      const u = ctx.ai.tv.mineById.get(c.unit);
      if (u !== undefined && isAlive(u)) ctx.rejoin(u.id);
    }
  }

  /** Cancel the gather move for a released unit even if it has no team order to rejoin. */
  private stopGathering(ctx: PassContext, crew: readonly CrewUnit[]): void {
    const moving = crew.filter((c) => ctx.ai.tv.mineById.get(c.unit)?.slots.ai?.isIdle() === false);
    if (moving.length > 0) ctx.issue({ type: 'stop', player: ctx.ai.player, objects: moving.map((c) => c.unit) });
  }

  private advance(ctx: PassContext): void {
    const ai = ctx.ai;
    const armed = this.armedFoes(ctx);
    for (const m of [...this.open].sort((a, b) => a.building - b.building || a.start - b.start)) {
      const live = m.crew.filter((c) => { const u = ai.tv.mineById.get(c.unit); return u !== undefined && isAlive(u); });
      m.lost += m.crew.length - live.length;
      m.crew = live;
      const b = ai.w.get(m.building);
      const cost = m.lost > 0 ? LOSS_COOLDOWN : COOLDOWN;
      if (live.length === 0) { this.end(ctx, m, cost, 'dead'); continue; }
      if (b === undefined || !isAlive(b)) { this.end(ctx, m, 0, 'gone'); continue; }
      if (baseOwnerOf(b) === ai.player) { this.end(ctx, m, 0, 'taken'); continue; }
      if (baseOwnerOf(b) !== m.from) { this.end(ctx, m, cost, 'changed-hands'); continue; }
      const refused = live.find((c) => ctx.refused(c.unit));
      if (refused !== undefined) { this.quiet.push({ id: refused.unit, until: ctx.tick + COOLDOWN }); this.end(ctx, m, cost, 'refused'); continue; }
      const units = live.map((c) => ai.tv.mineById.get(c.unit) as ObjectView);
      const atStructure = armed.filter((e) => near(e.pos, b.pos, DANGER));
      const atCrew = m.phase === 'gather' ? armed.filter((e) => units.some((u) => near(e.pos, u.pos, FIGHT))) : [];
      const why = ctx.tick >= m.deadline ? 'time' : this.stopped(ctx, atStructure, live.length) ? 'foe-at-structure' : this.stopped(ctx, atCrew, live.length) ? 'foe-at-crew' : '';
      if (why !== '') {
        this.end(ctx, m, cost, why);
        continue;
      }
      if (m.phase !== 'gather') continue;
      const claimGather = usesClaimGather(b, units);
      let ready = units;
      if (claimGather) {
        const keep = live.filter((c, i) => !stalled(c, units[i] as ObjectView, ctx.tick, m.start));
        ready = keep.map((c) => ai.tv.mineById.get(c.unit) as ObjectView);
        if (keep.length < m.need && !canFinishClaim(ai, b, ready)) {
          this.stopGathering(ctx, live);
          this.end(ctx, m, cost, 'short');
          continue;
        }
        if (keep.length < live.length) {
          if (this.stopped(ctx, atStructure, keep.length) || this.stopped(ctx, atCrew, keep.length)) {
            this.stopGathering(ctx, live);
            this.end(ctx, m, cost, 'foe');
            continue;
          }
          m.crew = keep;
          const dropped = live.filter((c) => !keep.includes(c));
          this.stopGathering(ctx, dropped);
          for (const c of dropped) ctx.rejoin(c.unit);
        }
      } else if (live.length < m.need) { this.end(ctx, m, cost, 'short'); continue; }
      else {
        // a crew that must press together cannot lose a member, and cannot wait on one that is wedged: the rest would stand at their points until the deadline (a Partisan held by an ally
        // that will not step off its cell, Fray v Argent seed 6, the other five idle for over a minute). The wedged one is left out of the next crew for the long cooldown.
        const wedged = live.find((c, i) => stalled(c, units[i] as ObjectView, ctx.tick, m.start));
        if (wedged !== undefined) {
          this.quiet.push({ id: wedged.unit, until: ctx.tick + LOSS_COOLDOWN });
          this.stopGathering(ctx, live);
          this.end(ctx, m, cost, 'stalled');
          continue;
        }
      }
      const here = m.crew.map((c, i) => hasArrived(c, ready[i] as ObjectView));
      if (!here.every((a) => a)) {
        m.crew.forEach((c, i) => { if (!here[i]) delete c.waitingSince; else c.waitingSince ??= ctx.tick; });
        if (m.crew.some((c) => c.waitingSince !== undefined && ctx.tick - c.waitingSince >= GATHER_WAIT_TICKS)) {
          this.stopGathering(ctx, live);
          this.end(ctx, m, cost, 'waited');
        }
        continue;
      }
      if (!this.press(ctx, m, b, ready)) { this.end(ctx, m, cost, 'verdict'); continue; }
      for (const c of m.crew) delete c.progress;
      m.phase = 'press';
      m.deadline = ctx.tick + PRESS_TICKS;
    }
  }

  /** The press of every unit of the crew on the structure, in one tick; false when the sim would refuse it. */
  private press(ctx: PassContext, m: ObjMission, b: ObjectView, units: readonly ObjectView[]): boolean {
    const ai = ctx.ai;
    const def = ai.w.content.specialPowers.get(m.power);
    if (def === undefined) return false;
    if (units.some((u) => ai.w.queries.powerTargetVerdict(ai.player, u, def.id, b) !== null || !readySlot(ai, u, def.id))) return false;
    for (const u of units) ctx.issue(pressOf(ai, u, def, b));
    return true;
  }

  /** Capturers that may leave their post now: free, not in a fight, power ready, not held by another pass; grouped by power id. */
  private freeCapturers(ctx: PassContext, reachable: (u: ObjectView) => boolean): Map<string, ObjectView[]> {
    const ai = ctx.ai;
    const out = new Map<string, ObjectView[]>();
    for (const u of [...ai.tv.mine].sort((a, b) => a.id - b.id)) {
      if (!isUnit(u) || !canPress(u) || isEngaged(u) || this.holds(u.id) || this.quiet.some((c) => c.id === u.id)) continue;
      const def = capturePowerOf(ai, u);
      if (def === null || !readySlot(ai, u, def.id)) continue;
      if (ai.doctrine.abilities.passes.some((p) => p !== this && p.holds(u.id)) || !reachable(u)) continue;
      const list = out.get(def.id);
      if (list === undefined) out.set(def.id, [u]);
      else list.push(u);
    }
    return out;
  }

  /** A neutral structure, or a gun an enemy holds (the only way the AI retakes one that fires on it): the structures a standalone mission goes for. */
  private takeable(ai: AiPlayer, s: ObjectView): boolean {
    const owner = baseOwnerOf(s);
    if (owner === 0) return true;
    // Domination (ways to win): standing still loses, so every objective an enemy holds is worth retaking, not only the guns that fire on us
    return owner !== ai.player && (isObjectiveGun(ai, s) || ai.w.victoryMode === 'domination') && ai.w.relationship(ai.player, owner) === 'enemies';
  }

  /** Domination: an enemy side holds every objective and the clock runs. Retaking one breaks the hold, so it comes first and any free capturer may go. */
  private enemyHolds(ai: AiPlayer): boolean {
    const hold = ai.w.victoryMode === 'domination' ? (ai.w.victory.domination?.() ?? null) : null;
    return hold !== null && ai.w.relationship(ai.player, hold.holder) === 'enemies';
  }

  /** Whether the structure may be started on: nobody's turn, not just dropped, no armed enemy near it, no other gun over it. */
  private open_(ctx: PassContext, s: ObjectView, armed: readonly ObjectView[]): boolean {
    const ai = ctx.ai;
    if (this.open.some((m) => m.building === s.id) || this.shunned.some((c) => c.id === s.id) || shieldHides(ai, s)) return false;
    if (armed.some((e) => near(e.pos, s.pos, GUARDED))) return false;
    const others = hostileGunDiscs(ai, LOCAL_MARGIN, s.id);
    return !others.some((d) => near(s.pos, d, d.r));
  }

  /**
   * The crew for `s` out of `pool` (nearest first, one power): the first group that has as many as `crewNeeded` says and no more than `MAX_CREW`; null when there is none.
   * Gathering points, bearings and the walk's safety come next (`plan`).
   */
  private crewOf(ctx: PassContext, s: ObjectView, pool: Map<string, ObjectView[]>): { power: string; units: ObjectView[]; need: number } | null {
    const ai = ctx.ai;
    let best: { power: string; units: ObjectView[]; need: number } | null = null;
    for (const [power, list] of [...pool].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
      const def = ai.w.content.specialPowers.get(power);
      const sorted = list.filter((u) => def !== undefined && ai.w.queries.powerTargetVerdict(ai.player, u, def.id, s) === null).sort((a, b) => dist2(a.pos, s.pos) - dist2(b.pos, s.pos) || a.id - b.id);
      const lead = sorted[0];
      if (lead === undefined) continue;
      const need = crewNeeded(ai, lead, s);
      if (!(need <= MAX_CREW) || sorted.length < need) continue;
      if (best === null || need < best.need) best = { power, units: sorted.slice(0, need), need };
    }
    return best;
  }

  /**
   * The gathering points of a crew, and how far the farthest has to walk: for a structure that shoots, outside its reach where the route to it enters it (a blast: each on its own bearing, spread
   * across a sixth of the circle either side, so one shell takes one; a hold-to-claim: a fan on the approach side, `fanPlan`), and the structure itself for one that does not. The routes are the
   * pathfinder's own (`walkOf`), not straight lines: a crew is planned only when no route it walks (to the gathering point, and from it to the structure) crosses another gun's reach, and when
   * no unit already stands inside this gun's.
   */
  private plan(ctx: PassContext, s: ObjectView, units: readonly ObjectView[]): { crew: CrewUnit[]; far: number } | null {
    const ai = ctx.ai;
    const others = hostileGunDiscs(ai, LOCAL_MARGIN, s.id);
    const reach = objectiveThreat(ai.w as unknown as World, s as unknown as SimObject, units[0]?.owner ?? ai.player);
    if (reach === null) {
      let far = 0;
      for (const u of units) {
        const r = walkOf(ai, u.pos, s.pos);
        if (!clearOf(r, others)) return null;
        far = Math.max(far, r.length);
      }
      return { crew: units.map((u) => ({ unit: u.id, gx: s.pos.x, gy: s.pos.y })), far };
    }
    const blast = (liveWeapon(s)?.primaryRadius ?? 0) > 0;
    const ring = reach.range + radiusOf(s) + GATHER_MARGIN;
    if (units.some((u) => dist2(u.pos, s.pos) < (ring - GATHER_MARGIN + LOCAL_MARGIN) * (ring - GATHER_MARGIN + LOCAL_MARGIN))) return null;
    const lead = walkOf(ai, (units[0] as ObjectView).pos, s.pos);
    if (lead === null) return null;
    let entry: Vec2 | null = null;
    for (let i = 1; i < lead.points.length && entry === null; i++) {
      const a = lead.points[i - 1] as Vec2;
      const b = lead.points[i] as Vec2;
      const da = hypot(a.x - s.pos.x, a.y - s.pos.y);
      const db = hypot(b.x - s.pos.x, b.y - s.pos.y);
      if (da >= ring && db < ring) { const t = (da - ring) / (da - db); entry = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }; }
    }
    if (entry === null) return null;
    const theta0 = atan2(entry.y - s.pos.y, entry.x - s.pos.x);
    if (units.length > 1 && usesClaimGather(s, units)) return this.fanPlan(ai, s, units, theta0, ring, entry, others, reach);
    const step = units.length > 1 && blast ? Math.min(Math.PI / 6, (Math.PI / 3) / (units.length - 1)) : 0;
    // the crew's own side first, then turned either side: a point is taken when it is clear ground, the way to it and from it to the structure cross no other gun, and the way in is short
    for (const turn of step === 0 ? [0] : [0, 1, -1, 2, -2]) {
      const base = theta0 + turn * (Math.PI / 12);
      const order = [...units].sort((a, b) => ((a.pos.x - s.pos.x) * sin(base) - (a.pos.y - s.pos.y) * cos(base)) - ((b.pos.x - s.pos.x) * sin(base) - (b.pos.y - s.pos.y) * cos(base)) || a.id - b.id);
      const crew: CrewUnit[] = [];
      let far = 0;
      let ok = true;
      for (let i = 0; i < order.length && ok; i++) {
        const u = order[i] as ObjectView;
        const q = step === 0 ? entry : onBearing(s.pos, base + (i - (order.length - 1) / 2) * step, ring);
        const out = walkOf(ai, u.pos, q);
        const inn = step === 0 && turn === 0 && i > 0 ? lead : walkOf(ai, q, s.pos);
        if (!clearOf(out, others) || !clearOf(inn, others) || others.some((d) => near(q, d, d.r)) || (step > 0 && inn.length > 1.6 * ring)) { ok = false; break; }
        crew.push({ unit: u.id, gx: q.x, gy: q.y });
        far = Math.max(far, out.length);
      }
      if (ok) return { crew, far };
    }
    return null;
  }

  /** Give each member its own reachable bearing, then the nearest alternative, then the old shared point. */
  private fanPlan(ai: AiPlayer, s: ObjectView, units: readonly ObjectView[], theta: number, ring: number, shared: Vec2, others: readonly ObjectiveDisc[], reach: ObjectiveReach): { crew: CrewUnit[]; far: number } | null {
    const step = Math.min(CLAIM_FAN_STEP, Math.PI / (units.length - 1));
    const sn = sin(theta);
    const cs = cos(theta);
    const along = (u: ObjectView): number => (u.pos.y - s.pos.y) * cs - (u.pos.x - s.pos.x) * sn;
    const order = [...units].sort((a, b) => along(a) - along(b) || a.id - b.id);
    // Try the assigned point first; the rotations give deterministic alternatives without taking a neighbour's point first.
    const turns = [0, 1, -1, 2, -2];
    const own = { x: s.pos.x, y: s.pos.y, r: reach.range + radiusOf(s) + LOCAL_MARGIN };
    const gatherDiscs = [...others, own];
    const approaches = new Map<string, boolean>();
    const tryPoint = (u: ObjectView, q: Vec2, gatherDiscs: readonly ObjectiveDisc[], approaches: Map<string, boolean>): number | null => {
      const out = ai.w.queries.previewMove(u, { x: Math.round(q.x), y: Math.round(q.y) });
      // Move adjustment may snap nearby, but a partial route or one ending outside normal arrival does not qualify.
      if (out === null || out.partial || !near(out.goal, q, ARRIVE) || exposedLength(out.nodes, gatherDiscs) > 0) return null;
      const end = out.goal;
      const key = `${end.x},${end.y}`;
      let safe = approaches.get(key);
      if (safe === undefined) {
        safe = !gatherDiscs.some((d) => near(end, d, d.r)) && clearOf(walkOf(ai, end, s.pos), others);
        approaches.set(key, safe);
      }
      if (!safe) return null;
      let length = 0;
      for (let i = 1; i < out.nodes.length; i++) {
        const a = out.nodes[i - 1] as Vec2;
        const b = out.nodes[i] as Vec2;
        length += hypot(b.x - a.x, b.y - a.y);
      }
      return length;
    };
    const crew: CrewUnit[] = [];
    const assigned: Vec2[] = [];
    let far = 0;
    for (const [i, u] of order.entries()) {
      const bearing = theta + (i - (order.length - 1) / 2) * step;
      const points = turns.map((turn) => onBearing(s.pos, bearing + turn * (Math.PI / 12), ring));
      // Remaining original fan points are also candidates when this member cannot get to its side of the fan.
      const indices = order.map((_, j) => j).filter((j) => j !== i).sort((a, b) => Math.abs(a - i) - Math.abs(b - i) || a - b);
      for (const j of indices) points.push(onBearing(s.pos, theta + (j - (order.length - 1) / 2) * step, ring));
      for (const q of [...points.filter((p) => !assigned.some((a) => near(a, p, ARRIVE))), shared]) {
        const length = tryPoint(u, q, gatherDiscs, approaches);
        if (length === null) continue;
        assigned.push(q);
        crew.push({ unit: u.id, gx: q.x, gy: q.y });
        far = Math.max(far, length);
        break;
      }
    }
    // A member with no route at all is never sent or reserved. The remaining crew must be viable.
    if (crew.length < units.length && !canFinishClaim(ai, s, units.filter((u) => crew.some((c) => c.unit === u.id)))) return null;
    return { crew, far };
  }

  private launch(ctx: PassContext, s: ObjectView, kind: string, c: { power: string; units: ObjectView[]; need: number }): boolean {
    const ai = ctx.ai;
    const planned = this.plan(ctx, s, c.units);
    if (planned === null) { this.shunned.push({ id: s.id, until: ctx.tick + PLAN_COOLDOWN }); return false; }
    const { crew, far } = planned;
    const speed = Math.min(...c.units.map((u) => speedOf(ai, u)).filter((v) => v > 0));
    if (!(speed > 0) || !Number.isFinite(speed)) return false;
    const walk = Math.ceil((far / speed) * TICKS_PER_SECOND * WALK_SHARE);
    // a walk that cannot end inside the mission's budget is not begun
    if (walk > MAX_WALK_TICKS) { this.shunned.push({ id: s.id, until: ctx.tick + PLAN_COOLDOWN }); return false; }
    const shoots = objectiveThreat(ai.w as unknown as World, s as unknown as SimObject, c.units[0]?.owner ?? ai.player) !== null;
    const m: ObjMission = { building: s.id, kind, power: c.power, start: ctx.tick, deadline: ctx.tick + walk + WALK_SLACK, phase: shoots ? 'gather' : 'press', from: baseOwnerOf(s), need: shoots ? c.need : 1, lost: 0, crew };
    if (!shoots) {
      if (!this.press(ctx, m, s, c.units)) return false;
      m.deadline = ctx.tick + walk + PRESS_TICKS;
    } else for (const w of crew) ctx.issue({ type: 'move', player: ai.player, objects: [w.unit], to: { x: Math.round(w.gx), y: Math.round(w.gy) } });
    this.open.push(m);
    return true;
  }

  /** Where the AI's own base lies: the middle of its structures that are not the map's. */
  private baseOf(ctx: PassContext): Vec2 | null {
    const own = ctx.ai.tv.mine.filter((o) => isStructure(o) && objectiveConfigOf(o.template) === null);
    return own.length === 0 ? null : centroid(own);
  }

  /** One mission at a time for the best-value neutral structure a free crew can take safely, from units in no team or in an idle one. */
  private startStandalone(ctx: PassContext): void {
    const ai = ctx.ai;
    const rush = this.enemyHolds(ai);
    const pool = this.freeCapturers(ctx, (u) => { const t = ai.teams.teamOf(u.id); return rush || t === null || ai.teams.isIdle(t); });
    if (pool.size === 0) return;
    const home = this.baseOf(ctx);
    const armed = this.armedFoes(ctx);
    const ranked: { s: ObjectView; score: number }[] = [];
    for (const s of ai.w.objects()) {
      if (!isObjective(s) || !this.takeable(ai, s) || !this.open_(ctx, s, armed)) continue;
      const role = objectiveConfigOf(s.template)?.role ?? '';
      const away = home === null ? 0 : hypot(s.pos.x - home.x, s.pos.y - home.y);
      ranked.push({ s, score: ((VALUE[role] ?? 0) * 1000) / (1000 + away) * (rush && baseOwnerOf(s) !== 0 ? 10 : 1) });
    }
    ranked.sort((a, b) => b.score - a.score || a.s.id - b.s.id);
    for (const { s, score } of ranked) {
      if (!(score > 0)) continue;
      const c = this.crewOf(ctx, s, pool);
      if (c !== null && this.launch(ctx, s, 'stand', c)) return;
    }
  }

  /** A gun within `LANE_REACH` of a marching wave's lane is taken by capturers detached from the wave; it keeps marching and draws the fire. */
  private startClearing(ctx: PassContext): void {
    const ai = ctx.ai;
    const guns = objectiveGuns(ai);
    if (guns.length === 0) return;
    const armed = this.armedFoes(ctx);
    const teams = new Map<TeamInstance, ObjectView[]>();
    const pool = this.freeCapturers(ctx, (u) => {
      const t = ai.teams.teamOf(u.id);
      return t !== null && !ai.teams.isIdle(t) && !ai.teams.membersOf(t).some((o) => isEngaged(o));
    });
    for (const list of pool.values()) for (const u of list) { const t = ai.teams.teamOf(u.id); if (t !== null) teams.set(t, [...(teams.get(t) ?? []), u]); }
    for (const [team, members] of [...teams].sort((a, b) => (a[1][0]?.id ?? 0) - (b[1][0]?.id ?? 0))) {
      if (team.lane === undefined || this.open.some((m) => m.kind === 'clear' && m.crew.some((c) => members.some((u) => u.id === c.unit)))) continue;
      const bodies = ai.teams.membersOf(team).filter((o) => isUnit(o));
      if (bodies.length === 0) continue;
      const mid = centroid(bodies);
      const way = closestOnPath(ai.w, team.lane.label, mid);
      if (way === undefined) continue;
      const line = [mid, ...walkPath(ai.w, way)];
      for (const g of guns) {
        if (!this.open_(ctx, g, armed) || !near(mid, g.pos, CLEAR_REACH)) continue;
        const reach = objectiveThreat(ai.w as unknown as World, g as unknown as SimObject, ai.player);
        if (reach === null || near(mid, g.pos, reach.range + radiusOf(g))) continue;
        if (!(lineDistance(line, g.pos) <= LANE_REACH)) continue;
        const mine = new Map<string, ObjectView[]>();
        for (const [power, list] of pool) { const own = list.filter((u) => members.includes(u)); if (own.length > 0) mine.set(power, own); }
        const c = this.crewOf(ctx, g, mine);
        if (c !== null && this.launch(ctx, g, 'clear', c)) break;
      }
    }
  }

  /** The reach of the unit's garrison-clearing weapon, from its live rules: 0 when it has none. The damage type is the key, never a unit or weapon name. */
  private clearRange(ai: AiPlayer, u: ObjectView): number {
    let range = 0;
    for (const w of capabilityOf(u.template, ai.w.content).weapons) {
      if (w.damageType === 'killGarrisoned' && w.hitsStructure && w.range > range) range = w.range;
    }
    return range;
  }

  private endGarrison(ctx: PassContext, m: GarrisonMission): void {
    this.garrison = this.garrison.filter((x) => x !== m);
    const u = ctx.ai.tv.mineById.get(m.unit);
    if (u !== undefined && isAlive(u)) ctx.rejoin(u.id);
  }

  /** Hold each unit on its building until the building is empty, gone, ours or the mission's time is up; an idle unit is sent back at it. */
  private advanceGarrison(ctx: PassContext): void {
    const ai = ctx.ai;
    for (const m of [...this.garrison].sort((a, b) => a.unit - b.unit)) {
      const u = ai.tv.mineById.get(m.unit);
      if (u === undefined || !isAlive(u) || ctx.refused(m.unit)) { this.endGarrison(ctx, m); continue; }
      const b = ai.w.get(m.building);
      if (b === undefined || !isAlive(b) || (b.slots.garrison?.count() ?? 0) === 0 || b.owner === ai.player || ctx.tick >= m.deadline) { this.endGarrison(ctx, m); continue; }
      const range = this.clearRange(ai, u);
      if (range > 0 && (u.slots.ai === undefined || u.slots.ai.isIdle()) && dist2(u.pos, b.pos) <= (range + GARRISON_MARGIN) * (range + GARRISON_MARGIN)) {
        ctx.issue({ type: 'attackObject', player: ai.player, objects: [u.id], target: b.id });
      }
    }
  }

  /**
   * A perceived building an enemy occupies, within this unit's garrison-clearing weapon plus `GARRISON_MARGIN`, gets an `attackObject` from the nearest such unit that has no mission. The unit is
   * held (`holds`) until the building is empty. This is O10e: a wave following its lane does not acquire a town building by itself, and the occupants shoot out at the passing infantry.
   */
  private startGarrisonClear(ctx: PassContext): void {
    const ai = ctx.ai;
    const gunners: ObjectView[] = [];
    for (const u of [...ai.tv.mine].sort((a, b) => a.id - b.id)) {
      if (!canPress(u) || isEngaged(u) || this.holds(u.id) || this.clearRange(ai, u) <= 0) continue;
      if (ai.doctrine.abilities.passes.some((p) => p !== this && p.holds(u.id))) continue;
      gunners.push(u);
    }
    if (gunners.length === 0) return;
    const buildings = enemyObjects(ai)
      .filter((o) => isStructure(o) && perceives(o) && !shieldHides(ai, o) && (o.slots.garrison?.count() ?? 0) > 0 && o.owner !== ai.player && ai.w.relationship(ai.player, o.owner) === 'enemies')
      .sort((a, b) => a.id - b.id);
    if (buildings.length === 0) return;
    for (const u of gunners) {
      const range = this.clearRange(ai, u);
      let best: ObjectView | null = null;
      let bestD = Number.POSITIVE_INFINITY;
      for (const b of buildings) {
        if (this.garrison.some((m) => m.building === b.id)) continue;
        const d = dist2(u.pos, b.pos);
        if (d > (range + GARRISON_MARGIN) * (range + GARRISON_MARGIN) || d >= bestD) continue;
        best = b;
        bestD = d;
      }
      if (best === null) continue;
      ctx.issue({ type: 'attackObject', player: ai.player, objects: [u.id], target: best.id });
      this.garrison.push({ unit: u.id, building: best.id, start: ctx.tick, deadline: ctx.tick + GARRISON_TICKS });
    }
  }

  writeHash(h: HashWriter): void {
    if (this.open.length === 0 && this.quiet.length === 0 && this.shunned.length === 0 && this.garrison.length === 0) return;
    h.u32(this.open.length);
    for (const m of [...this.open].sort((a, b) => a.building - b.building || a.start - b.start)) {
      h.u32(m.building);
      h.i32(m.start);
      h.i32(m.deadline);
      h.u32(m.from);
      h.u32(m.need);
      h.u32(m.lost);
      h.u32(m.phase === 'gather' ? 0 : 1);
      h.u32(m.kind === 'stand' ? 0 : 1);
      // the press power and the exact gathering point: `advance` asks `powerTargetVerdict` for `power` and measures arrival against the exact `gx`/`gy`, so a
      // changed power or a point moving inside the rounded unit could end the mission differently without the controller hash naming it (a missing field reads as '')
      h.str(m.power ?? '');
      h.u32(m.crew.length);
      for (const c of m.crew) {
        h.u32(c.unit); h.f64(c.gx); h.f64(c.gy);
        if (c.waitingSince !== undefined) { h.str('gather-wait'); h.i32(c.waitingSince); }
        if (c.progress !== undefined) {
          h.str('gather-progress');
          h.i32(c.progress.tick);
          h.f64(c.progress.best ?? -1);
          h.f64(c.progress.pathX);
          h.f64(c.progress.pathY);
        }
      }
    }
    h.u32(this.quiet.length);
    for (const c of this.quiet) { h.u32(c.id); h.i32(c.until); }
    h.u32(this.shunned.length);
    for (const c of this.shunned) { h.u32(c.id); h.i32(c.until); }
    h.u32(this.garrison.length);
    for (const m of [...this.garrison].sort((a, b) => a.unit - b.unit)) { h.u32(m.unit); h.u32(m.building); h.i32(m.start); h.i32(m.deadline); }
  }
}
persistClasses(ObjectivePass);

/** The distance from `p` to the polyline. */
function lineDistance(line: readonly Vec2[], p: Vec2): number {
  let best = Number.POSITIVE_INFINITY;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1] as Vec2;
    const b = line[i] as Vec2;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l2 = dx * dx + dy * dy;
    const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
    best = Math.min(best, hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy)));
  }
  return best;
}
