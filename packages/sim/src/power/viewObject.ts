// Owner: WP-A (Milestone 6b). EA `SpecialPowerModule::createViewObject` (SpecialPowerModule.cpp:486): when a power fires and its template has a `ViewObjectRange` and a
// `ViewObjectDuration`, a short-lived object of the owner clears the shroud around the target, so the player watches what the power does.
//
// The object is `GlobalData.SpecialPowerViewObject`'s template. `gameData` does not carry that name (the importer files it as skin), so the template is found by its id: the first
// whose id is `SpecialPowerViewObject` or ends in `.SpecialPowerViewObject` (the stock id is `zh.SpecialPowerViewObject`). No such template, no view object (EA's "return").
// Its life is `viewObjectTicks` (a `deletion` component, `setLifetimeRange` as EA does). Deviation, in docs/components/special-powers.md: the shroud-clearing RANGE of the object is
// the template's own, because a per-object clear range lives in the vision service (WP-B's `dynamicShroudClearingRange`); `def.viewObjectRange` is not applied until it does.

import type { Component, PlayerIndex, SpecialPowerDef, Vec2, World } from '../contracts';

type Lifetimed = Component & { setLifetimeRange(world: World, min: number, max: number): void };
const isLifetimed = (c: Component): c is Lifetimed => (c.type === 'deletion' || c.type === 'lifetime') && typeof (c as Partial<Lifetimed>).setLifetimeRange === 'function';

const NAME = 'SpecialPowerViewObject';
// persist: cache - per world, the view-object template found in the content
const found = new WeakMap<World, string | null>();

/** The view object's template id in this world's content, or null. */
export function viewObjectTemplate(world: World): string | null {
  const cached = found.get(world);
  if (cached !== undefined) return cached;
  let id: string | null = null;
  for (const t of world.content.templates) {
    if (t.id === NAME || t.id.endsWith(`.${NAME}`)) {
      id = t.id;
      break;
    }
  }
  found.set(world, id);
  return id;
}

/** Creates the power's view object at `pos`, or nothing. Returns whether one was made. */
export function createViewObject(world: World, def: SpecialPowerDef, owner: PlayerIndex, pos: Vec2 | undefined): boolean {
  if (pos === undefined || def.viewObjectRange === 0 || def.viewObjectTicks === 0) return false; // "We don't want a view object at all."
  const template = viewObjectTemplate(world);
  if (template === null) return false;
  const obj = world.create(template, owner, { x: pos.x, y: pos.y, z: 0 }, 0);
  world.buildComplete(obj);
  for (const c of obj.components) if (isLifetimed(c)) c.setLifetimeRange(world, def.viewObjectTicks, def.viewObjectTicks);
  return true;
}
