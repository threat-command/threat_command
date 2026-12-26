// Owner: render. Adaptive quality (docs/client/context-loss.md, "Adaptive quality"). The second context-loss report was plain play: heavy frames (mean 22 fps, min 2.1) and then one
// "context lost" with no restore. A browser that sees the GPU stall for long enough resets it, and a GPU already short of memory or time is the one that stalls, so the game gives
// frame time back before the browser takes the context: when frames stay slow it draws fewer pixels first (the render scale, the cheapest cut and the one nobody notices at a
// glance), then drops the shadow map, then thins the particles; when frames have run at the display's rate for long enough it walks back up, one step at a time, with a growing
// wait after each step that did not hold so it never oscillates.
//
// Pure logic: the governor is fed the time of each drawn frame and tells the `QualityActions` what to set. Nothing here touches Babylon.

import type { PostRung } from '@threat-command/client/look/postLook';

/** One rung of the ladder: what the game draws at this level. Level 0 is full quality. */
export interface QualityLevel {
  name: string;
  /** The 3D view's size against the screen's own pixel density, per side (2: supersampled, twice the screen's pixels each way, capped by the render target limits). */
  renderScale: number;
  /** Multisampled anti-aliasing of the 3D view's target, samples per pixel (1: none). */
  samples: number;
  shadows: boolean;
  /** Share of the detail preset's particle budget. */
  particles: number;
  /** What this rung keeps of the 2050 post-processing stack (look/postLook.ts): bloom (its small render targets) down to the last rung but one, grain and terrain AO on the top three, and the contact shading (a second depth pass over what is standing) on every rung that still draws shadows. The grade, vignette and filmic curve are ALU in the shroud pass and stay on every rung. */
  post: PostRung;
  /** Whether the map's `fine` ground decals (oil stains, worn ground, cables) are drawn; absent means yes. Only the lowest rung drops them. */
  fineDecals?: boolean;
  /** The share of the ground-cover budget (grass, flowers, weeds, pebbles; map/groundCover.ts) drawn; absent means all of it, 0 none. */
  groundCover?: number;
}

/**
 * The top two rungs are the 2050 look review's anti-aliasing (solar.io, 2026-10-24): 2x supersampling (his pick), then the screen's own density with 4x MSAA
 * ("not bad"), so a GPU that cannot hold the first loses edge quality before resolution.
 * Render scale first (down to about the pixel count of a plain 1x screen on a 2x one), then shadows, then particles, as the brief orders. The scale steps are small: dropping from the
 * screen's pixel density to 0.85 of it is hard to see; 0.7 is the floor (solar.io, 2026-11-13: raised from 0.55, whose picture was too soft; the shadows and particles rungs follow at 0.7), below which the picture is soft enough to hurt more than the frame rate helps.
 */
// The 2050 atmosphere (look/atmosphere.ts) has no rung of its own, on purpose (solar.io 2026-12-05, atmosphere track): its fog is a handful of ALU per pixel in the shroud pass that runs on every
// rung anyway (no extra texture, target or draw), the sky is one 16-segment dome with no texture, and the sun and ground colours are free. Cutting any of them would change the picture
// without giving back frame time, and the ladder only trades looks for time.
export const QUALITY_LADDER: readonly QualityLevel[] = [
  { name: 'supersampled 2x', renderScale: 2, samples: 1, shadows: true, particles: 1, post: { bloom: true, grain: true, ao: true, contact: true } },
  { name: 'full + MSAA 4x', renderScale: 1, samples: 4, shadows: true, particles: 1, post: { bloom: true, grain: true, ao: true, contact: true } },
  { name: 'full', renderScale: 1, samples: 1, shadows: true, particles: 1, post: { bloom: true, grain: true, ao: true, contact: true } },
  { name: 'scale 85%', renderScale: 0.85, samples: 1, shadows: true, particles: 1, post: { bloom: true, grain: false, ao: false, contact: true }, groundCover: 0.8 },
  { name: 'scale 70%', renderScale: 0.7, samples: 1, shadows: true, particles: 1, post: { bloom: true, grain: false, ao: false, contact: true }, groundCover: 0.6 },
  { name: 'no shadows', renderScale: 0.7, samples: 1, shadows: false, particles: 1, post: { bloom: true, grain: false, ao: false, contact: false }, groundCover: 0.45 },
  { name: 'half particles', renderScale: 0.7, samples: 1, shadows: false, particles: 0.5, post: { bloom: true, grain: false, ao: false, contact: false }, groundCover: 0.3 },
  { name: 'few particles', renderScale: 0.7, samples: 1, shadows: false, particles: 0.2, post: { bloom: false, grain: false, ao: false, contact: false }, fineDecals: false, groundCover: 0 },
];

