// Maps in and out of the editor's library (share.ts, libraryScreen.ts): what Import, Back up and Restore allow and why not, the loop that adds chosen or dropped files one at a
// time (a refused file never stops the rest), the sentences of the outcome, and the screen's wiring from its buttons, pickers and drops to the editor API. The codecs themselves
// are tested in packages/client (mapBackup.test.ts) and packages/mapkit (share.test.ts); here the API is a stand-in that answers as the session does.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EditorApi, EditorState, LibraryCard, RestoredMap } from '../../src/editor/api';
import type { UiContext, UiState } from '../../src/editor/ui/context';
import type { LibraryTab } from '../../src/editor/ui/library';
import { LibraryScreen } from '../../src/editor/ui/libraryScreen';
import type { PreviewQueue } from '../../src/editor/ui/previewCanvas';
import { createShareCodec, encodeFolder, readTar, sourceHashOf, writeTar } from '@threat-command/mapkit';
import { readMapBackup } from '@threat-command/client/store/mapBackup';
import { addFiles, explain, fileKind, NOTHING_TO_BACK_UP, READ_ONLY, shareActions, shareView, summary, toastFor } from '../../src/editor/ui/share';
import type { NamedFile, ShareRun } from '../../src/editor/ui/share';
import { FakeElement, installFakeDom } from '../theme2050/fakeDom';
import { firstLight } from '../../../../packages/mapkit/tests/editor/helpers';

const ON = { available: true, reason: '' };
const NO_CODEC = { available: false, reason: 'This build cannot export, import or back up maps: it has no map share codec. Your maps stay in this browser.' };
const card = (id: string, title: string, tab: LibraryCard['tab'] = 'mine'): LibraryCard => ({ id, title, tab, logicHash: null, updatedAt: null, players: 2, size: 'small', generated: false });
const file = (name: string, size = 16): NamedFile => Object.assign(new Blob([new Uint8Array(size)]), { name });
const restored = (file: string, title: string, result: RestoredMap['result'], reason = '', ref: string | null = result === 'refused' ? null : `mine:user.${file.replace('.tcmap', '')}`): RestoredMap => ({ file, title, result, reason, ref });

describe('what Import, Back up and Restore allow', () => {
  const lib = [card('mine:user.ridge', 'Ridge'), card('core:calder-ford', 'Calder Ford', 'core')];

  it('all three are on with a writable store and a map of your own', () => {
    const g = shareActions({ share: ON, storeWritable: true, library: lib });
    expect([g.import.enabled, g.backup.enabled, g.restore.enabled]).toEqual([true, true, true]);
  });

  it('a build without the share codec turns all three off with its reason', () => {
    const g = shareActions({ share: NO_CODEC, storeWritable: true, library: lib });
    for (const x of [g.import, g.backup, g.restore]) expect(x).toEqual({ enabled: false, reason: NO_CODEC.reason });
  });

  it('read-only storage cannot take maps, but can still be backed up (a backup only reads)', () => {
    const g = shareActions({ share: ON, storeWritable: false, library: lib });
    expect(g.import).toEqual({ enabled: false, reason: READ_ONLY });
    expect(g.restore).toEqual({ enabled: false, reason: READ_ONLY });
    expect(g.backup.enabled).toBe(true);
  });

  it('with no map of your own (core maps do not count) there is nothing to back up', () => {
    const g = shareActions({ share: ON, storeWritable: true, library: [card('core:calder-ford', 'Calder Ford', 'core')] });
    expect(g.backup).toEqual({ enabled: false, reason: NOTHING_TO_BACK_UP });
    expect(g.import.enabled).toBe(true);
  });

  it('while maps are being added, all three wait', () => {
    const g = shareActions({ share: ON, storeWritable: true, library: lib }, true);
    for (const x of [g.import, g.backup, g.restore]) expect(x).toEqual({ enabled: false, reason: 'Wait for the maps being added to finish.' });
  });

  it('a .tcbackup is restored, whatever its case; any other file is taken as a map (and the map checks refuse it)', () => {
    expect(['maps.tcbackup', 'MAPS.TCBACKUP', 'ridge.tcmap', 'notes.txt', 'tcbackup'].map(fileKind)).toEqual(['backup', 'backup', 'map', 'map', 'map']);
  });
});

