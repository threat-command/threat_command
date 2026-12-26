// The player economy service (plan 5.2, 6.1; EA `Money`, `Energy`, `Player`). Phase 0: real and minimal but exact for
// money, energy accounting, brown-out, radar counts, player upgrades, sciences, rank and the two build formulas.
// Owner after phase 0: WP-A (extends it behind the `Economy` interface: kill scoring, production modifiers, sabotage).
// Spec: docs/components/player-economy.md. Money and energy are integers; every EA `Real` that decides a frame count is
// float32 per operation (decision M5-D5).

import type { CommandRejectReason, Economy, MoneyReason, ObjectId, PlayerIndex, PlayerState, PowerCards, SimObject, TemplateDef, UpgradeDef, World } from '../contracts';
import { withState } from '../persist/registry';
import { TICKS_PER_SECOND, VETERANCY_LEVELS } from '../contracts';
import { hasStatus } from '../core/status';
import { canPurchaseScience } from './science';
import { rankTableOf } from './ranks';
import { costFactor } from '../tech/costModifiers';
import { playerBuildTimeFactor, playerCostFactor } from './factors';
import { equivalentDefs } from '../content/equivalent';
import { rawUnitDraws, throttleOwner, unitDrawOf } from '../upkeep';
import { shedPoweredWeaponModes } from '../upkeep/poweredWeaponMode';
import { MESH_CONDITION, sweepAura } from '../combat/aura';
import { syncStandFast } from '../combat/standFast';
import { exchangeOf } from '../supply/exchange';
import { ledgerTotals, namesLedgerFactor } from './nullGrid';
import { foreclosureStep } from '../upkeep/foreclosure';

const f = Math.fround;

/** The payments a player's `assist.income` multiplies: money earned, not money moved (refund, sell, steal) and not script gifts (ai) or debug. */
const ASSIST_INCOME_REASONS: ReadonlySet<MoneyReason> = new Set<MoneyReason>(['supply', 'hack', 'bounty', 'crate']);

/** A player's `assist.buildTime` applied to a frame count; the stock path (no assist, or a factor of 1) returns the count untouched. */
function assistedFrames(frames: number, assist: PlayerState['assist']): number {
  if (assist === null || assist.buildTime === 1) return frames;
  return Math.max(1, Math.trunc(f(frames / f(assist.buildTime))));
}

/** A frame count scaled by a player's `playerEffects.buildTime` factor (2050); a factor of 1 (every Zero Hour player) returns the count untouched. */
function effectFrames(frames: number, factor: number): number {
  return factor === 1 ? frames : Math.max(1, Math.trunc(f(frames * factor)));
}

/** `ThingTemplate::calcTimeToBuild` / `UpgradeTemplate::calcTimeToBuild` arithmetic, exported for the vector tests. */
export function buildFrames(seconds: number, supplyRatio: number, speed: { penaltyModifier: number; min: number; max: number }, buildSpeed = 1): number {
  let t = Math.trunc(f(f(seconds) * 30)); // Int buildTime = getBuildTime() * LOGICFRAMES_PER_SECOND
  t = Math.trunc(f(t * f(buildSpeed))); // handicap
  t = Math.trunc(f(t * 1)); // 1 + production time change percent: none in stock skirmish
  const ratio = f(supplyRatio) > 1 ? 1 : f(supplyRatio);
  let short = f(1 - ratio);
  short = f(short * f(speed.penaltyModifier));
  let rate = f(1 - short);
  rate = Math.max(rate, f(speed.min));
  if (ratio < 1) rate = Math.min(rate, f(speed.max));
  if (rate <= 0) rate = f(0.01);
  return Math.trunc(f(t / rate));
}

/**
 * `ThingTemplate::calcTimeToBuild` "multiple build facilities" step (ThingTemplate.cpp:1578): for a template that appears at the
 * rally point, every completed facility beyond the first multiplies the time by `MultipleFactory` (an Int, truncated each time).
 */
export function multipleFactoryFrames(frames: number, facilities: number, multipleFactory: number): number {
  let t = frames;
  if (multipleFactory > 0) for (let i = 0; i < facilities - 1; i++) t = Math.trunc(f(t * f(multipleFactory)));
  return t;
}

