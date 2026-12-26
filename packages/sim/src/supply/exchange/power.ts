// The `power` source: the Drop Pad's conversion of the owner's power surplus into money (docs/components/exchange.md). Whole money, rounded down.

import type { ExchangeConfig } from '@threat-command/packs/sim';
import type { SimObject, World } from '../../contracts';
import { hasStatus } from '../../core/status';

/** A power exchange that can pay now: owned by `owner`, alive, finished and enabled. */
function paysNow(o: SimObject, owner: number): boolean {
  return o.owner === owner && !hasStatus(o.status, 'destroyed') && !hasStatus(o.status, 'dying') && !hasStatus(o.status, 'underConstruction') && (o.disabled[0] ?? 0) === 0;
}

/** Whether `self` is the owner's lead power exchange: the lowest id among the owner's live, finished, enabled ones. Only the lead pays, so the surplus is paid once per player however many pads it owns. */
function isLead(world: World, self: SimObject): boolean {
  for (const o of world.objects()) {
    if (o.id >= self.id) continue;
    if (!paysNow(o, self.owner)) continue;
    if (o.components.some((c) => c.type === 'exchange' && (c as unknown as { cfg: ExchangeConfig }).cfg.source === 'power')) return false;
  }
  return true;
}

/**
 * What one period pays `self`'s owner: `rate` for each point of its surplus (production less consumption), never below zero, counting at most `surplusCap` points. Paid once per player: a pad that is
 * not the owner's lead pad pays nothing.
 */
export function powerPayment(world: World, self: SimObject, cfg: ExchangeConfig): number {
  const p = world.players[self.owner];
  if (p === undefined || !isLead(world, self)) return 0;
  const surplus = Math.min(p.energyProduction - p.energyConsumption, cfg.surplusCap ?? Infinity);
  return Math.max(0, Math.floor(surplus * cfg.rate));
}
