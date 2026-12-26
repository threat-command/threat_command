// Forge's Settings (plan 7 items 58, 59 and 61): General (number format, row density), Data (highlight modified cells, confirm destructive actions, apply
// changes to a running game, show every object; every change saves at once), where mods are saved, and the danger zone: Reset a faction, Reset all
// factions (solar.io's whole-game restore) and Play Vanilla.
import type { ModSettings } from '@threat-command/client/mods/index';
import type { Shell } from '../ui/shell';
import { btn, h, toggle } from '../ui/dom';
import { openMenu } from '../ui/menus';
import { hostLabel } from '../ui/sidebar';

function seg<T extends string>(value: T, options: readonly { value: T; label: string; title: string }[], label: string, onPick: (v: T) => void, act: string): HTMLElement {
  return h('div', { class: 'md-seg', role: 'group', 'aria-label': label, style: 'margin:0', 'data-act': act },
    ...options.map((o) => {
      const b = h('button', { type: 'button', class: o.value === value ? 'on' : '', 'aria-pressed': String(o.value === value), 'data-value': o.value, title: o.title, text: o.label });
      b.addEventListener('click', () => onPick(o.value));
      return b;
    }));
}

const row = (label: string, hint: string, control: HTMLElement): HTMLElement =>
  h('div', { class: 'md-set-row' }, h('div', {}, h('div', { class: 'md-set-label', text: label }), h('div', { class: 'md-set-hint', text: hint })), control);

export function renderSettings(app: Shell, root: HTMLElement): void {
  root.style.maxWidth = '720px';
  root.style.display = 'flex';
  root.style.flexDirection = 'column';
  root.style.gap = '20px';
  const s = app.s;
  const st = s.settings;
  const set = (patch: Partial<ModSettings>): void => s.updateSettings(patch);
  const flag = (k: 'highlight' | 'confirm' | 'allObjects', label: string, hint: string): HTMLElement => {
    const on = k === 'highlight' ? st.highlight !== false : st[k];
    return row(label, hint, toggle(on, label, (v) => set({ [k]: v } as Partial<ModSettings>), `setting-${k}`, `${on ? 'On' : 'Off'}: click to turn "${label}" ${on ? 'off' : 'on'}`));
  };
  const where = app.deps.storeKind === 'dev' ? `On the game service (${hostLabel()}), in its mods folder. Every browser that opens this game there sees the same mods.`
    : app.deps.storeKind === 'browser' ? 'In this browser only. Clearing its site data removes them: export a backup to keep a copy.'
      : 'Nowhere: this browser blocks storage. Export your changes to keep them.';
  const tree = app.tree();
  const facBtn = btn({ label: 'Reset a faction', icon: 'reset', cls: 'danger', act: 'reset-faction', title: "Choose a faction to put back to its default values (asks first; Undo brings it back)", onClick: () => openMenu(facBtn, tree.map((n) => ({
    label: n.label, meta: `${n.count} units`, act: `reset-faction-${n.side ?? 'none'}`, title: `Put the ${n.count} units of ${n.label} back to their default values (asks first)`, onSelect: () => void app.confirmResetFaction(n.side),
  })), { title: 'Reset to default', width: 230, label: 'Reset a faction', align: 'left' }) });
  facBtn.setAttribute('aria-haspopup', 'menu');
  root.append(
    h('div', {}, h('div', { class: 'md-h3 first', text: 'General' }), h('div', { class: 'md-set-card' },
      row('Number format', 'Thousands separators in the grid', seg(st.thousands ? 'on' : 'off', [{ value: 'on', label: '1,234', title: 'Show numbers with thousands separators (1,234)' }, { value: 'off', label: '1234', title: 'Show numbers without separators (1234)' }], 'Number format', (v) => set({ thousands: v === 'on' }), 'setting-thousands')),
      row('Row density', 'Compact rows are 30 px, comfortable 38 px', seg(st.density, [{ value: 'compact', label: 'Compact', title: 'Rows 30 px tall: more units on screen' }, { value: 'comfortable', label: 'Comfortable', title: 'Rows 38 px tall: easier to read' }], 'Row density', (v) => set({ density: v }), 'setting-density')))),
    h('div', {}, h('div', { class: 'md-h3 first', text: 'Data' }), h('div', { class: 'md-set-card' },
      flag('highlight', 'Highlight modified cells', 'Colour changed values and mark their units with a dot'),
      flag('confirm', 'Confirm destructive actions', 'Ask before Reset unit, Reset a faction, Reset all and Delete (Undo works either way)'),
      row('When changes apply', 'Edits never change a game that is already running', h('span', { class: 'md-mono', style: 'font-size:11px;color:var(--md-text-muted-2)', text: 'next game' })),
      flag('allObjects', 'Show every object', 'Projectiles, props and spawned objects as well as what the skirmish can build'),
      row('Saving', 'Every change is saved as you make it', h('span', { class: 'md-mono', style: 'font-size:11px;color:var(--md-text-muted-2)', text: 'always on' })),
      row('Where mods are saved', where, btn({ label: 'Export a backup', icon: 'export', cls: 'sm', act: 'settings-export', title: 'Open Export, to save your mods to a file', onClick: () => app.go('export') })))),
    h('div', {}, h('div', { class: 'md-h3 first danger', text: 'Reset to default' }), h('div', { class: 'md-danger-card' },
      h('div', { class: 'md-danger-text', text: `Put units back to ${app.meta.label}'s default values. A reset removes changes from the active profile${s.active ? ` ("${s.active.label}")` : ''}; the profile stays, and Undo brings the changes back. Play Vanilla keeps every profile and plays none.` }),
      h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap' },
        h('div', { class: 'md-pop-anchor' }, facBtn),
        btn({ label: 'Reset all factions', icon: 'reset', cls: 'danger', act: 'reset-all-factions', disabled: s.modifiedCount === 0, title: s.modifiedCount === 0 ? 'Nothing is changed: every unit has its default values' : 'Put every unit of every faction back to its default values (asks first; Undo brings them back)', onClick: () => void app.confirmResetAll() }),
        btn({ label: 'Play Vanilla', icon: 'vanilla', cls: 'ghost', act: 'settings-vanilla', disabled: s.active === null, title: s.active === null ? 'The game already plays with no mod' : 'Play the game with no mod. Every profile is kept.', onClick: () => app.useVanilla() })))));
}
