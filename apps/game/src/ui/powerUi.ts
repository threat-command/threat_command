// The Milestone 6b player-level UI (plan 7): the power shortcut bar, the general's promotion panel, the superweapon timer list, the battle-plan badge and the targeting
// overlay (a range ring and a banner). Plain DOM over the canvas; every number and state arrives from the models in @threat-command/client/ui, which read the sim's answers
// (decision M5-D1). Nothing here decides anything.
import type { ImageRef } from '@threat-command/client/ui/atlas';
import type { CameoBook } from '@threat-command/client/ui/cameoBook';
import type { PlanBadge } from '@threat-command/client/ui/battlePlanModel';
import { buildPromotion } from '@threat-command/client/ui/promotionModel';
import type { PanelState, PlayerRankFacts, PromotionCell, PromotionSet, PromotionView } from '@threat-command/client/ui/promotionModel';
import { buildShortcuts } from '@threat-command/client/ui/shortcutBarModel';
import type { ShortcutCell } from '@threat-command/client/ui/shortcutBarModel';
import type { TimerRow } from '@threat-command/client/ui/timersModel';
import type { PowerView } from '@threat-command/sim';
import type { CameoImages } from './cameoImages';
import { REASON_TEXT } from './controlBar';
import { GLYPHS, glyphSvg } from './theme2050/glyphs';

export interface PowerUiHandlers {
  onShortcut(cell: ShortcutCell): void;
  onScience(cell: PromotionCell): void;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  e.append(...kids);
  return e;
}

/** The rank mark on the promotion button: two chevrons, drawn on the theme glyphs' 24 x 24 grid in the button's own colour. */
function rankMark(): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'pw-rank-mark');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', 'M5 11.5L12 6.5l7 5 M5 18.5L12 13.5l7 5');
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '2.4');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  svg.append(path);
  return svg;
}

const PHASE_TEXT = { owned: 'Owned', available: 'Available', locked: 'Locked: a prerequisite is missing', noPoints: 'Not enough purchase points', rankLocked: 'Opens at a higher rank', excluded: 'Locked: you took the other card' } as const;

const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;
const sentence = (s: string): string => (/[.!?]$/.test(s) ? s : `${s}.`);
/** "Rank 3 (900 skill points)": where a level opens. */
const opensAt = (set: Pick<PromotionSet, 'rankLabel' | 'skillPointsNeeded'>): string => `${set.rankLabel}${set.skillPointsNeeded === null ? '' : ` (${set.skillPointsNeeded.toLocaleString('en-US')} skill points)`}`;

/**
 * A 2050 promotion card's tooltip (FI-7 P; solar.io: every card says its power's name, what it does, its cost and rank, and why a refused card is refused), three lines:
 * the power and what it does; its level, the rank that opens it and its price; where it stands. An open card also names the rival that taking it locks for the rest of the game,
 * so the choice is never made blind. Pure.
 */
export function cardTip(c: Pick<PromotionCell, 'label' | 'tooltip' | 'phase' | 'cost' | 'rivals' | 'takenRival'>, set: Pick<PromotionSet, 'level' | 'rankLabel' | 'skillPointsNeeded'>): string {
  const what = c.tooltip !== null && c.tooltip !== '' ? `${c.label.text}: ${sentence(c.tooltip)}` : c.label.text;
  const cost = plural(c.cost ?? 1, 'point');
  const price = `Level ${set.level} card: opens at ${opensAt(set)}, costs ${cost}.`;
  const lock = c.rivals.length === 0 ? '' : ` ${c.rivals.join(' and ')} ${c.rivals.length === 1 ? 'is' : 'are'} then locked for the rest of the game.`;
  const where = c.phase === 'available' ? `Click to take it.${lock}`
    : c.phase === 'owned' ? 'Taken: it is yours for the rest of the game.'
    : c.phase === 'excluded' ? `Locked: you chose its rival, ${c.takenRival ?? 'the other card'}. Each level gives one card.`
    : c.phase === 'noPoints' ? `You have no point to spend. Each new rank gives one.${lock}`
    : c.phase === 'rankLocked' ? `Locked until you reach ${set.rankLabel}.`
    : 'Locked: a prerequisite is missing.';
  return `${what}\n${price}\n${where}`;
}

