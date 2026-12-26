// The Field Manual (2050 review step 6, H2): the help book as a screen. The topic list at the left (numbered as the main menu is, the faction pages under Factions with their
// lamps), the page at the right, Previous and Next under it. Opened from the main menu, from the Escape menu, and with F1 in a game (the shell pauses the game and resumes it on
// close); `open({ topic })` opens at a topic (H3's tips link here). On a phone-sized screen it is one column: the list, then a page with a way back to the list.
// The book comes from the shell, made with the keys in force, so the Controls page names the player's own keys. Escape and F1 close it.
import type { HelpBook, HelpTopic } from '@threat-command/client/ui/helpModel';
import { manualIndex, readingOrder } from '@threat-command/client/ui/helpLayout';
import { h } from '../dom';
import { emblem, glyph } from '../glyphs';
import { FACTION_KEYS } from '../factions';
import type { FactionKey } from '../factions';
import { keysEl, pageEl } from '../helpView';
import { ICONS, artUrl } from '../icons';
import { setTip } from '../../tooltip';

export interface ManualOpen {
  /** The topic to open at; the first topic when absent or unknown. */
  topic?: string;
  /** Runs when the manual closes (Close, Escape, F1). */
  onClose(): void;
}

/**
 * The picture of a rules object for a page entry: its 512 px render icon (the 256 px one when the build has no larger), found through the theme's icon index; null when the
 * index or the build has none.
 */
export async function entryPicture(id: string, icons: Readonly<Record<string, string>> = ICONS): Promise<string | null> {
  const art = icons[id];
  if (art === undefined) return null;
  return (await artUrl('portrait', art)) ?? artUrl('icon', art);
}

/** The faction a topic is the page of (`factions/argent`), or null. */
export function factionOfTopic(id: string): FactionKey | null {
  const slug = id.startsWith('factions/') ? id.slice('factions/'.length) : '';
  return (FACTION_KEYS as readonly string[]).includes(slug) ? (slug as FactionKey) : null;
}

export class ManualScreen {
  readonly el: HTMLElement;
  isOpen = false;
  /** The topic on the page. */
  topicId: string | null = null;
  private book: HelpBook | null = null;
  private onClose: () => void = () => undefined;
  private readonly nav = h('ol', { class: 'sh-man__list' });
  private readonly page = h('article', { class: 'sh-man__page', id: 'sh-manual-page', tabindex: '-1' });
  private readonly jump = h('nav', { class: 'sh-man__jump', 'aria-label': 'On this page' });
  private readonly body = h('div', { class: 'sh-man__pagebody' });
  private readonly foot = h('footer', { class: 'sh-man__pagefoot' });
  private readonly keyHint = h('p', { class: 'sh-man__hint' });
  private readonly buttons = new Map<string, HTMLButtonElement>();
  private readonly onKey = (e: KeyboardEvent): void => this.key(e);
  /** The key that opens and closes the manual in a game (`F1`), shown in the list's foot; null: none bound. */
  private manualKey: string | null = null;
  private readonly closeBtn: HTMLButtonElement;

  /** `isManualKey`: whether a key press is the manual's own key (it closes the manual, as it opened it). */
  constructor(private readonly isManualKey: (e: KeyboardEvent) => boolean = (e) => e.key === 'F1') {
    const close = h('button', { type: 'button', class: 'sh-man__close', 'data-act': 'manual-close', title: 'Close the Field Manual', 'data-key': 'Esc', onclick: () => this.close() }, glyph('close', 18), h('span', { text: 'Close' }), h('kbd', { text: 'Esc' }));
    this.closeBtn = close;
    const head = h('header', { class: 'sh-man__head' },
      h('div', { class: 'sh-man__titles' }, h('div', { class: 'sh-kicker', text: 'Help' }), h('h1', { class: 'sh-man__title', id: 'sh-manual-title' }, glyph('manual', 26), h('span', { text: 'Field Manual' }))),
      close);
    const side = h('div', { class: 'sh-man__side' }, h('nav', { class: 'sh-man__nav', 'aria-label': 'Topics' }, this.nav), this.keyHint);
    this.page.append(
      h('button', { type: 'button', class: 'sh-man__totopics', 'data-act': 'manual-topics', title: 'Back to the list of topics', onclick: () => this.toList() }, glyph('back', 16), h('span', { text: 'All topics' })),
      this.body, this.foot);
    this.el = h('div', { class: 'sh-man', id: 'sh-manual', hidden: true, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'sh-manual-title', 'data-view': 'page' },
      h('div', { class: 'sh-man__panel' }, head, h('div', { class: 'sh-man__cols' }, side, this.page)));
  }

