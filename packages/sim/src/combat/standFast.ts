// Owner: 2050 generals track, slice L5 (docs/components/stand-fast.md). `power.standFast` and `standFast`: the Hardlight capstone Stand Fast (solar.io, 2026-12-12: "every hard-light wall and dome on the
// map doubles its health for 30 seconds"). A special power with no target.
//
//   launch   sets `PlayerState.standFastUntil` of the launching player to `seconds` from now (a launch while it runs keeps the later end, it does not stack) and brings every marked object up to date.
//            A disabled host refuses: nothing starts and no cooldown is spent.
//   marker   `standFast` sits on the objects the power doubles: the hard-light walls (`target: health`: the object's own maximum and current health) and the Canopy (`target: dome`: the capacity
//            and the charge of its dome; the vehicle's own health is not touched). An object doubles while its owner's timer is running, whoever pressed.
//   edges    start: the maximum and the current value both double (the share of the maximum an object holds does not change). End: the maximum returns and the current value is cut by the same
//            ratio, so an object at half of its doubled health ends at half of its normal health and one at full ends at full. An object made during the 30 seconds doubles when it is made and
//            returns with the others at the end. An object that changes owner is brought up to date at once.
//   end      the economy step clears the record and brings every marked object up to date the tick `world.tick` reaches `standFastUntil` (`player/economy.ts`).
//   state    the timer is one number on the player, saved with the players and hashed only while present (`core/world.ts`), the kind Total Network keeps. Each marker keeps whether its object is
//            doubled now (saved; hashed only while it is); the dome keeps its own scale (`combat/dome.ts`). No random draw; the arithmetic is a doubling and a halving, exact in floating point.
//
// The sim registers the factories only for content that configures the types (parts/u2050.ts), so every other world keeps its hash.

import type { StandFastConfig, StandFastPowerConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, Ctx, HashWriter, PlayerIndex, PowerSlot, PowerSource, PowerTarget, SimObject, World } from '../contracts';
import { TICKS_PER_SECOND } from '../contracts';
import { persistClasses } from '../persist/registry';
import { powerComponent } from '../power/modules';
import { domeScaleOf } from './dome';
import { moduleKey } from './slots';

const isDisabled = (o: SimObject): boolean => (o.disabled[0] ?? 0) !== 0;

/** The factor Stand Fast puts on a wall's health and a dome's capacity. */
export const STAND_FAST_FACTOR = 2;

/** True while the player's power runs (`PlayerState.standFastUntil` is the first tick it is over). */
export function standFastOn(world: World, player: PlayerIndex): boolean {
  const until = world.players[player]?.standFastUntil;
  return until !== undefined && world.tick < until;
}

class StandFastMark implements Component {
  readonly type = 'standFast';
  /** The object is doubled now. */
  private on = false;

  constructor(readonly key: string, readonly obj: SimObject, readonly cfg: StandFastConfig, private readonly world: World) {}

  onCreate(_ctx: Ctx): void {
    this.sync();
  }

  onOwnerChanged(): void {
    this.sync();
  }

  /** Brings the object to what its owner's timer says: doubled while it runs, as it was made otherwise. */
  sync(): void {
    const want = standFastOn(this.world, this.obj.owner);
    if (want === this.on) return;
    this.on = want;
    if (this.cfg.target === 'dome') {
      domeScaleOf(this.obj, want ? STAND_FAST_FACTOR : 1, this.world.tick);
      return;
    }
    const body = this.obj.slots.body;
    if (body !== undefined) body.setMaxHealth(want ? body.maxHealth * STAND_FAST_FACTOR : body.maxHealth / STAND_FAST_FACTOR, 'preserveRatio');
  }

  writeHash(h: HashWriter): void {
    if (this.on) h.u8(1);
  }
}

/** Brings every marked object of the world to what its owner's timer says (a launch, and the tick a timer ends). In object id order. */
export function syncStandFast(world: World): void {
  for (const o of world.objects()) {
    for (const c of o.components) if (c instanceof StandFastMark) c.sync();
  }
}

const markFactory: ComponentFactory = {
  type: 'standFast',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    return new StandFastMark(moduleKey(obj, ctx, 'standFast'), obj, config as unknown as StandFastConfig, ctx.world);
  },
};

const powerFactory: ComponentFactory = {
  type: 'power.standFast',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx) {
    const cfg = config as unknown as StandFastPowerConfig;
    const world = ctx.world;
    return powerComponent('power.standFast', obj, world, moduleKey(obj, ctx, 'power.standFast'), { ...cfg, locked: false }, false, (_slot: () => PowerSlot, _target: PowerTarget, _source: PowerSource) => {
      if (isDisabled(obj)) return false;
      const player = world.players[obj.owner];
      if (player === undefined) return false;
      const until = world.tick + Math.max(1, Math.round(cfg.seconds * TICKS_PER_SECOND));
      player.standFastUntil = Math.max(player.standFastUntil ?? 0, until);
      syncStandFast(world);
      return true;
    });
  },
};

export const standFastFactories: readonly ComponentFactory[] = [powerFactory, markFactory];

// Save/load stage 2: the class a checkpoint may hold (persist/registry.ts). Whether the object is doubled is its own state and is saved; a load runs `onCreate` again and then writes the saved value in.
persistClasses(StandFastMark);
