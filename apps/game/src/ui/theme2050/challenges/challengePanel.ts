// The challenge panel in a game (docs/plans/challenges.md sections 1 and 4, slice C): where the guided game's coach sits, in the coach's plate. A header band with the faction's
// emblem, "Challenge" and the name, and Hide; the goal in one sentence; one readout that is the hero (the counter the goal is judged by, or the time left to the next limit) with
// the medal it plays for beside it and the game clock under that; then the ladder, bronze to gold, each rung earned (struck), still in reach (outline) or lost (struck through),
// the one played for marked. End challenge sits quietly in the foot. Hide folds it all to a pill that keeps the medal in play and the number in view.
//
// When the run is final mid-match (survive, kill the HQ, hold), `result` turns the panel into the result card: the medal large, what the run did, the best kept, the final ladder,
// and Keep playing and End game (Restart and Challenges too, when the shell gives them). Keep playing folds it to the pill; the pill opens the card again.
//
// It is `ChallengeView` (types.ts) that the run talks to. `show` comes every frame: the panel is built once per view and only its words are written after that. Only changes worth
// hearing are spoken (a medal earned, the medal played for lost, the run failed), through one status line; the clock is not. The element carries `data-challenge`, `data-medal`
// (the medal earned, or `none`), `data-reachable`, `data-metric`, `data-state` (`live`, `final`, `failed`) and `data-view` (`card`, `pill`, `result`).
import { button, h } from '../dom';
import { emblem } from '../glyphs';
import { MEDALS, themeFaction } from './types';
import type { ChallengeBest, ChallengeDef, ChallengeVerdict, ChallengeView, Medal } from './types';
import {
  MEDAL_LABEL, MODDED_LINE, bestNote, clock, goalSentence, medalChip, medalMark, medalRank, metricLabel, metricText, resultLine, rungState, secondsLeft, targetLine, targetTier, tierWords,
} from './medalLook';
import type { ChallengeWords, RungState } from './medalLook';

export interface ChallengePanelActions {
  /** End challenge, in the panel's foot: stop judging; the game goes on as a plain skirmish. */
  onEndChallenge(): void;
  /** The result card's End game: leave this game. */
  onEnd(): void;
  /** The result card's Keep playing, after the panel has folded to its pill. */
  onKeepPlaying?(): void;
  /** The result card's Restart, shown only when given: the same challenge again from the start. */
  onRestart?(): void;
  /** The result card's Challenges, shown only when given: back to the list. */
  onChallenges?(): void;
  /** A challenge's words from its help card (content/help/u2050/challenges.md); each one missing falls back to the panel's own. */
  words?(def: ChallengeDef): ChallengeWords | null;
}

type View = 'card' | 'pill' | 'result';

/** The parts of the card and pill whose words change while a run is live. */
interface Live {
  big?: HTMLElement; label?: HTMLElement; target?: HTMLElement; clock?: HTMLElement;
  rungs?: Map<Medal, HTMLElement>;
  pillMark?: HTMLElement; pillState?: HTMLElement;
}

/** Sets an element's text only when it changed (the panel is written every frame). */
function put(el: HTMLElement | undefined, text: string): void { if (el !== undefined && el.textContent !== text) el.textContent = text; }

const STATE_WORDS: Readonly<Record<RungState, string>> = { reached: 'earned', open: 'in reach', lost: 'out of reach' };

