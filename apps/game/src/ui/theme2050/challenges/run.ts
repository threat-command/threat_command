// A challenge's driver (docs/plans/challenges.md sections 3 and 4), shaped like the guided first game's `FirstGameGuide`: each frame it reads the game as facts, judges the goal,
// latches and saves the medal, and paints the panel (behind `ChallengeView`) or, for a goal that can end mid-match, its result card. It issues no command; it only reads. The shell
// owns its life (it starts it with the game and ends it with the game).
import { TICKS_PER_SECOND } from '@threat-command/sim';
import type { SimEvent } from '@threat-command/sim';
import type { Outcome } from '@threat-command/client/ui/endStats';
import type { PoseLike } from '../firstGame/facts';
import { ChallengeTracker } from './facts';
import type { ChallengeFacts, ChallengeInput, TemplateSets } from './facts';
import { ChallengeJudge } from './judge';
import type { ChallengeBest, ChallengeDef, ChallengeVerdict, ChallengeView, Medal } from './types';

export interface ChallengeRunDeps {
  view: ChallengeView;
  /** The latest snapshot's objects (`app.client.store`). */
  snapshot(): { cur: ReadonlyMap<number, PoseLike>; prev?: ReadonlyMap<number, PoseLike> };
  /** The templates the counters are read against (`templateSetsOf` of the rules). */
  templates: TemplateSets;
  /** The objective structures on the compiled map: a hold needs all of them. */
  objectivesTotal: number;
  /** The value of `data-challenge` on the page; null removes it. */
  mark(value: string | null): void;
  /** The stored best of this challenge, or null. */
  best(): ChallengeBest | null;
  /** True when a mod changes the game being played. Absent: never. */
  modded?(): boolean;
  /** Saves a medal the run has just earned (the shell merges it into the store); returns the stored best after the merge. */
  save(verdict: ChallengeVerdict, tick: number): ChallengeBest | null;
}

/** The local player's index in a game. */
const LOCAL = 1;

/** What the tracker is asked for: the real `ChallengeTracker`, or a stand-in in a test. */
export interface FactsSource { facts(input: ChallengeInput): ChallengeFacts }
/** What judges the facts: the real `ChallengeJudge` (its medal latched), or a stand-in in a test. */
export interface VerdictSource { update(facts: ChallengeFacts): ChallengeVerdict }

/** The marker's value for a verdict: the medal once earned, `failed` once the run cannot earn one, else `run:<id>`. */
function markOf(def: ChallengeDef, v: ChallengeVerdict): string {
  if (v.earned !== null) return `medal:${v.earned}`;
  return v.failed ? 'failed' : `run:${def.id}`;
}

export class ChallengeRun {
  private events: SimEvent[] = [];
  private live = true;
  private tick = 0;
  private verdict: ChallengeVerdict | null = null;
  private bestNow: ChallengeBest | null;
  /** The medal last saved, so a medal is saved when it is earned and again only when it goes up. */
  private saved: Medal | null = null;
  /** A mod changed the game at some point in this run: no medal from then on, even if the change is undone. */
  private unranked = false;
  /** The panel shows the goal; a goal final before the match ends shows its result card once (`result`), and `keepPlaying` returns to the panel. */
  private card: 'pending' | 'panel' | 'result' = 'pending';
  /** What the panel last showed, so it is painted only when that changes. */
  private shownKey = '';

  /** A hold goal's length in ticks (0 for any other goal). */
  private readonly holdTicks: number;

  constructor(readonly def: ChallengeDef, private readonly deps: ChallengeRunDeps, private readonly tracker: FactsSource = new ChallengeTracker(), private readonly judger: VerdictSource = new ChallengeJudge(def)) {
    this.bestNow = deps.best();
    this.holdTicks = def.goal.kind === 'hold' ? def.goal.holdSeconds * TICKS_PER_SECOND : 0;
    deps.mark(`run:${def.id}`);
  }

  /** The run is judging: the game is up and the player has not ended it. */
  get running(): boolean { return this.live; }

  /** The latest verdict (how the run stands, or how it ended); null before the first frame. */
  get result(): ChallengeVerdict | null { return this.verdict; }

  /** The stored best of this challenge after this run's medal, or null. */
  get best(): ChallengeBest | null { return this.bestNow; }

  /** A game event (the shell forwards the App's event tap). Kept until the next frame reads it. */
  event(e: SimEvent): void { if (this.live) this.events.push(e); }

  /** Per frame, while the game is up. `outcome` is set once the game is over (the shell then calls `finish`). */
  frame(f: { outcome: Outcome | null; tick: number }): void {
    if (!this.live) return;
    this.tick = f.tick;
    this.judgeNow(f.outcome);
    if (f.outcome === null && this.verdict !== null) this.paint(this.verdict);
  }

  /** The panel's Keep playing: a goal whose result card was shown goes back to the panel, and the run goes on. */
  keepPlaying(): void {
    if (!this.live || this.verdict === null) return;
    this.card = 'panel';
    this.shownKey = keyOf(this.verdict);
    this.deps.view.show(this.def, this.verdict);
  }

  /** The game is over: judged once more on its outcome, the medal saved, and the run stops. The marker stays (the score screen is up). */
  finish(outcome: Outcome): void {
    if (!this.live) return;
    this.judgeNow(outcome);
    this.live = false;
    this.deps.view.hide();
  }

  /** The panel's End challenge: judging stops, the game goes on as a plain skirmish, and the marker says so. */
  endChallenge(): void {
    if (!this.live) return;
    this.live = false;
    this.deps.view.hide();
    this.deps.mark('ended');
  }

  /** The game was left (quit to the menu, a new game): everything the run put on screen goes, with no marker left. */
  dispose(): void {
    if (this.live) { this.live = false; this.deps.view.hide(); }
    this.deps.mark(null);
  }

  private judgeNow(outcome: Outcome | null): void {
    const snap = this.deps.snapshot();
    const events = this.events;
    this.events = [];
    const facts = this.tracker.facts({
      cur: snap.cur, ...(snap.prev === undefined ? {} : { prev: snap.prev }), events, outcome, tick: this.tick, local: LOCAL, ...this.deps.templates,
      objectivesTotal: this.deps.objectivesTotal, ...(this.holdTicks > 0 ? { holdTicks: this.holdTicks } : {}),
    });
    const judged = this.judger.update(facts);
    this.unranked ||= this.deps.modded?.() === true;
    const v: ChallengeVerdict = this.unranked ? { ...judged, earned: null, reachable: null, unranked: true } : judged;
    this.verdict = v;
    if (v.earned !== null && v.earned !== this.saved) {
      this.saved = v.earned;
      this.bestNow = this.deps.save(v, this.tick) ?? this.bestNow;
    }
    this.deps.mark(markOf(this.def, v));
  }

  private paint(v: ChallengeVerdict): void {
    if (this.card === 'result') return;
    if (this.card === 'pending' && v.final) {
      this.card = 'result';
      this.deps.view.result(this.def, v, this.bestNow);
      return;
    }
    const key = keyOf(v);
    if (key === this.shownKey) return;
    this.shownKey = key;
    this.card = 'panel';
    this.deps.view.show(this.def, v);
  }
}

/** What the panel shows, as one key: it is repainted when this changes (the game clock by the second). */
function keyOf(v: ChallengeVerdict): string {
  return [v.earned, v.failed, v.final, v.reachable, v.metric, Math.floor(v.seconds)].join('|');
}
