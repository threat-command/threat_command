// The map editor's screens (MK-9, docs/plans/maps-2050.md 5.3): mounts the editor frame, the library, the generate sheet, the dialogs and the test-play menu over the game's 3D view,
// and drives them from the session's `EditorApi` alone. The 3D view is sized to the space between the panels (`html[data-editor]` and editor.css), so the map is centred in what
// the player can see. Colours, fonts and spacing are theme.css custom properties; the 3D view's colours are read from the same theme (`--ed-3d-*`).
import './theme.css';
import './editor.css';
import { viewStyleFromVars } from '@threat-command/client/editor/viewStyle';
import { OVERLAY_MODES } from '@threat-command/client/editor/overlayColors';
import type { EditorApi, EditorState, TestPlayOptions } from '../api';
import type { Dialog, ThemeName, UiContext, UiState } from './context';
import { Modal, showConfirm, showSave, showShareReport, showShortcuts, showTestPlay, TestPlayChrome } from './dialogs';
import { cardTitle } from './share';
import { h, toast } from './dom';
import { GenerateScreen } from './generateScreen';
import { LibraryScreen } from './libraryScreen';
import { MapPanel } from './mapPanel';
import { activeEntry, nextEntry, SECTIONS, sectionOfTool } from './palette';
import { learnSwatches, PreviewQueue } from './previewCanvas';
import { StatusLine, TopBar, ViewBar } from './shell';
import { TestPlayMenu } from './testPlay';
import type { TestPlayForm } from './testPlay';
import { ToolsPanel } from './toolsPanel';
import { CHANGE_GAME_EVENT } from '../../frontDoor/changeGame';
import { gameUrl } from '../../frontDoor/route';

const PREFS_KEY = 'gen.editor.ui/1';

interface Prefs { theme: ThemeName; folded: string[]; aiPaths: boolean; aiLanes: boolean }

function loadPrefs(): Partial<Prefs> {
  try { const v = localStorage.getItem(PREFS_KEY); return v === null ? {} : (JSON.parse(v) as Partial<Prefs>); } catch { return {}; }
}
function savePrefs(p: Prefs): void {
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(p)); } catch { /* a private window: preferences last for this page only */ }
}

const typingIn = (t: EventTarget | null): boolean => t instanceof HTMLElement && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);

export interface MountOptions {
  /** How the map was opened (`?editor=`), so Generate's Cancel can open it again. */
  openedFrom: string;
  /** WP-4F: the screen to open on (`library` from the 2050 main menu's Map editor); the map itself by default. */
  screen?: 'edit' | 'library';
}

