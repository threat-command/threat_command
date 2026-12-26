// How soon the running match wants each template's art, read off the objects it shows: the player's own first, then what else is on screen, and what is hidden from the player last
// (`ContentDownloader.demand`). Pure.
import { PRIORITY } from '@threat-command/client/content/download';
import type { Priority } from '@threat-command/client/content/download';
import type { Pose } from '../sim/snapshotStore';

export type DemandObject = Pick<Pose, 'template' | 'owner' | 'x' | 'y' | 'ghost' | 'obscured' | 'disguise' | 'deadTemplate'>;

export interface DemandView {
  /** The player whose screen this is. */
  viewer: number;
  /** The ground is not fogged or shrouded. */
  clear(x: number, y: number): boolean;
  /** Inside the camera's footprint. */
  onScreen(x: number, y: number): boolean;
}

/** By template, a wreck's art as `wreck:<template>` (the names `App.requestSkin` takes); a template takes the most urgent of its objects. */
export function artDemand(objects: Iterable<DemandObject>, view: DemandView): Map<string, Priority> {
  const out = new Map<string, Priority>();
  const want = (t: string, p: Priority): void => { if (p < (out.get(t) ?? Infinity)) out.set(t, p); };
  for (const o of objects) {
    let p: Priority;
    if (o.owner === view.viewer && !o.ghost) p = view.onScreen(o.x, o.y) ? PRIORITY.own : PRIORITY.ownAway;
    // a ghost is drawn on fogged ground; an object under an enemy's base shield is only a blur
    else if (o.obscured === true || (!o.ghost && !view.clear(o.x, o.y))) p = PRIORITY.unseen;
    else p = view.onScreen(o.x, o.y) ? PRIORITY.inView : PRIORITY.needed;
    want(o.template, p);
    if (o.disguise !== null) want(o.disguise.template, p);
    if (o.deadTemplate != null) want(`wreck:${o.deadTemplate}`, p);
  }
  return out;
}
