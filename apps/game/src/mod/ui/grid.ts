// Forge's unit grid (plan 7 items 27 to 34): a sticky header with select-all and sortable columns, the filter row (text and numeric expressions), and rows
// with the faction dot, the accent dot of a modified unit, the type pill, mono numbers, zebra, selected and inspected (accent) rows. Double-click a cell
// to edit it (Enter or leaving commits, Esc cancels; a refused edit says why at the cell). A modified cell has a reset button on hover, and every modified
// row ends with a Reset button (solar.io's per-unit restore, one click from the grid). Rows are windowed: the visible ones plus 20 above and below.
import { NAME_FILTER, ROW_HEIGHT, TYPE_FILTER, formatCell, isNextGame, isRowModified, nextSort, parseCellInput, selectAllState, toggleSelectAll, windowRange } from '@threat-command/client/mods/index';
import type { ModColumn, UnitRow } from '@threat-command/client/mods/index';
import type { Shell } from './shell';
import { checkBox, fill, h, icon } from './dom';

interface Editing { unit: string; column: string; input: HTMLInputElement; cell: HTMLElement; error: string | null }

const FIXED_WIDTH = 34 + 200 + 96 + 44;
const NUM_WIDTH = 88;

export class Grid {
  readonly el: HTMLElement;
  private readonly grid: HTMLElement;
  private readonly head: HTMLElement;
  private readonly headRow: HTMLElement;
  private readonly filterRow: HTMLElement;
  private readonly body: HTMLElement;
  private readonly empty: HTMLElement;
  private readonly filterInputs = new Map<string, HTMLInputElement>();
  private headSig = '';
  private editing: Editing | null = null;
  private raf = 0;
  private lastWindow = '';

  constructor(private readonly app: Shell) {
    this.headRow = h('div', { class: 'md-ghead-row', role: 'row' });
    this.filterRow = h('div', { class: 'md-gfilter', role: 'row', 'aria-label': 'Filters' });
    this.head = h('div', { class: 'md-ghead', role: 'rowgroup' }, this.headRow, this.filterRow);
    this.body = h('div', { class: 'md-gbody', role: 'rowgroup' });
    this.empty = h('div', { class: 'md-empty', hidden: true, text: 'No units match these filters.' });
    this.grid = h('div', { class: 'md-grid', role: 'grid', 'aria-label': 'Units' }, this.head, this.body, this.empty);
    this.el = h('div', { class: 'md-gridscroll md-scroll', 'data-act': 'grid' }, this.grid);
    this.el.addEventListener('scroll', () => {
      if (this.raf !== 0) return;
      this.raf = requestAnimationFrame(() => { this.raf = 0; this.renderRows(false); });
    }, { passive: true });
  }

  clearFilterInputs(): void { for (const i of this.filterInputs.values()) i.value = ''; }

  private get rowHeight(): number { return ROW_HEIGHT[this.app.s.settings.density]; }

  update(): void {
    const { app } = this;
    const cols = app.columns;
    const sig = `${cols.map((c) => c.id).join(',')}|${app.s.settings.filtersOpen}`;
    if (sig !== this.headSig) { this.headSig = sig; this.buildHead(cols); }
    this.grid.style.minWidth = `${FIXED_WIDTH + cols.length * NUM_WIDTH}px`;
    this.grid.setAttribute('aria-rowcount', String(app.shown.length + 1));
    this.updateHead(cols);
    this.renderRows(true);
  }

  // ── header ─────────────────────────────────────────────────────────────────────────────────────────

  private buildHead(cols: readonly ModColumn[]): void {
    const { app } = this;
    const sortBtn = (key: string, label: string, title: string, extra: Node | null = null): HTMLButtonElement => {
      const b = h('button', { type: 'button', class: 'md-sort', 'data-sort': key, title }, h('span', { text: label }), extra);
      b.addEventListener('click', () => { app.ui.sort = nextSort(app.ui.sort, key); app.update(); });
      return b;
    };
    fill(this.headRow,
      h('div', { class: 'md-gc sel', role: 'columnheader', 'data-col': '__sel' }),
      h('div', { class: 'md-gc name', role: 'columnheader', 'data-col': 'name' }, sortBtn('name', 'Unit', 'Sort by name')),
      h('div', { class: 'md-gc type', role: 'columnheader', 'data-col': 'type' }, sortBtn('type', 'Type', 'Sort by type')),
      ...cols.map((c) => h('div', { class: 'md-gc num', role: 'columnheader', 'data-col': c.id },
        sortBtn(c.id, c.label, isNextGame(c) ? `${c.label}: changes from the next game (a running game cannot change it). Click to sort.` : `${c.label}${c.unit ? ` (${c.unit})` : ''}. Click to sort.`, isNextGame(c) ? h('span', { class: 'md-next', 'aria-hidden': 'true' }, '↻') : null))),
      h('div', { class: 'md-gc reset', role: 'columnheader', title: 'Reset a modified unit to its default values' }, h('span', { text: 'Reset' })));
    this.filterRow.hidden = !app.s.settings.filtersOpen;
    const input = (key: string, placeholder: string, numeric: boolean, label: string): HTMLInputElement => {
      let i = this.filterInputs.get(key);
      if (i === undefined) {
        i = h('input', { class: `md-fin${numeric ? ' num' : ''}`, placeholder, spellcheck: 'false', 'aria-label': label, 'data-filter': key, title: numeric ? 'e.g. <200, >500, 100-300, =150' : undefined }) as HTMLInputElement;
        const inp = i;
        inp.addEventListener('input', () => {
          const filters = { ...app.ui.query.filters, [key]: inp.value };
          if (inp.value === '') delete filters[key];
          app.ui.query = { ...app.ui.query, filters };
          app.update();
        });
        this.filterInputs.set(key, i);
      }
      i.value = app.ui.query.filters[key] ?? '';
      return i;
    };
    fill(this.filterRow,
      h('div', { class: 'md-gc sel', 'aria-hidden': 'true' }, icon('filter')),
      h('div', { class: 'md-gc name' }, input(NAME_FILTER, 'name…', false, 'Filter by name')),
      h('div', { class: 'md-gc type' }, input(TYPE_FILTER, 'type…', false, 'Filter by type')),
      ...cols.map((c) => h('div', { class: 'md-gc num' }, input(c.id, '—', true, `Filter ${c.label}: <200, >500, 100-300, =150`))),
      h('div', { class: 'md-gc reset' }));
  }