/**
 * The ladder of a page. At a pixel ratio of 2 or more there is no multisampled rung: both of the games with a recorded first loss lost the context on it, at 11.8 million pixels, and the long
 * clean games were on other rungs (docs/client/context-loss.md, solar.io 2026-10-31). `pin` (`?quality=<rung name>`, the soak run) holds the page on one rung of the whole ladder.
 */
export function ladderFor(pixelRatio: number, pin: string | null = null): readonly QualityLevel[] {
  const pinned = pin === null ? undefined : QUALITY_LADDER.find((l) => l.name === pin);
  if (pinned !== undefined) return [pinned];
  return pixelRatio >= 2 ? QUALITY_LADDER.filter((l) => l.samples === 1) : QUALITY_LADDER;
}

export interface QualityActions {
  setRenderScale(scale: number): void;
  setSamples(samples: number): void;
  setShadows(on: boolean): void;
  /** What the new rung keeps of the post-processing stack; called when any of the three changed. */
  setPost(post: PostRung): void;
  setParticleShare(share: number): void;
  /** The lowest rung drops the map's `fine` ground decals; optional, a host with no decal layer leaves it out. */
  setFineDecals?(on: boolean): void;
  setGroundCover?(share: number): void;
  /**
   * The governor has just taken a lower rung (slow frames, a run of stalls, the memory budget, the rung after a context loss), once per step: the app tells the player, since a cut
   * with no word read as a bug ("meadow flowers vanished", solar.io 2026-12-11). Not called for a step up, for switching the governor off (that puts full quality back) or for `resume`.
   */
  steppedDown?(to: QualityLevel): void;
}

/**
 * The line the HUD shows when the governor steps down. `optionsSwitch`: whether this game's Options screen has the "Adaptive quality" switch (the 2050 theme does; the Zero Hour .wnd
 * menu and the HTML fallback do not), so the line only points at a switch the player can find.
 */
export function qualityDownNotice(optionsSwitch: boolean): string {
  return optionsSwitch ? 'Graphics lowered to keep the game smooth. You can turn off Adaptive quality in Options.' : 'Graphics lowered to keep the game smooth.';
}

/** How long the step-down line stays up, ms. */
export const QUALITY_NOTICE_MS = 5000;

