// Skirmish start (plan 3.9, 6.13, docs/components/setup.md). EA `GameLogic::startNewGame` -> `placeNetworkBuildingsForPlayer`
// (GameLogic.cpp:548-610):
//   1. the player's start building goes at the waypoint `Player_<n>_Start`, at ground height;
//   2. the unit anchor is the building's position moved half its bounding-sphere radius toward -y, or the waypoint
//      `Player_<n>_Rally` when the map has one;
//   3. each starting unit is placed by `findPositionAround` in the ring 0.7 - 1.3 x the building's bounding-sphere radius around
//      the anchor (a unit that finds no place is skipped, as in EA);
//   4. every created object runs its create modules' `onBuildComplete` (`placeObjectAtPosition`).
// Start money and the enemy relations are part of the game setup (`PlayerSetup`): `skirmishPlayerSetups` builds them.

import type { Geometry, ObjectId, PlayerIndex, PlayerSetup, SimContent, SimObject, Vec3, World } from '../contracts';
import { PI, cos, hypot, sin } from '../math/dmath';
import { geomCollides } from '../construction/geom';
import { hasStatus } from '../core/status';
import { gridAngleOf } from '../aiplayer/base/rotation';
import { findPositionAround } from '../spatial/findPosition';
import { boundingSphereRadius } from '../spatial/geometry';

export interface SkirmishPlayerSpec {
  player: PlayerIndex;
  /** Ruleset faction id (`zh.FactionAmerica`); its `startingBuilding` and `startingUnits` are created. */
  faction: string;
  /** 1-based start position: the waypoint `player<start>Start`. */
  start: number;
  /** A player with no base (a mission's commando game): nothing is placed for it, and its entry in the result is `{ building: null, units: [] }`, so the indexes still line up. Absent changes nothing. */
  bare?: true;
}

export interface SkirmishStart {
  player: PlayerIndex;
  building: ObjectId | null;
  /** In creation order. */
  units: ObjectId[];
}

/** The ring the starting units are placed in, as fractions of the start building's bounding-sphere radius (GameLogic.cpp:586-587). */
export const START_UNIT_RING = { min: 0.7, max: 1.3 } as const;

/** The start ring of a start building: its bounding-sphere radius, the ring around the anchor, and how far south of the start the anchor lies. */
export function startRingOf(g: Geometry): { radius: number; min: number; max: number; anchorDy: number } {
  const radius = boundingSphereRadius(g);
  return { radius, min: radius * START_UNIT_RING.min, max: radius * START_UNIT_RING.max, anchorDy: -radius / 2 };
}

const norm = (s: string): string => s.toLowerCase().replace(/_/g, '');

function waypoint(world: World, name: string): Vec3 | undefined {
  const want = norm(name);
  return world.map.waypoints.find((w) => norm(w.name) === want)?.pos;
}

function groundPos(world: World, x: number, y: number): Vec3 {
  return { x, y, z: world.services.terrain.heightAt(x, y) };
}

/** True when `pos` is a usable answer for a ring around `center`: a stub that returns the centre itself is not. */
function inRing(center: Vec3, pos: Vec3, min: number, max: number): boolean {
  const d = hypot(pos.x - center.x, pos.y - center.y);
  return d >= min * 0.999 && d <= max * 1.001;
}

/**
 * The first ring position that is dry and clear of other objects, scanned in 15 degree steps from +x at the middle radius.
 * Only used when `findPositionAround` gives no usable answer (it is a stub until the construction package lands), so a start
 * never stacks its units on one point.
 */
function scanRing(world: World, center: Vec3, min: number, max: number, clearance: number, turn = 0): Vec3 | null {
  const r = (min + max) / 2;
  for (let step = 0; step < 24; step++) {
    const a = (step * 15 * PI) / 180 + turn;
    const p = groundPos(world, center.x + cos(a) * r, center.y + sin(a) * r);
    if (world.services.terrain.isUnderWater(p.x, p.y)) continue;
    if (world.services.partition.inRange(p, clearance, 'boundingCircle2d').length > 0) continue;
    return p;
  }
  return null;
}

/**
 * True when a unit of `geometry` standing at `where` would overlap another object's footprint. `findPositionAround` probes with a sphere of radius 5 (as EA does), so a dozer
 * can be put with its centre clear of the start building and its box still inside it; the pathfinder then sees the unit standing in blocked cells and never moves it
 * (Tournament Plains, USA start: the dozer stood 7.5 units into the command centre for good).
 */
function overlapsOthers(world: World, where: Vec3, geometry: Geometry): boolean {
  const near = world.services.partition.inRange({ x: where.x, y: where.y, z: 0 }, boundingSphereRadius(geometry), 'boundingCircle2d');
  for (const o of near) {
    if (hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'noCollisions') || o.containedBy !== null) continue;
    if (geomCollides(where.x, where.y, geometry, 0, o.pos.x, o.pos.y, o.geometry, o.yaw)) return true;
  }
  return false;
}

