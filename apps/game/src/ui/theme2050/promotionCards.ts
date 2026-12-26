// The promotion pick on screen (generals P1; docs/plans/2050-generals-build.md section 4 "The pick on screen", review amendment 3). When the person playing reaches a rank and
// holds a point that can buy a card, the cards they can buy now (one to three) slide in at the right edge with the `ui.rankUp` sound. The match keeps running underneath: the
// deck takes no clicks outside its cards and sits clear of the bar, the minimap and the middle of the field. A click or Alt+1..3 buys a card with the ordinary `purchaseScience`
// command and the deck leaves; a second unspent rank waits behind the first and shows after it, lowest rank first. Everything is read from the sim's answers each frame (the
// panel state and the player's rank and points), so a save loaded with a point unspent shows its cards again with no event to replay. Faction-blind: it reads whatever cards
// the ruleset's purchase sets hold.
//
// The logic (`pendingPick`, `PickQueue`, `pickCommand`, `pickKeyOf`) is pure and tested without a DOM; `PromotionCards` only draws it.
import type { ImageRef } from '@threat-command/client/ui/atlas';
import type { CameoBook } from '@threat-command/client/ui/cameoBook';
import { buildPromotion } from '@threat-command/client/ui/promotionModel';
import type { PanelState, PlayerRankFacts, PromotionCell } from '@threat-command/client/ui/promotionModel';
import { h } from './dom';
import './promotionCards.css';

/** The most cards a pick shows (solar.io, 2026-12-12: "pick one of three"). */
export const MAX_CARDS = 3;

export interface PickCard {
  science: string;
  command: string;
  name: string;
  /** What it does, in one sentence, without the cooldown; null when the ruleset gives no text. */
  line: string | null;
  /** "Cooldown 2 minutes" as the card's small print; null when the text names none. */
  cooldown: string | null;
  /** The whole description, for the tooltip. */
  tip: string | null;
  image: ImageRef | null;
  /** The rank whose purchase set holds the card. */
  setRank: number;
}

export interface PendingPick {
  /** The rank this pick belongs to: the lowest rank whose point is still unspent. */
  rank: number;
  rankLabel: string;
  cards: PickCard[];
  /** Picks that will follow this one (a second unspent rank), counting only those that will still have a card to buy. */
  waiting: number;
}

const COOLDOWN = /\s*\.?\s*(Cooldown [^.]+)\.?\s*$/i;

/** A card's description split into what it does and its cooldown ("Kiln units ... drop to zero heat. Cooldown 2 minutes"). Pure. */
export function splitTip(tip: string | null): { line: string | null; cooldown: string | null } {
  const t = tip?.trim() ?? '';
  if (t === '') return { line: null, cooldown: null };
  const m = COOLDOWN.exec(t);
  const body = (m === null ? t : t.slice(0, m.index)).trim();
  const line = body === '' ? null : /[.!?]$/.test(body) ? body : `${body}.`;
  return { line, cooldown: m === null ? null : (m[1] as string) };
}

/**
 * The ranks whose point is still unspent, lowest first: each rank from 2 up grants one purchase point (the 2050 ladder, 0/1/1/1/1), so `points` unspent points belong to the
 * top `points` ranks reached. A point beyond that (granted another way) counts as the lowest rank's. Pure.
 */
export function unspentRanks(rank: number, points: number): number[] {
  const n = Math.max(0, Math.floor(points));
  return Array.from({ length: n }, (_, i) => Math.max(2, Math.min(rank, rank - n + 1 + i)));
}

/**
 * The pick to show now, or null when there is none: no point to spend, or a point that no card can take (an unspendable point is not a pending pick, amendment 3).
 * The pick belongs to the lowest unspent rank; it shows the buyable cards of that rank's purchase set, else of the nearest lower set that still has one (Kiln's ranks 4 and 5
 * take a card passed over earlier), else of the lowest higher set that has one. Buyable is the sim's verdict (`available`), never recomputed. Pure.
 */