  private updateHead(cols: readonly ModColumn[]): void {
    const { app } = this;
    const sort = app.ui.sort;
    for (const b of this.headRow.querySelectorAll<HTMLButtonElement>('.md-sort')) {
      const key = b.dataset.sort as string;
      const on = sort.key === key;
      b.classList.toggle('on', on);
      b.parentElement?.setAttribute('aria-sort', on ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none');
      b.querySelector('.md-arrow')?.remove();
      if (on) b.append(h('span', { class: 'md-arrow', 'aria-hidden': 'true', text: sort.dir === 1 ? ' ↑' : ' ↓' }));
    }
    const ids = app.shown.map((r) => r.id);
    const st = selectAllState(ids, app.ui.selected);
    const selCell = this.headRow.querySelector('[data-col="__sel"]') as HTMLElement;
    fill(selCell, checkBox(st === 'all' ? true : st === 'some' ? 'mixed' : false, st === 'all' ? 'Clear the selection' : `Select all ${ids.length} shown units`, () => {
      app.ui.selected = toggleSelectAll(ids, app.ui.selected);
      app.update();
    }));
    for (const [key, i] of this.filterInputs) {
      const v = app.ui.query.filters[key] ?? '';
      if (document.activeElement !== i && i.value !== v) i.value = v;
      i.classList.toggle('active', v.trim() !== '');
    }
    void cols;
  }

  // ── rows ───────────────────────────────────────────────────────────────────────────────────────────

  private renderRows(force: boolean): void {
    const { app } = this;
    const rows = app.shown;
    const rh = this.rowHeight;
    const headH = this.head.offsetHeight;
    const viewport = Math.max(0, this.el.clientHeight - headH);
    // the body starts under the sticky header, which covers the top `headH` px of the view: body-local y of the view is [scrollTop, scrollTop + viewport)
    const w = windowRange(this.el.scrollTop, viewport || 600, rh, rows.length);
    const key = `${w.start}:${w.end}:${rh}`;
    if (!force && key === this.lastWindow) return;
    if (this.editing !== null) {
      // keep the cell being edited: re-render around it only when it scrolls out of the drawn window
      const idx = rows.findIndex((r) => r.id === this.editing?.unit);
      if (idx >= w.start && idx < w.end && this.editing.cell.isConnected && !force) return;
      if (force && this.editing.cell.isConnected) { this.lastWindow = key; this.body.style.height = `${w.height}px`; return; }
    }
    this.lastWindow = key;
    this.body.style.height = `${w.height}px`;
    this.empty.hidden = rows.length > 0;
    const out: HTMLElement[] = [];
    for (let i = w.start; i < w.end; i++) out.push(this.row(rows[i] as UnitRow, i, rh));
    this.body.replaceChildren(...out);
  }

  private row(r: UnitRow, i: number, rh: number): HTMLElement {
    const { app } = this;
    const s = app.s;
    const selected = app.ui.selected.has(r.id);
    const active = app.ui.activeUnit === r.id;
    const modified = isRowModified(r, s.changed);
    const fs = s.settings.density === 'compact' ? 12.5 : 13;
    const el = h('div', {
      class: `md-row${i % 2 ? ' odd' : ''}${selected ? ' selected' : ''}${active && !selected ? ' active' : ''}`, role: 'row', 'aria-rowindex': String(i + 2), 'aria-selected': String(selected),
      'data-unit': r.id, style: `top:${i * rh}px;height:${rh}px;font-size:${fs}px`,
    });
    const colour = app.colourOf(r.side);
    const name = h('button', { type: 'button', class: 'md-rowname', title: `${r.name} (${r.id}): inspect`, 'data-act': 'inspect-unit' },
      h('span', { class: 'md-facdot', style: `background:${colour};box-shadow:0 0 6px ${colour}99` }),
      h('span', { class: 'md-rowname-text', text: r.name }),
      modified ? h('span', { class: 'md-moddot', title: 'Modified', 'aria-label': 'modified' }) : null);
    name.addEventListener('click', () => app.inspect(r.id));
    el.append(
      h('div', { class: 'md-gc sel', role: 'gridcell' }, checkBox(selected, `Select ${r.name}`, () => {
        if (app.ui.selected.has(r.id)) app.ui.selected.delete(r.id); else app.ui.selected.add(r.id);
        app.update();
      })),
      h('div', { class: 'md-gc name', role: 'rowheader' }, name),
      h('div', { class: 'md-gc type', role: 'gridcell' }, h('span', { class: 'md-type', style: app.categoryStyle(r.category), text: app.categoryText(r.category) })),
      ...app.columns.map((c) => this.cell(r, c)),
      h('div', { class: 'md-gc reset', role: 'gridcell' }, modified ? this.rowReset(r) : null));
    return el;
  }

  private rowReset(r: UnitRow): HTMLButtonElement {
    const b = h('button', { type: 'button', class: 'md-rowreset', title: `Reset ${r.name} to default`, 'aria-label': `Reset ${r.name} to default`, 'data-act': 'row-reset' }, icon('reset'));
    b.addEventListener('click', () => void this.app.confirmResetUnit(r.id));
    return b;
  }

  private cell(r: UnitRow, c: ModColumn): HTMLElement {
    const { app } = this;
    const v = r.values[c.id] ?? null;
    if (v === null) return h('div', { class: 'md-gc num md-cell none', role: 'gridcell', 'data-col': c.id, title: `${r.name} has no ${c.label.toLowerCase()}`, text: '–' });
    const highlight = app.s.settings.highlight !== false;
    const mod = v.modified && highlight;
    const text = formatCell(v.value, c, app.s.settings.thousands);
    const cell = h('div', {
      class: `md-gc num md-cell${mod ? ' mod' : ''}`, role: 'gridcell', 'data-col': c.id,
      title: v.modified ? `${c.label}: ${formatCell(v.base, c, app.s.settings.thousands)} by default. Double-click to edit.` : `Double-click to edit ${c.label.toLowerCase()}`,
    }, h('span', { text }));
    if (v.modified) {
      const reset = h('button', { type: 'button', class: 'md-cell-reset', title: `Reset ${c.label.toLowerCase()} to ${formatCell(v.base, c, app.s.settings.thousands)}`, 'aria-label': `Reset ${r.name} ${c.label} to default`, 'data-act': 'cell-reset' }, icon('reset'));
      reset.addEventListener('click', (e) => { e.stopPropagation(); app.report(app.s.resetCell(r.id, c.id), `${r.name}: ${c.label.toLowerCase()} back to ${formatCell(v.base, c, app.s.settings.thousands)}.`, true); });
      reset.addEventListener('dblclick', (e) => e.stopPropagation());
      cell.prepend(reset);
    }
    cell.addEventListener('dblclick', () => this.startEdit(r, c, cell, v.value));
    return cell;
  }

  private startEdit(r: UnitRow, c: ModColumn, cell: HTMLElement, value: number): void {
    this.commitEdit();
    const input = h('input', { class: 'md-cell-input', value: String(value), inputmode: 'decimal', spellcheck: 'false', 'aria-label': `${r.name} ${c.label}`, 'data-act': 'cell-input' }) as HTMLInputElement;
    cell.classList.add('editing');
    cell.replaceChildren(input);
    const ed: Editing = { unit: r.id, column: c.id, input, cell, error: null };
    this.editing = ed;
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); this.commitEdit(true); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.cancelEdit(); }
    });
    input.addEventListener('blur', () => { if (this.editing === ed) this.commitEdit(false); });
    input.focus();
    input.select();
  }

  private cancelEdit(): void {
    this.editing = null;
    this.app.update();
  }

  /** Enter keeps a refused edit open with its reason; leaving the cell drops it and says why in a toast. */
  private commitEdit(keepOnError = false): void {
    const ed = this.editing;
    if (ed === null) return;
    const row = this.app.s.rowById.get(ed.unit);
    const current = row?.values[ed.column]?.value;
    const n = parseCellInput(ed.input.value);
    if (n === null || n === current) {
      if (n === null && ed.input.value.trim() !== '' && keepOnError) { this.showError(ed, 'Enter a number.'); return; }
      this.editing = null;
      this.app.update();
      return;
    }
    const r = this.app.s.editCell(ed.unit, ed.column, n);
    if (!r.ok) {
      if (keepOnError) { this.showError(ed, r.message); return; }
      this.editing = null;
      this.app.report(r);
      this.app.update();
      return;
    }
    this.editing = null;
    if (r.message) this.app.report(r);
    this.app.update();
  }

  private showError(ed: Editing, message: string): void {
    ed.error = message;
    ed.cell.classList.add('error');
    ed.cell.querySelector('.md-cell-error')?.remove();
    ed.cell.append(h('div', { class: 'md-cell-error', role: 'alert', 'data-act': 'cell-error', text: message }));
    ed.input.focus();
  }
}