describe('adding chosen or dropped files', () => {
  /** An API that answers per file name, and records the order and overlap of its calls. */
  function fakeApi(): { api: Pick<EditorApi, 'importMap' | 'restoreMaps'>; calls: string[]; maxInFlight: () => number } {
    const calls: string[] = [];
    let inFlight = 0;
    let max = 0;
    const step = async <T>(name: string, fn: () => T): Promise<T> => {
      calls.push(name);
      inFlight++; max = Math.max(max, inFlight);
      await new Promise((r) => setTimeout(r, 1));
      inFlight--;
      return fn();
    };
    const api: Pick<EditorApi, 'importMap' | 'restoreMaps'> = {
      importMap: (f) => step((f as NamedFile).name, () => {
        const n = (f as NamedFile).name;
        if (n === 'ridge.tcmap') return { ref: 'mine:user.ridge', title: 'Ridge', duplicate: false };
        if (n === 'saltreach.tcmap') return { ref: 'mine:user.salt', title: 'Saltreach (copy)', duplicate: true };
        throw new Error('the file is not a map file (not a ustar archive)');
      }),
      restoreMaps: (f, progress) => step((f as NamedFile).name, () => {
        if ((f as NamedFile).name === 'empty.tcbackup') return [];
        if ((f as NamedFile).name !== 'all.tcbackup') throw new Error('this is not a map backup file');
        progress?.(0, 2); progress?.(1, 2); progress?.(2, 2);
        return [restored('hill.tcmap', 'Hill', 'added'), restored('bad.tcmap', 'Bad', 'refused', 'the map does not match its manifest (it was changed after it was packed, or the file is damaged)')];
      }),
    };
    return { api, calls, maxInFlight: () => max };
  }

  it('each file in turn, never two at once; a refused file does not stop the rest, and each outcome is a line in order', async () => {
    const { api, calls, maxInFlight } = fakeApi();
    const seen: string[] = [];
    const run = await addFiles(api, [file('ridge.tcmap'), file('junk.tcmap'), file('all.tcbackup'), file('saltreach.tcmap'), file('broken.tcbackup'), file('empty.tcbackup')], (r) => { seen.push(r.current); });
    expect(calls).toEqual(['ridge.tcmap', 'junk.tcmap', 'all.tcbackup', 'saltreach.tcmap', 'broken.tcbackup', 'empty.tcbackup']);
    expect(maxInFlight()).toBe(1);
    expect(run.kind).toBe('mixed');
    expect(run.running).toBe(false);
    expect(run.lines.map((l) => [l.file, l.result])).toEqual([
      ['ridge.tcmap', 'added'], ['junk.tcmap', 'refused'], ['hill.tcmap', 'added'], ['bad.tcmap', 'refused'], ['saltreach.tcmap', 'duplicate'], ['broken.tcbackup', 'refused'], ['empty.tcbackup', 'refused'],
    ]);
    expect(run.lines[5]).toMatchObject({ reason: 'this is not a map backup file', whole: true });
    expect(run.lines[6]).toMatchObject({ reason: 'the backup holds no maps', whole: true });
    expect(run.lines.filter((l) => l.whole).map((l) => l.file)).toEqual(['broken.tcbackup', 'empty.tcbackup']);
    expect(seen).toContain('all.tcbackup: map 2 of 2');
    expect(summary(run)).toBe('Added 2 maps to My maps. 1 was already there. 4 could not be added.');
  });

  it('only .tcmap files is an import, only backups a restore', async () => {
    const { api } = fakeApi();
    expect((await addFiles(api, [file('ridge.tcmap')])).kind).toBe('import');
    expect((await addFiles(api, [file('all.tcbackup')])).kind).toBe('restore');
  });
});

