// Forge's Import screen, adapted (plan 7 items 48 and 49): a drop zone and Choose file for a mod file, read in this page (nothing is sent anywhere). It takes
// a profile (`gen.overlay/1`: from this app, the in-game tuning panel, or Generals Forge's engine-overlay export) or a full backup (`gen.modstate/0`). Three
// steps, as Forge's pipeline strip: Read -> Validate -> Apply to ruleset, with the issues listed. A file for the other game is refused with the reason.
import { brokenReport, changeCount, parseModStateText } from '@threat-command/client/mods/index';
import type { ModState } from '@threat-command/client/mods/index';
import { parseOverlayText } from '@threat-command/client/tuning/storage';
import type { OverlayV1 } from '@threat-command/packs';
import { knownGames } from '../../content/manifests';
import type { Shell } from '../ui/shell';
import { btn, h, icon, plural } from '../ui/dom';
import { gameName } from './chooser';
import { toast } from '../ui/dialogs';

type StepState = 'ok' | 'warn' | 'bad' | 'idle';
interface LastImport {
  name: string;
  size: number;
  kind: string;
  steps: [StepState, StepState, StepState];
  log: { tone: 'ok' | 'bad' | 'dim' | 'hi' | ''; text: string }[];
}

let last: LastImport | null = null;

const SOURCE_TEXT: Record<string, string> = { 'mod-app': 'the mod app', 'game-panel': 'the in-game tuning panel', 'generals-forge': 'Generals Forge', hand: 'a hand-written file' };

/** Reads, checks and imports one file; the screen shows `last`. Exported for QA's synthetic files and the drop zone. */
export async function importFile(app: Shell, file: { name: string; size: number; text(): Promise<string> }): Promise<void> {
  const out: LastImport = { name: file.name, size: file.size, kind: 'unknown', steps: ['idle', 'idle', 'idle'], log: [{ tone: 'dim', text: `$ import ${file.name}` }] };
  last = out;
  let text: string;
  try {
    text = await file.text();
    out.steps[0] = 'ok';
    out.log.push({ tone: '', text: `read · ${file.size.toLocaleString('en-US')} bytes` });
  } catch (e) {
    out.steps[0] = 'bad';
    out.log.push({ tone: 'bad', text: `cannot read the file: ${e instanceof Error ? e.message : String(e)}` });
    app.refreshScreen();
    return;
  }
  let schema: unknown;
  try { schema = (JSON.parse(text) as { schema?: unknown }).schema; } catch { schema = null; }
  if (schema === 'gen.modstate/0') {
    out.kind = 'Full backup (gen.modstate/0)';
    const parsed = parseModStateText(text);
    if (!parsed.ok) return fail(app, out, 1, `not a valid backup: ${parsed.message}`);
    const st: ModState = parsed.state;
    if (st.game !== app.meta.id) return fail(app, out, 1, `this backup holds mods for another game ("${st.game}"); this is the ${app.meta.label} mod app. Open that game's mod app to import it.`);
    out.steps[1] = 'ok';
    out.log.push({ tone: '', text: `validate · ${plural(st.profiles.length, 'profile')}, ${plural(st.favorites.length, 'favourite')}` });
    let broken = 0;
    for (const p of st.profiles) if (!brokenReport(app.s.ws, p.overlay).ok) broken++;
    out.steps[2] = broken > 0 ? 'warn' : 'ok';
    out.log.push({ tone: broken > 0 ? 'bad' : '', text: broken > 0 ? `apply · ${plural(broken, 'profile')} with changes this version refuses (shown when loaded, with Drop broken changes)` : 'apply · every profile applies to this ruleset' });
    const r = app.s.importBackup(st);
    if (!r.ok) return fail(app, out, 2, r.message);
    out.log.push({ tone: 'ok', text: `✓ added ${plural(r.ids?.length ?? 0, 'profile')} to Profiles` });
    app.refreshScreen();
    toast(`Imported ${plural(r.ids?.length ?? 0, 'profile')} from the backup.`, { action: { label: 'Profiles', run: () => app.go('profiles') } });
    return;
  }
  out.kind = 'Mod profile (gen.overlay/1)';
  const parsed = parseOverlayText(text);
  if (!parsed.ok) return fail(app, out, 1, `not a mod file: ${(parsed as { message?: string }).message ?? 'it is not a gen.overlay/1 document'}`);
  const overlay: OverlayV1 = (parsed as { overlay: OverlayV1 }).overlay;
  out.kind = `Mod profile (gen.overlay/1) from ${SOURCE_TEXT[overlay.source?.tool ?? 'hand'] ?? 'a file'}`;
  if (overlay.targets.pack !== app.meta.rulesPack) {
    const other = [...knownGames().values()].find((g) => g.layout.rules === overlay.targets.pack);
    const forGame = other === undefined ? `"${overlay.targets.pack}"` : `${gameName(other)} (${overlay.targets.pack})`;
    return fail(app, out, 1, `this mod is for ${forGame}, and this is the ${app.meta.label} mod app. Open ${other === undefined ? 'that game\'s' : `the ${gameName(other)}`} mod app to import it.`);
  }
  out.steps[1] = 'ok';
  out.log.push({ tone: '', text: `validate · "${overlay.label}" · ${plural(overlay.patches.length, 'patch', 'patches')} · targets ${overlay.targets.pack} ${overlay.targets.schema}` });
  const rep = brokenReport(app.s.ws, overlay);
  if (rep.ok) {
    out.steps[2] = 'ok';
    out.log.push({ tone: '', text: `apply · ${plural(changeCount(overlay), 'change')} apply to this ruleset` });
  } else {
    out.steps[2] = 'warn';
    out.log.push({ tone: 'bad', text: `apply · ${plural(rep.broken.length, 'change')} no longer ${rep.broken.length === 1 ? 'applies' : 'apply'}${rep.document[0] ? ` (${rep.document[0].message})` : ''}` });
    for (const b of rep.broken.slice(0, 8)) out.log.push({ tone: 'bad', text: `  ${b.code} · ${b.patch.kind} ${b.patch.entry} · ${b.message}` });
  }
  const r = app.s.importOverlay(overlay);
  if (!r.ok) return fail(app, out, 2, r.message);
  out.log.push({ tone: 'ok', text: `✓ added "${overlay.label}" to Profiles${r.id !== overlay.id ? ` as ${r.id}` : ''}` });
  app.refreshScreen();
  const id = r.id as string;
  toast(`Imported "${overlay.label}".`, { action: { label: 'Load it', run: () => app.report(app.s.load(id), `"${overlay.label}" is now the mod the game plays.`, true) } });
}