  /** Opens on a book (made by the shell with the keys in force). While the book loads the page says so. */
  async open(book: Promise<HelpBook>, o: ManualOpen, manualKey: string | null = null): Promise<void> {
    this.onClose = o.onClose;
    this.manualKey = manualKey;
    setTip(this.closeBtn, 'Close the Field Manual', manualKey === null || manualKey === 'Esc' ? 'Esc' : `Esc or ${manualKey}`);
    this.isOpen = true;
    this.el.hidden = false;
    this.el.dataset.view = o.topic === undefined ? 'list' : 'page';
    window.addEventListener('keydown', this.onKey, { capture: true });
    if (this.book === null) this.body.replaceChildren(h('p', { class: 'sh-man__loading', text: 'Loading the manual…' }));
    let b: HelpBook;
    try { b = await book; } catch (e) {
      this.body.replaceChildren(h('p', { class: 'sh-man__loading', text: `The manual cannot be read: ${e instanceof Error ? e.message : String(e)}` }));
      return;
    }
    if (!this.isOpen) return;
    this.book = b;
    this.paintList();
    this.paintHint();
    const first = b.topics().find((t) => t.group === null)?.id ?? null;
    const at = o.topic !== undefined && b.topic(o.topic) !== undefined ? o.topic : null;
    // at a topic: its page; otherwise the first topic's page beside the list (one column: the list)
    this.show(at ?? first, at !== null);
    if (at === null) { this.el.dataset.view = 'list'; this.buttons.get(this.topicId ?? '')?.focus({ preventScroll: true }); }
  }

  /** Closes and runs the opener's `onClose`. */
  close(): void {
    if (!this.dismiss()) return;
    this.onClose();
  }

  /** Closes without `onClose` (the shell moved on: a game ended, the menu came back). True when it was open. */
  dismiss(): boolean {
    if (!this.isOpen) return false;
    this.isOpen = false;
    this.el.hidden = true;
    window.removeEventListener('keydown', this.onKey, { capture: true });
    return true;
  }

