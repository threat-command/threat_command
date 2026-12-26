// What the panel may know of an object that is not the player's (a left click picks an enemy, an ally or a neutral to be looked at, `App.inspect`). The sim's `inspect` answers for any object:
// its health and construction are on the object's model for anyone to see, but its supply boxes, its passengers and the rally point of a producer are not. Pure.
import type { InspectView } from '@threat-command/sim';

/** `v` as `viewer` may read it: whole for the viewer's own object, health, construction and disabled state only for any other. */
export function inspectFor(v: InspectView, owner: number, viewer: number): InspectView {
  if (owner === viewer) return v;
  // the queued path, the patrol loop and the guard circle are the orders of someone else's unit: not read either (K5)
  const { queue: _queue, patrol: _patrol, zone: _zone, guardRadius: _guardRadius, ammo: _ammo, ...rest } = v;
  return { ...rest, boxes: 0, passengers: [], rally: null };
}