/**
 * The ring position for one start unit: EA's `findPositionAround` (a sample passes when a sphere of radius 5 is clear), and when the answer leaves the unit's own footprint overlapping
 * something, the same walk with the unit's footprint as the probe from a fixed start angle (no logic rng draw), so only a start that needed the retry differs from EA's answer.
 */
function startPosition(world: World, anchor: Vec3, min: number, max: number, geometry: Geometry, turn: number | null): Vec3 | null {
  const first = findPositionAround(world, anchor, { minRadius: min, maxRadius: max, surfaces: ['ground'], noObjectOverlap: true, ...(turn === null ? {} : { startAngle: turn }) });
  if (first !== null && inRing(anchor, first, min, max) && !overlapsOthers(world, first, geometry)) return first;
  const again = findPositionAround(world, anchor, { minRadius: min, maxRadius: max, surfaces: ['ground'], noObjectOverlap: true, startAngle: turn ?? 0, probe: geometry });
  return again !== null && inRing(anchor, again, min, max) ? again : null;
}

/** Places each player's start building and starting units. Players are processed in the order given. */
export function startSkirmish(world: World, players: readonly SkirmishPlayerSpec[]): SkirmishStart[] {
  const out: SkirmishStart[] = [];
  for (const spec of players) {
    const faction = world.content.factions.get(spec.faction);
    if (faction === undefined) throw new Error(`startSkirmish: unknown faction "${spec.faction}"`);
    if (spec.bare === true) { out.push({ player: spec.player, building: null, units: [] }); continue; }
    const start = waypoint(world, `player${spec.start}Start`);
    if (start === undefined) throw new Error(`startSkirmish: map ${world.map.id} has no start position ${spec.start} (waypoint Player_${spec.start}_Start)`);
    if (faction.startingBuilding === null) { out.push({ player: spec.player, building: null, units: [] }); continue; }

    // A ruleset that turns the AI's base to face the enemy (`rotateSkirmishBases`) turns the starting units the same way: the anchor offset and the ring's first angle follow the
    // start's grid angle (no rng draw), so two opposite starts of a point-symmetric map get point-mirrored units. The HQ and the units face that way too, so a door opens toward the
    // same part of the base at both starts. Off (Zero Hour), everything stands as EA puts it.
    const turn = world.content.gameData.ai.rotateBases ? gridAngleOf(start, world.map.fullExtent) : null;
    const building = world.create(faction.startingBuilding, spec.player, groundPos(world, start.x, start.y), turn ?? 0);
    world.buildComplete(building);

    const { min, max, anchorDy } = startRingOf(building.geometry);
    const rally = waypoint(world, `Player_${spec.start}_Rally`);
    const dx = turn === null ? 0 : -anchorDy * sin(turn);
    const dy = turn === null ? anchorDy : anchorDy * cos(turn);
    const anchor = rally !== undefined ? groundPos(world, rally.x, rally.y) : groundPos(world, start.x + dx, start.y + dy);
    const units: ObjectId[] = [];
    for (const id of faction.startingUnits) {
      const template = world.content.template(id);
      if (template === undefined) throw new Error(`startSkirmish: faction ${spec.faction} starts with unknown template "${id}"`);
      let where = startPosition(world, anchor, min, max, template.geometry, turn);
      if (where === null) where = scanRing(world, anchor, min, max, boundingSphereRadius(template.geometry) + 1, turn ?? 0);
      if (where === null) continue; // EA: "Could not find position"
      const unit: SimObject = world.create(id, spec.player, groundPos(world, where.x, where.y), turn ?? 0);
      world.buildComplete(unit);
      units.push(unit.id);
    }
    out.push({ player: spec.player, building: building.id, units });
  }
  return out;
}

export interface SkirmishSlot {
  index: PlayerIndex;
  faction: string;
  color: number;
  type?: 'human' | 'computer';
  /**
   * Player upgrades the player owns from tick 0 (ruleset ids; `PlayerSetup.upgrades`). A game's skirmish modes are granted this way: the sim names no mode, the content names the upgrade the faction data hangs
   * its bonuses on. Absent or empty adds nothing, so a game without it builds the same players (and hashes the same) as before.
   */
  upgrades?: readonly string[];
}

/**
 * The `PlayerSetup`s of a skirmish: start money (`GameData.defaultStartingCash` unless `startingCash` is given; a faction's own
 * `startMoney` is added, stock 0) and every player an enemy of every other.
 */
export function skirmishPlayerSetups(content: SimContent, slots: readonly SkirmishSlot[], startingCash?: number): PlayerSetup[] {
  const cash = startingCash ?? content.gameData.defaultStartingCash;
  return slots.map((s) => {
    const faction = content.factions.get(s.faction);
    return {
    index: s.index,
    faction: s.faction,
    color: s.color,
    type: s.type ?? 'human',
    money: cash + (faction?.startMoney ?? 0),
    relations: slots.filter((o) => o.index !== s.index).map((o) => ({ with: o.index, relation: 'enemies' as const })),
    ...(s.upgrades === undefined || s.upgrades.length === 0 ? {} : { upgrades: [...s.upgrades] }),
    };
  });
}