/** 2050 Scrap: the scrap a player holds (0 for a player with none; `PlayerState.scrap` is absent until the first is taken). */
export function scrapOf(world: World, owner: PlayerIndex): number {
  return world.players[owner]?.scrap ?? 0;
}

/** 2050 Scrap: takes `amount` scrap from `owner` and returns true, or returns false and takes nothing when the player holds less. */
export function spendScrap(world: World, owner: PlayerIndex, amount: number): boolean {
  const player = world.players[owner];
  if (player === undefined || (player.scrap ?? 0) < amount) return false;
  player.scrap = (player.scrap ?? 0) - amount;
  return true;
}

/** Completed (not under construction), not destroyed objects of `owner` made from `template` (EA `countObjectsByThingTemplate`, ignoreUnderConstruction). */
export function countCompleted(world: World, owner: PlayerIndex, template: string): number {
  let n = 0;
  const wanted = world.content.template(template);
  for (const o of world.objects()) {
    // GLA milestone: EA counts by `isEquivalentTo`, so a Technical chassis is a Technical (content/equivalent.ts)
    const same = o.template.id === template || (wanted !== undefined && equivalentDefs(o.template, wanted));
    if (o.owner === owner && same && !hasStatus(o.status, 'underConstruction') && !hasStatus(o.status, 'destroyed')) n++;
  }
  return n;
}

/** `ThingTemplate::getBuildFacilityTemplate`: the first template of the first prerequisite block the player owns a completed object of. */
export function buildFacilityTemplate(world: World, owner: PlayerIndex, template: TemplateDef): string | null {
  const first = template.prerequisites[0];
  if (first === undefined || !('anyOfObjects' in first)) return null;
  for (const id of first.anyOfObjects) if (countCompleted(world, owner, id) > 0) return id;
  return null;
}

/**
 * A component that adds to its owner's economy beyond the template's `energy` (the control-rods and overcharge power bonus,
 * a radar upgrade) and takes it back when the object goes (EA module `onDelete`): `objectEnergy(obj, false)` calls it on
 * every destroyed object, so a sold, killed or destroyed building cannot leak a bonus.
 */
export interface EconomyContributor {
  releaseEconomy(): void;
  /** 2050 (`powerUpkeep`): called by `objectEnergy(obj, true)`, when the object is made complete, finishes construction or changes owner (before `reacquireEconomy`; it must be idempotent). */
  joinEconomy?(): void;
  /**
   * Milestone 6b: `World.changeOwner` released the contribution from the old owner (through `releaseEconomy`) and calls this once the new owner is set, so a component that
   * counted for the old owner counts for the new one (a radar facility, a control-rods bonus). Absent: the contribution stays released (a destroyed object, an overcharge that
   * a capture turns off).
   */
  reacquireEconomy?(): void;
}

