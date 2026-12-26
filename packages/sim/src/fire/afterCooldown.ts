// Owner: WP-B (GLA milestone). `spawnAfterCooldown` (EA `FireOCLAfterWeaponCooldownUpdate`, FireOCLAfterWeaponCooldownUpdate.cpp, 266 LOC): the Toxin Truck's puddle. While the object's
// current weapon is the one in `WeaponSlot`, the module counts the shots (one per tick on which the weapon fired on the tick before); when the weapon could fire again and does not (the burst is
// over) and at least `MinShotsToCreateOCL` were fired, the OCL is made at the object with a lifetime of `seconds fired x OCLLifetimePerSecond / 1000` seconds, capped at `OCLLifetimeMaxCap`.
// Switching to another weapon after a burst makes the puddle too. The module is an upgrade mux: the stock truck has two, one that `ConflictsWith` Anthrax Beta and one `TriggeredBy` it (a
// different OCL), so it works only while the object's and its player's upgrades satisfy it (`UpgradeMux::testUpgradeConditions`: no conflict; any/all of the triggers when it has any).
// "The current weapon" is the weapon the object fired last (the sim keeps no separate selection). Spec: docs/components/spawn-after-cooldown.md.

import type { SpawnAfterCooldownConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, HashWriter, SimObject, Sleep, UpdateContext, WeaponSlot, World } from '../contracts';
import { isLifetimeOverride } from '../combat/lifetime';
import { moduleKey, weaponsOf } from '../combat/slots';
import { upgradeMask } from '../core/upgradeMux';
import { persistClasses } from '../persist/registry';

/** The config after `convertUnits`: both `Ms` fields are ticks: `oclLifetimePerSecondTicks` is ticks of OCL life per second fired (INI 10000 = 300), `oclLifetimeMaxCapTicks` the cap. */
export type SpawnAfterCooldownRuntimeConfig = Omit<SpawnAfterCooldownConfig, 'oclLifetimeMaxCapMs' | 'oclLifetimePerSecondMs'> & { oclLifetimeMaxCapTicks: number; oclLifetimePerSecondTicks: number };

const SLOTS: readonly WeaponSlot[] = ['primary', 'secondary', 'tertiary'];

class SpawnAfterCooldown implements Component {
  readonly type = 'spawnAfterCooldown';
  private valid = false;
  private consecutiveShots = 0;
  private startTick = 0;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: SpawnAfterCooldownRuntimeConfig, private readonly world: World) {}

  /** `UpgradeMux::testUpgradeConditions` against the object's and its player's upgrades. */
  private upgradesOk(): boolean {
    const cfg = this.cfg;
    if (cfg.triggeredBy.length === 0 && cfg.conflictsWith.length === 0) return true;
    const mask = upgradeMask(this.world, this.obj);
    if (cfg.conflictsWith.some((u) => mask.has(u))) return false;
    if (cfg.triggeredBy.length === 0) return true; // "relying only on not having conflicts"
    return cfg.requiresAllTriggers ? cfg.triggeredBy.every((u) => mask.has(u)) : cfg.triggeredBy.some((u) => mask.has(u));
  }

  /** The weapon the object fired last, or null when it never fired. */
  private currentSlot(): WeaponSlot | null {
    const weapons = weaponsOf(this.obj);
    if (weapons === undefined) return null;
    let best: WeaponSlot | null = null;
    let bestTick = -1;
    for (const slot of SLOTS) {
      const t = weapons.lastShotTick(slot);
      if (t > bestTick) {
        bestTick = t;
        best = slot;
      }
    }
    return best;
  }

  update(ctx: UpdateContext): Sleep {
    const cfg = this.cfg;
    const weapons = weaponsOf(this.obj);
    if (weapons === undefined) return 1;
    const now = ctx.tick;
    let validThisFrame = true;
    let validToFireOCL = true;
    const current = this.currentSlot();
    // "Not the right weapon slot -- it's possible we switched weapons in which case it's possible to fire the OCL"; no weapon selected: possibly just finished firing
    if (current === null || current !== cfg.weaponSlot) validThisFrame = false;
    if (validThisFrame && !this.upgradesOk()) {
      // "Can't use this period if this object doesn't have any of the upgrades"
      validThisFrame = false;
      validToFireOCL = false;
    }
    if (validThisFrame) {
      if (weapons.lastShotTick(cfg.weaponSlot) === now - 1) {
        this.consecutiveShots++;
        // "Our first shot -- so record the frame number so we can easily calculate the time we've been firing!"
        if (this.consecutiveShots === 1) this.startTick = now;
      } else if (weapons.nextShotTick(cfg.weaponSlot) < now) {
        // "Means we could have shot but didn't!"
        if (cfg.minShotsToCreateOcl <= this.consecutiveShots) this.fireOcl();
      }
    } else if (validToFireOCL) {
      // "We've stopped being valid -- which means we may have stopped firing our weapon... We switched weapons! Fire OCL!"
      if (weapons.def(cfg.weaponSlot) !== null && cfg.minShotsToCreateOcl <= this.consecutiveShots) this.fireOcl();
    }
    if (validThisFrame !== this.valid) {
      // "There has been a validity change, so reset all values!"
      this.valid = validThisFrame;
      this.resetStats();
    }
    return 1;
  }

  private resetStats(): void {
    this.consecutiveShots = 0;
    this.startTick = 0;
  }

  private fireOcl(): void {
    const { cfg, world, obj } = this;
    // lifetime: seconds fired x (OCLLifetimePerSecond / 1000) seconds, as frames, capped (EA truncates to an unsigned int)
    const frames = Math.min(Math.trunc(((world.tick - this.startTick) / 30) * cfg.oclLifetimePerSecondTicks), cfg.oclLifetimeMaxCapTicks);
    if (cfg.ocl !== null) {
      const made = world.services.ocl.run(cfg.ocl, { source: obj, pos: { x: obj.pos.x, y: obj.pos.y, z: obj.pos.z }, yaw: obj.yaw, owner: obj.owner });
      // EA `ObjectCreationList::create(ocl, obj, obj, lifetimeFrames)`: what the list made lives that long
      if (frames > 0) {
        for (const id of made) {
          const o = world.get(id);
          for (const c of o?.components ?? []) if (isLifetimeOverride(c)) c.setLifetimeRange(world, frames, frames);
        }
      }
    }
    this.resetStats();
  }

  writeHash(h: HashWriter): void {
    h.bool(this.valid);
    h.u32(this.consecutiveShots);
    h.f64(this.startTick);
  }
}

const afterCooldownFactory: ComponentFactory = {
  type: 'spawnAfterCooldown',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    return new SpawnAfterCooldown(moduleKey(obj, ctx, 'spawnAfterCooldown'), obj, config as SpawnAfterCooldownRuntimeConfig, ctx.world);
  },
};

export const afterCooldownFactories: readonly ComponentFactory[] = [afterCooldownFactory];

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(SpawnAfterCooldown);