export function pendingPick(panel: PanelState, facts: PlayerRankFacts, book: CameoBook): PendingPick | null {
  const ranks = unspentRanks(facts.rank, facts.sciencePurchasePoints);
  if (ranks.length === 0 || panel.purchase.length === 0) return null;
  const view = buildPromotion(panel, facts, book);
  const buyable = view.sets.map((s) => ({ set: s, cells: s.cells.filter((c) => c.phase === 'available') })).filter((s) => s.cells.length > 0);
  if (buyable.length === 0) return null;
  const rank = ranks[0] as number;
  const below = buyable.filter((s) => s.set.rank <= rank).sort((a, b) => b.set.rank - a.set.rank)[0];
  const above = buyable.filter((s) => s.set.rank > rank).sort((a, b) => a.set.rank - b.set.rank)[0];
  const chosen = (below ?? above) as (typeof buyable)[number];
  const cards = chosen.cells.slice(0, MAX_CARDS).map((c) => cardOf(c, chosen.set.rank));
  // after this pick: a choose-one set leaves none of its cards behind; any other leaves the rest. Each further point needs a card left to buy.
  const elsewhere = buyable.filter((s) => s !== chosen).reduce((n, s) => n + s.cells.length, 0);
  const left = elsewhere + (chosen.set.choice ? 0 : chosen.cells.length - 1);
  return { rank, rankLabel: view.sets.find((s) => s.rank === rank)?.rankLabel ?? `Rank ${rank}`, cards, waiting: Math.max(0, Math.min(ranks.length - 1, left)) };
}

function cardOf(c: PromotionCell, setRank: number): PickCard {
  const { line, cooldown } = splitTip(c.tooltip);
  return { science: c.science, command: c.command, name: c.label.text, line, cooldown, tip: c.tooltip, image: c.image, setRank };
}

/** What a pick sends: the ordinary purchase, as the promotion panel's click sends it. Pure. */
export const pickCommand = (player: number, card: Pick<PickCard, 'science'>): { type: 'purchaseScience'; player: number; science: string } =>
  ({ type: 'purchaseScience', player, science: card.science });

/**
 * The card a key picks (0, 1, 2), or null: Alt+1, Alt+2, Alt+3 (Option on a Mac), read from the physical key so a Mac's Option+1 ("¡") counts. The bare digits are the
 * control groups' (recall 1-9, Ctrl sets, Shift adds), so the cards take the one modifier the 2050 keymap leaves free. Pure.
 */
export function pickKeyOf(e: Pick<KeyboardEvent, 'code' | 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey'>): number | null {
  if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return null;
  const m = /^(?:Digit|Numpad)([1-3])$/.exec(e.code);
  return m === null ? null : Number(m[1]) - 1;
}

/** The key's label on a card and in its tooltip. */
export const pickKeyLabel = (i: number): string => `Alt+${i + 1}`;

const keyOfPick = (p: PendingPick): string => `${p.rank}|${p.cards.map((c) => c.science).join(',')}`;

/**
 * How long the deck stays away after a pick while the sim answers, in sim ticks (2 s of match time at 30 ticks a second); past it, a card the sim refused comes back. Counted
 * in ticks, not wall time, so a slow or paused sim never brings back a card it is still buying.
 */
export const ANSWER_TICKS = 60;

/**
 * The deck's state over time (pure): which pick is up, whether it just arrived (slide in; `chime` too unless it is the first look after a start or a load), and the pick in flight.
 * `update` is fed every frame with the pick of the latest answer and the sim's tick (null while no match is live, which resets it).
 */
export class PickQueue {
  private shownKey: string | null = null;
  private seen = false;
  private inFlight: { science: string; at: number } | null = null;

