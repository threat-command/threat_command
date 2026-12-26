// The upgrade mux (plan 3.6, EA `UpgradeMux` / `Object::updateUpgradeModules`). Real (phase 0 kernel); owner after
// phase 0: orchestrator. WP-A writes the 15 upgrade module types on top of `UpgradeModuleHandle`; this file decides
// WHEN a module fires. Spec: docs/components/upgrade-mux.md.
//
// A module fires once, when the object's upgrade mask (the owner's completed player upgrades united with the object's
// own upgrades) satisfies it and nothing it conflicts with is in the mask. With `requiresAll` every trigger must be in
// the mask, otherwise any one; a module with no triggers fires at the first update. Removals run before the effect.
// Nothing fires while the object is under construction.

import type { Ctx, SimObject, UpgradeModuleHandle, World } from '../contracts';
import { hasStatus } from './status';

/** True when `handle` would fire for this mask (EA `UpgradeMux::wouldUpgrade`): not executed, no conflict, triggers satisfied. */
export function wouldUpgrade(handle: UpgradeModuleHandle, mask: ReadonlySet<string>): boolean {
  if (handle.executed) return false;
  for (const c of handle.conflictsWith) if (mask.has(c)) return false;
  if (handle.triggeredBy.length === 0) return true;
  return handle.requiresAll ? handle.triggeredBy.every((t) => mask.has(t)) : handle.triggeredBy.some((t) => mask.has(t));
}

/** The mask of an object: its owner's completed player upgrades plus its own object upgrades. */
export function upgradeMask(world: World, obj: SimObject): Set<string> {
  const mask = new Set<string>(world.players[obj.owner]?.upgrades ?? []);
  for (const u of obj.upgrades) mask.add(u);
  return mask;
}

/**
 * Runs every upgrade module of `obj` the current mask satisfies, in module order. The mask is re-read before each module,
 * because a module's removal list (or a module that grants an upgrade) changes it.
 */
export function updateUpgradeModules(world: World, obj: SimObject, ctxFor: (o: SimObject) => Ctx): void {
  if (hasStatus(obj.status, 'underConstruction')) return;
  for (const component of obj.components) {
    const handle = component.upgrade;
    if (handle === undefined) continue;
    if (!wouldUpgrade(handle, upgradeMask(world, obj))) continue;
    for (const removed of handle.removes) removeObjectUpgrade(world, obj, removed, ctxFor);
    handle.apply(ctxFor(obj));
    handle.executed = true;
  }
}

export function giveObjectUpgrade(world: World, obj: SimObject, upgrade: string, ctxFor: (o: SimObject) => Ctx): void {
  if (obj.upgrades.has(upgrade)) return;
  obj.upgrades.add(upgrade);
  updateUpgradeModules(world, obj, ctxFor);
}

/** EA `Object::removeUpgrade`: drops the upgrade and resets every executed module it triggered (`UpgradeMux::resetUpgrade`). */
export function removeObjectUpgrade(world: World, obj: SimObject, upgrade: string, ctxFor: (o: SimObject) => Ctx): void {
  if (!obj.upgrades.delete(upgrade)) return;
  for (const component of obj.components) {
    const handle = component.upgrade;
    if (handle === undefined || !handle.executed || !handle.triggeredBy.includes(upgrade)) continue;
    handle.reset?.(ctxFor(obj));
    handle.executed = false;
  }
}
