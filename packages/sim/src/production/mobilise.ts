// Owner: 2050 generals track, slice K6 (docs/plans/2050-generals-kiln-build.md section 1.5). `power.totalMobilisation` and `mobilise`: the Host capstone Total Mobilisation (solar.io: "every Drill Yard,
// Hive and Forge Crawler trains free Levies for 45 seconds"). A special power with no target.
//
//   launch   sets `PlayerState.mobiliseUntil` of the launching player to `seconds` from now (a launch while it runs keeps the later end, it does not stack). A disabled host refuses.
//   marker   `mobilise {template}` sits on the producers (assumption A1: the batches are made by the marker itself, free, outside the production queue, with no clicking). While the owner's timer
//            runs, a finished, undisabled marker makes one batch of `template` at its exit every build time of `template` (`Economy.calcTimeToBuild`, so the player's build-time effects apply, and the
//            producer's own train factor), the first one a build time after the power starts. A batch has the size the owner's `playerEffects.quantity` give the template (the Host's Levy 3), else the
//            producer's own quantity modifier, else 1. No money is taken. A batch the exit has no door for is finished on the next ticks. When the timer ends, a batch not yet due is never made.
//   end      the economy step clears the record the tick `world.tick` reaches `mobiliseUntil`; a marker sees that on its own update and forgets its schedule.
//   state    the timer is one number on the player (hashed only while present); each marker keeps the tick its next batch is due and the units still owed of the batch now due, saved, and hashed only
//            while the owner's timer runs. No random draw.

import type { MobiliseConfig, TotalMobilisationPowerConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, HashWriter, PowerSlot, PowerSource, PowerTarget, SimObject, Sleep, UpdateContext, World } from '../contracts';
import { TICKS_PER_SECOND } from '../contracts';
import { hasStatus } from '../core/status';
import { moduleKey } from '../combat/slots';
import { persistClasses } from '../persist/registry';
import { powerComponent } from '../power/modules';
import { playerFactor } from '../player/factors';
import { exitOf } from './runtime';
import { batchSize, trainFactorOf } from './production';

const isDisabled = (o: SimObject): boolean => (o.disabled[0] ?? 0) !== 0;
const gone = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying') || hasStatus(o.status, 'underConstruction') || hasStatus(o.status, 'sold');

class Mobilise implements Component {
  readonly type = 'mobilise';
  /** The tick the next batch is due; 0 while no power runs for the owner. */
  private nextAt = 0;
  /** Units still owed of the batch that fell due. */
  private owed = 0;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: MobiliseConfig, private readonly world: World) {}

  private interval(): number {
    const template = this.world.content.template(this.cfg.template);
    if (template === undefined) return 0;
    let total = this.world.services.economy.calcTimeToBuild(this.obj.owner, template);
    const factor = trainFactorOf(this.obj);
    if (factor !== undefined) total *= playerFactor(this.world, this.obj.owner, factor);
    return Math.max(1, Math.round(total));
  }

  update(ctx: UpdateContext): Sleep {
    const until = this.world.players[this.obj.owner]?.mobiliseUntil;
    if (until === undefined || ctx.tick >= until) {
      this.nextAt = 0;
      this.owed = 0;
      return 1;
    }
    if (gone(this.obj) || isDisabled(this.obj) || this.obj.containedBy !== null) return 1; // a producer that is not working makes nothing and its clock waits
    if (this.nextAt === 0) {
      const interval = this.interval();
      if (interval === 0) return 1;
      this.nextAt = ctx.tick + interval;
    }
    if (this.owed === 0 && ctx.tick >= this.nextAt) {
      this.owed = batchSize(this.world, this.obj, this.cfg.template);
      this.nextAt += this.interval();
    }
    if (this.owed > 0) this.spawn();
    return 1;
  }

  /** The units of the batch owed that the exit has a door for. */
  private spawn(): void {
    const exit = exitOf(this.obj);
    const template = this.world.content.template(this.cfg.template);
    if (exit === undefined || template === undefined) { this.owed = 0; return; }
    while (this.owed > 0) {
      const door = exit.reserveDoor(template);
      if (door === null) return;
      const created = this.world.create(template.id, this.obj.owner, exit.createPoint(), this.obj.yaw, { producer: this.obj.id });
      exit.exitObject(created, door);
      this.world.buildComplete(created);
      this.world.emit({ type: 'unitProduced', producer: this.obj.id, id: created.id, template: template.id });
      this.owed--;
    }
  }

  writeHash(h: HashWriter): void {
    if (this.nextAt !== 0) { h.u32(this.nextAt); h.u32(this.owed); }
  }
}

const markFactory: ComponentFactory = {
  type: 'mobilise',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    return new Mobilise(moduleKey(obj, ctx, 'mobilise'), obj, config as unknown as MobiliseConfig, ctx.world);
  },
};

const powerFactory: ComponentFactory = {
  type: 'power.totalMobilisation',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx) {
    const cfg = config as unknown as TotalMobilisationPowerConfig;
    const world = ctx.world;
    return powerComponent('power.totalMobilisation', obj, world, moduleKey(obj, ctx, 'power.totalMobilisation'), { ...cfg, locked: false }, false, (_slot: () => PowerSlot, _target: PowerTarget, _source: PowerSource) => {
      if (isDisabled(obj)) return false;
      const player = world.players[obj.owner];
      if (player === undefined) return false;
      const until = world.tick + Math.max(1, Math.round(cfg.seconds * TICKS_PER_SECOND));
      player.mobiliseUntil = Math.max(player.mobiliseUntil ?? 0, until);
      return true;
    });
  },
};

export const mobiliseFactories: readonly ComponentFactory[] = [powerFactory, markFactory];

persistClasses(Mobilise);
