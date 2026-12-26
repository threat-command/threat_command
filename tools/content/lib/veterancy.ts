// Veterancy and kill value from cost (review step 2, plan section 4.5). One rule for every unit and structure; an entry's row in tuning.json overrides it.
//  - Kill value: the experience a killer earns is v = cost x 0.05 (at least 5, at most 150), times [1, 1.25, 1.5, 2] for the victim's level.
//  - Thresholds for the unit's own levels: [0, 2v, 5v] (Veteran, Elite; two levels for 2050), so a unit reaches Veteran by killing about twice its own cost.
//  - Skill points (player rank): cost x 0.04, times the same level factors.
//  - A structure that pays at all pays cost x 0.025 experience and cost x 0.02 skill points, whatever the victim level; walls, traps, decoys and helpers pay nothing.
export const LEVEL_FACTORS = [1, 1.25, 1.5, 2] as const;
export const KILL_VALUE_RATE = 0.05;
export const KILL_VALUE_MIN = 5;
export const KILL_VALUE_MAX = 150;
export const SKILL_POINT_RATE = 0.04;
export const STRUCTURE_EXPERIENCE_RATE = 0.025;
export const STRUCTURE_SKILL_RATE = 0.02;
/** Own-level thresholds as multiples of the unit's own kill value v: Veteran and Elite. */
export const THRESHOLD_FACTORS = [0, 2, 5] as const;
/**
 * 2050 has two veterancy levels (solar.io, 2026-11-12), not three. The rules format and the sim keep four
 * experience slots (validateRules: four numbers), so the fourth, heroic, is written beyond any experience a
 * unit can earn and is never reached. No weapon bonus is written for it.
 */
export const UNREACHABLE_THRESHOLD = 1_000_000_000;

type Four = [number, number, number, number];
const scale = (base: number): Four => LEVEL_FACTORS.map((f) => Math.round(base * f)) as Four;

/** The kill value v of a unit costing `cost`. */
export function killValue(cost: number): number {
  return Math.round(Math.min(KILL_VALUE_MAX, Math.max(KILL_VALUE_MIN, cost * KILL_VALUE_RATE)));
}

/** A trainable unit's experience table: what it pays per victim level, and what it needs for its own levels. */
export function unitExperience(cost: number): { value: Four; required: Four } {
  const v = killValue(cost);
  return { value: scale(v), required: [...THRESHOLD_FACTORS.map((t) => t * v), UNREACHABLE_THRESHOLD] as Four };
}

/** Skill points a unit's death gives its killer, per the victim's level. */
export function unitSkillPoints(cost: number): Four {
  return scale(cost * SKILL_POINT_RATE);
}

/** What a structure pays: the same number at every level (a structure has none), nothing to train. */
export function structurePay(cost: number): { experience: { value: Four; required: Four; trainable: false }; skillPointValue: Four } {
  const xp = Math.round(cost * STRUCTURE_EXPERIENCE_RATE);
  const sp = Math.round(cost * STRUCTURE_SKILL_RATE);
  return { experience: { value: [xp, xp, xp, xp], required: [0, 0, 0, 0], trainable: false }, skillPointValue: [sp, sp, sp, sp] };
}

/** Archetypes whose structures pay nothing, so they cannot be farmed. */
export const NO_PAY_STRUCTURES: ReadonlySet<string> = new Set(['structure.wall', 'structure.trap']);