describe('the sentences of the outcome', () => {
  const run = (kind: ShareRun['kind'], lines: ShareRun['lines'], saved: string | null = null): ShareRun => ({ kind, running: false, current: '', done: lines.length, total: lines.length, lines, saved });
  const added = (title: string, ref = `mine:user.${title.toLowerCase()}`) => ({ file: `${title.toLowerCase()}.tcmap`, title, result: 'added' as const, reason: '', ref, whole: false });
  const dup = (title: string, ref: string) => ({ file: `${title.toLowerCase()}.tcmap`, title, result: 'duplicate' as const, reason: '', ref, whole: false });
  const refused = (file: string, reason: string, whole = false) => ({ file, title: null, result: 'refused' as const, reason, ref: null, whole });

  it('one map added or already there is a message; refused files, several files and every restore open the dialog', () => {
    expect(toastFor(run('import', [added('Ridge')]))).toEqual({ text: 'Added Ridge to My maps.', tone: 'ok' });
    expect(toastFor(run('import', [dup('Ridge', 'mine:user.ridge')]))).toEqual({ text: 'Ridge is already in My maps.', tone: 'info' });
    expect(toastFor(run('import', [refused('a.tcmap', 'the file is not a map file')]))).toBeNull();
    expect(toastFor(run('import', [added('Ridge'), added('Hill')]))).toBeNull();
    expect(toastFor(run('restore', [added('Ridge')]))).toBeNull();
  });

  it('the lead sentence counts what happened, in plain words', () => {
    expect(summary(run('import', [refused('a.tcmap', 'x'), refused('b.tcmap', 'y')]))).toBe('Nothing was imported: both were refused.');
    expect(summary(run('restore', [refused('a.tcmap', 'x'), refused('b.tcmap', 'y'), refused('c.tcmap', 'z')]))).toBe('Nothing was restored: all 3 were refused.');
    expect(summary(run('restore', [dup('Ridge', 'mine:user.ridge'), dup('Hill', 'mine:user.hill')]))).toBe('Both maps are already in My maps.');
    expect(summary(run('restore', [added('Ridge'), added('Hill'), added('Salt')]))).toBe('Added 3 maps to My maps.');
    expect(summary(run('import', [added('Ridge'), refused('b.tcmap', 'y')]))).toBe('Added Ridge to My maps. 1 could not be imported.');
    expect(summary(run('backup', [{ file: 'Old', title: 'Old', result: 'refused', reason: 'map.json is missing', ref: null, whole: false }], 'threat-command-maps-2026-12-17.tcbackup'))).toBe('Saved 0 maps in threat-command-maps-2026-12-17.tcbackup. 1 map was left out: open it in the editor and save again, then make a new backup.');
  });

  it('each row: the map, its file when that says more, a tag, the reason in plain words and the checker\'s own words folded; "already there" names the map it matched only when the name differs', () => {
    const titles: Record<string, string> = { 'mine:user.ridge': 'Ridge', 'mine:user.r2': 'Ridge (old)' };
    const v = shareView(run('mixed', [
      added('Hill'), dup('Ridge', 'mine:user.ridge'), dup('Ridge', 'mine:user.r2'), refused('junk.tcmap', 'the file is not a map file (not a ustar archive)'),
      refused('old.tcbackup', 'the backup cannot be read: the file holds a member named "../x.tcmap"; names are lower-case letters, digits, dot, dash and underscore only, with no path', true),
      refused('other.tcmap', 'this map was made for the "zh" game, which is not this one'),
    ]), (r) => titles[r] ?? null);
    expect(v.title).toBe('Add maps');
    expect(v.tone).toBe('warn');
    expect(v.rows.map((r) => [r.name, r.sub, r.tag.text, r.detail, r.tech])).toEqual([
      ['Hill', 'hill.tcmap', 'Added', '', ''],
      ['Ridge', 'ridge.tcmap', 'Already there', '', ''],
      ['Ridge', 'ridge.tcmap', 'Already there', 'Already in My maps as Ridge (old).', ''],
      ['junk.tcmap', '', 'Refused', 'This is not a map file.', 'the file is not a map file (not a ustar archive)'],
      ['old.tcbackup', '', 'Refused', 'Nothing in it was restored. This is not a backup the game made: it holds files a backup never has, so it was not opened.',
        'the backup cannot be read: the file holds a member named "../x.tcmap"; names are lower-case letters, digits, dot, dash and underscore only, with no path'],
      ['other.tcmap', '', 'Refused', 'This map was made for the "zh" game, which is not this one.', ''],
    ]);
    expect(shareView(run('import', [refused('a.tcmap', 'x')])).tone).toBe('error');
    expect(shareView({ ...run('restore', []), running: true, current: 'all.tcbackup: map 2 of 9', total: 1 }).lead).toBe('Checking all.tcbackup: map 2 of 9…');
  });
});

