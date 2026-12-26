// Owner: 2050 (Kiln Breaker Thermite Charge, docs/components/special-ability.md). `chargeRider`: the helper object a `specialAbility` plants on an enemy vehicle. `init(target)` puts it on the
// target, `offsetZ` above it; every tick it follows the target, and it is destroyed without a blast when the target is dead. What it does when its time runs out is not its own: the
// helper's `lifetime` ends it and its `death.fireWeapon` fires the blast. No random draw.

import type { ChargeRiderConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, HashWriter, ObjectId, SimObject, Sleep, World } from '../contracts';
import { SLEEP_FOREVER } from '../contracts';
import { persistClasses } from '../persist/registry';
import { moduleKey } from '../combat/slots';
import { effectivelyDead } from './busy';

export class ChargeRider implements Component {
  readonly type = 'chargeRider';
  private targetId: ObjectId = 0;
  private armed = false;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: ChargeRiderConfig, private readonly world: World) {}

  /** The charge rides `target`. */
  init(target: SimObject): void {
    this.targetId = target.id;
    this.armed = true;
    this.obj.producer = target.id;
    this.place(target);
    this.world.wake(this.obj, this);
  }

  private place(target: SimObject): void {
    this.obj.pos.x = target.pos.x;
    this.obj.pos.y = target.pos.y;
    this.obj.pos.z = target.pos.z + this.cfg.offsetZ;
    this.world.services.partition.update(this.obj);
  }

  update(): Sleep {
    if (!this.armed) return SLEEP_FOREVER;
    const target = this.world.get(this.targetId);
    if (target === undefined || effectivelyDead(target)) {
      this.world.destroy(this.obj.id); // the target is gone: the charge goes with it, without a blast
      return 1;
    }
    this.place(target);
    return 1;
  }

  onDie(): void {
    this.armed = false;
  }

  writeHash(h: HashWriter): void {
    h.u32(this.targetId);
    h.bool(this.armed);
  }
}

export function chargeRiderOf(o: SimObject): ChargeRider | undefined {
  return o.components.find((c): c is ChargeRider => c.type === 'chargeRider');
}

export const chargeRiderFactory: ComponentFactory = {
  type: 'chargeRider',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    return new ChargeRider(moduleKey(obj, ctx, 'chargeRider'), obj, config as ChargeRiderConfig, ctx.world);
  },
};

persistClasses(ChargeRider);
