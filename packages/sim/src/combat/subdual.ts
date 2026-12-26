// Owner: WP-C (Milestone 6b). Subdual and the special damage types (no component type of their own; the logic is the body's, `combat/body.ts`):
//   - Subdual (EA `ActiveBody::internalAddSubdualDamage` / `onSubdualChange`, ActiveBody.cpp:1256-1320, and `SubdualDamageHelper`): damage of the four subdual types adds to a pool capped at
//     `subdualDamageCap`; a body whose pool reaches its MAX HEALTH is disabled `subdued` (a projectile is jammed instead); the pool heals `subdualHealAmount` every `subdualHealRate` ticks
//     from the last subdual damage until it is empty, which ends the disable. A body with no cap cannot be subdued.
//   - `status` damage (ActiveBody.cpp:485): the amount is milliseconds; the victim carries the weapon's `damageStatusType` (the Avenger's `FAERIE_FIRE`) for that long.
//   - A faerie-fire mark gives every attacker's weapon the `targetFaerieFire` bonus against the marked victim (Weapon.cpp computeBonus; `combat/weaponSet.ts`).
// The tracker lives on the combat runtime next to the delayed-damage queue and the timed disables; it writes nothing to the state hash while empty. Spec: docs/components/disabled.md "Subdual".
// `surrender` and `deploy` (damage types of the GLA / Chinese special weapons) have no effect on the stock USA and China sides and stay reported only.

import type { HashWriter, ObjectId, SimObject, World } from '../contracts';
import { hasStatus, setStatus } from '../core/status';
import { bodyOf } from './slots';
import { persistClasses } from '../persist/registry';

interface HealEntry { id: ObjectId; countdown: number }
interface StatusEntry { id: ObjectId; status: string; until: number }

export class SubdualTracker {
  private heals: HealEntry[] = [];
  private statuses: StatusEntry[] = [];

  get size(): number {
    return this.heals.length + this.statuses.length;
  }

  /** EA `notifySubdualDamage`: damage restarts the heal countdown (`healRateTicks`). */
  notify(obj: SimObject, healRateTicks: number): void {
    const e = this.heals.find((x) => x.id === obj.id);
    if (e !== undefined) e.countdown = healRateTicks;
    else {
      this.heals.push({ id: obj.id, countdown: healRateTicks });
      this.heals.sort((a, b) => a.id - b.id);
    }
  }

  /** EA `doStatusDamage`: sets the status now and clears it `ticks` later (a later end replaces an earlier one). */
  addStatus(world: World, obj: SimObject, status: string, ticks: number): void {
    const until = world.tick + ticks;
    const e = this.statuses.find((x) => x.id === obj.id && x.status === status);
    if (e !== undefined) {
      if (until > e.until) e.until = until;
    } else {
      this.statuses.push({ id: obj.id, status, until });
      this.statuses.sort((a, b) => a.id - b.id || (a.status < b.status ? -1 : a.status > b.status ? 1 : 0));
    }
    setStatus(obj.status, status, true);
  }

  step(world: World): void {
    if (this.heals.length > 0) {
      const keep: HealEntry[] = [];
      for (const e of this.heals) {
        const obj = world.get(e.id);
        const body = obj === undefined ? undefined : bodyOf(obj);
        if (obj === undefined || body === undefined || hasStatus(obj.status, 'destroyed')) continue;
        if (--e.countdown > 0) {
          keep.push(e);
          continue;
        }
        // "removeSubdueDamage": SUBDUAL_UNRESISTABLE with a negative amount
        const still = body.healSubdual();
        if (still) {
          e.countdown = body.subdualHealRateTicks();
          keep.push(e);
        }
      }
      this.heals = keep;
    }
    if (this.statuses.length > 0) {
      const keep: StatusEntry[] = [];
      for (const e of this.statuses) {
        const obj = world.get(e.id);
        if (obj === undefined) continue;
        if (e.until <= world.tick) setStatus(obj.status, e.status, false);
        else keep.push(e);
      }
      this.statuses = keep;
    }
  }

  writeHash(h: HashWriter): void {
    if (this.size === 0) return;
    h.u32(this.heals.length);
    for (const e of this.heals) {
      h.u32(e.id);
      h.i32(e.countdown);
    }
    h.u32(this.statuses.length);
    for (const e of this.statuses) {
      h.u32(e.id);
      h.str(e.status);
      h.u32(e.until);
    }
  }
}

/** The subdual tracker of the world's combat service, or undefined for a stand-in combat service. */
export function subdualOf(world: World): SubdualTracker | undefined {
  return (world.services.combat as { runtime?: { subdual?: SubdualTracker } }).runtime?.subdual;
}

/** No component type: the subdual logic is the body's. Kept as the export `parts/m6bC.ts` spreads. */
export const subdualFactories: readonly never[] = [];

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(SubdualTracker);
