// Kiln's heat as the person reads it (docs/plans/2050-faction-identity.md section 4.2, docs/components/heat.md "The snapshot"): the thin bar under a unit's health bar and the heat
// line in the selection panel. Pure: the snapshot's heat byte, the template's heat facts (sim worker, `TemplateInfo.heat`) and the owner's Coolant in, what to draw and say out.
//
// The bar runs from cold to the cap, where the unit overheats and starts to burn. Its colour steps with the damage tiers (25, 50 and 75 percent of the cap by default), so the
// colour says how hard the next shot hits; red is kept for the overheat alone. While overheated the panel marks the point the heat must cool to before the burning stops.

/** The heat of one template, as the sim worker reads its `heat` config and the ruleset's weapon bonus rows (`heat1` ..). */
export interface HeatFacts {
  /** The fractions of the cap at which each damage tier starts, ascending (0.25, 0.5, 0.75). */
  tiers: readonly number[];
  /** The extra damage of each tier, percent (10, 20, 30); one per tier. */
  bonus: readonly number[];
  /** The fraction of the cap an overheated object must cool to before the overheat ends (0.5). */
  resume: number;
  /** Damage a second the object takes while overheated, before Coolant. */
  burn: number;
  /** What the owner's Coolant multiplies the burn by (0.5). */
  coolantFactor: number;
}

/** One object's heat this tick: the share of its cap (0..1) and whether it is overheated. */
export interface HeatState { fill: number; over: boolean }

/** The snapshot's overheat flag in the heat byte (the sim's `HEAT_OVERHEATED_BIT`, combat/heat.ts). */
export const HEAT_OVER_BIT = 128;

/** A snapshot heat byte (`Snapshot.heat`): 0 for an object with no heat; else `1 +` the percent of the cap, plus 128 while overheated. Null for no heat. */
export function unpackHeat(byte: number): HeatState | null {
  if (byte === 0) return null;
  const percent = (byte & (HEAT_OVER_BIT - 1)) - 1;
  return { fill: Math.max(0, Math.min(1, percent / 100)), over: (byte & HEAT_OVER_BIT) !== 0 };
}

/** The bar's colour step: below the first tier, each tier, and the overheat. */
export type HeatTone = 'cool' | 'warm' | 'hot' | 'max' | 'over';

/** The colours of the steps: a dim brass while there is no bonus yet, Kiln's yellow, the signal orange, a red-orange at the top tier, and red only for the overheat. */
export const HEAT_TONE_HEX: Readonly<Record<HeatTone, string>> = { cool: '#b49a6a', warm: '#f2c443', hot: '#ff8a1f', max: '#ff6a3d', over: '#f0473a' };

const TONES: readonly HeatTone[] = ['cool', 'warm', 'hot', 'max'];

/** The same colours as 0..1 channels, for the bar drawn in the world. */
export function heatToneRgb(tone: HeatTone): [number, number, number] {
  const h = HEAT_TONE_HEX[tone];
  return [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
}

/** The tiers the default heat config has, for a template whose facts did not arrive. */
const DEFAULT_TIERS: readonly number[] = [0.25, 0.5, 0.75];

/** How many damage tiers the heat has reached; an overheated object fires at the top one (the sim's `settle`). */
export function heatTier(s: HeatState, tiers: readonly number[] = DEFAULT_TIERS): number {
  if (s.over) return tiers.length;
  let n = 0;
  for (const t of tiers) if (s.fill >= t - 1e-9) n++;
  return n;
}

export function heatTone(s: HeatState, tiers: readonly number[] = DEFAULT_TIERS): HeatTone {
  if (s.over) return 'over';
  return TONES[Math.min(TONES.length - 1, heatTier(s, tiers))] as HeatTone;
}

/** What the panel shows for one object's heat. */
export interface HeatReadout {
  fill: number;
  over: boolean;
  tone: HeatTone;
  /** "64%". */
  value: string;
  /** "+20% damage" from the first tier on, "Burning until 50%" while overheated, empty when cold. */
  note: string;
  /** Where the tiers start along the bar (0..1): the bar's dividers. */
  ticks: readonly number[];
  /** While overheated: the point the heat must cool to before the burning stops (0..1); null otherwise. */
  resume: number | null;
  /** The owner has Coolant: the panel says so (the burn is halved). Only told for the person's own objects. */
  coolant: boolean;
  /** The heat block's tooltip: the rule in a sentence or two. */
  title: string;
}

const pct = (f: number): string => `${Math.round(f * 100)}%`;
const num = (n: number): string => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/**
 * The panel's heat line for one object. `facts` is its template's (absent: the default tiers and no bonus words); `own` is the person's own Coolant for the person's own object, null
 * for another player's, whose upgrades are not told.
 */
export function heatReadout(s: HeatState, facts: HeatFacts | undefined, own: { coolant: boolean } | null): HeatReadout {
  const tiers = facts?.tiers ?? DEFAULT_TIERS;
  const tier = heatTier(s, tiers);
  const coolant = own?.coolant === true;
  const bonus = tier > 0 ? facts?.bonus[tier - 1] : undefined;
  const resume = facts?.resume ?? 0.5;
  const note = s.over ? `Burning until ${pct(resume)}` : bonus !== undefined && bonus > 0 ? `+${num(bonus)}% damage` : '';
  const burn = facts === undefined ? null : facts.burn * (coolant ? facts.coolantFactor : 1);
  const burning = `${burn === null ? 'it burns' : `it takes ${num(burn)} damage a second`}, and the heat units close to it take part of that, until it cools to ${pct(resume)}.`;
  const cool = coolant ? ' Coolant halves the burn.' : '';
  return {
    fill: s.fill, over: s.over, tone: heatTone(s, tiers), value: pct(s.fill), note, ticks: tiers, resume: s.over ? resume : null, coolant,
    title: s.over ? `Overheated: ${burning}${cool}` : `Every shot adds heat, and hotter fire hits harder. At 100% it overheats: ${burning}${cool}`,
  };
}

/** For a group: how many of the selected heat objects are overheated, "2 of 5 overheated"; null when none is. */
export function heatGroupLine(states: readonly HeatState[]): string | null {
  const over = states.filter((s) => s.over).length;
  if (over === 0) return null;
  return states.length === 1 ? '1 overheated' : `${over} of ${states.length} overheated`;
}
