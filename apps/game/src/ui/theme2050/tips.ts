// The first-time tip cards in a game (2050 review step 6, H3). `TipsModel` (packages/client/src/ui/tipsModel.ts) decides which card an event or a start earns, once per browser profile;
// this draws it with H2's help card (helpView.ts), words from content/help/u2050/cards.md, and links it to its Field Manual topic. One card shows at a time; a card that comes
// while another is up waits its turn. Reads events only.
import type { HelpBook } from '@threat-command/client/ui/helpModel';
import { TIP_IDS, TipsModel, tipOf } from '@threat-command/client/ui/tipsModel';
import type { TipId, TipStore } from '@threat-command/client/ui/tipsModel';
import type { SimEvent } from '@threat-command/sim';
import { button, h } from './dom';
import { helpCard } from './helpView';

/** What the layer keeps between visits (settings.ts holds it in the browser). */
export interface TipsMemory {
  loadSeen(): string[];
  saveSeen(ids: readonly string[]): void;
  loadOn(): boolean;
  saveOn(on: boolean): void;
}

export interface TipsDeps {
  memory: TipsMemory;
  /** The help book (made with the keys in force). */
  book(): Promise<HelpBook>;
  /** A card's link or "Field Manual" button. */
  openManual(topic: string): void;
  /** Cards show only while this is true (a game is up); a trigger at any other time is not counted. */
  inGame(): boolean;
  /** The card now on screen, or null when it comes down (the app rings a supply dock while the first one is up). */
  onCard?(id: TipId | null): void;
}

export class Tips {
  /** The layer the cards go in (the shell puts it in its root). */
  readonly el = h('div', { class: 'sh-tips', id: 'sh-tips', 'aria-live': 'polite' });
  private seen: string[];
  private on: boolean;
  private readonly model: TipsModel;
  private queue: TipId[] = [];
  /** The card on screen (or loading). */
  private current: TipId | null = null;

  constructor(private readonly deps: TipsDeps) {
    this.seen = deps.memory.loadSeen();
    this.on = deps.memory.loadOn();
    const store: TipStore = {
      seen: () => this.seen,
      markSeen: (id) => { this.seen = [...this.seen, id]; deps.memory.saveSeen(this.seen); },
      enabled: () => this.on,
    };
    this.model = new TipsModel(store);
  }

  enabled(): boolean { return this.on; }

  /** The Options switch. Turning tips off drops the card on screen and any waiting. */
  setEnabled(on: boolean): void {
    if (on === this.on) return;
    this.on = on;
    this.deps.memory.saveOn(on);
    if (!on) this.hide();
  }

  /** "Reset tips": every card shows again the next time its trigger happens. */
  reset(): void {
    this.seen = [];
    this.deps.memory.saveSeen(this.seen);
  }

  /** How many of the cards have been shown (the Options line says it). */
  get shownCount(): number { return TIP_IDS.filter((id) => this.seen.includes(id)).length; }

  /** A game event: the card it earns, if any, now or when the one on screen is dismissed. Reads the event only. */
  onEvent(e: SimEvent, viewer: number, ownerOf?: (object: number) => number | undefined): void {
    if (!this.deps.inGame() || tipOf(e, viewer, ownerOf) === null) return;
    for (const id of this.model.feed([e], viewer, ownerOf)) this.enqueue(id);
  }

  /** A trigger that is not an event (the first game start). */
  trigger(id: TipId): void {
    if (!this.deps.inGame()) return;
    const shown = this.model.offer(id);
    if (shown !== null) this.enqueue(shown);
  }

  /** Takes the card down and forgets the waiting ones (a game ended, or tips went off). */
  hide(): void {
    this.queue = [];
    this.current = null;
    this.el.replaceChildren();
    this.deps.onCard?.(null);
  }

  private enqueue(id: TipId): void {
    this.queue.push(id);
    if (this.current === null) void this.next();
  }

  private async next(): Promise<void> {
    const id = this.queue.shift();
    if (id === undefined) return;
    this.current = id;
    const card = (await this.deps.book()).card(id);
    if (this.current !== id) return; // taken down while the book loaded
    if (card === undefined) { this.current = null; void this.next(); return; }
    const done = (): void => { this.current = null; this.el.replaceChildren(); this.deps.onCard?.(null); void this.next(); };
    const openTopic = (topic: string): void => { done(); this.deps.openManual(topic); };
    const actions = [
      ...(card.topic === null ? [] : [button({ label: 'Field Manual', kind: 'ghost', act: 'tip-manual', title: 'Read more about this in the Field Manual (the game pauses)', onClick: () => openTopic(card.topic as string) })]),
      button({ label: 'Got it', kind: 'primary', act: 'tip-dismiss', title: 'Close this tip. It does not show again (Options, Tips turns them all off).', onClick: done }),
    ];
    const el = helpCard({ id: `tip-${id}`, kicker: card.kicker, title: card.title, runs: card.runs, actions, onLink: openTopic });
    el.dataset['tip'] = id;
    this.el.replaceChildren(el);
    this.deps.onCard?.(id);
  }
}
