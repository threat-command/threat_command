// What a dead object leaves behind on screen, with no Babylon in it (so a test can break each rule). The sim removes a 2050 object the tick it dies (`death.destroy`), so none of
// this is simulation: the client keeps a drawable where the object stood and plays out the death from the last pose it saw. No hash moves.
//
// Ports of Zero Hour's behaviour, not its structure:
//   - infantry: `SlowDeathBehavior` (SlowDeathBehavior.cpp:215-480). The body takes the `dying` picture (the fall clip), lies for `SinkDelay` (3000 ms on every ranger-class
//     rule in the converted rules), sinks at `SinkRate` and is destroyed at `DestructionDelay` (8000 ms).
//   - structures: `StructureCollapseUpdate` (StructureCollapseUpdate.cpp:134-242). A dramatic pause where the building shudders (COLLAPSESTATE_WAITINGFORCOLLAPSESTART), then it
//     falls with a growing velocity (`m_collapseVelocity -= gravity * (1 - damping)`) with dust bursts on a timer (SCPHASE_BURST / SCPHASE_DELAY), and ends as low rubble
//     (MODELCONDITION_RUBBLE then POST_COLLAPSE). Rubble is cleared when something is built on it: `BuildAssistant::isRemovableForConstruction` (BuildAssistant.cpp:1349-1376).
//   - aircraft: `HelicopterSlowDeathUpdate` / `JetSlowDeathBehavior` (JetSlowDeathBehavior.cpp:152-345). The machine loses its lift and falls, tumbling and burning, and the hulk
//     stays where it hit the ground.
import type { Pose } from '../sim/snapshotStore';
import { WRECK_FADE_MS } from './wreckRules';

export type DeathStyle = 'body' | 'structure' | 'aircraft' | 'vehicle' | 'none';

/**
 * How an object of these kinds dies on screen. Structures win over aircraft over infantry over vehicles; anything else leaves nothing. A machine counted as infantry that ships a
 * wreck (the Null Directive's Mite, Audit, Spindle and Auger: no fall clip, so as a body it stood still and sank from sight) leaves that wreck, as a vehicle does.
 */
