// Pure build-variation logic (no DOM, no Babylon). A unit with a non-empty `variations` list is a
// parent: the game never shows the parent object, it picks one of the variations when you build it.
import { localName } from '../content/ids';
import type { UnitV0 } from '@threat-command/packs';

export type UnitIndex = ReadonlyMap<string, UnitV0>;

export const indexUnits = (units: readonly UnitV0[]): Map<string, UnitV0> => new Map(units.map((u) => [u.id, u]));

/** Variations of `parent` that exist in the file, in declared order, deduplicated; never the parent itself. */
export function variationsOf(parent: Pick<UnitV0, 'id' | 'variations'>, byId: UnitIndex): UnitV0[] {
  const seen = new Set<string>();
  const out: UnitV0[] = [];
  for (const id of parent.variations) {
    const v = byId.get(id);
    if (v && v.id !== parent.id && !seen.has(id)) { seen.add(id); out.push(v); }
  }
  return out;
}

export interface LoadChoice {
  /** The unit actually loaded. */
  id: string;
  /** The parent whose variation this is, or null for a plain unit / a parent with no usable variation. */
  variationOf: string | null;
}

/**
 * The parent that lists `id` as a variation, or null. Several parents can share variations (a general's
 * Technical lists the base Technical's chassis), so: `prefer` if it lists `id`, else a parent in the same
 * (faction, general, category) group as the unit, else the first one in file order.
 */
export function parentOf(id: string, byId: UnitIndex, prefer: string | null = null): string | null {
  const self = byId.get(id);
  const parents = [...byId.values()].filter((u) => u.id !== id && variationsOf(u, byId).some((v) => v.id === id));
  const preferred = prefer === null ? undefined : parents.find((p) => p.id === prefer);
  const sameGroupParent = self ? parents.find((p) => sameGroup(p, self)) : undefined;
  return (preferred ?? sameGroupParent ?? parents[0])?.id ?? null;
}

/**
 * Which unit to load for `id`: a parent resolves to its first variation; anything else loads as itself.
 * `currentParent` is the parent already on screen, so picking a sibling variation keeps that parent.
 */
export function chooseLoad(id: string, byId: UnitIndex, currentParent: string | null = null): LoadChoice {
  const u = byId.get(id);
  if (u) {
    const first = variationsOf(u, byId)[0];
    if (first) return { id: first.id, variationOf: u.id };
  }
  return { id, variationOf: parentOf(id, byId, currentParent) };
}

/** Display name: own label, else (for a parent) the first labelled variation, else the id without its prefix. */
export function displayLabel(u: Pick<UnitV0, 'id' | 'label' | 'variations'>, byId: UnitIndex): string {
  if (u.label) return u.label;
  for (const v of variationsOf(u, byId)) if (v.label) return v.label;
  return localName(u.id);
}

export interface VariationOption { id: string; title: string }

/**
 * Titles for a parent's variations. Variations usually share one label ("Technical" x3), so when titles
 * collide each gets the part of its id after the parent's id ("Technical - ChassisOne").
 */
export function variationOptions(parent: UnitV0, variations: readonly UnitV0[], byId: UnitIndex): VariationOption[] {
  const labels = variations.map((v) => displayLabel(v, byId));
  const dup = new Set(labels.filter((l, i) => labels.indexOf(l) !== i));
  return variations.map((v, i) => {
    const label = labels[i] as string;
    if (!dup.has(label)) return { id: v.id, title: label };
    const suffix = v.id.startsWith(parent.id) && v.id.length > parent.id.length ? v.id.slice(parent.id.length) : localName(v.id);
    return { id: v.id, title: `${label} - ${suffix}` };
  });
}

export interface UnitEntry {
  unit: UnitV0;
  title: string;
  /** Variations shown nested under this entry (empty for plain units). */
  variations: UnitV0[];
}

const sameGroup = (a: UnitV0, b: UnitV0): boolean =>
  a.faction === b.faction && a.general === b.general && a.category === b.category;

/**
 * Top-level entries for the units of ONE (faction, general, category) group. A unit that a parent in the
 * same group lists as a variation is nested under that parent and is not an entry of its own; a variation
 * whose parent sits in a different group stays a plain entry here.
 */
export function buildEntries(groupUnits: readonly UnitV0[], byId: UnitIndex): UnitEntry[] {
  const inGroup = new Set(groupUnits.map((u) => u.id));
  const nested = new Set<string>();
  const kids = new Map<string, UnitV0[]>();
  for (const u of groupUnits) {
    const vs = variationsOf(u, byId).filter((v) => sameGroup(u, v) && inGroup.has(v.id) && !v.variations.includes(u.id));
    if (vs.length > 0) { kids.set(u.id, vs); for (const v of vs) nested.add(v.id); }
  }
  return groupUnits
    .filter((u) => !nested.has(u.id))
    .map((u) => ({ unit: u, title: displayLabel(u, byId), variations: kids.get(u.id) ?? [] }));
}

export interface UnitCounts {
  /** Entries shown in the tree (a parent counts once; variation objects nested under it do not). */
  entries: number;
  /** Variation objects nested under a parent entry. */
  nested: number;
  /** Every object in the file: entries + nested. */
  objects: number;
}

/** Counts across all groups, using the same nesting rule as the tree. */
export function countUnits(units: readonly UnitV0[]): UnitCounts {
  const byId = indexUnits(units);
  const groups = new Map<string, UnitV0[]>();
  for (const u of units) {
    const k = `${u.faction}\u0000${u.general}\u0000${u.category}`;
    const g = groups.get(k) ?? [];
    groups.set(k, g);
    g.push(u);
  }
  let entries = 0;
  for (const g of groups.values()) entries += buildEntries(g, byId).length;
  return { entries, nested: units.length - entries, objects: units.length };
}

/** Text for the list header and status bar: says exactly what is counted. */
export function describeCounts(c: UnitCounts): string {
  return c.nested > 0 ? `${c.entries} units (+${c.nested} build variations nested under them)` : `${c.entries} units`;
}
