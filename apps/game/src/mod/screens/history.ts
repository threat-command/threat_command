// Forge's Version History (plan 7 items 55 and 56): a timeline, newest first, of every step (Edit, Bulk, Reset, Import, Export, Profile), with its title,
// time and detail. A step whose version is still kept (the last 50) can be restored: its profile goes back to exactly that overlay, as one undo step.
import { canRestore } from '@threat-command/client/mods/index';
import { stackHash } from '@threat-command/packs';
import type { ModHistoryEntry, ModHistoryKind } from '@threat-command/client/mods/index';
import type { Shell } from '../ui/shell';
import { ago, btn, h } from '../ui/dom';

// the colours are the page's tokens (mod.css), so an edit wears the game's accent and a bulk edit its control colour
const TAG: Record<ModHistoryKind, { label: string; colour: string }> = {
  edit: { label: 'Edit', colour: 'var(--md-accent)' },
  bulk: { label: 'Bulk', colour: 'var(--md-control)' },
  reset: { label: 'Reset', colour: 'var(--md-danger)' },
  import: { label: 'Import', colour: 'var(--md-info)' },
  export: { label: 'Export', colour: 'var(--md-success)' },
  profile: { label: 'Profile', colour: 'var(--md-tan)' },
};

export function renderHistory(app: Shell, root: HTMLElement): void {
  root.style.maxWidth = '820px';
  const s = app.s;
  const entries = [...s.state.history].reverse();
  const currentHash = new Map(s.profiles.map((p) => [p.overlay.id, stackHash([p.overlay])]));
  root.append(h('h2', { class: 'md-h2', text: 'Version history' }),
    h('div', { class: 'md-lead', style: 'margin-bottom:20px', text: `Every edit, bulk change, restore, import and export of ${app.meta.label}'s mods, newest first. Restore puts a profile back to the version that step made (the last 50 are kept).` }));
  if (entries.length === 0) { root.append(h('div', { class: 'md-plain', text: 'Nothing has happened yet.' })); return; }
  root.append(h('div', { class: 'md-timeline', 'data-act': 'timeline' }, ...entries.map((e: ModHistoryEntry) => {
    const t = TAG[e.kind];
    const restorable = canRestore(s.state, e) && e.profile !== null && currentHash.get(e.profile) !== e.stackHash;
    const isCurrent = e.profile !== null && e.stackHash !== undefined && currentHash.get(e.profile) === e.stackHash;
    const profile = e.profile === null ? null : s.profiles.find((p) => p.overlay.id === e.profile)?.overlay.label ?? e.profile;
    return h('div', { class: 'md-tl-item', 'data-history': e.kind },
      h('span', { class: 'md-tl-dot', style: `background:${t.colour}` }),
      h('div', { class: 'md-tl-top' },
        h('span', { class: 'md-tl-tag', style: `color:${t.colour};background:color-mix(in srgb, ${t.colour} 14%, transparent)`, text: t.label }),
        h('span', { class: 'md-tl-title', text: e.title }),
        h('span', { class: 'md-tl-time', title: e.at, text: ago(e.at) })),
      h('div', { class: 'md-tl-detail' },
        h('span', { text: [e.detail, profile ? `in "${profile}"` : null, e.changes > 0 ? `${e.changes} ${e.changes === 1 ? 'change' : 'changes'}` : null].filter(Boolean).join(' · ') }),
        isCurrent ? h('span', { class: 'md-tag active', text: 'current' }) : null,
        restorable ? btn({ label: 'Restore', cls: 'sm', act: 'history-restore', title: 'Put the profile back to the version this step made', onClick: () => app.report(s.restore(e), `Restored "${profile ?? ''}" to that version.`, true) }) : null));
  })));
}
