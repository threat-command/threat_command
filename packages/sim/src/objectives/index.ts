// 2050 objectives (docs/components/objective.md, docs/plans/2050-objectives-build.md section 2): the `objective` component of a capturable map structure.
//   - It follows the owner: while a player holds the structure the weapon-set condition `heldWeaponSetFlag` is on (a second weapon set replaces the unheld one), and while nobody does it is off.
//     A structure whose config names no flag keeps its weapons across a capture (the drone tower).
//   - Who it fires on is `objectiveHostility` (hostility.ts), asked by `canAutoTarget`. The engagement in progress ends at a capture without help from here: `World.changeOwner` idles every
//     object it moves (EA `onCapture`), so a shot never keeps going at a unit that is now on the holder's side; the next mood check picks again.
//   - `objectiveHolders(world)` lists every living objective with its owner, derived from the objects, so it adds no state.
// The component holds no state of its own. A role that needs some (the factory's next tick) adds a behaviour to `ROLE_BEHAVIOURS` and writes it in its own hash.
// No random draw.

import type { ObjectiveConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, CreateContext, Ctx, HashWriter, ObjectId, PlayerIndex, SimObject, Sleep, UpdateContext, World } from '../contracts';
import { SLEEP_FOREVER } from '../contracts';
import { hasStatus } from '../core/status';
import { moduleKey } from '../combat/slots';
import { persistClasses } from '../persist/registry';
import { makeFactoryRole } from './factory';
import { objectiveConfigOf } from './hostility';

export { objectiveConfigOf, objectiveHostility } from './hostility';
export type { ObjectiveHostility } from './hostility';
export { FACTORY_DEFAULT_PERIOD_SECONDS, factoryGroupFor } from './factory';

/** What one role adds to the component: its own update, what it does on a capture, and the state it hashes. */
export interface ObjectiveRoleBehaviour {
  update?(ctx: UpdateContext): Sleep;
  onOwnerChanged?(ctx: Ctx, from: PlayerIndex, to: PlayerIndex): void;
  writeHash?(h: HashWriter): void;
}

type RoleMaker = (obj: SimObject, cfg: ObjectiveConfig, ctx: CreateContext) => ObjectiveRoleBehaviour;

/** The role behaviours, by role. The factory (`factory.ts`, slice O3) is registered here; the cannon, the drone tower and the solar tower need none (the weapons, `autoHeal` and `autoDeposit` follow the owner by themselves). */
const ROLE_BEHAVIOURS: Partial<Record<ObjectiveConfig['role'], RoleMaker>> = { factory: makeFactoryRole };

class ObjectiveBody implements Component {
  readonly type = 'objective';
  private readonly role: ObjectiveRoleBehaviour | undefined;

  constructor(readonly key: string, private readonly obj: SimObject, readonly cfg: ObjectiveConfig, ctx: CreateContext) {
    this.role = ROLE_BEHAVIOURS[cfg.role]?.(obj, cfg, ctx);
  }

  /** The first update puts the weapon set right for the owner the object was made with; after that it only wakes for its role. */
  update(ctx: UpdateContext): Sleep {
    this.syncWeapons();
    return this.role?.update?.(ctx) ?? SLEEP_FOREVER;
  }

  onOwnerChanged(ctx: Ctx, from: PlayerIndex, to: PlayerIndex): void {
    this.syncWeapons();
    if (this.role === undefined) return;
    this.role.onOwnerChanged?.(ctx, from, to);
    ctx.world.wake(this.obj, this); // a role that sleeps between its ticks re-plans its sleep for the new holder
  }

  private syncWeapons(): void {
    const flag = this.cfg.heldWeaponSetFlag;
    if (flag !== null) this.obj.slots.weapons?.setWeaponSetCondition(flag, this.obj.owner !== 0);
  }

  writeHash(h: HashWriter): void {
    this.role?.writeHash?.(h);
  }
}

export const objectiveFactory: ComponentFactory = {
  type: 'objective',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    return new ObjectiveBody(moduleKey(obj, ctx, 'objective'), obj, config as ObjectiveConfig, ctx);
  },
};

export const objectiveFactories: readonly ComponentFactory[] = [objectiveFactory];

export interface ObjectiveHolder {
  id: ObjectId;
  template: string;
  role: ObjectiveConfig['role'];
  /** The holder, or 0 while nobody holds it. */
  owner: PlayerIndex;
}

/** Every living objective, in ascending object id, with its current owner. Domination and the generals' holding promotion read this and the `ownerChanged` event (reason `capture`). */
export function objectiveHolders(world: World): ObjectiveHolder[] {
  const out: ObjectiveHolder[] = [];
  for (const o of world.objects()) {
    const cfg = objectiveConfigOf(o.template);
    if (cfg === null || hasStatus(o.status, 'destroyed')) continue;
    out.push({ id: o.id, template: o.template.id, role: cfg.role, owner: o.owner });
  }
  return out.sort((a, b) => a.id - b.id);
}

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(ObjectiveBody);
