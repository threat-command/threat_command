// Owner: WP-A. Fake buildings become real (GLA milestone): `Upgrade_BecomeReal*` destroys the fake and creates the real template at the same place, owner and heading.
// Engine type: `upgrade.replaceObject`. EA: ReplaceObjectUpgrade (ReplaceObjectUpgrade.cpp:67-110). Spec: docs/components/fake-buildings.md. Plan: docs/plans/milestone-gla.md sections 3.2, 5.14.
//
// EA removes the fake first ("occupation of cells is apparently not a refcount, but a flag"), then makes the replacement on the fake's transform for the same team, and runs the replacement's create
// modules' `onBuildComplete` ("This magically created thing needs to be considered as Built"). The replacement is a NEW object: full health, its own id, no name. (The plan's "same health ratio" is not
// in EA's source; the source wins.) The fake is destroyed, not killed: no death modules run, so no hole.

import type { ComponentFactory, SimObject, World } from '../contracts';
import { upgradeFactory } from './mux';
import type { MuxConfig } from './mux';

interface ReplaceObjectRuntime extends MuxConfig { replaceObject: string }

/** What `replaceObject` carries over besides the place, the owner and the heading. Both off is EA's own replacement: a new object at full health with its own id. */
export interface ReplaceCarry {
  /** The new object has the old one's health ratio (2050 pack and unpack, docs/components/pack-unpack.md). */
  healthRatio?: boolean;
  /** The old object's name goes to the new one. */
  name?: boolean;
  /** Emit `objectReplaced {from, to}` so the AI and the client can follow the new id (2050). */
  announce?: boolean;
  /** The new object replaces a built one rather than being built (2050 pack and unpack): its one-shot `spawn` (the free starting units) does not run again. */
  replacement?: boolean;
}

/**
 * The replace primitive of `upgrade.replaceObject` as a function: the object is destroyed (not killed: no death modules, no hole), a new one of `templateId` is made on its transform for the
 * same owner, and its create modules' `onBuildComplete` run. `carry` adds what 2050's pack and unpack need. Undefined when the template is unknown (nothing happens). No random draw.
 */
export function replaceObject(world: World, obj: SimObject, templateId: string, carry: ReplaceCarry = {}): SimObject | undefined {
  const template = world.content.template(templateId);
  if (template === undefined) return undefined; // "No such object in ReplaceObjectUpgrade": nothing happens
  const pos = { x: obj.pos.x, y: obj.pos.y, z: obj.pos.z };
  const yaw = obj.yaw;
  const owner = obj.owner;
  const body = obj.slots.body;
  const ratio = body !== undefined && body.maxHealth > 0 ? body.health / body.maxHealth : 1;
  const from = obj.id;
  world.destroy(from);
  const real = world.create(template.id, owner, pos, yaw);
  if (carry.name === true) world.transferName(obj, real);
  world.buildComplete(real, carry.replacement === true);
  const into = real.slots.body;
  if (carry.healthRatio === true && into !== undefined) into.changeHealth(into.maxHealth * ratio - into.health);
  if (carry.announce === true) {
    world.emit({ type: 'objectReplaced', from, to: real.id });
    world.services.victory.followReplaced?.(from, real.id); // ways to win: a Decapitation `startingHq` follows the pack and unpack
  }
  return real;
}

const replaceObjectFactory: ComponentFactory = upgradeFactory<ReplaceObjectRuntime>('upgrade.replaceObject', (obj, cfg, world) => ({
  apply(): void {
    replaceObject(world, obj, cfg.replaceObject);
  },
}));

export const replaceObjectFactories: readonly ComponentFactory[] = [replaceObjectFactory];
