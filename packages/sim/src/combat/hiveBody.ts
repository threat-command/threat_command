// `body.hive` (EA `HiveStructureBody`, HiveStructureBody.cpp:69-137). Spec: docs/components/hive-body.md.
//
// A structure body whose slaves (the Fire Base's soldiers, a spawner's drones) take the shots meant for the building: damage of a listed type goes to the slave nearest the shooter instead
// of the building (`PropagateDamageTypesToSlavesWhenExisting`; the Fire Base lists `SNIPER`, so a sniper cannot kill the building, it has to kill the garrison first). With no slave left
// the building takes it, unless the type is also swallowed (`SwallowDamageTypesIfSlavesNotExisting`: the damage is eaten, nothing happens). Every other type, and a shot whose shooter is
// unknown, hits the building as for any structure body.
// The slaves are the object's contained units (a garrison), or the units a `spawn` component keeps (a component that offers `closestSlave(pos)`: Milestone 6b WP-C's spawn modes).
// Built on the world's own `body.structure` factory: the hive body IS that body with one method replaced, so health, armour, damage states and the hash are unchanged.

import type { Component, ComponentFactory, DamageInfo, Vec3, SimObject } from '../contracts';
import { hasStatus } from '../core/status';

interface HiveConfig {
  propagateDamageTypesToSlavesWhenExisting: readonly string[];
  swallowDamageTypesIfSlavesNotExisting: readonly string[];
}

interface SlaveSource { closestSlave(pos: Vec3): SimObject | null }

function closestSlaveOf(hive: SimObject, world: Parameters<NonNullable<Component['onCreate']>>[0]['world'], pos: Vec3): SimObject | null {
  // persist: transient - a local search within one call
  let best: SimObject | null = null;
  let bestD = Number.POSITIVE_INFINITY;
  const consider = (o: SimObject | undefined): void => {
    if (o === undefined || hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying') || o.slots.body === undefined || o.slots.body.health <= 0) return;
    const d = ((o.pos.x - pos.x) * (o.pos.x - pos.x)) + ((o.pos.y - pos.y) * (o.pos.y - pos.y)) + ((o.pos.z - pos.z) * (o.pos.z - pos.z));
    if (d < bestD) { bestD = d; best = o; }
  };
  const spawn = hive.components.find((c) => typeof (c as Partial<SlaveSource>).closestSlave === 'function') as (Component & SlaveSource) | undefined;
  if (spawn !== undefined) return spawn.closestSlave(pos);
  for (const id of hive.slots.contain?.passengers() ?? []) consider(world.get(id));
  return best;
}

export const hiveBodyFactory: ComponentFactory = {
  type: 'body.hive',
  phase: 'normal',
  status: 'partial', // the slaves of a `spawn` component join with WP-C's spawn modes
  create(obj, config, ctx): Component {
    const structure = ctx.world.registry.get('body.structure');
    if (structure === undefined) throw new Error('body.hive needs the body.structure factory');
    const body = structure.create(obj, config, ctx);
    const cfg = config as HiveConfig;
    // persist: immutable - built from the config, never changed
    const propagate = new Set(cfg.propagateDamageTypesToSlavesWhenExisting ?? []);
    // persist: immutable - built from the config, never changed
    const swallow = new Set(cfg.swallowDamageTypesIfSlavesNotExisting ?? []);
    const slot = obj.slots.body as { attemptDamage(info: DamageInfo): void };
    const original = slot.attemptDamage.bind(slot);
    const world = ctx.world;
    slot.attemptDamage = (info: DamageInfo): void => {
      if (propagate.has(info.damageType)) {
        const shooter = info.source === null ? undefined : world.get(info.source);
        if (shooter !== undefined) {
          const slave = closestSlaveOf(obj, world, shooter.pos);
          if (slave !== null) {
            slave.slots.body?.attemptDamage(info); // "propagate damage and return!"
            return;
          }
          if (swallow.has(info.damageType)) return; // "no slave to give to, so eat it"
        }
      }
      original(info); // "nothing to propagate, so damage me instead!"
    };
    (body as { type: string }).type = 'body.hive';
    return body;
  },
};

export const hiveBodyFactories: readonly ComponentFactory[] = [hiveBodyFactory];
