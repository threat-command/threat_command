// Property ledger: every source property line ends with at least one disposition (plan section 6.6). WP-A.
import type { DispositionV0 } from '@threat-command/packs';
import type { PropertyLedger, PropertyRef } from './contracts';

/** A line counts once, under its best disposition. */
export const DISPOSITION_PRIORITY: readonly DispositionV0[] = ['native', 'unmapped', 'skin', 'superseded'];

export const lineId = (file: string, line: number): string => `${file}:${line}`;

/** The contract's ledger plus the per-line lookup the report's per-store breakdown needs. */
export interface DetailedLedger extends PropertyLedger {
  /** the best disposition recorded for a line, undefined when none */
  disposition(file: string, line: number): DispositionV0 | undefined;
}

export function createLedger(): DetailedLedger {
  const marks = new Map<string, Set<DispositionV0>>();
  const best = (file: string, line: number): DispositionV0 | undefined => {
    const set = marks.get(lineId(file, line));
    return set ? DISPOSITION_PRIORITY.find((d) => set.has(d)) : undefined;
  };
  return {
    disposition: best,
    mark(file, line, d) {
      const id = lineId(file, line);
      const set = marks.get(id);
      if (set) set.add(d);
      else marks.set(id, new Set([d]));
    },
    summary(source) {
      const by: Record<DispositionV0, number> = { native: 0, unmapped: 0, skin: 0, superseded: 0 };
      const unaccounted: PropertyRef[] = [];
      for (const p of source.properties) {
        const d = best(p.file, p.line);
        if (d === undefined) unaccounted.push(p);
        else by[d]++;
      }
      return { total: source.properties.length, by, unaccounted };
    },
  };
}