/** The line under a card's words: a short status, or nothing where the level's own line already says it (a level not reached). */
function cardState(c: PromotionCell): { tag: string | null; text: string | null; tone: 'ok' | 'take' | 'muted' } | null {
  switch (c.phase) {
    case 'available': return { tag: null, text: `Take it · ${plural(c.cost ?? 1, 'point')}`, tone: 'take' };
    case 'owned': return { tag: 'Taken', text: null, tone: 'ok' };
    case 'excluded': return { tag: 'Locked', text: `You took ${c.takenRival ?? 'the other card'}`, tone: 'muted' };
    case 'noPoints': return { tag: null, text: `Needs ${plural(c.cost ?? 1, 'purchase point')}`, tone: 'muted' };
    case 'locked': return { tag: 'Locked', text: 'A prerequisite is missing', tone: 'muted' };
    case 'rankLocked': return null;
  }
}

/**
 * A power tile's tooltip: its name and what it does, then where it stands (ready, ready in a time, paused, or why it cannot be used). The tile shows only "Ready" or a countdown,
 * which said nothing about what it fires (solar.io, 2026-11-10: "squares on the left side of the screen that say "ready", but I don't know what they are for"). Pure.
 */
export function shortcutTip(c: Pick<ShortcutCell, 'label' | 'tooltip' | 'state' | 'reason' | 'enabled' | 'readout' | 'lit' | 'pending' | 'power'> & Partial<Pick<ShortcutCell, 'locked' | 'needs'>>): string {
  const what = c.tooltip !== null && c.tooltip !== '' ? `${c.label.text}: ${c.tooltip}` : c.label.text;
  const lock = c.locked ?? null;
  const card = lock?.card ?? c.label.text;
  const where = lock !== null ? (lock.why === 'rival' ? `Locked for this game: you took ${lock.rival ?? 'its rival card'} instead.`
      : lock.why === 'take' ? `Locked: take the ${card} card on the promotion panel to use it. It is ready the moment you take it.`
      : lock.why === 'rank' ? `Locked: the ${card} card opens at ${lock.rank}. Take it then to use this; it is ready the moment you take it.`
      : 'Locked: it needs a promotion first.')
    : c.lit ? 'Active now.'
    : c.pending ? 'Chosen, and on its way.'
    : c.needs != null ? `Needs a ${c.needs}: you have none that can fire it.`
    // a shortcut with no source (the sim's `shortcutStatus`): no building of yours can fire it yet, not a bad target
    : c.state === 'restricted' && c.reason === 'invalidTarget' ? 'None of your buildings can fire it yet.'
    : c.state === 'restricted' && c.reason !== null && c.reason !== undefined && c.reason !== 'notReady' ? `${REASON_TEXT[c.reason] ?? 'Not available now'}.`
    : c.power === null ? (c.enabled ? 'Click to use it.' : 'Not available now.')
    : c.readout.ready ? (c.enabled ? 'Ready: click to use it.' : 'Ready.')
    : c.readout.label === '--:--' ? 'Paused: the building that makes it is out of power or switched off.'
    : c.readout.label === '' ? 'Not available now.'
    : `Ready in ${c.readout.label}.`;
  return `${what}\n${where}`;
}

/** Ways to win: the domination countdown row's data (`setDomination`). `progress` is how far the hold has run, 0 at its start to 1 when it wins. */
export interface DominationRow { text: string; ours: boolean; progress: number }

/** The words of the domination row: who holds every objective, from the local player's side. */
export const dominationLabel = (ours: boolean): string => (ours ? 'Your side holds every objective' : 'Enemy holds every objective');

