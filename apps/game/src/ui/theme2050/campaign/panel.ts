// A mission's panel in the game (docs/plans/campaign.md section 4), in the coach's place and plate, built the way the challenge panel is. A header band with the player's
// emblem, "Mission 1.1" and the name, and Hide. Under it the comms line: the newest `missionSay` (the speaker's plate, the name and the line) for about 8 game seconds, then it
// folds away; the earlier lines stay one click away in the foot. Then the objectives: primary first, optional ones marked, each with its state mark, and the hint of the ones to do
// now. A change flashes once ("New objective", "Objective complete"). Under the objectives, each shown timer counts down (its label and m:ss, the last minute in the warning
// colour) until it runs out, when it leaves (docs/plans/campaign-act1.md section 5). Hide folds it all to a pill that keeps the objective to do now in view, the first timer's
// clock beside it (and the comms line while it is fresh).
//
// When the mission ends, `result` turns it into the result card: Mission complete or failed, "Act 1 complete" when the win closes its act ("Campaign complete" with the words of
// `campaign.complete` in its place when the win is the campaign's last, docs/plans/campaign-act4.md section 3, E3), the debrief, the side played and the allies (a mission that
// has them), the difficulty and the time, the objectives with their marks, the last word said, and Restart mission, Campaign, Keep watching and End game.
//
// It is `MissionPanelView` that the run talks to, so this class can be replaced without touching the run. The element carries `data-mission` (the id), `data-objectives`
// (`id:state,…`, every objective), `data-timers` (`id:secondsLeft,…`, each timer shown; absent with none), `data-view` (`card`, `pill`, `result`) and `data-result` (`won`,
// `lost`) once ended.
import type { HelpRun } from '@threat-command/client/ui/helpModel';
import { button, h } from '../dom';
import { emblem } from '../glyphs';
import { runsEl } from '../helpView';
import { joinList } from '../factions';
import type { FactionKey } from '../factions';
import type { Speaker } from './content';
import { timersMarker } from './model';
import type { MissionResult, ShownState, TimerRow } from './model';
import '../challenges/challenges.css';
import './campaign.css';

/** One objective as the panel shows it. */
export interface PanelObjective { id: string; kind: 'primary' | 'optional'; state: ShownState; title: string; hint: readonly HelpRun[] }

/** One comms line: who said it, what, and when (the game tick). */
export interface CommsLine { key: string; tick: number; clock: string; speaker: Speaker; text: string }

/** What the panel shows of a mission while it plays. */
export interface MissionPanelState {
  id: string;
  /** "1.1". */
  number: string;
  /** "Landfall". */
  name: string;
  faction: FactionKey | null;
  objectives: readonly PanelObjective[];
  /** A primary objective is still to be given, so an empty to-do list is a wait, not the end. */
  more?: boolean;
  /** `data-objectives`: every objective as `id:state`. */
  marker: string;
  /** Every line said so far, newest first. */
  comms: readonly CommsLine[];
  /** The newest line while it is fresh (about 8 seconds), else null: the head shows it. */
  fresh: CommsLine | null;
  /** A change to flash ("New objective"), while it is fresh, else null. */
  flash: { text: string; tone: 'new' | 'done' | 'failed'; key: string } | null;
  /** The shown timers still running, in the mission's order (absent or empty: no countdown). */
  timers?: readonly TimerRow[];
}

/** The result card's words. */
export interface MissionResultState extends MissionPanelState {
  result: MissionResult;
  /** "Mission complete" / "Mission failed". */
  kicker: string;
  /** The debrief's title ("The landing holds"). */
  title: string;
  text: string;
  difficulty: string;
  time: string;
  /** The act this win completes (the mission closes its act), else null or absent. */
  actComplete?: { act: number; name: string | null } | null;
  /** The campaign this win completes (its last mission): the words of `campaign.complete`, which take the act's place on the card. Null or absent for every other win. */
  campaignComplete?: { kicker: string; title: string; text: string } | null;
  /** The side you played, for a mission that let you pick one ("Kiln"); absent otherwise. */
  side?: string | null;
  /** The computer players that fought on your side ("Argent", "Fray"); absent or empty in a mission without allies. */
  allies?: readonly string[];
}

