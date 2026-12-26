// Owner: 2050 (FI-6c-9, docs/components/launch-passenger.md). `launchPassenger`: the Razor carries one Tick (a transport of the kind `latcher`) and throws it.
//
// A no-target-but-a-point power served by `specialPower`, behind a `power.ability` (`updateModuleStartsAttack`). Its verdict is the Tick's own: the Razor must carry a Tick, and the Tick's jet
// pack must be able to launch to the point (`JetPack.canLaunch`: within the Tick's `maxRange`, on the map, a free spot near it). With no passenger, or a point the Tick cannot reach, the
// order is refused and the power is not spent. Otherwise the Tick leaves the Razor at its place (`ContainSlot.remove`), its jet pack flies it to the point, and its latch is armed
// (`LatchBody.armLanding`): on landing it clamps onto an enemy ground vehicle within reach, or lands free. No random draw; the Razor keeps no state of its own.

import type { LaunchPassengerConfig } from '@threat-command/packs/sim';
import type { CommandRejectReason, Component, ComponentFactory, Ctx, HashWriter, PowerTarget, SimObject, World } from '../contracts';
import type { OpenContainSlot } from '../contain/types';
import { moduleKey } from '../combat/slots';
import { jetPackOf } from '../jetPack';
import type { JetPack } from '../jetPack';
import { latchOf } from '../latch';
import type { LatchBody } from '../latch';
import { persistClasses } from '../persist/registry';
import { addSpecialPowerUpdate } from '../power/updateSlot';
import type { SpecialPowerUpdate } from '../power/updateSlot';

export class LaunchBody implements Component, SpecialPowerUpdate {
  readonly type = 'launchPassenger';
  private world: World | undefined;

  constructor(readonly key: string, private readonly obj: SimObject, readonly cfg: LaunchPassengerConfig) {}

  onCreate(ctx: Ctx): void {
    this.world = ctx.world;
  }

  serves(power: string): boolean {
    return this.cfg.specialPower !== null && power === this.cfg.specialPower;
  }

  /** The Tick riding inside with its jet pack and its latch, or undefined. */
  private rider(): { rider: SimObject; jet: JetPack; latch: LatchBody } | undefined {
    const id = (this.obj.slots.contain as OpenContainSlot | undefined)?.passengers()[0];
    const rider = id === undefined ? undefined : this.world?.get(id);
    if (rider === undefined) return undefined;
    const jet = jetPackOf(rider);
    const latch = latchOf(rider);
    return jet === undefined || latch === undefined ? undefined : { rider, jet, latch };
  }

  /** The verdict for the point: `invalidTarget` with no Tick inside or when its jet pack cannot launch there. Shared by the order, the control bar and the AI. */
  targetVerdict(_power: string, target: PowerTarget): CommandRejectReason | null {
    return this.rider()?.jet.canLaunch(target) === true ? null : 'invalidTarget';
  }

  initiate(power: string, target: PowerTarget): boolean {
    const world = this.world as World;
    const parts = this.rider();
    if (parts === undefined || !parts.jet.canLaunch(target)) return false; // the verdict's own check, before anything leaves the Razor
    const slot = this.obj.slots.contain as OpenContainSlot;
    slot.remove(parts.rider); // out of the Razor, at its place
    if (!parts.jet.initiate(power, target)) {
      slot.add(parts.rider); // not reached: `canLaunch` checked the same launch
      return false;
    }
    parts.latch.armLanding(world);
    // the Razor's own power recharges from the launch (`updateModuleStartsAttack`), as the jet pack's does for its own unit
    const at = target.pos ?? (target.obj === undefined ? undefined : world.get(target.obj)?.pos);
    world.powers.slotsOf(this.obj).find((s) => s.def.id === power)?.markTriggered(at === undefined ? undefined : { x: at.x, y: at.y }, target.obj);
    return true;
  }

  /** Stateless: the Tick's flight and latch are hashed where they live. */
  writeHash(_h: HashWriter): void {}
}

const launchPassengerFactory: ComponentFactory = {
  type: 'launchPassenger',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const body = new LaunchBody(moduleKey(obj, ctx, 'launchPassenger'), obj, config as LaunchPassengerConfig);
    addSpecialPowerUpdate(obj, body);
    return body;
  },
};

export const launchPassengerFactories: readonly ComponentFactory[] = [launchPassengerFactory];

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(LaunchBody);
