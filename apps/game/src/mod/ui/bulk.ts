// Forge's Bulk Edit controls (plan 7 items 24 and 25): one card per visible column, grouped as Forge groups them, each with an op (+ - x =), a value and
// `avg -> preview` over the selected units; Templates (Forge's five presets, turning on a hidden column); Clear values; Apply to N units as one undo step.
// The math folds into patches in the model (`bulkApply`: every result is pinned as the resulting number). The op is a native <select>, as in Forge, styled; QA drives it with
// `browser_select_option` (never a click, which opens a native menu).
import { BULK_OPS, BULK_TEMPLATES, COLUMN_GROUPS, bulkPreview, formatCell, parseCellInput, toggleColumn } from '@threat-command/client/mods/index';
import type { BulkEdit, BulkOpKind, ModColumn } from '@threat-command/client/mods/index';
import type { Shell } from './shell';
import { btn, fill, h, icon, plural } from './dom';
import { openMenu } from './menus';

const OP_LABEL: Record<BulkOpKind, string> = { add: '+ Add', sub: '− Subtract', mul: '× Multiply', set: '= Set to' };
const OP_WORD: Record<BulkOpKind, string> = { add: '+', sub: '−', mul: '×', set: '=' };

interface CardEls { root: HTMLElement; label: HTMLElement; avg: HTMLElement; select: HTMLSelectElement; input: HTMLInputElement; preview: HTMLElement }

export class BulkPanel {
  readonly el: HTMLElement;
  private readonly sub: HTMLElement;
  private readonly applyBtn: HTMLButtonElement;
  private readonly tplBtn: HTMLButtonElement;
  private readonly body: HTMLElement;
  private sig = '';
  private readonly cards = new Map<string, CardEls>();

  constructor(private readonly app: Shell) {
    this.sub = h('span', { class: 'md-bulk-sub' });
    this.tplBtn = btn({ label: 'Templates', icon: 'template', act: 'bulk-templates', title: 'Fill in a ready-made change (a health or cost boost) to apply to the checked units', extra: icon('chevronDown'), onClick: () => this.openTemplates() });
    this.tplBtn.setAttribute('aria-haspopup', 'menu');
    this.applyBtn = btn({ label: 'Apply', icon: 'check', cls: 'apply', act: 'bulk-apply', title: 'Check units in the grid first', onClick: () => this.apply() });
    this.body = h('div', { class: 'md-bulk-body md-scroll' });
    this.el = h('section', { class: 'md-bulk', 'aria-label': 'Bulk edit controls' },
      h('div', { class: 'md-bulk-head' }, h('span', { class: 'md-bulk-title', text: 'BULK EDIT CONTROLS' }), this.sub,
        h('div', { class: 'md-bulk-actions' }, h('div', { class: 'md-pop-anchor' }, this.tplBtn), btn({ label: 'Clear values', act: 'bulk-clear', title: 'Empty every field above; nothing is applied', onClick: () => { app.ui.bulk.clear(); for (const c of this.cards.values()) c.input.value = ''; app.update(); } }), this.applyBtn)),
      this.body);
  }

  private armed(): BulkEdit[] {
    const out: BulkEdit[] = [];
    for (const col of this.app.columns) {
      const cfg = this.app.ui.bulk.get(col.id);
      const v = cfg === undefined ? null : parseCellInput(cfg.value);
      if (cfg !== undefined && v !== null) out.push({ column: col.id, op: cfg.op, value: v });
    }
    return out;
  }

  update(): void {
    const { app } = this;
    const open = app.s.settings.bulkOpen;
    this.el.hidden = !open;
    if (!open) return;
    const sel = app.ui.selected.size;
    const armed = this.armed();
    this.sub.className = `md-bulk-sub${sel > 0 ? ' on' : ''}`;
    this.sub.textContent = sel > 0 ? `${plural(sel, 'unit')} · ${armed.length} armed` : 'Check units in the grid below to begin';
    this.applyBtn.disabled = sel === 0 || armed.length === 0;
    this.applyBtn.lastChild!.textContent = `Apply to ${plural(sel, 'unit')}`;
    this.applyBtn.title = sel === 0 ? 'Check units in the grid first' : armed.length === 0 ? 'Fill in at least one field above first'
      : `Change the ${plural(armed.length, 'field')} filled in above on the ${plural(sel, 'checked unit')} (one undo step)`;
    const sig = app.columns.map((c) => c.id).join(',');
    if (sig !== this.sig) { this.sig = sig; this.build(); }
    const selected = [...app.ui.selected].map((id) => app.s.rowById.get(id)).filter((r): r is NonNullable<typeof r> => r !== undefined);
    const th = app.s.settings.thousands;
    for (const col of app.columns) {
      const els = this.cards.get(col.id);
      if (els === undefined) continue;
      const cfg = app.ui.bulk.get(col.id) ?? { op: 'add' as BulkOpKind, value: '' };
      const v = parseCellInput(cfg.value);
      const p = bulkPreview(selected, col, cfg.op, v);
      const isArmed = v !== null;
      els.root.classList.toggle('armed', isArmed);
      if (document.activeElement !== els.select) els.select.value = cfg.op;
      if (document.activeElement !== els.input && els.input.value !== cfg.value) els.input.value = cfg.value;
      els.avg.textContent = p.avg === null ? (selected.length > 0 ? 'no field' : 'avg –') : `avg ${formatCell(p.avg, col, th)}`;
      if (isArmed && p.avg !== null && p.preview !== null) {
        fill(els.preview, `${formatCell(p.avg, col, th)} → `, h('b', { text: formatCell(p.preview, col, th) }), p.skipped > 0 ? h('span', { class: 'skip', text: ` · ${p.skipped} skipped` }) : null);
        els.preview.hidden = false;
      } else if (isArmed && p.skipped > 0) {
        fill(els.preview, h('span', { class: 'skip', text: `${plural(p.skipped, 'selected unit')} without ${col.label.toLowerCase()}` }));
        els.preview.hidden = false;
      } else {
        els.preview.hidden = true;
      }
    }
  }