  /** Shows a topic. `focusPage`: the page takes the focus (a link, Previous and Next, a choice in the list on a phone). */
  show(id: string | null, focusPage = true): void {
    const t = id === null ? undefined : this.book?.topic(id);
    if (t === undefined || this.book === null) return;
    this.topicId = t.id;
    for (const [tid, b] of this.buttons) { if (tid === t.id) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); }
    const f = factionOfTopic(t.id);
    const parent = t.group === null ? null : this.book.topic(t.group) ?? null;
    const part = pageEl(t, {
      onLink: (topic) => { this.show(topic); },
      picture: (id) => entryPicture(id),
      kicker: parent === null ? `${String(this.numberOf(t.id)).padStart(2, '0')}` : parent.title,
      ...(f === null ? {} : { lead: emblem(f, 22) }),
    });
    if (f !== null) part.el.dataset.faction = f; else delete part.el.dataset.faction;
    this.jump.replaceChildren(...(part.sections.length < 3 ? [] : [h('span', { class: 'sh-label', text: 'On this page' }), ...part.sections.map((s) =>
      h('button', { type: 'button', class: 'sh-man__jumpto', 'data-jump': s.id, title: `Scroll to "${s.title}" on this page`, onclick: () => this.scrollTo(s.id) }, s.title))]));
    const head = part.el.querySelector('.sh-hpage__head');
    if (head !== null && part.sections.length >= 3) head.append(this.jump); else this.jump.remove();
    this.body.replaceChildren(part.el);
    this.paintFoot(t);
    this.page.scrollTop = 0;
    this.el.dataset.view = 'page';
    if (focusPage) (part.el.querySelector('.sh-hpage__title') as HTMLElement | null)?.focus({ preventScroll: true });
  }

  /** On a phone-sized screen: back to the list (the page's All topics). */
  toList(): void {
    this.el.dataset.view = 'list';
    this.buttons.get(this.topicId ?? '')?.focus({ preventScroll: true });
  }

  /** The number a top-level topic has in the list (1 for the first). */
  private numberOf(id: string): number {
    const index = this.book === null ? [] : manualIndex(this.book.topics());
    return index.findIndex((e) => e.topic.id === id) + 1;
  }

  private scrollTo(id: string): void {
    const target = this.page.querySelector(`#help-${id}`) ?? null;
    if (target === null) return;
    (target as HTMLElement).scrollIntoView?.({ block: 'start', behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true ? 'auto' : 'smooth' });
  }

  private paintList(): void {
    if (this.book === null) return;
    this.buttons.clear();
    const item = (t: HelpTopic, n: number | null): HTMLLIElement => {
      const f = factionOfTopic(t.id);
      const b = h('button', { type: 'button', class: `sh-man__topic${n === null ? ' sh-man__topic--child' : ''}`, 'data-topic': t.id, 'data-act': `manual-topic-${t.id}`, title: `Open the page "${t.title}"`, onclick: () => this.show(t.id) },
        n === null ? h('span', { class: 'sh-lamp', 'aria-hidden': 'true' }) : h('span', { class: 'sh-man__n', text: String(n).padStart(2, '0') }),
        h('span', { class: 'sh-man__tname', text: t.title }),
        h('span', { class: 'sh-man__go', 'aria-hidden': 'true' }, glyph('next', 14)));
      if (f !== null) b.dataset.faction = f;
      this.buttons.set(t.id, b);
      return h('li', {}, b);
    };
    this.nav.replaceChildren(...manualIndex(this.book.topics()).map((e, i) => {
      const li = item(e.topic, i + 1);
      if (e.children.length > 0) li.append(h('ol', { class: 'sh-man__sub', 'aria-label': e.topic.title }, ...e.children.map((c) => item(c, null))));
      return li;
    }));
  }

  private paintHint(): void {
    this.keyHint.replaceChildren(...(this.manualKey === null ? [] : ['In a game, ', keysEl(this.manualKey), ' opens this manual and pauses the game.']));
    this.keyHint.hidden = this.manualKey === null;
  }

  /** Previous and Next, in reading order. */
  private paintFoot(t: HelpTopic): void {
    const order = this.book === null ? [] : readingOrder(this.book.topics());
    const at = order.findIndex((x) => x.id === t.id);
    const step = (to: HelpTopic | undefined, dir: 'prev' | 'next'): HTMLElement => (to === undefined ? h('span', {}) :
      h('button', { type: 'button', class: `sh-man__step sh-man__step--${dir}`, 'data-act': `manual-${dir}`, title: `${dir === 'prev' ? 'The page before' : 'The next page'}: ${to.title}`, onclick: () => this.show(to.id) },
        h('span', { class: 'sh-label', text: dir === 'prev' ? 'Previous' : 'Next' }),
        h('span', { class: 'sh-man__steptitle' }, dir === 'prev' ? glyph('back', 16) : null, h('span', { text: to.title }), dir === 'next' ? glyph('next', 16) : null)));
    this.foot.replaceChildren(step(order[at - 1], 'prev'), step(order[at + 1], 'next'));
  }

  /** Escape and the manual's own key close it; the arrows move through the list while it has the focus. */
  private key(e: KeyboardEvent): void {
    if (!this.isOpen) return;
    if (e.key === 'Escape' || this.isManualKey(e)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) this.close();
      return;
    }
    const list = [...this.buttons.values()];
    const at = list.indexOf(document.activeElement as HTMLButtonElement);
    if (at >= 0 && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      list[(at + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length]?.focus();
    }
  }
}
