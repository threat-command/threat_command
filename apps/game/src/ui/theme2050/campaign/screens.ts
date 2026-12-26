// The campaign's two screens (docs/plans/campaign.md section 4, docs/plans/campaign-act1.md section 5), side sheets over the menu's battlefield as the challenges list is.
//
// The campaign screen is the mission board: the acts, each with its missions in stages (Act 1: 1.1, then 1.2 to 1.4 grouped as "any order", then 1.5), each mission a card with its
// number, name, the brief's first lines, the map and the sides. A card is Done (with the best result: difficulty and time), Next (the first open one not done, its Briefing lit),
// Open (with the suggested difficulty) or Locked (with what to win first, and no Briefing). Choosing an open card opens its briefing. "Act n continues in a later update" shows
// until the act has its last mission.
//
// When the campaign's last mission is won, the board opens on "Campaign complete" (the words of `campaign.complete`, acts.md) over the acts, with the side and the result it was
// won with (docs/plans/campaign-act4.md section 3, E3).
//
// The briefing: act and number, the name, the map and your side; the person who gives it (a placeholder portrait: their initials on a plate in their side's colour), the brief, a
// note when you have no base, the objectives the mission starts with, the general when the mission lets you pick one (Standard or one of your faction's, with its line), and the
// difficulty (Easy, Normal or Hard, with one line on what it changes). Start mission and Back. A mission that lets you pick your side (the finale) opens with the Side picker: one
// card per side in that faction's look (its band, its emblem, its one line), and everything below it is that side's (the brief, who gives it, the generals, the allies).
//
// The shell gives both their words (campaign/content.ts) and the progress (campaign/store.ts); these classes only draw them.
import type { HelpRun } from '@threat-command/client/ui/helpModel';
import type { MissionDifficulty, MissionDoc } from '@threat-command/packs';
import { button, h, segmented } from '../dom';
import { emblem } from '../glyphs';
import { runsEl } from '../helpView';
import { FACTION_LABEL } from '../factions';
import type { FactionKey } from '../factions';
import type { Speaker } from './content';
import { DIFFICULTY_LABEL, MISSION_DIFFICULTIES, clockOf, sideName } from './model';
import type { CardState, GeneralChoice, SideChoice } from './model';
import type { MissionProgress } from './store';
import { portrait } from './panel';
import '../challenges/challenges.css';
import './campaign.css';

/** A mission's card on the campaign screen. */
export interface MissionCard {
  doc: MissionDoc;
  name: string;
  teaser: string;
  mapTitle: string;
  faction: FactionKey | null;
  /** "Argent against Kiln". */
  sides: string;
  progress: MissionProgress | null;
  /** Done, Next (the first open one not done), Open or Locked (`cardStates`). */
  state: CardState;
  /** Why a locked card is locked ("Win 1.1 first"); null otherwise. */
  lock: string | null;
}

/**
 * An act on the board: its missions in stages, in play order (`stagesOf`); a stage of more than one is played in any order. `closed`: the act has its last mission, so it no
 * longer says it continues in a later update.
 */
export interface CampaignAct { act: number; name: string | null; faction: FactionKey | null; stages: readonly (readonly MissionCard[])[]; closed: boolean }

const TAG_WORDS: Readonly<Record<CardState, string>> = { done: 'Done', next: 'Next', open: 'Open', locked: 'Locked' };

/** A small count in words ("three"), digits past nine. */
const countWord = (n: number): string => ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'][n] ?? String(n);

export interface CampaignActions {
  open(id: string): void;
  back(): void;
}

/** "Normal · 14:32": the best result's difficulty and time; "Normal · 14:32 · as Kiln" when it was won with a side picked. */
export function bestWords(p: MissionProgress): string {
  const base = `${DIFFICULTY_LABEL[p.difficulty]} · ${clockOf(p.bestTime)}`;
  return p.side === undefined ? base : `${base} · as ${sideName(p.side)}`;
}

