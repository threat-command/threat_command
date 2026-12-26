// Strategy Center battle plans and spy vision (docs/components/battle-plans.md): `battlePlan` (EA `BattlePlanUpdate`, BattlePlanUpdate.cpp:137-857 and the player-side half in Player.cpp:3406-3640)
// and `spyVision` (`SpyVisionUpdate`, SpyVisionUpdate.cpp:50-230).
//
// A Strategy Center is a state machine, idle -> unpacking -> active <-> packing, driven by the plan its player chose (the `battlePlan` command, option 1 bombardment, 2 hold the line,
// 3 search and destroy). A plan counts for its player only while ACTIVE (`setBattlePlan` at the unpack's end); changing plan packs the old one up first, and the troops are paralysed for
// `BattlePlanChangeParalyzeTime` at the start of the pack (`setBattlePlan(NONE)`).
//   - The player holds a count per plan and an accumulated bonus (`Player::m_battlePlanBonuses`): the product of the armour and sight scalars, a count per weapon-bonus flag, the member kinds.
//     When a plan's count goes 0 -> 1 its bonus is applied to every object of the player; 1 -> 0, the inverse. A member is `INFANTRY CAN_ATTACK VEHICLE` without `DOZER STRUCTURE AIRCRAFT DRONE`.
//   - Applying a bonus to an object: the armour scalar goes to its body (`applyDamageScalar`, Hold the Line 0.9 on damage taken), the sight scalar to its vision and shroud ranges
//     (Search and Destroy 1.2), and the three weapon-bonus conditions are set or cleared (`battlePlanBombardment` ...).
//   - New objects, and objects that change owner, get the owner's accumulated bonus. EA does that from the creation and `setTeam` hooks; here the active Strategy Center scans its
//     owner's objects every tick (an object it has not seen, or one that has changed owner, is brought up to date) - the same result within the tick.
//   - The Strategy Center itself: Hold the Line doubles its maximum health (ratio kept), Search and Destroy doubles its sight and switches its detector on; Bombardment is the only plan
//     in which its cannon may fire (here: `noAttack` is set on a center that has a weapon, until the bombardment is active).
//   - Spy vision: an executed module lets its owner look through the eyes of the enemy objects of the module's kinds (a count per object, as EA's `m_visionSpiedBy`).
// Deviations: the cannon's turret is not centred before packing (the cannon is just blocked); sound, announcements and the radar blip are presentation; the plan animation conditions
// (`door1Opening` ...) are set as the model does.

import { BATTLE_PLAN_KINDS, SLEEP_FOREVER } from '../contracts';
import type { BattlePlanKind, Command, Component, ComponentFactory, Ctx, HashWriter, ObjectId, PlayerIndex, SimObject, Sleep, UpdateContext, World } from '../contracts';
import { bodyOf, moduleKey, weaponsOf } from '../combat/slots';
import { hasStatus, setCondition, setStatus } from '../core/status';
import { addSpecialPowerUpdate } from '../power/updateSlot';
import { setWake, sleepForever } from '../heal/wake';
import { upgradeFactory } from '../upgrades/mux';
import type { MuxConfig } from '../upgrades/mux';
import { detectorOf } from '../vision/detector';
import { scaleSight, setVisionSpied } from '../vision/lookRange';
import { persistClasses, withState } from '../persist/registry';

export interface BattlePlanRuntimeConfig {
  specialPower: string | null;
  bombardmentPlanAnimationTimeTicks: number;
  holdTheLinePlanAnimationTimeTicks: number;
  searchAndDestroyPlanAnimationTimeTicks: number;
  transitionIdleTimeTicks: number;
  validMemberKindOf: readonly string[];
  invalidMemberKindOf: readonly string[];
  battlePlanChangeParalyzeTimeTicks: number;
  holdTheLinePlanArmorDamageScalar: number;
  searchAndDestroyPlanSightRangeScalar: number;
  strategyCenterSearchAndDestroySightRangeScalar: number;
  strategyCenterSearchAndDestroyDetectsStealth: boolean;
  strategyCenterHoldTheLineMaxHealthScalar: number;
  strategyCenterHoldTheLineMaxHealthChangeType: 'sameCurrent' | 'preserveRatio' | 'addCurrent';
}

