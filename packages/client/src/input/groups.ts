// Control groups (Milestone 6 plan 7.4 item 6): Ctrl+1..9 assigns the selection, 1..9 recalls it, Shift+number adds the selection to the group, a second
// tap within `DOUBLE_TAP_MS` also asks the camera to centre on it. Pure: keyboard handling and the camera live in the app.
//
// A recalled group holds only objects that exist now and may be selected: a unit that died, left the snapshot (a container, a sale) or is a ghost is dropped.
// The group itself forgets such ids the next time it is recalled, so it does not fill with the dead.

export const DOUBLE_TAP_MS = 350;
export const GROUP_COUNT = 9;

export interface Recall {
  /** The ids to select, ascending. */
  ids: number[];
  /** The second tap of a double tap: also centre the camera. */
  center: boolean;
}

export class ControlGroups {
  private readonly groups = new Map<number, number[]>();
  private lastTap: { n: number; at: number } | null = null;

  /** Ctrl+n: the group becomes exactly `ids`. An empty selection clears it. */
  assign(n: number, ids: readonly number[]): void {
    if (!this.valid(n)) return;
    const set = [...new Set(ids)].sort((a, b) => a - b);
    if (set.length === 0) this.groups.delete(n);
    else this.groups.set(n, set);
  }

  /** Shift+n: `ids` join the group. */
  add(n: number, ids: readonly number[]): void {
    if (!this.valid(n)) return;
    this.assign(n, [...(this.groups.get(n) ?? []), ...ids]);
  }

  /** The stored ids, including any that have died since (tests; the app uses `recall`). */
  members(n: number): readonly number[] {
    return this.groups.get(n) ?? [];
  }

  /**
   * n: the group's live members. `usable(id)` says whether the object exists in the latest snapshot, is alive, is not a ghost and may be selected. Dead
   * members are forgotten. `nowMs` drives the double tap; a tap on another group, or after the gap, is a first tap.
   */
  recall(n: number, usable: (id: number) => boolean, nowMs: number): Recall {
    if (!this.valid(n)) return { ids: [], center: false };
    const live = (this.groups.get(n) ?? []).filter(usable);
    if (live.length === 0) this.groups.delete(n);
    else this.groups.set(n, live);
    const center = this.lastTap !== null && this.lastTap.n === n && nowMs - this.lastTap.at <= DOUBLE_TAP_MS && live.length > 0;
    this.lastTap = center ? null : { n, at: nowMs };
    return { ids: live, center };
  }

  /**
   * A press of a number that has no group to recall (2050 answers it with a default kind of unit): whether it follows another press of the same number within the gap. Pressing on
   * stays "again", so a third quick press does not fall back to what the first one took.
   */
  tapAgain(n: number, nowMs: number): boolean {
    const again = this.lastTap !== null && this.lastTap.n === n && nowMs - this.lastTap.at <= DOUBLE_TAP_MS;
    this.lastTap = { n, at: nowMs };
    return again;
  }

  clear(): void {
    this.groups.clear();
    this.lastTap = null;
  }

  private valid(n: number): boolean {
    return Number.isInteger(n) && n >= 1 && n <= GROUP_COUNT;
  }
}

/** The group number a key press names (`'1'`..`'9'`), or null. */
export function groupOfKey(key: string): number | null {
  return key.length === 1 && key >= '1' && key <= '9' ? Number(key) : null;
}
