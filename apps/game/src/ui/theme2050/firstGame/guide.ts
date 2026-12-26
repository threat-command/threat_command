// The guided first game's driver (docs/plans/first-game.md section 3): each frame it reads the game as facts, moves the run on, and shows the active step: the panel (behind `CoachView`),
// the control-bar buttons and map rings it marks, the Cash readout, and the `data-first-game` marker. It issues no command; it only reads. The shell owns its life (starts it with the
// game, ends it with the game).
import type { SimEvent } from '@threat-command/sim';
import { FactsTracker } from './facts';
import type { PoseLike } from './facts';
import { FIRST_GAME_STEPS, FirstGameRun, coachMarks } from './model';
import type { CoachRing, Pt } from './model';

/** What the panel is told to show: the step, how many steps are done (`index`), and the card (null: no text, only the header). */
export interface CoachStepView { id: string; index: number; total: number; card: string | null; selectFirst: string | null }

/** The coach's panel, behind a small interface so its look can be replaced without touching the guide. */
export interface CoachView {
  show(step: CoachStepView): void;
  /** Folds the panel to its "Step n of 9" pill. */
  collapse(): void;
  hide(): void;
}

export interface GuideDeps {
  view: CoachView;
  /** The control bar: the command ids to mark. */
  bar: { coach: ReadonlySet<string> };
  /** The rings to draw on the map (the App's `setCoachMarks`). */
  marks(rings: readonly CoachRing[]): void;
  /** The Cash readout is marked. */
  cash(on: boolean): void;
  /** The value of `data-first-game` on the page: `step:<id>`, `done`, `lost`, `ended`; null removes it. */
  mark(value: string | null): void;
  /** The latest snapshots' objects. */
  snapshot(): { cur: ReadonlyMap<number, PoseLike>; prev?: ReadonlyMap<number, PoseLike> };
  enemyStart: Pt | null;
  supplyTemplates: ReadonlySet<string>;
  /** Templates that keep a player in the game; the enemy ring follows the nearest of them left. */
  victoryTemplates: ReadonlySet<string>;
}

/** The local player's index in a game. */
const LOCAL = 1;

export class FirstGameGuide {
  private readonly run = new FirstGameRun();
  private readonly tracker = new FactsTracker();
  private events: SimEvent[] = [];
  private welcomed = false;
  private live = true;
  private ended: 'done' | 'lost' | 'ended' | null = null;
  private shownKey = '';

  constructor(private readonly deps: GuideDeps) {}

  /** The guide is on: it has not finished, ended or lost. */
  get running(): boolean { return this.live; }

  /** How the guide ended, or null while it runs (or when the game was left): `done` on a win, `lost` on a defeat, `ended` when the player turned it off. */
  get result(): 'done' | 'lost' | 'ended' | null { return this.ended; }

  /** The player pressed Start on the welcome card. */
  start(): void { this.welcomed = true; }

  /** A game event (the shell forwards the App's event tap). Kept until the next frame reads it. */
  event(e: SimEvent): void { if (this.live) this.events.push(e); }

  /** Per frame, while the game is up. */
  frame(f: { selected: ReadonlySet<number>; outcome: 'victory' | 'defeat' | null }): void {
    if (!this.live) return;
    const events = this.events;
    this.events = [];
    const snap = this.deps.snapshot();
    const facts = this.tracker.facts({ cur: snap.cur, ...(snap.prev === undefined ? {} : { prev: snap.prev }), selected: f.selected, outcome: f.outcome, events, welcomed: this.welcomed, local: LOCAL, enemyStart: this.deps.enemyStart, supplyTemplates: this.deps.supplyTemplates, victoryTemplates: this.deps.victoryTemplates });
    const state = this.run.update(facts);
    if (state.finished) { this.stop('done', { id: 'done', index: FIRST_GAME_STEPS.length, total: FIRST_GAME_STEPS.length, card: null, selectFirst: null }); return; }
    if (f.outcome === 'defeat') { this.finish('defeat'); return; }
    const step = state.active;
    if (step === null) return;
    const m = coachMarks(step, facts);
    const view: CoachStepView = { id: step.id, index: state.index, total: FIRST_GAME_STEPS.length, card: step.card, selectFirst: m.selectFirst };
    // the panel and the marks are painted when the step or what it asks changes, not every frame; the rings follow their objects, so they are given every frame
    const key = `${view.id}|${view.selectFirst}`;
    if (key !== this.shownKey) {
      this.shownKey = key;
      this.deps.view.show(view);
      this.deps.mark(`step:${step.id}`);
      this.deps.bar.coach = new Set(m.commands);
      this.deps.cash(m.cash);
    }
    this.deps.marks(m.rings);
  }

  /** The game is over: a victory is `done`, a defeat is `lost`. A guide that already ended says nothing more. */
  finish(outcome: 'victory' | 'defeat'): void {
    if (!this.live) return;
    this.stop(outcome === 'victory' ? 'done' : 'lost', outcome === 'victory' ? { id: 'done', index: FIRST_GAME_STEPS.length, total: FIRST_GAME_STEPS.length, card: null, selectFirst: null } : null);
  }

  /** The panel's End guidance: the coach is off and the game goes on as a plain skirmish. */
  endGuidance(): void { if (this.live) this.stop('ended', null); }

  /** The game was left (quit to the menu, a new game): everything the guide put on screen goes, with no marker left. */
  dispose(): void {
    if (this.live) this.stop(null, null);
    this.deps.mark(null);
  }

  private stop(mark: 'done' | 'lost' | 'ended' | null, last: CoachStepView | null): void {
    this.live = false;
    this.ended = mark;
    if (last !== null) this.deps.view.show(last);
    this.deps.view.hide();
    this.deps.bar.coach = new Set();
    this.deps.cash(false);
    this.deps.marks([]);
    if (mark !== null) this.deps.mark(mark);
  }
}
