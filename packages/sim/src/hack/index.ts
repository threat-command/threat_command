// Owner: Null Directive pilot P4 (docs/components/hack-power.md). `power.hackPower`: the hack launched from the main building. Engine extension with no Zero Hour counterpart: a Zero Hour pack never
// configures it, so no Zero Hour hash moves.
//
//   length    = min(maxSeconds, secondsPerHacker x hackers inside the host's `container.hackers` at launch), in ticks, then the target's firewall (below). Fixed at launch: nothing that happens
//               afterwards (a hacker leaving, dying in the open, the host falling) changes or stops it, because the disable is written to the world's timed-disable table at once.
//   category  = every finished, standing object of the target player that has any of the category's kinds or any of its components is disabled `hacked` for the length (the sim's own hack disable:
//               the one the Splicer's Disable Building uses; a hacked power plant stops producing, which browns the target out). Objects built later are not hacked.
//   cash      = `cash` takes floor(money x basisPoints x lengthTicks / (10000 x TICKS_PER_SECOND)) of the target's money (the formula is in whole ticks, so no float rounds) and pays it to the hacker.
//   firewall  = the target's own firewall: its hack module lists the upgrade ids of its levels in order (a level counts once the earlier ones are held); each level shortens an incoming hack by `firewallPercentPerLevel` percent of the
//               length (floor of ticks x (100 - percent x levels) / 100, never below zero).
// The launch emits `hackIncoming`; the end of the outage emits `hackEnded` (the ledger, combat/hackLedger.ts: exactly once per launch, on the tick the outage ends; a cash hack has no outage, so its
// `hackEnded` follows `hackIncoming` on the tick of the take). The cooldown is the special-power kernel's (a power with a reload, shown in publicTimers when the power is a public timer).
// unlock    = `requiresUpgrade` (a player upgrade id, the faction's hack uplink) registers the power locked (power/kernel.ts `locked`): never ready, no timer, no launch (the module refuses too, and the
//               bar's `needUpgrade` button says `prerequisites`) until the owner holds the upgrade and the building stands finished; then it unlocks, ready that tick (`readyOnUnlock`, the default)
//               or on its cooldown. No unlock upgrade: the power is the structure's from the start, as before.

import type { ComponentFactory, PlayerIndex, PowerSlot, PowerSource, PowerTarget, SimObject, World } from '../contracts';
import { CONSTRUCTION_COMPLETE, SLEEP_FOREVER, TICKS_PER_SECOND } from '../contracts';
import { disableUntil } from '../combat/timedDisable';
import { hacksOf } from '../combat/hackLedger';
import { moduleKey } from '../combat/slots';
import { hasStatus } from '../core/status';
import { powerComponent } from '../power/modules';

export interface HackCategoryRuntime { id: string; anyKind: readonly string[]; anyComponent: readonly string[] }
export interface HackPowerRuntime {
  specialPower: string | null;
  startsPaused: boolean;
  scriptedSpecialPowerOnly: boolean;
  secondsPerHacker: number;
  maxSeconds: number;
  cashBasisPointsPerSecond: number;
  categories: readonly HackCategoryRuntime[];
  firewallUpgrades: readonly string[];
  firewallPercentPerLevel: number;
  /** The player upgrade that unlocks the power (the hack uplink), or null: no gate. */
  requiresUpgrade: string | null;
  /** On unlocking, the power is ready at once (true, "ready on purchase") or starts its cooldown (false). */
  readyOnUnlock: boolean;
}

/** The reserved category id of the money hack. */
export const CASH_CATEGORY = 'cash';

const isDisabled = (o: SimObject): boolean => (o.disabled[0] ?? 0) !== 0;
const isGone = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying');

/** The settings of an object's hack module, or undefined. */
export function hackConfigOf(o: SimObject): HackPowerRuntime | undefined {
  for (const c of o.components) if (c.type === 'power.hackPower') return (c as unknown as { config(): HackPowerRuntime }).config();
  return undefined;
}

/** How many hackers sit in the host's container right now. */
export function hackersInside(host: SimObject): number {
  return host.slots.contain?.passengers().length ?? 0;
}

/** The length of a hack of `hackers` hackers in ticks, before the target's firewall. */
export function baseHackTicks(cfg: Pick<HackPowerRuntime, 'secondsPerHacker' | 'maxSeconds'>, hackers: number): number {
  return Math.min(cfg.maxSeconds, hackers * cfg.secondsPerHacker) * TICKS_PER_SECOND;
}

/** The target player's firewall levels: how many of the upgrades its own hack module lists it holds. The first object (lowest id) of the player with the module gives the list. */
export function firewallLevel(world: World, player: PlayerIndex): { levels: number; percentPerLevel: number } {
  const held = world.players[player]?.upgrades;
  if (held === undefined) return { levels: 0, percentPerLevel: 0 };
  for (const o of world.objects()) {
    if (o.owner !== player) continue;
    const cfg = hackConfigOf(o);
    if (cfg === undefined) continue;
    // level n counts only once levels 1 .. n-1 are held (a second level builds on the first)
    let levels = 0;
    while (levels < cfg.firewallUpgrades.length && held.has(cfg.firewallUpgrades[levels] as string)) levels++;
    return { levels, percentPerLevel: cfg.firewallPercentPerLevel };
  }
  return { levels: 0, percentPerLevel: 0 };
}

