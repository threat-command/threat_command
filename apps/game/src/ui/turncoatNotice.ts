// The one line a Turncoat puts on screen: vehicles change owner in one tick, and neither side was told (docs/client/strike-powers.md). Both events are read because the cast says it was a Turncoat (an
// engineer's capture changes owners the same way) and the ownership changes say how many.
import type { SimEvent } from '@threat-command/sim';

export const TURNCOAT = 'u2050.Power_Turncoat';

/** Counts the vehicles of each Turncoat as its events arrive, in whichever order; `line` is what to say after an event, null when there is nothing new for this viewer. */
export class TurncoatNotice {
  private cast: { tick: number; player: number } | null = null;
  private flips: { tick: number; from: number; to: number }[] = [];

  line(e: SimEvent, viewer: number, nameOf: (p: number) => string): string | null {
    if (e.type === 'specialPowerFired' && e.power === TURNCOAT) this.cast = { tick: e.tick, player: e.player };
    else if (e.type === 'ownerChanged' && e.reason === 'capture') { this.flips = this.flips.filter((f) => f.tick === e.tick); this.flips.push({ tick: e.tick, from: e.from, to: e.to }); }
    else return null;
    const c = this.cast;
    if (c === null || c.tick !== e.tick) return null;
    const mine = this.flips.filter((f) => f.tick === c.tick && f.to === c.player);
    if (viewer === c.player) return mine.length === 0 ? null : `Turncoat: ${mine.length} ${mine.length === 1 ? 'vehicle' : 'vehicles'} joined you`;
    const lost = mine.filter((f) => f.from === viewer).length;
    return lost === 0 ? null : `Turncoat: ${nameOf(c.player)} took ${lost} of your ${lost === 1 ? 'vehicle' : 'vehicles'}`.replace('took 1 of your vehicle', 'took one of your vehicles');
  }
}
