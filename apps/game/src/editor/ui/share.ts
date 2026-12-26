// Maps in and out of the library (docs/plans/maps-2050.md 5.3 "Map library" and section 7): `.tcmap` files imported from the header's button or dropped on the screen, a backup
// of My maps in one `.tcbackup` file, and its restore. This is the model: what each action allows and why not, which way a file goes, the loop over the files (through
// `EditorApi` only, one file at a time, a refused file never stopping the rest), and the plain sentences of the outcome. The library screen draws it; Node tests pin it.
import type { EditorApi, EditorState, LibraryCard } from '../api';
import type { TagTone } from './dom';

export interface Gate { enabled: boolean; reason: string }

export const READ_ONLY = 'This storage is read-only: maps cannot be added here.';
export const NOTHING_TO_BACK_UP = 'My maps is empty: there is nothing to back up yet.';

/** What Import, Back up and Restore allow now, each with the reason when it is off. A backup only reads, so a read-only store can still make one. */
export function shareActions(s: Pick<EditorState, 'share' | 'storeWritable' | 'library'>, busy = false): { import: Gate; backup: Gate; restore: Gate } {
  const off = (reason: string): Gate => ({ enabled: false, reason });
  if (!s.share.available) return { import: off(s.share.reason), backup: off(s.share.reason), restore: off(s.share.reason) };
  if (busy) { const b = off('Wait for the maps being added to finish.'); return { import: b, backup: b, restore: b }; }
  const add: Gate = s.storeWritable ? { enabled: true, reason: '' } : off(READ_ONLY);
  const mine = s.library.filter((c) => c.tab === 'mine').length;
  return { import: add, restore: add, backup: mine === 0 ? off(NOTHING_TO_BACK_UP) : { enabled: true, reason: '' } };
}

/** A file the player chose or dropped: a backup by its `.tcbackup` name, anything else is taken as a `.tcmap` (and the map checks refuse what is not one). */
export function fileKind(name: string): 'map' | 'backup' { return /\.tcbackup$/i.test(name) ? 'backup' : 'map'; }

export type ShareResult = 'added' | 'duplicate' | 'refused';
/**
 * One map's outcome. `ref` is its card in My maps (the map already there, for a duplicate); null when refused. `reason` is the checker's own words; `whole` marks a backup
 * refused as a whole file (nothing in it was restored) rather than one map.
 */
export interface ShareLine { file: string; title: string | null; result: ShareResult; reason: string; ref: string | null; whole: boolean }
export interface ShareRun {
  kind: 'import' | 'restore' | 'mixed' | 'backup';
  running: boolean;
  /** While running: the file being checked, and how far along. */
  current: string;
  done: number;
  total: number;
  lines: ShareLine[];
  /** A backup's file name, once saved. */
  saved: string | null;
}

/** The file of a dropped or chosen list, as the screen hands it on: a `File`, or any named `Blob`. */
export type NamedFile = Blob & { readonly name: string };

export function emptyRun(files: readonly NamedFile[]): ShareRun {
  const kinds = new Set(files.map((f) => fileKind(f.name)));
  return { kind: kinds.size > 1 ? 'mixed' : kinds.has('backup') ? 'restore' : 'import', running: true, current: files[0]?.name ?? '', done: 0, total: files.length, lines: [], saved: null };
}

const why = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/**
 * Adds the files to My maps, one at a time: each `.tcmap` through `importMap`, each `.tcbackup` through `restoreMaps` (its maps each become a line; a backup that cannot be
 * read is one refused line). A refused file writes nothing and the rest go on. `onChange` gets the run after every step, for a live dialog.
 */
export async function addFiles(api: Pick<EditorApi, 'importMap' | 'restoreMaps'>, files: readonly NamedFile[], onChange: (run: ShareRun) => void = () => undefined): Promise<ShareRun> {
  const run = emptyRun(files);
  onChange(run);
  for (const [i, f] of files.entries()) {
    run.current = f.name;
    run.done = i;
    onChange(run);
    if (fileKind(f.name) === 'backup') {
      try {
        const maps = await api.restoreMaps(f, (done, total) => { run.current = total === 0 ? f.name : `${f.name}: map ${Math.min(done + 1, total)} of ${total}`; onChange(run); });
        if (maps.length === 0) run.lines.push({ file: f.name, title: null, result: 'refused', reason: 'the backup holds no maps', ref: null, whole: true });
        for (const m of maps) run.lines.push({ file: m.file, title: m.title, result: m.result, reason: m.reason, ref: m.ref, whole: false });
      } catch (e) {
        run.lines.push({ file: f.name, title: null, result: 'refused', reason: why(e), ref: null, whole: true });
      }
    } else {
      try {
        const r = await api.importMap(f);
        run.lines.push({ file: f.name, title: r.title, result: r.duplicate ? 'duplicate' : 'added', reason: '', ref: r.ref, whole: false });
      } catch (e) {
        run.lines.push({ file: f.name, title: null, result: 'refused', reason: why(e), ref: null, whole: false });
      }
    }
  }
  run.done = files.length;
  run.current = '';
  run.running = false;
  onChange(run);
  return run;
}

