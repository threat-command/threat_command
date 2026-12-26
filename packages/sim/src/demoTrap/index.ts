// Owner: WP-A. The Demo Trap (GLA milestone): proximity mode (secondary slot), manual mode (tertiary), detonation (primary); detonates within `TriggerDetonationRange` and when killed.
// Engine type: `demoTrap`. EA: DemoTrapUpdate (DemoTrapUpdate.cpp:103-275). Spec: docs/components/demo-trap.md. Plan: docs/plans/milestone-gla.md sections 3.2, 5.14.
//
// The trap's mode is the weapon slot its weapon set has locked ("the current weapon"): the player's switch buttons lock the proximity or the manual slot for good (`switchWeapon`), and the Detonate
// button locks the detonation slot (also a `switchWeapon`), which the next update turns into the blast. At creation the trap takes the veteran weapon set and locks its default mode (temporarily).
// Each update, in EA's order:
//   - detonated: nothing more. Under construction or being sold: nothing.
//   - effectively dead: with `DetonateWhenKilled` it detonates (fires the detonation weapon, if any, and `kill()`s; the blast itself is the trap's death modules).
//   - the detonation slot is the current weapon: detonate.
//   - between scans (`ScanRate`): wait. Manual mode: never scan. Otherwise reset the scan timer and look at everything within `TriggerDetonationRange` of the centre (2D):
//       skipped: kinds in `IgnoreTargetTypes`, the effectively dead, a dozer that is attacking with a `disarm` weapon (it is defusing the trap), and anything above the terrain;
//       a thing that is not the trap's ENEMY stops the whole scan with no blast, unless `AutoDetonationWithFriendsInvolved` (then it is only skipped);
//       an enemy in range detonates it (with friends involved, at the first; without, after the whole scan).

import type { Component, ComponentFactory, HashWriter, SimObject, Sleep, UpdateContext, WeaponSlot, World } from '../contracts';
import { SLEEP_FOREVER } from '../contracts';
import { neutralBonus } from '../combat/bonuses';
import { dealWeaponDamage } from '../combat/radiusDamage';
import { moduleKey, weaponsOf } from '../combat/slots';
import type { CombatWeaponsSlot } from '../combat/slots';
import { hasStatus } from '../core/status';
import { effectivelyDead } from '../heal/wake';
import { persistClasses } from '../persist/registry';

/** `DemoTrapConfig` after `convertUnits` (`scanRateMs` is `scanRateTicks`). */
interface DemoTrapRuntime {
  defaultProximityMode: boolean;
  detonationWeaponSlot: WeaponSlot;
  proximityModeWeaponSlot: WeaponSlot;
  manualModeWeaponSlot: WeaponSlot;
  triggerDetonationRange: number;
  ignoreTargetTypes: readonly string[];
  scanRateTicks: number;
  autoDetonationWithFriendsInvolved: boolean;
  detonationWeapon: string | null;
  detonateWhenKilled: boolean;
}

/** The mode a trap is in, for the UI (the lit button) and the tests. */
export type DemoTrapMode = 'proximity' | 'manual' | 'detonate';

export interface DemoTrapView {
  mode(): DemoTrapMode;
  readonly detonated: boolean;
}

/** The demo trap module of an object, or undefined. */
export function demoTrapOf(obj: SimObject | undefined): DemoTrapView | undefined {
  if (obj === undefined) return undefined;
  for (const c of obj.components) if (c.type === 'demoTrap') return c as unknown as DemoTrapView;
  return undefined;
}

const isAboveTerrain = (world: World, o: SimObject): boolean => {
  try {
    return o.pos.z - world.services.terrain.heightAt(o.pos.x, o.pos.y) > 0;
  } catch {
    return o.pos.z > 0;
  }
};