function dominationRowEl(d: DominationRow): HTMLElement {
  const row = el('div', `pw-timer dom ${d.ours ? 'ours' : 'theirs'}`, el('span', 'pw-timer-name', dominationLabel(d.ours)), el('span', 'pw-timer-time', d.text));
  const bar = el('span', 'pw-timer-hold');
  bar.style.setProperty('--hold', String(Math.max(0, Math.min(1, d.progress))));
  row.append(bar);
  row.setAttribute('role', 'timer');
  row.setAttribute('aria-label', `${dominationLabel(d.ours)}: ${d.text} left`);
  return row;
}

/** Ways to win: the person's side's objectives in a Domination match, shown while no hold runs (`setObjectives`). */
export interface ObjectiveTally { held: number; total: number }

function tallyRowEl(t: ObjectiveTally): HTMLElement {
  const row = el('div', 'pw-timer own tally', el('span', 'pw-timer-name', 'Objectives held'), el('span', 'pw-timer-time', `${t.held} of ${t.total}`), el('span', 'pw-timer-note', 'Hold them all to start the countdown'));
  row.setAttribute('aria-label', `Objectives held: ${t.held} of ${t.total}`);
  return row;
}

export class PowerUi {
  readonly shortcutBar = el('div', 'pw-shortcuts');
  readonly promoButton = el('button', 'pw-promo-btn') as HTMLButtonElement;
  readonly promoPanel = el('div', 'pw-promo');
  readonly timerList = el('div', 'pw-timers');
  readonly badge = el('div', 'pw-badge');
  readonly banner = el('div', 'pw-banner');
  private readonly svg: SVGSVGElement;
  private readonly ringPoly: SVGPolygonElement;
  private book: CameoBook | null = null;
  private images: CameoImages | null = null;
  private shortcutKey = '';
  private promoKey = '';
  private timerKey = '';
  /** The no-rush countdown row's time ("4:12"), or null while there is no window. */
  private noRushText: string | null = null;
  /** Ways to win: the domination countdown row (who holds, the time left, how far the hold has run, 0..1), or null while no hold runs. */
  domination: DominationRow | null = null;
  private tally: ObjectiveTally | null = null;
  /** What was last drawn, for tests and QA hooks. */
  shortcuts: ShortcutCell[] = [];
  promotion: PromotionView | null = null;
  timers: TimerRow[] = [];
  private readonly flashing = new Set<string>();

  constructor(parent: HTMLElement, private readonly h: PowerUiHandlers) {
    this.svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.svg.setAttribute('class', 'pw-ring-svg');
    this.svg.id = 'pw-ring';
    this.ringPoly = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
    this.ringPoly.setAttribute('class', 'pw-ring');
    this.svg.append(this.ringPoly);
    this.svg.style.display = 'none';
    this.shortcutBar.id = 'pw-shortcuts';
    this.shortcutBar.dataset.tipSide = 'right'; // a column at the screen's left edge: its tooltips sit beside it, over the map, not over the next tile
    this.promoButton.id = 'pw-promo-btn';
    this.promoButton.type = 'button';
    this.promoPanel.id = 'pw-promo';
    this.promoPanel.hidden = true;
    this.timerList.id = 'pw-timers';
    this.badge.id = 'pw-badge';
    this.badge.hidden = true;
    this.banner.id = 'pw-banner';
    this.banner.hidden = true;
    this.promoButton.addEventListener('click', () => this.togglePromotion());
    parent.append(this.svg, this.shortcutBar, this.promoButton, this.promoPanel, this.timerList, this.badge, this.banner);
    this.promoButton.hidden = true;
  }

  setArt(book: CameoBook | null, images: CameoImages | null): void {
    this.book = book;
    this.images = images;
    this.shortcutKey = '';
    this.promoKey = '';
  }

