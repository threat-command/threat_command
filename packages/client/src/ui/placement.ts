// Placement mode (plan 6.12 step 4): a structure's ghost follows the pointer, turns green or red by what the sim answers, and a
// left-click issues `build`. Pure state machine. The client holds NO placement rules: the colour comes only from the answer of
// the sim worker (`checkPlacement`, the build assistant's `isLegalToBuild`, decision M5-D1), so a rule only the sim knows (the
// supply border, a factory's exit lane) shows up in the ghost.
import type { Command, ExitLane, LegalBuildCode, PlacementBlockerKind } from '@threat-command/sim';

/** One object the sim names as the cause of a red ghost, with where it stands (the client may not have it in its snapshot) and, for `theirLane`, its exit lane. */
export interface PlacementBlockerView { readonly id: number; readonly kind: PlacementBlockerKind; readonly template: string; readonly x: number; readonly y: number; readonly yaw: number; readonly lane?: ExitLane }
/** What the sim adds to the ghost's colour: who is in the way and the ghost's own exit lane (null for a template without one). */
export interface PlacementWhy { readonly blockers: readonly PlacementBlockerView[]; readonly ownLane: ExitLane | null }

export interface PlacementState {
  readonly template: string;
  /** The dozer that will build it. */
  readonly dozer: number;
  readonly yawDeg: number;
  /** Ground point under the pointer, null above the horizon. */
  readonly pos: { x: number; y: number } | null;
  /** The last question put to the worker and not yet answered. */
  readonly inFlight: { id: number; x: number; y: number; yawDeg: number } | null;
  /** The last answer received, with the position and yaw it was asked for. */
  readonly answer: { code: LegalBuildCode; x: number; y: number; yawDeg: number; why?: PlacementWhy } | null;
  readonly nextId: number;
  /**
   * GLA milestone: a placement driven by a special power (the Sneak Attack, `specialPowerConstruct`): the ghost of the button's object is placed like a structure, the click fires
   * the power at the spot. `dozer` is then the source object (0 for the shortcut twin, which fires from the player's most ready module).
   */
  readonly power?: { power: string; shortcut: boolean };
  /**
   * EA's placement anchor (`InGameUI::setPlacementStart`): the press fixes the ghost at the ground point under it, and while the button is held the drag turns the
   * ghost about that point. `sx`, `sy` are the screen pixels of the press, `x`, `y` the ground point.
   */
  readonly anchor?: { sx: number; sy: number; x: number; y: number };
  /** The button was released: place as soon as the sim has answered for this spot and angle. */
  readonly released?: boolean;
}

/** A drag shorter than this many pixels leaves the angle alone (`PLACEMENT_DRAG_THRESHOLD_DIST`, PlaceEventTranslator.cpp:331). */
export const ANCHOR_DRAG_THRESHOLD_PX = 5;

export const ROTATE_STEP_DEG = 15;

export interface PlacementQuery { id: number; dozer: number; template: string; x: number; y: number; yawDeg: number }

export function startPlacement(template: string, dozer: number, yawDeg = 0, power?: { power: string; shortcut: boolean }): PlacementState {
  return { template, dozer, yawDeg, pos: null, inFlight: null, answer: null, nextId: 1, ...(power === undefined ? {} : { power }) };
}

export function movePointer(s: PlacementState, pos: { x: number; y: number } | null): PlacementState {
  if (s.anchor !== undefined) return s; // anchored: the ghost stays where the press put it (InGameUI.cpp:1419-1427)
  return { ...s, pos: pos === null ? null : { x: pos.x, y: pos.y } };
}

/** EA `MSG_RAW_MOUSE_LEFT_BUTTON_DOWN` (PlaceEventTranslator.cpp:76-104): the press anchors the ghost at the ground point under the pointer. */
export function pressAnchor(s: PlacementState, screen: { x: number; y: number }, ground: { x: number; y: number } | null): PlacementState {
  if (s.anchor !== undefined || ground === null) return s;
  return { ...s, pos: { x: ground.x, y: ground.y }, anchor: { sx: screen.x, sy: screen.y, x: ground.x, y: ground.y } };
}

/**
 * EA `MSG_RAW_MOUSE_POSITION` while anchored (:326-353) and `handleBuildPlacements` (InGameUI.cpp:1429-1441): once the pointer is 5 pixels from the press, the ghost
 * faces from the anchor to the ground point under the pointer (`Coord2D::toAngle`, counter-clockwise from +x as the sim's yaw is). Nearer than that the angle is kept.
 */
