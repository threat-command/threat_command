// Pausing the game for the report dialog: the sim stops while the dialog is open and resumes when it closes, unless it was paused already.
// The sim answers whether it was paused in the same message that pauses it (`report` with `pause`), so "was it paused" is the worker's own flag at that instant,
// not a guess from the HUD (the Escape menus pause through the bridge and the HUD's button does not know).
import type { LoggedCommandJson } from './model';

/** What the sim reports at the pause. */
export interface SimReportState {
  tick: number;
  /** `World.hash()` as 8 hex digits. */
  hash: string;
  /** Whether the sim was already paused before this request. */
  wasPaused: boolean;
  contentHash: string | null;
  commandLog: LoggedCommandJson[];
}

export interface PauseHost {
  /** Pauses the sim and returns its state at that tick; null where no sim is running (the door, a menu, the editor). Rejects, or never answers, when the sim is gone. */
  freeze(): Promise<SimReportState | null>;
  /** Sends the sim's ordinary resume. */
  resume(): void;
}

export type EndResult = 'resumed' | 'left-paused' | 'no-sim';

export class PauseGate {
  private state: { sim: SimReportState | null } | null = null;
  constructor(private readonly host: PauseHost, private readonly timeoutMs = 2000) {}

  get isOpen(): boolean { return this.state !== null; }

  /** Opens the gate and pauses. Returns the sim state, or null for no sim (or a sim that did not answer in time: the dialog still opens). */
  async begin(): Promise<SimReportState | null> {
    if (this.state !== null) throw new Error('report gate already open');
    const slot: { sim: SimReportState | null } = { sim: null };
    this.state = slot;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const frozen = this.host.freeze();
      // a sim that answers after the timeout still paused: if the gate has closed by then, give it its resume
      void frozen.then((sim) => { if (this.state !== slot && sim !== null && slot.sim === null && !sim.wasPaused) this.host.resume(); else if (this.state === slot) slot.sim = sim; }, () => undefined);
      slot.sim = await Promise.race([
        frozen,
        new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), this.timeoutMs); }),
      ]);
    } catch {
      slot.sim = null;
    } finally {
      clearTimeout(timer);
    }
    return slot.sim;
  }

  /** Closes the gate. Resumes only a sim that this gate paused; one that was paused before stays paused. */
  end(): EndResult {
    const s = this.state;
    this.state = null;
    if (s === null || s.sim === null) return 'no-sim';
    if (s.sim.wasPaused) return 'left-paused';
    this.host.resume();
    return 'resumed';
  }
}
