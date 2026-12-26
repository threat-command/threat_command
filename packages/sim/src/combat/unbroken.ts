// Owner: 2050 generals track, slice K6 (docs/plans/2050-generals-kiln-build.md section 1.5). `power.unbroken` and `unbroken`: the Ironclad capstone Unbroken (solar.io: "vehicles cannot drop below 1 health for 20
// seconds"). A special power with no target.
//
//   launch   sets `PlayerState.unbrokenUntil` of the launching player to `seconds` from now (a launch while it runs keeps the later end, it does not stack). A disabled host refuses: nothing starts and no
//            cooldown is spent.
//   marker   `unbroken` sits on the vehicles the power keeps up (the toolchain marks Kiln vehicles that are not aircraft). While the marker's owner's timer runs, `Body.attemptDamage` lets no hit take
//            the object below 1 health. The floor is applied last, after armour and the other scalars, so it sees the amount that would be taken. It covers all damage, unresistable included, so the
//            unit's own heat burn and the Thermite Charge do not kill it (assumption A2). Damage at 1 health or less does nothing. A kill by script or removal is not damage and is not stopped.
//   end      the economy step clears the record the tick `world.tick` reaches `unbrokenUntil` (`player/economy.ts`); the next hit takes the object down as usual.
//   state    the timer is one number on the player, saved with the players and hashed only while present (`core/world.ts`). The marker holds no state of its own.
//
// Only 2050 content configures the types, and the registry is empty in every other world, so no Zero Hour state changes.

import type { UnbrokenPowerConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, PowerSlot, PowerSource, PowerTarget, SimObject, World } from '../contracts';
import { TICKS_PER_SECOND } from '../contracts';
import { persistClasses } from '../persist/registry';
import { powerComponent } from '../power/modules';
import { moduleKey } from './slots';

const isDisabled = (o: SimObject): boolean => (o.disabled[0] ?? 0) !== 0;

// persist: shell - filled by the marker's constructor, so a load's rebuilt object registers its own
const marked = new WeakSet<SimObject>();

/** True while the player's power runs (`PlayerState.unbrokenUntil` is the first tick it is over). */
export function unbrokenOn(world: World, player: number): boolean {
  const until = world.players[player]?.unbrokenUntil;
  return until !== undefined && world.tick < until;
}

/** The most `amount` of damage `obj` may take now: the amount itself, or what leaves it 1 health (0 at 1 or less) while its owner's Unbroken runs and it carries the marker. */
export function unbrokenCap(world: World, obj: SimObject, amount: number, health: number): number {
  if (!marked.has(obj) || !unbrokenOn(world, obj.owner)) return amount;
  return Math.min(amount, Math.max(0, health - 1));
}

class UnbrokenMark implements Component {
  readonly type = 'unbroken';
  constructor(readonly key: string, obj: SimObject) {
    marked.add(obj);
  }

  writeHash(): void {
    // no state of its own: the owner's timer is hashed with the players
  }
}

const markFactory: ComponentFactory = {
  type: 'unbroken',
  phase: 'normal',
  status: 'ported',
  create(obj, _config, ctx): Component {
    return new UnbrokenMark(moduleKey(obj, ctx, 'unbroken'), obj);
  },
};

const powerFactory: ComponentFactory = {
  type: 'power.unbroken',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx) {
    const cfg = config as unknown as UnbrokenPowerConfig;
    const world = ctx.world;
    return powerComponent('power.unbroken', obj, world, moduleKey(obj, ctx, 'power.unbroken'), { ...cfg, locked: false }, false, (_slot: () => PowerSlot, _target: PowerTarget, _source: PowerSource) => {
      if (isDisabled(obj)) return false;
      const player = world.players[obj.owner];
      if (player === undefined) return false;
      const until = world.tick + Math.max(1, Math.round(cfg.seconds * TICKS_PER_SECOND));
      player.unbrokenUntil = Math.max(player.unbrokenUntil ?? 0, until);
      return true;
    });
  },
};

export const unbrokenFactories: readonly ComponentFactory[] = [powerFactory, markFactory];

persistClasses(UnbrokenMark);
