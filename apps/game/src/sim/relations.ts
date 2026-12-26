// Who is a friend of the local player. The sim owns the relationships (`World.relationship`, built from the setup's teams); the worker sends them once in `ready`, and these two functions
// are the only reading of that table on the page: the sim's own answer (allies, enemies, neutral: the map's docks and civilian buildings are the neutral player's), the old rule (everyone but me is an enemy) only where there is no table.
import type { Relationship } from '@threat-command/sim';

/** `table[a][b]` is `World.relationship(a, b)` for every pair of players; null before the sim has said (and in a world with no table). */
export type RelationTable = readonly (readonly Relationship[])[] | null;

export const relationOf = (table: RelationTable, a: number, b: number): Relationship =>
  a === b ? 'allies' : (table?.[a]?.[b] ?? 'enemies');

/** The local player, and anyone the sim says is its ally: what the decoy hologram and the minimap treat as "ours". Free-for-all has no allies, so it is only the local player. */
export const isFriendOf = (table: RelationTable, viewer: number, owner: number): boolean => relationOf(table, viewer, owner) === 'allies';
