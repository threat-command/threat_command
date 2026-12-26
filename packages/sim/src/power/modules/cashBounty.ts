// Owner: WP-A. Cash Bounty (GLA milestone): a passive power that pays its owner a share of the cost of each enemy kill (`cashBounty` event, money reason `bounty`); only the highest level held applies.
// Engine type: `power.cashBounty`. EA: CashBountyPower (CashBountyPower.cpp:100-180) and `Player::doBountyForKill` (Player.cpp:2432). Spec: docs/components/cash-bounty.md. Plan: docs/plans/milestone-gla.md sections 3.2, 5.13.
//
// EA keeps the share on the PLAYER (`m_cashBountyPercent`): a CashBountyPower on a command centre raises it to its own `Bounty` when the player holds the power's required science (`onObjectCreated`,
// `onSpecialPowerCreation`), only ever upward (`if (bounty > controller->getCashBounty())`). `Object::scoreTheKill` then pays `ceil(cost * percent)` for every enemy kill by one of the player's objects.
// Here the module is inert data and `doBountyForKill` (called by `combat/body.ts` `scoreTheKill`, the same place EA calls it) raises `PlayerState.cashBountyPercent` from the live modules before it pays,
// so the share is exactly as high as the best module the player holds the science for, whenever the science was bought, and it stays when the command centre dies (EA never lowers it).

import type { Component, ComponentFactory, HashWriter, PlayerIndex, SimObject, World } from '../../contracts';
import { moduleKey } from '../../combat/slots';
import { hasStatus } from '../../core/status';
import { persistClasses } from '../../persist/registry';

/** `PowerCashBountyConfig` after `convertUnits`: `bountyPercent` is the share as a fraction (`bountyFraction`, 0.05 for the INI's 5 %). */
interface CashBountyRuntime {
  specialPower: string | null;
  bountyFraction: number;
}

/** The worlds that ever created a module, and for which players: the kill hook scans objects only for such a player. */
/** Save/load stage 2: per-world state (`World.persistent`). */
const ownersOf = (world: World): Set<PlayerIndex> => world.persistent('power.cashBountyOwners', () => new Set<PlayerIndex>());

function noteOwner(world: World, player: PlayerIndex): void {
  ownersOf(world).add(player);
}

class CashBounty implements Component {
  readonly type = 'power.cashBounty';
  constructor(readonly key: string, readonly cfg: CashBountyRuntime, private readonly world: World) {}
  /** A captured command centre: its new owner's kills pay (EA `CashBountyPower` reads the controlling player). */
  onOwnerChanged(_ctx: unknown, _from: PlayerIndex, to: PlayerIndex): void {
    noteOwner(this.world, to);
  }
  /** Stateless: the share lives on the player (hashed there). */
  writeHash(_h: HashWriter): void {}
}

const cashBountyFactory: ComponentFactory = {
  type: 'power.cashBounty',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const raw = (config ?? {}) as Partial<CashBountyRuntime>;
    const cfg: CashBountyRuntime = { specialPower: raw.specialPower ?? null, bountyFraction: typeof raw.bountyFraction === 'number' ? raw.bountyFraction : 0 };
    noteOwner(ctx.world, obj.owner);
    return new CashBounty(moduleKey(obj, ctx, 'power.cashBounty'), cfg, ctx.world);
  },
};

export const cashBountyFactories: readonly ComponentFactory[] = [cashBountyFactory];

/** EA `Player::hasScience(getRequiredScience())`: a power with no required science is held by anyone. */
function holdsScience(world: World, owner: PlayerIndex, power: string | null): boolean {
  if (power === null) return true;
  const required = world.content.specialPowers.get(power)?.requiredScience ?? null;
  return required === null || world.players[owner]?.sciences.has(required) === true;
}

/**
 * EA `CashBountyPower::onObjectCreated` / `onSpecialPowerCreation` over every module of the player: the best share among the modules whose science the player holds, raised into
 * `PlayerState.cashBountyPercent` (never lowered). Returns the player's share (0 when none).
 */
export function refreshCashBounty(world: World, player: PlayerIndex): number {
  const state = world.players[player];
  if (state === undefined) return 0;
  let best = state.cashBountyPercent ?? 0;
  if (ownersOf(world).has(player)) {
    for (const o of world.objects()) {
      if (o.owner !== player || hasStatus(o.status, 'destroyed')) continue;
      for (const c of o.components) {
        if (c.type !== 'power.cashBounty') continue;
        const cfg = (c as CashBounty).cfg;
        const share = Math.fround(cfg.bountyFraction);
        if (share > best && holdsScience(world, player, cfg.specialPower)) best = share;
      }
    }
  }
  if (best > (state.cashBountyPercent ?? 0)) state.cashBountyPercent = best;
  return best;
}

/**
 * EA `Player::doBountyForKill` (Player.cpp:2432), called by `Object::scoreTheKill` for an enemy kill after the skill points: nothing for a victim under construction (nor for the kinds
 * `scoreTheKill` ignores: a victim of a side that is not playable, or `ignoredInGui`); otherwise `ceil(cost * percent)` goes to the killer's player. The product is a float32, like EA's.
 * Returns the amount paid.
 */
export function doBountyForKill(world: World, killer: SimObject, victim: SimObject): number {
  if (world.players[victim.owner] === undefined || world.content.factions.get(world.players[victim.owner]?.faction ?? '')?.playable === false) return 0;
  if (victim.template.kinds.includes('ignoredInGui')) return 0;
  const percent = refreshCashBounty(world, killer.owner);
  if (percent <= 0) return 0;
  if (hasStatus(victim.status, 'underConstruction')) return 0;
  const cost = world.services.economy.calcCostToBuild(victim.owner, victim.template);
  const amount = Math.ceil(Math.fround(cost * percent));
  if (amount <= 0) return 0;
  world.services.economy.deposit(killer.owner, amount, 'bounty');
  world.emit({ type: 'cashBounty', player: killer.owner, killer: killer.id, victim: victim.id, amount });
  return amount;
}

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(CashBounty);
