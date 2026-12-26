import type { UnitsFileV0, UnitV0 } from '@threat-command/packs';
import { groupUnits, type UnitGroup } from '@threat-command/client/render/stateLogic';
import { countUnits, describeCounts, indexUnits, variationOptions } from '@threat-command/client/render/variations';
import { clear, h } from './dom';

/** Left panel list: faction -> general -> category -> unit (variations nested under their parent), with counts and a filter box. */
export class UnitList {
  readonly el: HTMLElement;
  private readonly tree = h('div', { class: 'tree', role: 'tree' });
  private readonly filter = h('input', { type: 'search', placeholder: 'Filter units (name, id, general)', 'aria-label': 'Filter units', spellcheck: false });
  private readonly count = h('div', { class: 'muted small' });
  private file: UnitsFileV0 | null = null;
  private selected: readonly (string | null)[] = [];
  private readonly openKeys = new Set<string>();

  constructor(private readonly onSelect: (id: string) => void) {
    this.filter.addEventListener('input', () => this.render());
    this.el = h('section', { class: 'unit-list' }, h('div', { class: 'list-head' }, this.filter, this.count), this.tree);
  }

  setUnits(file: UnitsFileV0): void {
    this.file = file;
    this.selected = [];
    this.openKeys.clear();
    this.filter.value = '';
    this.render();
  }

  /** Highlights every listed id (a loaded variation and its parent both light up). */
  setSelected(ids: readonly (string | null)[]): void {
    this.selected = ids;
    this.tree.querySelectorAll('.unit.selected').forEach((e) => e.classList.remove('selected'));
    for (const id of ids) if (id !== null) this.tree.querySelector(`.unit[data-id="${CSS.escape(id)}"]`)?.classList.add('selected');
  }

  private render(): void {
    clear(this.tree);
    if (!this.file) return;
    const q = this.filter.value.trim();
    const groups = groupUnits(this.file.units, this.file.factions, q);
    const total = groups.reduce((n, g) => n + g.count, 0);
    const all = countUnits(this.file.units);
    this.count.textContent = q ? `${total} of ${all.entries} units` : describeCounts(all);
    // Everything that matched is expanded while filtering, and for short lists (demo pack).
    const open = q !== '' || this.file.units.length <= 40;
    const byId = indexUnits(this.file.units);
    for (const g of groups) this.tree.appendChild(this.group(g, open, byId));
    if (groups.length === 0) this.tree.appendChild(h('div', { class: 'empty muted' }, 'No units match.'));
    this.setSelected(this.selected);
  }

  private group(g: UnitGroup, forceOpen: boolean, byId: ReadonlyMap<string, UnitV0>): HTMLElement {
    const det = h('details', { class: `group ${g.level}`, open: forceOpen || this.openKeys.has(g.key) });
    det.addEventListener('toggle', () => { if (det.open) this.openKeys.add(g.key); else this.openKeys.delete(g.key); });
    det.appendChild(h('summary', {}, h('span', { class: 'gname' }, g.label), h('span', { class: 'gcount' }, String(g.count))));
    for (const c of g.children) det.appendChild(this.group(c, forceOpen, byId));
    for (const e of g.entries) {
      det.appendChild(this.button(e.unit, e.title, e.variations.length > 0 ? h('span', { class: 'chip' }, `${e.variations.length} var`) : null, false));
      const opts = variationOptions(e.unit, e.variations, byId);
      e.variations.forEach((v, i) => det.appendChild(this.button(v, (opts[i] as { title: string }).title, null, true)));
    }
    return det;
  }

  private button(u: UnitV0, title: string, chip: HTMLElement | null, nested: boolean): HTMLElement {
    return h('button', {
      class: nested ? 'unit variation' : 'unit', type: 'button', role: 'treeitem', 'data-id': u.id, title: u.id,
      on: { click: () => this.onSelect(u.id) },
    }, title, chip);
  }
}