export function mountEditorUi(host: HTMLElement, api: EditorApi, opts: MountOptions): () => void {
  const html = document.documentElement;
  const prefs = loadPrefs();
  const ui: UiState = {
    section: 'terrain', screen: opts.screen ?? 'edit', dialog: null, libraryTab: 'core', theme: prefs.theme === 'paper' ? 'paper' : 'field',
    folded: Array.isArray(prefs.folded) ? prefs.folded : [], openedFrom: opts.openedFrom, aiPaths: prefs.aiPaths === true, aiLanes: prefs.aiLanes === true,
  };
  const root = h('div', { class: 'ed', id: 'editor-ui' });
  const offs: (() => void)[] = [];
  let lastTestPlay: TestPlayOptions | null = null;
  let lastTestForm: TestPlayForm | null = null;
  let disposed = false;

  const modal = new Modal();
  const ctx: UiContext = {
    api, root, ui,
    state: () => api.state(),
    setUi: (patch) => {
      const before = { ...ui };
      Object.assign(ui, patch);
      if (patch.theme !== undefined || patch.folded !== undefined || patch.aiPaths !== undefined || patch.aiLanes !== undefined) savePrefs({ theme: ui.theme, folded: ui.folded, aiPaths: ui.aiPaths, aiLanes: ui.aiLanes });
      if (patch.theme !== undefined && patch.theme !== before.theme) applyTheme();
      if (patch.section !== undefined && patch.section !== before.section) syncAi();
      if (patch.screen !== undefined && patch.screen !== before.screen) { applyLayout(); if (ui.screen === 'library') void api.refreshLibrary(); }
      render(api.state());
    },
    run: (p, what) => { p.catch((e: unknown) => toast(root, `${what} failed: ${e instanceof Error ? e.message : String(e)}`, 'error', 6000)); },
    toast: (text, tone = 'info') => toast(root, text, tone),
    openMap: (ref) => void openMap(ref),
    changeGame: () => void changeGame(),
    mainMenu: () => void mainMenu(),
    playInSkirmish: () => void playInSkirmish(),
    confirm: (o) => showConfirm(modal, o).finally(() => { ui.dialog = null; keyboard(); }),
    report: (run, onClose) => {
      ui.dialog = 'share';
      keyboard();
      return showShareReport(modal, run, (ref) => cardTitle(api.state().library)(ref), () => { closeDialog(); onClose?.(); });
    },
  };

  // ── pieces
  const previews = new PreviewQueue(api);
  const tools = new ToolsPanel(ctx);
  const side = new MapPanel(ctx);
  const status = new StatusLine();
  const menu = new TestPlayMenu(api, () => lastTestPlay);
  const play = new TestPlayChrome(menu, ctx);
  const gen = new GenerateScreen(ctx, (kept) => {
    if (kept) ctx.toast('The generated map is open. It is not saved yet: Save keeps it.', 'ok');
    else reopen();
    ctx.setUi({ screen: 'edit' });
  });
  const viewbar = new ViewBar(ctx, () => syncAi());
  const top = new TopBar(ctx, {
    library: () => ctx.setUi({ screen: 'library' }),
    generate: () => void openGenerate(),
    save: () => save(),
    saveAs: () => openDialog('saveAs'),
    revert: () => void revert(),
    testPlay: () => openDialog('testPlay'),
    shortcuts: () => openDialog('shortcuts'),
    setTheme: (t) => ctx.setUi({ theme: t }),
  });
  const library = new LibraryScreen(ctx, previews, () => void openGenerate());
  const viewport = h('div', { class: 'ed-viewport' }, viewbar.el, viewbar.legend);
  root.append(top.el, tools.rail, tools.panel, gen.el, viewport, side.el, status.el, library.el, modal.el, play.el);
  host.append(root);

  // ── theme, layout and the 3D view's colours
  function applyTheme(): void {
    if (ui.theme === 'paper') html.setAttribute('data-ed-theme', 'paper'); else html.removeAttribute('data-ed-theme');
    const cs = getComputedStyle(html);
    api.setViewStyle(viewStyleFromVars((name) => cs.getPropertyValue(name)));
  }
  let layout = '';
  function applyLayout(): void {
    const s = api.state();
    const want = s.testPlay.active ? 'test' : ui.screen === 'generate' ? 'generate' : 'edit';
    if (want === layout) return;
    layout = want;
    html.setAttribute('data-editor', want);
    // the canvas changed size: the engine reads it on the window's resize
    requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
  }
  function syncAi(): void {
    const s = api.state();
    const inAi = ui.section === 'ai';
    api.setShowAi(inAi || ui.aiPaths, ui.aiLanes || (inAi && s.tool === 'ai-lane'));
  }
  function keyboard(): void { api.setKeyboard(ui.screen !== 'library' && ui.dialog === null && !modal.open); }

  // ── maps
  async function confirmDiscard(what: string): Promise<boolean> {
    const s = api.state();
    if (!s.dirty) return true;
    ui.dialog = 'save';
    keyboard();
    return ctx.confirm({ title: 'Discard unsaved changes?', body: `${s.title} has changes that are not saved. ${what}`, yes: 'Discard changes', danger: true, no: 'Keep editing' });
  }
  async function openMap(ref: string): Promise<void> {
    if (!(await confirmDiscard('Opening another map loses them.'))) return;
    ctx.setUi({ screen: 'edit' });
    ctx.toast('Opening the map…');
    try {
      await api.open(ref);
      ctx.setUi({ openedFrom: ref });
      ctx.toast(`${api.state().title} is open.`, 'ok');
    } catch (e) { ctx.toast(`Could not open the map: ${e instanceof Error ? e.message : String(e)}`, 'error'); }
  }
  function reopen(): void {
    const ref = ui.openedFrom;
    ctx.run(ref.startsWith('gen:') ? api.newMap(JSON.parse(ref.slice(4)) as object) : api.open(ref), 'Opening the previous map');
  }
  async function openGenerate(): Promise<void> {
    if (!(await confirmDiscard('Generating replaces the map in the view.'))) return;
    ctx.setUi({ screen: 'generate' });
    gen.open(false);
  }
  async function revert(): Promise<void> {
    const s = api.state();
    const yes = await ctx.confirm({ title: 'Revert to the last save?', body: s.persisted ? `Every change since ${s.title} was last saved is thrown away.` : 'Every change since the map was opened is thrown away.', yes: 'Revert', danger: true });
    if (yes) ctx.run(api.revert().then(() => ctx.toast('Reverted.', 'ok')), 'Revert');
  }
  function save(): void {
    const s = api.state();
    if (!s.persisted) { openDialog('save'); return; }
    ctx.run(api.save().then(() => { const a = api.state(); ctx.toast(a.saveWarning ?? `Saved ${a.title}.`, a.saveWarning === null ? 'ok' : 'error'); }), 'Saving');
  }
  async function changeGame(): Promise<void> {
    if (!(await confirmDiscard('Leaving the editor loses them.'))) return;
    window.dispatchEvent(new Event(CHANGE_GAME_EVENT));
  }
  /** Saves the map (asking for a name the first time) and opens the 2050 skirmish setup on it: the map played with the real factions, not the test armies. */
  async function playInSkirmish(): Promise<void> {
    const s = api.state();
    if (!s.persisted) { ctx.toast('Save the map first; then it can be played from the skirmish setup.'); openDialog('save'); return; }
    if (s.dirty) {
      if (!(await ctx.confirm({ title: 'Save and play?', body: `${s.title} is saved with your changes, then the skirmish setup opens on it.`, yes: 'Save and play' }))) return;
      try { await api.save(); } catch (e) { ctx.toast(`Saving failed: ${e instanceof Error ? e.message : String(e)}`, 'error'); return; }
    }
    const a = api.state();
    if (a.dirty || a.saveWarning !== null) { ctx.toast(a.saveWarning ?? 'The map could not be saved, so it cannot be played.', 'error'); return; }
    location.assign(`${gameUrl(location.search, '2050')}&playmap=${encodeURIComponent(a.mapId)}&players=${a.players.length}`);
  }
  async function mainMenu(): Promise<void> {
    if (!(await confirmDiscard('Leaving the editor loses them.'))) return;
    location.assign(gameUrl(location.search, '2050'));
  }

  // ── dialogs
  function closeDialog(): void { modal.hide(); ui.dialog = null; keyboard(); render(api.state()); }
  function openDialog(d: Exclude<Dialog, null>): void {
    ui.dialog = d;
    keyboard();
    if (d === 'save' || d === 'saveAs') showSave(modal, ctx, d, closeDialog);
    else if (d === 'shortcuts') showShortcuts(modal, closeDialog);
    else showTestPlay(modal, ctx, lastTestForm, closeDialog, (form, o) => {
      lastTestForm = form;
      lastTestPlay = o;
      ctx.toast('Checking the map before the game starts…');
      ctx.run(api.testPlay(o).then(() => {
        const s = api.state();
        if (!s.testPlay.active) ctx.toast(s.status, 'error');
        applyLayout();
        render(s);
      }), 'Test-play');
    });
  }

  // ── keys the screens own (capture phase, ahead of the session's own handler)
  const onKey = (e: KeyboardEvent): void => {
    const s = api.state();
    if (s.testPlay.active) {
      if (menu.key(e.key, true)) { e.preventDefault(); e.stopImmediatePropagation(); }
      return;
    }
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    if (mod && k === 's') { e.preventDefault(); e.stopImmediatePropagation(); if (modal.open) return; if (e.shiftKey) openDialog('saveAs'); else save(); return; }
    if (mod && k === 'enter' && !modal.open && ui.screen === 'edit') { e.preventDefault(); e.stopImmediatePropagation(); openDialog('testPlay'); return; }
    if (typingIn(e.target) || modal.open || mod || e.altKey) return;
    if (ui.screen === 'library') { if (e.key === 'Escape' && document.querySelector('.ed-menu') === null) { e.preventDefault(); ctx.setUi({ screen: 'edit' }); } return; }
    if (ui.screen !== 'edit') return;
    if (e.key === '?') { e.preventDefault(); openDialog('shortcuts'); return; }
    if (k === 'g') { api.setGrid(!s.grid); return; }
    if (k === 'o') { const i = OVERLAY_MODES.indexOf(s.overlay); api.setOverlay(OVERLAY_MODES[(i + 1) % OVERLAY_MODES.length] ?? 'none'); return; }
    const sec = SECTIONS.find((x) => x.key === k);
    if (sec !== undefined) {
      if (ui.section === sec.id) tools.pickEntry(nextEntry(sec, activeEntry(s, sec.id)));
      else tools.pickSection(sec.id);
    }
  };
  window.addEventListener('keydown', onKey, true);
  offs.push(() => window.removeEventListener('keydown', onKey, true));

  // ── render
  let lastTool = '';
  function render(s: EditorState): void {
    if (disposed) return;
    // a tool set from elsewhere (a shortcut, the eyedropper) shows its own section
    const toolKey = `${s.tool}|${s.options.template}`;
    if (toolKey !== lastTool) {
      lastTool = toolKey;
      if (activeEntry(s, ui.section) === null) { ui.section = sectionOfTool(s); syncAi(); }
    }
    // once saved, the map is reopened from the library (Generate's Cancel, after a Save as of a generated map)
    if (s.persisted && ui.openedFrom !== `mine:${s.mapId}`) ui.openedFrom = `mine:${s.mapId}`;
    applyLayout();
    root.dataset['screen'] = ui.screen;
    root.hidden = false;
    const editing = !s.testPlay.active;
    root.classList.toggle('ed--testing', !editing);
    library.el.hidden = ui.screen !== 'library' || !editing;
    gen.el.hidden = ui.screen !== 'generate' || !editing;
    tools.panel.hidden = ui.screen === 'generate';
    play.render(s);
    if (!editing) return;
    top.render(s);
    tools.render(s);
    side.render(s);
    viewbar.render(s);
    status.render(s);
    if (ui.screen === 'library') library.render(s);
    if (ui.screen === 'generate') gen.render(s);
    keyboard();
  }

  applyTheme();
  syncAi();
  applyLayout();
  void learnSwatches(api.state().terrainSwatches);
  offs.push(api.onState((s) => render(s)));
  render(api.state());

  return () => {
    disposed = true;
    for (const off of offs) off();
    root.remove();
    html.removeAttribute('data-editor');
    html.removeAttribute('data-ed-theme');
    window.dispatchEvent(new Event('resize'));
  };
}
