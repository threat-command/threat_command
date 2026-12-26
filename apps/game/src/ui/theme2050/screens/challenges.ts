// The challenges list (docs/plans/challenges.md section 1): the sheet with the medal count, one card per challenge (challengeList.ts draws the cards, the look), and Back to the
// main menu. The shell gives each card its words, its map's title and its setup line; Play starts the challenge with its fixed setup.
import { button, h } from '../dom';
import { CHALLENGES } from '../challenges/defs';
import { medalTally, renderChallengeList } from '../challenges/challengeList';
import type { ChallengeListOptions } from '../challenges/challengeList';
import type { ChallengeBest, ChallengeDef, ChallengeId } from '../challenges/types';

export interface ChallengesActions {
  play(id: ChallengeId): void;
  back(): void;
}

/** What a card says that the store does not: its words, the map's title and the setup line. */
export type ChallengeCardText = Omit<ChallengeListOptions, 'onPick'>;

export class ChallengesScreen {
  readonly el: HTMLElement;
  private readonly tally = h('div', { class: 'sh-chlist__count' });
  private readonly newcomer = h('p', { class: 'sh-chlist__new' });
  private readonly grid = h('div', { class: 'sh-chlist__grid' });

  /**
   * The list's keys, heard on the document: a click on a blank part of the sheet leaves the focus on the page's body, where a listener on the sheet never hears them.
   * Escape closes the list. Tab is also a game key (the last alert), which the App takes even on a menu: it stops here, and the browser walks the cards with it.
   */
  private readonly onKey = (e: KeyboardEvent): void => {
    if (this.el.hidden) return;
    if (e.key === 'Tab') { e.stopPropagation(); return; }
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    e.preventDefault();
    e.stopPropagation();
    this.act.back();
  };

  constructor(private readonly act: ChallengesActions) {
    const back = button({ label: 'Back', act: 'challenges-back', title: 'Back to the main menu', key: 'Esc', onClick: () => this.act.back() });
    this.el = h('section', { class: 'sh-sheet sh-challenges', id: 'sh-challenges', hidden: true, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'sh-challenges-title' },
      h('div', { class: 'sh-sheet__panel' },
        h('header', { class: 'sh-sheet__head' }, h('div', { class: 'sh-kicker', text: 'Threat Command 2050' }), h('h1', { class: 'sh-title', id: 'sh-challenges-title', text: 'Challenges' }), this.tally, this.newcomer),
        this.grid,
        h('footer', { class: 'sh-sheet__foot' }, h('span', { class: 'sh-grow' }), back)));
  }

  /** The list with each challenge's best medal; `newcomer` says the guided game is still to play. */
  show(best: Partial<Record<ChallengeId, ChallengeBest>>, text: ChallengeCardText, newcomer: boolean): void {
    this.tally.replaceChildren(medalTally(best, CHALLENGES.length));
    this.newcomer.textContent = newcomer ? 'New to the game? Play First game first.' : '';
    renderChallengeList(this.grid, CHALLENGES, best, { ...text, onPick: (def: ChallengeDef) => this.act.play(def.id) });
    this.el.hidden = false;
    document.addEventListener('keydown', this.onKey);
    (this.el.querySelector('[data-act="challenge-play"]') as HTMLElement | null)?.focus({ preventScroll: true });
  }

  hide(): void {
    this.el.hidden = true;
    document.removeEventListener('keydown', this.onKey);
  }
}
