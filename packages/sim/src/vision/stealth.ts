// `stealth` (EA `StealthUpdate`, StealthUpdate.cpp:131-940) and `upgrade.stealth` (`StealthUpgrade`). Spec: docs/components/stealth.md, docs/components/vision.md "Stealth".
//
// A stealth module makes its object invisible to everyone who is not its ally after it has done nothing forbidden for `StealthDelay`. The result is two object statuses the rest of the
// engine reads: `stealthed` (the visibility rule lives in `VisionService.sightOf`, the attack rule in `weapons.chooseFor`) and `detected` (a detector saw it, or it revealed itself).
//   - `canStealth` is the permission: set at creation by an `innateStealth` module, by `upgrade.stealth`, or by `receiveGrant` (a rider's stealth lending itself to its container).
//     A module with `grantedBySpecialPower` sleeps until a grant wakes it (the dozer's default module).
//   - Each update that finds a forbidden condition clears `stealthed` and pushes the next allowed tick `delay` ticks out; the first update that finds none waits for that tick, then sets `stealthed`.
//   - Detection is `detectionExpires > now`: a detector (`stealthDetector`) or the object itself (`revealDistanceFromTarget`) extends it; `detected` is set while it lasts.
// Forbidden conditions are the `TheStealthLevelNames` of the INI: attacking, moving, usingAbility, firingPrimary/Secondary/Tertiary, noBlackMarket, takingDamage, ridersAttacking. The
// sim has no `isFiringWeapon` status, so "firing" is read from the weapons' last shot tick (EA reads `Weapon::getLastShotFrame() >= now - 1`) and "attacking" from the AI being in an
// attack state with its target in reach.
//
// GLA disguise (`disguisesAsTeam`, the Bomb Truck; EA `StealthUpdate::disguiseAsObject`, `changeVisualDisguise`, StealthUpdate.cpp:640-690, 939-1121): the module starts asleep and is woken by
// `disguiseAsObject(target)`. The disguise state is `{ template, player, transition, toDisguise, halfway, disguised }`. The template and player are taken at once (`isDisguised()`, the rule the
// attack check reads, WeaponSet.cpp:508); the MODEL changes at the halfway point of the `DisguiseTransitionTime` (`disguised()` of `slots.disguise`, the status and condition `disguised`, the event
// `disguised`). `markAsDetected` (a detector, the reveal distance) removes a disguise that has taken effect (`disguiseAsObject(null)`): the template goes at once, the model at the halfway point of
// the `DisguiseRevealTransitionTime`, and the module then switches itself off and clears `stealthed` and `detected` (:681-688). Deviation: a transition time of 0 applies the change at once (EA would
// never reach the halfway point and never swap the model); a reveal while the first half of a disguise is still running does nothing, as in EA (`m_disguised` is false then).

import { SLEEP_FOREVER } from '../contracts';
import type { Component, ComponentFactory, Ctx, DamageInfo, HashWriter, PlayerIndex, SimObject, Sleep, TemplateDef, UpdateContext } from '../contracts';
import { hasBit, hasStatus, setCondition, setStatus } from '../core/status';
import { conditionBit } from '@threat-command/packs/sim';
import { moduleKey, weaponsOf } from '../combat/slots';
import type { CombatWeaponsSlot } from '../combat/slots';
import { upgradeFactory } from '../upgrades/mux';
import type { MuxConfig } from '../upgrades/mux';
import type { OpenContainSlot } from '../contain/types';
import { PI, sin } from '../math/dmath';
import { persistClasses } from '../persist/registry';

/** The runtime shape of the `stealth` config after `convertUnits` (ms to ticks). */
export interface StealthRuntimeConfig {
  stealthDelayTicks?: number;
  stealthForbiddenConditions?: readonly string[];
  /** The INI's `MoveThresholdSpeed` (units per second; the importer does not convert it). */
  moveThresholdSpeed?: number;
  innateStealth?: boolean;
  orderIdleEnemiesToAttackMeUponReveal?: boolean;
  friendlyOpacityMin?: number;
  friendlyOpacityMax?: number;
  pulseFrequencyTicks?: number;
  revealDistanceFromTarget?: number;
  grantedBySpecialPower?: boolean;
  useRiderStealth?: boolean;
  disguisesAsTeam?: boolean;
  /** `DisguiseTransitionTime` / `DisguiseRevealTransitionTime` in ticks (after `convertUnits`). */
  disguiseTransitionTimeTicks?: number;
  disguiseRevealTransitionTimeTicks?: number;
}

