// Owner: WP-C. Damage that arrives after the weapon's flight time when the weapon has no projectile object
// (EA `WeaponStore::setDelayedDamage` / `update`, Weapon.cpp:1613, 1670). Spec: docs/components/weapon.md (R7).

import type { HashWriter, ObjectId, PlayerIndex, Vec3 } from '../contracts';
import type { WeaponBonus } from './data';
import { persistClasses } from '../persist/registry';

export interface PendingDamage {
  /** First tick on which the damage is dealt. */
  frame: number;
  weaponId: string;
  sourceId: ObjectId | null;
  sourcePlayer: PlayerIndex | null;
  victimId: ObjectId | null;
  pos: Vec3;
  bonus: WeaponBonus;
  selfIds: readonly ObjectId[];
}

export class DelayedDamageQueue {
  private entries: PendingDamage[] = [];

  push(p: PendingDamage): void {
    this.entries.push(p);
  }

  get size(): number {
    return this.entries.length;
  }

  /** Removes and returns the entries due at `tick`, in insertion order. */
  takeDue(tick: number): PendingDamage[] {
    const due: PendingDamage[] = [];
    const keep: PendingDamage[] = [];
    for (const e of this.entries) (e.frame <= tick ? due : keep).push(e);
    this.entries = keep;
    return due;
  }

  writeHash(h: HashWriter): void {
    h.u32(this.entries.length);
    for (const e of this.entries) {
      h.u32(e.frame);
      h.str(e.weaponId);
      h.u32(e.sourceId ?? 0);
      h.u32(e.victimId ?? 0);
      h.f64(e.pos.x);
      h.f64(e.pos.y);
      h.f64(e.pos.z);
      h.f64(e.bonus.damage);
      h.f64(e.bonus.radius);
    }
  }
}

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(DelayedDamageQueue);