/** The board's close, once the campaign's last mission is won: the words of `campaign.complete` and the result that won it. */
export interface CampaignComplete { kicker: string; title: string; text: string; faction: FactionKey | null; /** "Won as Kiln on Normal in 24:10". */ result: string }

export class CampaignScreen {
  readonly el: HTMLElement;
  private readonly count = h('p', { class: 'cp-count' });
  private readonly list = h('div', { class: 'cp-acts' });
  /** Each card's Briefing button and the card, by mission id, as last drawn (a locked card has none). */
  private opens = new Map<string, { button: HTMLElement; card: HTMLElement }>();

  constructor(private readonly act: CampaignActions) {
    const back = button({ label: 'Back', act: 'campaign-back', title: 'Back to the main menu', key: 'Esc', onClick: () => this.act.back() });
    this.el = h('section', { class: 'sh-sheet cp-sheet', id: 'sh-campaign', hidden: true, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'sh-campaign-title' },
      h('div', { class: 'sh-sheet__panel cp-sheet__panel' },
        h('header', { class: 'sh-sheet__head' }, h('div', { class: 'sh-kicker', text: 'Threat Command 2050' }), h('h1', { class: 'sh-title', id: 'sh-campaign-title', text: 'Campaign' }), this.count),
        h('div', { class: 'cp-scroll' }, this.list),
        h('footer', { class: 'sh-sheet__foot' }, h('span', { class: 'sh-grow' }), back)));
    this.el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.act.back(); } });
  }

  /** `complete`: the campaign's last mission is won, so the board opens on its close (null or absent before that). */
  show(acts: readonly CampaignAct[], focus?: string, complete?: CampaignComplete | null): void {
    const all = acts.flatMap((a) => a.stages.flat());
    const done = all.filter((m) => m.state === 'done').length;
    this.count.replaceChildren(h('b', { text: String(done) }), ` of ${all.length} ${all.length === 1 ? 'mission' : 'missions'} done`);
    this.opens = new Map();
    this.list.replaceChildren(...[complete === undefined || complete === null ? null : this.completeEl(complete), ...acts.map((a) => this.actEl(a))].filter((x): x is HTMLElement => x !== null));
    if (complete === undefined || complete === null) delete this.el.dataset['complete']; else this.el.dataset['complete'] = '1';
    this.el.hidden = false;
    // the focus goes to the card asked for (the mission just played), else the next mission's, else the first that opens
    const next = all.find((m) => m.state === 'next');
    const target = (focus === undefined ? undefined : this.opens.get(focus)) ?? (next === undefined ? undefined : this.opens.get(next.doc.id)) ?? this.opens.values().next().value;
    target?.button.focus({ preventScroll: true });
    // a long act scrolls: bring that card into view, so the mission to play is on screen when the board opens
    target?.card.scrollIntoView?.({ block: 'nearest' });
  }

  hide(): void { this.el.hidden = true; }

  /** The campaign's close over the acts: the victory edge, the kicker and the title large, the line, and the side and result that won it. Nothing to press. */
  private completeEl(c: CampaignComplete): HTMLElement {
    return h('section', { class: 'cp-done', 'data-faction': c.faction ?? undefined, 'aria-labelledby': 'cp-done-title' },
      h('p', { class: 'cp-done__kicker' }, h('span', { class: 'cp-result__actmark', 'aria-hidden': 'true' }), h('span', { text: c.kicker })),
      h('h2', { class: 'cp-done__title', id: 'cp-done-title', text: c.title }),
      c.text === '' ? null : h('p', { class: 'cp-done__text', text: c.text }),
      h('p', { class: 'cp-done__result' }, c.faction === null ? null : emblem(c.faction, 16), h('span', { text: c.result })));
  }

  private actEl(a: CampaignAct): HTMLElement {
    const cards = a.stages.flat();
    const complete = a.closed && cards.length > 0 && cards.every((m) => m.state === 'done');
    return h('section', { class: 'cp-act', 'data-act-number': String(a.act), 'data-faction': a.faction ?? undefined, 'data-complete': complete ? '1' : undefined, 'aria-labelledby': `cp-act-${a.act}` },
      h('header', { class: 'cp-act__head' },
        h('h2', { class: 'cp-act__title', id: `cp-act-${a.act}` }, h('span', { class: 'cp-act__n', text: `Act ${a.act}` }), a.name === null ? null : h('span', { class: 'cp-act__name', text: a.name })),
        complete ? h('span', { class: 'sh-tag cp-tag cp-tag--done cp-act__done', title: `Every mission of Act ${a.act} is won` }, 'Complete') : null,
        a.faction === null ? null : h('span', { class: 'cp-act__side' }, emblem(a.faction, 16), h('span', { text: FACTION_LABEL[a.faction] }))),
      h('ol', { class: 'cp-missions', 'aria-label': `Act ${a.act} missions` }, ...a.stages.map((s) => (s.length === 1 ? h('li', { class: 'cp-missions__item' }, this.card(s[0] as MissionCard)) : this.anyOrder(s)))),
      a.closed ? null : h('p', { class: 'cp-act__more', text: `Act ${a.act} continues in a later update.` }));
  }

  /** A stage of missions played in any order: a rail down their left, "Play these three in any order" and how many are done over it. */
  private anyOrder(stage: readonly MissionCard[]): HTMLElement {
    const done = stage.filter((m) => m.state === 'done').length;
    const numbers = stage.map((m) => m.doc.number);
    const span = `${numbers[0] as string} to ${numbers[numbers.length - 1] as string}`;
    return h('li', { class: 'cp-missions__item cp-anyorder', 'data-stage': stage.map((m) => m.doc.id).join(',') },
      h('div', { class: 'cp-anyorder__head' },
        h('span', { class: 'cp-anyorder__label', text: `Play these ${countWord(stage.length)} in any order` }),
        h('span', { class: 'cp-anyorder__count', text: `${done} of ${stage.length} done` })),
      h('ol', { class: 'cp-anyorder__list', 'aria-label': `Missions ${span}, in any order` }, ...stage.map((m) => h('li', { class: 'cp-missions__item' }, this.card(m)))));
  }

  private card(m: MissionCard): HTMLElement {
    const p = m.progress;
    const locked = m.state === 'locked';
    const tagTitle = m.state === 'done' && p !== null ? `You won this mission on ${DIFFICULTY_LABEL[p.difficulty]} in ${clockOf(p.bestTime)}`
      : m.state === 'next' ? 'The next mission to play' : m.state === 'open' ? 'Ready to play' : `Locked: ${m.lock ?? 'not yet open'}`;
    const tagClass = m.state === 'done' ? 'cp-tag--done' : m.state === 'next' ? 'sh-tag--sig' : m.state === 'locked' ? 'cp-tag--locked' : 'cp-tag--open';
    const status = h('span', { class: `sh-tag cp-tag ${tagClass}`, title: tagTitle }, TAG_WORDS[m.state]);
    const openTitle = `Open the briefing for mission ${m.doc.number}, ${m.name}`;
    const suggested = DIFFICULTY_LABEL[m.doc.difficulty.default];
    // the foot says the one thing that matters for this card's state: the best result, the difficulty to start on, or what to win first
    const facts = locked
      ? h('p', { class: 'cp-card__best cp-card__lock' }, h('span', { class: 'cp-lock', 'aria-hidden': 'true' }), h('span', { text: m.lock ?? 'Locked' }))
      : p !== null
        ? h('p', { class: 'cp-card__best' }, h('span', { class: 'cp-card__bestlabel', text: 'Best' }), h('span', { text: bestWords(p) }))
        : h('p', { class: 'cp-card__best' }, h('span', { class: 'cp-card__bestlabel', text: 'Suggested' }), h('span', { text: suggested }));
    const open = locked ? null : h('button', { type: 'button', class: 'ch-card__play cp-card__open', 'data-act': 'campaign-open', 'data-mission': m.doc.id, title: openTitle, onclick: () => this.act.open(m.doc.id) },
      h('span', { text: 'Briefing' }), h('span', { class: 'ch-card__playarrow', 'aria-hidden': 'true' }));
    const card = h('article', {
      class: 'ch-card cp-card', 'data-mission': m.doc.id, 'data-faction': locked ? undefined : m.faction ?? undefined, 'data-state': m.state,
      'data-done': m.state === 'done' ? '1' : undefined, 'data-next': m.state === 'next' ? '1' : undefined, title: locked ? `Mission ${m.doc.number}, ${m.name}, is locked. ${m.lock ?? ''}`.trim() : openTitle,
    },
      h('div', { class: 'ch-card__top cp-card__top' }, h('span', { class: 'cp-card__number', text: `Mission ${m.doc.number}` }), h('span', { class: 'ch-grow' }), status),
      h('h3', { class: 'ch-card__name cp-card__name', text: m.name }),
      // a won mission's card drops its teaser (the briefing still has the whole brief), so the missions still to play come up the list
      m.teaser === '' || m.state === 'done' ? null : h('p', { class: 'ch-card__brief cp-card__teaser', text: m.teaser }),
      h('p', { class: 'ch-card__meta' }, h('span', { class: 'ch-card__map', text: m.mapTitle }), h('span', { class: 'ch-card__setup', text: m.sides })),
      h('div', { class: 'ch-card__foot cp-card__foot' }, facts, open));
    if (open !== null) this.opens.set(m.doc.id, { button: open, card });
    return card;
  }
}