/** A message from the codec or the store ("the file is not a map file …") as a sentence. */
export function sentence(text: string): string {
  const t = text.trim();
  if (t === '') return '';
  const s = t.charAt(0).toUpperCase() + t.slice(1);
  return /[.!?]$/.test(s) ? s : `${s}.`;
}

/** A refusal in the player's words, and the checker's own words when they say something else (the dialog folds them under Details). */
export interface Reason { text: string; detail: string }

/** Refusals that already read as plain words (too large, another game's or a newer version's map, read-only storage, the wrong kind of file): kept as they are. */
const PLAIN: readonly RegExp[] = [/^the file is [\d.]+ MB; /, /^this map was made for /, /read-only/, /not available in this build/, /^this is not a map backup file$/, /^this is a single map /, /^the backup (lists \d+ maps|holds no maps)/];
/** No archive at all, or one with no map in it. */
const NOT_OURS = /^the file is not a map file|^the file has no tcmap\.json$/;
/** A name, a link or a folder that no file the game wrote holds: a hand-made file, or one made to write outside the map's folder. */
const STRANGE = /member named|entry of type|path prefix|is not a plain member name|, which a map (file|backup) does not/;
/** Everything the checks find inside a file of the right kind: broken archive records, missing or unreadable parts, a map that does not validate or does not match its manifest. */
const DAMAGED = /checksum|the archive has a bad|twice|more than \d+ members|over the limit|runs past the end|has no |is not valid JSON|is not a map manifest|grid|is not a PNG image|preview\.png|does not validate|names the map|uses texture|does not match its manifest|backup\.json (is far larger|lists)|which backup\.json does not list/;

/**
 * The player's sentence for a refusal from the map or backup checks (`packages/mapkit/src/share`, `packages/client/src/store/mapBackup.ts`). Their messages name schema paths
 * and file members, which say nothing to a player; the categories here do, and the original stays as the detail. A message this does not know is shown as it is.
 */
export function explain(reason: string, what: 'map' | 'backup'): Reason {
  const own = sentence(reason);
  const inner = reason.replace(/^the backup cannot be read: /, '');
  const say = (text: string): Reason => ({ text, detail: reason.trim() }); // the checker's words as written: file names keep their case
  if (PLAIN.some((p) => p.test(reason))) return { text: own, detail: '' };
  if (what === 'backup' && /^backup\.json is not a .* list/.test(reason)) return say('This backup was made by a newer version of the game, or is not a map backup.');
  if (NOT_OURS.test(inner)) return say(what === 'map' ? 'This is not a map file.' : 'This is not a map backup file.');
  if (STRANGE.test(inner)) return say(what === 'map' ? 'This is not a map file the game made: it holds files a map never has, so it was not opened.' : 'This is not a backup the game made: it holds files a backup never has, so it was not opened.');
  if (DAMAGED.test(inner)) return say(what === 'map' ? 'This map file is damaged or was changed after export.' : 'This backup file is damaged or was changed after it was made.');
  return { text: own, detail: '' };
}

const maps = (n: number): string => `${n} ${n === 1 ? 'map' : 'maps'}`;
const count = (run: ShareRun, r: ShareResult): number => run.lines.filter((l) => l.result === r).length;

/** The outcome in one or three short sentences: what was added, what was already there, what could not be added. */
export function summary(run: ShareRun): string {
  if (run.kind === 'backup') {
    const left = run.lines.length;
    return `Saved ${maps(run.total - left)} in ${run.saved ?? 'the backup file'}. ${left === 1 ? '1 map was' : `${left} maps were`} left out: open ${left === 1 ? 'it' : 'each'} in the editor and save again, then make a new backup.`;
  }
  const added = run.lines.filter((l) => l.result === 'added');
  const dup = count(run, 'duplicate');
  const refused = count(run, 'refused');
  const verb = run.kind === 'restore' ? 'restored' : run.kind === 'mixed' ? 'added' : 'imported';
  /** Every line has this outcome. */
  const all = (n: number): boolean => n === run.lines.length;
  const parts: string[] = [];
  if (added.length === 1 && added[0]?.title) parts.push(`Added ${added[0].title} to My maps.`);
  else if (added.length > 0) parts.push(`Added ${maps(added.length)} to My maps.`);
  if (dup > 0) parts.push(all(dup) ? (dup === 1 ? 'That map is already in My maps.' : `${dup === 2 ? 'Both' : `All ${dup}`} maps are already in My maps.`) : `${dup} ${dup === 1 ? 'was' : 'were'} already there.`);
  if (refused > 0) parts.push(all(refused) ? (refused === 1 ? `Nothing was ${verb}.` : `Nothing was ${verb}: ${refused === 2 ? 'both' : `all ${refused}`} were refused.`) : `${refused} could not be ${verb}.`);
  return parts.join(' ') || (run.kind === 'restore' ? 'The backup holds no maps.' : 'Nothing was added.');
}