export interface QualityOptions {
  /** A frame this much slower than the budget on average over `windowMs` steps down. */
  slowMs?: number;
  /** Frames at the display's own rate: a mean at or under this passes a step-up trial outright (see `trialMs`). */
  fastMs?: number;
  /**
   * The bar that allows a step up to a rung at the screen's own resolution or below: a mean frame time at or under this for the whole calm wait. Looser than `fastMs` on purpose (a late game on
   * a CPU-bound machine runs at 17 to 23 ms on every rung and never sat under 18 ms, so the picture never came back); the step is a trial, and `trialMs` and `upCost` take it back if it cost
   * frames. A step up to a rung above the screen's resolution (`renderScale` over 1) or multisampled keeps the `fastMs` bar: those are the rungs the context-loss notes name.
   */
  climbMs?: number;
  /** After a step up and its settle time, the mean frame time over this long judges the step. */
  trialMs?: number;
  /** A trial is kept when its mean is at or under `fastMs`, or when it is at or under `climbMs` AND no more than this share above the calm period's mean; otherwise the step is taken back (the wait for the next try doubles). */
  upCost?: number;
  /**
   * The slow bar on a rung the governor climbed back to, that is, a rung better than the deepest one it has been on: the sustained-slow step down (a mean over `windowMs`) uses this instead of
   * `slowMs`. A climb is judged in a quiet moment, and a battle can later make the higher rung cost frames; main never climbs there, so it never had that case. It must sit at or above
   * `climbMs * (1 + upCost)` (28.75 ms) so that a trial that was kept cannot trip it by itself. On the deepest rung and below, and on a governor that never stepped down, the bar is `slowMs`
   * (the smaller of the two if `slowMs` is set under this).
   */
  guardMs?: number;
  /**
   * How many times the governor may step down off a rung it climbed back to (a rung better than the deepest one it has been on) in one match before it stops climbing to that rung
   * for a while (`barMs`): a trial taken back, a guard or memory step down each count; a step down for repeated stalls does not (a burst of stalls is a texture arrival, not the rung's cost, and counting it left a match on
   * `no shadows` after one burst: the 2026-11-03 report's case). Without it a battle that eases and returns made the climb, the cost and the "Graphics lowered" line repeat
   * (2 to 3 times in 10 minutes in the heavy-battle measurement). `noteLoad` clears the counts and the bars; a context loss, `resume` and switching the governor off and on do not.
   */
  upTries?: number;
  /**
   * How long a rung that has failed `upTries` times is not climbed to: `barMs` after the `upTries`th failure, doubling with each further one (5 minutes, 10, 20 with the default). The count is not reset by the wait,
   * only by `noteLoad`. A bar for the rest of the match left a battle that eased after an early fall on the soft rung for the remaining half hour of calm play, because the climb to `full` passes through it.
   * `Infinity` bars the rung for the match (the first form of this rule), so the choice is reversed with one value.
   */
  barMs?: number;
  windowMs?: number;
  calmMs?: number;
  /** After a step, frames are not judged for this long (the new level has to show its effect). */
  settleMs?: number;
  /** A frame this long counts as a stall. Two stalls within `stallRepeatMs` step down at once, whatever the average (the run of stalls
   * that ends in a GPU reset). One stall alone does not: a model, texture or shader arriving mid-game stalls one frame, and stepping down for
   * it left the game at 70% resolution for the first 40 s of every match (the 2050 look review, 2026-10-24). */
  stallMs?: number;
  stallRepeatMs?: number;
  /** Frames are not judged for this long after the first one: the match's first frames compile shaders and upload every model. */
  startGraceMs?: number;
  ladder?: readonly QualityLevel[];
  /** The GPU memory estimate right now, asked only when a step up is about to happen (it walks every texture). Without it memory does not limit stepping up. */
  memory?: () => QualityMemory | null;
  /**
   * A step up is refused when the memory estimate AFTER it would pass this, MB. 1900 (solar.io, 2026-11-13, with the floor raised to 70%): his three large matches of 2026-11-13 ran 782 s and more
   * at 1202, 1404 and 1543 MB with no context loss, and he reports estimates up to about 1.8 GB; the 70% floor adds about 60 MB of render targets over 55%, so 1.8 GB becomes about 1.87 GB and fits.
   * The old 1100 was set under the smallest loss estimate then known (1193 MB, 20261023-220650), before the texture slimming (docs/client/context-loss.md); it made the governor sit at the floor on every big match.
   * It also steps DOWN when the estimate is over it (solar.io, 2026-11-08), whatever the frame time: a render-size rung is dropped, then the next after `memoryRetryMs` and the settle time, until it fits
   * or the picture is at the screen's own resolution with one sample (`full`); it never takes the resolution itself (solar.io, 2026-12-12, "Keep full resolution"). The same limit applies to a step up:
   * one to `full` or below is not judged against the budget, only one to `supersampled 2x` or `full + MSAA 4x` is.
   */
  memoryBudgetMb?: number;
  /** A jump in the memory estimate of at least this many MB between two samples is a texture burst (a new unit type's textures all arrive at once): frames are not judged for `burstHoldMs`. */
  burstMb?: number;
  burstHoldMs?: number;
  /** Frames are not judged for this long after a context recovery (the rebuild leaves every texture and effect to re-upload and recompile). */
  recoveryHoldMs?: number;
  /** How long a step up refused for memory waits before it asks again. */
  memoryRetryMs?: number;
}

