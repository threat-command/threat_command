// The one-time offer of the guided first game (docs/plans/first-game.md section 1): a small card over the main menu on a fresh browser. Not shown on a direct start or a page with `qa=`
// (the same rule as `termsDue`, screens/terms.ts), once answered, once the guided game was finished, or when a setup was played before.

/** What the browser keeps (settings.ts `loadFirstGame`): the offer was answered; the guided game was won. */
export interface FirstGameMemory { offered: boolean; done: boolean }

export function firstGameOfferDue(o: { opensMenu: boolean; params: URLSearchParams; memory: FirstGameMemory; hasLastSetup: boolean }): boolean {
  return o.opensMenu && !o.params.has('qa') && !o.memory.offered && !o.memory.done && !o.hasLastSetup;
}
