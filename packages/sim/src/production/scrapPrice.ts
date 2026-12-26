// 2050 Fray: a unit whose template carries `scrapPrice` is bought with scrap from the owner's bank and no money (docs/plans/2050-generals-fray-build.md, F4, assumption A6).
// Every other template has no such component, so Zero Hour and the money-priced 2050 units never reach any path that reads this.
import type { PlayerIndex, TemplateDef, World } from '../contracts';
import { scrapOf, spendScrap } from '../player/economy';

/** The scrap a template costs, or undefined when it is bought with money. */
export function scrapPriceOf(template: TemplateDef): number | undefined {
  for (const c of template.components) if (c.type === 'scrapPrice') return (c.config as { scrap: number }).scrap;
  return undefined;
}

/** Whether `owner` holds the scrap `price` asks. */
export function canAffordScrap(world: World, owner: PlayerIndex, price: number): boolean {
  return scrapOf(world, owner) >= price;
}

/** Takes `price` scrap from `owner`; false (nothing taken) when short. */
export function chargeScrap(world: World, owner: PlayerIndex, price: number): boolean {
  return spendScrap(world, owner, price);
}

/** Gives `price` scrap back to `owner` (a cancelled entry: the price paid, which a scrap price never changes). */
export function refundScrap(world: World, owner: PlayerIndex, price: number): void {
  const player = world.players[owner];
  if (player !== undefined) player.scrap = (player.scrap ?? 0) + price;
}