/** What `QualityOptions.memory` answers: the whole estimate, and the part of it that grows with the render size (render targets, the canvas's own buffers). */
export interface QualityMemory { totalMb: number; sizeBoundMb: number }

export interface QualitySnapshot {
  enabled: boolean;
  level: number;
  name: string;
  steps: { down: number; up: number };
  /** Mean frame time over the current window, ms. */
  meanMs: number;
  /** How long the game waits calm before it tries one step up, ms (it grows when a step up did not hold). */
  upWaitMs: number;
  /** The clock time (the `now` the frames were fed with) of the last step either way, null before the first. A step reallocates the render targets, which a context loss report asks about. */
  lastStepAt: number | null;
  /** The slowest frame of the current window, ms. */
  worstMs: number;
  /** The best rung this session may use after context losses (0: no loss yet). */
  floor: number;
  /** Steps up refused because the memory estimate after them would pass the budget. */
  memoryBlocked: number;
  /** Steps down taken because the memory estimate was over the budget. */
  memoryDowns: number;
  /** Steps up taken back because their trial showed they cost frames (also counted in `steps.down`). */
  trialsTakenBack: number;
  /** Rungs the governor is not climbing to at the last frame fed because it stepped down off them `upTries` times and their wait (`barMs`) has not passed. */
  rungsBarred: number;
}

export class AdaptiveQuality {
  private readonly o: Required<Omit<QualityOptions, 'memory'>> & { memory: (() => QualityMemory | null) | null };
  /** The best (lowest) rung the session may use. A context loss raises it past the rung in use at the loss and above the top rung, and nothing lowers it again. */
  private floor = 0;
  private holdUntil = -Infinity;
  private lastMemMb: number | null = null;
  private memoryBlocked = 0;
  private memoryDowns = 0;
  private lastMemCheckAt = -Infinity;
  private lvl = 0;
  /** The deepest (highest-numbered) rung the governor has been on, by any path (slow frames, stalls, memory, the floor after a loss, `resume`). */
  private deepest = 0;
  private on: boolean;
  private frames: { t: number; ms: number }[] = [];
  private lastStep = -Infinity;
  private calmSince: number | null = null;
  private upWait: number;
  private lastUpAt = -Infinity;
  private lastDownAt = -Infinity;
  private heldAt = -Infinity;
  private lastStallAt = -Infinity;
  private firstFrameAt: number | null = null;
  private readonly count = { down: 0, up: 0 };
  /** The calm period's running sum and count of frame times (the baseline a step up is judged against). */
  private calmSum = 0;
  private calmN = 0;
  /** The step up being judged: the calm mean before it, and the sum and count of frames since `startAt` (null until the first frame after the settle time). */
  private trial: { baseline: number; startAt: number | null; sum: number; n: number } | null = null;
  private trialsTakenBack = 0;
  /** Per rung: the times the governor stepped down off it while it was a climbed-back rung, this match (cleared by `noteLoad`). */
  private readonly downsFromClimb: number[] = [];
  /** Per rung: the time before which it is not climbed to (set by the `upTries`th failure and each after it; cleared by `noteLoad`). */
  private readonly barredUntil: number[] = [];
  /** The time of the last frame fed (the snapshot has no clock of its own). */
  private lastFrameAt = -Infinity;

  constructor(private readonly actions: QualityActions, enabled: boolean, opts: QualityOptions = {}) {
    this.o = { slowMs: 33.4, fastMs: 18, climbMs: 25, trialMs: 4000, upCost: 0.15, guardMs: 29, upTries: 2, barMs: 300000, windowMs: 2000, calmMs: 20000, settleMs: 1500, stallMs: 250, stallRepeatMs: 4000, startGraceMs: 8000, ladder: QUALITY_LADDER, memoryBudgetMb: 1900, burstMb: 80, burstHoldMs: 6000, recoveryHoldMs: 8000, memoryRetryMs: 5000, ...opts, memory: opts.memory ?? null };
    this.on = enabled;
    this.upWait = this.o.calmMs;
  }

