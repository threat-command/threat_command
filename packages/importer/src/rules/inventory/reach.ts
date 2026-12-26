// Reachability for the behaviour inventory (plan section 6.1): which entries a skirmish can reach from a set of
// player templates. A SIZING HEURISTIC, not a game rule: any token in a reachable entry that spells the name of an
// entry of any kind counts, so it over-approximates slightly. Browser-safe.
import type { IniBlock } from '@threat-command/formats';
import type { ResolvedEntry, RulesSource } from '../contracts';

/** The two factions the first skirmish targets (Milestone 6 plays USA against China). */
export const USA_CHINA_FACTIONS: readonly string[] = ['FactionAmerica', 'FactionChina'];

/** Factions whose `PlayableSide` is Yes (stock: 13, the boss general included). */
export function playableFactions(source: RulesSource): ResolvedEntry[] {
  return source.entries.filter((e) => e.kind === 'faction' && e.fields.some((f) => f.node.key.toLowerCase() === 'playableside' && f.node.values[0]?.toLowerCase() === 'yes'));
}

export function usaChinaFactions(source: RulesSource): ResolvedEntry[] {
  return source.entries.filter((e) => e.kind === 'faction' && USA_CHINA_FACTIONS.includes(e.name));
}

function blockTokens(b: IniBlock, out: Set<string>): void {
  for (const a of b.args) out.add(a);
  for (const e of b.entries) {
    if (e.kind === 'field') for (const v of e.values) out.add(v);
    else blockTokens(e, out);
  }
}

/** Every token written inside an entry: field values, block arguments and nested content, module blocks included. */
export function entryTokens(entry: ResolvedEntry): Set<string> {
  const out = new Set<string>();
  for (const f of entry.fields) for (const v of f.node.values) out.add(v);
  for (const b of entry.blocks) blockTokens(b.node, out);
  for (const m of entry.modules) blockTokens(m.block.node, out);
  return out;
}

/** Builds a closure function over `source`; the name index and token sets are computed once and shared by every call. */
export function reachability(source: RulesSource): (roots: readonly ResolvedEntry[]) => Set<ResolvedEntry> {
  const byName = new Map<string, ResolvedEntry[]>();
  for (const e of source.entries) {
    const list = byName.get(e.name);
    if (list) list.push(e);
    else byName.set(e.name, [e]);
  }
  const tokens = new Map<ResolvedEntry, Set<string>>();
  const tokensOf = (e: ResolvedEntry): Set<string> => {
    let t = tokens.get(e);
    if (!t) tokens.set(e, (t = entryTokens(e)));
    return t;
  };
  return (roots) => {
    const seen = new Set<ResolvedEntry>();
    const queue: ResolvedEntry[] = [];
    const visit = (e: ResolvedEntry): void => {
      if (!seen.has(e)) {
        seen.add(e);
        queue.push(e);
      }
    };
    for (const r of roots) visit(r);
    for (let i = 0; i < queue.length; i++) {
      const e = queue[i] as ResolvedEntry;
      for (const tok of tokensOf(e)) for (const hit of byName.get(tok) ?? []) visit(hit);
      // a reskin is only reachable together with the parent it copies
      if (e.kind === 'object' && e.copiedFrom !== null) for (const hit of byName.get(e.copiedFrom) ?? []) if (hit.kind === 'object') visit(hit);
    }
    return seen;
  };
}
