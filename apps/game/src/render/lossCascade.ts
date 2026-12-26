// Owner: render. Tells a cascade of WebGL context losses from a single one (docs/client/context-loss.md, "A cascade: save, reload, resume"). One loss recovers in place; a context
// the browser keeps taking away (solar.io's report 20261102-184215: four losses in 20 s, each about 2.5 s after the restore, two minutes without a picture) does not, and the page's
// fastest way back is to save the game and reload. Pure: the times come from the caller.

export interface LossCascadeOptions {
  /** Losses inside `windowMs` that make a cascade (default 3). */
  losses?: number;
  /** The look-back window (default 60 s: a rebuild between two losses can take most of 30 s on a loaded GPU, measured 56 s in the dev server). */
  windowMs?: number;
  /** The losses must span at least this long (default 4 s), so a flurry of events from one desktop switch, all inside a second or two, is not a cascade. */
  minSpanMs?: number;
}

export interface CascadeInfo {
  losses: number;
  spanMs: number;
}

export class LossCascade {
  private readonly times: number[] = [];
  private readonly need: number;
  private readonly windowMs: number;
  private readonly minSpanMs: number;

  constructor(o: LossCascadeOptions = {}) {
    this.need = o.losses ?? 3;
    this.windowMs = o.windowMs ?? 60_000;
    this.minSpanMs = o.minSpanMs ?? 4_000;
  }

  /** A loss at `at` (ms). Returns the cascade when this loss completes one, then starts counting again from nothing. */
  note(at: number): CascadeInfo | null {
    this.times.push(at);
    while (this.times.length > 0 && at - (this.times[0] as number) > this.windowMs) this.times.shift();
    if (this.times.length < this.need) return null;
    const spanMs = at - (this.times[0] as number);
    if (spanMs < this.minSpanMs) return null;
    const info = { losses: this.times.length, spanMs };
    this.times.length = 0;
    return info;
  }
}