  get level(): number { return this.lvl; }
  get enabled(): boolean { return this.on; }
  get current(): QualityLevel { return this.o.ladder[this.lvl] as QualityLevel; }

  /** Switching it off puts everything back at full quality. */
  setEnabled(on: boolean, now: number): void {
    if (on === this.on) return;
    this.on = on;
    this.frames = [];
    this.endCalm();
    this.trial = null;
    if (!on) this.apply(0, now);
  }

  /**
   * The WebGL context was lost. The rung in use is the one the GPU could not hold, so the session's best rung becomes the one below it, and never the top (2x supersampling) again; the
   * step is taken with the first frame after the recovery (the context is gone now). A second loss before that frame (lost, restored, lost) does not push it further: the lower rung has
   * not been tried yet.
   */
  noteLoss(): void {
    if (!this.on) return;
    if (this.lvl >= this.floor) this.floor = Math.min(this.o.ladder.length - 1, Math.max(1, this.lvl + 1));
  }

  /**
   * A page that reloads to recover starts where the last one ended, not at the top: the rung it was drawing at (or the best rung it may take, whichever is lower) and the floor. Names that
   * are not on this page's ladder are ignored (the pixel ratio changed). Call before the first frame; the caller applies `current` to the scene.
   */
  resume(rung: string, floor: string): void {
    if (!this.on) return;
    // 'scale 55%' was a rung until 2026-11-13; a session that carried its name lands on the new floor.
    const idx = (name: string): number => this.o.ladder.findIndex((l) => l.name === (name === 'scale 55%' ? 'scale 70%' : name));
    const f = idx(floor);
    const r = idx(rung);
    if (f >= 0) this.floor = f;
    if (r >= 0 || f >= 0) this.lvl = Math.max(r, f, 0);
    this.deepest = Math.max(this.deepest, this.lvl);
  }

  /** The names `resume` takes, for the next page. */
  carry(): { rung: string; floor: string } {
    return { rung: this.current.name, floor: (this.o.ladder[this.floor] as QualityLevel).name };
  }

  /** Frames are not judged until `now + ms` (after a recovery, a texture burst). */
  hold(now: number, ms: number): void {
    this.holdUntil = Math.max(this.holdUntil, now + ms);
    this.frames = [];
    this.endCalm();
    this.restartTrial(); // the held frames are not in the trial: it measures again after the hold
  }

  /**
   * A game starts or a save loads in this page (the page's first frame was long ago, so the start grace would not apply): the loading hitches of the first `startGraceMs` are not judged.
   * Only the grace and the frames gathered so far restart; the rung, the floor, the back-off and any step-up trial stay.
   */
  noteLoad(now: number): void {
    this.firstFrameAt = now;
    this.frames = [];
    this.endCalm();
    this.restartTrial();
    this.downsFromClimb.length = 0; // a new match tries every rung again
    this.barredUntil.length = 0;
  }

  private endCalm(): void { this.calmSince = null; this.calmSum = 0; this.calmN = 0; }

  private restartTrial(): void { if (this.trial !== null) this.trial = { baseline: this.trial.baseline, startAt: null, sum: 0, n: 0 }; }

  /** The context was recovered at `now`: the rebuild re-uploads and recompiles everything, so the first seconds say nothing about the rung. */
  noteRecovered(now: number): void { this.hold(now, this.o.recoveryHoldMs); }

  /** One sample of the memory estimate, MB: a jump of `burstMb` since the last sample is a texture burst, which holds the governor for `burstHoldMs` (its one long frame is not load). */
  noteMemory(mb: number, now: number): void {
    if (this.lastMemMb !== null && mb - this.lastMemMb >= this.o.burstMb) this.hold(now, this.o.burstHoldMs);
    this.lastMemMb = mb;
  }