/** What the rest of the engine may ask of a stealth module (through `stealthOf`). */
export interface StealthModule {
  /** EA `receiveGrant`: turns the module on (`active`, for `frames` ticks when positive) or off. */
  receiveGrant(active: boolean, frames?: number): void;
  /** EA `markAsDetected`: the object counts as detected for `ticks` (0 = its own stealth delay). A disguise that has taken effect is dropped first; `reason` is the `undisguised` event's. */
  markAsDetected(ticks?: number, reason?: string): void;
  readonly stealthDelay: number;
  /** Friendly opacity, 0..255, for the snapshot (the pulse is presentation: a function of the tick only). */
  opacity(tick: number): number;
  /** EA `disguiseAsObject`: disguise as `target` (its own disguise when it has one), or with null start to drop a disguise that has taken effect. `reason` is the `undisguised` event's. */
  disguiseAsObject(target: SimObject | null, reason?: string): void;
  /** EA `isDisguised` (the template is set): true from the moment a disguise is ordered until it is dropped, before the model has changed. */
  isDisguised(): boolean;
  /** The template and player of the disguise EA's attack check reads (`getDisguisedTemplate`, `getDisguisedPlayerIndex`), or null. */
  disguiseOf(): { readonly template: TemplateDef; readonly player: PlayerIndex } | null;
}

/** The `stealth` module of an object, or undefined. */
export function stealthOf(o: SimObject): (Component & StealthModule) | undefined {
  for (const c of o.components) if (c.type === 'stealth') return c as Component & StealthModule;
  return undefined;
}

/** Bit of a model-condition name, or -1 when the engine has none. */
export function conditionBitOrNone(name: string): number {
  try { return conditionBit(name); } catch { return -1; }
}

const ATTACK_STATES: readonly string[] = ['attackObject', 'attackPosition'];

