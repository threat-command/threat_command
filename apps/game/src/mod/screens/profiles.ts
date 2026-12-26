// Forge's Profiles screen (plan 7 items 42 to 47): the active profile (what the game plays) with its focus, changes, units and updated time; every other
// profile as a card with Load and a menu (Rename, Duplicate, Export, Delete); New profile; Use Vanilla (play no mod); and Forge's "Preset boosts" as the
// Templates applied to one type of unit. A profile that no longer applies says so on its card.
import { BULK_TEMPLATES, CATEGORIES, categoryCounts, changeCount, focusOf, unitChanges } from '@threat-command/client/mods/index';
import { serializeOverlay } from '@threat-command/client/tuning/storage';
import type { ModProfile } from '@threat-command/client/mods/index';
import type { Shell } from '../ui/shell';
import { ago, btn, download, h, icon, plural } from '../ui/dom';
import { confirmDialog, promptDialog, toast } from '../ui/dialogs';
import { openMenu } from '../ui/menus';

export function profileFileName(app: Shell, p: ModProfile): string { return `${app.meta.id}-${p.overlay.id}.json`; }

export function exportProfile(app: Shell, p: ModProfile): void {
  const name = profileFileName(app, p);
  download(name, serializeOverlay(p.overlay));
  app.s.recordExport(name, p.overlay);
  toast(`Saved ${name} to your downloads.`);
}

export async function newProfile(app: Shell): Promise<void> {
  const name = await promptDialog({ title: 'New profile', label: 'Name', value: `${app.meta.label} mod ${app.s.profiles.length + 1}`, confirm: 'Create', act: 'prompt-create' });
  if (name === null) return;
  app.report(app.s.newProfile(name), undefined, true);
}

async function rename(app: Shell, p: ModProfile): Promise<void> {
  const name = await promptDialog({ title: 'Rename profile', label: 'Name', value: p.overlay.label, confirm: 'Rename', act: 'prompt-rename' });
  if (name === null || name === p.overlay.label) return;
  app.report(app.s.rename(p.overlay.id, name), `Renamed to "${name}".`, true);
}

async function remove(app: Shell, p: ModProfile): Promise<void> {
  const active = app.s.state.active === p.overlay.id;
  const res = await confirmDialog({
    title: `Delete "${p.overlay.label}"?`,
    body: [h('b', { text: plural(changeCount(p.overlay), 'change') }), active ? ' go with it, and the game plays Vanilla. ' : ' go with it. ', 'You can undo this; export it first to keep a file.'],
    confirm: 'Delete profile', act: 'confirm-delete-profile',
  });
  if (!res.ok) return;
  app.report(app.s.deleteProfile(p.overlay.id), `Deleted "${p.overlay.label}".`, true);
}

/** The card's swatch: the colour of the one side a profile changes, else neutral. */
function focusColour(app: Shell, p: ModProfile): string {
  const f = focusOf(unitChanges(app.s.ws, p.overlay), app.s.rows);
  return f.sides.length === 1 ? app.colourOf(f.sides[0] as string) : 'var(--md-cat-structure)';
}

function focusText(app: Shell, p: ModProfile): string {
  const f = focusOf(unitChanges(app.s.ws, p.overlay), app.s.rows);
  if (f.units === 0) return 'No changes yet';
  if (f.sides.length === 0) return 'Objects with no faction';
  return f.sides.map((s) => app.sideLabel(s)).join(' + ');
}

