// Forge's inspect panel (plan 7 items 35 to 38): the unit's header (faction, type, name, id, favourite star), Reset unit (solar.io's per-unit restore, the first
// thing under the name), then the in-game panel's groups (cost and build, body, one block per weapon, armour by damage type, movement per set, vision) and the
// restart-only Special group. Each field: its default struck through when changed, the value (double-click or Enter to edit), its reset, and its provenance
// (base -> change -> result, with the profile). A shared weapon, armour or locomotor says who uses it and offers "This unit only / All N users".
import { bareId, formatNumber, inspectorView, parseCellInput } from '@threat-command/client/mods/index';
import type { InspectorField, InspectorGroup, InspectorSpecial, InspectorView } from '@threat-command/client/mods/index';
import type { Shell } from './shell';
import { btn, fill, h, icon, iconBtn, plural } from './dom';

export class Inspector {
  readonly el: HTMLElement;
  private readonly body: HTMLElement;
  private editingKey: string | null = null;
  private showAll = false;
  private error: { key: string; message: string } | null = null;

  constructor(private readonly app: Shell) {
    this.body = h('div', { class: 'md-insp-body md-scroll' });
    this.el = h('aside', { class: 'md-insp', 'aria-label': 'Inspect' },
      h('div', { class: 'md-insp-head' }, h('span', { class: 'md-insp-title' }, icon('inspect'), 'INSPECT'),
        iconBtn('close', 'Close the inspect panel', () => app.closeInspector(), 'md-iconbtn', 'close-inspect')),
      this.body);
  }

  update(): void {
    if (this.editingKey !== null && this.body.contains(document.activeElement)) return;
    this.editingKey = null;
    const { app } = this;
    const id = app.ui.activeUnit;
    const row = id === null ? undefined : app.s.rowById.get(id);
    if (id === null || row === undefined) {
      fill(this.body, h('div', { class: 'md-insp-empty' },
        h('div', { class: 'md-insp-empty-box' }, icon('inspect')),
        h('div', { class: 'md-insp-empty-t', text: 'Select a unit' }),
        h('div', { class: 'md-insp-empty-s', text: 'Click a unit name to see and edit its full stat sheet here, or to reset it to default.' })));
      return;
    }
    const s = app.s;
    const broken = !s.broken.ok;
    const view = inspectorView(s.ws, broken ? null : s.active, id, s.scopePrefs);
    const plan = s.unitResetPlan(id);
    const fav = s.state.favorites.includes(id);
    const star = h('button', { type: 'button', class: `md-iconbtn md-insp-star${fav ? ' on' : ''}`, 'aria-pressed': String(fav), 'aria-label': fav ? 'Remove from favourites' : 'Add to favourites', title: fav ? 'In your Favorites: click to take it out' : 'Add this unit to your Favorites', 'data-act': 'favorite' }, icon('star'));
    star.addEventListener('click', () => s.toggleFavorite(id));
    const colour = app.colourOf(row.side);
    const total = plan.own;
    const reset = btn({
      label: total > 0 ? `Reset unit to default · ${plural(total, 'change')}` : plan.shared.length > 0 ? 'Reset unit to default' : 'No changes to reset',
      icon: 'reset', cls: 'danger md-insp-reset', act: 'inspect-reset-unit', disabled: total === 0 && plan.shared.length === 0,
      title: total === 0 && plan.shared.length === 0 ? 'This unit has its default values: there is nothing to reset'
        : `Put ${row.name} back to its default values${total > 0 ? ` (${plural(total, 'change')})` : ''}. Asks first; Undo brings them back.`,
      onClick: () => void app.confirmResetUnit(id),
    });
    const sharedNote = plan.shared.length > 0
      ? h('div', { class: 'md-insp-reset-note', text: `${plan.shared.map((x) => `${bareId(x.entry)} is changed for all ${x.users} users`).join('; ')}. A unit reset keeps that unless you tick it in the dialog.` })
      : null;
    const head = h('div', { class: 'md-insp-unit' },
      h('div', { class: 'md-insp-meta' },
        h('span', { class: 'md-facdot', style: `background:${colour};box-shadow:0 0 8px ${colour}` }),
        h('span', { class: 'md-insp-fac', text: app.sideLabel(row.side) }),
        h('span', { class: 'md-type', style: app.categoryStyle(row.category), text: app.categoryText(row.category) }),
        star),
      h('div', { class: 'md-insp-name', 'data-act': 'inspect-name', text: row.name }),
      h('div', { class: 'md-insp-id', text: row.id }),
      reset, sharedNote,
      broken ? h('div', { class: 'md-insp-reset-note', text: 'The mod does not apply until its broken changes are dropped; these are the default values.' }) : null);
    const groups = view === null ? [] : view.groups.map((g) => this.group(id, g, broken));
    const special = view === null ? null : this.special(id, view, broken);
    const more = view !== null && view.groups.some((g) => g.fields.some((f) => !this.shown(f)))
      ? h('div', { style: 'padding:10px 18px 0' }, btn({ label: this.showAll ? 'Show the main fields only' : 'Show every field', cls: 'ghost sm', act: 'inspect-all-fields', title: this.showAll ? 'Hide the rarer fields that are zero or unchanged' : 'Also show the rarer fields (secondary damage, scatter, lift ...)', onClick: () => { this.showAll = !this.showAll; this.update(); } }))
      : null;
    const top = this.body.scrollTop;
    fill(this.body, head, ...groups, special, more, h('div', { style: 'height:20px' }));
    this.body.scrollTop = top;
  }