describe('a refusal in the player\'s words', () => {
  /** What the real checks say about a file (the mapkit codec for a map, the client reader for a backup). */
  const refusalOf = async (p: Promise<unknown>): Promise<string> => { try { await p; } catch (e) { return (e as Error).message; } throw new Error('the file was accepted'); };
  const codec = createShareCodec();
  async function goodMap(): Promise<Uint8Array> {
    const folder = firstLight();
    return codec.pack(folder.doc.meta.id, encodeFolder(folder), { id: folder.doc.meta.id, title: 'First Light', logicHash: 'a'.repeat(64), sourceHash: await sourceHashOf(folder) });
  }
  /** The map with one member edited after it was packed, the way a hand edit or a damaged download leaves it. */
  async function edited(bytes: Uint8Array, member: string, edit: (text: string) => string): Promise<Uint8Array> {
    const m = readTar(bytes);
    const before = new TextDecoder().decode(m[member] as Uint8Array);
    const after = edit(before);
    expect(after).not.toBe(before);
    m[member] = new TextEncoder().encode(after);
    return writeTar(m);
  }

  it('a map whose map.json was edited (the QA case: the schema line gone) reads as damaged, and keeps the schema text as the detail', async () => {
    const raw = await refusalOf(codec.unpack(await edited(await goodMap(), 'map.json', (t) => t.replace(/"schema"\s*:\s*"gen\.map-src\/0",?/, ''))));
    expect(raw).toMatch(/^map\.json does not validate: schema/);
    expect(explain(raw, 'map')).toEqual({ text: 'This map file is damaged or was changed after export.', detail: raw });
  });

  it('a map changed after export without breaking its JSON, and random bytes, read as damaged and as not a map', async () => {
    const changed = await refusalOf(codec.unpack(await edited(await goodMap(), 'map.json', (t) => t.replace(/"title"\s*:\s*"/, '"title":"Edited '))));
    expect(explain(changed, 'map').text).toBe('This map file is damaged or was changed after export.');
    const junk = await refusalOf(codec.unpack(new Uint8Array(3000).fill(7)));
    expect(explain(junk, 'map')).toEqual({ text: 'This is not a map file.', detail: junk });
  });

  it('a backup with a broken list, and one that is a single map, say so in plain words', async () => {
    const tar = writeTar({ 'backup.json': new TextEncoder().encode('{ not json'), 'a.tcmap': await goodMap() });
    const broken = await refusalOf(Promise.resolve().then(() => readMapBackup(tar)));
    expect(explain(broken, 'backup')).toEqual({ text: 'This backup file is damaged or was changed after it was made.', detail: broken });
    const single = await refusalOf(Promise.resolve().then(() => readMapBackup(writeTar({ 'tcmap.json': new TextEncoder().encode('{}') }))));
    expect(explain(single, 'backup')).toEqual({ text: 'This is a single map (.tcmap), not a backup: use Import .tcmap.', detail: '' });
  });

  it('messages already in plain words stay as they are; one it does not know is shown as it is', () => {
    for (const m of ['the file is 40.0 MB; a map file is at most 32 MB', 'this map was made for a newer version or a different game: it uses u2050.Pyre, which this game does not have', 'this storage is read-only: maps cannot be added here']) {
      expect(explain(m, 'map').detail).toBe('');
    }
    expect(explain('the disk is full', 'map')).toEqual({ text: 'The disk is full.', detail: '' });
  });
});

describe('the library screen wiring', () => {
  let dom: ReturnType<typeof installFakeDom>;
  const clicked: FakeElement[] = [];
  const proto = FakeElement.prototype as unknown as { click?: () => void };

  beforeEach(() => {
    dom = installFakeDom();
    clicked.length = 0;
    proto.click = function (this: FakeElement) { clicked.push(this); };
    vi.stubGlobal('requestAnimationFrame', () => 0);
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:backup');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
  });
  afterEach(() => {
    delete proto.click;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    dom.restore();
  });

  /** The screen with a stand-in context: what it toasts, reports and switches to is recorded; `run` keeps the promises so a test can wait for them. */
  function mount(over: Partial<EditorState> = {}, api: Partial<EditorApi> = {}, tab: LibraryTab = 'core') {
    let state = { mapId: 'user.ridge', share: ON, storeLabel: 'browser storage', storeWritable: true, library: [card('mine:user.ridge', 'Ridge')], ...over } as unknown as EditorState;
    const ui = { libraryTab: tab } as UiState;
    const asked: { title: string; body: string; yes: string; danger?: boolean }[] = [];
    const toasts: [string, string][] = [];
    const reports: ShareRun[] = [];
    const pending: Promise<unknown>[] = [];
    const ctx = {
      api: api as EditorApi, root: dom.body as unknown as HTMLElement, ui, state: () => state,
      setUi: (p: Partial<UiState>) => { Object.assign(ui, p); },
      run: (p: Promise<unknown>) => { pending.push(p.catch((e: Error) => { toasts.push(['error', e.message]); })); },
      toast: (text: string, tone = 'info') => { toasts.push([tone, text]); },
      report: (r: ShareRun) => { reports.push(structuredClone(r)); return (next: ShareRun) => { reports.push(structuredClone(next)); }; },
      openMap: () => undefined, changeGame: () => undefined, mainMenu: () => undefined, playInSkirmish: () => undefined,
      confirm: async (q: { title: string; body: string; yes: string; danger?: boolean }) => { asked.push(q); return true; },
    } as unknown as UiContext;
    const screen = new LibraryScreen(ctx, {} as PreviewQueue, () => undefined);
    screen.render(state);
    const el = screen.el as unknown as FakeElement;
    const drop = el.querySelector('.ed-drop') as FakeElement;
    drop.hidden = drop.hasAttribute('hidden'); // a browser reflects the attribute as the property; the stand-in does not
    const q = (act: string): FakeElement => el.querySelector(`[data-act="${act}"]`) as FakeElement;
    const settle = async (): Promise<void> => { while (pending.length > 0) await Promise.all(pending.splice(0)); };
    return { screen, el, q, ui, toasts, reports, asked, settle, setState: (s: Partial<EditorState>) => { state = { ...state, ...s }; screen.render(state); } };
  }

  it('Import .tcmap opens the map picker (several .tcmap files); Restore opens the backup picker', () => {
    const m = mount();
    m.q('import').fire('click', {});
    expect(clicked).toEqual([m.q('import-picker')]);
    expect(m.q('import-picker').getAttribute('accept')).toBe('.tcmap');
    expect(m.q('import-picker').hasAttribute('multiple')).toBe(true);
    m.q('restore').fire('click', {});
    expect(clicked[1]).toBe(m.q('restore-picker'));
    expect(m.q('restore-picker').getAttribute('accept')).toBe('.tcbackup');
  });

  it('a chosen .tcmap goes to importMap; the outcome is a message, My maps opens and the new card is marked New', async () => {
    const importMap = vi.fn(async () => ({ ref: 'mine:user.hill', title: 'Hill', duplicate: false }));
    const m = mount({}, { importMap });
    const picker = m.q('import-picker') as FakeElement & { files: NamedFile[] };
    const f = file('hill.tcmap');
    picker.files = [f];
    picker.fire('change', {});
    expect(m.q('import').disabled).toBe(true); // busy until the file is checked
    await m.settle();
    expect(importMap).toHaveBeenCalledWith(f);
    expect(m.toasts).toEqual([['info', 'Checking hill.tcmap…'], ['ok', 'Added Hill to My maps.']]);
    expect(m.reports).toEqual([]);
    expect(m.ui.libraryTab).toBe('mine');
    m.setState({ library: [card('mine:user.ridge', 'Ridge'), card('mine:user.hill', 'Hill')] });
    expect(m.el.querySelector('[data-card="mine:user.hill"]')?.getAttribute('data-new')).toBe('true');
    expect(m.el.querySelector('[data-card="mine:user.ridge"]')?.getAttribute('data-new')).toBeNull();
    expect(m.q('import').disabled).toBe(false);
  });

  it('files dropped on the screen are added the same way: a backup is restored and reported in the live dialog', async () => {
    const restoreMaps = vi.fn(async () => [restored('hill.tcmap', 'Hill', 'added'), restored('junk.tcmap', 'Junk', 'refused', 'the file is not a map file')]);
    const m = mount({}, { restoreMaps });
    const dropEl = m.el.querySelector('.ed-drop') as FakeElement;
    const types = ['Files'];
    let prevented = 0;
    const drag = { dataTransfer: { types, files: [file('maps.tcbackup')], dropEffect: '' }, preventDefault: () => { prevented++; } };
    m.el.fire('dragenter', drag);
    expect(dropEl.hidden).toBe(false);
    m.el.fire('dragover', drag);
    expect(drag.dataTransfer.dropEffect).toBe('copy');
    m.el.fire('drop', drag);
    expect(dropEl.hidden).toBe(true);
    expect(prevented).toBe(3);
    await m.settle();
    expect(restoreMaps).toHaveBeenCalledTimes(1);
    const last = m.reports.at(-1) as ShareRun;
    expect(last.running).toBe(false);
    expect(summary(last)).toBe('Added Hill to My maps. 1 could not be restored.');
    expect(m.reports[0]?.running).toBe(true);
  });

  it('a drag of something that is not files (text, a link) is left alone', () => {
    const m = mount();
    let prevented = 0;
    m.el.fire('dragenter', { dataTransfer: { types: ['text/plain'] }, preventDefault: () => { prevented++; } });
    expect((m.el.querySelector('.ed-drop') as FakeElement).hidden).toBe(true);
    expect(prevented).toBe(0);
  });

  it('Back up saves one file under the backup name and says how many maps it holds', async () => {
    const bytes = new Uint8Array([1, 2, 3]);
    const backupMaps = vi.fn(async () => ({ name: 'threat-command-maps-2026-12-17.tcbackup', bytes, count: 2, skipped: [] }));
    const m = mount({ library: [card('mine:user.ridge', 'Ridge'), card('mine:user.hill', 'Hill')] }, { backupMaps });
    expect(m.q('backup').title).toBe('Save all 2 maps of My maps in one .tcbackup file');
    m.q('backup').fire('click', {});
    await m.settle();
    expect(backupMaps).toHaveBeenCalledTimes(1);
    const link = clicked.find((c) => c.tagName === 'a');
    expect(link?.getAttribute('download')).toBe('threat-command-maps-2026-12-17.tcbackup');
    expect(link?.getAttribute('href')).toBe('blob:backup');
    expect(m.toasts.at(-1)).toEqual(['ok', 'Backed up 2 maps to threat-command-maps-2026-12-17.tcbackup.']);
  });

  it('off states show their reason as the tooltip: read-only storage, nothing to back up, a build without the codec; a drop then says why and adds nothing', async () => {
    const importMap = vi.fn();
    const m = mount({ storeWritable: false, library: [] }, { importMap });
    expect([m.q('import').disabled, m.q('import').title]).toEqual([true, READ_ONLY]);
    expect([m.q('restore').disabled, m.q('restore').title]).toEqual([true, READ_ONLY]);
    expect([m.q('backup').disabled, m.q('backup').title]).toEqual([true, NOTHING_TO_BACK_UP]);
    expect((m.el.querySelector('.ed-drop') as FakeElement).hasAttribute('data-off')).toBe(true);
    expect(m.el.querySelector('.ed-library__note')?.textContent).toBe('Your maps are kept in browser storage, which is read-only here.');
    m.el.fire('drop', { dataTransfer: { types: ['Files'], files: [file('hill.tcmap')] }, preventDefault: () => undefined });
    await m.settle();
    expect(importMap).not.toHaveBeenCalled();
    expect(m.toasts).toEqual([['error', READ_ONLY]]);
    m.setState({ share: NO_CODEC, storeWritable: true });
    for (const act of ['import', 'backup', 'restore']) expect([m.q(act).disabled, m.q(act).title]).toEqual([true, NO_CODEC.reason]);
  });

  it('a map in the trash can be deleted for good: its menu asks first (a danger button), then deleteMap gets the trash ref', async () => {
    vi.stubGlobal('window', { innerWidth: 1000, innerHeight: 800, addEventListener: () => undefined, removeEventListener: () => undefined });
    const deleteMap = vi.fn(async () => undefined);
    const ref = 'trash:user.ridge-2026-12-17T10-00-00-000Z';
    const m = mount({ library: [card(ref, 'Ridge', 'trash')] }, { deleteMap }, 'trash');
    const menuBtn = m.el.querySelector(`[data-card="${ref}"]`)?.querySelector('[data-act="card-menu"]') as FakeElement;
    menuBtn.fire('click', { currentTarget: menuBtn });
    const item = dom.body.querySelector('[data-act="delete"]') as FakeElement;
    expect(item.textContent).toBe('Delete forever');
    item.fire('click', {});
    await Promise.resolve();
    await m.settle();
    expect(m.asked).toEqual([{ title: 'Delete Ridge forever?', body: 'It is removed from this browser for good. This cannot be undone.', yes: 'Delete forever', danger: true }]);
    expect(deleteMap).toHaveBeenCalledWith(ref);
    expect(m.toasts).toEqual([['ok', 'Deleted Ridge for good.']]);
  });
});