  /** One drawn frame: `ms` since the last one, at time `now` (both in ms). Frames after a pause (a hidden page, a recovery) must not be fed: the caller drops anything over a second. */
  frame(ms: number, now: number): void {
    if (!this.on) return;
    this.lastFrameAt = now;
    if (this.lvl < this.floor) { this.apply(this.floor, now); this.count.down++; return; } // after a loss: the lower rung is taken before anything else is judged
    if (now < this.holdUntil) return;
    this.firstFrameAt ??= now;
    if (now - this.firstFrameAt < this.o.startGraceMs) return;
    if (now - this.lastStep < this.o.settleMs) return; // the new level has to show its effect: frames of the settling time are not judged
    this.frames.push({ t: now, ms });
    const cut = now - this.o.windowMs;
    while (this.frames.length > 0 && (this.frames[0] as { t: number }).t < cut) this.frames.shift();
    const last = this.o.ladder.length - 1;
    if (ms >= this.o.stallMs) {
      const repeat = now - this.lastStallAt <= this.o.stallRepeatMs;
      this.lastStallAt = now;
      if (repeat && this.lvl < last) { this.step(+1, now, false, true); return; }
      this.frames.pop();   // a lone stall is a hitch, not load: it does not count toward the average either
      return;
    }
    if (this.stepDownForMemory(now)) return;
    if (this.trial !== null && this.judgeTrial(ms, now)) return;
    // a step up that has held for a calm time brings the wait back toward its base, one halving per calm time held; without this the wait only ever grew (a few steps that did not hold left it
    // at its ceiling, 160 s a rung, for the rest of the match)
    if (this.upWait > this.o.calmMs && this.lastUpAt > this.lastDownAt && now - Math.max(this.lastUpAt, this.heldAt) >= this.o.calmMs) {
      this.upWait = Math.max(this.o.calmMs, this.upWait / 2);
      this.heldAt = now;
    }
    if (this.frames.length < 10) return;
    const mean = this.mean();
    const slowBar = this.lvl < this.deepest ? Math.min(this.o.guardMs, this.o.slowMs) : this.o.slowMs; // a rung the climb brought back is held to the tighter guard bar
    if (mean > slowBar && this.lvl < last && now - (this.frames[0] as { t: number }).t > this.o.windowMs * 0.6) { this.step(+1, now); return; }
    // headroom: frames under the climb bar, steadily. The step up is a trial (`judgeTrial`), so the bar can be looser than the display's own rate, but not for a rung above the screen's resolution
    if (this.lvl > 0 && mean <= this.climbBar() && !this.climbBarred(this.lvl - 1, now)) {
      this.calmSince ??= now;
      this.calmSum += ms;
      this.calmN++;
      if (now - this.calmSince >= this.upWait) {
        if (this.stepUpAllowed()) this.step(-1, now);
        else this.calmSince = now - this.upWait + this.o.memoryRetryMs; // ask again in a few seconds, not every frame (the estimate walks every texture)
      }
    } else this.endCalm();
  }

  /** `rung` has been stepped down off `upTries` times this match while it was a climbed-back rung and its wait has not passed at `now`: no calm is gathered for it (so it asks nothing of the memory estimate and counts no refusal). */
  private climbBarred(rung: number, now: number): boolean { return now < (this.barredUntil[rung] ?? -Infinity); }

  /** The mean the calm wait must hold for a step up: `climbMs` for a target at the screen's own resolution or below, `fastMs` for one above it (`renderScale` over 1) or multisampled. */
  private climbBar(): number {
    const next = this.o.ladder[this.lvl - 1] as QualityLevel;
    return next.renderScale > 1 || next.samples > 1 ? this.o.fastMs : this.o.climbMs;
  }