  /** Core fields always; the others (secondary damage, scatter, rarer damage types) when changed or not zero, or when "Show every field" is on. */
  private shown(f: InspectorField): boolean {
    if (this.showAll || f.modified) return true;
    const core = (f.view.row === 'armor.damagePercent') ? ['armorPiercing', 'explosion', 'smallArms', 'gattling', 'infantryMissile', 'jetMissiles', 'flame', 'laser', 'crush'].includes(f.view.path.slice('damagePercent.'.length)) : true;
    const rare = ['weapon.damage.secondary', 'weapon.damage.secondaryRadius', 'weapon.minRange', 'weapon.autoReloadWhenIdleMs', 'weapon.preAttackDelayMs', 'weapon.scatter.radius', 'weapon.scatter.vsInfantry',
      'movement.accelerationDamaged', 'movement.turnRateDamagedDegPerSec', 'movement.minSpeed', 'movement.lift', 'movement.liftDamaged'].includes(f.view.row);
    return core && (!rare || (typeof f.value === 'number' && f.value !== 0));
  }

  private group(unitId: string, g: InspectorGroup, broken: boolean): HTMLElement | null {
    const fields = g.fields.filter((f) => this.shown(f));
    if (fields.length === 0) return null;
    const { app } = this;
    const sharedUsers = g.shared?.users ?? 0;
    const def = g.shared !== null && g.entry !== null
      ? h('div', { class: 'md-insp-def' },
        g.clonedFrom !== null ? 'This unit\'s own copy of ' : '', h('span', { class: 'md-mono', text: bareId(g.shared.id) }),
        sharedUsers > 1 ? ` · used by ${plural(sharedUsers, 'unit')}` : ' · used by this unit only')
      : null;
    let seg: HTMLElement | null = null;
    if (g.shared !== null && sharedUsers > 1 && !broken) {
      const opt = (scope: 'unit' | 'all', text: string): HTMLButtonElement => {
        const tip = scope === 'unit' ? `A change here applies to ${app.s.rowById.get(unitId)?.name ?? 'this unit'} only (it gets its own copy of ${g.title.toLowerCase()})`
          : `A change here applies to all ${sharedUsers} units that share this ${g.title.toLowerCase()}`;
        const b = h('button', { type: 'button', class: g.scope === scope ? 'on' : '', 'aria-pressed': String(g.scope === scope), 'data-scope': scope, title: tip, text });
        b.addEventListener('click', () => { if (g.scope !== scope) app.report(app.s.setScope(unitId, g, scope)); });
        return b;
      };
      seg = h('div', { class: 'md-seg', role: 'group', 'aria-label': `${g.title}: who a change applies to` }, opt('unit', 'This unit only'), opt('all', `All ${sharedUsers} users`));
    }
    return h('section', { class: 'md-insp-group', 'data-group': g.key },
      h('div', { class: 'md-insp-glabel', text: g.title }), def, seg,
      ...fields.flatMap((f) => this.field(unitId, g, f, broken)));
  }