function fail(app: Shell, out: LastImport, step: 1 | 2, message: string): void {
  out.steps[step] = 'bad';
  out.log.push({ tone: 'bad', text: `✗ ${message}` });
  app.refreshScreen();
  toast(`Not imported: ${message}`, { tone: 'error' });
}

export function renderImport(app: Shell, root: HTMLElement): void {
  root.style.maxWidth = '920px';
  const input = h('input', { type: 'file', accept: '.json,application/json', hidden: true, 'data-act': 'import-file' }) as HTMLInputElement;
  input.addEventListener('change', () => { const f = input.files?.[0]; if (f) void importFile(app, f); input.value = ''; });
  const drop = h('div', { class: 'md-drop', 'data-act': 'drop-zone' },
    h('div', { class: 'md-drop-icon' }, icon('import')),
    h('div', { class: 'md-drop-t', text: 'Drop a mod file here' }),
    h('div', { class: 'md-drop-s', text: 'or choose one · a profile (.json) or a full backup · read in this page, sent nowhere' }),
    btn({ label: 'Choose file', cls: 'primary lg', act: 'choose-file', title: 'Pick a mod file (.json) from this computer to add it', onClick: () => input.click() }), input);
  drop.style.cssText = 'margin-bottom:18px';
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); const f = e.dataTransfer?.files?.[0]; if (f) void importFile(app, f); });
  const dot = (st: StepState): HTMLElement => h('span', { class: `dot${st === 'idle' ? '' : ` ${st}`}`, 'aria-label': st });
  const steps = last?.steps ?? ['idle', 'idle', 'idle'];
  root.append(
    h('h2', { class: 'md-h2', text: 'Import mods' }),
    h('div', { class: 'md-lead', style: 'margin-bottom:18px' }, `Add a mod for ${app.meta.label}: a profile exported here, a preset from the in-game tuning panel, an engine overlay from Generals Forge, or a full backup. A file made for the other game is refused.`),
    drop,
    h('div', { class: 'md-row2' },
      h('div', { class: 'md-card' }, h('div', { class: 'md-card-label', text: 'Last import' }),
        h('div', { class: 'md-big-mono', 'data-act': 'last-import', text: last?.name ?? 'Nothing imported yet' }),
        h('div', { class: 'md-small-mono', text: last ? `${last.size.toLocaleString('en-US')} bytes · ${last.kind}` : 'Profiles and backups' })),
      h('div', { class: 'md-card' }, h('div', { class: 'md-card-label', text: 'Pipeline' }),
        h('div', { class: 'md-pipeline', 'data-act': 'pipeline' }, dot(steps[0]), h('span', { class: 'step', text: 'Read' }), h('span', { class: 'arrow', text: '→' }), dot(steps[1]), h('span', { class: 'step', text: 'Validate' }),
          h('span', { class: 'arrow', text: '→' }), dot(steps[2]), h('span', { class: 'step', text: 'Apply to ruleset' })))),
    h('div', { class: 'md-h3 first', text: 'Import log' }),
    h('div', { class: 'md-log md-scroll', 'data-act': 'import-log' }, ...(last?.log ?? [{ tone: 'dim' as const, text: 'Choose a file to see each step here.' }]).map((l) => h('div', { class: l.tone, text: l.text }))));
}
