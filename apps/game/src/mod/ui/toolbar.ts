// Forge's toolbar (plan 7 items 15 to 23): search, category chips with counts, and the tools: Bulk Edit (with the selected count), Filters (with the active
// count), Modified only, Clear, Columns (a popover of checkboxes by group), density, Inspect. The tools wrap onto a second line when the main column is
// narrow and drop their words below 640 px of it, so nothing runs under the inspect panel (Forge's overlap at ~1054 px, plan 6).
import { CATEGORIES, COLUMN_GROUPS, MOD_COLUMNS, activeFilterCount, anyFilter, categoryCounts, emptyQuery, isNextGame, toggleColumn } from '@threat-command/client/mods/index';
import type { UnitCategory } from '@threat-command/client/mods/index';
import type { Shell } from './shell';
import { CATEGORY_COLOURS } from './shell';
import { btn, checkBox, fill, h, icon } from './dom';
import { closePopover, openPopover } from './menus';

export class Toolbar {
  readonly el: HTMLElement;
  private readonly search: HTMLInputElement;
  private readonly chips: HTMLElement;
  private readonly bulkBtn: HTMLButtonElement;
  private readonly filtersBtn: HTMLButtonElement;
  private readonly modBtn: HTMLButtonElement;
  private readonly clearBtn: HTMLButtonElement;
  private readonly colsBtn: HTMLButtonElement;
  private readonly densityBtn: HTMLButtonElement;
  private readonly inspectBtn: HTMLButtonElement;
  private colsPop: HTMLElement | null = null;

  constructor(private readonly app: Shell) {
    this.search = h('input', { type: 'search', placeholder: 'Search all units…', spellcheck: 'false', 'aria-label': 'Search units by name or id', 'data-act': 'search' }) as HTMLInputElement;
    this.search.addEventListener('input', () => { app.ui.query = { ...app.ui.query, search: this.search.value }; app.update(); });
    this.chips = h('div', { class: 'md-chips', role: 'group', 'aria-label': 'Unit types' });
    const lbl = (t: string): HTMLElement => h('span', { class: 'md-lbl', text: t });
    this.bulkBtn = btn({ icon: 'bulk', act: 'toggle-bulk', aria: 'Bulk Edit', title: 'Bulk Edit: change many units at once', extra: lbl('Bulk Edit'), onClick: () => app.s.updateSettings({ bulkOpen: !app.s.settings.bulkOpen }) });
    this.filtersBtn = btn({ icon: 'filter', act: 'toggle-filters', aria: 'Filters', title: 'Show or hide the filter row', extra: lbl('Filters'), onClick: () => app.s.updateSettings({ filtersOpen: !app.s.settings.filtersOpen }) });
    this.modBtn = btn({ act: 'toggle-modified', aria: 'Modified only', title: 'Show only the units your mod changes', extra: h('span', {}, h('span', { style: 'color:var(--md-accent)', text: '● ' }), lbl('Modified')), onClick: () => { app.ui.query = { ...app.ui.query, modifiedOnly: !app.ui.query.modifiedOnly }; app.update(); } });
    this.clearBtn = btn({ label: 'Clear', cls: 'ghost', act: 'clear-filters', title: 'Clear the search, type chips and filters', onClick: () => { app.ui.query = { ...emptyQuery(), faction: app.ui.query.faction }; this.search.value = ''; app.grid.clearFilterInputs(); app.update(); } });
    this.colsBtn = btn({ icon: 'columns', act: 'columns', aria: 'Columns', title: 'Choose the columns', extra: h('span', { style: 'display:inline-flex;align-items:center;gap:4px' }, lbl('Columns'), icon('chevronDown')), onClick: () => this.openColumns() });
    this.colsBtn.setAttribute('aria-haspopup', 'dialog');
    this.densityBtn = btn({ icon: 'density', act: 'density', aria: 'Row density', onClick: () => app.s.updateSettings({ density: app.s.settings.density === 'compact' ? 'comfortable' : 'compact' }) });
    this.inspectBtn = btn({ icon: 'inspect', act: 'toggle-inspect', aria: 'Inspect', title: 'Show or hide the inspect panel', extra: lbl('Inspect'), onClick: () => app.s.updateSettings({ inspectOpen: !app.s.settings.inspectOpen }) });
    this.el = h('div', { class: 'md-toolbar', role: 'toolbar', 'aria-label': 'Unit Editor tools' },
      h('label', { class: 'md-search' }, icon('search'), this.search),
      this.chips,
      h('div', { class: 'md-tools' }, this.bulkBtn, this.filtersBtn, this.modBtn, this.clearBtn, h('div', { class: 'md-pop-anchor' }, this.colsBtn), this.densityBtn, this.inspectBtn));
  }