  private field(unitId: string, g: InspectorGroup, f: InspectorField, broken: boolean): HTMLElement[] {
    const { app } = this;
    const key = `${g.key}|${f.view.path}`;
    const th = app.s.settings.thousands;
    const unit = f.unit && f.unit !== '$' ? ` (${f.unit})` : '';
    const num = typeof f.value === 'number' ? f.value : null;
    const value = h('button', { type: 'button', class: `md-field-value${f.modified ? ' mod' : ''}`, title: broken ? 'Drop the broken changes to edit' : 'Double-click or press Enter to edit', 'data-field': f.view.path, disabled: broken || num === null },
      num === null ? '—' : formatNumber(num, th));
    const start = f.view.base !== undefined ? f.view.base : f.view.steps[0]?.before;
    const row = h('div', { class: 'md-field', 'data-field-row': f.view.path },
      h('span', { class: 'md-field-label', title: `${f.label}${unit}`, text: `${f.label}${unit}` }),
      f.modified && typeof start === 'number' ? h('span', { class: 'md-field-orig', title: 'Default', text: formatNumber(start, th) }) : null,
      value,
      f.patch !== null && !broken ? this.resetBtn(`Reset ${f.label.toLowerCase()} to default`, () => app.report(app.s.resetInspectorField(unitId, g, f), `${f.label} back to default.`, true)) : h('span', { class: 'md-field-spacer' }));
    const edit = (): void => {
      if (num === null || broken) return;
      this.editingKey = key;
      const input = h('input', { class: 'md-field-input', value: String(num), inputmode: 'decimal', 'aria-label': f.label, 'data-act': 'field-input' }) as HTMLInputElement;
      value.replaceWith(input);
      input.focus();
      input.select();
      let done = false;
      const commit = (keep: boolean): void => {
        if (done) return;
        const n = parseCellInput(input.value);
        if (n === null || n === num) { done = true; this.editingKey = null; this.error = null; this.update(); return; }
        const r = app.s.editField(unitId, g, f, n);
        if (!r.ok && keep) { this.error = { key, message: r.message }; this.showError(row, r.message); input.focus(); return; }
        done = true;
        this.editingKey = null;
        this.error = null;
        if (!r.ok) app.report(r); else if (r.message) app.report(r);
        this.update();
      };
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); commit(true); }
        else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done = true; this.editingKey = null; this.update(); }
      });
      input.addEventListener('blur', () => commit(false));
    };
    value.addEventListener('dblclick', edit);
    value.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); edit(); } });
    const out: HTMLElement[] = [row];
    if (f.modified && f.provenance.steps.length > 0) {
      const p = f.provenance;
      out.push(h('div', { class: 'md-field-prov', 'data-prov': f.view.path },
        `${p.origin.kind === 'clone' ? `copy of ${bareId(p.origin.from)}: ` : 'default '}${p.start} → `,
        ...p.steps.flatMap((st, i) => [i > 0 ? ' → ' : '', h('b', { text: st.opText }), ` · ${st.label}`]),
        p.steps.length === 1 && p.steps[0]?.op === 'set' ? '' : ` = ${p.result}`));
    }
    return out;
  }

  private special(unitId: string, view: InspectorView, broken: boolean): HTMLElement | null {
    if (view.special.length === 0) return null;
    const { app } = this;
    const th = app.s.settings.thousands;
    const rows = view.special.map((sp: InspectorSpecial) => {
      const value = h('button', { type: 'button', class: `md-field-value${sp.modified ? ' mod' : ''}`, title: 'Double-click or press Enter to edit', 'data-field': sp.column.id, disabled: broken }, formatNumber(sp.value, th));
      const row = h('div', { class: 'md-field', 'data-field-row': sp.column.id },
        h('span', { class: 'md-field-label', text: sp.column.label }),
        sp.modified ? h('span', { class: 'md-field-orig', text: formatNumber(sp.base, th) }) : null,
        value,
        sp.modified && !broken ? this.resetBtn(`Reset ${sp.column.label.toLowerCase()} to default`, () => app.report(app.s.resetCell(unitId, sp.column.id), `${sp.column.label} back to default.`, true)) : h('span', { class: 'md-field-spacer' }));
      const edit = (): void => {
        if (broken) return;
        this.editingKey = `special|${sp.column.id}`;
        const input = h('input', { class: 'md-field-input', value: String(sp.value), inputmode: 'numeric', 'aria-label': sp.column.label, 'data-act': 'field-input' }) as HTMLInputElement;
        value.replaceWith(input);
        input.focus();
        input.select();
        let done = false;
        const commit = (keep: boolean): void => {
          if (done) return;
          const n = parseCellInput(input.value);
          if (n === null || n === sp.value) { done = true; this.editingKey = null; this.update(); return; }
          const r = app.s.editCell(unitId, sp.column.id, n);
          if (!r.ok && keep) { this.showError(row, r.message); input.focus(); return; }
          done = true;
          this.editingKey = null;
          if (!r.ok || r.message) app.report(r);
          this.update();
        };
        input.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') { e.preventDefault(); commit(true); }
          else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done = true; this.editingKey = null; this.update(); }
        });
        input.addEventListener('blur', () => commit(false));
      };
      value.addEventListener('dblclick', edit);
      value.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); edit(); } });
      return row;
    });
    return h('section', { class: 'md-insp-group', 'data-group': 'special' },
      h('div', { class: 'md-insp-glabel' }, 'Special', h('span', { class: 'md-next-tag', title: 'A running game cannot change these: they apply from the next game', text: 'next game' })),
      ...rows);
  }

  private resetBtn(label: string, onClick: () => void): HTMLButtonElement {
    const b = h('button', { type: 'button', class: 'md-field-reset', title: label, 'aria-label': label, 'data-act': 'field-reset' }, icon('reset'));
    b.addEventListener('click', onClick);
    return b;
  }

  private showError(row: HTMLElement, message: string): void {
    row.nextElementSibling?.classList.contains('md-field-error') && row.nextElementSibling.remove();
    row.after(h('div', { class: 'md-field-error', role: 'alert', 'data-act': 'field-error', text: message }));
  }
}
