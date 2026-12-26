// Owner: WP-B (GLA milestone). `slowDeath.battleBus` (EA `BattleBusSlowDeathBehavior`, BattleBusSlowDeathBehavior.cpp, 326 LOC): the Battle Bus's two deaths. It is a slow death that is NOT
// started by `onDie` the first time: `body.undead` calls it when the first life ends (`beginUndeath`), and then
//   undeath      the start OCL runs, the bus is stopped, THROWN (`ThrowForce` straight up), and its passengers take `PercentDamageToPassengers` of their max health;
//   hit ground   `GROUND_CHECK_DELAY` (10 ticks) after the throw, the first time the bus is back on the ground: the hit-ground OCL, the `SECOND_LIFE` model condition, stopped again, DISABLED_HELD
//                for good. It is now an immobile bunker: its passengers keep firing from inside (the container's `passengersAllowedToFire`);
//   empty hulk   (only with `EmptyHulkDestructionDelay` > 0) every `EMPTY_HULK_CHECK_DELAY` (15) ticks the bus looks at its passengers: empty for longer than the delay and it is killed
//                (unresistable, `extra4`: "Penalty prevents effects, Extra 4 prevents this die module from recalling"); a passenger arriving resets the timer.
// The real death (`onDie` after the second life) is a plain slow death: after `DestructionDelay` (+ variance) the final OCL runs and the hulk is gone. Spec: docs/components/battle-bus.md.
// Deviations: the thrown bus gets no random spin (the sim keeps no yaw/pitch/roll rates), the real death has no initial/midpoint effects (the v5 config carries only the final OCL), and the
// choice among several slow-death modules is the body's (`UndeadBody.startSecondLife`), where this is the only one an object has.

import type { SlowDeathBattleBusConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, Ctx, DamageInfo, DeathInfo, HashWriter, SimObject, Sleep, UpdateContext, World } from '../contracts';
import { SLEEP_FOREVER } from '../contracts';
import { standHeight } from '../bridge/stand';
import { hasStatus, setCondition } from '../core/status';
import type { OpenContainSlot } from '../contain/types';
import { DAMAGE_UNRESISTABLE, makeDamageInfo } from './damage';
import { claimDeath, isDieApplicable } from './death/common';
import type { DieMuxConfig } from './death/common';
import { bodyOf, moduleKey } from './slots';
import type { UndeathModule } from './undeadBody';
import { persistClasses } from '../persist/registry';

/** EA `GROUND_CHECK_DELAY`: the ground is checked only after this long, "to prevent hitting on the way up". */
export const GROUND_CHECK_DELAY = 10;
/** EA `EMPTY_HULK_CHECK_DELAY`. */
export const EMPTY_HULK_CHECK_DELAY = 15;

type Converted = Omit<SlowDeathBattleBusConfig, 'destructionDelayMs' | 'destructionDelayVarianceMs' | 'emptyHulkDestructionDelayMs' | 'modifierBonusPerOverkillPercent'>;
/** The config after `convertUnits`: the `*Ms` fields are ticks and `modifierBonusPerOverkillPercent` a fraction. `percentDamageToPassengers` keeps the INI's percent (50 = 50 %). */
export type BattleBusRuntimeConfig = Converted & DieMuxConfig & {
  destructionDelayTicks: number;
  destructionDelayVarianceTicks: number;
  emptyHulkDestructionDelayTicks: number;
  modifierBonusPerOverkillFraction: number;
};

type Phase = 'idle' | 'throwing' | 'hulk' | 'dying';
const PHASE_CODE: Record<Phase, number> = { idle: 0, throwing: 1, hulk: 2, dying: 3 };