export function deathStyle(kinds: readonly string[], hasWreckArt = false): DeathStyle {
  if (kinds.includes('structure')) return 'structure';
  if (kinds.includes('aircraft')) return 'aircraft';
  if (kinds.includes('infantry')) return hasWreckArt && kinds.includes('machine') ? 'vehicle' : 'body';
  if (kinds.includes('vehicle')) return 'vehicle';
  return 'none';
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

// ── infantry ────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** EA's ranger-class slow death: lie 3 s, then sink until 8 s, when the body is destroyed. */
export const BODY_SINK_DELAY_MS = 3_000;
export const BODY_LIFE_MS = 8_000;
/** The last stretch of the sink in which the body also fades, so it does not pop out of existence below the ground. */
export const BODY_FADE_MS = 1_200;
/** The body sinks this many heights of itself over the sink. */
export const BODY_SINK_HEIGHTS = 1.15;

/** Depth sunk (as a fraction of the body's height, 0 until the delay) and opacity at an age. Alpha reaches 0 at `BODY_LIFE_MS`. */
export function bodyAt(ageMs: number): { sink: number; alpha: number } {
  if (ageMs >= BODY_LIFE_MS) return { sink: BODY_SINK_HEIGHTS, alpha: 0 };
  const sink = clamp01((ageMs - BODY_SINK_DELAY_MS) / (BODY_LIFE_MS - BODY_SINK_DELAY_MS)) * BODY_SINK_HEIGHTS;
  const alpha = clamp01((BODY_LIFE_MS - ageMs) / BODY_FADE_MS);
  return { sink, alpha };
}

// ── structures ──────────────────────────────────────────────────────────────────────────────────────────────────────────

/** The pause before the fall (EA `m_minCollapseDelay`..`m_maxCollapseDelay`), the fall itself, and how long the rubble lasts and fades. */
export const COLLAPSE_WAIT_MS = 900;
export const COLLAPSE_FALL_MS = 2_000;
export const RUBBLE_LIFE_MS = 75_000;
export const RUBBLE_FADE_MS = 8_000;
/** The rubble is this fraction of the building's height, and spills this much wider than its footprint. */
export const RUBBLE_HEIGHT = 0.24;
export const RUBBLE_SPREAD = 1.08;

export interface CollapseAt {
  /** Scale of the wreck's height (1 standing, `RUBBLE_HEIGHT` collapsed) and of its width. */
  sy: number;
  sxz: number;
  /** Shudder amplitude as a fraction of the footprint radius: non-zero while waiting and while falling (EA `m_maxShudder`). */
  shudder: number;
  /** 0 before the fall, 1 once it ended. */
  fell: number;
  /** Opacity (1 until the last `RUBBLE_FADE_MS`) and how far the rubble has sunk into the ground, as a fraction of its own height. */
  alpha: number;
  sunk: number;
  phase: 'wait' | 'fall' | 'rubble';
}

/** The state of a collapsing structure's wreck at an age. The fall accelerates (EA's velocity grows each frame), so the height follows t squared. */
export function collapseAt(ageMs: number, lifeMs = RUBBLE_LIFE_MS): CollapseAt {
  const fadeStart = lifeMs - RUBBLE_FADE_MS;
  const fade = clamp01((ageMs - fadeStart) / RUBBLE_FADE_MS);
  const base = { alpha: 1 - fade, sunk: fade * 0.5 };
  if (ageMs < COLLAPSE_WAIT_MS) return { sy: 1, sxz: 1, shudder: 0.012, fell: 0, phase: 'wait', ...base };
  const t = clamp01((ageMs - COLLAPSE_WAIT_MS) / COLLAPSE_FALL_MS);
  const drop = t * t;
  const sy = 1 - (1 - RUBBLE_HEIGHT) * drop;
  const sxz = 1 + (RUBBLE_SPREAD - 1) * drop;
  return { sy, sxz, shudder: t < 1 ? 0.02 : 0, fell: t, phase: t < 1 ? 'fall' : 'rubble', ...base };
}

/**
 * The same fall when the structure's wreck is a real ruin (the 2050 art: the footprint's stumps, the building's own slabs piled on it, beams out of the stumps) rather
 * than the building darkened. The live model falls as `collapseAt` has it (it is drawn as itself, squashing and shuddering, hidden in the dust); when the fall ends the
 * ruin stands at its own size, and `ruin` says to swap to it. Nothing squashes a ruin: it already is low.
 */
export function ruinAt(ageMs: number, lifeMs = RUBBLE_LIFE_MS): CollapseAt & { ruin: boolean } {
  const c = collapseAt(ageMs, lifeMs);
  const ruin = c.phase === 'rubble';
  return ruin ? { ...c, sy: 1, sxz: 1, ruin } : { ...c, ruin };
}

// ── aircraft ────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Fall acceleration in world units per second squared (a jet at 150 units reaches the ground in about 1.8 s). */
export const CRASH_GRAVITY = 95;
export const CRASH_TUMBLE = 2.6;
export const AIRCRAFT_WRECK_LIFE_MS = 32_000;

export interface CrashAt {
  /** Offset from the death position along the velocity, height above the ground, and attitude. */
  forward: number;
  height: number;
  pitch: number;
  roll: number;
  yaw: number;
  landed: boolean;
}

/** An aircraft killed at `height` above the ground, moving at `speed` units per second: where it is `tSec` later. It keeps most of its speed, nose pitching down and rolling. */
export function crashAt(tSec: number, height: number, speed: number, spin: number): CrashAt {
  const fall = 0.5 * CRASH_GRAVITY * tSec * tSec;
  const landed = fall >= height;
  const tHit = Math.sqrt((2 * Math.max(0, height)) / CRASH_GRAVITY);
  const t = landed ? tHit : tSec;
  const drag = 1 - 0.25 * clamp01(t / Math.max(0.1, tHit));
  return {
    forward: speed * t * drag,
    height: landed ? 0 : height - fall,
    pitch: -Math.min(0.9, t * 0.55),
    roll: t * CRASH_TUMBLE * spin,
    yaw: t * spin * 0.8,
    landed,
  };
}

/** Time in seconds an aircraft killed at `height` takes to reach the ground. */
export function crashSeconds(height: number): number {
  return Math.sqrt((2 * Math.max(0, height)) / CRASH_GRAVITY);
}

/** Opacity of a wreck that lives `lifeMs` and fades over the last `WRECK_FADE_MS`. */
export function fadeAlpha(ageMs: number, lifeMs: number, fadeMs = WRECK_FADE_MS): number {
  if (ageMs >= lifeMs) return 0;
  return clamp01((lifeMs - ageMs) / fadeMs);
}

// ── clearing ────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** How long a wreck takes to sink away once something is built on it. */
export const CLEAR_MS = 700;

/**
 * Whether a wreck at `at` (a circle of `radius`) is under a footprint: a box `halfX` by `halfY` centred at `center`, turned by `yaw`. EA removes whatever `isEffectivelyDead` stands in the
 * footprint when a structure is placed (`clearRemovableForConstruction`, BuildAssistant.cpp:1349-1376).
 */
export function wreckUnderFootprint(at: { x: number; y: number }, radius: number, center: { x: number; y: number }, yaw: number, halfX: number, halfY: number): boolean {
  const dx = at.x - center.x;
  const dy = at.y - center.y;
  const c = Math.cos(-yaw);
  const s = Math.sin(-yaw);
  const lx = dx * c - dy * s;
  const ly = dx * s + dy * c;
  const ox = Math.max(0, Math.abs(lx) - halfX);
  const oy = Math.max(0, Math.abs(ly) - halfY);
  return Math.hypot(ox, oy) < radius * 0.6;
}

/** What a body keeps from its last pose: not firing, not moving, and dying. */
export function corpseConditions(last: Pose, bits: { dying: number; firing: readonly number[]; moving: number }): Uint32Array {
  const words = new Uint32Array(last.conditions.length);
  const set = (b: number, on: boolean): void => {
    const w = b >> 5;
    if (w >= words.length) return;
    words[w] = on ? ((words[w] ?? 0) | (1 << (b & 31))) >>> 0 : ((words[w] ?? 0) & ~(1 << (b & 31))) >>> 0;
  };
  words.set(last.conditions);
  for (const f of bits.firing) set(f, false);
  set(bits.moving, false);
  set(bits.dying, true);
  return words;
}
