import type { SkirmishSlotSetup } from '../../../sim/protocol';
import { h } from '../dom';
import { FACTION_LABEL } from '../factions';
import { scoreRows, type EndRowLike } from '../scoreModel';

/** One unit, not all units of its type. Keep the score table's order and player colours. */
export function unitHonors(rows: readonly EndRowLike[], slots: readonly SkirmishSlotSetup[] | null): HTMLElement[] {
  const cards = scoreRows(rows, slots).flatMap((r, i) => {
    const m = rows[i]?.stats.mvp;
    if (!m) return [];
    const side = r.faction ? `${r.who} · ${FACTION_LABEL[r.faction]}` : r.who;
    const structures = m.structures ? ` · ${m.structures} structure${m.structures === 1 ? '' : 's'}` : '';
    return [h('div', { class: 'sh-mvp__unit', 'data-player': r.player, 'data-unit': m.id },
      h('div', { class: 'sh-score__who' }, h('span', { class: 'sh-swatch', style: `background:${r.color}` }), side),
      h('strong', { text: m.name }),
      h('span', { text: `${m.units} kill${m.units === 1 ? '' : 's'}${structures}` }))];
  });
  return cards.length ? [h('h2', { class: 'sh-kicker', text: 'Unit MVPs' }), h('div', { class: 'sh-mvp__list' }, ...cards)] : [];
}
