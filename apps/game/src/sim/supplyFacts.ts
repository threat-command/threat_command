// What the client needs to know of a template's part in the supply economy, read from its components: it is a carrier (a truck, a worker, a Chinook), a warehouse (a stock the drained
// pile is drawn from) or a supply center (where a carrier unloads). Pure, so Node tests cover it.
import { canonicalComponentType } from '@threat-command/packs/sim';
import type { SupplyFacts } from './protocol';

const CARRIERS = new Set(['ai.supplyTruck', 'ai.chinook', 'ai.worker']);

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** The supply role of a template, or undefined when it takes no part. `max` is the full load of a carrier and the starting stock of a warehouse. */
export function supplyFactsOf(components: readonly { type: string; config: unknown }[]): SupplyFacts | undefined {
  for (const c of components) {
    const cfg = (typeof c.config === 'object' && c.config !== null ? c.config : {}) as Record<string, unknown>;
    if (CARRIERS.has(canonicalComponentType(c.type)) && num(cfg.maxBoxes) > 0) return { role: 'carrier', max: num(cfg.maxBoxes) };
    if (c.type === 'dock.supplyWarehouse') return { role: 'stock', max: Math.max(1, num(cfg.startingBoxes)) };
    if (c.type === 'dock.supplyCenter') return { role: 'center', max: 0 };
  }
  return undefined;
}
