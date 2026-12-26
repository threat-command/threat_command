// Owner: 2050 (FI-7 slice V, docs/components/vision-hook.md). The vision service's 2050-only hook: a list of the objects that carry a `visionHook` component, kept per World.
//
// The service (vision/index.ts) reads it once per step. With nothing registered it does exactly what it always did, so a world whose content has no `visionHook` (Zero Hour, and every 2050 game
// that never fires Blind or Smoke Line) runs the vision step unchanged. The list is derived state: each component registers its object when it is created (a checkpoint load creates it again) and
// takes it out when the object dies, so a load needs nothing else. It lives in a WeakMap keyed by the World, never in a module-level list, so one game cannot see another's hook.

import type { SimObject } from '../contracts';
import { hasStatus } from '../core/status';

/** What one registered object asks of the vision step: a sight factor for `blinded` objects, or a no-clear band of this radius around itself. */
export interface HookEntry { readonly obj: SimObject; readonly blind: number | null; readonly band: number | null }

export interface VisionHooks {
  /** The registered entries by object id. */
  readonly entries: Map<number, HookEntry>;
  /** Set by every registration and removal: the service works its derived tables out again before it next reads them. */
  dirty: boolean;
}

const REGISTRY = new WeakMap<object, VisionHooks>(); // persist: derived - the per-world list of registered objects, rebuilt by each component's onCreate (a checkpoint load runs it again)

/** The hook list of a world, made empty the first time it is asked for. */
export function visionHooksOf(world: object): VisionHooks {
  let h = REGISTRY.get(world);
  if (h === undefined) {
    h = { entries: new Map(), dirty: false };
    REGISTRY.set(world, h);
  }
  return h;
}

export function registerVisionHook(world: object, entry: HookEntry): void {
  const h = visionHooksOf(world);
  h.entries.set(entry.obj.id, entry);
  h.dirty = true;
}

export function unregisterVisionHook(world: object, obj: SimObject): void {
  const h = visionHooksOf(world);
  if (h.entries.delete(obj.id)) h.dirty = true;
}

/** An entry stands while its object is in play: not dying, not destroyed, not still being built. */
export const entryStands = (e: HookEntry): boolean => !hasStatus(e.obj.status, 'destroyed') && !hasStatus(e.obj.status, 'dying') && !hasStatus(e.obj.status, 'underConstruction');
