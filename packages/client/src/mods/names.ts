// Display names for the mod app's rows (plan docs/plans/mod-app.md 3.1): the entry's own label when the ruleset has one (2050 always does), then the game's UI
// strings (Zero Hour's display names, which the control bar shows), last the id without its namespace. The game page uses the same function for its buttons.
// Pure.

import type { RulesDocs } from '@threat-command/packs';

/** An id without its namespace: `u2050.Bison` -> `Bison`, `zh.Tank` -> `Tank`. (The tuning catalogue's `shortId` stops at letters, so it keeps `u2050.`.) */
export const bareId = (id: string): string => id.replace(/^[a-z][a-z0-9]*\./, '');

/** Label of every entry of the listed kinds that has one (`app.ts` builds the same map for the control bar). */
export function labelMap(docs: RulesDocs, kinds: readonly string[] = ['objects', 'upgrades', 'sciences', 'specialPowers']): Map<string, string> {
  const out = new Map<string, string>();
  for (const kind of kinds) {
    for (const e of docs[kind]?.entries ?? []) {
      const entry = e as { id?: unknown; label?: unknown };
      if (typeof entry.id === 'string' && typeof entry.label === 'string' && entry.label !== '') out.set(entry.id, entry.label);
    }
  }
  return out;
}

/** The name to show for `id`: `labels` (the ruleset's), then `ui` (the game's strings), then the id without its namespace. */
export function displayName(id: string, labels: ReadonlyMap<string, string>, ui?: ReadonlyMap<string, string>): string {
  return labels.get(id) ?? ui?.get(id) ?? bareId(id);
}