export class ChallengePanel implements ChallengeView {
  /** The layer the panel goes in: the shell's root, in the coach's place. */
  readonly el = h('div', { class: 'ch-panel', id: 'sh-challenge' });
  /** One status line for what is worth hearing; the clock is never spoken. */
  private readonly status = h('span', { class: 'ch-sr', role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' });
  private def: ChallengeDef | null = null;
  private words: ChallengeWords = {};
  private verdict: ChallengeVerdict | null = null;
  private best: ChallengeBest | null = null;
  private view: View | null = null;
  private collapsed = false;
  /** The run has a result card (it stays reachable from the pill). */
  private hasResult = false;
  private live: Live = {};

  constructor(private readonly act: ChallengePanelActions) { this.el.hidden = true; }

  show(def: ChallengeDef, verdict: ChallengeVerdict): void {
    this.take(def);
    const before = this.verdict;
    this.verdict = verdict;
    this.mark(verdict);
    this.announce(before, verdict);
    this.el.hidden = false;
    if (this.view === 'result') return; // the card stays until Keep playing
    const want: View = this.collapsed ? 'pill' : 'card';
    if (this.view !== want) this.build(want);
    this.update(before);
  }

  collapse(): void {
    if (this.def === null || this.verdict === null) return;
    this.collapsed = true;
    this.build('pill');
    this.update(null);
  }

  result(def: ChallengeDef, verdict: ChallengeVerdict, best: ChallengeBest | null): void {
    this.take(def);
    const before = this.verdict;
    this.verdict = verdict;
    this.best = best;
    this.hasResult = true;
    this.collapsed = false;
    this.mark(verdict);
    this.announce(before, verdict);
    this.el.hidden = false;
    this.build('result');
  }

  hide(): void {
    this.el.hidden = true;
    this.el.replaceChildren();
    for (const k of ['challenge', 'medal', 'reachable', 'metric', 'state', 'view']) delete this.el.dataset[k];
    this.def = null;
    this.verdict = null;
    this.best = null;
    this.view = null;
    this.collapsed = false;
    this.hasResult = false;
    this.live = {};
    this.words = {};
    this.status.textContent = '';
  }

  /** A new challenge starts the panel afresh. */
  private take(def: ChallengeDef): void {
    if (this.def?.id === def.id) { this.def = def; return; }
    this.hide();
    this.def = def;
    this.words = this.act.words?.(def) ?? {};
  }

  private mark(v: ChallengeVerdict): void {
    const d = this.el.dataset;
    d['challenge'] = v.id;
    d['medal'] = v.earned ?? 'none';
    d['reachable'] = v.reachable ?? 'none';
    d['metric'] = String(v.metric);
    d['state'] = v.failed ? 'failed' : v.final ? 'final' : 'live';
  }

  /** Speaks a medal earned, the medal played for slipping out of reach, or a failed run, once each. */
  private announce(before: ChallengeVerdict | null, v: ChallengeVerdict): void {
    if (before === null) return;
    if (v.unranked === true) {
      if (before.unranked !== true) this.status.textContent = MODDED_LINE;
      return;
    }
    const said: string[] = [];
    if (medalRank(v.earned) > medalRank(before.earned) && v.earned !== null) said.push(`${MEDAL_LABEL[v.earned]} earned.`);
    if (v.failed && !before.failed) said.push('Challenge failed.');
    else if (medalRank(v.reachable) < medalRank(before.reachable) && before.reachable !== null && medalRank(before.reachable) > medalRank(v.earned)) said.push(`${MEDAL_LABEL[before.reachable]} is out of reach.`);
    if (said.length > 0) this.status.textContent = said.join(' ');
  }

  private expand(): void {
    this.collapsed = false;
    if (this.hasResult) { this.build('result'); return; }
    this.build('card');
    this.update(null);
  }

  private build(view: View): void {
    const def = this.def;
    const v = this.verdict;
    if (def === null || v === null) return;
    this.view = view;
    this.el.dataset['view'] = view;
    this.live = {};
    const body = view === 'pill' ? this.pill(def) : view === 'card' ? this.card(def) : this.resultCard(def, v);
    this.el.replaceChildren(body, this.status);
  }

  private head(def: ChallengeDef, kicker: string, hide: boolean): HTMLElement {
    return h('header', { class: 'ch-panel__head' },
      h('span', { class: 'ch-panel__emblem' }, emblem(themeFaction(def.faction), 18)),
      h('span', { class: 'ch-panel__titles' }, h('span', { class: 'ch-panel__kicker', text: kicker }), h('span', { class: 'ch-panel__name', text: def.name })),
      hide ? button({ label: 'Hide', kind: 'ghost', act: 'challenge-hide', title: 'Fold the challenge panel to a small tab that keeps the medal in play in view. Click the tab to open it again.', onClick: () => this.collapse() }) : null);
  }

  private ladder(def: ChallengeDef, final: boolean): HTMLOListElement {
    const rungs = new Map<Medal, HTMLElement>();
    const ol = h('ol', { class: `ch-ladder${final ? ' ch-ladder--final' : ''}`, 'aria-label': 'Medals' },
      ...MEDALS.map((m) => {
        const li = h('li', { class: 'ch-rung', 'data-tier': m },
          h('span', { class: 'ch-rung__mark' }),
          h('span', { class: 'ch-rung__text' }, h('span', { class: 'ch-rung__name', text: MEDAL_LABEL[m] }), h('span', { class: 'ch-rung__line', text: this.tierLine(def, m) })));
        rungs.set(m, li);
        return li;
      }));
    this.live.rungs = rungs;
    return ol;
  }

  private tierLine(def: ChallengeDef, m: Medal): string { return this.words.tiers?.[MEDALS.indexOf(m)] ?? tierWords(def, m, true); }

  /** Each rung's state, its mark redrawn only when the state moves; a rung just earned flashes once. */
  private paintRungs(def: ChallengeDef, v: ChallengeVerdict, before: ChallengeVerdict | null): void {
    const target = targetTier(v, def.goal.kind);
    for (const [m, li] of this.live.rungs ?? []) {
      const state = rungState(m, v);
      if (li.dataset['state'] !== state) {
        const was = li.dataset['state'];
        li.dataset['state'] = state;
        li.querySelector('.ch-rung__mark')?.replaceChildren(medalMark(m, state, 22));
        if (state === 'reached' && was !== undefined && before !== null) li.dataset['just'] = '1';
      }
      if (m === target) li.dataset['target'] = '1'; else delete li.dataset['target'];
      li.setAttribute('aria-label', `${MEDAL_LABEL[m]}, ${tierWords(def, m, false).toLowerCase()}: ${m === target ? 'played for now' : STATE_WORDS[state]}`);
    }
  }

  private card(def: ChallengeDef): HTMLElement {
    const big = h('span', { class: 'ch-read__big' });
    const label = h('span', { class: 'ch-read__label' });
    const target = h('span', { class: 'ch-read__target' });
    const clk = h('span', { class: 'ch-read__clock' });
    this.live = { big, label, target, clock: clk };
    const ladder = this.ladder(def, false);
    return h('div', { class: 'ch-panel__plate', 'data-faction': themeFaction(def.faction) },
      this.head(def, 'Challenge', true),
      h('div', { class: 'ch-panel__body' },
        h('p', { class: 'ch-panel__goal', text: this.words.goal ?? goalSentence(def) }),
        h('div', { class: 'ch-read' },
          h('div', { class: 'ch-read__fig' }, big, label),
          h('div', { class: 'ch-read__side' }, target, clk)),
        ladder),
      h('footer', { class: 'ch-panel__foot' },
        button({ label: 'End challenge', kind: 'ghost', act: 'challenge-end', title: 'Stop judging this challenge. The game goes on as a plain skirmish, and no medal is given for it.', onClick: () => this.act.onEndChallenge() })));
  }

  private pill(def: ChallengeDef): HTMLElement {
    const mark = h('span', { class: 'ch-pill__mark' });
    const state = h('span', { class: 'ch-pill__state' });
    this.live = { pillMark: mark, pillState: state };
    return h('button', { type: 'button', class: 'ch-pill', 'data-act': 'challenge-pill', 'data-faction': themeFaction(def.faction), title: this.hasResult ? 'Open the challenge result again' : 'Open the challenge panel again', onclick: () => this.expand() },
      mark, h('span', { class: 'ch-pill__name', text: def.name }), state, h('span', { class: 'ch-pill__open', text: 'Show' }));
  }

  /** Writes the live words: the readout, the ladder, or the pill. */
  private update(before: ChallengeVerdict | null): void {
    const def = this.def;
    const v = this.verdict;
    if (def === null || v === null) return;
    const target = targetTier(v, def.goal.kind);
    const g = def.goal;
    if (this.view === 'card') {
      const read = this.readout(def, v, target);
      put(this.live.big, read.big);
      put(this.live.label, read.label);
      put(this.live.target, read.target);
      put(this.live.clock, `Game time ${clock(v.seconds)}`);
      this.live.big?.setAttribute('data-tone', read.tone);
      this.paintRungs(def, v, before);
      return;
    }
    if (this.view === 'pill') {
      const shown: Medal | null = target ?? v.earned;
      const state: RungState | 'none' = target !== null ? 'open' : v.earned !== null ? 'reached' : 'lost';
      const key = `${shown ?? 'none'}:${state}`;
      const m = this.live.pillMark;
      if (m !== undefined && m.dataset['key'] !== key) { m.dataset['key'] = key; m.replaceChildren(medalMark(shown, state, 18)); }
      let words: string;
      if (v.unranked === true) words = 'No medal · mods on';
      else if (target === null) words = v.earned !== null ? `${MEDAL_LABEL[v.earned]} earned` : 'Failed';
      else if (g.kind === 'winMetric') words = `${metricText(g, v.metric)} ${pillNoun(def)} · ${MEDAL_LABEL[target]} in reach`;
      else words = `${clock(secondsLeft(def, target, v.seconds) ?? 0)} ${g.kind === 'survive' ? 'to' : 'left for'} ${MEDAL_LABEL[target].toLowerCase()}`;
      put(this.live.pillState, words);
      this.live.pillState?.setAttribute('data-tone', target === null ? (v.earned !== null ? (v.earned as string) : 'failed') : 'live');
    }
  }

  /** The hero readout: the counter for a win goal, the time left for a clock goal, the medal once nothing more can change. */
  private readout(def: ChallengeDef, v: ChallengeVerdict, target: Medal | null): { big: string; label: string; target: string; tone: string } {
    const g = def.goal;
    if (v.unranked === true) return { big: 'No medal', label: 'Mods on', target: MODDED_LINE, tone: 'failed' };
    if (v.failed && v.earned === null) return { big: 'Failed', label: 'No medal in reach', target: resultLine(def, v), tone: 'failed' };
    if (g.kind === 'winMetric') {
      const t = target !== null ? targetLine(def, target) : v.earned !== null ? `${MEDAL_LABEL[v.earned]} earned` : 'No medal in reach';
      return { big: metricText(g, v.metric), label: metricLabel(g) ?? '', target: t, tone: target ?? v.earned ?? 'failed' };
    }
    if (target === null) {
      return v.earned !== null ? { big: MEDAL_LABEL[v.earned], label: 'Earned', target: resultLine(def, v), tone: v.earned } : { big: 'Failed', label: 'No medal in reach', target: resultLine(def, v), tone: 'failed' };
    }
    const left = secondsLeft(def, target, v.seconds) ?? 0;
    return { big: clock(left), label: g.kind === 'survive' ? `To ${MEDAL_LABEL[target].toLowerCase()}` : `Left for ${MEDAL_LABEL[target].toLowerCase()}`, target: targetLine(def, target), tone: target };
  }

  private resultCard(def: ChallengeDef, v: ChallengeVerdict): HTMLElement {
    const earned = v.earned;
    const done = earned !== null;
    const best = this.best;
    const thisRun = best !== null && earned !== null && best.medal === earned && best.metric === v.metric;
    const bestLine = best === null
      ? (done ? h('p', { class: 'ch-result__best', text: 'Your first medal on this challenge.' }) : null)
      : h('p', { class: 'ch-result__best' }, h('span', { class: 'ch-result__bestlabel', text: 'Best' }), medalChip(best.medal), h('span', { class: 'ch-result__bestnote', text: `${bestNote(def, best.metric)}${thisRun ? ' · this run' : ''}` }));
    const ladder = this.ladder(def, true);
    this.paintRungs(def, v, null);
    const keep = button({ label: 'Keep playing', kind: done || this.act.onRestart === undefined ? 'primary' : 'default', act: 'challenge-keep', title: 'Close this card and play on. The result is kept; the tab at the top left opens it again.', onClick: () => this.keepPlaying() });
    const restart = this.act.onRestart === undefined ? null : button({ label: 'Restart', kind: done ? 'default' : 'primary', act: 'challenge-restart', title: `Play ${def.name} again from the start`, onClick: () => this.act.onRestart?.() });
    const list = this.act.onChallenges === undefined ? null : button({ label: 'Challenges', kind: 'ghost', act: 'challenge-list', title: 'Leave this game and choose another challenge', onClick: () => this.act.onChallenges?.() });
    const end = button({ label: 'End game', kind: 'ghost', act: 'challenge-endgame', title: done ? 'End this game now. Your medal is already saved.' : 'End this game now', onClick: () => this.act.onEnd() });
    return h('div', { class: 'ch-panel__plate ch-result', 'data-faction': themeFaction(def.faction), 'data-medal': earned ?? 'none' },
      this.head(def, done ? 'Challenge complete' : v.unranked === true ? 'Challenge over' : 'Challenge failed', false),
      h('div', { class: 'ch-result__hero' },
        h('span', { class: 'ch-result__mark' }, medalMark(earned, done ? 'reached' : 'lost', 64)),
        h('div', { class: 'ch-result__words' },
          h('span', { class: 'ch-result__medal', text: done ? MEDAL_LABEL[earned] : 'No medal' }),
          h('p', { class: 'ch-result__line', text: resultLine(def, v) }))),
      bestLine,
      ladder,
      // the run's next step in one row, the strong one at its end as the theme's dialogs have it (Keep playing after a medal, Restart after a failure), the ways out under it as
      // quiet links
      h('footer', { class: 'ch-result__actions' },
        h('div', { class: 'ch-result__main' }, ...(done ? [restart, keep] : [keep, restart])),
        h('div', { class: 'ch-result__quiet' }, list, end)));
  }

  private keepPlaying(): void {
    this.collapsed = true;
    this.build('pill');
    this.update(null);
    this.act.onKeepPlaying?.();
  }
}

/** The counter's noun in the pill ("lost", "taken", "brown-out"). */
function pillNoun(def: ChallengeDef): string {
  const g = def.goal;
  if (g.kind !== 'winMetric') return '';
  return g.metric === 'machinesTaken' ? 'taken' : g.metric === 'brownoutSeconds' ? 'brown-out' : 'lost';
}