export function dragAnchor(s: PlacementState, screen: { x: number; y: number }, ground: { x: number; y: number } | null): PlacementState {
  const a = s.anchor;
  if (a === undefined || ground === null) return s;
  if (Math.hypot(screen.x - a.sx, screen.y - a.sy) < ANCHOR_DRAG_THRESHOLD_PX) return s;
  if (ground.x === a.x && ground.y === a.y) return s;
  const deg = (Math.atan2(ground.y - a.y, ground.x - a.x) * 180) / Math.PI;
  return { ...s, yawDeg: ((deg % 360) + 360) % 360 };
}

/** The button went up: `settle` places once the sim's answer covers this spot and angle. */
export function releaseAnchor(s: PlacementState): PlacementState {
  return s.anchor === undefined ? s : { ...s, released: true };
}

/**
 * Called every frame after a release. Pending: wait. Green: the build commands (the caller ends the mode). Red: EA says why and "unhooks the anchor so they can try again"
 * (PlaceEventTranslator.cpp:293-310): the state returns to following the pointer, keeping the angle.
 */
export function settle(s: PlacementState, player: number): { state: PlacementState; commands: Command[]; blocked: LegalBuildCode | null } {
  if (s.anchor === undefined || s.released !== true) return { state: s, commands: [], blocked: null };
  if (!answerCurrent(s)) return { state: s, commands: [], blocked: null };
  if (ghostState(s) === 'ok') return { state: s, commands: confirm(s, player), blocked: null };
  const { anchor: _a, released: _r, ...rest } = s;
  void _a; void _r;
  return { state: rest, commands: [], blocked: blockedReason(s) };
}

/** Turns the ghost by whole steps (the wheel gives one step per notch); stays in [0, 360). */
export function rotate(s: PlacementState, steps: number): PlacementState {
  const yaw = (((s.yawDeg + steps * ROTATE_STEP_DEG) % 360) + 360) % 360;
  return { ...s, yawDeg: yaw };
}

const same = (a: { x: number; y: number; yawDeg: number }, b: { x: number; y: number; yawDeg: number }): boolean => a.x === b.x && a.y === b.y && a.yawDeg === b.yawDeg;

/**
 * The question to put to the worker this animation frame, or null: one at a time, only when the ghost is somewhere new. Returns the
 * state with the question marked in flight.
 */
export function nextQuery(s: PlacementState): { state: PlacementState; query: PlacementQuery | null } {
  if (s.pos === null || s.inFlight !== null) return { state: s, query: null };
  const here = { x: s.pos.x, y: s.pos.y, yawDeg: s.yawDeg };
  if (s.answer !== null && same(s.answer, here)) return { state: s, query: null };
  const id = s.nextId;
  return {
    state: { ...s, inFlight: { id, ...here }, nextId: id + 1 },
    query: { id, dozer: s.dozer, template: s.template, ...here },
  };
}

/** The worker's answer. An answer to an old question is kept as the latest knowledge only if it is the one in flight. */
export function onAnswer(s: PlacementState, id: number, code: LegalBuildCode, why?: PlacementWhy): PlacementState {
  if (s.inFlight === null || s.inFlight.id !== id) return s;
  const { x, y, yawDeg } = s.inFlight;
  return { ...s, inFlight: null, answer: { code, x, y, yawDeg, ...(why === undefined ? {} : { why }) } };
}

/** The ghost's colour: green (`ok`, legal) or red (`blocked`, not legal). There is no third colour (solar.io, 2026-10-23: "either you can place it or not"). */
export type GhostState = 'ok' | 'blocked';

/** Whether the answer on hand is for exactly where the ghost is now (the sim has been asked about this spot and angle and has replied). */
export function answerCurrent(s: PlacementState): boolean {
  if (s.pos === null || s.answer === null) return false;
  return same(s.answer, { x: s.pos.x, y: s.pos.y, yawDeg: s.yawDeg });
}

/**
 * The colour to draw: the last answer's (green for `ok`, red for anything else), also while the next answer is on its way; green before the first answer. What the ghost
 * shows is not what may be placed: `confirm` and `settle` wait for `answerCurrent`.
 */