  update(pick: PendingPick | null, tick: number, live = true): { show: PendingPick | null; arrived: boolean; chime: boolean } {
    if (!live) { this.shownKey = null; this.seen = false; this.inFlight = null; return { show: null, arrived: false, chime: false }; }
    const first = !this.seen;
    this.seen = true;
    let quiet = false;
    if (this.inFlight !== null) {
      const still = pick !== null && pick.cards.some((c) => c.science === this.inFlight?.science);
      if (still && tick - this.inFlight.at < ANSWER_TICKS) return { show: null, arrived: false, chime: false };
      this.inFlight = null;
      this.shownKey = null; // whatever shows next slides in again
      quiet = still; // the sim refused the card: the same pick comes back, without a second chime
    }
    if (pick === null) { this.shownKey = null; return { show: null, arrived: false, chime: false }; }
    const key = keyOfPick(pick);
    const arrived = key !== this.shownKey;
    this.shownKey = key;
    return { show: pick, arrived, chime: arrived && !first && !quiet };
  }

  /** The person took card `i` of `pick`: the command to send, or null for no such card. The deck stays away until the sim answers. */
  pick(pick: PendingPick | null, i: number, tick: number): PickCard | null {
    const card = pick?.cards[i];
    if (card === undefined) return null;
    this.inFlight = { science: card.science, at: tick };
    return card;
  }
}

export interface PromotionCardsPorts {
  /** Send the purchase (`pickCommand`). */
  buy(science: string): void;
  /** Play `ui.rankUp`. */
  chime(): void;
}

interface CameoCanvas { canvas(ref: ImageRef): HTMLCanvasElement }