  /**
   * One frame of a step up's trial (after its settle time; stalls never get here). When `trialMs` has passed the step is kept when the mean is at or under `fastMs`, or at or under `climbMs`
   * and no more than `upCost` above the calm period's mean; otherwise the rung above costs frames, the step is taken back and the wait for the next try doubles. A trial is never kept above
   * `climbMs`, so a run of steps each a little dearer cannot walk the game far past the bar that allowed the first. True when it stepped.
   */
  private judgeTrial(ms: number, now: number): boolean {
    const t = this.trial as NonNullable<typeof this.trial>;
    t.startAt ??= now;
    t.sum += ms;
    t.n++;
    if (now - t.startAt < this.o.trialMs) return false;
    this.trial = null;
    const mean = t.sum / t.n;
    if (mean <= this.o.fastMs || (mean <= this.o.climbMs && mean <= t.baseline * (1 + this.o.upCost))) return false;
    this.trialsTakenBack++;
    this.step(+1, now, true);
    return true;
  }

  /**
   * Over the memory budget: take the next rung down, whatever the frame time, if it does not grow the render size (scale squared times samples; a shadow or particle rung frees none of the part that
   * grows with the pixels, so stepping through them would cost looks and not fix the estimate). The budget takes away supersampling and MSAA and stops at the screen's own resolution (solar.io,
   * 2026-12-12, "Keep full resolution"): from a rung already at scale 1 or below with one sample it never steps down, because a late game's textures alone pass the budget and the walk to 70% freed
   * about 5% of the estimate for a visibly softer picture. Asked every `memoryRetryMs`, never every frame (the estimate walks every texture); the settle time after a step lets the new size show
   * in the next estimate. The step-up refusal below uses the same budget, so the governor does not climb back past it.
   */
  private stepDownForMemory(now: number): boolean {
    if (this.o.memory === null || this.lvl >= this.o.ladder.length - 1) return false;
    if (this.current.renderScale <= 1 && this.current.samples <= 1) return false; // the screen's own resolution, no multisampling: memory takes nothing more (solar.io, 2026-12-12)
    if (now - this.lastMemCheckAt < this.o.memoryRetryMs) return false;
    this.lastMemCheckAt = now;
    const m = this.o.memory();
    if (m === null || m.totalMb <= this.o.memoryBudgetMb || m.sizeBoundMb <= 0) return false; // nothing that grows with the pixels: a smaller size would not help
    const cur = this.current, next = this.o.ladder[this.lvl + 1] as QualityLevel;
    if (next.renderScale === cur.renderScale && next.samples === cur.samples) return false; // a shadow or particle rung frees none of the size-bound memory
    if (((next.renderScale / cur.renderScale) ** 2) * (next.samples / cur.samples) > 1) return false; // equal is allowed: 2x supersampled to 4x MSAA is the same pixel count, and the rung after it is the cut
    this.memoryDowns++;
    this.step(+1, now);
    return true;
  }

  /**
   * Whether the rung above may be taken: not past the best rung after a loss, and not if the memory estimate after it would pass the budget. The budget only judges a target above the screen's
   * own resolution or multisampled (`supersampled 2x`, `full + MSAA 4x`); a step up to `full` or any rung below it is never refused for memory (solar.io, 2026-12-12, "Keep full resolution").
   */
  private stepUpAllowed(): boolean {
    if (this.lvl - 1 < this.floor) return false;
    if (this.o.memory === null) return true;
    const m = this.o.memory();
    if (m === null) return true;
    const cur = this.current, next = this.o.ladder[this.lvl - 1] as QualityLevel;
    // the render targets and the canvas grow with the pixels drawn (scale squared) and, for the multisampled rung, with the samples
    const growth = Math.max(1, ((next.renderScale / cur.renderScale) ** 2) * (next.samples / cur.samples));
    // A rung that does not grow the render size (shadows, particles) adds nothing to the estimate, so the whole estimate being over the budget (textures that no rung changes)
    // is no reason to refuse it: refusing it left the game on the bottom rung at 60 fps for the rest of the match (solar.io's reports of 2026-11-03 and 2026-11-10). The budget is about growth.
    if (growth <= 1) return true;
    // Nor is a step up to the screen's own resolution or below with one sample (70% -> 85% -> full): it grows the size-bound part by at most 270 MB at full, and the budget does not take
    // resolution away any more (solar.io, 2026-12-12), so refusing it left a late game at 70% for good (27 refusals in 30 minutes, aeryn soak).
    if (next.renderScale <= 1 && next.samples <= 1) return true;
    const after = m.totalMb + m.sizeBoundMb * (growth - 1);
    if (after <= this.o.memoryBudgetMb) return true;
    this.memoryBlocked++;
    return false;
  }

