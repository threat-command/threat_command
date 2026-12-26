// Tech buildings (docs/components/tech-buildings.md): `techBuilding`, `autoDeposit`, `upgrade.costModifier`, `periodicSpawn`.
// The neutral buildings of the stock maps that a player takes with a capture: the Oil Derrick pays money, the Oil Refinery makes vehicles cheaper, the Reinforcement Pad sends a vehicle
// every two minutes, the Hospital and Repair Bay heal (their `autoHeal` is M5's), the Artillery Platform shoots once it is yours.
//   - `techBuilding` (TechBuildingBehavior.cpp): the `captured` model condition follows "owned by a player, not neutral"; when the building dies it goes back to the neutral player so
//     nobody keeps its bonuses (`onDie` -> `setTeam(neutral)`).
//   - `autoDeposit` (AutoDepositUpdate.cpp:105-216): every `DepositTiming` a building owned by a player and finished deposits `DepositAmount` (plus the first matching `UpgradedBoost`) into its
//     owner's money. The capture bonus (`InitialCaptureBonus`) is paid when a player takes the building, ONCE, and only after the module has run past its first period (EA sets the award flag
//     when the first deposit time arrives, "because during load the team is set, and we don't want to award initial bonus on load"); taking the building restarts the period.
//   - `upgrade.costModifier` (CostModifierUpgrade.cpp): once its upgrade is executed the owner's cost for objects of `EffectKindOf` changes by `Percentage` (the refinery grants itself the
//     upgrade at creation: `onCreate.grantUpgrade`). It moves with the building when it is captured and goes when it dies. Two of them do not stack (see costModifiers.ts).
//   - `periodicSpawn` (OCLUpdate.cpp:124-250): every `MinDelay..MaxDelay` it runs an OCL (at the map edge nearest it with `CreateAtEdge`). `FactionTriggered` ones wait to be owned by a player, restart
//     their timer when the owner's colour changes, and run the OCL listed for the owner's side. The first period only starts the timer ("you don't get to actually spread the first try").
// Deviations: floating cash text and the pulse FX are presentation; `OCLUpdate`'s `getCountdownPercent` has no reader yet.

import { SLEEP_FOREVER } from '../contracts';
import type { Component, ComponentFactory, Ctx, HashWriter, MapSource, PlayerIndex, SimObject, Sleep, UpdateContext, Vec3, World } from '../contracts';
import { moduleKey } from '../combat/slots';
import { hasStatus, setCondition } from '../core/status';
import { upgradeFactory } from '../upgrades/mux';
import type { MuxConfig } from '../upgrades/mux';
import { addCostChange, removeCostChange } from './costModifiers';
import { persistClasses, withState } from '../persist/registry';

export { costChangesOf, costFactor } from './costModifiers';

// ---- techBuilding ---------------------------------------------------------------------------------------------------------

class TechBuilding implements Component {
  readonly type = 'techBuilding';
  constructor(readonly key: string, private readonly obj: SimObject) {}

  /** "Update our model condition for the captured status", then sleep until the owner changes (the pulse FX is presentation). */
  update(_ctx: UpdateContext): Sleep {
    setCondition(this.obj.conditions, 'captured', this.obj.owner !== 0);
    return SLEEP_FOREVER;
  }

  onOwnerChanged(ctx: Ctx): void {
    ctx.world.wake(this.obj, this); // "wake up next frame so we can re-evaluate our captured status"
  }

  /** "Put us on the team of the neutral player so no player has any bonus from us." */
  onDie(ctx: Ctx): void {
    setCondition(this.obj.conditions, 'captured', false);
    if (this.obj.owner !== 0) ctx.world.changeOwner(this.obj, 0, 'revert');
  }

  writeHash(_h: HashWriter): void {}
}

// ---- autoDeposit ----------------------------------------------------------------------------------------------------------

export interface AutoDepositRuntimeConfig {
  depositTimingTicks: number;
  depositAmount: number;
  initialCaptureBonus: number;
  actualMoney: boolean;
  upgradedBoost: readonly { upgrade: string; boost: number }[];
}