/** The length after the target's firewall: whole ticks, rounded down. */
export function shortenedHackTicks(baseTicks: number, levels: number, percentPerLevel: number): number {
  return Math.max(0, Math.floor((baseTicks * Math.max(0, 100 - percentPerLevel * levels)) / 100));
}

/** The cash a hack of `ticks` takes from `money`: whole ticks and basis points, no float. */
export function cashHackAmount(money: number, basisPointsPerSecond: number, ticks: number): number {
  return Math.floor((money * basisPointsPerSecond * ticks) / (10000 * TICKS_PER_SECOND));
}

/** Whether `o` is in the category: a kind or a component of its list. */
export function inCategory(o: SimObject, cat: HackCategoryRuntime): boolean {
  if (cat.anyKind.some((k) => o.template.kinds.includes(k))) return true;
  return o.components.some((c) => cat.anyComponent.includes(c.type));
}

/** The objects a hack of `category` on `player` switches off, in object id order. */
export function hackTargets(world: World, player: PlayerIndex, cat: HackCategoryRuntime): SimObject[] {
  const out: SimObject[] = [];
  for (const o of world.objects()) {
    if (o.owner !== player || isGone(o) || o.constructionPercent !== CONSTRUCTION_COMPLETE || hasStatus(o.status, 'underConstruction')) continue;
    if (inCategory(o, cat)) out.push(o);
  }
  return out;
}

const hackPowerFactory: ComponentFactory = {
  type: 'power.hackPower',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx) {
    const cfg = config as unknown as HackPowerRuntime;
    const world = ctx.world;
    const comp = powerComponent('power.hackPower', obj, world, moduleKey(obj, ctx, 'power.hackPower'), { ...cfg, locked: cfg.requiresUpgrade !== null }, false, (_slot: () => PowerSlot, target: PowerTarget, _source: PowerSource) => {
      if (isDisabled(obj)) return false;
      if (cfg.requiresUpgrade !== null && world.players[obj.owner]?.upgrades.has(cfg.requiresUpgrade) !== true) return false; // the bar refuses first (needUpgrade); this is the module's own gate
      const victim = target.player;
      if (victim === undefined || victim === obj.owner || world.players[victim] === undefined || world.relationship(obj.owner, victim) !== 'enemies') return false;
      const category = target.category;
      const cat = cfg.categories.find((c) => c.id === category);
      if (category !== CASH_CATEGORY && cat === undefined) return false;
      const hackers = hackersInside(obj);
      if (hackers < 1) return false; // nobody inside: nothing to hack with
      const tick = world.tick;
      // a campaign mission may keep power hacks off the person for a window (3.5: the first Deep Bore shot)
      const hold = category === 'power' && victim === 1 ? world.missionSpec?.setup.powerHackHold : undefined;
      if (hold !== undefined && tick >= hold.from * TICKS_PER_SECOND && tick < hold.to * TICKS_PER_SECOND) return false;
      const fw = firewallLevel(world, victim);
      const ticks = shortenedHackTicks(baseHackTicks(cfg, hackers), fw.levels, fw.percentPerLevel);
      if (category === CASH_CATEGORY) {
        const have = world.players[victim]?.money ?? 0;
        const take = Math.min(have, cashHackAmount(have, cfg.cashBasisPointsPerSecond, ticks));
        if (take > 0) {
          world.services.economy.withdraw(victim, take, 'hack');
          world.services.economy.deposit(obj.owner, take, 'hack');
        }
      } else {
        for (const o of hackTargets(world, victim, cat as HackCategoryRuntime)) disableUntil(world, o, 'hacked', world.tick + ticks);
      }
      world.emit({ type: 'hackIncoming', target: victim, by: obj.owner, category: category as string, durationTicks: ticks });
      // the end of the outage (a cash hack has none: it ends as it is taken)
      if (category === CASH_CATEGORY) world.emit({ type: 'hackEnded', target: victim, by: obj.owner, category: CASH_CATEGORY });
      else hacksOf(world)?.add(tick + ticks, victim, obj.owner, category as string, { from: tick, power: cfg.specialPower ?? '' });
      return true;
    });
    // a power with an unlock upgrade is registered locked (the kernel: never ready, not on the timer list, not activated by the building finishing) and a per-tick check lifts the lock once the
    // owner holds the upgrade and the building stands finished. Checking from `update` rather than reacting to the purchase makes the order of creation, `onBuildComplete` and the upgrade irrelevant
    // (a headquarters made with the upgrade already owned, or finished after it, unlocks the same way); the lock itself is the slot's state, which the kernel hashes and checkpoints.
    const locked = cfg.requiresUpgrade !== null;
    const unlockable = (): boolean => {
      if (!locked || hasStatus(obj.status, 'underConstruction') || obj.constructionPercent !== CONSTRUCTION_COMPLETE || isGone(obj)) return false;
      return world.players[obj.owner]?.upgrades.has(cfg.requiresUpgrade as string) === true;
    };
    const update = (): number => {
      const slot = world.powers.slotsOf(obj).find((x) => x.def.id === cfg.specialPower);
      if (slot === undefined || !slot.locked) return SLEEP_FOREVER;
      if (unlockable()) {
        slot.unlock(cfg.readyOnUnlock);
        return SLEEP_FOREVER;
      }
      return 1;
    };
    return Object.assign(comp, { config: () => cfg, ...(locked ? { update } : {}) });
  },
};

export const hackPowerFactories: readonly ComponentFactory[] = [hackPowerFactory];
