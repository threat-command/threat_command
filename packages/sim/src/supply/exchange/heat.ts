// The `heat` source: Kiln's Overdrive on the Fusion Furnace (docs/components/exchange.md, docs/plans/2050-long-term-income.md section 3.2). While the toggle is on, every period the building pays
// `rate` money for each second of the period (whole money) and feeds `heatPerSecond` heat for each second into its own `heat` component (combat/heat.ts `feed`), which Coolant scales down. At the
// cap the heat rule is the ordinary one: the object burns, and the owner's heat objects near it take a share. Nothing here limits the heat: the player (or the AI pass, doctrine/overdrive.ts) turns it off.

import type { ExchangeConfig } from '@threat-command/packs/sim';
import type { SimObject } from '../../contracts';
import { TICKS_PER_SECOND } from '../../contracts';
import { heatOf } from '../../combat/heat';

/** What one period pays, in whole money; the heat is fed as a side effect. A building with no `heat` component pays nothing and feeds nothing (the content validator cannot see the other components). */
export function heatPayment(obj: SimObject, cfg: ExchangeConfig, periodTicks: number): number {
  const heat = heatOf(obj);
  if (heat === undefined) return 0;
  const seconds = periodTicks / TICKS_PER_SECOND;
  heat.feed((cfg.heatPerSecond ?? 0) * seconds);
  return Math.floor(cfg.rate * seconds);
}