/** What the briefing shows of a mission. */
export interface Briefing {
  doc: MissionDoc;
  name: string;
  actName: string | null;
  mapTitle: string;
  faction: FactionKey | null;
  /** "You play Argent against Kiln". */
  sides: string;
  briefer: Speaker | null;
  brief: readonly HelpRun[];
  objectives: readonly { id: string; kind: 'primary' | 'optional'; title: string; hint: readonly HelpRun[] }[];
  /** More objectives are given as the mission goes on. */
  more: boolean;
  progress: MissionProgress | null;
  /** The difficulty it opens on. */
  difficulty: MissionDifficulty;
  /** One line on what a difficulty changes. */
  difficultyLine(d: MissionDifficulty): string;
  /** The generals to pick from (Standard first), for a mission that lets you pick; absent or empty for one that does not (`generalChoices`). */
  generals?: readonly GeneralChoice[];
  /** The general it opens on (`briefingGeneral`); null or absent with no choice. */
  general?: string | null;
  /** You start with no base (`base: "none"`): the briefing says you command only the units you are given. */
  bare?: boolean;
  /**
   * For a mission that lets you pick your side (`sides`, the finale): the sides as cards, the one it opens on (this briefing's other fields are that side's), the side the best
   * win was won with, and what each side changes. Absent for every other mission.
   */
  side?: { choices: readonly SideChoice[]; value: string; won?: string | null; of(side: string): SideView };
}

