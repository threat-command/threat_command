// Owner: 2050 (FI-7 slice N, docs/components/null-cards.md). `power.nullCard`: the Null Directive's player-level power cards, Lean Draw and Overclock (Reroute went 2026-11-25). A special power with no
// target; the sim registers the factory only for content that configures the type (parts/u2050.ts), so every other world keeps its hash.
//
//   launch   starts the card's effect for the launching player (`Economy.startPowerCard`, player/economy.ts; the record is `PlayerState.powerCards`):
//              leanDraw   the player's units (not structures) draw half their upkeep for `seconds`;
//              overclock  the player's power output is doubled for `seconds`, then its power plants are offline (output 0) for `offlineSeconds`.
//   refused  a disabled host, and an Overclock while the last one (or its offline time) still runs: nothing starts and no cooldown is spent. Lean Draw launched while it runs
//            keeps the later end; it does not stack.
//   events   none: the HUD and the AI read `PlayerState.powerCards` (brown-out tier, production and consumption are the visible result).

import type { PowerNullCardConfig } from '@threat-command/packs/sim';
import { TICKS_PER_SECOND } from '../contracts';
import type { ComponentFactory, PowerSlot, PowerSource, PowerTarget, SimObject } from '../contracts';
import { moduleKey } from '../combat/slots';
import { powerComponent } from '../power/modules';

const isDisabled = (o: SimObject): boolean => (o.disabled[0] ?? 0) !== 0;

/** The settings of an object's power-card module, or undefined. */
export function nullCardConfigOf(o: SimObject): PowerNullCardConfig | undefined {
  for (const c of o.components) if (c.type === 'power.nullCard') return (c as unknown as { config(): PowerNullCardConfig }).config();
  return undefined;
}

const nullCardFactory: ComponentFactory = {
  type: 'power.nullCard',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx) {
    const cfg = config as unknown as PowerNullCardConfig;
    const world = ctx.world;
    const comp = powerComponent('power.nullCard', obj, world, moduleKey(obj, ctx, 'power.nullCard'), { ...cfg, locked: false }, false, (_slot: () => PowerSlot, _target: PowerTarget, _source: PowerSource) => {
      if (isDisabled(obj)) return false;
      if (cfg.effect === 'printSurge') { // Rapid Print Surge: a launch while it runs keeps the later end; the economy step clears the record
        const player = world.players[obj.owner];
        if (player === undefined) return false;
        player.printSurgeUntil = Math.max(player.printSurgeUntil ?? 0, world.tick + Math.max(1, Math.round(cfg.seconds * TICKS_PER_SECOND)));
        return true;
      }
      if (cfg.effect === 'foreclosure') { // Foreclosure: a launch while it runs keeps the later end; the economy step sweeps and clears the record (upkeep/foreclosure.ts)
        const player = world.players[obj.owner];
        if (player === undefined) return false;
        player.foreclosureUntil = Math.max(player.foreclosureUntil ?? 0, world.tick + Math.max(1, Math.round(cfg.seconds * TICKS_PER_SECOND)));
        return true;
      }
      if (cfg.effect !== 'leanDraw' && cfg.effect !== 'overclock') return false;
      return world.services.economy.startPowerCard(obj.owner, cfg.effect, cfg.seconds, cfg.offlineSeconds);
    });
    return Object.assign(comp, { config: () => cfg });
  },
};

export const nullCardFactories: readonly ComponentFactory[] = [nullCardFactory];