export class BattleBusDeath implements Component, UndeathModule {
  readonly type = 'slowDeath.battleBus';
  private phase: Phase = 'idle';
  private groundCheckTick = 0;
  /** The tick the empty hulk is killed at (EA `m_penaltyDeathFrame`; 0 = not timed). */
  private penaltyTick = 0;
  private destructionTick = 0;
  /** EA `m_isRealDeath`: `onDie` ran. */
  private realDeath = false;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: BattleBusRuntimeConfig, private readonly world: World) {}

  /** The phase, for tests and the debug overlay. */
  phaseName(): Phase {
    return this.phase;
  }

  // ---- the undeath: called by `body.undead` when the first life ends ----

  undeathApplicable(info: DamageInfo): boolean {
    return isDieApplicable(this.cfg, this.obj, info);
  }

  /** EA `SlowDeathBehavior::getProbabilityModifier`: the base weight plus the overkill bonus, at least 1. */
  undeathWeight(): number {
    const body = bodyOf(this.obj);
    const overkill = body === undefined ? 0 : Math.trunc(body.lastDamage.dealt - body.lastDamage.clipped);
    const ratio = body === undefined || body.maxHealth <= 0 ? 0 : overkill / body.maxHealth;
    return Math.max(this.cfg.probabilityModifier + Math.trunc(ratio * this.cfg.modifierBonusPerOverkillFraction), 1);
  }

  /** EA `beginSlowDeath` when `!m_isRealDeath`. */
  beginUndeath(_info: DamageInfo): void {
    const world = this.world;
    const me = this.obj;
    this.phase = 'throwing';
    this.groundCheckTick = world.tick + GROUND_CHECK_DELAY;
    this.oclAt(this.cfg.oclStartUndeath);
    me.slots.ai?.stop(); // "Then stop what we were doing"
    const physics = me.slots.physics;
    if (physics !== undefined) {
      // "Then stop physically ... Then get chucked in the air": no acceleration, no horizontal speed, a shock of `ThrowForce` straight up
      physics.scrub();
      physics.applyForce({ x: 0, y: 0, z: this.cfg.throwForce });
    }
    // "And finally hit those inside for some damage"
    (me.slots.contain as OpenContainSlot | undefined)?.processDamageToContained?.(this.cfg.percentDamageToPassengers / 100);
    world.wake(me, this);
  }

  // ---- the real death ----

  onDie(_ctx: Ctx, info: DeathInfo): void {
    this.realDeath = true; // "Set beforehand because onDie could result in picking us to beginSlowDeath"; also clears the throw if it was under way
    if (!isDieApplicable(this.cfg, this.obj, info.damage)) {
      this.phase = 'idle';
      return;
    }
    if (!claimDeath(this.obj)) return; // another die module already handled this death
    const world = this.world;
    const variance = this.cfg.destructionDelayVarianceTicks;
    this.destructionTick = world.tick + this.cfg.destructionDelayTicks + (variance > 0 ? world.rng.int(0, variance) : 0);
    this.phase = 'dying';
    world.wake(this.obj, this);
  }

  update(ctx: UpdateContext): Sleep {
    const world = ctx.world;
    const me = this.obj;
    switch (this.phase) {
      case 'idle':
        return SLEEP_FOREVER;
      case 'throwing': {
        // "Check for colliding with the ground only after this long, to prevent hitting on the way up"
        if (this.groundCheckTick < ctx.tick && !this.aboveTerrain()) {
          this.phase = 'hulk';
          this.oclAt(this.cfg.oclHitGround);
          setCondition(me.conditions, 'secondLife');
          me.slots.ai?.stop();
          me.slots.physics?.scrub();
          world.setDisabled(me, 'held', true); // "And stop us forever"
          // "We can only sleep if we don't have to watch out for being empty."
          return this.cfg.emptyHulkDestructionDelayTicks === 0 ? SLEEP_FOREVER : 1;
        }
        return 1;
      }
      case 'dying':
        if (ctx.tick >= this.destructionTick) {
          this.oclAt(this.cfg.oclFinal);
          world.destroy(me.id);
          return SLEEP_FOREVER;
        }
        return 1;
      case 'hulk': {
        const contain = me.slots.contain;
        if (contain === undefined) return SLEEP_FOREVER;
        if (this.penaltyTick !== 0) {
          if (contain.used() > 0) {
            this.penaltyTick = 0; // "We have been timed for death, see if we have re-filled first"
          } else if (ctx.tick > this.penaltyTick) {
            this.penaltyTick = 0;
            // "No salvation": killed with the penalty death (unresistable, `extra4`)
            const body = bodyOf(me);
            if (body !== undefined && !hasStatus(me.status, 'dying')) {
              body.attemptDamage(makeDamageInfo({ source: null, sourcePlayer: null, damageType: DAMAGE_UNRESISTABLE, deathType: 'extra4', amount: body.health > 0 ? body.health : 1 }));
            }
            return SLEEP_FOREVER;
          }
        } else if (contain.used() === 0) {
          this.penaltyTick = ctx.tick + this.cfg.emptyHulkDestructionDelayTicks;
        }
        return EMPTY_HULK_CHECK_DELAY;
      }
    }
  }

  /** EA `isAboveTerrain`: the bus is off the surface it stands on. */
  private aboveTerrain(): boolean {
    const me = this.obj;
    return me.pos.z - standHeight(this.world.services.terrain, me.pos.x, me.pos.y, me.pathLayer) > 0;
  }

  private oclAt(ocl: string | null): void {
    if (ocl === null || ocl === '') return;
    const me = this.obj;
    this.world.services.ocl.run(ocl, { source: me, pos: { x: me.pos.x, y: me.pos.y, z: me.pos.z }, yaw: me.yaw, owner: me.owner });
  }

  writeHash(h: HashWriter): void {
    h.u8(PHASE_CODE[this.phase]);
    h.bool(this.realDeath);
    h.f64(this.groundCheckTick);
    h.f64(this.penaltyTick);
    h.f64(this.destructionTick);
  }
}

const battleBusFactory: ComponentFactory = {
  type: 'slowDeath.battleBus',
  phase: 'normal',
  status: 'ported',
  // the bus is DISABLED_HELD from the moment it lands, and the hulk watch has to go on
  disabledTypesToProcess: ['held'],
  create(obj, config, ctx): Component {
    return new BattleBusDeath(moduleKey(obj, ctx, 'slowDeath.battleBus'), obj, config as BattleBusRuntimeConfig, ctx.world);
  },
};

export const battleBusDeathFactories: readonly ComponentFactory[] = [battleBusFactory];

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(BattleBusDeath);
