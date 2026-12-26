// Owner: Null Directive pilot P4 (docs/components/hack-power.md "hackEnded"). The hacks whose outage has not ended yet: one record per launch, held on the combat runtime next to the timed
// disables so it outlives whoever launched it (the host falling, the hackers dying). `step` runs at scheduler step 6 right after the disables clear, so the `hackEnded` event carries the
// very tick the last hacked building comes back. Persisted with the runtime and hashed only while it holds a record, so a world that never hacks hashes as before.

import type { HashWriter, PlayerIndex, World } from '../contracts';
import { persistClasses } from '../persist/registry';

/**
 * One outage. `from` (the launch tick) and `power` (the hack power's id, which gives the noise) are view data for the running-power rows (power/runs.ts): they are
 * not hashed, so a world's hash is the same as before they existed. An older save's record has neither, and such a record sends no row.
 */
export interface HackRecord { until: number; target: PlayerIndex; by: PlayerIndex; category: string; from?: number; power?: string }

/** A launch: its tick, and the hack power's id (a Blackout has none). */
export interface HackLaunch { from: number; power?: string }

/**
 * The reserved category of a Blackout's record (hack/blackout.ts): not a hack category of any power, so it cannot collide with data. Its record ends with `blackoutEnded { target, by }` instead of
 * `hackEnded`, and there is one record per victim: a second Blackout on a victim whose power is still off moves its record to the later end (and to the later launcher) rather than adding another.
 */
export const BLACKOUT_CATEGORY = '@blackout';

export class HackLedger {
  /** Ascending by end tick, launch order within a tick. */
  private pending: HackRecord[] = [];

  get size(): number {
    return this.pending.length;
  }

  /** The outages that have not ended, ascending by end tick. */
  records(): readonly HackRecord[] {
    return this.pending;
  }

  /** A hack ends at `until`. */
  add(until: number, target: PlayerIndex, by: PlayerIndex, category: string, launch?: HackLaunch): void {
    let i = this.pending.length;
    while (i > 0 && (this.pending[i - 1] as HackRecord).until > until) i--;
    const rec: HackRecord = { until, target, by, category };
    if (launch !== undefined) { rec.from = launch.from; if (launch.power !== undefined) rec.power = launch.power; }
    this.pending.splice(i, 0, rec);
  }

  /**
   * `by` cuts `target`'s power until `until`; a Blackout still running on `target` moves to the later end (it extends, it does not stack). The look began at the first launch,
   * so an extended record keeps its `from`.
   */
  addBlackout(until: number, target: PlayerIndex, by: PlayerIndex, from: number): void {
    const i = this.pending.findIndex((p) => p.category === BLACKOUT_CATEGORY && p.target === target);
    let start = from;
    if (i >= 0) {
      const old = this.pending[i] as HackRecord;
      if (until <= old.until) return;
      start = old.from ?? from;
      this.pending.splice(i, 1);
    }
    this.add(until, target, by, BLACKOUT_CATEGORY, { from: start });
  }

  /** Emits `hackEnded` (`blackoutEnded` for a Blackout's record) once for each record whose end has come, then drops it. */
  step(world: World): void {
    let n = 0;
    while (n < this.pending.length && (this.pending[n] as HackRecord).until <= world.tick) n++;
    if (n === 0) return;
    for (const p of this.pending.splice(0, n) as HackRecord[]) {
      if (p.category === BLACKOUT_CATEGORY) world.emit({ type: 'blackoutEnded', target: p.target, by: p.by });
      else world.emit({ type: 'hackEnded', target: p.target, by: p.by, category: p.category });
    }
  }

  writeHash(h: HashWriter): void {
    if (this.pending.length === 0) return;
    h.u32(this.pending.length);
    for (const p of this.pending) {
      h.u32(p.until);
      h.u8(p.target);
      h.u8(p.by);
      h.str(p.category);
    }
  }
}

/** The ledger of the world's combat service, or undefined when the world has a stand-in combat service without one. */
export function hacksOf(world: World): HackLedger | undefined {
  return (world.services.combat as { runtime?: { hacks?: HackLedger } }).runtime?.hacks;
}

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(HackLedger);
