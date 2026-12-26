// The `scrap` source: the Chop Shop's sale of the owner's scrap (docs/components/exchange.md). Each period sells `perSecond` x the period's seconds of scrap, never taking it below `reserve`, and pays `rate`
// money for each scrap sold (whole money, rounded down; the rate is read in hundredths so the sum is an integer one).

import type { ExchangeConfig } from '@threat-command/packs/sim';
import { TICKS_PER_SECOND } from '../../contracts';
import type { World } from '../../contracts';

/** The scrap sold this period: up to `perSecond` for each second of it, never below the reserve. */
function scrapSold(world: World, owner: number, cfg: ExchangeConfig, periodTicks: number): number {
  const p = world.players[owner];
  if (p === undefined) return 0;
  const seconds = periodTicks / TICKS_PER_SECOND;
  const cap = Math.floor((cfg.perSecond ?? 0) * seconds);
  return Math.max(0, Math.min(cap, Math.floor((p.scrap ?? 0) - (cfg.reserve ?? 0))));
}

/** What the period pays, in whole money; takes the scrap sold from the owner. A last scrap that pays nothing is kept. */
export function scrapPayment(world: World, owner: number, cfg: ExchangeConfig, periodTicks: number): number {
  const p = world.players[owner];
  if (p === undefined) return 0;
  const sold = scrapSold(world, owner, cfg, periodTicks);
  const money = Math.floor((sold * Math.round(cfg.rate * 100)) / 100);
  if (money <= 0) return 0;
  p.scrap = (p.scrap ?? 0) - sold;
  return money;
}