  /** Hides everything (no game running). */
  reset(): void {
    this.shortcuts = [];
    this.promotion = null;
    this.timers = [];
    this.shortcutKey = this.promoKey = this.timerKey = '';
    this.noRushText = null;
    this.domination = null;
    this.tally = null;
    this.shortcutBar.replaceChildren();
    this.promoPanel.replaceChildren();
    this.promoPanel.hidden = true;
    this.promoButton.hidden = true;
    this.timerList.replaceChildren();
    this.badge.hidden = true;
    this.showRing(null, true);
    this.setBanner(null);
  }

  togglePromotion(open?: boolean): void {
    this.promoPanel.hidden = !(open ?? this.promoPanel.hidden);
    this.promoButton.classList.toggle('open', !this.promoPanel.hidden);
  }
  get promotionOpen(): boolean { return !this.promoPanel.hidden; }

  private tile(ref: ImageRef | null, label: string, cls: string): HTMLElement {
    const box = el('div', cls);
    if (ref !== null && this.images !== null) box.append(this.images.canvas(ref));
    else box.append(el('div', 'cb-ph', label));
    return box;
  }

  // ── the shortcut bar ─────────────────────────────────────────────────────────────────────────────────────────────

  /** `player`: the rank and sciences (2050), so a power whose promotion card is not taken reads the rank that opens it rather than a countdown; absent, every power reads its clock (Zero Hour hides those buttons). */
  setShortcuts(panel: PanelState, powers: readonly PowerView[], tick: number, player?: { rank: number; sciences: readonly string[] }, nameOf?: (ref: string) => string): void {
    if (this.book === null) return;
    const cells = buildShortcuts(panel.shortcuts, this.book, powers, tick, player === undefined ? undefined : { rank: player.rank, sciences: player.sciences, purchase: panel.purchase }, nameOf);
    const key = JSON.stringify([cells.map((c) => [c.slot, c.state, c.reason, c.readout.label, Math.round(c.readout.percent / 4), c.lit, c.pending]), [...this.flashing]]);
    this.shortcuts = cells;
    if (key === this.shortcutKey) return;
    this.shortcutKey = key;
    this.shortcutBar.hidden = cells.length === 0;
    this.shortcutBar.replaceChildren(...cells.map((c) => this.shortcutButton(c)));
  }

  private shortcutButton(c: ShortcutCell): HTMLElement {
    const b = el('button', `pw-sc state-${c.state}${c.readout.ready ? ' ready' : ''}${c.lit ? ' lit' : ''}${c.pending ? ' pending' : ''}${c.power !== null && c.locked === null && this.flashing.has(c.power) ? ' flash' : ''}${c.locked !== null ? ' locked' : ''}`) as HTMLButtonElement;
    b.type = 'button';
    b.dataset.slot = String(c.slot);
    b.dataset.command = c.command;
    if (c.power !== null) b.dataset.power = c.power;
    b.title = shortcutTip(c);
    b.setAttribute('aria-label', `${c.label.text}: ${c.readout.label}`);
    b.append(this.tile(c.image, c.label.text, 'pw-sc-art'));
    const sweep = el('div', 'pw-sweep');
    sweep.style.background = `conic-gradient(transparent ${Math.round(c.readout.percent * 3.6)}deg, rgba(0,0,0,0.62) 0)`;
    // the power's name is always on the button (the readout, "Ready" or a countdown, is its own tag): a lone "Ready" square said nothing about what it fires (solar.io, 2026-11-10)
    b.append(sweep, el('div', 'pw-sc-status', c.readout.label), el('div', 'pw-sc-name', c.label.text));
    b.addEventListener('click', () => { if (c.enabled) this.h.onShortcut(c); });
    return b;
  }

  /** The "Ready" flash on a power's button for about a second after `specialPowerReady`. */
  flashReady(power: string, ms = 1400): void {
    this.flashing.add(power);
    this.shortcutKey = '';
    window.setTimeout(() => { this.flashing.delete(power); this.shortcutKey = ''; }, ms);
  }

