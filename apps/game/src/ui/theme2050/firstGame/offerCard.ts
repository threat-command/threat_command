// The first-run offer card (docs/plans/first-game.md section 1): a card over the main menu, once per browser, with two buttons. It is the tip card's plate (the signal edge on top),
// with the question as its title and the offer under it. It is not a dialog: the menu behind stays usable.
import { button, h } from '../dom';

export interface OfferActions {
  /** Play the guided game. */
  play(): void;
  /** Not now. */
  later(): void;
}

export class OfferCard {
  readonly el: HTMLElement;

  constructor(private readonly act: OfferActions) {
    this.el = h('aside', { class: 'sh-offer', id: 'sh-first-offer', role: 'note', 'aria-labelledby': 'sh-first-offer-title' },
      h('div', { class: 'sh-kicker sh-offer__kicker', text: 'First game' }),
      // the space between the two keeps the offer one sentence pair when read as text
      h('h2', { class: 'sh-offer__title', id: 'sh-first-offer-title', text: 'New to Threat Command?' }), ' ',
      h('p', { class: 'sh-offer__text', text: 'Play a guided first game (about 15 minutes).' }),
      h('p', { class: 'sh-offer__line', text: 'Nine short steps against a gentle AI. You can end the guidance at any time.' }),
      h('div', { class: 'sh-offer__actions' },
        button({ label: 'Not now', kind: 'ghost', act: 'offer-later', title: 'Skip the guided game. You can play it any time from the main menu, First game.', onClick: () => { this.hide(); this.act.later(); } }),
        button({ label: 'Play the guided game', kind: 'primary', act: 'offer-play', title: 'Start a guided first game against a gentle AI, one step at a time', onClick: () => { this.hide(); this.act.play(); } })));
    this.el.hidden = true;
  }

  show(): void { this.el.hidden = false; }
  hide(): void { this.el.hidden = true; }
}
