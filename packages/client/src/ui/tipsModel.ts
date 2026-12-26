// The first-time tips (2050 review step 6, H3), as data: which event starts which card, and the rule that each card shows once per browser profile and never when the player turned
// tips off. Pure: events in, card ids out; what is remembered is a port (the app keeps it in localStorage). The words of each card are in content/help/u2050/cards.md (HelpBook.card);
// the DOM is apps/game/src/ui/theme2050/tips.ts. Reads events only: nothing here touches the sim.
import type { SimEvent } from '@threat-command/sim';
import { dockExhaustedNote } from './hudModel';

/** The cards, in the order the cards file lists them. Each has an entry in `cards.md` (a test requires it). */
export const TIP_IDS = ['start', 'brownout', 'hack-incoming', 'hack-uplink', 'rank', 'power-ready', 'dock-dry'] as const;
export type TipId = (typeof TIP_IDS)[number];

/** The hack upgrade whose purchase gets its card (the Hack Uplink of the Null Directive and Argent; `docs/` hacking page). */
export const HACK_UPLINK_UPGRADE = 'u2050.Upgrade_HackUplink';

/**
 * The card an event starts for the person at `viewer`, or null. `ownerOf` names the owner of a gatherer (the dock card is for the viewer's own gatherers, as the dock notice is).
 * A brown-out starts its card from a tier change (the Null Directive) or from the plain brown-out flag (the other factions); both are the same card.
 */
export function tipOf(e: SimEvent, viewer: number, ownerOf: (object: number) => number | undefined = () => undefined): TipId | null {
  switch (e.type) {
    case 'brownoutTierChanged': return e.player === viewer && e.tier > 0 ? 'brownout' : null;
    case 'powerChanged': return e.player === viewer && e.brownOut ? 'brownout' : null;
    case 'hackIncoming': return e.target === viewer ? 'hack-incoming' : null;
    case 'upgradeCompleted': return e.player === viewer && e.upgrade === HACK_UPLINK_UPGRADE ? 'hack-uplink' : null;
    case 'rankChanged': return e.player === viewer && e.level > 1 ? 'rank' : null;
    case 'specialPowerReady': return e.player === viewer ? 'power-ready' : null;
    case 'boxGained': return dockExhaustedNote(e.stock, ownerOf(e.truck), viewer) === null ? null : 'dock-dry';
    default: return null;
  }
}

/** What is remembered between visits: the cards already shown and whether tips are on. */
export interface TipStore {
  seen(): readonly string[];
  markSeen(id: TipId): void;
  enabled(): boolean;
}

/** Decides which cards to show. A card shows the first time its trigger happens; later triggers of it, and every trigger while tips are off, show nothing. */
export class TipsModel {
  constructor(private readonly store: TipStore) {}

  /** Asks for a card by id (the first game start is not an event): the id when it should show now (and it is remembered as shown), else null. */
  offer(id: TipId): TipId | null {
    if (!this.store.enabled() || this.store.seen().includes(id)) return null;
    this.store.markSeen(id);
    return id;
  }

  /** The cards to show for a batch of events, in the order the events came, each at most once. */
  feed(events: readonly SimEvent[], viewer: number, ownerOf?: (object: number) => number | undefined): TipId[] {
    const out: TipId[] = [];
    for (const e of events) {
      const id = tipOf(e, viewer, ownerOf);
      if (id === null) continue;
      const shown = this.offer(id);
      if (shown !== null) out.push(shown);
    }
    return out;
  }
}