  private build(): void {
    this.cards.clear();
    const sections = COLUMN_GROUPS.map((g) => {
      const cols = this.app.columns.filter((c) => c.group === g.id);
      if (cols.length === 0) return null;
      return h('div', { class: 'md-bulk-sec' }, h('div', { class: 'md-bulk-sec-label', text: g.label }), h('div', { class: 'md-bulk-cards' }, ...cols.map((c) => this.card(c))));
    });
    fill(this.body, h('div', { class: 'md-bulk-sections' }, ...sections));
  }

  private card(col: ModColumn): HTMLElement {
    const { app } = this;
    const id = `md-bulk-${col.id}`;
    const select = h('select', { class: 'md-select', id: `${id}-op`, 'aria-label': `${col.label}: operation`, 'data-bulk-op': col.id },
      ...BULK_OPS.map((op) => h('option', { value: op, text: OP_LABEL[op] }))) as HTMLSelectElement;
    const input = h('input', { class: 'md-bulk-input', id: `${id}-v`, inputmode: 'decimal', placeholder: '—', spellcheck: 'false', 'aria-label': `${col.label}: value`, 'data-bulk-value': col.id }) as HTMLInputElement;
    const set = (): void => {
      app.ui.bulk.set(col.id, { op: select.value as BulkOpKind, value: input.value });
      app.update();
    };
    select.addEventListener('change', set);
    input.addEventListener('input', set);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); this.apply(); } });
    const label = h('span', { class: 'md-card-bulk-label', text: col.label, title: col.label });
    const avg = h('span', { class: 'md-card-bulk-avg' });
    const preview = h('div', { class: 'md-card-bulk-preview', hidden: true });
    const root = h('div', { class: 'md-card-bulk', 'data-bulk-card': col.id },
      h('div', { class: 'md-card-bulk-top' }, label, avg),
      h('div', { class: 'md-card-bulk-row' }, h('div', { class: 'md-select-wrap' }, select, h('span', { class: 'md-select-caret' }, icon('chevronDown'))), input),
      preview);
    this.cards.set(col.id, { root, label, avg, select, input, preview });
    return root;
  }

  private openTemplates(): void {
    const { app } = this;
    openMenu(this.tplBtn, BULK_TEMPLATES.map((t) => ({
      label: t.label, icon: 'template' as const, act: `template-${t.id}`, title: `Fill in ${t.label} (${t.op === 'mul' ? '×' : '+'}${t.value} ${t.column}); Apply makes it`,
      onSelect: () => {
        app.ui.bulk.set(t.column, { op: t.op, value: String(t.value) });
        if (!app.s.settings.visible.includes(t.column)) app.s.updateSettings({ visible: toggleColumn(app.s.settings.visible, t.column) });
        else app.update();
      },
    })), { title: 'Load a preset', width: 250, label: 'Templates' });
  }

  apply(): void {
    const { app } = this;
    const edits = this.armed();
    const ids = [...app.ui.selected].filter((id) => app.s.rowById.has(id));
    if (ids.length === 0 || edits.length === 0) return;
    const desc = edits.map((e) => `${app.columns.find((c) => c.id === e.column)?.label ?? e.column} ${OP_WORD[e.op]}${e.value}`).join(', ');
    const r = app.s.bulk(ids, edits, `Bulk edit · ${desc} on ${plural(ids.length, 'unit')}`);
    if (!r.ok) { app.report(r); return; }
    const skipped = r.skipped ?? 0;
    app.report(r, `Applied ${desc} to ${plural(r.changed ?? 0, 'unit')}.${skipped > 0 ? ` ${plural(skipped, 'unit')} without the field ${skipped === 1 ? 'was' : 'were'} skipped.` : ''}`, true);
  }
}
