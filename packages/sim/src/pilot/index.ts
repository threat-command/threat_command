// Owner: WP-C (Milestone 6b). Pilots: `death.ejectPilot` (EA `EjectPilotDie`, EjectPilotDie.cpp:84-112) and `pilotFindVehicle` (EA `PilotFindVehicleUpdate`, PilotFindVehicleUpdate.cpp:101-182).
// A destroyed vehicle runs its ground or air creation list (a pilot, usually veteran: `InheritsVeterancy`); the pilot carries a `crate.veterancy` with `isPilot`, and, for the computer
// player, a `pilotFindVehicle` that scans for a friendly ground vehicle that would gain a level and walks into it (the `enter` behaviour; the crate module does the promotion on the collision).
// Spec: docs/components/pilots.md. Deviations: EA's "move to the AI base once" when nothing is found needs the skirmish AI's base centre (WP-D) and is not ported.

import type { DeathEjectPilotConfig, PilotFindVehicleConfig } from '@threat-command/packs/sim';
import { SLEEP_FOREVER } from '../contracts';
import type { Component, ComponentFactory, Ctx, DeathInfo, HashWriter, SimObject, Sleep, UpdateContext, Vec3, World } from '../contracts';
import { isDieApplicable } from '../combat/death/common';
import { bodyOf, experienceOf, moduleKey } from '../combat/slots';
import { isValidCollector, levelsToGain, raisedLevel } from '../crates/collide';
import { isSignificantlyAboveTerrain } from '../ocl/runtime';
import { effectivelyDead } from '../specialAbility/busy';
import { persistClasses } from '../persist/registry';

export type PilotFindRuntimeConfig = Omit<PilotFindVehicleConfig, 'scanRateMs'> & { scanRateTicks: number };

export const ejectPilotFactory: ComponentFactory = {
  type: 'death.ejectPilot',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const cfg = config as DeathEjectPilotConfig;
    return {
      type: 'death.ejectPilot',
      key: moduleKey(obj, ctx, 'death.ejectPilot'),
      /** EA `onDie`: the air list when the object is significantly above the ground, else the ground list. */
      onDie(c: Ctx, info: DeathInfo): void {
        if (!isDieApplicable(cfg, c.self, info.damage)) return;
        const world = c.world;
        const ocl = isSignificantlyAboveTerrain(world, c.self) ? cfg.airOcl : cfg.groundOcl;
        if (ocl === null) return;
        const pos: Vec3 = { x: c.self.pos.x, y: c.self.pos.y, z: c.self.pos.z };
        const dealer = info.damage.source === null ? undefined : world.get(info.damage.source);
        world.services.ocl.run(ocl, { source: c.self, pos, yaw: c.self.yaw, owner: c.self.owner, ...(dealer === undefined ? {} : { target: dealer.id }) });
      },
      writeHash(_h: HashWriter): void {},
    };
  },
};

class PilotFindVehicle implements Component {
  readonly type = 'pilotFindVehicle';

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: PilotFindRuntimeConfig, private readonly world: World) {}

  update(ctx: UpdateContext): Sleep {
    const { world } = ctx;
    const me = this.obj;
    if (world.players[me.owner]?.type === 'human') return SLEEP_FOREVER; // "This is an ai only behavior."
    const ai = me.slots.ai;
    if (ai === undefined) return SLEEP_FOREVER;
    const rate = Math.max(1, this.cfg.scanRateTicks);
    if (!ai.isIdle()) return rate;
    const target = this.scan();
    if (target !== null) ai.enter(target.id, 'ai');
    return rate;
  }

  /** EA `scanClosestTarget`: the nearest friendly live vehicle that is healthy enough and that the pilot's veterancy crate would raise. */
  private scan(): SimObject | null {
    const { obj, cfg } = this;
    const crateSpec = obj.template.components.find((c) => c.type === 'crate.veterancy');
    if (crateSpec === undefined) return null;
    const crateCfg = crateSpec.config as Parameters<typeof levelsToGain>[0] & Parameters<typeof isValidCollector>[1];
    const ctx: Ctx = { tick: this.world.tick, world: this.world, self: obj };
    const levels = levelsToGain(crateCfg, obj);
    const around = this.world.services.partition.inRange(obj.pos, cfg.scanRange, 'center2d', (o) => o !== obj && o.owner === obj.owner && o.template.kinds.includes('vehicle') && !effectivelyDead(o));
    around.sort((a, b) => {
      const da = (a.pos.x - obj.pos.x) * (a.pos.x - obj.pos.x) + (a.pos.y - obj.pos.y) * (a.pos.y - obj.pos.y);
      const db = (b.pos.x - obj.pos.x) * (b.pos.x - obj.pos.x) + (b.pos.y - obj.pos.y) * (b.pos.y - obj.pos.y);
      return da - db || a.id - b.id;
    });
    for (const other of around) {
      const body = bodyOf(other);
      if (body === undefined) continue;
      if (body.health < body.maxHealth * cfg.minHealth) continue; // "If we're real healthy, don't bother looking for healing" (EA's comparison, kept as written)
      // would the pilot's collision do anything? (the checks of crate.veterancy, CrateCollide::isValidToExecute and VeterancyCrateCollide::isValidToExecute)
      if (!isValidCollector(ctx, crateCfg, obj, other)) continue;
      const xp = experienceOf(other);
      if (xp === undefined || !xp.trainable || levels <= 0 || raisedLevel(xp.level, levels) === xp.level) continue;
      if (other.layer === 'air') continue;
      return other;
    }
    return null;
  }

  writeHash(_h: HashWriter): void {}
}

export const pilotFindVehicleFactory: ComponentFactory = {
  type: 'pilotFindVehicle',
  phase: 'normal',
  status: 'partial',
  create(obj, config, ctx): Component {
    return new PilotFindVehicle(moduleKey(obj, ctx, 'pilotFindVehicle'), obj, config as PilotFindRuntimeConfig, ctx.world);
  },
};

export const pilotFactories: readonly ComponentFactory[] = [ejectPilotFactory, pilotFindVehicleFactory];

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(PilotFindVehicle);