/** What changes with the side picked: everything in a briefing that names the person's side. */
export type SideView = Pick<Briefing, 'name' | 'faction' | 'sides' | 'briefer' | 'brief' | 'difficultyLine' | 'generals'>;

export interface BriefingActions {
  /** `general` is the pick, for a mission that lets you pick one; null otherwise. `side` is the side picked, given only for a mission that lets you pick one. */
  start(id: string, difficulty: MissionDifficulty, general: string | null, side?: string): void;
  back(): void;
  manual(topic: string): void;
}

export class BriefingScreen {
  readonly el: HTMLElement;
  private readonly kicker = h('div', { class: 'sh-kicker cp-brief__kicker' });
  private readonly title = h('h1', { class: 'sh-title cp-brief__title', id: 'sh-briefing-title' });
  private readonly sub = h('p', { class: 'cp-brief__sub' });
  private readonly body = h('div', { class: 'cp-scroll cp-brief__body' });
  private readonly startBtn: HTMLButtonElement;
  private current: Briefing | null = null;
  private chosen: MissionDifficulty = 'easy';
  private pickedGeneral: string | null = null;
  private pickedSide: string | null = null;

  constructor(private readonly act: BriefingActions) {
    const back = button({ label: 'Back', act: 'briefing-back', title: 'Back to the campaign', key: 'Esc', onClick: () => this.act.back() });
    this.startBtn = button({ label: 'Start mission', kind: 'primary', act: 'briefing-start', title: 'Start this mission on the difficulty chosen', onClick: () => this.go() });
    this.el = h('section', { class: 'sh-sheet cp-sheet cp-brief', id: 'sh-briefing', hidden: true, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'sh-briefing-title' },
      h('div', { class: 'sh-sheet__panel cp-sheet__panel cp-brief__panel' },
        h('header', { class: 'sh-sheet__head cp-brief__head' }, this.kicker, this.title, this.sub),
        this.body,
        h('footer', { class: 'sh-sheet__foot' }, back, h('span', { class: 'sh-grow' }), this.startBtn)));
    this.el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.act.back(); } });
  }

  /** The difficulty chosen now. */
  get difficulty(): MissionDifficulty { return this.chosen; }

  /** The general picked now; null for a mission that does not let you pick. */
  get general(): string | null { return this.pickedGeneral; }

  /** The side picked now; null for a mission that does not let you pick one. */
  get side(): string | null { return this.pickedSide; }

  show(b: Briefing): void {
    this.chosen = b.difficulty;
    this.render(b, false);
    this.body.scrollTop = 0;
    this.el.hidden = false;
    this.startBtn.focus({ preventScroll: true });
  }

  hide(): void { this.el.hidden = true; }

  /** Start mission: the side and general picked, the side only for a mission that lets you pick one (a mission without keeps its three-part start). */
  private go(): void {
    const b = this.current;
    if (b === null) return;
    if (this.pickedSide === null) this.act.start(b.doc.id, this.chosen, this.pickedGeneral);
    else this.act.start(b.doc.id, this.chosen, this.pickedGeneral, this.pickedSide);
  }

  /** A side card chosen: the briefing becomes that side's where it stands (the difficulty, the scroll and the general when the side has it too are kept), the card keeps the focus. */
  private pickSide(key: string): void {
    const b = this.current;
    if (b?.side === undefined || key === this.pickedSide) return;
    const top = this.body.scrollTop;
    this.render({ ...b, ...b.side.of(key), side: { ...b.side, value: key } }, true);
    this.body.scrollTop = top;
    (this.body.querySelector(`[data-side="${key}"]`) as HTMLElement | null)?.focus({ preventScroll: true });
  }

  /** Draws the briefing `b`. `again`: the same briefing for another side, so the difficulty stays, and the general stays when the new side offers it. */
  private render(b: Briefing, again: boolean): void {
    this.current = b;
    const choices = b.generals ?? [];
    const keepGeneral = again && choices.some((c) => c.key === this.pickedGeneral) ? this.pickedGeneral : b.general;
    this.pickedGeneral = choices.length === 0 ? null : choices.some((c) => c.key === keepGeneral) ? (keepGeneral as string) : (choices[0] as GeneralChoice).key;
    this.pickedSide = b.side?.value ?? null;
    this.el.dataset['mission'] = b.doc.id;
    this.el.dataset['faction'] = b.faction ?? '';
    if (this.pickedSide === null) delete this.el.dataset['side']; else this.el.dataset['side'] = this.pickedSide;
    this.kicker.textContent = `Act ${b.doc.act}${b.actName === null ? '' : `: ${b.actName}`} · Mission ${b.doc.number}`;
    this.title.textContent = b.name;
    this.sub.textContent = `${b.mapTitle} · ${b.sides}`;
    const link = { onLink: (t: string) => this.act.manual(t) };
    const line = h('p', { class: 'cp-diff__line' });
    const genLine = h('p', { class: 'cp-diff__line cp-gen__line' });
    const nameOf = (key: string | null): string => choices.find((c) => c.key === key)?.name ?? '';
    const sideChoice = b.side?.choices.find((c) => c.key === this.pickedSide);
    const paintLine = (): void => {
      line.textContent = b.difficultyLine(this.chosen);
      this.el.dataset['difficulty'] = this.chosen;
      if (this.pickedGeneral === null) delete this.el.dataset['general'];
      else { this.el.dataset['general'] = this.pickedGeneral; genLine.textContent = choices.find((c) => c.key === this.pickedGeneral)?.line ?? ''; }
      // with a side picked the title names it, and the general after it
      const as = sideChoice !== undefined
        ? `, as ${sideChoice.name}${this.pickedGeneral === null ? '' : ` with the ${nameOf(this.pickedGeneral)} general`}`
        : this.pickedGeneral === null ? '' : `, as ${nameOf(this.pickedGeneral)}`;
      this.startBtn.setAttribute('title', `Start mission ${b.doc.number}, ${b.name}, on ${DIFFICULTY_LABEL[this.chosen]}${as}`);
    };
    const seg = segmented<MissionDifficulty>({
      name: 'mission-difficulty', label: 'Difficulty', value: this.chosen,
      options: MISSION_DIFFICULTIES.map((d) => ({ value: d, label: DIFFICULTY_LABEL[d], title: `${DIFFICULTY_LABEL[d]}: ${b.difficultyLine(d)}` })),
      onChange: (d) => { this.chosen = d; seg.set(d); paintLine(); },
    });
    // the general, for a mission that lets you pick: Standard or one of your faction's, each button's tooltip its line
    const gen = choices.length === 0 ? null : segmented<string>({
      name: 'mission-general', label: 'General', value: this.pickedGeneral as string,
      options: choices.map((c) => ({ value: c.key, label: c.name, title: c.line === '' ? `Play as ${c.name}` : `${c.name}: ${c.line}` })),
      onChange: (k) => { this.pickedGeneral = k; gen?.set(k); paintLine(); },
    });
    paintLine();
    const who = b.briefer;
    const p = b.progress;
    this.body.replaceChildren(...[
      // the side comes first: everything under it is that side's
      b.side === undefined || b.side.choices.length === 0 ? null : this.sidePicker(b.side),
      h('div', { class: 'cp-brief__from', 'data-faction': who?.faction ?? undefined },
        who === null ? null : portrait(who, 'lg'),
        h('div', { class: 'cp-brief__fromwords' },
          who === null ? null : h('span', { class: 'cp-brief__label', text: 'Briefing from' }),
          who === null ? null : h('span', { class: 'cp-brief__name', text: who.full }),
          who === null || who.about === '' ? null : h('span', { class: 'cp-brief__about', text: who.about }))),
      h('p', { class: 'cp-brief__text' }, ...runsEl(b.brief, link)),
      // a mission with no base says so before anything else is asked of the player
      b.bare === true ? h('p', { class: 'cp-brief__bare', 'data-bare': '1' }, h('b', { class: 'cp-brief__barelabel', text: 'No base:' }), ' you command only the units you are given.') : null,
      h('section', { class: 'cp-brief__section', 'aria-labelledby': 'cp-brief-objectives' },
        h('h2', { class: 'sh-section-title', id: 'cp-brief-objectives', text: 'Objectives' }),
        h('ol', { class: 'cp-brief__objs' }, ...b.objectives.map((o) => h('li', { class: 'cp-brief__obj', 'data-objective': o.id, 'data-kind': o.kind },
          h('span', { class: 'cp-obj__mark', 'data-state': 'active', 'aria-hidden': 'true' }),
          h('span', { class: 'cp-brief__objtitle', text: o.title }),
          o.kind === 'optional' ? h('span', { class: 'sh-tag cp-obj__tag', text: 'Optional' }) : null,
          o.hint.length === 0 ? null : h('p', { class: 'cp-brief__objhint' }, ...runsEl(o.hint, link))))),
        b.more ? h('p', { class: 'cp-brief__more', text: 'More objectives come as the mission unfolds.' }) : null),
      gen === null ? null : h('section', { class: 'cp-brief__section cp-diff cp-gen', 'aria-labelledby': 'cp-brief-general' },
        h('div', { class: 'cp-diff__head' }, h('h2', { class: 'sh-section-title', id: 'cp-brief-general', text: 'General' })),
        gen.el, genLine),
      h('section', { class: 'cp-brief__section cp-diff', 'aria-labelledby': 'cp-brief-difficulty' },
        h('div', { class: 'cp-diff__head' },
          h('h2', { class: 'sh-section-title', id: 'cp-brief-difficulty', text: 'Difficulty' }),
          p === null ? null : h('span', { class: 'sh-tag cp-tag cp-tag--done', title: `You won this mission on ${DIFFICULTY_LABEL[p.difficulty]} in ${clockOf(p.bestTime)}${p.side === undefined ? '' : ` as ${sideName(p.side)}`}` }, `Done · ${bestWords(p)}`)),
        seg.el, line),
    ].filter((x): x is HTMLElement => x !== null));
  }

  /**
   * The Side picker: one card per side, a radio group (the arrow keys move the pick, as in any radio group). Each card wears its faction's band and emblem, its name and its one
   * line; the one picked has the faction's edge and a filled mark (so the pick never rests on colour alone), and the side the best win was won with says Won.
   */
  private sidePicker(s: NonNullable<Briefing['side']>): HTMLElement {
    const cards = s.choices.map((c) => {
      const on = c.key === s.value;
      const won = s.won === c.key;
      return h('button', {
        type: 'button', role: 'radio', class: 'cp-sidecard', 'aria-checked': String(on), tabindex: on ? 0 : -1, 'data-act': 'briefing-side', 'data-side': c.key, 'data-faction': c.faction ?? undefined,
        title: `Play this mission as ${c.name}${won ? `. Your best win was as ${c.name}` : ''}`, onclick: () => this.pickSide(c.key),
      },
        h('span', { class: 'cp-sidecard__head' },
          c.faction === null ? null : emblem(c.faction, 20),
          h('span', { class: 'cp-sidecard__name', text: c.name }),
          won ? h('span', { class: 'sh-tag cp-tag cp-tag--done cp-sidecard__won', text: 'Won' }) : null,
          h('span', { class: 'cp-sidecard__mark', 'aria-hidden': 'true' })),
        c.line === '' ? null : h('span', { class: 'cp-sidecard__line', text: c.line }));
    });
    const group = h('div', { class: 'cp-sides', role: 'radiogroup', 'aria-labelledby': 'cp-brief-side' }, ...cards);
    group.addEventListener('keydown', (e) => {
      const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
      if (step === 0) return;
      e.preventDefault();
      const i = s.choices.findIndex((c) => c.key === this.pickedSide);
      const next = s.choices[(i + step + s.choices.length) % s.choices.length];
      if (next !== undefined) this.pickSide(next.key);
    });
    return h('section', { class: 'cp-brief__section cp-brief__section--first cp-side', 'aria-labelledby': 'cp-brief-side' },
      h('div', { class: 'cp-diff__head' }, h('h2', { class: 'sh-section-title', id: 'cp-brief-side', text: 'Side' })),
      group);
  }
}