  // ── the promotion panel ──────────────────────────────────────────────────────────────────────────────────────────

  /** No Rank button and no panel: a game without ranks, or a match that is over. The next `setPromotion` with facts draws them afresh. */
  hidePromotion(): void {
    this.promoButton.hidden = true;
    this.promoPanel.hidden = true;
    this.promotion = null;
    this.promoKey = '';
  }

  setPromotion(panel: PanelState, facts: PlayerRankFacts | undefined): void {
    if (this.book === null || facts === undefined || panel.purchase.length === 0) { this.hidePromotion(); return; }
    const view = buildPromotion(panel, facts, this.book);
    this.promotion = view;
    const key = JSON.stringify([view.rank, view.skillPoints, view.purchasePoints, view.cards, view.sets.map((s) => s.cells.map((c) => [c.science, c.phase, c.takenRival]))]);
    if (key === this.promoKey) return;
    this.promoKey = key;
    this.promoButton.hidden = false;
    this.promoPanel.classList.toggle('pw-promo--cards', view.cards);
    this.promoButton.replaceChildren(rankMark(), el('span', 'pw-promo-label', `${view.rankLabel}${view.purchasePoints > 0 ? `  ★ ${view.purchasePoints}` : ''}`));
    this.promoButton.setAttribute('aria-label', `Promotions: ${view.rankLabel}, ${view.purchasePoints} purchase point${view.purchasePoints === 1 ? '' : 's'}`);
    this.promoButton.title = view.purchasePoints > 0
      ? `Promotions (${view.rankLabel}): you have ${view.purchasePoints} purchase point${view.purchasePoints === 1 ? '' : 's'} to spend on new powers. Click to choose.`
      : `Promotions (${view.rankLabel}): the powers your rank opens. Each new rank gives purchase points to spend here.`;
    this.promoButton.classList.toggle('points', view.purchasePoints > 0);
    if (view.cards) { this.promoPanel.replaceChildren(...this.cardPanel(view)); return; }
    const bar = el('div', 'pw-rank-bar', el('div', 'pw-rank-fill'));
    (bar.firstElementChild as HTMLElement).style.width = `${Math.round(view.fraction * 100)}%`;
    const head = el('div', 'pw-promo-head', el('strong', '', view.rankLabel), el('span', 'pw-promo-pts', view.next === null ? `${view.skillPoints} skill points` : `${view.skillPoints} / ${view.next} skill points`),
      el('span', 'pw-promo-buy', `Purchase points: ${view.purchasePoints}`));
    const rows = view.sets.map((set) => {
      const row = el('div', `pw-set${set.open ? '' : ' closed'}`, el('div', 'pw-set-rank', `Rank ${set.rank}`));
      const cells = el('div', 'pw-set-cells');
      for (const c of set.cells) cells.append(this.scienceCell(c));
      row.append(cells);
      return row;
    });
    this.promoPanel.replaceChildren(head, bar, ...rows);
  }

  private scienceCell(c: PromotionCell): HTMLElement {
    const b = el('button', `pw-sci phase-${c.phase}`) as HTMLButtonElement;
    b.type = 'button';
    b.dataset.science = c.science;
    b.dataset.phase = c.phase;
    b.title = `${c.label.text}${c.cost !== null ? ` (${c.cost} point${c.cost === 1 ? '' : 's'})` : ''}: ${PHASE_TEXT[c.phase]}${c.tooltip !== null ? `\n${c.tooltip}` : ''}`;
    b.append(this.tile(c.image, c.label.text, 'pw-sci-art'));
    b.append(el('div', 'pw-sci-name', c.label.text));
    if (c.cost !== null) b.append(el('div', 'pw-sci-cost', String(c.cost)));
    if (c.phase === 'owned') b.append(el('div', 'pw-sci-tick', '✓'));
    b.addEventListener('click', () => { if (c.enabled) this.h.onScience(c); });
    return b;
  }

