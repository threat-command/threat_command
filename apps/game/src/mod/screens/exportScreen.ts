// Forge's Export screen, adapted (plan 7 items 50 to 54): the modified-fields count, the output (one profile as `gen.overlay/1`, or every profile as a
// `gen.modstate/0` backup), what the file holds, Download and Copy, a preview of the exact file, a deterministic summary of every change (by unit: field
// default -> new; no LLM: the page calls out to nothing and the summary must be exact), and the recent exports from History with their stack hash.
import { changeCount, changeSummary, serializeModState, summaryText, versionFor } from '@threat-command/client/mods/index';
import { serializeOverlay } from '@threat-command/client/tuning/storage';
import type { Shell } from '../ui/shell';
import { ago, btn, download, h, icon, plural } from '../ui/dom';
import { toast } from '../ui/dialogs';

let format: 'profile' | 'backup' = 'profile';
let preview = false;

function backupName(app: Shell): string { return `${app.meta.id}-mods-backup.json`; }

async function copy(text: string, what: string): Promise<void> {
  try { await navigator.clipboard.writeText(text); toast(`Copied ${what} to the clipboard.`); } catch { toast('This browser did not allow copying; use Download instead.', { tone: 'error' }); }
}

export function renderExport(app: Shell, root: HTMLElement): void {
  root.style.maxWidth = '920px';
  const s = app.s;
  const active = s.active;
  const profileName = active === null ? null : `${app.meta.id}-${active.id}.json`;
  const text = format === 'profile' ? (active === null ? null : serializeOverlay(active)) : serializeModState(s.state);
  const fileName = format === 'profile' ? profileName : backupName(app);
  const fmt = (id: 'profile' | 'backup', label: string, hint: string, tip: string): HTMLButtonElement => {
    const b = h('button', { type: 'button', class: `md-format${format === id ? ' on' : ''}`, 'aria-pressed': String(format === id), 'data-format': id, title: tip }, label, h('span', { text: hint }));
    b.addEventListener('click', () => { format = id; app.refreshScreen(); });
    return b;
  };
  root.append(
    h('h2', { class: 'md-h2', text: 'Export mods' }),
    h('div', { class: 'md-lead', style: 'margin-bottom:18px', text: `Save a mod as a file: to keep a copy, to move it to another browser or computer, or to send it to someone. The same mod always gives the same file.` }),
    h('div', { class: 'md-row2' },
      h('div', { class: 'md-card', style: 'flex:1' },
        h('div', { style: 'font-size:11.5px;color:var(--md-text-muted-1)', text: 'Modified fields' }),
        h('div', { class: 'md-bignum', 'data-act': 'export-count', text: String(active === null ? 0 : changeCount(active)) }),
        h('div', { style: 'font-size:10.5px;color:var(--md-text-muted-4)', text: active === null ? 'Vanilla: no profile is active' : `in "${active.label}"` })),
      h('div', { class: 'md-card', style: 'flex:2' },
        h('div', { style: 'font-size:11.5px;color:var(--md-text-muted-1);margin-bottom:10px', text: 'Output' }),
        h('div', { class: 'md-formats' }, fmt('profile', 'Active profile', 'gen.overlay/1 · one mod', 'Export the active profile only: one mod, to keep or to share'),
          fmt('backup', 'Full backup', 'gen.modstate/0 · every profile', 'Export every profile and your settings: a backup of all your mods')))));

  root.append(h('div', { class: 'md-card', style: 'margin-bottom:18px' },
    h('div', { class: 'md-h3 first', style: 'margin-bottom:10px', text: 'What the file holds' }),
    ...(format === 'profile'
      ? [
        ['Profile', active === null ? 'none: the game plays Vanilla' : `"${active.label}" (${active.id})`],
        ['Changes', active === null ? '0' : `${plural(changeCount(active), 'change')} in ${plural(active.patches.length, 'patch', 'patches')}`],
        ['Made for', `${app.meta.label} · ${app.meta.rulesPack} ${app.meta.schema}`],
        ['Opens in', 'this mod app (Import), the in-game tuning panel, npm run overlay'],
      ]
      : [
        ['Profiles', `${plural(s.profiles.length, 'profile')}${s.state.active ? `, "${s.active?.label ?? ''}" active` : ', Vanilla active'}`],
        ['Also', `${plural(s.state.favorites.length, 'favourite')}, ${plural(s.state.history.length, 'History entry', 'History entries')}, settings`],
        ['Made for', `${app.meta.label} only`],
        ['Opens in', 'this mod app (Import adds every profile)'],
      ]).map(([k, v]) => h('div', { style: 'display:flex;gap:10px;align-items:center;padding:7px 0;border-bottom:1px solid var(--md-hairline)' },
      h('span', { style: 'color:var(--md-success);display:flex' }, icon('check')), h('span', { style: 'width:90px;font-size:11.5px;color:var(--md-text-muted-2)', text: k as string }),
      h('span', { class: 'md-mono', style: 'flex:1;font-size:12px;color:var(--md-text-value);overflow-wrap:anywhere', text: v as string })))));

  root.append(h('div', { style: 'display:flex;align-items:center;gap:12px;margin-bottom:12px;flex-wrap:wrap' },
    btn({ label: 'Download', icon: 'export', cls: 'primary lg', act: 'export-download', disabled: text === null, title: text === null || fileName === null ? 'Nothing to export: the game plays Vanilla' : `Save ${fileName} to your downloads`, onClick: () => {
      if (text === null || fileName === null) return;
      download(fileName, text);
      s.recordExport(fileName, format === 'profile' ? active : null);
      toast(`Saved ${fileName} to your downloads.`);
    } }),
    btn({ label: 'Copy to clipboard', icon: 'copy', cls: 'lg', act: 'export-copy', disabled: text === null, title: text === null ? 'Nothing to export: the game plays Vanilla' : 'Copy the whole file as text, to paste it somewhere', onClick: () => { if (text !== null) void copy(text, 'the file'); } }),
    btn({ label: preview ? 'Hide preview' : 'Preview file', cls: 'lg', act: 'export-preview', disabled: text === null, title: text === null ? 'Nothing to export: the game plays Vanilla' : preview ? 'Hide the file' : 'Show the file here before you save it', onClick: () => { preview = !preview; app.refreshScreen(); } }),
    h('span', { class: 'md-mono', style: 'font-size:11px;color:var(--md-text-muted-4)', text: text === null ? 'Nothing to export' : `${(new TextEncoder().encode(text).length / 1024).toFixed(1)} KB · ${fileName}` })));
  if (preview && text !== null) root.append(h('div', { class: 'md-log md-scroll', style: 'margin-bottom:18px;max-height:320px;line-height:1.5', 'data-act': 'export-json', text }));

  // the exact summary of the active profile
  const summary = changeSummary(s.ws, s.broken.ok ? active : null, s.nameOf);
  root.append(h('div', { style: 'display:flex;align-items:center;justify-content:space-between;gap:12px;margin:22px 0 10px' },
    h('div', { class: 'md-h3 first', style: 'margin:0', text: 'Summary of changes' }),
    summary.length > 0 ? btn({ label: 'Copy summary', icon: 'copy', cls: 'sm', act: 'copy-summary', title: 'Copy this list of changes as text (for notes or a message)', onClick: () => void copy(summaryText(summary), 'the summary') }) : null));
  root.append(summary.length === 0
    ? h('div', { class: 'md-plain', text: active === null ? 'The game plays Vanilla: there is nothing to summarise.' : s.broken.ok ? 'This profile changes nothing yet.' : 'Drop the changes that no longer apply to see the summary.' })
    : h('div', { class: 'md-card', 'data-act': 'summary' }, ...summary.map((g) => h('div', { class: 'md-summary-unit' },
      h('div', { class: 'md-summary-title', text: g.title }),
      ...g.lines.map((l) => h('div', { class: 'md-summary-line' }, `${l.label}: ${l.from} → `, h('b', { text: l.to })))))));

  // recent exports (History)
  const exports = s.state.history.filter((e) => e.kind === 'export').slice(-8).reverse();
  root.append(h('div', { class: 'md-h3', text: 'Recent exports' }));
  if (exports.length === 0) root.append(h('div', { class: 'md-plain', text: 'Nothing exported yet.' }));
  for (const e of exports) {
    const v = versionFor(s.state, e);
    const name = e.title.replace(/^Exported /, '');
    root.append(h('div', { class: 'md-listrow' },
      h('span', { class: 'grow', text: name }),
      h('span', { class: 'meta', text: ago(e.at) }),
      h('span', { class: 'meta', text: e.stackHash ? `stack ${e.stackHash}` : 'full backup' }),
      v !== null ? btn({ label: 'Download', cls: 'sm', act: 'export-again', title: `Save ${name} to your downloads again, as it was then`, onClick: () => { download(name, serializeOverlay(v.overlay)); toast(`Saved ${name} again.`); } }) : null));
  }
}
