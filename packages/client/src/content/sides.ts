// The sides a skirmish setup offers, from the ruleset's `factions` kind and the game's side spec (docs/plans/two-paths.md B2). Pure.
import { localName } from './ids';
import type { SideSpec } from './contentSet';

/** The fields of a ruleset faction entry (`gen.rules` `factions.json`) the setup reads. */
export interface FactionRow {
  readonly id: string;
  readonly label: string | null;
  /** The army the faction belongs to (`usa` for every USA general): it decides the default enemy. */
  readonly baseSide: string;
  readonly playable: boolean;
}

export interface SideInfo {
  /** The ruleset faction id. */
  readonly faction: string;
  readonly label: string;
  readonly family: string;
}

/** The offered sides in order, each under the key the page and the URL know it by. */
export function sideTable(spec: SideSpec, factions: readonly FactionRow[]): [key: string, info: SideInfo][] {
  const byId = new Map(factions.map((f) => [f.id, f]));
  const info = (f: FactionRow): SideInfo => ({ faction: f.id, label: f.label ?? localName(f.id), family: f.baseSide });
  if (spec === 'ruleset') return factions.filter((f) => f.playable).map((f) => [f.id, info(f)]);
  const out: [string, SideInfo][] = [];
  for (const e of spec) {
    const f = byId.get(e.faction);
    if (f !== undefined) out.push([e.key ?? e.faction, info(f)]);
  }
  return out;
}

/** The rows of a loaded ruleset's `factions` file (an entry list of unknown shape); an entry that is not a faction row is skipped. */
export function factionRowsOf(entries: readonly unknown[]): FactionRow[] {
  const out: FactionRow[] = [];
  for (const e of entries) {
    const r = e as Partial<FactionRow> & { id?: unknown };
    if (typeof r.id === 'string' && typeof r.baseSide === 'string' && typeof r.playable === 'boolean') out.push({ id: r.id, label: typeof r.label === 'string' ? r.label : null, baseSide: r.baseSide, playable: r.playable });
  }
  return out;
}