  /**
   * The 2050 promotion panel (FI-7 P): the rank and the bar to the next one, then each level as a choice of two cards with "or" between them. A card is its power's picture, name
   * and what it does, and one status line: take it, taken, or locked because the rival was taken. A level not reached says the rank that opens it. Read top down, the first thing
   * is whether a point waits to be spent.
   */
  private cardPanel(view: PromotionView): HTMLElement[] {
    const title = el('h2', 'pw-pc-title', view.rankLabel);
    const head = el('div', 'pw-pc-head', title);
    if (view.purchasePoints > 0) head.append(el('span', 'pw-pc-points', `${plural(view.purchasePoints, 'point')} to spend`));
    const x = el('button', 'pw-pc-x', glyphSvg(GLYPHS.close, '1em', 'pw-pc-x__glyph')) as HTMLButtonElement;
    x.type = 'button';
    x.title = 'Close the promotions. The Rank button opens them again.';
    x.setAttribute('aria-label', 'Close the promotions');
    x.addEventListener('click', () => this.togglePromotion(false));
    head.append(x);
    const bar = el('div', 'pw-rank-bar', el('div', 'pw-rank-fill'));
    (bar.firstElementChild as HTMLElement).style.width = `${Math.round(view.fraction * 100)}%`;
    bar.setAttribute('role', 'progressbar');
    bar.setAttribute('aria-valuemin', String(view.from));
    bar.setAttribute('aria-valuemax', String(view.next ?? view.skillPoints));
    bar.setAttribute('aria-valuenow', String(view.skillPoints));
    const n = (v: number): string => v.toLocaleString('en-US');
    const progress = el('div', 'pw-pc-progress', view.next === null || view.nextRankLabel === null
      ? el('span', '', `${n(view.skillPoints)} skill points · the top rank`)
      : el('span', '', el('b', '', n(view.skillPoints)), ` of ${n(view.next)} skill points to ${view.nextRankLabel}`));
    const levels = view.sets.map((set) => {
      const taken = set.cells.find((c) => c.phase === 'owned');
      const note = !set.open ? `Opens at ${opensAt(set)}` : taken !== undefined ? null : set.cells.some((c) => c.phase === 'available') ? 'Choose one' : null;
      const lvl = el('section', `pw-lvl${set.open ? '' : ' closed'}${taken !== undefined ? ' taken' : ''}`, el('div', 'pw-lvl-head', el('h3', 'pw-lvl-name', `Level ${set.level}`), ...(note === null ? [] : [el('span', 'pw-lvl-note', note)])));
      lvl.dataset.level = String(set.level);
      const cards = el('div', 'pw-lvl-cards');
      set.cells.forEach((c, i) => {
        if (i > 0) cards.append(el('div', 'pw-or', el('span', '', 'or')));
        cards.append(this.card(c, set));
      });
      lvl.append(cards);
      return lvl;
    });
    return [head, el('div', 'pw-pc-rank', progress, bar), ...levels];
  }

  private card(c: PromotionCell, set: PromotionSet): HTMLElement {
    const b = el('button', `pw-card phase-${c.phase}`) as HTMLButtonElement;
    b.type = 'button';
    b.dataset.science = c.science;
    b.dataset.phase = c.phase;
    b.title = cardTip(c, set);
    if (!c.enabled) b.setAttribute('aria-disabled', 'true');
    const body = el('div', 'pw-card-body', el('div', 'pw-card-name', c.label.text));
    if (c.tooltip !== null && c.tooltip !== '') body.append(el('div', 'pw-card-desc', sentence(c.tooltip)));
    const st = cardState(c);
    if (st !== null) {
      const line = el('div', `pw-card-state tone-${st.tone}`);
      if (st.tag !== null) line.append(el('span', 'pw-card-tag', st.tag));
      if (st.text !== null) line.append(el('span', 'pw-card-why', st.text));
      body.append(line);
    }
    b.append(this.tile(c.image, c.label.text, 'pw-card-art'), body);
    b.addEventListener('click', () => { if (c.enabled) this.h.onScience(c); });
    return b;
  }