/** The deck on screen: a thin draw of `PickQueue`. Mounted once in the 2050 game (`App.setThemedArt`); fed each frame from the App's render loop. */
export class PromotionCards {
  readonly el: HTMLElement;
  private readonly queue = new PickQueue();
  private current: PendingPick | null = null;
  private memo: { panel: PanelState; rank: number; points: number; pick: PendingPick | null } | null = null;
  private leaving: ReturnType<typeof setTimeout> | null = null;
  private tick = 0;
  private readonly onKey = (e: KeyboardEvent): void => {
    if (this.current === null || this.el.hidden || e.repeat) return;
    const t = e.target;
    if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement) return;
    // the Escape menu and the Field Manual hold every key back before this runs (hud.ts registers first); an open popover menu keeps its keys
    if (document.querySelector('.ed-menu') !== null) return;
    const i = pickKeyOf(e);
    if (i === null || i >= this.current.cards.length) return;
    e.preventDefault();
    e.stopImmediatePropagation(); // Alt+1 is also group 1's recall to the keymap, which ignores Alt
    this.take(i);
  };

  constructor(parent: HTMLElement, private readonly ports: PromotionCardsPorts, private book: CameoBook | null, private images: CameoCanvas | null) {
    this.el = h('aside', { class: 'pc-deck', id: 'pc-deck', hidden: true, 'aria-label': 'Promotion: choose a card', 'aria-live': 'polite' });
    parent.append(this.el);
    window.addEventListener('keydown', this.onKey, { capture: true });
  }

  setArt(book: CameoBook, images: CameoCanvas | null): void { this.book = book; this.images = images; this.memo = null; }

  /** One frame: `panel` and `facts` of the latest answer and the sim's tick, or a null panel while no match is live (the deck goes and the queue forgets). */
  frame(panel: PanelState | null, facts: PlayerRankFacts | undefined, tick: number): void {
    const live = panel !== null && facts !== undefined && this.book !== null;
    this.tick = tick;
    const pick = live ? this.pickOf(panel, facts) : null;
    const step = this.queue.update(pick, tick, live);
    if (step.show === null) { if (this.current !== null) this.leave(); return; }
    if (!step.arrived) {
      // the same cards, but a rank reached since they came in queues another pick behind them: the tag changes, the deck does not slide in again
      if (this.current !== null && step.show.waiting !== this.current.waiting) { this.current = step.show; this.el.querySelector('.pc-head__row')?.replaceChildren(...this.headRow(step.show)); }
      return;
    }
    this.current = step.show;
    this.paint(step.show);
    if (step.chime) this.ports.chime();
  }

  private pickOf(panel: PanelState, facts: PlayerRankFacts): PendingPick | null {
    const m = this.memo;
    if (m !== null && m.panel === panel && m.rank === facts.rank && m.points === facts.sciencePurchasePoints) return m.pick;
    const pick = pendingPick(panel, facts, this.book as CameoBook);
    this.memo = { panel, rank: facts.rank, points: facts.sciencePurchasePoints, pick };
    return pick;
  }

  /** Buy card `i` of the pick on screen. */
  take(i: number): void {
    const card = this.queue.pick(this.current, i, this.tick);
    if (card === null) return;
    this.ports.buy(card.science);
    this.el.querySelector<HTMLElement>(`[data-science="${CSS.escape(card.science)}"]`)?.classList.add('pc-card--taken');
    this.leave();
  }

  private paint(p: PendingPick): void {
    if (this.leaving !== null) { clearTimeout(this.leaving); this.leaving = null; }
    // the faction of the person playing, as the bar wears it (hud.ts `setFaction`)
    const faction = this.el.parentElement?.querySelector<HTMLElement>('.controlbar')?.dataset.faction;
    if (faction === undefined) delete this.el.dataset.faction; else this.el.dataset.faction = faction;
    const head = h('header', { class: 'pc-head' },
      h('div', { class: 'pc-head__row' }, ...this.headRow(p)),
      h('h2', { class: 'pc-title', text: p.rankLabel }),
      h('p', { class: 'pc-sub', text: p.cards.length === 1 ? 'One card to take. The match keeps running.' : 'Choose one. The match keeps running.' }));
    const cards = p.cards.map((c, i) => {
      const art = h('span', { class: 'pc-art', 'aria-hidden': 'true' });
      if (c.image !== null && this.images !== null) art.append(this.images.canvas(c.image));
      else art.append(h('span', { class: 'pc-art__ph', text: c.name.slice(0, 1) }));
      const b = h('button', {
        type: 'button', class: 'pc-card', 'data-science': c.science, 'data-act': `promotion-pick-${i + 1}`, 'data-key': pickKeyLabel(i), 'data-tip-side': 'left',
        title: `Take ${c.name}${c.tip !== null && c.tip !== '' ? `: ${c.tip}` : ''}. Costs one purchase point.`,
        style: `--pc-i:${i}`, onclick: () => this.take(i),
      },
      art,
      h('span', { class: 'pc-body' },
        h('span', { class: 'pc-name', text: c.name }),
        c.line === null ? null : h('span', { class: 'pc-line', text: c.line }),
        h('span', { class: 'pc-foot' }, h('kbd', { class: 'pc-key', text: pickKeyLabel(i) }), c.cooldown === null ? null : h('span', { class: 'pc-cool', text: c.cooldown }))));
      return b;
    });
    this.el.replaceChildren(head, ...cards);
    this.el.classList.remove('pc-deck--out');
    this.el.hidden = false;
    // restart the slide-in for a pick that replaces one on screen
    this.el.classList.remove('pc-deck--in');
    void this.el.offsetWidth;
    this.el.classList.add('pc-deck--in');
  }

  private headRow(p: PendingPick): HTMLElement[] {
    const kicker = h('span', { class: 'pc-kicker', text: 'Promotion' });
    if (p.waiting === 0) return [kicker];
    return [kicker, h('span', { class: 'pc-waiting', title: 'Another rank\'s pick waits behind this one. It shows when you choose here.', text: `${p.waiting} more waiting` })];
  }

  private leave(): void {
    this.current = null;
    if (this.el.hidden || this.leaving !== null) return;
    this.el.classList.remove('pc-deck--in');
    this.el.classList.add('pc-deck--out');
    this.leaving = setTimeout(() => { this.leaving = null; this.el.hidden = true; this.el.classList.remove('pc-deck--out'); this.el.replaceChildren(); }, 180);
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKey, { capture: true });
    if (this.leaving !== null) clearTimeout(this.leaving);
    this.el.remove();
  }
}
