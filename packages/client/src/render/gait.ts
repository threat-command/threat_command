// What a walk clip's own feet do, measured once per clip from the sampled animation, so the engine can play the clip at the unit's ground speed (`stateLogic.ts` `walkSpeedRatio`) with
// the standing foot still. Pure: the caller samples the clip (`skin.ts` `measureGait`) and hands in each foot's contact speed and height over one cycle.
import { WALK_CYCLES_PER_SECOND_MAX, walkSpeedRatio } from './stateLogic';

/** One foot at one moment of the cycle: the forward speed of its lowest point (model units a second) and how high that point is. */
export interface FootSample { v: number; up: number }

export interface Gait {
  /** Backward speed of the standing foot in model units a second: the speed the cycle carries the body at. */
  native: number;
  /**
   * The clip lifts its feet on the way BACK and drags them forward on the ground, so the unit moonwalks. The first clips of the seven walkers whose legs are one piece each (Writ, Audit, Tick,
   * Herald, Tote, Mite, Spindle) were built so: their builder took the wrong half of the swing for the forward one. Legs driven by such a clip get a new cycle (`legStep`); the clips
   * `tools/skin-art/glb_stride.py` makes plant their feet themselves and are played as they are.
   */
  reversed: boolean;
}

/** Below this share of the largest possible agreement between a foot's height and its direction, the clip does not say which way it walks and is taken as authored. */
const DIRECTION_CLEAR = 0.05;

/**
 * The gait of a cycle. A walking foot is higher while it swings forward than while it carries the body backward, so height and forward speed rise together; the other way round the clip runs
 * backward. The standing speed is the median speed of the backward half, which the lift-off and the touch-down at its ends do not drag down.
 * Null when no foot has a backward phase to plant.
 */
export function gaitOf(feet: readonly (readonly FootSample[])[]): Gait | null {
  let agree = 0, scale = 0;
  for (const foot of feet) {
    if (foot.length < 4) continue;
    let mean = 0;
    for (const s of foot) mean += s.up;
    mean /= foot.length;
    let vv = 0, uu = 0;
    for (const s of foot) { agree += s.v * (s.up - mean); vv += s.v * s.v; uu += (s.up - mean) * (s.up - mean); }
    scale += Math.sqrt(vv * uu);
  }
  const reversed = scale > 0 && agree < -DIRECTION_CLEAR * scale;
  const speeds: number[] = [];
  for (const foot of feet) {
    const back = foot.map((s) => -s.v).filter((v) => v > 1e-3).sort((a, b) => a - b);
    if (back.length < 3 || back.length === foot.length) continue;
    speeds.push(back[back.length >> 1] as number);
  }
  if (speeds.length === 0) return null;
  speeds.sort((a, b) => a - b);
  const native = speeds[speeds.length >> 1] as number;
  return native > 0.01 ? { native, reversed } : null;
}

/** The share of a cycle a foot stands: more than half, so one set of legs lands before the other lifts. */
export const LEG_STANCE = 0.6;

/**
 * Where a foot is at `phase` (0..1, 0 the middle of its swing) of a walking cycle, against where it stands at rest: `along` from -1 (furthest back) to 1 (furthest forward), and `lift` from 0 (on
 * the ground) to 1. On the ground it goes back at a steady speed, as the ground does; in the air it eases forward.
 */
export function legStep(phase: number): { along: number; lift: number } {
  const swing = 1 - LEG_STANCE;
  const t = phase - Math.floor(phase + 0.5); // -0.5..0.5, 0 the middle of the swing
  if (Math.abs(t) < swing / 2) {
    const u = t / swing + 0.5;
    return { along: 2 * u * u * (3 - 2 * u) - 1, lift: Math.sin(Math.PI * u) };
  }
  const since = (t > 0 ? t : t + 1) - swing / 2; // since it came down
  return { along: 1 - (2 * since) / LEG_STANCE, lift: 0 };
}

/** Most whole walk cycles a second a unit steps while it turns on the spot: a heavy walker shuffles round, it does not run. */
export const TURN_CYCLES_PER_SECOND_MAX = 2;

/**
 * The rate of a walk clip for a unit that moves at `groundSpeed` and turns at `turnSpeed` (the speed its feet are swept round at, world units a second). A unit that turns on the spot steps
 * round, where its frozen legs used to slide in an arc; one that walks keeps its walking rate through a bend.
 */
export function gaitRate(gait: Gait, groundSpeed: number, turnSpeed: number, modelScale: number, base: number, loopSeconds: number, playback: number): number {
  const walk = walkSpeedRatio(groundSpeed, gait.native, modelScale, base, loopSeconds, playback);
  let turn = walkSpeedRatio(turnSpeed, gait.native, modelScale, base, loopSeconds, playback);
  if (loopSeconds > 0) turn = Math.min(turn, Math.min(TURN_CYCLES_PER_SECOND_MAX, WALK_CYCLES_PER_SECOND_MAX) * loopSeconds * (playback > 0 ? playback : 1));
  return Math.max(walk, turn);
}