/** The weapon-bonus condition each plan sets on a member (the names in `gameData.weaponBonuses`). */
const PLAN_CONDITION: Record<BattlePlanKind, string> = { bombardment: 'battlePlanBombardment', holdTheLine: 'battlePlanHoldTheLine', searchAndDestroy: 'battlePlanSearchAndDestroy' };
const PLAN_DOOR: Record<BattlePlanKind, number> = { bombardment: 1, holdTheLine: 2, searchAndDestroy: 3 };
const OPTION_PLAN: readonly BattlePlanKind[] = BATTLE_PLAN_KINDS; // option 1, 2, 3 in order

/** EA `BattlePlanBonuses`. */
interface Bonuses {
  armorScalar: number;
  sightScalar: number;
  bombardment: number;
  holdTheLine: number;
  searchAndDestroy: number;
  valid: readonly string[];
  invalid: readonly string[];
}

const identity = (valid: readonly string[], invalid: readonly string[]): Bonuses => ({ armorScalar: 1, sightScalar: 1, bombardment: 0, holdTheLine: 0, searchAndDestroy: 0, valid, invalid });
const anyKind = (o: SimObject, kinds: readonly string[]): boolean => kinds.some((k) => o.template.kinds.includes(k));

interface PlayerPlans {
  counts: Record<BattlePlanKind, number>;
  bonuses: Bonuses | null;
  /** The owner each object was last brought up to date for. */
  known: Map<ObjectId, PlayerIndex>;
}

interface Service {
  players: Map<PlayerIndex, PlayerPlans>;
  /** Troops paralysed by a plan change: id -> the tick the paralysis ends (EA `setDisabledUntil`). */
  paralysed: Map<ObjectId, number>;
  scannedAt: number;
}

/** The world's battle-plan service (save/load stage 2: per-world state, `World.persistent`). */
function serviceOf(world: World): Service {
  return world.persistent<Service>('battlePlan.service', () => ({ players: new Map(), paralysed: new Map(), scannedAt: -1 }));
}

function playerPlans(world: World, p: PlayerIndex): PlayerPlans {
  const svc = serviceOf(world);
  let pp = svc.players.get(p);
  if (pp === undefined) {
    pp = { counts: { bombardment: 0, holdTheLine: 0, searchAndDestroy: 0 }, bonuses: null, known: new Map() };
    svc.players.set(p, pp);
  }
  return pp;
}

/** EA `localApplyBattlePlanBonusesToObject`. */
function applyToObject(obj: SimObject, b: Bonuses): void {
  if (obj.template.kinds.includes('projectile')) return; // a projectile takes its producer's flags at launch
  if (!anyKind(obj, b.valid) || anyKind(obj, b.invalid)) return;
  if (b.armorScalar !== 1) bodyOf(obj)?.applyDamageScalar(b.armorScalar);
  if (b.sightScalar !== 1) scaleSight(obj, b.sightScalar);
  const weapons = weaponsOf(obj);
  if (weapons !== undefined) {
    weapons.setBonusCondition(PLAN_CONDITION.bombardment, b.bombardment > 0);
    weapons.setBonusCondition(PLAN_CONDITION.holdTheLine, b.holdTheLine > 0);
    weapons.setBonusCondition(PLAN_CONDITION.searchAndDestroy, b.searchAndDestroy > 0);
  }
}

/** The inverse of a bonus: scalars 1 / max(x, 0.01), flags cleared. */
function inverse(b: Bonuses, allFlagsOff: boolean): Bonuses {
  return {
    armorScalar: 1 / Math.max(b.armorScalar, 0.01),
    sightScalar: 1 / Math.max(b.sightScalar, 0.01),
    bombardment: allFlagsOff || b.bombardment > 0 ? -1 : b.bombardment,
    holdTheLine: allFlagsOff || b.holdTheLine > 0 ? -1 : b.holdTheLine,
    searchAndDestroy: allFlagsOff || b.searchAndDestroy > 0 ? -1 : b.searchAndDestroy,
    valid: b.valid,
    invalid: b.invalid,
  };
}