/** The panel, behind a small interface as the coach's is (`CoachView`). */
export interface MissionPanelView {
  show(s: MissionPanelState): void;
  result(s: MissionResultState): void;
  hide(): void;
}

export interface MissionPanelActions {
  /** Restart mission: the same mission and difficulty from the start. */
  onRestart(): void;
  /** Campaign: out of this game to the campaign screen. */
  onCampaign(): void;
  /** End game: out of this game to the main menu. */
  onEnd(): void;
  /** A hint's Field Manual link. */
  onManual(topic: string): void;
}

type View = 'card' | 'pill' | 'result';

const MARK_WORDS: Readonly<Record<ShownState, string>> = { active: 'To do', complete: 'Done', failed: 'Failed' };

/** A timer turns to the warning colour for its last minute. */
export const TIMER_LOW_SECONDS = 60;

/** Whole seconds as m:ss (h:mm:ss past the hour). */
export function countdown(seconds: number): string {
  const t = Math.max(0, Math.floor(seconds));
  const hh = Math.floor(t / 3600);
  const mm = Math.floor((t % 3600) / 60);
  const ss = String(t % 60).padStart(2, '0');
  return hh > 0 ? `${hh}:${String(mm).padStart(2, '0')}:${ss}` : `${mm}:${ss}`;
}

/** What a screen reader hears for a timer: "Relief arrives: 7 minutes 42 seconds left". */
export function timerSpoken(t: Pick<TimerRow, 'label' | 'seconds'>): string {
  const m = Math.floor(t.seconds / 60);
  const s = t.seconds % 60;
  const parts = [m > 0 ? `${m} ${m === 1 ? 'minute' : 'minutes'}` : null, s > 0 || m === 0 ? `${s} ${s === 1 ? 'second' : 'seconds'}` : null].filter((x) => x !== null);
  return `${t.label}: ${parts.join(' ')} left`;
}

/** The speaker's placeholder portrait: their initials on a plate in their side's colour. Hidden from a screen reader (their name is written beside it). */
export function portrait(s: Pick<Speaker, 'initials' | 'faction'>, size: 'sm' | 'md' | 'lg'): HTMLElement {
  return h('span', { class: `cp-face cp-face--${size}`, 'data-faction': s.faction ?? undefined, 'aria-hidden': 'true' }, h('span', { class: 'cp-face__initials', text: s.initials }));
}

/** An objective's mark: a hollow square to do, a struck square done, a crossed one failed (the word is in the row's name, so the mark is hidden from a screen reader). */
function stateMark(state: ShownState): HTMLElement {
  return h('span', { class: 'cp-obj__mark', 'data-state': state, 'aria-hidden': 'true' });
}

