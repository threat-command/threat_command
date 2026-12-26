// What the 2050 game adds to an AI level beyond its scripts (tools/content/archetypes/defaults.json `ai`): a small combat and build-speed handicap, so the ladder easy < medium < hard holds.
// The scripts alone cannot do it: pacing and team size shift when an AI attacks, but a patient AI behind its defences beats an early one, so Hard's extra aggression did not make it win.
// Only the 2050 start paths (the game's `assistFor`, the balance harness) apply it, so Zero Hour and every scenario hash as before. Medium has none: it is the reference.
// Measured with `npm run balance` (docs/plans/DIFFICULTY_LADDER_2026-11-20.md).

import type { Difficulty, PlayerAssist } from '../contracts';

/** The factors are those of `PlayerAssist`; below 1 they handicap (the sim applies them as plain multipliers and divisors). Income, range and sight are never touched. */
export const AI_LEVEL_ASSIST: Readonly<Partial<Record<Difficulty, PlayerAssist>>> = {
  easy: { income: 1, buildTime: 0.9, armor: 0.9, damage: 0.9, range: 1, sight: 1 },
  hard: { income: 1, buildTime: 1.08, armor: 1.08, damage: 1.08, range: 1, sight: 1 },
};
