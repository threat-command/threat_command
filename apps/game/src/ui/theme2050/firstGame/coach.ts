// The guided first game's coach panel (docs/plans/first-game.md section 3): one step's card, built from the help card the tips use (`helpCard`, words from
// content/help/u2050/first-game.md), in one plate with a step header: "Step n of 9", a square per step (the theme's lamp: done, now, to come) and Hide. A step that needs a
// selection first says so in a band between the header and the card, the one thing to do right now. The card's foot has the Field Manual and End guidance as quiet links and Start
// as the one strong button. Hide folds it all to a pill that keeps the step and what it asks (its title, or the selection it needs first) in view. It is `CoachView` (guide.ts) that the guide talks to, so this class can be
// replaced without touching the guide. The element carries `data-step` and `data-steps-done`.
import type { HelpBook } from '@threat-command/client/ui/helpModel';
import { button, h } from '../dom';
import { helpCard } from '../helpView';
import type { CoachStepView, CoachView } from './guide';

export interface CoachActions {
  /** The help book (made with the keys in force). */
  book(): Promise<HelpBook>;
  /** Start on the welcome card. */
  onStart(): void;
  /** End guidance. */
  onEnd(): void;
  /** The Field Manual's link of the step's topic. */
  onManual(topic: string): void;
}

export class CoachPanel implements CoachView {
  /** The layer the panel goes in (the shell puts it in its root, where the tip cards go). */
  readonly el = h('div', { class: 'sh-coach', id: 'sh-coach', 'aria-live': 'polite' });
  private current: CoachStepView | null = null;
  private collapsed = false;
  /** Bumped by every paint, so a card whose book was still loading when the step moved on is dropped. */
  private paintId = 0;
  /** The last book read, so the pill can name its step's title at once (titles carry no keys, so a book from before a key change still names them right). */
  private lastBook: HelpBook | null = null;

  constructor(private readonly act: CoachActions) { this.el.hidden = true; }

  show(step: CoachStepView): void {
    this.current = step;
    this.el.dataset['step'] = step.id;
    this.el.dataset['stepsDone'] = String(step.index);
    this.el.hidden = false;
    void this.paint();
  }

  collapse(): void {
    if (this.current === null) return;
    this.collapsed = true;
    void this.paint();
  }

  hide(): void {
    this.paintId++;
    this.el.hidden = true;
    this.el.replaceChildren();
    this.current = null;
    this.collapsed = false;
  }

  private expand(): void {
    this.collapsed = false;
    void this.paint();
  }

  private label(s: CoachStepView): string { return `Step ${Math.min(s.index + 1, s.total)} of ${s.total}`; }

  /** A square per step: the ones done filled, the one now lit, the rest hollow. The label beside it says the same in words, so the squares are hidden from a screen reader. */
  private pips(s: CoachStepView): HTMLElement {
    return h('span', { class: 'sh-coach__pips', 'aria-hidden': 'true' },
      ...Array.from({ length: s.total }, (_, i) => h('i', { class: 'sh-coach__pip', 'data-state': i < s.index ? 'done' : i === s.index ? 'now' : 'next' })));
  }

  private async paint(): Promise<void> {
    const s = this.current;
    if (s === null) return;
    const id = ++this.paintId;
    if (this.collapsed) {
      // what the step asks now: the selection it needs first, else its title
      const title = s.selectFirst !== null ? `Select your ${s.selectFirst} first` : s.card === null ? undefined : this.lastBook?.card(s.card)?.title;
      this.el.dataset['view'] = 'pill';
      this.el.replaceChildren(h('button', { type: 'button', class: 'sh-coach__pill', 'data-act': 'coach-pill', title: 'Open the guide for this step again', onclick: () => this.expand() },
        h('span', { class: 'sh-coach__step', text: this.label(s) }),
        this.pips(s),
        title === undefined ? null : h('span', { class: `sh-coach__pilltitle${s.selectFirst !== null ? ' sh-coach__pilltitle--select' : ''}`, text: title }),
        h('span', { class: 'sh-coach__open', text: 'Show' })));
      return;
    }
    const book = s.card === null ? null : await this.act.book();
    if (id !== this.paintId) return;
    if (book !== null) this.lastBook = book;
    const card = s.card === null ? undefined : book?.card(s.card);
    const manual = card?.topic ?? null;
    const head = h('div', { class: 'sh-coach__head' },
      h('span', { class: 'sh-coach__step', text: this.label(s) }),
      this.pips(s),
      button({ label: 'Hide', kind: 'ghost', act: 'coach-hide', title: 'Fold the guide to a small "Step n of 9" tab. Click the tab to open it again.', onClick: () => this.collapse() }));
    // the one thing to do before the step's buttons can show: select the object it needs, which the map rings
    const select = s.selectFirst === null ? null : h('p', { class: 'sh-coach__select' }, h('strong', { text: `Select your ${s.selectFirst} first.` }), ' ', h('span', { text: 'It is ringed on the map.' }));
    this.el.dataset['view'] = 'card';
    // a step with no card (the last one) shows only its header
    if (card === undefined) { this.el.replaceChildren(h('div', { class: 'sh-coach__panel' }, head, select)); return; }
    const actions = [
      ...(manual === null ? [] : [button({ label: 'Field Manual', kind: 'ghost', act: 'coach-manual', title: 'Read more about this in the Field Manual (the game pauses)', onClick: () => this.act.onManual(manual) })]),
      button({ label: 'End guidance', kind: 'ghost', act: 'coach-end', title: 'Turn the guide off and carry on as a plain skirmish', onClick: () => this.act.onEnd() }),
      ...(s.id === 'welcome' ? [button({ label: 'Start', kind: 'primary', act: 'coach-start', title: 'Start the guided game', onClick: () => this.act.onStart() })] : []),
    ];
    const body = helpCard({ id: `coach-${s.id}`, kicker: card.kicker, title: card.title, runs: card.runs, actions, onLink: (t) => this.act.onManual(t) });
    this.el.replaceChildren(h('div', { class: 'sh-coach__panel' }, head, select, body));
  }
}