/** A row of the results dialog: `detail` is the reason in plain words, `tech` the checker's own words when they differ (folded away). */
export interface ShareRow { key: string; name: string; sub: string; tag: { text: string; tone: TagTone }; detail: string; tech: string; ref: string | null }
export interface ShareView { title: string; lead: string; tone: 'running' | 'ok' | 'warn' | 'error'; rows: ShareRow[] }

const TAGS: Record<ShareResult, { text: string; tone: TagTone }> = { added: { text: 'Added', tone: 'ok' }, duplicate: { text: 'Already there', tone: 'muted' }, refused: { text: 'Refused', tone: 'error' } };

/** What the results dialog shows. `titleOf` names a card (the map a duplicate matched), so "already there" can say under which name. */
export function shareView(run: ShareRun, titleOf: (ref: string) => string | null = () => null): ShareView {
  const title = run.kind === 'backup' ? 'Back up My maps' : run.kind === 'restore' ? 'Restore from a backup' : run.kind === 'mixed' ? 'Add maps' : 'Import maps';
  const rows: ShareRow[] = run.lines.map((l, i) => {
    const name = l.title ?? l.file;
    let detail = '';
    let tech = '';
    if (l.result === 'refused' && run.kind === 'backup') detail = sentence(l.reason); // a map left out of a backup: the library's own words
    else if (l.result === 'refused') { const r = explain(l.reason, l.whole ? 'backup' : 'map'); detail = l.whole ? `Nothing in it was restored. ${r.text}` : r.text; tech = r.detail; }
    else if (l.result === 'duplicate') { const there = l.ref === null ? null : titleOf(l.ref); detail = there !== null && there !== name ? `Already in My maps as ${there}.` : ''; } // the tag says it; a line only when it is there under another name
    const tag = run.kind === 'backup' ? { text: 'Left out', tone: 'warn' as TagTone } : TAGS[l.result];
    return { key: `${i}:${l.file}`, name, sub: l.title === null || l.file === name ? '' : l.file, tag, detail, tech, ref: l.ref };
  });
  if (run.running) return { title, lead: run.total > 1 || run.kind !== 'import' ? `Checking ${run.current || 'the files'}${run.total > 1 ? ` (file ${Math.min(run.done + 1, run.total)} of ${run.total})` : ''}…` : `Checking ${run.current}…`, tone: 'running', rows };
  const refused = count(run, 'refused');
  const tone = run.kind === 'backup' ? 'warn' : refused === 0 ? 'ok' : refused === run.lines.length ? 'error' : 'warn';
  return { title, lead: summary(run), tone, rows };
}

/**
 * When the outcome fits a toast instead of the dialog: one `.tcmap` added or already there. Anything refused, several files, and every restore open the dialog, because a
 * reason to read or a list does not fit a message that fades.
 */
export function toastFor(run: ShareRun): { text: string; tone: 'ok' | 'info' } | null {
  if (run.running || run.kind !== 'import' || run.lines.length !== 1) return null;
  const l = run.lines[0] as ShareLine;
  if (l.result === 'added') return { text: `Added ${l.title ?? l.file} to My maps.`, tone: 'ok' };
  if (l.result === 'duplicate') return { text: `${l.title ?? l.file} is already in My maps.`, tone: 'info' };
  return null;
}

/** The cards of the maps a run added, to mark them New. */
export function addedRefs(run: ShareRun): string[] { return run.lines.filter((l) => l.result === 'added' && l.ref !== null).map((l) => l.ref as string); }

/** Whether the run ends with something to see in My maps (a map added, or one that was already there). */
export function showsMine(run: ShareRun): boolean { return run.kind !== 'backup' && run.lines.some((l) => l.ref !== null && l.result !== 'refused'); }

/** The card title for a ref, from the library the screen has. */
export function cardTitle(cards: readonly LibraryCard[]): (ref: string) => string | null { return (ref) => cards.find((c) => c.id === ref)?.title ?? null; }