export function renderProfiles(app: Shell, root: HTMLElement): void {
  root.style.maxWidth = '1080px';
  const s = app.s;
  const active = s.active === null ? null : (s.profiles.find((p) => p.overlay.id === s.state.active) ?? null);
  root.append(h('div', { class: 'md-screen-head' },
    h('div', {}, h('h2', { class: 'md-h2', text: 'Saved profiles' }),
      h('div', { class: 'md-lead', text: `A profile is one mod for ${app.meta.label}. The game plays the active one from the next match; Use Vanilla plays none. Every profile is kept until you delete it.` })),
    btn({ label: 'New profile', icon: 'plus', cls: 'primary lg', act: 'new-profile', title: 'Start a new, empty mod and make it the one the game plays', onClick: () => void newProfile(app) })));

  // the active profile (or Vanilla)
  if (active !== null) {
    const changes = changeCount(active.overlay);
    const units = unitChanges(s.ws, active.overlay).size;
    const rep = s.broken;
    root.append(h('div', { class: 'md-active-card', 'data-act': 'active-profile' },
      h('div', { class: 'md-active-meta' },
        h('span', { class: 'md-tag active', text: 'Active' }),
        h('span', { class: 'md-meta-text', text: `${focusText(app, active)}` }),
        rep.ok ? null : h('span', { class: 'md-tag warn', text: `${rep.broken.length} no longer apply` })),
      h('div', { class: 'md-active-name', text: active.overlay.label }),
      h('div', { class: 'md-active-desc', text: active.overlay.description ?? `The mod the ${app.meta.label} game plays. Edits in the Unit Editor go here.` }),
      h('div', { class: 'md-stats' },
        h('span', {}, 'changes ', h('b', { class: 'accent', text: String(changes) })),
        h('span', {}, 'units ', h('b', { text: String(units) })),
        h('span', {}, 'id ', h('b', { text: active.overlay.id })),
        h('span', {}, 'updated ', h('b', { text: ago(active.updatedAt) }))),
      h('div', { class: 'md-actions' },
        btn({ label: 'Open in Unit Editor', icon: 'editor', cls: 'apply', act: 'open-editor', title: 'Change the units of this profile in the Unit Editor', onClick: () => app.go('editor') }),
        btn({ label: 'Duplicate', icon: 'copy', act: 'duplicate-active', title: 'Make a copy of this profile, to try changes without losing it', onClick: () => app.report(s.duplicate(active.overlay.id), 'Duplicated.', true) }),
        btn({ label: 'Rename', icon: 'pencil', act: 'rename-active', title: 'Give this profile a new name', onClick: () => void rename(app, active) }),
        btn({ label: 'Export', icon: 'export', act: 'export-active', title: 'Save this profile as a file in your downloads', onClick: () => exportProfile(app, active) }),
        btn({ label: 'Use Vanilla', icon: 'vanilla', cls: 'ghost', act: 'use-vanilla', title: 'Play the game with no mod; this profile is kept', onClick: () => app.useVanilla() }))));
  } else {
    root.append(h('div', { class: 'md-active-card vanilla', 'data-act': 'active-profile' },
      h('div', { class: 'md-active-meta' }, h('span', { class: 'md-tag vanilla', text: 'Playing Vanilla' })),
      h('div', { class: 'md-active-name', text: `Vanilla ${app.meta.label}` }),
      h('div', { class: 'md-active-desc', text: s.profiles.length > 0 ? 'The game plays its default values. Load a profile below, or edit a unit to start a new one.' : 'The game plays its default values. Edit a unit in the Unit Editor, or make a new profile, to start a mod.' }),
      h('div', { class: 'md-actions' }, btn({ label: 'Open the Unit Editor', icon: 'editor', cls: 'apply', act: 'open-editor', title: 'Change units in the Unit Editor: the first change starts a new profile', onClick: () => app.go('editor') }))));
  }

  // every other profile
  const others = s.profiles.filter((p) => p.overlay.id !== s.state.active);
  root.append(h('h3', { class: 'md-h3 first', text: 'Other profiles' }));
  if (others.length === 0) root.append(h('div', { class: 'md-plain', text: active === null ? 'No profiles yet.' : 'No other profiles.' }));
  else root.append(h('div', { class: 'md-pgrid' }, ...others.map((p) => {
    const rep = s.reportOf(p.overlay);
    const more = h('button', { type: 'button', class: 'md-btn sm', 'aria-label': `More actions for ${p.overlay.label}`, title: `More for ${p.overlay.label}: rename, duplicate, export, delete`, 'aria-haspopup': 'menu', 'data-act': 'profile-more' }, icon('more'));
    more.addEventListener('click', () => openMenu(more, [
      { label: 'Rename', icon: 'pencil', act: 'menu-rename', title: `Give ${p.overlay.label} a new name`, onSelect: () => void rename(app, p) },
      { label: 'Duplicate', icon: 'copy', act: 'menu-duplicate', title: `Make a copy of ${p.overlay.label}`, onSelect: () => app.report(s.duplicate(p.overlay.id), 'Duplicated.', true) },
      { label: 'Export', icon: 'export', act: 'menu-export', title: `Save ${p.overlay.label} as a file in your downloads`, onSelect: () => exportProfile(app, p) },
      { label: 'Delete', icon: 'trash', tone: 'danger', act: 'menu-delete', title: `Delete ${p.overlay.label} (asks first)`, onSelect: () => void remove(app, p) },
    ], { label: `${p.overlay.label} actions`, width: 190 }));
    return h('div', { class: 'md-card', 'data-profile': p.overlay.id },
      h('div', { class: 'md-pcard-top' }, h('span', { class: 'md-swatch', style: `width:8px;height:8px;border-radius:2px;background:${focusColour(app, p)}` }),
        h('span', { class: 'md-meta-text', text: focusText(app, p) }), rep.ok ? null : h('span', { class: 'md-tag warn', text: `${rep.broken.length} no longer apply` })),
      h('div', { class: 'md-pcard-name', text: p.overlay.label }),
      h('div', { class: 'md-pcard-desc', text: p.overlay.description ?? (p.overlay.source?.tool === 'mod-app' ? 'Made in the mod app.' : `Imported (${p.overlay.source?.tool ?? 'file'}).`) }),
      h('div', { class: 'md-pcard-stats' }, h('span', { text: plural(changeCount(p.overlay), 'change') }), h('span', { text: ago(p.updatedAt) })),
      h('div', { class: 'md-pcard-actions' }, btn({ label: 'Load', cls: 'sm grow', act: 'load-profile', title: 'Make this the mod the game plays', onClick: () => app.report(s.load(p.overlay.id), `"${p.overlay.label}" is now the mod the game plays.`, true) }), h('div', { class: 'md-pop-anchor' }, more)));
  })));

  // preset boosts: a template over one type of unit
  root.append(h('h3', { class: 'md-h3', text: 'Preset boosts' }),
    h('div', { class: 'md-lead', style: 'margin:-6px 0 12px', text: 'Apply one of the Bulk Edit templates to every unit of a type, in the active profile. One undo step.' }));
  const counts = categoryCounts(s.rows);
  root.append(h('div', { class: 'md-presets' }, ...BULK_TEMPLATES.map((t) => {
    const select = h('select', { class: 'md-select', 'aria-label': `${t.label}: which units`, 'data-preset-target': t.id },
      h('option', { value: 'all', text: `All units (${s.rows.length})` }),
      ...CATEGORIES.filter((c) => counts[c] > 0).map((c) => h('option', { value: c, text: `${app.categoryText(c)} (${counts[c]})` }))) as HTMLSelectElement;
    const apply = btn({ label: 'Apply preset', cls: 'sm accent-outline', act: `preset-${t.id}`, title: `${t.label} on the units picked beside it, in the active profile (one undo step)`, onClick: () => {
      const ids = s.rows.filter((r) => select.value === 'all' || r.category === select.value).map((r) => r.id);
      const which = select.value === 'all' ? 'all units' : `${select.value} units`;
      const r = s.bulk(ids, [{ column: t.column, op: t.op, value: t.value }], `Preset · ${t.label} on ${which}`);
      app.report(r, `${t.label} applied to ${plural(r.ok ? (r.changed ?? 0) : 0, 'unit')}.`, true);
    } });
    return h('div', { class: 'md-preset' }, h('div', { class: 'md-preset-name', text: t.label }),
      h('div', { class: 'md-preset-detail', text: `${t.op === 'mul' ? '×' : '+'}${t.value} ${t.column === 'maxHealth' ? 'max health' : t.column === 'buildTime' ? 'build time' : t.column}` }),
      h('div', { class: 'md-preset-row' }, h('div', { class: 'md-select-wrap' }, select, h('span', { class: 'md-select-caret' }, icon('chevronDown'))), apply));
  })));
}
