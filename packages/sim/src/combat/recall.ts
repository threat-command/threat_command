// Owner: 2050 (FI-6a-8, docs/components/recall-projector.md). `recall`: the Mender's power. A special power with no target: the infantry the object carries are put out and placed at the
// exit of the nearest own Muster Point (`teleportTo`, spatial/teleport.ts, the move the Wraith's Blink shares), each at the first free standing point around that exit out to `spread`.
//
// The verdict is `targetVerdict`, which `powerTargetVerdict` asks for the control bar, the sim and the AI alike. It refuses (`invalidTarget`) when the caster is not free (contained, dead,
// under construction), carries nobody, has no finished own building of the destination kinds with an exit, or when not even the first passenger has a free point to stand on. A refused press
// does not start the reload (the kernel starts it only on `markTriggered`). The nearest building is the one nearest the caster (squared distance, the lower id on a tie).
//
// The component keeps no state; the reload is the power slot's. No random draw: the search for a point uses a fixed start angle (`findPositionAround`), and the passengers go out in list order.

import type { RecallConfig } from '@threat-command/packs/sim';
import type { CommandRejectReason, Component, ComponentFactory, ContainSlot, Ctx, DeathInfo, HashWriter, PowerSlot, PowerTarget, SimObject, Sleep, Vec3, World } from '../contracts';
import { SLEEP_FOREVER } from '../contracts';
import { hasStatus } from '../core/status';
import { groundHeight } from '../ocl/runtime';
import { persistClasses } from '../persist/registry';
import { addSpecialPowerUpdate } from '../power/updateSlot';
import type { SpecialPowerUpdate } from '../power/updateSlot';
import { exitOf } from '../production/runtime';
import { findPositionAround } from '../spatial/findPosition';
import { teleportTo } from '../spatial/teleport';
import { moduleKey } from './slots';

const dead = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying');

export class RecallBody implements Component, SpecialPowerUpdate {
  readonly type = 'recall';

  constructor(readonly key: string, private readonly obj: SimObject, readonly cfg: RecallConfig, private readonly world: World) {}

  serves(power: string): boolean {
    return this.cfg.specialPower !== null && power === this.cfg.specialPower;
  }

  /** The live objects the caster carries, in the container's list order. */
  private carried(): SimObject[] {
    const contain = this.obj.slots.contain as ContainSlot | undefined;
    if (contain === undefined) return [];
    const out: SimObject[] = [];
    for (const id of contain.passengers()) {
      const r = this.world.get(id);
      if (r !== undefined && !dead(r) && r.containedBy === this.obj.id) out.push(r);
    }
    return out;
  }

  /** The nearest finished own building that carries every destination kind and has an exit, with that exit's point; null when there is none. */
  private destination(): { building: SimObject; at: Vec3 } | null {
    const { world, obj, cfg } = this;
    let best: SimObject | null = null;
    let bestD = Number.POSITIVE_INFINITY;
    for (const o of world.objects()) {
      if (o.owner !== obj.owner || dead(o) || hasStatus(o.status, 'underConstruction') || exitOf(o) === undefined) continue;
      if (!cfg.destinationKinds.every((k) => o.template.kinds.includes(k))) continue;
      const dx = o.pos.x - obj.pos.x;
      const dy = o.pos.y - obj.pos.y;
      const d = dx * dx + dy * dy;
      if (d < bestD || (d === bestD && best !== null && o.id < best.id)) { best = o; bestD = d; }
    }
    if (best === null) return null;
    const p = (exitOf(best) as NonNullable<ReturnType<typeof exitOf>>).createPoint();
    return { building: best, at: p };
  }

  /** The first free standing point for `rider` around the exit point, or null. */
  private spotFor(rider: SimObject, at: Vec3): Vec3 | null {
    const centre = { x: at.x, y: at.y, z: groundHeight(this.world, at.x, at.y) };
    return findPositionAround(this.world, centre, { minRadius: 0, maxRadius: this.cfg.spread, startAngle: 0, ignore: rider.id, probe: rider.geometry });
  }

  /** Whether the caster may recall now (the shared verdict). */
  targetVerdict(_power: string, _target: PowerTarget): CommandRejectReason | null {
    const { obj } = this;
    if (obj.containedBy !== null || dead(obj) || hasStatus(obj.status, 'underConstruction')) return 'invalidTarget';
    const riders = this.carried();
    const dest = riders.length === 0 ? null : this.destination();
    if (riders.length === 0 || dest === null) return 'invalidTarget';
    return this.spotFor(riders[0] as SimObject, dest.at) === null ? 'invalidTarget' : null;
  }

  initiate(power: string, target: PowerTarget): boolean {
    const { world, obj } = this;
    if (this.targetVerdict(power, target) !== null) return false;
    const dest = this.destination() as NonNullable<ReturnType<RecallBody['destination']>>;
    const contain = obj.slots.contain as ContainSlot;
    for (const rider of this.carried()) {
      const spot = this.spotFor(rider, dest.at);
      if (spot === null) continue; // no room left: this one stays aboard
      contain.remove(rider);
      teleportTo(world, rider, spot);
    }
    world.powers.slotsOf(obj).find((s: PowerSlot) => s.def.id === power)?.markTriggered();
    return true;
  }

  update(): Sleep { return SLEEP_FOREVER; }

  onDie(_ctx: Ctx, _info: DeathInfo): void { /* nothing to undo */ }

  writeHash(_h: HashWriter): void { /* stateless */ }
}

export const recallFactory: ComponentFactory = {
  type: 'recall',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const body = new RecallBody(moduleKey(obj, ctx, 'recall'), obj, config as RecallConfig, ctx.world);
    addSpecialPowerUpdate(obj, body);
    return body;
  },
};

export const recallFactories: readonly ComponentFactory[] = [recallFactory];

persistClasses(RecallBody);
