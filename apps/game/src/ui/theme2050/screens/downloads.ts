// How the player wants the game's files: asked once, after the terms, in a dialog over the main menu (content/downloadChoice.ts keeps the answer). Two answers side by side, each a card
// with its one button: download everything now, which keeps going behind the menu and the game, or download as you play. The size is the release's own (content/coreBoot.ts
// `downloadFacts`), less what this browser already has. Nothing of it is fetched while the question is open. The main menu's download line changes the answer later.
import { h } from '../dom';
import { sizeText, timeAtText } from '../../../content/releaseSize';
import type { DownloadFacts } from '../../../content/coreBoot';
import type { DownloadChoice } from '../../../content/downloadChoice';

export const ALL_LABEL = 'Download everything now';
export const PLAY_LABEL = 'Download as I play';

export class DownloadScreen {
  readonly el: HTMLElement;
  isOpen = false;
  private readonly lead = h('p', { class: 'sh-dl__lead', id: 'sh-dl-lead' });
  private readonly time = h('p', { class: 'sh-dl__line' });
  private readonly allBtn: HTMLButtonElement;
  private readonly playBtn: HTMLButtonElement;
  private behind: HTMLElement[] = [];
  private answer: ((c: DownloadChoice) => void) | null = null;

  constructor() {
    this.allBtn = h('button', { type: 'button', class: 'sh-btn sh-btn--primary sh-btn--lg', 'data-act': 'downloads-all', title: 'Fetch all of the game\'s art and sound now, in the background', onclick: () => this.choose('all') }, ALL_LABEL);
    this.playBtn = h('button', { type: 'button', class: 'sh-btn sh-btn--lg', 'data-act': 'downloads-play', title: 'Fetch only what each match needs, when it needs it', onclick: () => this.choose('play') }, PLAY_LABEL);
    this.el = h('section', { class: 'sh-terms sh-dl', id: 'sh-downloads', hidden: true, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'sh-dl-title', 'aria-describedby': 'sh-dl-lead' },
      h('div', { class: 'sh-terms__panel sh-dl__panel' },
        h('header', { class: 'sh-terms__head' }, h('div', { class: 'sh-kicker', text: 'Before you play' }), h('h1', { class: 'sh-terms__title', id: 'sh-dl-title', text: 'Game files' }), this.lead),
        h('div', { class: 'sh-dl__choices' },
          h('div', { class: 'sh-dl__choice' },
            h('h2', { class: 'sh-dl__name', text: 'All at once' }),
            this.time,
            h('p', { class: 'sh-dl__line', text: 'It runs in the background, so you can play while it does. Matches then start fast.' }),
            this.allBtn),
          h('div', { class: 'sh-dl__choice' },
            h('h2', { class: 'sh-dl__name', text: 'A match at a time' }),
            h('p', { class: 'sh-dl__line', text: 'Best on a slow or metered connection.' }),
            h('p', { class: 'sh-dl__line', text: 'Each match fetches the armies in it, and its loading screen shows how much. The first ones take longer to start.' }),
            this.playBtn)),
        h('footer', { class: 'sh-terms__foot' }, h('p', { class: 'sh-terms__note', text: 'Change this any time at the foot of the main menu. Options can delete the files again.' }))));
    // as with the terms: Escape is the menus' way back, and one of the two buttons is the way on
    this.el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); } });
  }

  /** Asks over `behind` (made inert meanwhile). `saver`: the browser is set to save data, so downloading as you play takes the focus. */
  ask(facts: DownloadFacts, behind: readonly HTMLElement[], saver = false): Promise<DownloadChoice> {
    const size = sizeText(facts.missing);
    this.lead.textContent = facts.missing < facts.total
      ? `This browser still needs ${size} of the game's ${sizeText(facts.total)} of art and sound. Files are kept, so each one downloads once.`
      : `The game's art and sound are ${size}. This browser keeps them, so each file downloads once.`;
    this.time.textContent = `${size}, ${timeAtText(facts.missing)}.`;
    this.behind = behind.filter((e) => e !== this.el && e.inert !== true);
    for (const e of this.behind) e.inert = true;
    this.isOpen = true;
    this.el.hidden = false;
    (saver ? this.playBtn : this.allBtn).focus({ preventScroll: true });
    return new Promise((resolve) => { this.answer = resolve; });
  }

  private choose(c: DownloadChoice): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.el.hidden = true;
    for (const e of this.behind) e.inert = false;
    this.behind = [];
    this.answer?.(c);
    this.answer = null;
  }
}