/** EA `applyBattlePlanBonusesForPlayerObjects`: folds `delta` into the player's accumulated bonus and applies it to every object the player has. */
function applyForPlayer(world: World, p: PlayerIndex, delta: Bonuses): void {
  const pp = playerPlans(world, p);
  if (pp.bonuses === null) {
    pp.bonuses = { ...delta };
  } else {
    const acc = pp.bonuses;
    acc.armorScalar *= delta.armorScalar;
    acc.sightScalar *= delta.sightScalar;
    acc.bombardment = Math.max(0, acc.bombardment + delta.bombardment);
    acc.holdTheLine = Math.max(0, acc.holdTheLine + delta.holdTheLine);
    acc.searchAndDestroy = Math.max(0, acc.searchAndDestroy + delta.searchAndDestroy);
  }
  for (const o of world.objects()) {
    if (o.owner !== p || hasStatus(o.status, 'destroyed')) continue;
    applyToObject(o, delta);
    pp.known.set(o.id, p);
  }
}

/** EA `Player::changeBattlePlan`. */
function changeBattlePlan(world: World, p: PlayerIndex, plan: BattlePlanKind, delta: 1 | -1, bonus: Bonuses): void {
  const pp = playerPlans(world, p);
  pp.counts[plan] += delta;
  if (pp.counts[plan] === 1 && delta === 1) applyForPlayer(world, p, bonus);
  else if (pp.counts[plan] === 0 && delta === -1) applyForPlayer(world, p, inverse(bonus, false));
  if (pp.counts.bombardment + pp.counts.holdTheLine + pp.counts.searchAndDestroy === 0) pp.known.clear(); // nothing left to keep up to date
}

/** The active centers keep their owner's objects up to date once a tick: new objects get the accumulated bonus, objects that changed owner lose the old one's. */
function scan(world: World): void {
  const svc = serviceOf(world);
  if (svc.scannedAt === world.tick) return;
  svc.scannedAt = world.tick;
  for (const [p, pp] of [...svc.players.entries()].sort((a, b) => a[0] - b[0])) {
    if (pp.bonuses === null || pp.counts.bombardment + pp.counts.holdTheLine + pp.counts.searchAndDestroy === 0) continue;
    // an object that has left this player: take the old bonuses off
    for (const [id, owner] of [...pp.known.entries()]) {
      const o = world.get(id);
      if (o === undefined || hasStatus(o.status, 'destroyed')) { pp.known.delete(id); continue; }
      if (o.owner !== owner) {
        applyToObject(o, inverse(pp.bonuses, true));
        pp.known.delete(id);
      }
    }
    // an object that joined (created, produced, captured): bring it up to date
    for (const o of world.objects()) {
      if (o.owner !== p || hasStatus(o.status, 'destroyed') || pp.known.get(o.id) === p) continue;
      applyToObject(o, pp.bonuses);
      pp.known.set(o.id, p);
    }
  }
}

function endParalysis(world: World): void {
  const svc = serviceOf(world);
  if (svc.paralysed.size === 0) return;
  for (const [id, until] of [...svc.paralysed.entries()].sort((a, b) => a[0] - b[0])) {
    if (until > world.tick) continue;
    svc.paralysed.delete(id);
    const o = world.get(id);
    if (o !== undefined) world.setDisabled(o, 'paralyzed', false);
  }
}

// ---- the Strategy Center -----------------------------------------------------------------------------------------------

type Transition = 'idle' | 'unpacking' | 'active' | 'packing';
const TRANSITIONS: readonly Transition[] = ['idle', 'unpacking', 'active', 'packing'];
const planIndex = (p: BattlePlanKind | null): number => (p === null ? 0 : 1 + BATTLE_PLAN_KINDS.indexOf(p));

