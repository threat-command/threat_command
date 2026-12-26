// The `lease` source: the Null Directive's Reactor, leased to the grid operator (docs/components/exchange.md). While the toggle is on the building's own power leaves its owner's grid and the building pays
// `rate` money a period. The leased power is the template's `energy.production` (a Reactor's 6). The toggle is the shared one (toggle.ts): a `limit` of leases at once and the Grid Lease upgrade lock.
//
// The lease takes the power off only while the building makes it: finished, alive and not disabled. A disabled Reactor already gives its power up (`Economy.producerDisabledEdge`), and a lease on
// top would take it twice, so the lease is lifted for as long as the disable lasts and comes back with it. The pay is not tied to the grid: it goes on through a brown-out the lease causes.

import type { ExchangeConfig } from '@threat-command/packs/sim';
import type { SimObject } from '../../contracts';
import { hasStatus } from '../../core/status';

/** The power a lease of this building takes off the grid: what its template makes, never below zero. */
export const leasedPower = (obj: SimObject): number => Math.max(0, obj.template.energy.production);

/** Whether the building is making its power now, so that a lease has power to take: owned, finished, alive and not disabled. */
export function producing(obj: SimObject): boolean {
  if (obj.owner === 0) return false;
  if ((obj.disabled[0] ?? 0) !== 0) return false;
  return !hasStatus(obj.status, 'underConstruction') && !hasStatus(obj.status, 'dying') && !hasStatus(obj.status, 'destroyed');
}

/** What one period pays: `rate`, whole money. */
export const leasePayment = (cfg: ExchangeConfig): number => Math.floor(cfg.rate);