class DemoTrap implements Component, DemoTrapView {
  readonly type = 'demoTrap';
  detonated = false;
  private nextScan = 0;
  /** EA `m_curWeapon`: the slot of the weapon set's current weapon. It follows the lock; it survives a lock being released. */
  private slot: WeaponSlot;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: DemoTrapRuntime, private readonly world: World) {
    this.slot = cfg.defaultProximityMode ? cfg.proximityModeWeaponSlot : cfg.manualModeWeaponSlot;
  }

  private weapons(): CombatWeaponsSlot | undefined {
    return weaponsOf(this.obj);
  }

  mode(): DemoTrapMode {
    const cur = this.currentSlot();
    if (cur === this.cfg.detonationWeaponSlot) return 'detonate';
    return cur === this.cfg.manualModeWeaponSlot ? 'manual' : 'proximity';
  }

  private currentSlot(): WeaponSlot {
    const lock = this.weapons()?.lockState();
    if (lock !== null && lock !== undefined) this.slot = lock.slot;
    return this.slot;
  }

  /** EA `onObjectCreated`: the veteran weapon set (the trap's three real weapons), then the default mode locked "just till the weapon is empty or the attack is done". */
  onCreate(): void {
    const weapons = this.weapons();
    if (weapons === undefined) return;
    weapons.setWeaponSetCondition('veteran', true);
    weapons.lockWeapon(this.slot, 'temporary');
  }

  update(_ctx: UpdateContext): Sleep {
    const { obj, cfg, world } = this;
    if (this.detonated) return SLEEP_FOREVER;
    if (hasStatus(obj.status, 'underConstruction') || hasStatus(obj.status, 'sold')) return 1;
    if (effectivelyDead(obj)) {
      if (cfg.detonateWhenKilled) this.detonate();
      return 1;
    }
    const slot = this.currentSlot();
    if (slot === cfg.detonationWeaponSlot) {
      // "We've been externally triggered by the press of a command button."
      this.detonate();
      return 1;
    }
    if (this.nextScan > 0) {
      this.nextScan--;
      return 1;
    }
    if (slot === cfg.manualModeWeaponSlot) return 1; // "Don't scan!"
    this.nextScan = cfg.scanRateTicks; // "Reset timer here -- because if we are in manual mode, and switch, we want instant gratification"

    let shallDetonate = false;
    for (const other of world.services.partition.inRange(obj.pos, cfg.triggerDetonationRange, 'center2d')) {
      // (EA's iteration includes the trap itself, whose relationship to itself is "ally": with `AutoDetonationWithFriendsInvolved No` that would veto every scan for ever. No stock trap says No;
      // the trap is left out so that setting means what it says.)
      if (other === obj) continue;
      if (cfg.ignoreTargetTypes.some((k) => other.template.kinds.includes(k))) continue;
      if (effectivelyDead(other)) continue;
      if (other.template.kinds.includes('dozer')) {
        // a dozer defusing the trap (a disarm weapon and attacking) does not set it off
        const def = weaponsOf(other)?.def('primary');
        if (def?.damageType === 'disarm' && hasStatus(other.status, 'isAttacking')) continue;
      }
      if (world.relationship(obj.owner, other.owner) !== 'enemies') {
        if (!cfg.autoDetonationWithFriendsInvolved) return 1; // "Not allowed to proximity detonate with friends nearby"
        continue; // "Don't shoot our friends!"
      }
      if (isAboveTerrain(world, other)) continue; // "Don't detonate on anything airborne."
      shallDetonate = true;
      if (cfg.autoDetonationWithFriendsInvolved) break; // "All we care about is the fact that there is an enemy nearby!"
    }
    if (shallDetonate) this.detonate();
    return 1;
  }

  /** EA `detonate`: the detonation weapon at the trap's own spot (only if it is not being built or sold), then it dies. */
  private detonate(): void {
    const { obj, cfg, world } = this;
    if (!hasStatus(obj.status, 'underConstruction') && !hasStatus(obj.status, 'sold') && cfg.detonationWeapon !== null) {
      const def = world.content.weapons?.get(cfg.detonationWeapon);
      if (def !== undefined) {
        dealWeaponDamage(world, {
          weapon: def, bonus: neutralBonus(), sourceId: obj.id, sourcePlayer: obj.owner, victimId: null,
          pos: { x: obj.pos.x, y: obj.pos.y, z: obj.pos.z }, selfIds: [obj.id],
        });
      }
    }
    obj.slots.body?.kill();
    this.detonated = true;
  }

  writeHash(h: HashWriter): void {
    h.bool(this.detonated);
    h.u32(this.nextScan);
    h.str(this.slot);
  }
}

const demoTrapFactory: ComponentFactory = {
  type: 'demoTrap',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const c = (config ?? {}) as Partial<DemoTrapRuntime>;
    return new DemoTrap(moduleKey(obj, ctx, 'demoTrap'), obj, {
      defaultProximityMode: c.defaultProximityMode ?? false,
      detonationWeaponSlot: c.detonationWeaponSlot ?? 'primary',
      proximityModeWeaponSlot: c.proximityModeWeaponSlot ?? 'primary',
      manualModeWeaponSlot: c.manualModeWeaponSlot ?? 'primary',
      triggerDetonationRange: c.triggerDetonationRange ?? 0,
      ignoreTargetTypes: c.ignoreTargetTypes ?? [],
      scanRateTicks: c.scanRateTicks ?? 0,
      autoDetonationWithFriendsInvolved: c.autoDetonationWithFriendsInvolved ?? false,
      detonationWeapon: c.detonationWeapon ?? null,
      detonateWhenKilled: c.detonateWhenKilled ?? false,
    }, ctx.world);
  },
};

export const demoTrapFactories: readonly ComponentFactory[] = [demoTrapFactory];

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(DemoTrap);