class AutoDeposit implements Component {
  readonly type = 'autoDeposit';
  private depositOn: number;
  private awardInitialCaptureBonus = false;
  private initialized = false;
  private deposited = 0;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: AutoDepositRuntimeConfig, now: number) {
    this.depositOn = now + cfg.depositTimingTicks;
  }

  /** `Player::becomingTeamMember(obj, yes)` for a player that is not the neutral one: `awardInitialCaptureBonus`. */
  onOwnerChanged(ctx: Ctx, _from: PlayerIndex, to: PlayerIndex): void {
    this.depositOn = ctx.tick + this.cfg.depositTimingTicks; // restarts the period whoever takes it
    if (to === 0 || !this.awardInitialCaptureBonus || this.cfg.initialCaptureBonus <= 0) return;
    ctx.world.services.economy.deposit(to, this.cfg.initialCaptureBonus, 'crate');
    this.awardInitialCaptureBonus = false;
    this.deposited += this.cfg.initialCaptureBonus;
  }

  update(ctx: UpdateContext): Sleep {
    const me = this.obj;
    const cfg = this.cfg;
    if (ctx.tick < this.depositOn) return 1;
    if (!this.initialized) {
      // "we have to set these in update, because during load the team is set, and we don't want to award initial bonus on load"
      this.awardInitialCaptureBonus = true;
      this.initialized = true;
    }
    this.depositOn = ctx.tick + cfg.depositTimingTicks;
    if (me.owner === 0 || cfg.depositAmount <= 0) return 1;
    if (me.constructionPercent !== -1) return 1; // CONSTRUCTION_COMPLETE: "buildings under construction do not get a bonus"
    const money = cfg.depositAmount + this.upgradedBoost(ctx.world);
    if (cfg.actualMoney) {
      ctx.world.services.economy.deposit(me.owner, money, 'supply');
      ctx.world.emit({ type: 'cashReceived', player: me.owner, source: me.id, amount: money });
      this.deposited += money;
    }
    return 1;
  }

  /** `getUpgradedSupplyBoost`: the boost of the first listed upgrade the owner has completed. */
  private upgradedBoost(world: World): number {
    const owner = world.players[this.obj.owner];
    if (owner === undefined) return 0;
    for (const u of this.cfg.upgradedBoost) if (owner.upgrades.has(u.upgrade)) return u.boost;
    return 0;
  }

  writeHash(h: HashWriter): void {
    h.f64(this.depositOn);
    h.bool(this.awardInitialCaptureBonus);
    h.bool(this.initialized);
    h.f64(this.deposited);
  }
}

// ---- upgrade.costModifier -------------------------------------------------------------------------------------------------

interface CostModifierConfig extends MuxConfig { effectKindOf: readonly string[]; percentage: number }

/** The ruleset keeps the INI's percent as written (-10 for "-10%"); the player's table holds a fraction. */
const fractionOf = (percentage: number): number => percentage / 100;

export const costModifierFactory: ComponentFactory = upgradeFactory<CostModifierConfig>('upgrade.costModifier', (obj, cfg, world) => {
  const st = {
    applied: null as PlayerIndex | null,
  };
  const take = (player: PlayerIndex): void => {
    addCostChange(world, player, cfg.effectKindOf, fractionOf(cfg.percentage));
    st.applied = player;
  };
  const give = (): void => {
    if (st.applied === null) return;
    removeCostChange(world, st.applied, cfg.effectKindOf, fractionOf(cfg.percentage));
    st.applied = null;
  };
  return withState({
    apply(): void {
      take(obj.owner);
    },
    reset(): void {
      give();
    },
    hash(h: HashWriter): void {
      h.i32(st.applied ?? -1);
    },
    members: {
      /** `onCapture`: leaves the old owner, joins the new one (the neutral player too, as in EA). */
      onOwnerChanged(_ctx: Ctx, _from: PlayerIndex, to: PlayerIndex): void {
        if (st.applied === null) return;
        give();
        take(to);
      },
      /** The building is gone (EA `onDelete`), or has fallen back to neutral. */
      onDie(): void {
        give();
      },
    },
  }, st);
});

// ---- periodicSpawn --------------------------------------------------------------------------------------------------------

export interface PeriodicSpawnRuntimeConfig {
  ocl: string | null;
  minDelayTicks: number;
  maxDelayTicks: number;
  createAtEdge: boolean;
  factionTriggered: boolean;
  factionOcls: readonly { faction: string; ocl: string }[];
}

/** EA `TerrainLogic::findClosestEdgePoint`: the point of the playable edge nearest `p`. */
export function closestEdgePoint(map: MapSource, p: Vec3): Vec3 {
  const { lo, hi } = map.extent;
  const left = p.x - lo.x;
  const right = hi.x - p.x;
  const bottom = p.y - lo.y;
  const top = hi.y - p.y;
  const m = Math.min(left, right, bottom, top);
  if (m === left) return { x: lo.x, y: p.y, z: p.z };
  if (m === right) return { x: hi.x, y: p.y, z: p.z };
  if (m === bottom) return { x: p.x, y: lo.y, z: p.z };
  return { x: p.x, y: hi.y, z: p.z };
}

