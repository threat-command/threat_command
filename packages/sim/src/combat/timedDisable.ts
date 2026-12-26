// Owner: WP-C (Milestone 6b). Timed disables (EA `Object::setDisabledUntil` / `checkDisabledStatus`): a disabled type that ends at a tick, held on the combat runtime so it outlives whoever
// caused it (a hacker who dies does not leave the building hacked for ever; a subdued tank wakes when its subdual has healed). Spec: docs/components/disabled.md "Timed disables".
// `World.setDisabled` stays the only writer of the disabled bits; this table only remembers when to clear them. Expiry runs at scheduler step 6 (`Combat.step`), in ascending
// (object id, type) order. The table writes nothing to the state hash while it is empty, so a world that never disables for a time hashes as before.

import { DISABLED_NAMES } from '@threat-command/packs/sim';
import type { DisabledType, HashWriter, ObjectId, SimObject, World } from '../contracts';
import { persistClasses } from '../persist/registry';

interface Entry { id: ObjectId; type: DisabledType; until: number }

export class TimedDisableTable {
  private entries: Entry[] = [];

  get size(): number {
    return this.entries.length;
  }

  /** EA `setDisabledUntil`: a later end replaces an earlier one; an earlier one is ignored. The disabled bit is set now. */
  add(world: World, obj: SimObject, type: DisabledType, until: number): void {
    const found = this.entries.find((e) => e.id === obj.id && e.type === type);
    if (found !== undefined) {
      if (until > found.until) found.until = until;
    } else {
      this.entries.push({ id: obj.id, type, until });
      this.entries.sort((a, b) => a.id - b.id || DISABLED_NAMES.indexOf(a.type) - DISABLED_NAMES.indexOf(b.type));
    }
    world.setDisabled(obj, type, true);
  }

  /** Ends the disable now (EA `clearDisabled`), whether or not a timer was running. */
  clear(world: World, obj: SimObject, type: DisabledType): void {
    this.entries = this.entries.filter((e) => !(e.id === obj.id && e.type === type));
    world.setDisabled(obj, type, false);
  }

  /** The tick the disable of this type ends, or null when none is timed. */
  untilOf(id: ObjectId, type: DisabledType): number | null {
    return this.entries.find((e) => e.id === id && e.type === type)?.until ?? null;
  }

  /** Clears every entry whose end has come; an entry of an object that is gone is dropped. */
  step(world: World): void {
    if (this.entries.length === 0) return;
    const keep: Entry[] = [];
    for (const e of this.entries) {
      const obj = world.get(e.id);
      if (obj === undefined) continue;
      if (e.until <= world.tick) world.setDisabled(obj, e.type, false);
      else keep.push(e);
    }
    this.entries = keep;
  }

  writeHash(h: HashWriter): void {
    if (this.entries.length === 0) return;
    h.u32(this.entries.length);
    for (const e of this.entries) {
      h.u32(e.id);
      h.u8(DISABLED_NAMES.indexOf(e.type));
      h.u32(e.until);
    }
  }
}

/** The table of the world's combat service, or undefined when the world has a stand-in combat service without one. */
export function disablesOf(world: World): TimedDisableTable | undefined {
  return (world.services.combat as { runtime?: { disables?: TimedDisableTable } }).runtime?.disables;
}

/** EA `setDisabledUntil`: disables `obj` for `type` until `untilTick` (a later end wins). Without a table the disable is permanent, never silently dropped. */
export function disableUntil(world: World, obj: SimObject, type: DisabledType, untilTick: number): void {
  const t = disablesOf(world);
  if (t !== undefined) t.add(world, obj, type, untilTick);
  else world.setDisabled(obj, type, true);
}

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(TimedDisableTable);