class BattlePlan implements Component {
  readonly type = 'battlePlan';
  private status: Transition = 'idle';
  private currentPlan: BattlePlanKind | null = null;
  private desiredPlan: BattlePlanKind | null = null;
  /** The plan counted for the player (`m_planAffectingArmy`). */
  private affecting: BattlePlanKind | null = null;
  private nextReadyTick = 0;
  private released = false;
  /** The bonus this center adds while its plan is active (`m_bonuses`). */
  private bonuses: Bonuses;
  private owner: PlayerIndex;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: BattlePlanRuntimeConfig) {
    this.bonuses = identity(cfg.validMemberKindOf, cfg.invalidMemberKindOf);
    this.owner = obj.owner;
  }

  onCreate(ctx: Ctx): void {
    // the center's own cannon fires only in a bombardment: until then it may not attack (EA: the turret is disabled and the weapon locked temporarily)
    if (this.obj.slots.weapons !== undefined) setStatus(this.obj.status, 'noAttack');
    addSpecialPowerUpdate(this.obj, {
      serves: (power) => power === this.cfg.specialPower,
      initiate: (_power, target) => this.choose(target.option),
    });
    void ctx;
  }

  /** `initiateIntentToDoSpecialPower`: the option of the command button picks the plan. */
  private choose(option: number | undefined): boolean {
    const plan = option === undefined ? undefined : OPTION_PLAN[option - 1];
    if (plan === undefined) return false;
    this.desiredPlan = plan;
    return true;
  }

  /** The `battlePlan` command. */
  select(plan: BattlePlanKind, world: World): void {
    this.desiredPlan = plan;
    world.wake(this.obj, this);
  }

  activePlan(): BattlePlanKind | null {
    return this.status === 'active' ? this.affecting : null;
  }

  state(): { status: Transition; current: BattlePlanKind | null; desired: BattlePlanKind | null; affecting: BattlePlanKind | null; nextReadyTick: number } {
    return { status: this.status, current: this.currentPlan, desired: this.desiredPlan, affecting: this.affecting, nextReadyTick: this.nextReadyTick };
  }

  update(ctx: UpdateContext): Sleep {
    const world = ctx.world;
    const now = ctx.tick;
    if (this.released) return SLEEP_FOREVER;
    if (this.nextReadyTick <= now) {
      switch (this.status) {
        case 'idle':
          // two cases: no plan chosen yet, or the old plan is packed and the new one waits to unpack
          if (this.desiredPlan !== null) {
            this.currentPlan = this.desiredPlan;
            this.setStatus('unpacking', world, now);
          }
          break;
        case 'unpacking':
          this.setStatus('active', world, now);
          break;
        case 'active':
          if (this.currentPlan !== this.desiredPlan) this.setStatus('packing', world, now);
          break;
        case 'packing':
          this.setStatus('idle', world, now);
          break;
      }
    }
    if (this.affecting !== null && this.status === 'active') scan(world);
    endParalysis(world);
    return 1;
  }

  private setStatus(next: Transition, world: World, now: number): void {
    if (this.status === next) return;
    const old = this.status;
    const cfg = this.cfg;
    const plan = this.currentPlan;
    const door = plan === null ? 0 : PLAN_DOOR[plan];
    const animation = plan === 'bombardment' ? cfg.bombardmentPlanAnimationTimeTicks : plan === 'holdTheLine' ? cfg.holdTheLinePlanAnimationTimeTicks : cfg.searchAndDestroyPlanAnimationTimeTicks;
    // turn off the old state's model conditions
    if (door !== 0) {
      if (old === 'unpacking') setCondition(this.obj.conditions, `door${door}Opening`, false);
      else if (old === 'active') setCondition(this.obj.conditions, `door${door}WaitingToClose`, false);
      else if (old === 'packing') setCondition(this.obj.conditions, `door${door}Closing`, false);
    }
    // enter the new one
    switch (next) {
      case 'idle':
        this.currentPlan = null;
        this.nextReadyTick = now + cfg.transitionIdleTimeTicks;
        break;
      case 'unpacking':
        if (door !== 0) setCondition(this.obj.conditions, `door${door}Opening`, true);
        this.nextReadyTick = now + animation;
        break;
      case 'active':
        this.setBattlePlan(world, plan);
        if (door !== 0) setCondition(this.obj.conditions, `door${door}WaitingToClose`, true);
        if (plan === 'bombardment') setStatus(this.obj.status, 'noAttack', false);
        break;
      case 'packing':
        this.setBattlePlan(world, null);
        if (door !== 0) setCondition(this.obj.conditions, `door${door}Closing`, true);
        if (plan === 'bombardment' && this.obj.slots.weapons !== undefined) setStatus(this.obj.status, 'noAttack');
        this.nextReadyTick = now + animation;
        break;
    }
    this.status = next;
  }

  /** EA `setBattlePlan(plan)`: takes the old plan's bonuses off, then puts the new one's on (or, for none, paralyses the troops). */
  private setBattlePlan(world: World, plan: BattlePlanKind | null): void {
    const cfg = this.cfg;
    const obj = this.obj;
    const player = obj.owner;
    this.owner = player;
    const body = bodyOf(obj);
    // remove what the previous plan did to this center and to the army
    if (this.affecting !== null) {
      changeBattlePlan(world, player, this.affecting, -1, this.bonuses);
      if (this.affecting === 'holdTheLine' && cfg.strategyCenterHoldTheLineMaxHealthScalar !== 1) {
        body?.setMaxHealth((body.maxHealth * 1) / cfg.strategyCenterHoldTheLineMaxHealthScalar, cfg.strategyCenterHoldTheLineMaxHealthChangeType);
      }
      if (this.affecting === 'searchAndDestroy') {
        if (cfg.strategyCenterSearchAndDestroySightRangeScalar !== 1) scaleSight(obj, 1 / cfg.strategyCenterSearchAndDestroySightRangeScalar);
        if (cfg.strategyCenterSearchAndDestroyDetectsStealth) detectorOf(obj)?.setEnabled(false);
      }
    }
    this.bonuses = identity(cfg.validMemberKindOf, cfg.invalidMemberKindOf);
    switch (plan) {
      case null: {
        // paralyse the troops
        const until = world.tick + cfg.battlePlanChangeParalyzeTimeTicks;
        const svc = serviceOf(world);
        for (const o of world.objects()) {
          if (o.owner !== player || hasStatus(o.status, 'destroyed')) continue;
          if (!anyKind(o, cfg.validMemberKindOf) || anyKind(o, cfg.invalidMemberKindOf)) continue;
          world.setDisabled(o, 'paralyzed', true);
          svc.paralysed.set(o.id, until);
        }
        break;
      }
      case 'bombardment':
        this.bonuses.bombardment = 1;
        changeBattlePlan(world, player, 'bombardment', 1, this.bonuses);
        break;
      case 'holdTheLine':
        if (cfg.strategyCenterHoldTheLineMaxHealthScalar !== 0) body?.setMaxHealth(body.maxHealth * cfg.strategyCenterHoldTheLineMaxHealthScalar, cfg.strategyCenterHoldTheLineMaxHealthChangeType);
        this.bonuses.armorScalar = cfg.holdTheLinePlanArmorDamageScalar;
        this.bonuses.holdTheLine = 1;
        changeBattlePlan(world, player, 'holdTheLine', 1, this.bonuses);
        break;
      case 'searchAndDestroy':
        if (cfg.strategyCenterSearchAndDestroySightRangeScalar !== 1) scaleSight(obj, cfg.strategyCenterSearchAndDestroySightRangeScalar);
        if (cfg.strategyCenterSearchAndDestroyDetectsStealth) detectorOf(obj)?.setEnabled(true);
        this.bonuses.sightScalar = cfg.searchAndDestroyPlanSightRangeScalar;
        this.bonuses.searchAndDestroy = 1;
        changeBattlePlan(world, player, 'searchAndDestroy', 1, this.bonuses);
        break;
    }
    this.affecting = plan;
  }

  /** EA `onDelete`: a destroyed center takes its plan off the army. */
  private release(world: World): void {
    if (this.released) return;
    this.released = true;
    if (this.affecting !== null) changeBattlePlan(world, this.owner, this.affecting, -1, this.bonuses);
    this.affecting = null;
  }

  onDie(ctx: Ctx): void {
    this.release(ctx.world);
  }

  onSold(ctx: Ctx): void {
    this.release(ctx.world);
  }

  writeHash(h: HashWriter): void {
    h.u8(TRANSITIONS.indexOf(this.status));
    h.u8(planIndex(this.currentPlan));
    h.u8(planIndex(this.desiredPlan));
    h.u8(planIndex(this.affecting));
    h.f64(this.nextReadyTick);
    h.bool(this.released);
    h.f64(this.bonuses.armorScalar);
    h.f64(this.bonuses.sightScalar);
    const pp = serviceOf(this.world()).players.get(this.obj.owner);
    h.u32(pp?.counts.bombardment ?? 0);
    h.u32(pp?.counts.holdTheLine ?? 0);
    h.u32(pp?.counts.searchAndDestroy ?? 0);
    h.f64(pp?.bonuses?.armorScalar ?? 1);
    h.f64(pp?.bonuses?.sightScalar ?? 1);
    h.u32(pp?.known.size ?? 0);
  }

  private worldRef: World | undefined;
  private world(): World {
    return this.worldRef as World;
  }
  bind(world: World): void {
    this.worldRef = world;
  }
}

