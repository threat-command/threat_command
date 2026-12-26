// The four 2050 factions as the theme shows them (WP-4F): which key a side or faction id is, the render that stands for each (its style reference, docs/skins/2050/README.md), and
// the one-line identity of each (read from the ruleset's strings, never written here). Pure.

export type FactionKey = 'argent' | 'kiln' | 'fray' | 'null-directive';
export const FACTION_KEYS: readonly FactionKey[] = ['argent', 'kiln', 'fray', 'null-directive'];

/** The look a slot takes: a faction, or `random` for a side drawn when the game starts. */
export type FactionLook = FactionKey | 'random';

/** A side key (`argent`), a faction id (`u2050.FactionArgent`, a general's `u2050.FactionOverwatch` is not one) or `random` to the look; anything else is null. */
export function factionLookOf(v: string | null | undefined): FactionLook | null {
  if (v === null || v === undefined) return null;
  const k = v.toLowerCase();
  if (k === 'random') return 'random';
  for (const f of FACTION_KEYS) if (k === f || k === `u2050.faction${f.replace(/-/g, '')}`) return f;
  return null;
}

/** Each faction's signature render (the unit its other renders were matched to): `<faction>/<slug>` under docs/skins/2050. */
export const SIGNATURE: Readonly<Record<FactionKey, string>> = { argent: 'argent/sabre', kiln: 'kiln/anvil', fray: 'fray/magpie', 'null-directive': 'null-directive/stalker' }; // Null Directive has no render yet: the picture stays empty until the graphics session adds it

/** The ruleset string that describes a faction (`u2050.factionfray.desc`, content/packs/u2050-rules/ui/strings/en.json), whose source is the faction's docs (docs/skins/2050/<faction>.json `identity`). */
export const descKey = (k: FactionKey): string => `u2050.faction${k.replace(/-/g, '')}.desc`;

/** The first sentence of a text, its full stop kept: the one line the menu's spotlight and the setup's faction panel show. */
export function firstSentence(text: string): string {
  const t = text.trim();
  const m = /^.*?[.!?](?=\s|$)/s.exec(t);
  return m === null ? t : m[0];
}

/** A faction's one-line identity, from the ruleset's own faction description (`strings`: the pack's strings by lowercase key); empty when the pack has none. Nothing here names a faction's units, so a redesign cannot leave it stale. */
export function identityOf(strings: ReadonlyMap<string, string>, k: FactionKey): string {
  return firstSentence(strings.get(descKey(k)) ?? '');
}

/** "Argent, Kiln, Fray or Null Directive": the labels as a spoken list (`word` joins the last two). */
export function joinList(labels: readonly string[], word: 'or' | 'and' = 'or'): string {
  return labels.length < 2 ? labels.join('') : `${labels.slice(0, -1).join(', ')} ${word} ${labels[labels.length - 1]}`;
}

/** The setup's line under a Random faction: every faction on offer, from the setup's own list, so a fifth is named without an edit here. */
export function randomLine(labels: readonly string[]): string {
  return `${joinList(labels)}, drawn when the game starts.`;
}

export const FACTION_LABEL: Readonly<Record<FactionLook, string>> = { argent: 'Argent', kiln: 'Kiln', fray: 'Fray', 'null-directive': 'Null Directive', random: 'Random' };

/** The menu spotlight's line under a faction: the generals it can be played with (the ruleset's), or '' when it has none. */
export function generalsLine(generals: readonly { faction: string; label: string }[], k: FactionKey): string {
  const own = generals.filter((g) => factionLookOf(g.faction) === k).map((g) => g.label);
  return own.length > 0 ? `Generals: ${own.join(', ')}` : '';
}