  // ── timers, badge, targeting ─────────────────────────────────────────────────────────────────────────────────────

  setTimers(rows: readonly TimerRow[]): void {
    this.timers = [...rows];
    this.paintTimers();
  }

  /** The no-rush countdown ("4:12") as the first row of the timer list; null takes it down. */
  setNoRush(text: string | null): void {
    if (text === this.noRushText) return;
    this.noRushText = text;
    this.paintTimers();
  }

  /**
   * The domination countdown (ways to win) as the first row of the timer list, above everything else there: "Your side holds every objective 2:41" in the friend's colour or
   * "Enemy holds every objective 2:41" in the foe's, with a rule along its foot that fills as the hold runs. Null takes it down.
   */
  setObjectives(t: ObjectiveTally | null): void {
    if (t?.held === this.tally?.held && t?.total === this.tally?.total) return;
    this.tally = t;
    this.paintTimers();
  }

  setDomination(row: DominationRow | null): void {
    const d = this.domination;
    if (row === d || (row !== null && d !== null && row.text === d.text && row.ours === d.ours && Math.round(row.progress * 200) === Math.round(d.progress * 200))) return;
    this.domination = row;
    this.paintTimers();
  }

  private paintTimers(): void {
    const rows = this.timers;
    const dom = this.domination;
    const tally = dom === null ? this.tally : null; // a running hold says it better
    const key = JSON.stringify([tally, this.noRushText, dom === null ? null : [dom.text, dom.ours, Math.round(dom.progress * 200)], rows.map((r) => [r.player, r.source, r.text, r.note])]);
    if (key === this.timerKey) return;
    this.timerKey = key;
    this.timerList.hidden = rows.length === 0 && this.noRushText === null && dom === null && tally === null;
    const noRush = this.noRushText === null ? [] : [el('div', 'pw-timer own norush', el('span', 'pw-timer-name', 'No rush'), el('span', 'pw-timer-time', this.noRushText), el('span', 'pw-timer-note', 'Enemy bases won’t attack yet'))];
    const hold = dom !== null ? [dominationRowEl(dom)] : tally !== null ? [tallyRowEl(tally)] : [];
    this.timerList.replaceChildren(...hold, ...noRush, ...rows.map((r) => {
      const row = el('div', `pw-timer ${r.own ? 'own' : 'enemy'}${r.ready ? ' ready' : ''}${r.paused ? (r.unpowered ? ' unpowered' : ' disabled') : ''}`, el('span', 'pw-timer-name', `${r.own ? '' : 'Enemy '}${r.label}`), el('span', 'pw-timer-time', r.text));
      if (r.note !== null) row.append(el('span', 'pw-timer-note', r.note));
      row.dataset.source = String(r.source);
      return row;
    }));
  }

  setBadge(b: PlanBadge | null): void {
    this.badge.hidden = b === null;
    this.badge.textContent = b === null ? '' : `Plan: ${b.label}`;
    this.badge.dataset.plan = b?.plan ?? '';
  }

  /** The targeting ring, as screen points of the projected circle; null hides it. */
  showRing(points: readonly { x: number; y: number }[] | null, valid: boolean): void {
    if (points === null || points.length < 3) { this.svg.style.display = 'none'; this.ringPoly.setAttribute('points', ''); return; }
    this.svg.style.display = 'block';
    this.ringPoly.setAttribute('points', points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' '));
    this.ringPoly.setAttribute('class', valid ? 'pw-ring valid' : 'pw-ring invalid');
  }

  get ringShown(): boolean { return this.svg.style.display !== 'none'; }
  get ringValid(): boolean { return this.ringPoly.getAttribute('class')?.includes('invalid') === false; }

  setBanner(text: string | null): void {
    this.banner.hidden = text === null;
    this.banner.textContent = text ?? '';
  }
}