export const battlePlanFactory: ComponentFactory = {
  type: 'battlePlan',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const c = new BattlePlan(moduleKey(obj, ctx, 'battlePlan'), obj, config as BattlePlanRuntimeConfig);
    c.bind(ctx.world);
    return c;
  },
};

/** The battle-plan module of an object. */
export function battlePlanOf(o: SimObject): { select(plan: BattlePlanKind, world: World): void; activePlan(): BattlePlanKind | null; state(): ReturnType<BattlePlan['state']> } | undefined {
  return o.components.find((c) => c.type === 'battlePlan') as unknown as ReturnType<typeof battlePlanOf>;
}

/** The plans a player has counted now, and the accumulated bonus (tests and the HUD). */
export function playerBattlePlans(world: World, p: PlayerIndex): { counts: Record<BattlePlanKind, number>; armorScalar: number; sightScalar: number } {
  const pp = serviceOf(world).players.get(p);
  return { counts: { ...(pp?.counts ?? { bombardment: 0, holdTheLine: 0, searchAndDestroy: 0 }) }, armorScalar: pp?.bonuses?.armorScalar ?? 1, sightScalar: pp?.bonuses?.sightScalar ?? 1 };
}

/** The paralysis table (tests). */
export function paralysedUntil(world: World, id: ObjectId): number | undefined {
  return serviceOf(world).paralysed.get(id);
}