export function ghostState(s: PlacementState): GhostState {
  if (s.answer === null) return 'ok';
  return s.answer.code === 'ok' ? 'ok' : 'blocked';
}

/** Why the ghost is red, from the answer (null unless the answer for this spot says blocked). */
export function blockedReason(s: PlacementState): LegalBuildCode | null {
  return answerCurrent(s) && s.answer !== null && s.answer.code !== 'ok' ? s.answer.code : null;
}

/** A left-click: the `build` command when the ghost is green (the power's construct command for a power placement), nothing otherwise. The mode ends with a placed structure. */
export function confirm(s: PlacementState, player: number): Command[] {
  if (!answerCurrent(s) || ghostState(s) !== 'ok' || s.pos === null) return [];
  const yaw = (s.yawDeg * Math.PI) / 180;
  if (s.power !== undefined) {
    const pos = { x: s.pos.x, y: s.pos.y };
    return [s.power.shortcut
      ? { type: 'specialPowerConstructShortcut', player, power: s.power.power, pos, yaw }
      : { type: 'specialPowerConstruct', player, objects: [s.dozer], power: s.power.power, pos, yaw }];
  }
  return [{ type: 'build', player, objects: [s.dozer], template: s.template, pos: { x: s.pos.x, y: s.pos.y }, yaw: (s.yawDeg * Math.PI) / 180 }];
}

/** Human text for a red ghost (the control bar's status line). */
export const BLOCKED_TEXT: Readonly<Record<LegalBuildCode, string>> = {
  ok: 'Clear',
  restrictedTerrain: 'Cannot build on this terrain',
  notFlatEnough: 'The ground is not flat enough',
  objectsInTheWay: 'Something is in the way',
  noClearPath: 'The builder cannot reach this spot',
  tooCloseToSupplies: 'Too close to a supply source',
  shroud: 'Cannot build in the dark',
  genericFailure: 'Cannot build here',
};

/**
 * Why the ghost is red, in words (the label that follows the pointer and the toast): the object the sim names when it names one, else `BLOCKED_TEXT`. `labelOf` turns a template id into the
 * name the player knows it by; `ghostLabel` is the ghost's own. null unless the ghost is red.
 */
export function blockedExplanation(s: PlacementState, labelOf: (template: string) => string): string | null {
  const code = blockedReason(s);
  if (code === null) return null;
  const first = s.answer?.why?.blockers[0];
  if (first === undefined) return BLOCKED_TEXT[code];
  const more = (s.answer?.why?.blockers.length ?? 1) - 1;
  const tail = more > 0 ? ` (+${more} more)` : '';
  const name = labelOf(first.template);
  switch (first.kind) {
    case 'footprint': return `${name} is in the way${tail}`;
    case 'ownLane': return `Its exit is blocked by ${name}${tail}`;
    case 'theirLane': return `Blocks the ${name}'s exit${tail}`;
    case 'supply': return `Too close to ${name}${tail}`;
  }
}

/** What the world should show of the sim's explanation while the ghost is where the answer was asked: the blocking objects to outline, and the exit lanes to lay on the ground. */
export interface PlacementHints {
  /** Objects to outline red (only while the ghost is red). */
  readonly blockers: readonly PlacementBlockerView[];
  /** Lanes to draw. `own`: the ghost's own; `hot`: the lane is part of the cause (it hits something, or something hits it). */
  readonly lanes: readonly { readonly lane: ExitLane; readonly own: boolean; readonly hot: boolean }[];
}

export function placementHints(s: PlacementState): PlacementHints | null {
  if (s.pos === null || s.answer === null || !same(s.answer, { x: s.pos.x, y: s.pos.y, yawDeg: s.yawDeg })) return null;
  const why = s.answer.why;
  if (why === undefined) return null;
  const red = s.answer.code !== 'ok';
  const blockers = red ? why.blockers : [];
  const lanes: { lane: ExitLane; own: boolean; hot: boolean }[] = [];
  if (why.ownLane !== null) lanes.push({ lane: why.ownLane, own: true, hot: blockers.some((b) => b.kind === 'ownLane') });
  for (const b of blockers) if (b.kind === 'theirLane' && b.lane !== undefined) lanes.push({ lane: b.lane, own: false, hot: true });
  return blockers.length === 0 && lanes.length === 0 ? null : { blockers, lanes };
}
