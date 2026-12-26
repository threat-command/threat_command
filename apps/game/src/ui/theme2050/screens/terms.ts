// The first-run terms (solar.io's app standard: the disclaimer is shown on first run and linked from Help). The first time a browser opens the 2050 game's main menu, the Field Manual's
// "About and terms" page (content/help/u2050/about.md, the one text) covers it in a dialog with one button, Accept and continue. Accepting is kept in the browser (settings.ts
// `gen.settings.terms.accepted`), so it shows once; the page stays in the Field Manual and behind the main menu's "About and terms".
// Not shown: a link that starts a game at once (`mapseed=`, `mapcore=`, `scenario=` ..., index.ts `DIRECT_START`) never reaches the menu, and a page with `qa=` is automated QA (the
// video captures open the menu on a fresh browser profile and click its items). Escape does not close it: the button is the way on.
import type { HelpBook, HelpTopic } from '@threat-command/client/ui/helpModel';
import { h } from '../dom';
import { sectionsEl } from '../helpView';
import { TERMS_VERSION } from '../../../termsAccepted';

/** The help topic the dialog shows (content/help/u2050/about.md). */
export const TERMS_TOPIC = 'about';
export { TERMS_VERSION };

/**
 * Whether the page shows the terms now: it opens the main menu (not a direct start), it is not automated QA (`qa=`), and this browser has not accepted this version.
 * `accepted` is what the browser keeps (null: nothing, or storage blocked, which shows it on every visit rather than never).
 */
export function termsDue(o: { opensMenu: boolean; params: URLSearchParams; accepted: string | null }): boolean {
  return o.opensMenu && !o.params.has('qa') && o.accepted !== TERMS_VERSION;
}

export class TermsScreen {
  readonly el: HTMLElement;
  isOpen = false;
  private readonly title = h('h1', { class: 'sh-terms__title', id: 'sh-terms-title', text: 'About and terms' });
  /** The page's text; it scrolls on its own and takes the focus first, so the keys scroll it and Tab reaches the button. */
  private readonly body = h('div', { class: 'sh-terms__body', id: 'sh-terms-body', tabindex: '0', role: 'region', 'aria-label': 'About and terms' });
  readonly acceptBtn: HTMLButtonElement;
  /** The screens made inert while the dialog is up (given back on accept). */
  private behind: HTMLElement[] = [];

  /** `onAccept`: the player accepted (the shell keeps it and gives the menu the focus back). */
  constructor(private readonly onAccept: () => void) {
    this.acceptBtn = h('button', {
      type: 'button', class: 'sh-btn sh-btn--primary sh-btn--lg sh-terms__accept', 'data-act': 'terms-accept',
      title: 'Accept these terms and go on to the game. This shows once; it stays in the Field Manual under About and terms.', onclick: () => this.accept(),
    }, 'Accept and continue');
    this.el = h('section', { class: 'sh-terms', id: 'sh-terms', hidden: true, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'sh-terms-title' },
      h('div', { class: 'sh-terms__panel' },
        h('header', { class: 'sh-terms__head' }, h('div', { class: 'sh-kicker', text: 'Before you play' }), this.title),
        this.body,
        h('footer', { class: 'sh-terms__foot' },
          h('p', { class: 'sh-terms__note', text: 'You can read this again any time: Field Manual, About and terms.' }),
          this.acceptBtn)));
    // Escape is the menus' way back; here there is nowhere to go back to
    this.el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); } });
  }

  /**
   * Shows the page from the help book over `behind` (made inert meanwhile, so neither the pointer nor Tab reaches the menu). False, and nothing shown, when the book or its page
   * cannot be read: a game is never locked behind a text that failed to load (it shows on the next visit).
   */
  async open(book: Promise<HelpBook>, behind: readonly HTMLElement[]): Promise<boolean> {
    let topic: HelpTopic | undefined;
    try { topic = (await book).topic(TERMS_TOPIC); } catch { return false; }
    if (topic === undefined) return false;
    this.title.textContent = topic.title;
    // a link in the text (none today) has nowhere to go from here: the manual is behind the dialog
    this.body.replaceChildren(...sectionsEl(topic, { onLink: () => undefined }));
    this.behind = behind.filter((e) => e !== this.el && e.inert !== true);
    for (const e of this.behind) e.inert = true;
    this.isOpen = true;
    this.el.hidden = false;
    this.body.scrollTop = 0;
    this.body.focus({ preventScroll: true });
    return true;
  }

  private accept(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.el.hidden = true;
    for (const e of this.behind) e.inert = false;
    this.behind = [];
    this.onAccept();
  }
}