// ---- the command ----------------------------------------------------------------------------------------------------------

function battlePlanCommand(world: World, command: Command): void {
  if (command.type !== 'battlePlan') return;
  const reject = (id: ObjectId, reason: 'invalidTarget' | 'sourceDisabled' | 'notReady'): void => {
    world.emit({ type: 'commandRejected', player: command.player, commandType: 'battlePlan', objects: [id], reason });
  };
  for (const id of command.objects) {
    const o = world.get(id);
    if (o === undefined || hasStatus(o.status, 'destroyed')) continue;
    const center = battlePlanOf(o);
    if (center === undefined) { reject(id, 'invalidTarget'); continue; }
    if ((o.disabled[0] ?? 0) !== 0 || hasStatus(o.status, 'underConstruction') || hasStatus(o.status, 'sold')) { reject(id, 'sourceDisabled'); continue; }
    const cfg = o.template.components.find((c) => c.type === 'battlePlan')?.config as BattlePlanRuntimeConfig | undefined;
    const slot = cfg?.specialPower === null || cfg === undefined ? undefined : world.powers.slotsOf(o).find((s) => s.def.id === cfg.specialPower);
    if (slot !== undefined) {
      if (!slot.isReady()) { reject(id, 'notReady'); continue; }
      // the power module (WP-A) hands the option to the update through the object's specialPowerUpdate slot
      if (!slot.initiate({ option: OPTION_PLAN_INDEX(command.plan) }, 'player')) reject(id, 'invalidTarget');
    } else {
      center.select(command.plan, world);
    }
  }
}
const OPTION_PLAN_INDEX = (plan: BattlePlanKind): number => OPTION_PLAN.indexOf(plan) + 1;

// ---- spy vision -----------------------------------------------------------------------------------------------------------

export interface SpyVisionRuntimeConfig extends MuxConfig {
  needsUpgrade: boolean;
  selfPowered: boolean;
  spyOnKindOf: readonly string[];
  selfPoweredDurationTicks: number;
  selfPoweredIntervalTicks: number;
}

const FOREVER_TICK = Number.POSITIVE_INFINITY;

/** The spy vision module of an object (the CIA Intelligence power calls `activate` with the duration it worked out). */
export interface SpyVisionModule {
  activate(durationTicks: number): void;
  isActive(): boolean;
}

export function spyVisionOf(o: SimObject): (Component & SpyVisionModule) | undefined {
  return o.components.find((c) => c.type === 'spyVision' && typeof (c as Partial<SpyVisionModule>).activate === 'function') as (Component & SpyVisionModule) | undefined;
}