  private mean(): number {
    return this.frames.reduce((a, f) => a + f.ms, 0) / Math.max(1, this.frames.length);
  }

  /** `takenBack`: the step down undoes a step up whose trial showed a cost; it always doubles the wait, and the player is not told (the picture goes back to what they had). `stalls`: a step down for repeated stalls, which does not count toward `upTries`. */
  private step(dir: 1 | -1, now: number, takenBack = false, stalls = false): void {
    let trial: typeof this.trial = null;
    if (dir === -1) {
      // a step up that is followed soon by a step down did not hold: the wait for the next try doubles (to a ceiling); one that held brings it back
      this.lastUpAt = now;
      trial = { baseline: this.calmSum / Math.max(1, this.calmN), startAt: null, sum: 0, n: 0 };
    } else {
      this.lastDownAt = now;
      if (takenBack || now - this.lastUpAt < this.o.calmMs) this.upWait = Math.min(this.o.calmMs * 8, this.upWait * 2);
    }
    if (dir === 1 && !stalls && this.lvl < this.deepest) { // read before `apply` moves the level
      const n = (this.downsFromClimb[this.lvl] ?? 0) + 1;
      this.downsFromClimb[this.lvl] = n;
      if (n >= this.o.upTries) this.barredUntil[this.lvl] = now + this.o.barMs * 2 ** (n - this.o.upTries); // the wait doubles with each failure after the `upTries`th
    }
    this.apply(this.lvl + dir, now, takenBack);
    this.trial = trial;
    this.count[dir === 1 ? 'down' : 'up']++;
  }

  private apply(level: number, now: number, quiet = false): void {
    const l = this.o.ladder[Math.max(0, Math.min(this.o.ladder.length - 1, level))] as QualityLevel;
    const prev = this.current;
    const from = this.lvl;
    this.lvl = Math.max(0, Math.min(this.o.ladder.length - 1, level));
    this.deepest = Math.max(this.deepest, this.lvl);
    this.lastStep = now;
    this.frames = [];
    this.endCalm();
    this.trial = null;
    if (l.renderScale !== prev.renderScale) this.actions.setRenderScale(l.renderScale);
    if (l.samples !== prev.samples) this.actions.setSamples(l.samples);
    if (l.shadows !== prev.shadows) this.actions.setShadows(l.shadows);
    if (l.particles !== prev.particles) this.actions.setParticleShare(l.particles);
    if (l.post.bloom !== prev.post.bloom || l.post.grain !== prev.post.grain || l.post.ao !== prev.post.ao || l.post.contact !== prev.post.contact) this.actions.setPost(l.post);
    if ((l.fineDecals ?? true) !== (prev.fineDecals ?? true)) this.actions.setFineDecals?.(l.fineDecals ?? true);
    if ((l.groundCover ?? 1) !== (prev.groundCover ?? 1)) this.actions.setGroundCover?.(l.groundCover ?? 1);
    if (this.lvl > from && !quiet) this.actions.steppedDown?.(l);
  }

  snapshot(): QualitySnapshot {
    return { enabled: this.on, level: this.lvl, name: this.current.name, steps: { ...this.count }, meanMs: Math.round(this.mean() * 10) / 10, upWaitMs: this.upWait, lastStepAt: Number.isFinite(this.lastStep) ? this.lastStep : null, worstMs: Math.round(this.frames.reduce((a, f) => Math.max(a, f.ms), 0) * 10) / 10, floor: this.floor, memoryBlocked: this.memoryBlocked, memoryDowns: this.memoryDowns, trialsTakenBack: this.trialsTakenBack, rungsBarred: this.o.ladder.reduce((n, _, i) => n + (this.climbBarred(i, this.lastFrameAt) ? 1 : 0), 0) };
  }
}