class Stealth implements Component, StealthModule {
  readonly type = 'stealth';
  private enabled: boolean;
  /** A module a special power grants (`GrantedBySpecialPower`) sleeps, doing nothing, until `receiveGrant(true)`. */
  private dormant: boolean;
  /** True once the module has run past its gates; until then it hashes as the Milestone 6 module did (one i32), so worlds with inert modules keep their hashes. */
  private touched = false;
  /** EA `m_stealthAllowedFrame`: the tick from which the object may stealth. */
  private allowedTick: number;
  /** EA `m_detectionExpiresFrame`. */
  private detectionExpires = 0;
  /** EA `m_framesGranted`: ticks left of a temporary grant (0 = permanent or none). */
  private framesGranted = 0;
  /** The tick of the last damage the object took (`STEALTH_NOT_WHILE_TAKING_DAMAGE`), or -1. */
  private lastDamageTick = -1;
  private readonly forbidden: ReadonlySet<string>;
  readonly stealthDelay: number;
  // ---- the disguise (EA m_disguiseAs*, m_transitioningToDisguise, m_disguiseHalfpointReached, m_disguised); hashed only once a disguise has been ordered ----
  private disguiseTemplate: TemplateDef | null = null;
  private disguisePlayer: PlayerIndex = -1;
  private transition = 0;
  private toDisguise = false;
  private halfway = false;
  private modelDisguised = false;
  private disguiseTouched = false;
  /** Why the next `undisguised` event happens (set by the caller of `disguiseAsObject(null)`). */
  private revealReason = 'orders';

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: StealthRuntimeConfig, now: number) {
    this.forbidden = new Set(cfg.stealthForbiddenConditions ?? []);
    this.stealthDelay = Math.max(0, cfg.stealthDelayTicks ?? 0);
    this.allowedTick = -1; // set at the first update: the delay runs from the first tick the module looks at the world (Milestone 6 tests pin "30 quiet ticks")
    this.enabled = cfg.disguisesAsTeam !== true;
    this.dormant = cfg.grantedBySpecialPower === true;
    if (cfg.innateStealth === true) setStatus(obj.status, 'canStealth');
    if (cfg.disguisesAsTeam === true) {
      // `slots.disguise`: what the snapshot, the perception function and the scenario `disguise` check read. Null while the model is not the disguise (not yet, or changing back).
      obj.slots.disguise = { disguised: () => (this.modelDisguised && this.disguiseTemplate !== null ? { template: this.disguiseTemplate, player: this.disguisePlayer } : null) };
    }
  }

  // ---- disguise ----

  isDisguised(): boolean {
    return this.disguiseTemplate !== null;
  }

  disguiseOf(): { readonly template: TemplateDef; readonly player: PlayerIndex } | null {
    return this.disguiseTemplate === null ? null : { template: this.disguiseTemplate, player: this.disguisePlayer };
  }

  /** EA `StealthUpdate::disguiseAsObject` (StealthUpdate.cpp:939-981). */
  disguiseAsObject(target: SimObject | null, reason = 'orders'): void {
    const me = this.obj;
    if (target !== null) {
      // "it takes the target's template and player, or the target's own disguise"
      const other = stealthOf(target)?.disguiseOf() ?? null;
      this.disguiseTemplate = other?.template ?? target.template;
      this.disguisePlayer = other?.player ?? target.owner;
      this.disguiseTouched = true;
      this.touched = true;
      this.enabled = true;
      this.toDisguise = true;
      this.transition = this.cfg.disguiseTransitionTimeTicks ?? 0;
      this.halfway = false;
      this.world?.wake(me, this);
      if (this.transition === 0) this.changeVisualDisguise(reason); // deviation (header): no transition, no halfway point to wait for
    } else if (this.modelDisguised) {
      this.disguiseTemplate = null;
      this.disguisePlayer = 0;
      this.transition = this.cfg.disguiseRevealTransitionTimeTicks ?? 0;
      this.toDisguise = false;
      this.halfway = false;
      this.revealReason = reason;
      this.world?.wake(me, this);
      if (this.transition === 0) {
        this.changeVisualDisguise(reason);
        this.enabled = false;
        setStatus(me.status, 'stealthed', false);
        setStatus(me.status, 'detected', false);
      }
    }
  }

  /** EA `changeVisualDisguise` (:984-1111): the model swaps; here that is the `disguised` status and condition, and the event. */
  private changeVisualDisguise(reason: string): void {
    const me = this.obj;
    const world = this.world;
    if (this.disguiseTemplate !== null) {
      this.modelDisguised = true;
      setStatus(me.status, 'disguised');
      setCondition(me.conditions, 'disguised');
      world?.emit({ type: 'disguised', id: me.id, as: this.disguiseTemplate.id, asPlayer: this.disguisePlayer });
    } else if (this.disguisePlayer !== -1) {
      this.disguisePlayer = -1;
      this.modelDisguised = false;
      setStatus(me.status, 'disguised', false);
      setCondition(me.conditions, 'disguised', false);
      world?.emit({ type: 'undisguised', id: me.id, reason: this.revealReason === 'orders' ? reason : this.revealReason });
    }
  }

  // ---- grants and detection ----

  receiveGrant(active: boolean, frames = 0): void {
    const me = this.obj;
    this.touched = true;
    if (this.cfg.disguisesAsTeam === true) return; // "so bombtrucks and stuff do not get foiled by this"
    this.enabled = active;
    if (active) {
      this.dormant = false;
      setStatus(me.status, 'canStealth');
      setStatus(me.status, 'stealthed');
      this.allowedTick = this.now();
      this.framesGranted = frames;
      this.world?.wake(me, this);
    } else {
      setStatus(me.status, 'canStealth', false);
      setStatus(me.status, 'stealthed', false);
      this.allowedTick = Number.POSITIVE_INFINITY;
      this.framesGranted = 0;
    }
    // a container that borrows its rider's stealth passes the grant on
    const contain = me.slots.contain as OpenContainSlot | undefined;
    const first = contain === undefined || !this.cfg.useRiderStealth ? undefined : this.world?.get(contain.passengers()[0] ?? 0);
    if (first !== undefined) stealthOf(first)?.receiveGrant(active, frames);
  }

  markAsDetected(ticks = 0, reason = 'detected'): void {
    this.touched = true;
    // "If we are disguised, remove the disguise permanently!" (StealthUpdate.cpp:898)
    if (this.isDisguised()) this.disguiseAsObject(null, reason);
    const now = this.now();
    const owner = this.stealthOwner();
    const delay = owner === this.obj ? this.stealthDelay : (stealthOf(owner)?.stealthDelay ?? this.stealthDelay);
    const orderIdle = owner === this.obj ? this.cfg.orderIdleEnemiesToAttackMeUponReveal === true : stealthCfgOf(owner)?.orderIdleEnemiesToAttackMeUponReveal === true;
    if (ticks === 0) this.detectionExpires = now + delay;
    else if (this.detectionExpires < now + ticks) this.detectionExpires = now + ticks;
    if (orderIdle) this.wakeEnemies();
  }

  /** StealthUpdate.cpp:916: every enemy unit that can see the object is told to look for targets. */
  private wakeEnemies(): void {
    const world = this.world;
    if (world === undefined) return;
    const me = this.obj;
    for (const o of world.objects()) {
      if (o.owner === 0 || world.relationship(o.owner, me.owner) !== 'enemies' || o.slots.ai === undefined) continue;
      const dx = o.pos.x - me.pos.x;
      const dy = o.pos.y - me.pos.y;
      const vision = o.template.visionRange ?? 0;
      if (dx * dx + dy * dy > vision * vision) continue;
      o.slots.ai.wakeUpAndAttemptToTarget?.();
    }
  }

  private world: Ctx['world'] | undefined;
  private tickNow = 0;
  private now(): number { return this.world?.tick ?? this.tickNow; }

  onCreate(ctx: Ctx): void {
    this.world = ctx.world;
    this.tickNow = ctx.tick;
  }

  onDamage(ctx: Ctx, info: DamageInfo): void {
    if (info.damageType !== 'healing') this.lastDamageTick = ctx.tick;
  }

  // ---- the rules ----

  /** EA `calcStealthOwner`: with `UseRiderStealth` the first rider decides whether the container is stealthed. */
  private stealthOwner(): SimObject {
    if (this.cfg.useRiderStealth === true && this.world !== undefined) {
      const contain = this.obj.slots.contain as OpenContainSlot | undefined;
      const first = contain?.passengers()[0];
      const rider = first === undefined ? undefined : this.world.get(first);
      if (rider !== undefined) return rider;
    }
    return this.obj;
  }

  /**
   * EA reads `physics->getVelocityMagnitude() > MoveThresholdSpeed`. Here the locomotion's `moving` condition counts too (it is set whenever the unit is under way, which is what the
   * Milestone 6 tests pin), and so does a velocity above the threshold (a unit pushed or knocked along without a goal).
   */
  private isMoving(owner: SimObject): boolean {
    const cfg = stealthCfgOf(owner) ?? this.cfg;
    const bit = conditionBitOrNone('moving');
    if (bit >= 0 && hasBit(owner.conditions, bit)) return true;
    const v = owner.slots.physics?.velocity;
    if (v === undefined) return false;
    const limit = (cfg.moveThresholdSpeed ?? 0) / 30;
    return v.x * v.x + v.y * v.y + v.z * v.z > limit * limit;
  }

  /** EA `StealthUpdate::allowedToStealth(stealthOwner)`. */
  private allowedToStealth(now: number, owner: SimObject): boolean {
    const me = this.obj;
    const flags = owner === me ? this.forbidden : (stealthModuleCfgForbidden(owner) ?? this.forbidden);
    if (!hasStatus(owner.status, 'canStealth')) return false;
    const weapons = weaponsOf(me) as CombatWeaponsSlot | undefined;
    const lastShot = weapons?.lastShotTick() ?? -1;
    const firing = lastShot >= 0 && lastShot >= now - 1;
    const ai = me.slots.ai;
    if (flags.has('attacking') && (firing || (ai !== undefined && ATTACK_STATES.includes(ai.stateName()) && me.slots.locomotion?.state() !== 'moving'))) return false;
    if (flags.has('usingAbility') && hasStatus(me.status, 'usingAbility')) return false;
    if (flags.has('takingDamage') && this.lastDamageTick >= 0 && this.lastDamageTick >= now - 1) return false;
    if (firing) {
      const slotsFiring = [
        flags.has('firingPrimary') && (weapons?.lastShotTick('primary') ?? -1) >= now - 1,
        flags.has('firingSecondary') && (weapons?.lastShotTick('secondary') ?? -1) >= now - 1,
        flags.has('firingTertiary') && (weapons?.lastShotTick('tertiary') ?? -1) >= now - 1,
      ];
      if (slotsFiring.some(Boolean)) return false;
    }
    // inside a container that is not a garrison nothing stealths (the container does, through its rider)
    if (me.containedBy !== null && this.world?.get(me.containedBy)?.slots.garrison === undefined) return false;
    if (flags.has('ridersAttacking')) {
      const contain = me.slots.contain as OpenContainSlot | undefined;
      if (contain !== undefined && contain.passengersAllowedToFire()) {
        for (const id of contain.passengers()) {
          const rider = this.world?.get(id);
          const s = rider === undefined ? undefined : (weaponsOf(rider) as CombatWeaponsSlot | undefined);
          if (s !== undefined && s.lastShotTick() >= now - 1 && s.lastShotTick() >= 0) return false;
        }
      }
    }
    if (flags.has('moving') && this.isMoving(owner)) return false;
    return true;
  }

  update(ctx: UpdateContext): Sleep {
    const me = this.obj;
    // StealthUpdate.cpp:163: a module the special power grants starts asleep; every other starts active. Without `canStealth` (no innate stealth, no upgrade yet) the module could only
    // find "not allowed" every tick, so it sleeps until `upgrade.stealth` or a grant wakes it (the same observable result as EA's every-frame update).
    if (!this.enabled || this.dormant || (!hasStatus(me.status, 'canStealth') && !this.touched)) return SLEEP_FOREVER;
    this.touched = true;
    this.world = ctx.world;
    const now = ctx.tick;
    const owner = this.stealthOwner();
    const delay = owner === me ? this.stealthDelay : (stealthOf(owner)?.stealthDelay ?? this.stealthDelay);

    // a disguise (or reveal) transition runs one tick per update; the model changes at its halfway point and a finished reveal switches the module off (:659-689)
    if (this.transition > 0) {
      this.transition--;
      const total = (this.toDisguise ? this.cfg.disguiseTransitionTimeTicks : this.cfg.disguiseRevealTransitionTimeTicks) ?? 0;
      const factor = total > 0 ? 1 - this.transition / total : 1;
      if (factor >= 0.5 && !this.halfway) {
        this.changeVisualDisguise('orders');
        this.halfway = true;
      }
      if (this.transition === 0 && !this.toDisguise) {
        this.enabled = false;
        setStatus(me.status, 'stealthed', false);
        setStatus(me.status, 'detected', false);
        return SLEEP_FOREVER;
      }
    }

    // RevealDistanceFromTarget: close enough to its victim, the object gives itself away (StealthUpdate.cpp:699)
    const reveal = this.cfg.revealDistanceFromTarget ?? 0;
    if (reveal > 0) {
      const goal = me.slots.ai?.goal();
      let victim = goal?.kind === 'attackObject' ? ctx.world.get(goal.target) : undefined;
      // EA reads `ai->getCurrentVictim()`, which a hunt or an auto-acquired attack has too; for the Bomb Truck (the one module with a disguise to lose) the sim reads it the same way
      if (victim === undefined && this.cfg.disguisesAsTeam === true) {
        const t = me.slots.ai?.engagedVictim?.() ?? me.slots.ai?.currentVictim?.();
        if (t !== undefined && t !== null && t.kind === 'object') victim = ctx.world.get(t.id);
      }
      if (victim !== undefined) {
        const dx = victim.pos.x - me.pos.x;
        const dy = victim.pos.y - me.pos.y;
        if (dx * dx + dy * dy <= reveal * reveal) {
          this.markAsDetected(0, 'nearTarget');
          return 1;
        }
      }
    }

    // a temporary grant runs out, or is lost the moment the player gives an order ("No exploits :)")
    if (this.framesGranted > 0) {
      this.framesGranted--;
      if (me.slots.ai?.lastCommandSource() === 'player') this.receiveGrant(false);
      else if (this.framesGranted === 0) this.receiveGrant(false);
      if (!this.enabled) return SLEEP_FOREVER;
    }

    if (this.allowedTick < 0) this.allowedTick = now + delay;
    const wasStealthed = hasStatus(me.status, 'stealthed');
    if (this.allowedToStealth(now, owner)) {
      if (this.allowedTick > now) return 1;
      setStatus(me.status, 'stealthed');
    } else {
      this.allowedTick = now + delay;
      if (wasStealthed) {
        setStatus(me.status, 'stealthed', false);
        ctx.world.emit({ type: 'stealthRevealed', id: me.id });
      }
    }

    const wasDetected = hasStatus(me.status, 'detected');
    const detected = this.detectionExpires > now;
    setStatus(me.status, 'detected', detected);
    if (wasDetected !== detected && me.containedBy !== null) {
      // "do the trick where we tell our container to recalc his apparent controlling player"
      (ctx.world.get(me.containedBy)?.slots.garrison as { recalcApparentOwner?(): void } | undefined)?.recalcApparentOwner?.();
    }
    return 1;
  }

  opacity(tick: number): number {
    const lo = normalise(this.cfg.friendlyOpacityMin ?? 0.5);
    const hi = normalise(this.cfg.friendlyOpacityMax ?? 1);
    const period = Math.max(1, this.cfg.pulseFrequencyTicks ?? 30);
    const wave = 0.5 + 0.5 * sin((2 * PI * (tick % period)) / period);
    return Math.round(255 * (lo + (hi - lo) * wave));
  }

  writeHash(h: HashWriter): void {
    h.i32(-1); // the Milestone 6 module's one field, kept so an inert module hashes as before
    if (!this.touched) return;
    h.bool(this.enabled);
    h.bool(this.dormant);
    h.f64(this.allowedTick);
    h.f64(this.detectionExpires);
    h.u32(this.framesGranted);
    h.i32(this.lastDamageTick);
    if (!this.disguiseTouched) return; // a module that never disguised hashes as before
    h.u32(this.disguiseTemplate === null ? 0 : this.disguiseTemplate.index + 1);
    h.i32(this.disguisePlayer);
    h.u32(this.transition);
    h.bool(this.toDisguise);
    h.bool(this.halfway);
    h.bool(this.modelDisguised);
  }
}

