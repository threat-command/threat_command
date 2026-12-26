// The Fray wreck wall (FI-5g piece G4, docs/plans/2050-faction-identity.md section 6 "Wreck walls"; the engine is scrap/tow.ts, docs/components/wreck-tow.md). Under the Defensive grant
// the AI's Tinkers drag wrecks into a line across the approach from its headquarters to the nearest enemy headquarters, with a gate of `TOW_GATE` in front of its base defence, so that
// vehicles are blocked and infantry get cover. Own vehicles drive out through the gate; enemy vehicles funnel into the defence.
//
// The line is computed once per pair of headquarters: perpendicular to the axis between them, at the largest bounding radius of the AI's own structures + `TOW_HQ_OFFSET` from its
// headquarters, toward the enemy. Two wings of up to `TOW_WING` wrecks grow outward from the gate: each next wreck sits against the last one's edge plus `TOW_GAP`, so vehicles cannot
// pass between them (FF-3 measured lanes passing at 26 and failing at 20). A wreck hangs `gap` behind its Tinker in the Tinker's yaw, so the Tinker is driven to the slot plus `u * d`
// (u: the axis toward the enemy, d: the distance the engine hangs the wreck at) and releases it there. A refused release steps the Tinker `TOW_STEP` further along `u`, up to
// `TOW_TRIES` times, then the other wing is tried.
//
// Plain data and arithmetic only: the line and the tow are saved and hashed by the doctrine (abilities.ts). No random draw, no trigonometry.

import type { ObjectId, Vec2 } from '../../contracts';

/** The gate between the two wings: its width (world units). */
export const TOW_GATE = 60;
/** Wrecks per wing. */
export const TOW_WING = 3;
/** The clear distance between two wrecks of a wing, edge to edge. */
export const TOW_GAP = 4;
/** How far a refused release steps the Tinker further along the axis. */
export const TOW_STEP = 10;
/** Release attempts at one slot before the other wing is tried. */
export const TOW_TRIES = 3;
/** The line sits this far beyond the largest structure of the AI from its headquarters (on top of that structure's bounding radius). */
export const TOW_HQ_OFFSET = 80;
/** A wreck is towed only within this distance of the AI's headquarters. */
export const TOW_WRECK_RANGE = 700;
/** A wreck is towed only while it has this many ticks to live (60 s). */
export const TOW_MIN_LIFE_TICKS = 60 * 30;
/** A tow that has run this long is given up (2 minutes). */
export const TOW_MAX_TICKS = 3600;
/** A Tinker that has not hitched its wreck within this long has failed the tow (30 s). */
export const TOW_FETCH_TICKS = 900;
/** A Tinker within this distance of its approach point has arrived. */
export const TOW_ARRIVE = 40;
/** A Tinker within this distance of its drop point has arrived there, and releases the wreck. */
export const TOW_SPOT_ARRIVE = 5;
/** The Tinker starts its drive this far on the base side of the slot, so the wreck comes in square to the line. */
export const TOW_BACK = 60;

/** The wall line of one pair of headquarters: where it is, its axis, and how far each wing has grown. Plain data, saved and hashed. */
export interface WallLine {
  readonly own: ObjectId;
  readonly enemy: ObjectId;
  /** The centre of the gate. */
  readonly c: Vec2;
  /** The axis toward the enemy, and the line's direction across it. */
  readonly u: Vec2;
  readonly p: Vec2;
  /** The outer edge of each wing's last wreck, as a distance from the gate's centre along `p` (starts at the gate's half-width). `side` +1 is the right wing. */
  edge: { left: number; right: number };
  /** Wrecks placed on each wing. */
  count: { left: number; right: number };
}

/** One tow: a Tinker takes a wreck to a slot of the line. Plain data, saved and hashed. */
export interface TowMission {
  readonly tinker: ObjectId;
  readonly wreck: ObjectId;
  /** `fetch`: the Tinker walks to the wreck and hitches it. `carry`: it drives to the drop point. `place`: it has ordered the release. */
  state: 'fetch' | 'carry' | 'place';
  /** In `carry`: `approach` (drive to the approach point on the base side) then `drive` (on the axis to `spot`). */
  phase: 'approach' | 'drive';
  /** Every wing is refused: the wreck is let go where it hangs, and the Tinker steps on each refusal (no slot is wanted). */
  dropping: boolean;
  /** The wing this wreck goes on (+1 right, -1 left). */
  side: 1 | -1;
  /** Refused releases at the current slot. */
  tries: number;
  /** The other wing has been tried. */
  switched: boolean;
  /** The tick the state was entered, and the tick the tow began. */
  since: number;
  readonly start: number;
  /** The wreck's half-width across the line, and how far ahead of the slot the Tinker's drop point lies (the engine's hang distance). */
  readonly half: number;
  readonly ahead: number;
  /** The point the Tinker drives to first, and the point it releases the wreck at. */
  approach: Vec2;
  spot: Vec2;
}

/** A wreck's half-width across the line when it hangs along the axis: a box is its minor radius, a round object its major one. */
export function halfAcross(geometry: { shape: string; majorRadius: number; minorRadius: number }): number {
  return geometry.shape === 'box' ? geometry.minorRadius : geometry.majorRadius;
}

/** The wing the next wreck goes on: the one with fewer wrecks, the right one on a tie; null when both are full. */
export function wingFor(line: WallLine): 1 | -1 | null {
  const left = line.count.left < TOW_WING;
  const right = line.count.right < TOW_WING;
  if (!left && !right) return null;
  if (!right || (left && line.count.left <= line.count.right)) return -1;
  return 1;
}

/** Whether a wing has room for one more wreck. */
export function wingOpenOn(line: WallLine, side: 1 | -1): boolean {
  return (side === 1 ? line.count.right : line.count.left) < TOW_WING;
}

/** `p` moved `s` units along the axis `u`. */
export function along(p: Vec2, u: Vec2, s: number): Vec2 {
  return { x: p.x + u.x * s, y: p.y + u.y * s };
}

/** The centre of the next slot on `side` for a wreck of half-width `half`: against the wing's last edge plus `TOW_GAP`. */
export function slotOf(line: WallLine, side: 1 | -1, half: number): Vec2 {
  const key = side === 1 ? 'right' : 'left';
  const along = side * (line.edge[key] + TOW_GAP + half);
  return { x: line.c.x + line.p.x * along, y: line.c.y + line.p.y * along };
}

/** The edge of a wing once a wreck of half-width `half` sits at its slot. */
export function edgeAfter(line: WallLine, side: 1 | -1, half: number): number {
  return (side === 1 ? line.edge.right : line.edge.left) + TOW_GAP + 2 * half;
}
