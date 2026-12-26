import type { MapIndexEntryV0 } from '@threat-command/packs';
import { clear, h } from './dom';

/** Pure: the entries that pass the filter text and the official / skirmish switches, sorted by label then id. */
export function filterMaps(maps: readonly MapIndexEntryV0[], query: string, officialOnly: boolean, skirmishOnly: boolean): MapIndexEntryV0[] {
  const tokens = query.toLowerCase().split(/\s+/).filter((t) => t !== '');
  return maps
    .filter((m) => (!officialOnly || m.official) && (!skirmishOnly || m.skirmish))
    .filter((m) => tokens.every((t) => `${m.id} ${m.label ?? ''}`.toLowerCase().includes(t)))
    .sort((a, b) => ((a.label ?? a.id).toLowerCase() < (b.label ?? b.id).toLowerCase() ? -1 : (a.label ?? a.id).toLowerCase() > (b.label ?? b.id).toLowerCase() ? 1 : 0));
}

/** Left panel in Maps mode: the maps of the data source, with a filter box and official / skirmish switches. */
export class MapList {
  readonly el: HTMLElement;
  private readonly list = h('div', { class: 'tree', role: 'listbox' });
  private readonly filter = h('input', { type: 'search', placeholder: 'Filter maps (name, id)', 'aria-label': 'Filter maps', spellcheck: false });
  private readonly count = h('div', { class: 'muted small' });
  private readonly official = h('input', { type: 'checkbox' });
  private readonly skirmish = h('input', { type: 'checkbox' });
  private maps: MapIndexEntryV0[] = [];
  private selected: string | null = null;

  constructor(private readonly onSelect: (id: string) => void) {
    this.filter.addEventListener('input', () => this.render());
    this.official.addEventListener('change', () => this.render());
    this.skirmish.addEventListener('change', () => this.render());
    const switches = h('div', { class: 'row small' },
      h('label', { class: 'toggle' }, this.official, 'Official'), h('label', { class: 'toggle' }, this.skirmish, 'Skirmish'));
    this.el = h('section', { class: 'unit-list map-list' }, h('div', { class: 'list-head' }, this.filter, switches, this.count), this.list);
  }

  setMaps(maps: readonly MapIndexEntryV0[]): void {
    this.maps = [...maps];
    this.render();
  }

  entries(): readonly MapIndexEntryV0[] { return this.maps; }

  setSelected(id: string | null): void {
    this.selected = id;
    this.list.querySelectorAll('.unit.selected').forEach((e) => e.classList.remove('selected'));
    if (id !== null) this.list.querySelector(`.unit[data-id="${CSS.escape(id)}"]`)?.classList.add('selected');
  }

  private render(): void {
    clear(this.list);
    const shown = filterMaps(this.maps, this.filter.value, this.official.checked, this.skirmish.checked);
    this.count.textContent = `${shown.length} of ${this.maps.length} maps`;
    for (const m of shown) {
      this.list.appendChild(h('button', {
        class: 'unit map-entry', type: 'button', role: 'option', 'data-id': m.id, title: m.id, on: { click: () => this.onSelect(m.id) },
      }, m.label ?? m.id, h('span', { class: 'chip' }, `${m.players}p`)));
    }
    if (shown.length === 0) this.list.appendChild(h('div', { class: 'empty muted' }, this.maps.length === 0 ? 'No maps (open a data folder).' : 'No maps match.'));
    this.setSelected(this.selected);
  }
}
