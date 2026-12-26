// Owner: 2050 objectives O11 (client). The hold-to-claim progress on one selected structure, read in the worker for the control bar's claim bar.
//
// Read only: it asks the combat runtime's claim board (`packages/sim/src/combat/claims.ts`, `ClaimBoard.of`, which says it is there for "the client's ring") for the
// record on that structure and copies three numbers. It writes nothing to the world, so no hash or save can move. The board is reached by shape, as the sim's own
// `claimsOf` does, because the sim package does not export it; a world whose combat service has no board gives nothing.

import type { PlayerIndex, World } from '@threat-command/sim';

/** One claim as the control bar shows it: who claims, and how far, as a fraction 0..1. */
export interface ClaimFacts { player: number; fraction: number }

interface ClaimBoardView {
  readonly size?: number;
  of(building: number): { readonly player: PlayerIndex; readonly progress: number; readonly goal: number } | undefined;
}

/** A claim's progress is shown in this many steps on the structure badge (one picture per step at most; the worker posts the claims only when a step changes). */
export const CLAIM_STEPS = 24;
/** The step a claim fraction (0..1) shows: 0 is no arc; a claim that has begun shows at least one step. */
export const claimStepOf = (fraction: number): number => (fraction <= 0 ? 0 : Math.max(1, Math.min(CLAIM_STEPS, Math.floor(fraction * CLAIM_STEPS))));

const boardOf = (world: World): ClaimBoardView | undefined => {
  const board = (world.services.combat as { runtime?: { claims?: ClaimBoardView } } | undefined)?.runtime?.claims;
  return board === undefined || typeof board.of !== 'function' ? undefined : board;
};

/** The claim on `id` when the local player can see the structure, else undefined. */
export function claimFactsOf(world: World, viewer: PlayerIndex, id: number): ClaimFacts | undefined {
  const board = boardOf(world);
  if (board === undefined) return undefined;
  const c = board.of(id);
  const o = world.get(id);
  if (c === undefined || o === undefined || c.goal <= 0) return undefined;
  if (o.owner !== viewer && c.player !== viewer && world.vision.sightOf(viewer, o) !== 'visible') return undefined;
  return { player: c.player, fraction: Math.max(0, Math.min(1, c.progress / c.goal)) };
}

/**
 * Every claim running on a structure the local player can see, as `[structure id, claimer, step]` (`claimStepOf`), ascending by id: the structure badges' arcs. Nothing to do while
 * the board is empty (the usual case, and always in Zero Hour, which has no hold-to-claim), so the walk over the objects happens only while a claim runs.
 */
export function claimsInSight(world: World, viewer: PlayerIndex): [number, number, number][] {
  const board = boardOf(world);
  if (board === undefined || board.size === 0) return [];
  const out: [number, number, number][] = [];
  for (const o of world.objects()) {
    const f = claimFactsOf(world, viewer, o.id);
    if (f !== undefined) out.push([o.id, f.player, claimStepOf(f.fraction)]);
  }
  return out;
}
