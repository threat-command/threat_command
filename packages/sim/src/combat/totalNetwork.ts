// Owner: 2050 generals track, slice L5 (docs/components/total-network.md). `power.totalNetwork`: the Netrunner capstone Total Network (solar.io, 2026-12-12: "for 30 seconds every Argent unit on the map
// counts as linked"). A special power with no target.
//
//   launch   sets `PlayerState.totalNetworkUntil` of the launching player to `seconds` from now (a launch while it runs keeps the later end, it does not stack), and runs the Mesh sweep once so the
//            effect is on this tick. While the tick is below that value the player's weapon objects carry the `mesh` bonus condition wherever they stand, and their drones fire as if a joined node
//            reached them (`combat/aura.ts`). The economy step clears the record and sweeps again the tick it ends (`player/economy.ts`).
//   refused  a disabled host: nothing starts and no cooldown is spent.
//   state    one number on the player, saved with the players and hashed only while present (`core/world.ts`). The timer is the same kind as the Null Directive cards' (`PlayerState.powerCards`).
//
// The sim registers the factory only for content that configures the type (parts/u2050.ts), so every other world keeps its hash.

import type { TotalNetworkConfig } from '@threat-command/packs/sim';
import type { ComponentFactory, PowerSlot, PowerSource, PowerTarget, SimObject } from '../contracts';
import { TICKS_PER_SECOND } from '../contracts';
import { powerComponent } from '../power/modules';
import { MESH_CONDITION, sweepAura } from './aura';
import { moduleKey } from './slots';

const isDisabled = (o: SimObject): boolean => (o.disabled[0] ?? 0) !== 0;

const totalNetworkFactory: ComponentFactory = {
  type: 'power.totalNetwork',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx) {
    const cfg = config as unknown as TotalNetworkConfig;
    const world = ctx.world;
    return powerComponent('power.totalNetwork', obj, world, moduleKey(obj, ctx, 'power.totalNetwork'), { ...cfg, locked: false }, false, (_slot: () => PowerSlot, _target: PowerTarget, _source: PowerSource) => {
      if (isDisabled(obj)) return false;
      const player = world.players[obj.owner];
      if (player === undefined) return false;
      const until = world.tick + Math.max(1, Math.round(cfg.seconds * TICKS_PER_SECOND));
      player.totalNetworkUntil = Math.max(player.totalNetworkUntil ?? 0, until);
      sweepAura(world, MESH_CONDITION);
      return true;
    });
  },
};

export const totalNetworkFactories: readonly ComponentFactory[] = [totalNetworkFactory];
