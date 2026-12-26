// Alerts for the "last alert" key (2050 review step 6, K3): one of the viewer's own objects losing health is an alert where it stands. The log keeps the last five.
// Tab goes to the newest, the next press to the one before it, and past the fifth it wraps to the newest. An object hit again within `ALERT_COOLDOWN_TICKS` of its last
// alert is not logged again, so one fight is one alert. Pure: the app feeds it the snapshot before and after each tick.

/** The alerts kept, and how many ticks an object is quiet for after one (five seconds at the sim's 30 ticks a second). */
export const ALERT_KEEP = 5;
export const ALERT_COOLDOWN_TICKS = 150;

/** The parts of a snapshot pose the log reads. */
export interface AlertPose { owner: number; x: number; y: number; health: number; dead?: boolean; ghost?: boolean }
export interface Alert { id: number; x: number; y: number; tick: number }

export class AlertLog {
  private readonly items: Alert[] = [];
  private readonly lastHit = new Map<number, number>();
  private cursor = -1;

  /** Logs each of `viewer`'s live objects that has less health in `cur` than in `prev`, at the place it is now. */
  note(prev: ReadonlyMap<number, AlertPose>, cur: ReadonlyMap<number, AlertPose>, viewer: number, tick: number): void {
    for (const [id, c] of cur) {
      if (c.owner !== viewer || c.dead === true || c.ghost === true) continue;
      const p = prev.get(id);
      if (p === undefined || !(p.health > c.health)) continue;
      const last = this.lastHit.get(id);
      if (last !== undefined && tick - last < ALERT_COOLDOWN_TICKS) continue;
      this.lastHit.set(id, tick);
      this.items.push({ id, x: c.x, y: c.y, tick });
      if (this.items.length > ALERT_KEEP) this.items.shift();
      this.cursor = -1;
    }
  }

  /** The next alert to look at: the newest, then older ones, then the newest again. Null while none is logged. */
  next(): Alert | null {
    const n = this.items.length;
    if (n === 0) return null;
    this.cursor = this.cursor < 0 ? n - 1 : (this.cursor - 1 + n) % n;
    return this.items[this.cursor] ?? null;
  }

  /** The logged alerts, oldest first. */
  list(): readonly Alert[] { return this.items; }
}