class PeriodicSpawn implements Component {
  readonly type = 'periodicSpawn';
  private nextCreation = 0;
  private timerStarted = 0;
  private factionNeutral = true;
  private ownerColor = 0;
  private spawned = 0;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: PeriodicSpawnRuntimeConfig) {}

  private setNextCreation(world: World): void {
    const delay = world.rng.int(this.cfg.minDelayTicks, this.cfg.maxDelayTicks);
    this.timerStarted = world.tick;
    this.nextCreation = this.timerStarted + delay;
  }

  update(ctx: UpdateContext): Sleep {
    const world = ctx.world;
    const me = this.obj;
    const cfg = this.cfg;
    if ((me.disabled[0] ?? 0) !== 0) {
      this.nextCreation++; // a disabled building's timer stands still
      return 1;
    }
    if (cfg.factionTriggered) {
      const player = world.players[me.owner];
      const playable = player !== undefined && me.owner !== 0;
      if (this.factionNeutral) {
        if (playable) {
          this.ownerColor = player.color;
          this.factionNeutral = false;
          this.setNextCreation(world);
        }
      } else if (!playable) {
        this.factionNeutral = true;
      } else if (player.color !== this.ownerColor) {
        this.ownerColor = player.color; // another player took it: the timer starts over
        this.setNextCreation(world);
      }
      if (this.factionNeutral) return 1;
    }
    if (ctx.tick < this.nextCreation || hasStatus(me.status, 'underConstruction')) return 1;
    if (this.nextCreation === 0) {
      this.setNextCreation(world); // "you don't get to actually spread the first try, you start on a timer, then go"
      return 1;
    }
    this.setNextCreation(world);
    const at = cfg.createAtEdge ? closestEdgePoint(world.map, me.pos) : { x: me.pos.x, y: me.pos.y, z: me.pos.z };
    let ocl: string | null = cfg.ocl;
    if (cfg.factionTriggered) {
      // EA compares the owner's PlayerTemplate side name with `Faction:<name>`; the importer resolves that name to the matching faction TEMPLATE id (`zh.FactionAmerica`), so a
      // list entry matches the owner's faction id (what gen.rules/4 packs carry) or, for a hand-written ruleset, its side.
      const factionId = world.players[me.owner]?.faction ?? '';
      const side = world.content.factions.get(factionId)?.side;
      ocl = null;
      for (const f of cfg.factionOcls) if (f.faction === factionId || (side !== undefined && f.faction.toLowerCase() === side.toLowerCase())) { ocl = f.ocl; break; }
    }
    if (ocl !== null) {
      // EA OCLUpdate.cpp 189-217: ObjectCreationList::create(ocl, primary = the building, createPos = the edge point, targetPos = the building's own position): a DeliverPayload list flies to the building
      world.services.ocl.run(ocl, { source: me, pos: at, secondary: { x: me.pos.x, y: me.pos.y, z: me.pos.z }, yaw: me.yaw, owner: me.owner });
      this.spawned++;
    }
    return 1;
  }

  /** EA `getRemainingFrames`. */
  remainingTicks(now: number): number {
    return this.nextCreation - now;
  }

  writeHash(h: HashWriter): void {
    h.f64(this.nextCreation);
    h.f64(this.timerStarted);
    h.bool(this.factionNeutral);
    h.i32(this.ownerColor);
    h.u32(this.spawned);
  }
}

// ---- the factories --------------------------------------------------------------------------------------------------------

export const techBuildingFactory: ComponentFactory = {
  type: 'techBuilding',
  phase: 'normal',
  status: 'ported',
  create: (obj, _config, ctx) => new TechBuilding(moduleKey(obj, ctx, 'techBuilding'), obj),
};

export const autoDepositFactory: ComponentFactory = {
  type: 'autoDeposit',
  phase: 'normal',
  status: 'ported',
  create: (obj, config, ctx) => new AutoDeposit(moduleKey(obj, ctx, 'autoDeposit'), obj, config as AutoDepositRuntimeConfig, ctx.tick),
};

export const periodicSpawnFactory: ComponentFactory = {
  type: 'periodicSpawn',
  phase: 'normal',
  status: 'ported',
  create: (obj, config, ctx) => new PeriodicSpawn(moduleKey(obj, ctx, 'periodicSpawn'), obj, config as PeriodicSpawnRuntimeConfig),
};

export const techFactories: readonly ComponentFactory[] = [techBuildingFactory, autoDepositFactory, costModifierFactory, periodicSpawnFactory];

/** The periodic spawner of an object (tests and the countdown display). */
export function periodicSpawnOf(o: SimObject): { remainingTicks(now: number): number } | undefined {
  return o.components.find((c) => c.type === 'periodicSpawn') as unknown as { remainingTicks(now: number): number } | undefined;
}

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(TechBuilding, AutoDeposit, PeriodicSpawn);