/** The INI keeps the percentages as written (50) and the fixtures as fractions (0.5): both read as a fraction. */
const normalise = (v: number): number => (v > 1 ? v / 100 : v);

function stealthCfgOf(o: SimObject): StealthRuntimeConfig | undefined {
  const spec = o.template.components.find((c) => c.type === 'stealth');
  return spec?.config as StealthRuntimeConfig | undefined;
}

function stealthModuleCfgForbidden(o: SimObject): ReadonlySet<string> | undefined {
  const cfg = stealthCfgOf(o);
  return cfg === undefined ? undefined : new Set(cfg.stealthForbiddenConditions ?? []);
}

export const stealthFactory: ComponentFactory = {
  type: 'stealth',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const stealth = new Stealth(moduleKey(obj, ctx, 'stealth'), obj, config as StealthRuntimeConfig, ctx.tick);
    return stealth;
  },
};

/** `StealthUpgrade`: the upgrade sets `canStealth`; the module notices and starts stealthing. */
export const upgradeStealthFactory = upgradeFactory<MuxConfig>('upgrade.stealth', (obj, _cfg, world) => ({
  apply(): void {
    setStatus(obj.status, 'canStealth');
    const module = stealthOf(obj);
    if (module !== undefined) world.wake(obj, module);
  },
}));

export const stealthFactories: readonly ComponentFactory[] = [stealthFactory];
/** Registered by `parts/m6bB.ts` for content whose `upgrade.stealth` config is usable (a gen.rules/3 pack leaves it `{}`, and an extra component would change every hash). */
export const upgradeStealthFactories: readonly ComponentFactory[] = [upgradeStealthFactory];

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(Stealth);