export const spyVisionFactory: ComponentFactory = upgradeFactory<SpyVisionRuntimeConfig>('spyVision', (obj, cfg, world) => {
  const st = {
    deactivateTick: 0,
    active: false,
    resetTimersNextUpdate: false,
    disabledUntil: 0,
  };
  const comp = (): Component => obj.components.find((c) => c.type === 'spyVision' && c !== undefined) as Component;
  const work = (owner: PlayerIndex, setting: boolean): void => {
    if (world.players[owner] === undefined) return;
    for (const p of world.players) {
      if (p.index === 0 || world.relationship(owner, p.index) !== 'enemies') continue;
      for (const o of world.objects()) {
        if (o.owner !== p.index || hasStatus(o.status, 'destroyed')) continue;
        if (cfg.spyOnKindOf.length === 0 || anyKind(o, cfg.spyOnKindOf)) setVisionSpied(o, setting, owner);
      }
    }
    st.active = setting;
  };
  const activate = (duration: number): void => {
    st.deactivateTick = duration === 0 ? FOREVER_TICK : world.tick + duration;
    work(obj.owner, true);
    if (duration === 0) sleepForever(obj, comp());
    else setWake(world, obj, comp(), duration);
  };
  const setDisabledUntil = (frame: number): void => {
    const now = world.tick;
    if (frame > now) {
      if (st.active) work(obj.owner, false);
      st.disabledUntil = frame;
      st.resetTimersNextUpdate = true;
      if (Number.isFinite(frame)) setWake(world, obj, comp(), frame - now);
      else sleepForever(obj, comp());
    } else {
      st.disabledUntil = now;
      st.resetTimersNextUpdate = true;
      setWake(world, obj, comp(), 1);
    }
  };
  return withState({
    apply(): void {
      if (cfg.needsUpgrade) activate(cfg.selfPoweredDurationTicks);
    },
    hash(h: HashWriter): void {
      h.f64(st.deactivateTick);
      h.bool(st.active);
      h.bool(st.resetTimersNextUpdate);
      h.f64(st.disabledUntil);
    },
    members: {
      // the module's own surface for the power
      ...({ activate, isActive: (): boolean => st.active } satisfies SpyVisionModule),
      update(ctx: UpdateContext): Sleep {
        const now = ctx.tick;
        if (st.resetTimersNextUpdate) {
          st.resetTimersNextUpdate = false;
          if (cfg.selfPowered) {
            if (cfg.selfPoweredIntervalTicks === 0) {
              work(obj.owner, true); // an always-on self-powered module turns back on at once
              return SLEEP_FOREVER;
            }
            return Math.max(1, cfg.selfPoweredIntervalTicks);
          }
        }
        if (st.active && st.deactivateTick <= now) {
          work(obj.owner, false);
          st.deactivateTick = 0;
        } else if (!st.active && cfg.selfPowered) {
          work(obj.owner, true);
          st.deactivateTick = cfg.selfPoweredDurationTicks === 0 ? FOREVER_TICK : now + cfg.selfPoweredDurationTicks;
        }
        if (cfg.selfPowered) return Math.max(1, st.active ? cfg.selfPoweredDurationTicks : cfg.selfPoweredIntervalTicks);
        return SLEEP_FOREVER;
      },
      onDisabledEdge(_ctx: Ctx, nowDisabled: boolean): void {
        setDisabledUntil(nowDisabled ? FOREVER_TICK : 0);
      },
      /** `onCapture`: "flick the switch real fast to get everything to update for the new owner". */
      onOwnerChanged(_ctx: Ctx, from: PlayerIndex, to: PlayerIndex): void {
        if (!st.active) return;
        work(from, false);
        work(to, true);
      },
      onDie(): void {
        if (st.active) work(obj.owner, false);
      },
      /** `world.destroy` does not pass through `onDie`: the spied-on flags must still come off (a destroyed Signals Intercept relay left its owner seeing everything). */
      onDestroy(): void {
        if (st.active) work(obj.owner, false);
      },
    },
  }, st);
});

export const battlePlanFactories: readonly ComponentFactory[] = [battlePlanFactory, spyVisionFactory];

export function registerBattlePlans(world: World): void {
  world.registerCommandHandler('battlePlan', battlePlanCommand);
}

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(BattlePlan);
