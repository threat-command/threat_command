// Forge's Favorites (plan 7 item 57): the units pinned from the inspector's star, each with its faction, type and live Cost, Max health and Damage (the accent
// when the mod changes them). A click opens the unit in the Unit Editor's inspector.
import { columnById, formatCell } from '@threat-command/client/mods/index';
import type { Shell } from '../ui/shell';
import { h, icon } from '../ui/dom';

export function renderFavorites(app: Shell, root: HTMLElement): void {
  root.style.maxWidth = '1080px';
  const s = app.s;
  root.append(h('h2', { class: 'md-h2', text: 'Favorite units' }),
    h('div', { class: 'md-lead', style: 'margin-bottom:18px', text: 'Units you tune often. Pin one with the star in the inspect panel; click a card to open it.' }));
  const favs = s.state.favorites.map((id) => s.rowById.get(id)).filter((r): r is NonNullable<typeof r> => r !== undefined);
  if (favs.length === 0) { root.append(h('div', { class: 'md-plain', 'data-act': 'favorites-empty', text: 'No favourites yet. Star a unit in the inspect panel to pin it here.' })); return; }
  const stat = (r: (typeof favs)[number], col: string, label: string): HTMLElement => {
    const v = r.values[col] ?? null;
    const c = columnById(col);
    return h('div', {}, h('div', { class: 'k', text: label }), h('div', { class: `v${v?.modified ? ' mod' : ''}`, text: v === null || c === undefined ? '–' : formatCell(v.value, c, s.settings.thousands) }));
  };
  root.append(h('div', { class: 'md-fgrid' }, ...favs.map((r) => {
    const colour = app.colourOf(r.side);
    const card = h('button', { type: 'button', class: 'md-card md-fav', 'data-favorite': r.id, title: `Open ${r.name}` },
      h('div', { class: 'md-fav-top' },
        h('span', { class: 'md-facdot', style: `width:8px;height:8px;background:${colour};box-shadow:0 0 6px ${colour}` }),
        h('span', { class: 'md-meta-text', text: app.sideLabel(r.side) }),
        h('span', { style: 'margin-left:auto;color:var(--md-accent);display:flex', 'aria-label': 'favourite' }, icon('star', 'md-star-fill'))),
      h('div', { class: 'md-fav-name', text: r.name }),
      h('span', { class: 'md-type', style: `${app.categoryStyle(r.category)}margin-top:8px`, text: app.categoryText(r.category) }),
      h('div', { class: 'md-fav-stats' }, stat(r, 'cost', 'Cost'), stat(r, 'maxHealth', 'Health'), stat(r, 'damage', 'Damage')));
    card.addEventListener('click', () => { app.ui.activeUnit = r.id; app.go('editor'); if (!s.settings.inspectOpen) s.updateSettings({ inspectOpen: true }); });
    return card;
  })));
}