  update(): void {
    const { app } = this;
    const s = app.s;
    const q = app.ui.query;
    if (document.activeElement !== this.search && this.search.value !== q.search) this.search.value = q.search;
    const counts = categoryCounts(s.rows);
    fill(this.chips, ...CATEGORIES.filter((c) => counts[c] > 0 || q.categories.includes(c)).map((c) => this.chip(c, counts[c])));
    const sel = app.ui.selected.size;
    const bulkOpen = s.settings.bulkOpen;
    this.bulkBtn.className = `md-btn${bulkOpen ? ' control-on' : ''}`;
    this.bulkBtn.setAttribute('aria-pressed', String(bulkOpen));
    this.bulkBtn.querySelector('.md-pill-count')?.remove();
    if (sel > 0) this.bulkBtn.append(h('span', { class: 'md-pill-count', 'aria-label': `${sel} selected`, text: String(sel) }));
    const nf = activeFilterCount(q.filters);
    this.filtersBtn.className = `md-btn${s.settings.filtersOpen ? ' on' : ''}`;
    this.filtersBtn.setAttribute('aria-pressed', String(s.settings.filtersOpen));
    const fl = this.filtersBtn.querySelector('.md-lbl');
    if (fl) fl.textContent = nf > 0 ? `Filters · ${nf}` : 'Filters';
    this.modBtn.className = `md-btn${q.modifiedOnly ? ' on' : ''}`;
    this.modBtn.setAttribute('aria-pressed', String(q.modifiedOnly));
    this.clearBtn.hidden = !anyFilter(q);
    this.densityBtn.replaceChildren(icon('density'), h('span', { class: 'md-lbl', text: s.settings.density === 'compact' ? 'Compact' : 'Comfortable' }));
    this.densityBtn.title = `Rows: ${s.settings.density} (click for ${s.settings.density === 'compact' ? 'comfortable' : 'compact'})`;
    this.inspectBtn.className = `md-btn${s.settings.inspectOpen ? ' on' : ''}`;
    this.inspectBtn.setAttribute('aria-pressed', String(s.settings.inspectOpen));
    this.colsBtn.className = `md-btn${this.colsPop?.isConnected ? ' on' : ''}`;
    if (this.colsPop?.isConnected) this.fillColumns(this.colsPop);
  }

  private chip(c: UnitCategory, n: number): HTMLButtonElement {
    const { app } = this;
    const on = app.ui.query.categories.includes(c);
    const col = CATEGORY_COLOURS[c];
    const label = app.categoryText(c);
    const others = app.ui.query.categories.some((x) => x !== c);
    const b = h('button', {
      type: 'button', class: 'md-chip', 'aria-pressed': String(on), 'data-chip': c,
      title: on ? `Showing ${label}: click to stop filtering by it` : `Show only ${label} (${n})${others ? ', beside the other types chosen' : ''}`,
      style: on ? `border-color:${col}88;background:${col}22;color:${col}` : '',
    }, app.categoryText(c), h('span', { class: 'md-chip-n', text: String(n) }));
    b.addEventListener('click', () => {
      const cats = on ? app.ui.query.categories.filter((x) => x !== c) : [...app.ui.query.categories, c];
      app.ui.query = { ...app.ui.query, categories: cats };
      app.update();
    });
    return b;
  }

  private openColumns(): void {
    const pop = openPopover(this.colsBtn, [], { width: 236, maxHeight: 380, label: 'Columns', onClose: () => { this.colsPop = null; this.app.update(); } });
    this.colsPop = pop;
    if (pop !== null) this.fillColumns(pop);
    this.app.update();
  }

  private fillColumns(pop: HTMLElement): void {
    const { app } = this;
    const visible = app.s.settings.visible;
    const groups = COLUMN_GROUPS.map((g) => [
      h('div', { class: 'md-pop-group', text: g.label }),
      ...MOD_COLUMNS.filter((c) => c.group === g.id).map((c) => {
        const on = visible.includes(c.id);
        const toggle = (): void => app.s.updateSettings({ visible: toggleColumn(app.s.settings.visible, c.id) });
        const tip = `${on ? 'Hide' : 'Show'} the ${c.label} column`;
        const box = checkBox(on, c.label, toggle, true);
        box.title = tip;
        const row = h('button', { type: 'button', class: 'md-pop-item', role: 'menuitemcheckbox', 'aria-checked': String(on), 'data-column': c.id, title: tip },
          box, h('span', { style: 'flex:1', text: c.label }), isNextGame(c) ? h('span', { class: 'md-next-tag', title: 'Changes from the next game: a running game cannot change it', text: 'next game' }) : null);
        row.addEventListener('click', toggle);
        return row;
      }),
    ]).flat();
    fill(pop, ...groups, h('div', { style: 'display:flex;justify-content:flex-end;padding:6px 4px 2px' }, btn({ label: 'Done', cls: 'sm', title: 'Close the list of columns', onClick: () => closePopover() })));
  }
}
