// The 2050 game's default groups: what a number key takes while the player has no group of their own on it. 1 to 6 are kinds of unit, 7 to 9 are free. A press takes the kind's
// units in view (1: a single builder, solar.io, 2026-12-22), a second press at once takes them across the map (`App.recallGroup`). Nothing here is stored: a save holds the player's
// own groups only (`ControlGroups`).
import { isArmy } from './selection';
import type { Pickable } from './selection';

export type DefaultKind = 'builders' | 'military' | 'aircraft' | 'infantry' | 'vehicles' | 'gatherers';
/** `name` is the tile's word; every one of them also reads as a plural in a sentence ("No aircraft in view"). `single`: one press takes one unit (`pickOne`), not all in view. */
export interface DefaultGroup { readonly n: number; readonly kind: DefaultKind; readonly name: string; readonly single?: true }

export const DEFAULT_GROUPS: readonly DefaultGroup[] = [
  { n: 1, kind: 'builders', name: 'Builders', single: true },
  { n: 2, kind: 'military', name: 'Military' },
  { n: 3, kind: 'aircraft', name: 'Aircraft' },
  { n: 4, kind: 'infantry', name: 'Infantry' },
  { n: 5, kind: 'vehicles', name: 'Vehicles' },
  { n: 6, kind: 'gatherers', name: 'Gatherers' },
];

export const defaultGroupOf = (n: number): DefaultGroup | null => DEFAULT_GROUPS.find((g) => g.n === n) ?? null;

/**
 * Military is what Ctrl+A takes (`isArmy`), and aircraft, infantry and vehicles share it out: each army unit is in exactly one of the three. So a flying gatherer is a gatherer
 * and not an aircraft, and no fighting kind ever pulls a builder or a gatherer off its work. The Fray Tinker builds and gathers, so it is in both of those.
 */
const IS_KIND: Readonly<Record<DefaultKind, (kinds: readonly string[]) => boolean>> = {
  builders: (k) => k.includes('dozer') && !k.includes('structure'),
  gatherers: (k) => k.includes('harvester') && !k.includes('structure'),
  military: isArmy,
  aircraft: (k) => isArmy(k) && k.includes('aircraft'),
  infantry: (k) => isArmy(k) && k.includes('infantry') && !k.includes('aircraft'),
  vehicles: (k) => isArmy(k) && !k.includes('infantry') && !k.includes('aircraft'),
};

/** The default kinds a unit with these kinds belongs to. */
export const defaultKindsOf = (kinds: readonly string[]): DefaultKind[] => DEFAULT_GROUPS.filter((g) => IS_KIND[g.kind](kinds)).map((g) => g.kind);

export const isOfKind = (kind: DefaultKind, kinds: readonly string[]): boolean => IS_KIND[kind](kinds);

/** Which of `ids` the player can see: the unit's point is on the screen and above the command bar, which covers the foot of the picture (`bottom` is where it starts). */
export function inView(ids: readonly number[], items: readonly Pickable[], width: number, bottom: number): number[] {
  const seen = new Set(items.filter((p) => p.sx >= 0 && p.sx <= width && p.sy >= 0 && p.sy <= bottom).map((p) => p.id));
  return ids.filter((id) => seen.has(id));
}

/** The one unit a `single` kind's press takes: one in view before one elsewhere, an idle one before a busy one, then the nearest to the middle of the view (`away`), then the lower id. */
export function pickOne(units: readonly { id: number; seen: boolean; idle: boolean; away: number }[]): number | null {
  const order = [...units].sort((a, b) => Number(b.seen) - Number(a.seen) || Number(b.idle) - Number(a.idle) || a.away - b.away || a.id - b.id);
  return order[0]?.id ?? null;
}