export function createEconomy(world: World): Economy {
  const st = {
    /** Objects whose template energy is currently counted in their owner's totals. */
    counted: new Set<ObjectId>(),
  };
  const player = (p: PlayerIndex): PlayerState => {
    const s = world.players[p];
    if (s === undefined) throw new Error(`unknown player ${p}`);
    return s;
  };
  const isPowered = (o: SimObject): boolean => o.template.kinds.includes('powered');
  /** EA `Energy::m_powerSabotagedTillFrame`: sabotaged while the tick is below it (0 = never). */
  const sabotaged = (s: PlayerState): boolean => s.powerSabotagedUntil !== 0 && world.tick < s.powerSabotagedUntil;

  function hasRadar(p: PlayerIndex): boolean {
    const s = player(p);
    if (s.radarDisabled && s.radarDisableProofCount === 0) return false;
    return s.radarCount > 0;
  }

  /** The brown-out tiers of the player's faction (2050, docs/components/power-upkeep.md), or undefined for the single brown-out of every other faction. */
  const tiersOf = (p: PlayerIndex) => world.content.factions.get(player(p).faction)?.brownoutTiers;
  /** Whether the player's `powered` objects are offline: any brown-out for a faction without tiers, tier 3 for one with. */
  const poweredOffline = (s: PlayerState, tiered: boolean): boolean => (tiered ? (s.brownoutTier ?? 0) >= 3 : s.brownOut);

  // 2050 Null Directive cards (docs/components/null-cards.md). While `PlayerState.powerCards` exists it holds the raw totals; the effective ones are written to the player's fields.
  /** The plants' output with the card applied: doubled while Overclock runs, 0 while its offline time runs. */
  const effectiveProduction = (c: PowerCards): number => (world.tick < c.overclockUntil ? c.rawProduction * 2 : world.tick < c.offlineUntil ? 0 : c.rawProduction);
  /** The demand with the card applied: half of the units' draw is off while Lean Draw runs (whole numbers: the half is taken off the sum, rounded down). */
  const effectiveConsumption = (c: PowerCards): number => (world.tick < c.leanUntil ? c.rawConsumption - Math.floor(c.unitDraw / 2) : c.rawConsumption);
  const applyCards = (s: PlayerState): void => {
    const c = s.powerCards;
    if (c === undefined) return;
    s.energyProduction = effectiveProduction(c);
    s.energyConsumption = effectiveConsumption(c);
  };

  /** `Player::onPowerBrownOutChange`: radar off while browned out, `underpowered` on every `powered` object of the player (2050 tiered factions: only at tier 3). */
  function brownOutChanged(p: PlayerIndex): void {
    const s = player(p);
    const radarBefore = hasRadar(p);
    const tiers = tiersOf(p);
    const offlineBefore = poweredOffline(s, tiers !== undefined);
    const tierBefore = s.brownoutTier ?? 0;
    // GLA milestone (EA `Energy::hasSufficientPower`): a sabotaged player has no power at all, whatever its plants make
    const sabotage = sabotaged(s);
    if (tiers !== undefined && !s.brownOut && (sabotage || s.energyProduction < s.energyConsumption)) {
      const shed = shedPoweredWeaponModes(world, p);
      if (shed > 0) {
        if (s.powerCards === undefined) s.energyConsumption -= shed;
        else { s.powerCards.rawConsumption -= shed; applyCards(s); }
      }
    }
    const brownOut = sabotage || s.energyProduction < s.energyConsumption;
    s.brownOut = brownOut;
    let tier: 0 | 1 | 2 | 3 = 0;
    if (tiers !== undefined) {
      // 1 any deficit, 2 a deficit of `fireDeficit` or more, 3 of `offlineDeficit` or more; a sabotaged player has no power at all
      const deficit = sabotage ? Number.POSITIVE_INFINITY : s.energyConsumption - s.energyProduction;
      tier = !brownOut ? 0 : deficit >= tiers.offlineDeficit ? 3 : deficit >= tiers.fireDeficit ? 2 : 1;
      s.brownoutTier = tier;
    }
    // Radar goes dark at any deficit, except for a tiered faction (2050 Null Directive): its radar stays on through tiers 1 and 2 and goes out at tier 3, with the defences.
    s.radarDisabled = tiers === undefined ? brownOut : tier >= 3;
    world.emit({ type: 'powerChanged', player: p, production: s.energyProduction, consumption: s.energyConsumption, brownOut, ...(tiers === undefined ? {} : { brownoutTier: tier }) });
    if (hasRadar(p) !== radarBefore) world.emit({ type: 'radarChanged', player: p, hasRadar: hasRadar(p) });
    if (tiers !== undefined && tier !== tierBefore) {
      if ((tier >= 2) !== (tierBefore >= 2)) throttleOwner(world, p, tier >= 2);
      world.emit({ type: 'brownoutTierChanged', player: p, tier, previous: tierBefore as 0 | 1 | 2 | 3 });
    }
    const offline = poweredOffline(s, tiers !== undefined);
    if (offline === offlineBefore) return;
    for (const o of world.objects()) if (o.owner === p && isPowered(o) && !hasStatus(o.status, 'destroyed')) world.setDisabled(o, 'underpowered', offline);
  }

  // 2050 Null power ledger (player/nullGrid.ts). While `PlayerState.nullGrid` exists, a unit's positive draw and a plant's output are not added to the totals one by one: they go into the raw sums,
  // and `syncLedger` puts the one rounded total made from them into the demand and supply, changing them by the difference with a single brown-out re-evaluation.
  function syncLedger(p: PlayerIndex): void {
    const s = player(p);
    const g = s.nullGrid;
    if (g === undefined) return;
    const { draw, output } = ledgerTotals(world, p, g);
    const dDraw = draw - g.appliedDraw;
    const dOutput = output - g.appliedOutput;
    if (dDraw === 0 && dOutput === 0) return;
    g.appliedDraw = draw;
    g.appliedOutput = output;
    const c = s.powerCards;
    if (c === undefined) { s.energyProduction += dOutput; s.energyConsumption += dDraw; }
    else { c.rawProduction += dOutput; c.rawConsumption += dDraw; c.unitDraw += dDraw; applyCards(s); }
    brownOutChanged(p);
  }
  /** Starts the ledger from what the player's objects already put into the totals (raw: no factor has been applied yet), then applies the factors. */
  function activateLedger(p: PlayerIndex): void {
    const s = player(p);
    if (s.nullGrid !== undefined) return;
    const draws = rawUnitDraws(world, p);
    let plant = 0;
    for (const o of world.objects()) {
      if (o.owner !== p || o.template.energy.production <= 0 || !st.counted.has(o.id)) continue;
      plant += o.template.energy.production - (exchangeOf(o)?.isLeased === true ? o.template.energy.production : 0);
    }
    s.nullGrid = { rawSmall: draws.small, rawLarge: draws.large, rawOther: draws.other, rawPlant: plant, appliedDraw: draws.small + draws.large + draws.other, appliedOutput: plant };
    syncLedger(p);
  }

  function addProduction(p: PlayerIndex, amount: number): void {
    const s = player(p);
    if (s.powerCards === undefined) s.energyProduction += amount;
    else { s.powerCards.rawProduction += amount; applyCards(s); }
    brownOutChanged(p);
  }
  function addConsumption(p: PlayerIndex, amount: number, unit = false): void {
    const s = player(p);
    if (s.powerCards === undefined) s.energyConsumption += amount;
    else { s.powerCards.rawConsumption += amount; if (unit) s.powerCards.unitDraw += amount; applyCards(s); }
    brownOutChanged(p);
  }
  /** A plant's raw output joins (or leaves) the ledger; the applied output follows. */
  function addPlant(p: PlayerIndex, amount: number): void {
    (player(p).nullGrid as NonNullable<PlayerState['nullGrid']>).rawPlant += amount;
    syncLedger(p);
  }
  /** `Energy::adjustPower` for the template's signed `energy.production` (negative = consumption). */
  function adjust(o: SimObject, adding: boolean): void {
    const e = o.template.energy.production;
    if (e > 0 && player(o.owner).nullGrid !== undefined) addPlant(o.owner, adding ? e : -e);
    else if (e > 0) addProduction(o.owner, adding ? e : -e);
    else if (e < 0) addConsumption(o.owner, adding ? -e : e);
  }

  const self: Economy = withState({
    canAfford: (p, amount) => player(p).money >= amount,
    withdraw(p, amount, reason: MoneyReason): boolean {
      const s = player(p);
      if (s.money < amount) return false;
      if (amount === 0) return true;
      s.money -= amount;
      world.emit({ type: 'moneyChanged', player: p, delta: -amount, balance: s.money, reason });
      return true;
    },
    deposit(p, amount, reason: MoneyReason): void {
      if (amount === 0) return;
      const s = player(p);
      // game setup handicap: an integer multiplier on income only (never a move of money that already exists), skipped entirely when absent
      if (s.assist !== null && s.assist.income !== 1 && ASSIST_INCOME_REASONS.has(reason)) amount *= s.assist.income;
      s.money += amount;
      world.emit({ type: 'moneyChanged', player: p, delta: amount, balance: s.money, reason });
    },
    supplyRatio(p): number {
      const s = player(p);
      if (sabotaged(s)) return 0; // EA `Energy::getEnergySupplyRatio`: "Power sabotaged, therefore no power, no ratio" (Energy.cpp:87)
      if (s.energyConsumption === 0) return s.energyProduction === 0 && world.gameData.zeroPowerFullSpeed ? 1 : f(s.energyProduction);
      return f(s.energyProduction / s.energyConsumption);
    },
    sabotagePower(p, until): void {
      const s = player(p);
      s.powerSabotagedUntil = Math.max(s.powerSabotagedUntil, until);
      brownOutChanged(p); // EA `onPowerBrownOutChange(TRUE)`: "Trigger the callback function that will turn everything off"
    },
    step(): void {
      // EA `Player::update` (Player.cpp:730): once the frame is past the sabotage, clear it and re-evaluate the brown-out
      for (const s of world.players) {
        // 2050 Null Directive cards: the tick an effect ends (or Overclock's offline time begins) the totals and the brown-out are re-evaluated; the record goes with the last effect
        const c = s.powerCards;
        if (c !== undefined && (world.tick === c.leanUntil || world.tick === c.overclockUntil || world.tick === c.offlineUntil)) {
          applyCards(s);
          if (world.tick >= Math.max(c.leanUntil, c.overclockUntil, c.offlineUntil)) delete s.powerCards;
          brownOutChanged(s.index);
        }
        // 2050 Total Network: the tick the power ends the record goes and the Mesh sweep runs once, so the flag it forced on is cleared even when no Mesh node is left to sweep
        if (s.totalNetworkUntil !== undefined && world.tick >= s.totalNetworkUntil) {
          delete s.totalNetworkUntil;
          sweepAura(world, MESH_CONDITION);
        }
        // 2050 Stand Fast: the tick the power ends the record goes and every wall and dome gives its doubled health back, that very tick
        if (s.standFastUntil !== undefined && world.tick >= s.standFastUntil) {
          delete s.standFastUntil;
          syncStandFast(world);
        }
        if (s.printSurgeUntil !== undefined && world.tick >= s.printSurgeUntil) delete s.printSurgeUntil; // 2050 Rapid Print Surge ends
        if (s.foreclosureUntil !== undefined) foreclosureStep(world, s); // 2050 Foreclosure: the sweep each second, the end of the record
        // 2050 Unbroken and Total Mobilisation: the tick a power ends its record goes (the marked objects read the player's timer, so nothing else is swept)
        if (s.unbrokenUntil !== undefined && world.tick >= s.unbrokenUntil) delete s.unbrokenUntil;
        if (s.mobiliseUntil !== undefined && world.tick >= s.mobiliseUntil) delete s.mobiliseUntil;
        if (s.powerSabotagedUntil !== 0 && world.tick > s.powerSabotagedUntil) {
          s.powerSabotagedUntil = 0;
          brownOutChanged(s.index);
        }
      }
    },
    hasRadar,
    addRadar(p, disableProof, on): void {
      const s = player(p);
      const before = hasRadar(p);
      const d = on ? 1 : -1;
      s.radarCount += d;
      if (disableProof) s.radarDisableProofCount += d;
      if (hasRadar(p) !== before) world.emit({ type: 'radarChanged', player: p, hasRadar: hasRadar(p) });
    },
    addPowerBonus(obj, on): void {
      const bonus = obj.template.energy.bonus;
      if (bonus !== 0 && player(obj.owner).nullGrid !== undefined) addPlant(obj.owner, on ? bonus : -bonus);
      else if (bonus !== 0) addProduction(obj.owner, on ? bonus : -bonus);
    },
    upkeep(owner, draw, on, unit = false, size): void {
      const g = player(owner).nullGrid;
      if (draw > 0 && unit && g !== undefined) {
        const delta = on ? draw : -draw;
        if (size === 'small') g.rawSmall += delta; else if (size === 'large') g.rawLarge += delta; else g.rawOther += delta;
        syncLedger(owner);
      } else if (draw > 0) addConsumption(owner, on ? draw : -draw, unit);
      else if (draw < 0) addProduction(owner, on ? -draw : draw);
    },
    leaseProduction(owner, amount, on): void {
      if (amount > 0 && player(owner).nullGrid !== undefined) addPlant(owner, on ? -amount : amount);
      else if (amount > 0) addProduction(owner, on ? -amount : amount);
    },
    startPowerCard(p, card, seconds, offlineSeconds): boolean {
      const s = player(p);
      if (card === 'overclock' && s.powerCards !== undefined && world.tick < s.powerCards.offlineUntil) return false; // the last Overclock (or its offline time) is still running
      const until = world.tick + Math.max(1, Math.round(seconds * TICKS_PER_SECOND));
      const c: PowerCards = s.powerCards ?? { leanUntil: 0, overclockUntil: 0, offlineUntil: 0, rawProduction: s.energyProduction, rawConsumption: s.energyConsumption, unitDraw: unitDrawOf(world, p) };
      s.powerCards = c;
      if (card === 'leanDraw') c.leanUntil = Math.max(c.leanUntil, until);
      else { c.overclockUntil = until; c.offlineUntil = until + Math.round(offlineSeconds * TICKS_PER_SECOND); }
      applyCards(s);
      brownOutChanged(p);
      return true;
    },
    addPlayerUpgrade(p, upgrade): void {
      const s = player(p);
      s.upgradesInProduction.delete(upgrade);
      if (s.upgrades.has(upgrade)) return;
      s.upgrades.add(upgrade);
      if (s.nullGrid !== undefined || namesLedgerFactor(world, p)) { activateLedger(p); syncLedger(p); } // 2050 Null: a factor changes the counted demand and supply at once
      for (const o of world.objects()) if (o.owner === p && !hasStatus(o.status, 'destroyed')) world.updateUpgradeModules(o);
    },
    removePlayerUpgrade(p, upgrade): void {
      player(p).upgrades.delete(upgrade);
      syncLedger(p);
    },
    addScience(p, science): void {
      const s = player(p);
      if (s.sciences.has(science)) return;
      s.sciences.add(science);
      world.services.powers.onScienceGranted(p, science); // "wake up" every power that needs the science: it is ready at once (Player.cpp:2535)
      world.emit({ type: 'scienceGranted', player: p, science });
      // 2050 (docs/plans/2050-generals-build.md amendment 1): a card science grants its player upgrades and its underlying sciences, once (the `has` guard above), and directly: it does not go
      // through the purchase check. Zero Hour sciences carry neither field.
      const def = world.content.sciences.get(science);
      for (const upgrade of def?.grantsUpgrades ?? []) self.addPlayerUpgrade(p, upgrade);
      for (const granted of def?.grantsSciences ?? []) self.addScience(p, granted);
    },
    purchaseScience(p, science): CommandRejectReason | null {
      const refusal = canPurchaseScience(world, p, science);
      if (refusal !== null) return refusal;
      const cost = (world.content.sciences.get(science) as { purchaseCost: number }).purchaseCost;
      player(p).sciencePurchasePoints = Math.max(0, player(p).sciencePurchasePoints - cost);
      world.emit({ type: 'sciencePurchased', player: p, science, cost });
      self.addScience(p, science);
      return null;
    },
    addSkillPoints(p, n): void {
      const s = player(p);
      const delta = Math.ceil(f(s.skillPointsModifier) * n);
      if (delta === 0) return;
      const ranks = rankTableOf(world.content, s.faction);
      const last = ranks[ranks.length - 1];
      if (last === undefined) return;
      s.skillPoints = Math.min(last.skillPointsNeeded, s.skillPoints + delta); // cap at the lowest point of the last rank
      for (;;) {
        const next = ranks[s.rankLevel]; // ranks are 1-based, so index rankLevel is the next rank
        if (next === undefined || s.skillPoints < next.skillPointsNeeded) break;
        s.rankLevel = next.level;
        s.sciencePurchasePoints += next.sciencePurchasePointsGranted;
        for (const science of next.sciencesGranted) self.addScience(p, science);
        world.emit({ type: 'rankChanged', player: p, level: s.rankLevel });
      }
    },
    addSkillPointsForKill(killer, victim): void {
      if (hasStatus(victim.status, 'underConstruction')) return; // no skill points for killing something under construction
      if (victim.owner === 0) return; // the neutral player is not a playable side (Object.cpp:2922)
      const level = Math.max(0, VETERANCY_LEVELS.indexOf(victim.slots.experience?.level ?? 'regular'));
      const t = victim.template;
      const value = t.skillPointValue !== null ? (t.skillPointValue[level] ?? 0) : (t.experience?.value[level] ?? 0);
      self.addSkillPoints(killer.owner, value);
    },
    calcCostToBuild(p, template: TemplateDef): number {
      // ThingTemplate::calcCostToBuild: cost * (1 + the player's change for this template, none in stock) * the product of the kind-of cost changes (the Oil Refinery's -10% on vehicles) * handicap (none)
      // 2050: the owned upgrades' `playerEffects.cost` multiply in beside the refinery's table (1 for every Zero Hour player). This is the one function the command bar, the AI's affordability check and the purchase all call.
      return Math.trunc(f(template.cost.money * costFactor(world, p, template.kinds) * playerCostFactor(world, p, template)));
    },
    calcTimeToBuild(p, item: TemplateDef | UpgradeDef): number {
      if (!('kinds' in item)) return assistedFrames(Math.trunc(f(f(item.cost.buildTimeSec) * 30)), player(p).assist); // an upgrade: no power penalty (Upgrade.cpp:167)
      const gd = world.gameData;
      const frames = buildFrames(item.cost.buildTimeSec, self.supplyRatio(p), {
        penaltyModifier: gd.lowEnergyPenaltyModifier, min: gd.minLowEnergyProductionSpeed, max: gd.maxLowEnergyProductionSpeed,
      }, gd.buildSpeed);
      const assist = player(p).assist;
      const effect = playerBuildTimeFactor(world, p, item); // 2050 `playerEffects.buildTime`; 1 for every Zero Hour player
      if (item.buildCompletion !== 'appearsAtRallyPoint') return assistedFrames(effectFrames(frames, effect), assist);
      const facility = buildFacilityTemplate(world, p, item);
      return assistedFrames(effectFrames(facility === null ? frames : multipleFactoryFrames(frames, countCompleted(world, p, facility), gd.multipleFactory), effect), assist);
    },
    objectEnergy(obj, joining): void {
      const s = player(obj.owner);
      if (joining && poweredOffline(s, tiersOf(obj.owner) !== undefined) && isPowered(obj)) world.setDisabled(obj, 'underpowered', true);
      if (!joining) for (const c of obj.components) (c as Partial<EconomyContributor>).releaseEconomy?.();
      else for (const c of obj.components) (c as Partial<EconomyContributor>).joinEconomy?.();
      if (obj.template.energy.production === 0) return;
      if (joining) {
        if (st.counted.has(obj.id)) return;
        if (obj.template.energy.production > 0 && (obj.disabled[0] ?? 0) !== 0) return; // a disabled producer does not count (Object.cpp:3796)
        st.counted.add(obj.id);
        adjust(obj, true);
      } else {
        if (!st.counted.delete(obj.id)) return;
        adjust(obj, false);
      }
    },
    producerDisabledEdge(obj, becomingDisabled): void {
      if (obj.template.energy.production <= 0) return;
      if (becomingDisabled) {
        if (st.counted.delete(obj.id)) adjust(obj, false);
      } else if (!st.counted.has(obj.id) && !hasStatus(obj.status, 'underConstruction') && !hasStatus(obj.status, 'destroyed')) {
        st.counted.add(obj.id);
        adjust(obj, true);
      }
    },
  }, st);

  // 2050 Null: a player who starts with a factor upgrade has a ledger from the first object (nothing is counted yet, so the raw sums start at 0)
  for (const s of world.players) if (s.index !== 0 && s.nullGrid === undefined && namesLedgerFactor(world, s.index)) s.nullGrid = { rawSmall: 0, rawLarge: 0, rawOther: 0, rawPlant: 0, appliedDraw: 0, appliedOutput: 0 };
  // Player.cpp `setRankLevel` from level 0: a player starts with the purchase points and sciences of the ranks up to its level.
  for (const s of world.players) {
    if (s.index === 0) continue;
    const ranks = rankTableOf(world.content, s.faction);
    for (let level = 1; level <= s.rankLevel; level++) {
      const rank = ranks[level - 1];
      if (rank === undefined) break;
      s.sciencePurchasePoints += rank.sciencePurchasePointsGranted;
      for (const science of rank.sciencesGranted) s.sciences.add(science);
    }
  }
  return self;
}