export class MissionPanel implements MissionPanelView {
  readonly el = h('div', { class: 'ch-panel cp-panel', id: 'sh-mission' });
  /** One status line: new lines said, and objectives given, done or failed. */
  private readonly status = h('span', { class: 'ch-sr', role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' });
  private state: MissionPanelState | null = null;
  private ended: MissionResultState | null = null;
  private view: View | null = null;
  private collapsed = false;
  private logOpen = false;
  /** What the panel last painted, so a frame that changes nothing writes nothing. */
  private painted = '';
  private spoken = new Set<string>();
  /** The comms line and the flash last drawn: only a new one plays its entrance (the panel is drawn again on every change). */
  private drawnFresh = '';
  private drawnFlash = '';
  /** The clocks on screen, by timer id: a frame that only moves a clock rewrites its text, so the panel's buttons keep their hover and focus. */
  private readonly clocks = new Map<string, { row: HTMLElement; clock: HTMLElement }>();

  constructor(private readonly act: MissionPanelActions) { this.el.hidden = true; }

  show(s: MissionPanelState): void {
    if (this.state?.id !== s.id) this.reset();
    this.state = s;
    this.mark(s);
    this.speak(s);
    this.el.hidden = false;
    if (this.view === 'result') return;
    this.paint(this.collapsed ? 'pill' : 'card');
  }

  result(s: MissionResultState): void {
    if (this.state?.id !== s.id) this.reset();
    this.state = s;
    this.ended = s;
    this.collapsed = false;
    this.mark(s);
    this.el.dataset['result'] = s.result;
    this.status.textContent = `${s.kicker}. ${s.title}.`;
    this.el.hidden = false;
    this.paint('result');
  }

  hide(): void { this.reset(); this.el.hidden = true; }

  private reset(): void {
    this.el.replaceChildren();
    for (const k of ['mission', 'objectives', 'timers', 'view', 'result']) delete this.el.dataset[k];
    this.clocks.clear();
    this.state = null;
    this.ended = null;
    this.view = null;
    this.collapsed = false;
    this.logOpen = false;
    this.painted = '';
    this.drawnFresh = '';
    this.drawnFlash = '';
    this.spoken.clear();
    this.status.textContent = '';
  }

  private mark(s: MissionPanelState): void {
    this.el.dataset['mission'] = s.id;
    this.el.dataset['objectives'] = s.marker;
    const timers = this.ended === null ? timersMarker(s.timers ?? []) : '';
    if (timers === '') delete this.el.dataset['timers']; else this.el.dataset['timers'] = timers;
  }

  /** Says a fresh line or a flash once each. */
  private speak(s: MissionPanelState): void {
    const said: string[] = [];
    if (s.flash !== null && !this.spoken.has(s.flash.key)) { this.spoken.add(s.flash.key); said.push(`${s.flash.text}.`); }
    if (s.fresh !== null && !this.spoken.has(s.fresh.key)) { this.spoken.add(s.fresh.key); said.push(`${s.fresh.speaker.name}: ${s.fresh.text}`); }
    if (said.length > 0) this.status.textContent = said.join(' ');
  }

  private paint(view: View): void {
    const s = this.state;
    if (s === null) return;
    // the timers' ids are in the key, their seconds are not: a clock that only ticks is rewritten where it stands
    const timerIds = (s.timers ?? []).map((t) => t.id).join(',');
    // a counted objective's progress is in its title ("Trains wrecked: 3 of 4") and in nothing else, so the titles are in the key too
    const titles = s.objectives.map((o) => o.title).join();
    const key = view === 'result' ? `result:${this.ended?.result}|${s.marker}|${s.comms.length}|${this.ended?.actComplete?.act ?? ''}|${this.ended?.campaignComplete?.title ?? ''}` :`${view}|${this.logOpen}|${s.marker}|${s.fresh?.key ?? ''}|${s.flash?.key ?? ''}|${s.comms.length}|${timerIds}|${titles}`;
    if (key === this.painted && this.view === view) { this.tickClocks(s.timers ?? []); return; }
    this.painted = key;
    this.clocks.clear();
    // the plate slides in when the view changes, not each time its words do
    const entering = this.view !== view;
    this.view = view;
    this.el.dataset['view'] = view;
    const body = view === 'pill' ? this.pill(s) : view === 'card' ? this.card(s) : this.resultCard(this.ended as MissionResultState);
    if (entering) body.dataset['enter'] = '1';
    this.el.replaceChildren(body, this.status);
  }

  /** Rewrites each clock on screen in place: its time, its spoken words and whether it is in its last minute. */
  private tickClocks(timers: readonly TimerRow[]): void {
    for (const t of timers) {
      const c = this.clocks.get(t.id);
      if (c === undefined) continue;
      c.clock.textContent = countdown(t.seconds);
      if (c.row.getAttribute('role') === 'timer') c.row.setAttribute('aria-label', timerSpoken(t));
      if (t.seconds <= TIMER_LOW_SECONDS) c.row.dataset['low'] = '1'; else delete c.row.dataset['low'];
    }
  }

  /** A clock, kept so the next tick can rewrite it; `row` carries the last-minute mark. */
  private clockEl(t: TimerRow, row: HTMLElement, cls: string): HTMLElement {
    const clock = h('span', { class: cls, text: countdown(t.seconds) });
    this.clocks.set(t.id, { row, clock });
    if (t.seconds <= TIMER_LOW_SECONDS) row.dataset['low'] = '1';
    return clock;
  }

  /** The countdowns under the objectives: a clock mark, the label and m:ss, one row each. `role="timer"` is read on demand, never announced as it ticks. */
  private timersEl(timers: readonly TimerRow[]): HTMLElement | null {
    if (timers.length === 0) return null;
    return h('div', { class: 'cp-timers' }, ...timers.map((t) => {
      const row = h('div', { class: 'cp-timer', role: 'timer', 'data-timer': t.id, 'aria-label': timerSpoken(t) });
      row.append(h('span', { class: 'cp-timer__mark', 'aria-hidden': 'true' }), h('span', { class: 'cp-timer__label', 'aria-hidden': 'true', text: t.label }), this.clockEl(t, row, 'cp-timer__clock'));
      return row;
    }));
  }

  private collapse(): void { this.collapsed = true; this.paint('pill'); }

  private expand(): void { this.collapsed = false; this.paint(this.ended !== null ? 'result' : 'card'); }

  private head(s: MissionPanelState, kicker: string, hide: boolean): HTMLElement {
    return h('header', { class: 'ch-panel__head cp-head' },
      s.faction === null ? null : h('span', { class: 'ch-panel__emblem' }, emblem(s.faction, 18)),
      h('span', { class: 'ch-panel__titles' }, h('span', { class: 'ch-panel__kicker', text: kicker }), h('span', { class: 'ch-panel__name', text: s.name })),
      hide ? button({ label: 'Hide', kind: 'ghost', act: 'mission-hide', title: 'Fold the objectives to a small tab that keeps the one to do now in view. Click the tab to open them again.', onClick: () => this.collapse() }) : null);
  }

  private commsEl(line: CommsLine, cls: string): HTMLElement {
    return h('div', { class: cls, 'data-speaker': line.speaker.id, 'data-faction': line.speaker.faction ?? undefined },
      portrait(line.speaker, cls === 'cp-comms' ? 'md' : 'sm'),
      h('div', { class: 'cp-comms__words' },
        h('span', { class: 'cp-comms__who' }, h('span', { class: 'cp-comms__name', text: line.speaker.name }), h('span', { class: 'cp-comms__clock', text: line.clock })),
        h('p', { class: 'cp-comms__line', text: line.text })));
  }

  private objectives(rows: readonly PanelObjective[], final: boolean): HTMLElement {
    return h('ol', { class: `cp-objs${final ? ' cp-objs--final' : ''}`, 'aria-label': 'Objectives' },
      // the row is read as it is written (title, Optional, state, then the hint); an objective to do says so to a screen reader only, as its mark says it to the eye
      ...rows.map((o) => h('li', { class: 'cp-obj', 'data-objective': o.id, 'data-kind': o.kind, 'data-state': o.state },
        stateMark(o.state),
        h('span', { class: 'cp-obj__title', text: o.title }),
        // the tag and the state share the row's last cell, so every state word lines up on the right edge
        h('span', { class: 'cp-obj__end' },
          o.kind === 'optional' ? h('span', { class: 'sh-tag cp-obj__tag', text: 'Optional' }) : null,
          o.state === 'active' ? h('span', { class: 'ch-sr', text: MARK_WORDS.active }) : h('span', { class: 'cp-obj__state', text: MARK_WORDS[o.state] })),
        // the hint of an objective to do now, so the player always has the next step; a finished one keeps its title only
        !final && o.state === 'active' && o.hint.length > 0 ? h('p', { class: 'cp-obj__hint' }, ...runsEl(o.hint, { onLink: (t) => this.act.onManual(t) })) : null)));
  }

  private card(s: MissionPanelState): HTMLElement {
    const comms = s.fresh === null ? null : this.commsEl(s.fresh, 'cp-comms');
    if (comms !== null && s.fresh !== null && s.fresh.key !== this.drawnFresh) { this.drawnFresh = s.fresh.key; comms.dataset['enter'] = '1'; }
    const flash = s.flash === null ? null : h('p', { class: 'cp-flash', 'data-tone': s.flash.tone }, h('span', { class: 'cp-flash__mark', 'aria-hidden': 'true' }), s.flash.text);
    if (flash !== null && s.flash !== null && s.flash.key !== this.drawnFlash) { this.drawnFlash = s.flash.key; flash.dataset['enter'] = '1'; }
    const older = s.comms.filter((l) => l.key !== s.fresh?.key);
    const log = older.length === 0 ? null : button({
      label: this.logOpen ? 'Hide comms log' : `Comms log (${older.length})`, kind: 'ghost', act: 'mission-log', attrs: { 'aria-expanded': String(this.logOpen) },
      title: this.logOpen ? 'Fold the earlier comms lines away' : 'Show the earlier comms lines, newest first',
      onClick: () => { this.logOpen = !this.logOpen; this.painted = ''; this.paint('card'); },
    });
    return h('div', { class: 'ch-panel__plate cp-plate', 'data-faction': s.faction ?? undefined },
      this.head(s, `Mission ${s.number}`, true),
      comms,
      flash,
      h('div', { class: 'cp-body' }, this.objectives(s.objectives, false)),
      this.timersEl(s.timers ?? []),
      this.logOpen && older.length > 0 ? h('div', { class: 'cp-log', role: 'list', 'aria-label': 'Earlier comms lines' }, ...older.slice(0, 6).map((l) => this.commsEl(l, 'cp-log__line'))) : null,
      log === null ? null : h('footer', { class: 'ch-panel__foot cp-foot' }, log));
  }

  private pill(s: MissionPanelState): HTMLElement {
    const now = s.objectives.find((o) => o.state === 'active' && o.kind === 'primary') ?? s.objectives.find((o) => o.state === 'active');
    const words = s.fresh !== null ? `${s.fresh.speaker.name}: ${s.fresh.text}` : now?.title ?? (s.more === true ? 'Stand by for orders' : 'All objectives done');
    // the first timer stays in view while the panel is folded: a deadline is the one thing a player must not lose
    const timer = this.ended === null ? s.timers?.[0] : undefined;
    const pill = h('button', { type: 'button', class: 'ch-pill cp-pill', 'data-act': 'mission-pill', 'data-faction': s.faction ?? undefined, 'data-fresh': s.fresh === null ? undefined : '1', title: this.ended !== null ? 'Open the mission result again' : 'Open the mission objectives again', onclick: () => this.expand() },
      s.fresh !== null ? portrait(s.fresh.speaker, 'sm') : h('span', { class: 'cp-pill__lamp', 'aria-hidden': 'true' }),
      h('span', { class: 'ch-pill__name', text: s.number }),
      h('span', { class: 'ch-pill__state', text: this.ended !== null ? this.ended.kicker : words }));
    if (timer !== undefined) pill.append(this.clockEl(timer, pill, 'cp-pill__clock'));
    pill.append(h('span', { class: 'ch-pill__open', text: 'Show' }));
    return pill;
  }

  private resultCard(r: MissionResultState): HTMLElement {
    const won = r.result === 'won';
    // the campaign's close is the bigger news: it takes the act's place
    const done = won ? r.campaignComplete ?? null : null;
    const act = won && done === null ? r.actComplete ?? null : null;
    const campaignTitle = done !== null ? 'Leave this game for the campaign screen, where the campaign now shows complete. Your result is saved.'
      : act !== null ? `Leave this game for the campaign screen, where Act ${act.act} now shows complete. Your result is saved.`
        : won ? 'Leave this game for the campaign screen. Your result is saved.' : 'Leave this game for the campaign screen';
    const restart = button({ label: 'Restart mission', kind: won ? 'default' : 'primary', act: 'mission-restart', title: `Play mission ${r.number}, ${r.name}, again from the start on ${r.difficulty}`, onClick: () => this.act.onRestart() });
    const campaign = button({ label: 'Campaign', kind: won ? 'primary' : 'default', act: 'mission-campaign', title: campaignTitle, onClick: () => this.act.onCampaign() });
    const keep = button({ label: 'Keep watching', kind: 'ghost', act: 'mission-keep', title: 'Close this card and look over the battlefield. The tab at the top left opens it again.', onClick: () => this.collapse() });
    const end = button({ label: 'End game', kind: 'ghost', act: 'mission-endgame', title: won ? 'Leave this game for the main menu. Your result is saved.' : 'Leave this game for the main menu', onClick: () => this.act.onEnd() });
    const last = r.comms[0];
    const allies = r.allies ?? [];
    return h('div', {
      class: 'ch-panel__plate cp-result', 'data-faction': r.faction ?? undefined, 'data-result': r.result, 'data-act-complete': act === null ? undefined : String(act.act),
      'data-campaign-complete': done === null ? undefined : '1',
    },
      this.head(r, r.kicker, false),
      // the act's close sits above the mission's own debrief: the bigger news first
      act === null ? null : h('div', { class: 'cp-result__act' },
        h('span', { class: 'cp-result__actmark', 'aria-hidden': 'true' }),
        h('span', { class: 'cp-result__actwords' },
          h('span', { class: 'cp-result__actkicker', text: `Act ${act.act} complete` }),
          act.name === null ? null : h('span', { class: 'cp-result__actname', text: act.name }))),
      // and the campaign's close above that: its kicker, its title and its line
      done === null ? null : h('div', { class: 'cp-result__act cp-result__campaign' },
        h('span', { class: 'cp-result__actmark', 'aria-hidden': 'true' }),
        h('span', { class: 'cp-result__campaignwords' },
          h('span', { class: 'cp-result__actkicker', text: done.kicker }),
          h('span', { class: 'cp-result__campaigntitle', text: done.title }),
          done.text === '' ? null : h('span', { class: 'cp-result__campaigntext', text: done.text }))),
      h('div', { class: 'cp-result__hero' },
        h('span', { class: 'cp-result__title', text: r.title }),
        h('p', { class: 'cp-result__text', text: r.text }),
        h('dl', { class: 'cp-result__facts' },
          r.side === undefined || r.side === null ? null : h('div', { 'data-fact': 'side' }, h('dt', { text: 'Side' }), h('dd', { text: r.side })),
          allies.length === 0 ? null : h('div', { 'data-fact': 'allies' }, h('dt', { text: allies.length === 1 ? 'Ally' : 'Allies' }), h('dd', { text: joinList(allies, 'and') })),
          h('div', {}, h('dt', { text: 'Difficulty' }), h('dd', { text: r.difficulty })),
          h('div', {}, h('dt', { text: 'Time' }), h('dd', { text: r.time })))),
      this.objectives(r.objectives, true),
      last === undefined ? null : this.commsEl(last, 'cp-log__line cp-result__last'),
      // the next step in one row, the strong one at its end as the theme's dialogs have it (Campaign after a win, Restart after a loss); the way out under it as a quiet link
      h('footer', { class: 'ch-result__actions' },
        h('div', { class: 'ch-result__main' }, ...(won ? [restart, campaign] : [campaign, restart])),
        h('div', { class: 'ch-result__quiet' }, keep, end)));
  }
}
