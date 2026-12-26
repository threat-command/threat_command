// The Challenges screen's cards (docs/plans/challenges.md section 1, slice C), drawn into the element the list screen gives. One plate per challenge in menu order, two to a row
// on a wide screen so each faction's pair shares a row, one column on a phone. What a card says first is its name and the best medal kept; then the faction (its emblem on its
// lamp, the theme's only faction colour), the difficulty pips, the one-line brief, the map and setup, and the three tiers as a small ladder whose rungs are struck once earned.
// Play is quiet until the card is pointed at or focused; the whole card is its hit area. Every card and button carries `title`; the card carries `data-challenge`, `data-faction`
// and `data-medal` (the best kept, or `none`).
import { h } from '../dom';
import { emblem } from '../glyphs';
import { FACTION_LABEL } from '../factions';
import { MEDALS, themeFaction } from './types';
import type { ChallengeBest, ChallengeDef, ChallengeId, Medal } from './types';
import { MEDAL_LABEL, bestNote, medalChip, medalMark, medalRank, pips, tierWords } from './medalLook';
import type { ChallengeWords } from './medalLook';

export interface ChallengeListOptions {
  /** A card's Play (or a click anywhere on the card). */
  onPick(def: ChallengeDef): void;
  /** The map's title (`title` of content/maps/core/<slug>/map.json); without it the slug is title-cased. */
  mapTitle?(slug: string): string;
  /** The card's setup line ("Easy Kiln, Defensive · $15,000 · No rush 5 min"), when the caller writes one. */
  setupLine?(def: ChallengeDef): string | null;
  /** A challenge's words from its help card (content/help/u2050/challenges.md): the brief, and tier lines that replace the ones made here. */
  words?(def: ChallengeDef): ChallengeWords | null;
}

const titleCase = (slug: string): string => slug.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

/** Renders the cards into `into` (its children are replaced) and returns each card by id, for focus and QA. */
export function renderChallengeList(into: HTMLElement, defs: readonly ChallengeDef[], best: Partial<Record<ChallengeId, ChallengeBest>>, opts: ChallengeListOptions): Map<ChallengeId, HTMLElement> {
  const cards = new Map<ChallengeId, HTMLElement>();
  const items = [...defs].sort((a, b) => a.order - b.order).map((def) => {
    const card = challengeCard(def, best[def.id] ?? null, opts);
    cards.set(def.id, card);
    return h('li', { class: 'ch-list__item' }, card);
  });
  into.replaceChildren(h('ol', { class: 'ch-list', 'aria-label': 'Challenges' }, ...items));
  return cards;
}

/** One challenge's card. */
export function challengeCard(def: ChallengeDef, best: ChallengeBest | null, opts: ChallengeListOptions): HTMLElement {
  const words = opts.words?.(def) ?? {};
  const faction = themeFaction(def.faction);
  const map = opts.mapTitle?.(def.map) ?? titleCase(def.map);
  const setup = opts.setupLine?.(def) ?? null;
  const got = best?.medal ?? null;
  const playTitle = `Play ${def.name}: ${FACTION_LABEL[faction]} on ${map}${got === null ? '' : `. Best so far: ${MEDAL_LABEL[got]}`}`;
  const play = h('button', { type: 'button', class: 'ch-card__play', 'data-act': 'challenge-play', 'data-challenge': def.id, title: playTitle, onclick: () => opts.onPick(def) },
    h('span', { text: 'Play' }), h('span', { class: 'ch-card__playarrow', 'aria-hidden': 'true' }));
  const tiers = h('ol', { class: 'ch-card__tiers', 'aria-label': 'Medals' },
    ...MEDALS.map((m) => {
      const reached = medalRank(m) <= medalRank(got);
      const line = words.tiers?.[MEDALS.indexOf(m)] ?? tierWords(def, m, true);
      return h('li', { class: 'ch-tier', 'data-tier': m, 'data-state': reached ? 'reached' : 'open', 'aria-label': `${MEDAL_LABEL[m]}, ${tierWords(def, m, false).toLowerCase()}${reached ? ': earned' : ''}` },
        medalMark(m, reached ? 'reached' : 'open', 16), h('span', { class: 'ch-tier__name', text: MEDAL_LABEL[m] }), h('span', { class: 'ch-tier__line', text: line }));
    }));
  const badge = medalChip(got, { size: 'md' });
  if (best !== null) badge.setAttribute('title', `Your best: ${MEDAL_LABEL[best.medal]}, ${bestNote(def, best.metric)}`);
  else badge.setAttribute('title', 'You have not earned a medal on this challenge yet');
  return h('article', { class: 'ch-card', 'data-challenge': def.id, 'data-faction': faction, 'data-medal': got ?? 'none', title: playTitle },
    h('div', { class: 'ch-card__top' },
      h('span', { class: 'ch-card__faction' }, emblem(faction, 16), h('span', { text: FACTION_LABEL[faction] })),
      pips(def.pips),
      h('span', { class: 'ch-grow' }),
      badge),
    h('h3', { class: 'ch-card__name', text: def.name }),
    words.brief === undefined ? null : h('p', { class: 'ch-card__brief', text: words.brief }),
    h('p', { class: 'ch-card__meta' }, h('span', { class: 'ch-card__map', text: map }), setup === null ? null : h('span', { class: 'ch-card__setup', text: setup })),
    h('div', { class: 'ch-card__foot' }, tiers, play));
}

/** The header's medal count: "Gold 2 · Silver 3 · Bronze 1 of 8", each with its mark; "No medals yet" before the first. Counts each challenge's best only. */
export function medalTally(best: Partial<Record<ChallengeId, ChallengeBest>>, total: number): HTMLElement {
  const count: Record<Medal, number> = { gold: 0, silver: 0, bronze: 0 };
  for (const b of Object.values(best)) if (b !== undefined) count[b.medal]++;
  const order: Medal[] = ['gold', 'silver', 'bronze'];
  const said = `${order.map((m) => `${MEDAL_LABEL[m]} ${count[m]}`).join(' · ')} of ${total}`;
  const none = order.every((m) => count[m] === 0);
  const el = h('p', { class: 'ch-tally', 'aria-label': none ? `No medals yet, ${total} challenges` : said, 'data-gold': String(count.gold), 'data-silver': String(count.silver), 'data-bronze': String(count.bronze) });
  if (none) { el.append(h('span', { class: 'ch-tally__none', text: `No medals yet · ${total} challenges` })); return el; }
  for (const m of order) {
    el.append(h('span', { class: `ch-tally__item ch-tally__item--${m}`, 'data-medal': m, 'aria-hidden': 'true' }, medalMark(m, count[m] > 0 ? 'reached' : 'open', 18), h('span', { class: 'ch-tally__word', text: MEDAL_LABEL[m] }), h('b', { text: String(count[m]) })));
  }
  el.append(h('span', { class: 'ch-tally__of', 'aria-hidden': 'true', text: `of ${total}` }));
  return el;
}
