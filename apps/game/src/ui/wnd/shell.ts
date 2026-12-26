// Owner: WP-D (The original UI and shell). The shell on the original layouts (decision L-S7): the main menu (MainMenu.wnd over BlankWindow.wnd, EA's background with the shell
// map off; decision L-S5's pan over the shell map needs a map-loading seam app.ts does not have, see look-seams.md), the skirmish menu and map select, options, the multiplayer load
// screen (what a skirmish uses: GameLogic::getLoadScreen, GameLogic.cpp:643), the quit menu, the exit confirmation, victory and defeat, and the score screen.
// The screens' data and handlers come from app.ts through the HTML views (`shellLink`); transitions and shell events from `shellModel`; nothing here decides a game rule.
import { bootGate } from '../../boot/bootGate';
import type { UiLayoutV0, UiRgbaV0 } from '@threat-command/packs';
import type { MinimapImage } from '@threat-command/client/map/minimapBake';
import { formatMoney } from '@threat-command/client/ui/hudModel';
import { lodFor } from '@threat-command/client/look/params';
import type { LookLodId } from '@threat-command/client/look/params';
import { OPTION_DEFAULTS, optionDefaultsOf } from '@threat-command/client/ui/optionsModel';
import type { OptionValues } from '@threat-command/client/ui/optionsModel';
import { SIDE_CHOICES, defaultSide, sideInfo, sideLabel } from '@threat-command/client/ui/skirmishChoice';
import type { SkirmishMapChoice } from '@threat-command/client/ui/skirmishChoice';
import { activeContentSet, hasActiveContentSet } from '@threat-command/client/content/contentSet';
import { localName } from '@threat-command/client/content/ids';
import { CASH_CHOICES, PLAYER_COLORS, QUEUE_CHOICES, TEAM_CHOICES, problems, queueChoiceIndex, setCash, setQueueLimit } from '@threat-command/client/ui/skirmishSetup';
import type { SetupModel } from '@threat-command/client/ui/skirmishSetup';
import { AI_ROW_MODES, MENU_ENABLED, MOD_UNITS_LABEL, MOD_UNITS_WINDOW, SHELL_START, clickStartPosition, hiddenInOptions, hiddenUnderMapSelect, loadProgressOf, resolveHumanSide, scoreRows, setRowColor, setRowMode, setRowSide, setRowTeam, shellStep, withMap } from '@threat-command/client/ui/shellModel';
import type { ShellAction, ShellState } from '@threat-command/client/ui/shellModel';
import { messageButtonRects } from '@threat-command/client/ui/wnd/messageBox';
import { CENTERED, shellScaleMode } from '@threat-command/client/ui/wnd/layout';
import type { UiScaleMode } from '@threat-command/client/ui/wnd/layout';
import { LOAD, MAPSEL, MENU, MSG, OPTIONS, QUIT, SAVELOAD, SCORE, SETUP, indexed } from '@threat-command/client/ui/wnd/roles';
import { gameClock as saveClock } from '@threat-command/client/save/format';
import { openPlainSaves } from '../../save/plainDialog';
import type { WndSavesPort } from './ports';
import { SETUP_QUEUE, withQueueControl } from '@threat-command/client/ui/wnd/setupQueue';
import { OPTIONS_WASD, withWasdControl } from '@threat-command/client/ui/wnd/optionsWasd';
import { escapeAction } from '@threat-command/client/ui/wnd/barLook';
import type { EscapeAction } from '@threat-command/client/ui/wnd/barLook';
import { sideArtOf } from '@threat-command/client/ui/wnd/sideArt';
import { gameClock } from '@threat-command/client/ui/endStats';
import type { UiFrameState, UiHost } from '../host';
import type { WndArt } from './art';
import type { LayoutId, WndLoader } from './loader';
import { WndLayoutView } from './renderer';
import type { WndItem, WndWindow } from './renderer';
import { refOf } from '@threat-command/client/ui/wnd/images';
import { PREVIEW_MARK_SIZE } from '@threat-command/client/ui/previewMarks';
import { MAX_PREVIEW_TRIES, PreviewCache } from '@threat-command/client/ui/previewCache';
import type { PreviewMarks } from '@threat-command/client/ui/previewMarks';
import { shellLink } from './shellLink';
import type { EndInfo, SetupInfo, ShellLinkEvent, StartInfo } from './shellLink';
import { localFaction, playerColor } from './controlBar';
import { rememberedQueue, saveQueueLimit } from '../../settings';
import { markCanvas } from '../../flight/canvasRegistry';

const hexRgba = (hex: string): UiRgbaV0 => [Number.parseInt(hex.slice(1, 3), 16), Number.parseInt(hex.slice(3, 5), 16), Number.parseInt(hex.slice(5, 7), 16), 255];
/** EA's start-position button size on the map preview (16 x 17 creation pixels), placed at the map point (`positionStartSpotControls`, SkirmishGameOptionsMenu.cpp:602). */
type Preview = { image: MinimapImage; starts: { x: number; y: number }[]; marks?: PreviewMarks } | null;
const RESOLUTIONS: readonly { id: string; label: string }[] = [{ id: '', label: 'Window size' }, { id: '1920x1080', label: '1920 x 1080' }, { id: '2560x1440', label: '2560 x 1440' }, { id: '3840x2160', label: '3840 x 2160' }];
/** The Detail combo in EA's order: High, Medium, Low (OptionsMenu.cpp:1641; its fourth entry, Custom, opens the advanced window this engine does not draw). */
const DETAIL: readonly { id: LookLodId; key: string; text: string }[] = [{ id: 'high', key: 'GUI:High', text: 'High' }, { id: 'medium', key: 'GUI:Medium', text: 'Medium' }, { id: 'low', key: 'GUI:Low', text: 'Low' }];


export class WndShell {
  readonly root: HTMLDivElement;
  state: ShellState = SHELL_START;
  private readonly views = new Map<LayoutId, WndLayoutView>();
  private art: WndArt | null = null;
  private start: StartInfo | null = null;
  private setup: SetupInfo | null = null;
  private end: EndInfo | null = null;
  /** The screen whose music was last asked for (loading, score), and the local player's side of the game started last (the music table is by side). */
  private musicScreen: 'loading' | 'score' | null = null;
  private lastSide = 'usa';
  private model: SetupModel | null = null;
  /** Set when the map list opens: its first draw scrolls the chosen map into view (MapUtil.cpp:971-982). */
  private revealMap = false;
  /** Map previews: built once, a failed build retried after a pause and reported (`previewCache.ts`). */
  private readonly previews = new PreviewCache<Preview>((id) => (this.setup === null ? Promise.reject(new Error('no setup')) : this.setup.preview(id)), {
    changed: (id) => { this.views.forEach((v) => v.root.dataset.preview = id); this.render(); },
    report: (id, error, tries) => console.warn(`map preview ${id}: ${error} (try ${tries} of ${MAX_PREVIEW_TRIES})`),
  });
  private mapPick: string | null = null;
  /** Which list the map-select window shows: EA's "system maps" radio (the official maps) or "user maps" (the custom ones). */
  private mapScope: 'official' | 'custom' = 'official';
  private busyText: string | null = null;
  private loadPercent = 0;
  private endShownAt = 0;
  private endKind: 'victorious' | 'defeat' | 'localdefeat' | null = null;
  /** The options menu's controls while it is open (EA edits the gadgets and applies them on Accept; Cancel drops them). */
  private options: OptionValues = { ...OPTION_DEFAULTS };
  private message: { title: string; text: string; buttons: ('ok' | 'yes' | 'no' | 'cancel')[]; then: (b: 'ok' | 'yes' | 'no' | 'cancel') => void } | null = null;
  private lastUi: UiFrameState | null = null;
  /**
   * Save and load (docs/plans/save-load.md section 8, EA PopupSaveLoad.cpp): the saves listed, the chosen row (in the in-game window the first row is a new save), which
   * confirmation is up, the description typed for a new save (an HTML input over EA's `EntryDesc`), and a load in progress (the load screen stays until its game runs).
   */
  private saveLoad: { entries: Awaited<ReturnType<WndSavesPort['list']>>; selected: number; sub: 'loadConfirm' | 'overwrite' | 'desc' | 'deleteConfirm' | null; status: string } = { entries: [], selected: 0, sub: null, status: '' };
  private descInput: HTMLInputElement | null = null;
  private loadingSave = false;
  /** True while a shell screen of the original UI is up (the HTML screens hide under it). */
  drawing = false;
  onShellEvent: ((name: string) => void) | null = null;

  constructor(parent: HTMLElement, private readonly host: UiHost, private readonly loader: WndLoader, private readonly mode: UiScaleMode) {
    this.root = document.createElement('div');
    this.root.className = 'wnd-shell-layer';
    this.root.hidden = true;
    parent.append(this.root);
    this.start = shellLink.start;
    this.setup = shellLink.setup;
    this.end = shellLink.end;
  }

  private view(id: LayoutId): WndLayoutView | null {
    const have = this.views.get(id);
    if (have !== undefined) return have;
    const layout = this.loader.layout(id);
    if (layout === null || this.art === null) return null;
    const v = new WndLayoutView(this.root, withWasdControl(withQueueControl(layout)), { mode: shellScaleMode(this.mode), anchor: CENTERED, art: this.art, audioUnlock: () => undefined });
    v.root.classList.add(`wnd-screen-${id}`);
    v.show(false);
    v.layoutFor({ width: window.innerWidth, height: window.innerHeight });
    this.views.set(id, v);
    this.wire(id, v);
    return v;
  }

  relayout(): void { for (const v of this.views.values()) v.layoutFor({ width: window.innerWidth, height: window.innerHeight }); this.render(); }

  setArt(art: WndArt): void {
    if (art === this.art) return;
    this.art = art;
    for (const v of this.views.values()) v.setArt(art);
  }

  private act(a: ShellAction): void {
    const r = shellStep(this.state, a);
    this.state = r.state;
    for (const e of r.events) { this.host.shellEvent(e); this.onShellEvent?.(e); }
    this.render();
  }

  // ---- the link from app.ts ----

  onLink(e: ShellLinkEvent): void {
    if (e.kind === 'start') {
      // app.ts hides the start screen as soon as Skirmish is pressed and shows the setup when the map list is in: the menu stays up meanwhile
      if (e.info !== null) { this.start = e.info; this.act('showMainMenu'); }
    } else if (e.kind === 'setup') {
      this.setup = e.info;
      if (e.info !== null) {
        const s = this.state.screen;
        this.model = e.info.initial ?? this.model;
        const id = e.info.initial?.mapId ?? e.info.current ?? this.model?.mapId ?? e.info.maps.find((m) => m.id === activeContentSet().defaultMap)?.id ?? e.info.maps[0]?.id;
        if (id !== undefined && (this.model === null || this.model.mapId !== id)) this.pickMap(id, this.model);
        if (s === 'mainMenu') this.act('skirmish');
        else if (s === 'score') { this.end = null; this.act('scoreDone'); }
        else if (s === 'game' || s === 'loading') this.act('quitGame');
        else this.render();
      } else if (this.state.screen === 'loading' || this.state.screen === 'skirmishSetup') {
        // app.ts hides the setup once the game has begun
        if (this.lastUi?.skirmishLive === true || this.state.screen === 'loading') this.act('loaded');
      }
    } else if (e.kind === 'busy') {
      this.busyText = e.text;
      if (e.text !== null && this.state.screen === 'game' && this.state.overlay === null) { this.state = { ...this.state, screen: 'loading' }; this.loadPercent = 0; }
      if (e.text === null && this.state.screen === 'loading' && this.setup !== null) this.act('loadFailed');
      this.loadPercent = loadProgressOf(e.text, this.loadPercent);
      this.render();
    } else {
      // EXIT hides app.ts's end screen before the setup is back (the map list loads): the score screen stays up until then, as EA's shell pop keeps it
      if (e.info !== null || this.state.screen !== 'score') this.end = e.info;
      if (e.info !== null) {
        this.endShownAt = performance.now();
        const over = e.info.rows.some((r) => r.winner);
        this.endKind = !over ? 'localdefeat' : e.info.outcome === 'victory' ? 'victorious' : 'defeat';
      }
      this.render();
    }
  }

  // ---- per frame ----

  frame(ui: UiFrameState, art: WndArt): void {
    this.lastUi = ui;
    this.setArt(art);
    if (this.state.screen === 'loading' && ui.skirmishLive && this.setup === null && !this.loadingSave) this.act('loaded');
    // a game app.ts started without the shell (a `?map=` URL, the tuning panel's restart)
    if ((this.state.screen === 'mainMenu' || this.state.screen === 'skirmishSetup') && ui.skirmishLive && shellLink.setup === null && shellLink.start === null) this.act('loaded');
    if (this.state.screen === 'game' && this.end !== null && this.endKind !== 'localdefeat' && performance.now() - this.endShownAt > 4000) this.act('gameOver');
    this.render();
  }

  /** Shows the screens of the state; returns whether a full-screen shell screen is drawn. */
  private render(): void {
    const art = this.art;
    if (art === null || !this.loader.loaded) { this.setDrawing(false); return; }
    const s = this.state;
    const want = new Set<LayoutId>();
    // SaveLoad.wnd replaces the main menu while it is up (MainMenu.cpp:1431 pushes it as a shell screen)
    if (s.screen === 'mainMenu' && this.start !== null) { want.add('blankwindow'); if (s.overlay !== 'saveLoad') want.add('mainmenu'); }
    // leaving a game, the setup comes back once app.ts has the map list: the shell backdrop covers the dead game meanwhile
    if (s.screen === 'skirmishSetup') { want.add('blankwindow'); if (this.setup !== null) want.add('skirmishgameoptionsmenu'); }
    if (s.overlay === 'mapSelect') want.add('skirmishmapselectmenu');
    if (s.overlay === 'options') want.add('optionsmenu');
    if (s.overlay === 'quit') want.add('quitmenu');
    if (s.overlay === 'saveLoad') { want.add(s.screen === 'game' ? 'popupsaveload' : 'saveload'); if (s.screen === 'game') want.add('quitmenu'); }
    if (s.overlay === 'confirmExit' || this.message !== null) want.add('quitmessagebox');
    if (s.screen === 'loading') want.add('multiplayerloadscreen');
    if (s.screen === 'game' && this.end !== null && this.endKind !== null) want.add(this.endKind);
    if (s.screen === 'score' && this.end !== null) want.add('scorescreen');
    for (const id of want) this.view(id);
    for (const [id, v] of this.views) v.show(want.has(id));
    // a message box is the topmost window (EA creates it over the quit menu); a view joins the layer when it is first needed, so it is moved to the end
    const box = this.views.get('quitmessagebox');
    if (box !== undefined && want.has('quitmessagebox') && this.root.lastElementChild !== box.root) this.root.append(box.root);
    // in a game a menu takes all input: the game is paused and EA's input is off until it closes
    this.root.classList.toggle('modal', s.screen === 'game' && s.overlay !== null);
    // a screen the pack lacks keeps the HTML one
    const full = ['blankwindow', 'mainmenu', 'skirmishgameoptionsmenu', 'multiplayerloadscreen', 'scorescreen'].some((id) => want.has(id as LayoutId) && this.views.has(id as LayoutId));
    this.setDrawing(full || want.size > 0 && [...want].every((id) => this.views.has(id)));
    // EA draws the shell on the whole display; `fit` leaves bars beside the 4:3 frame, black as the screen behind the game's own shell
    this.root.classList.toggle('full', full);
    if (want.has('mainmenu')) this.renderMainMenu();
    if (want.has('skirmishgameoptionsmenu')) { this.renderSetup(); this.underMapSelect(want.has('skirmishmapselectmenu')); }
    if (want.has('skirmishmapselectmenu')) this.renderMapSelect();
    if (want.has('optionsmenu')) this.renderOptions();
    if (want.has('quitmessagebox')) this.renderMessage();
    if (want.has('multiplayerloadscreen')) this.renderLoad();
    if (want.has('scorescreen')) this.renderScore();
    if (want.has('popupsaveload') || want.has('saveload')) this.renderSaveLoad(s.screen === 'game' ? 'popupsaveload' : 'saveload'); else this.dropDescInput();
    this.root.dataset.screen = s.screen;
    this.root.dataset.overlay = s.overlay ?? '';
    // the loading and score screens have their own music (Music.ini's side table); the music subsystem plays the track of the local player's side
    const musicScreen = s.screen === 'loading' ? 'loading' : s.screen === 'score' && this.end !== null ? 'score' : null;
    if (musicScreen !== this.musicScreen) {
      this.musicScreen = musicScreen;
      if (musicScreen !== null) this.host.shellScreen(musicScreen, this.lastSide);
    }
  }

  private setDrawing(on: boolean): void {
    this.drawing = on;
    this.root.hidden = !on;
    if (on) bootGate.shellVisible(); // the first shell screen on display ends the boot splash and lets the shell music start
    shellLink.active = on && ['mainMenu', 'skirmishSetup', 'loading', 'score'].includes(this.state.screen);
    if (shellLink.active) document.documentElement.dataset.wndShell = this.state.screen; else delete document.documentElement.dataset.wndShell;
  }

  // ---- wiring per layout ----

  private wire(id: LayoutId, v: WndLayoutView): void {
    const on = (role: string, fn: (b: 'left' | 'right') => void): void => { const w = v.byRole(role); if (w !== null) w.onClick = fn; };
    switch (id) {
      case 'blankwindow': break;
      case 'mainmenu': {
        const parent = v.byRole(MENU.root);
        if (parent !== null) parent.noDraw = true; // W3DNoDraw in stock: the shell map shows through (BlankWindow stands in for it)
        for (const w of v.windows) {
          if (w.w.gadget !== 'button') continue;
          if (w.role === null) { w.setHidden(true); continue; }
          w.setEnabled(MENU_ENABLED.has(w.role));
        }
        on(MENU.single, () => this.act('singlePlayer'));
        on(MENU.singleBack, () => this.act('backToMain'));
        // Load (MainMenu.cpp:1408-1432): the Load panel, its Load Game opens SaveLoad.wnd; Replay stays off
        on(MENU.replay, () => this.act('loadPanel'));
        on(MENU.replayBack, () => this.act('backToMain'));
        on(MENU.loadGame, () => this.openSaveLoad());
        on(MENU.skirmish, () => this.start?.onSkirmish());
        on(MENU.options, () => this.act('options'));
        on(MENU.exit, () => { this.act('exit'); });
        break;
      }
      case 'skirmishgameoptionsmenu': {
        for (const r of ['setup.reset']) v.byRole(r)?.setHidden(true);
        for (const w of v.windows) if (w.role === null && w.w.gadget === 'button') w.setHidden(true);
        v.byRole(SETUP.limitSuperweapons)?.setEnabled(false);
        v.byRole(SETUP.gameSpeed)?.setEnabled(false);
        on(SETUP.back, () => { const info = this.setup; this.act('setupBack'); info?.onBack(); });
        on(SETUP.selectMap, () => { this.mapPick = this.model?.mapId ?? null; this.mapScope = this.setup?.customMaps.some((m) => m.id === this.mapPick) === true ? 'custom' : 'official'; this.revealMap = true; this.act('selectMap'); });
        on(SETUP.start, () => this.startGame());
        const cash = v.byRole(SETUP.startingCash);
        if (cash !== null) cash.onSelect = (i) => { if (this.model !== null) { this.model = setCash(this.model, CASH_CHOICES[i] ?? this.model.cash); this.render(); } };
        // Build queue size: a combo in the Game Speed row (setupQueue.ts); the choice is remembered for the next game
        const queue = v.byRole(SETUP_QUEUE.combo);
        if (queue !== null) {
          queue.onSelect = (i) => {
            const limit = QUEUE_CHOICES[i]?.limit ?? null;
            saveQueueLimit(limit);
            this.edit((m) => setQueueLimit(m, limit));
          };
        }
        for (let r = 0; r < 8; r++) {
          const side = v.byRole(indexed(SETUP.side, r));
          if (side !== null) side.onSelect = (i) => this.edit((m) => setRowSide(m, r, SIDE_CHOICES[i] ?? defaultSide()));
          const color = v.byRole(indexed(SETUP.color, r));
          if (color !== null) color.onSelect = (i) => this.edit((m) => setRowColor(m, r, i));
          if (r > 0) {
            const player = v.byRole(indexed(SETUP.player, r - 1));
            if (player !== null) player.onSelect = (i) => this.edit((m) => setRowMode(m, r, AI_ROW_MODES[i]?.mode ?? 'closed'));
          }
          const pos = v.byRole(indexed(SETUP.startPosition, r));
          if (pos !== null) pos.onClick = (b) => this.edit((m) => clickStartPosition(m, r + 1, b));
          const team = v.byRole(indexed(SETUP.team, r));
          if (team !== null) team.onSelect = (i) => this.edit((m) => setRowTeam(m, r, TEAM_CHOICES[i] ?? 0));
        }
        v.byRole(SETUP.playerName)?.setEnabled(false);
        break;
      }
      case 'skirmishmapselectmenu': {
        // the second radio is EA's "user maps"; the game's maps that are not EA's are the Custom Maps
        v.byRole(MAPSEL.user)?.set({ text: 'Custom Maps' });
        on(MAPSEL.system, () => this.showScope('official'));
        on(MAPSEL.user, () => this.showScope('custom'));
        const list = v.byRole(MAPSEL.list);
        if (list !== null) list.onSelect = (i) => { this.mapPick = this.scopedMaps()[i]?.id ?? this.mapPick; this.render(); };
        on(MAPSEL.ok, () => { if (this.mapPick !== null) this.pickMap(this.mapPick, this.model); this.act('closeMapSelect'); });
        on(MAPSEL.back, () => this.act('closeMapSelect'));
        for (let i = 0; i < 8; i++) v.byRole(indexed(MAPSEL.startPosition, i))?.setEnabled(false);
        break;
      }
      case 'optionsmenu': {
        for (const w of v.windows) {
          if (w.role === null && w.w.gadget !== 'user' && w.w.gadget !== 'text') w.setEnabled(false);
        }
        v.byRole(OPTIONS.antiAliasing)?.setEnabled(false); // hidden in the layout, and the engine has no anti-aliasing choice
        // "WASD camera" (solar.io, 2026-10-20) has a checkbox of its own, added to the layout (`withWasdControl`); toggling applies at once, Defaults turns it back on. Alternate Mouse Setup is
        // the original box again (`UseAlternateMouse`): it applies on Accept like Retaliation.
        const wasd = v.byRole(OPTIONS_WASD.checkbox);
        if (wasd !== null) { wasd.setEnabled(true); wasd.set({ text: 'WASD camera' }); wasd.onValue = (x) => { this.options.wasd = x !== 0; this.host.bridge.camera?.setWasd(this.options.wasd); }; }
        v.byRole(OPTIONS.alternateMouse)?.setEnabled(true);
        for (const w of v.windows) if (hiddenInOptions(w.w.name)) w.setHidden(true);
        // "Mod Units" (MOD-D3): EA's spare keyboard button, unhidden and moved into the dead Network block by the loader's layout patch, opens this game's mod app
        const modUnits = v.windows.find((w) => w.w.name === MOD_UNITS_WINDOW);
        if (modUnits !== undefined) { modUnits.setEnabled(true); modUnits.set({ text: MOD_UNITS_LABEL }); modUnits.onClick = () => this.host.bridge.mods?.open(); }
        const slider = (role: string, key: 'music' | 'sound' | 'voice' | 'gamma' | 'scroll'): void => { const w = v.byRole(role); if (w !== null) w.onValue = (x) => { this.options[key] = x; }; };
        slider(OPTIONS.music, 'music'); slider(OPTIONS.sound, 'sound'); slider(OPTIONS.voice, 'voice'); slider(OPTIONS.gamma, 'gamma'); slider(OPTIONS.scrollSpeed, 'scroll');
        const check = (role: string, key: 'retaliation' | 'doubleClickGuard' | 'alternateMouse'): void => { const w = v.byRole(role); if (w !== null) w.onValue = (x) => { this.options[key] = x !== 0; }; };
        check(OPTIONS.retaliation, 'retaliation'); check(OPTIONS.doubleClickGuard, 'doubleClickGuard'); check(OPTIONS.alternateMouse, 'alternateMouse');
        const detail = v.byRole(OPTIONS.detail);
        if (detail !== null) detail.onSelect = (i) => { this.options.detail = DETAIL[i]?.id ?? 'high'; };
        const res = v.byRole(OPTIONS.resolution);
        if (res !== null) res.onSelect = (i) => { this.options.res = RESOLUTIONS[i]?.id ?? ''; };
        on(OPTIONS.accept, () => this.acceptOptions());
        on(OPTIONS.back, () => { delete v.root.dataset.filled; this.act('closeOptions'); }); // Cancel: the edits are dropped, the next opening reads what is in force
        // Defaults (`setDefaults`, OptionsMenu.cpp:766): the controls go back to EA's defaults, nothing is applied until Accept; in a game Detail and Resolution stay as they are
        on(OPTIONS.defaults, () => {
          const inGame = this.state.screen === 'game';
          this.options = { ...optionDefaultsOf(hasActiveContentSet() ? activeContentSet().id : 'zh'), ...(inGame ? { detail: this.options.detail, res: this.options.res } : {}) };
          this.fillOptions(v);
        });
        break;
      }
      case 'quitmenu': {
        // Save/Load (QuitMenu.cpp:495-513): EA's save/load window over the quit menu, or the plain dialog where the skin has none
        v.byRole(QUIT.saveLoad)?.setEnabled(this.host.bridge.saves !== undefined);
        on(QUIT.saveLoad, () => this.openSaveLoad());
        on(QUIT.ret, () => this.closeQuitMenu());
        on(QUIT.options, () => this.act('options'));
        // Exit and Restart ask first (QuitMenu.cpp:514-517 `QuitMessageBoxYesNo(GUI:QuitPopupTitle, GUI:QuitPopupMessage)`, :543-550 `GUI:RestartConfirmation*`)
        // Exit ends the game at this game's main menu (`exitQuitMenu` clears the game data and the shell comes back, QuitMenu.cpp:140-161); the start screen's link then
        // moves the shell to the main menu, where the front door's "Change game" shows
        on(QUIT.exit, () => this.confirm('GUI:QuitPopupTitle', 'EXIT', 'GUI:QuitPopupMessage', 'Are you sure you want to exit?', () => {
          const session = this.host.bridge.session;
          if (session !== undefined) { session.exitToMenu(); this.act('showMainMenu'); return; }
          this.act('quitGame');
          this.host.bridge.actions.endScreen.backToSetup();
        }));
        on(QUIT.restart, () => this.confirm('GUI:RestartConfirmationTitle', 'RESTART', 'GUI:RestartConfirmation', 'Are you sure you want to restart?', () => {
          const m = this.lastUi?.setup ?? null;
          if (m === null) return;
          this.act('returnToGame');
          this.host.bridge.actions.startSkirmish(m);
        }));
        break;
      }
      case 'popupsaveload':
      case 'saveload': {
        on(SAVELOAD.back, () => this.closeSaveLoad());
        on(SAVELOAD.save, () => this.saveLoadAction('save'));
        on(SAVELOAD.load, () => this.saveLoadAction('load'));
        on(SAVELOAD.remove, () => this.saveLoadAction('delete'));
        on(SAVELOAD.loadYes, () => void this.loadChosen());
        on(SAVELOAD.overwriteYes, () => void this.writeSave(true));
        on(SAVELOAD.descYes, () => void this.writeSave(false));
        on(SAVELOAD.deleteYes, () => void this.deleteChosen());
        for (const r of [SAVELOAD.loadNo, SAVELOAD.overwriteNo, SAVELOAD.descNo, SAVELOAD.deleteNo]) on(r, () => { this.saveLoad.sub = null; this.render(); });
        const list = v.byRole(SAVELOAD.list);
        if (list !== null) list.onSelect = (i) => { this.saveLoad.selected = i; this.saveLoad.sub = null; this.render(); };
        break;
      }
      case 'quitmessagebox': {
        const press = (b: 'ok' | 'yes' | 'no' | 'cancel'): void => {
          if (this.message !== null) { const m = this.message; this.message = null; m.then(b); this.render(); return; }
          if (this.state.overlay === 'confirmExit') {
            if (b === 'yes') { window.close(); this.message = { title: this.art?.text('GUI:Exit') ?? 'EXIT', text: 'You can close this browser tab now.', buttons: ['ok'], then: () => undefined }; }
            this.act('cancelExit');
          }
        };
        on(MSG.ok, () => press('ok')); on(MSG.yes, () => press('yes')); on(MSG.no, () => press('no')); on(MSG.cancel, () => press('cancel'));
        break;
      }
      case 'scorescreen': {
        for (const w of v.windows) {
          if (w.role === null && (w.w.gadget === 'entry' || w.w.gadget === 'list' || w.w.gadget === 'button')) w.setHidden(true);
          if (w.role === null && w.w.gadget === 'text' && /WarSchool/i.test(w.w.name)) w.setHidden(true);
        }
        for (const r of [SCORE.continue, SCORE.advice]) v.byRole(r)?.setHidden(true);
        v.byRole(SCORE.saveReplay)?.setEnabled(false);
        on(SCORE.ok, () => { const e = this.end; e?.onSetup(); });
        break;
      }
      case 'victorious': case 'defeat': case 'localdefeat': {
        for (const w of v.windows) w.onClick = null;
        break;
      }
      default: break;
    }
  }

  private edit(fn: (m: SetupModel) => SetupModel): void {
    if (this.model === null) return;
    this.model = fn(this.model);
    this.render();
  }

  private pickMap(id: string, keep: SetupModel | null): void {
    const players = this.allMaps().find((m) => m.id === id)?.players ?? 2;
    this.model = keep !== null && keep.mapId === id ? keep : keep !== null ? withMap(keep, id, players) : null;
    if (this.model === null) {
      const initial = this.setup?.initial;
      this.model = initial !== undefined && initial.mapId === id ? initial : withMap({ mapId: id, slots: [], cash: 10000, ...rememberedQueue() }, id, players);
    }
    this.loadPreview(id);
  }

  private loadPreview(id: string): void {
    if (this.setup !== null) this.previews.get(id);
  }

  private startGame(): void {
    const m = this.model;
    const info = this.setup;
    if (m === null || info === null) return;
    const bad = problems(m);
    if (bad.length > 0) { this.message = { title: this.art?.text('GUI:Skirmish') ?? 'SKIRMISH', text: bad.join('\n'), buttons: ['ok'], then: () => undefined }; this.render(); return; }
    const resolved = resolveHumanSide(m);
    this.model = resolved;
    this.lastSide = String(resolved.slots[0]?.side ?? 'usa');
    this.loadPercent = 0;
    this.act('start');
    info.onStart(resolved);
  }

  // ---- screens ----

  private renderMainMenu(): void {
    const v = this.views.get('mainmenu') as WndLayoutView;
    // the drop-down panels (MapBorder*): the top ancestor of a panel's button below the menu parent
    const panelOf = (role: string): WndWindow | null => {
      let w = v.byRole(role);
      while (w !== null && w.w.parent !== null) {
        const p = v.windows[w.w.parent] as WndWindow;
        if (p.role === MENU.root) break;
        w = p;
      }
      return w !== null && w.role !== role ? w : null;
    };
    const main = panelOf(MENU.single);
    const single = panelOf(MENU.skirmish);
    const load = panelOf(MENU.loadGame);
    for (const r of [MENU.multiBack, MENU.replayBack, MENU.difficultyBack]) { const p = panelOf(r); if (p !== null && p !== main && p !== single && p !== load) p.setHidden(true); }
    main?.setHidden(this.state.panel !== 'main');
    single?.setHidden(this.state.panel !== 'single');
    load?.setHidden(this.state.panel !== 'load');
    v.byRole(MENU.loadGame)?.setEnabled(this.host.bridge.saves !== undefined);
  }

  private renderSetup(): void {
    const v = this.views.get('skirmishgameoptionsmenu') as WndLayoutView;
    const art = this.art as WndArt;
    const m = this.model;
    const info = this.setup;
    if (m === null || info === null) return;
    const map = this.allMaps().find((x) => x.id === m.mapId);
    v.byRole(SETUP.mapName)?.set({ text: map?.label ?? m.mapId });
    // the game speed slider: EA's skirmish default is full speed; the setup has no speed of its own, so it is shown full and disabled
    const speed = v.byRole(SETUP.gameSpeed);
    if (speed !== null && speed.w.data?.kind === 'slider') speed.set({ value: speed.w.data.max });
    v.byRole(SETUP.title)?.set({});
    const ok = problems(m).length === 0 && this.busyText === null;
    v.byRole(SETUP.start)?.setEnabled(ok);
    const cash = v.byRole(SETUP.startingCash);
    cash?.set({ items: CASH_CHOICES.map((c) => ({ cells: [formatMoney(c)] })), selected: Math.max(0, CASH_CHOICES.indexOf(m.cash)) });
    v.byRole(SETUP_QUEUE.label)?.set({ text: art.str('GEN:BuildQueue', 'Build Queue:') });
    v.byRole(SETUP_QUEUE.combo)?.set({ items: QUEUE_CHOICES.map((c) => ({ cells: [c.label] })), selected: queueChoiceIndex(m) });
    const sideItems: WndItem[] = SIDE_CHOICES.map((c) => ({ cells: [c === 'random' ? art.str('GUI:Random', 'Random') : art.str(`INI:${localName(sideInfo(c).faction)}`, sideLabel(c))] }));
    const colorItems: WndItem[] = PLAYER_COLORS.map((c) => ({ cells: [c.name], color: hexRgba(c.hex) }));
    const aiItems: WndItem[] = AI_ROW_MODES.map((x) => ({ cells: [art.str(x.key, x.text)] }));
    // EA's Team combo: None, then 1 to 4 (the strings `team:0` to `team:4`)
    const teamItems: WndItem[] = TEAM_CHOICES.map((t) => ({ cells: [t === 0 ? art.str('team:0', 'None') : art.str(`team:${t}`, String(t))] }));
    for (let r = 0; r < 8; r++) {
      const slot = m.slots[r];
      const open = slot !== undefined && slot.mode !== 'closed';
      const side = v.byRole(indexed(SETUP.side, r));
      const color = v.byRole(indexed(SETUP.color, r));
      const team = v.byRole(indexed(SETUP.team, r));
      side?.setEnabled(open);
      color?.setEnabled(open);
      team?.setEnabled(open);
      side?.set({ items: sideItems, selected: open ? SIDE_CHOICES.indexOf(slot.side) : -1, text: open ? null : '' });
      color?.set({ items: colorItems, selected: open ? slot.color : -1, text: open ? null : '' });
      team?.set({ items: teamItems, selected: open ? Math.max(0, TEAM_CHOICES.indexOf(slot.team ?? 0)) : -1, text: open ? null : '' });
      if (r === 0) {
        v.byRole(SETUP.playerName)?.set({ text: slot?.mode === 'human' ? art.str('GUI:Player', 'Player') : '' });
      } else {
        const player = v.byRole(indexed(SETUP.player, r - 1));
        player?.setEnabled(slot !== undefined);
        player?.set({ items: aiItems, selected: slot === undefined ? 0 : Math.max(0, AI_ROW_MODES.findIndex((x) => x.mode === slot.mode)) });
      }
    }
    this.drawPreview(v, SETUP.mapPreview, SETUP.startPosition, m.mapId, true);
  }

  /**
   * `showSkirmishGameOptionsUnderlyingGUIElements` (SkirmishMapSelectMenu.cpp:127-242): while the map list is up EA hides these options-menu windows by name (the title's line is
   * commented out, so the title stays; the player-name column stays) and disables Reset and Back.
   */
  private underMapSelect(open: boolean): void {
    const v = this.views.get('skirmishgameoptionsmenu');
    if (v === undefined) return;
    if (v.root.dataset.under === String(open)) return;
    v.root.dataset.under = String(open);
    for (const w of v.windows) if (hiddenUnderMapSelect(w.w.name)) w.setHidden(open || w.w.status.includes('hidden'));
    v.byRole(SETUP.back)?.setEnabled(!open);
    v.byRole('setup.reset')?.setEnabled(!open);
  }

  private markIcons = new Map<string, HTMLCanvasElement | null>();
  /** A preview marker icon cropped out of its atlas (ready pixels: the preview canvas draws them once); null until the atlas page has decoded, then the shell renders again. */
  private markIcon(name: string): HTMLCanvasElement | null {
    const have = this.markIcons.get(name);
    if (have !== undefined) return have;
    const crop = this.art?.crop(name) ?? null;
    const images = this.art?.images ?? null;
    if (crop === null || images === null) return null;
    this.markIcons.set(name, null);
    void images.crop(refOf(crop)).then((c) => { this.markIcons.set(name, c); this.render(); }).catch(() => undefined);
    return null;
  }

  /** The map preview (`W3DDrawMapPreview`): the relief picture fitted to the window, the start positions on it numbered by the slot that holds them. */
  private drawPreview(v: WndLayoutView, role: string, posRole: string, mapId: string, numbered: boolean): void {
    const w = v.byRole(role);
    if (w === null) return;
    const state = this.setup === null ? { kind: 'loading' as const } : this.previews.get(mapId);
    const p = state.kind === 'ready' ? state.value : null;
    w.takeOver();
    const key = JSON.stringify([mapId, state.kind, p !== null, w.box, this.art?.ready, [...this.markIcons.values()].map((i) => i !== null), this.model?.slots.map((s) => [s.mode, s.start, s.color])]);
    let canvas = w.el.querySelector<HTMLCanvasElement>(':scope > canvas.wnd-preview');
    if (canvas === null) {
      const c = markCanvas(document.createElement('canvas'), 'shell-preview');
      c.className = 'wnd-preview';
      // restored blank after a GPU reset: forget the key so the next render draws it again
      c.addEventListener('contextrestored', () => { delete c.dataset.key; this.render(); });
      w.el.prepend(c);
      canvas = c;
    }
    const fit = p === null ? null : fitPreview(p.image, w.box.width, w.box.height);
    if (canvas.dataset.key !== key) {
      canvas.dataset.key = key;
      canvas.width = Math.max(1, Math.round(w.box.width));
      canvas.height = Math.max(1, Math.round(w.box.height));
      const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      if (p === null) {
        // not EA's (its previews were files on disk): say the picture is coming, or that there is none, rather than leave a black box
        ctx.fillStyle = 'rgba(200, 205, 255, 0.75)';
        ctx.font = `${Math.max(10, Math.round(canvas.height / 12))}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(state.kind === 'failed' ? 'No preview' : 'Loading map…', canvas.width / 2, canvas.height / 2);
      }
      if (p !== null && fit !== null) {
        const c = markCanvas(document.createElement('canvas'), 'shell-map-preview');
        c.width = p.image.width; c.height = p.image.height;
        (c.getContext('2d') as CanvasRenderingContext2D).putImageData(new ImageData(new Uint8ClampedArray(p.image.data), p.image.width, p.image.height), 0, 0);
        ctx.drawImage(c, fit.x, fit.y, fit.w, fit.h);
        ctx.strokeStyle = 'rgba(47, 55, 168, 1)';
        ctx.strokeRect(fit.x + 0.5, fit.y + 0.5, fit.w - 1, fit.h - 1);
        // W3DDrawMapPreview: the tech building icon, then the supply (Cash) icon, 15 px, centred on each placement (positionAdditionalImages)
        for (const [list, name] of [[p.marks?.tech, 'TecBuilding'], [p.marks?.supplies, 'Cash']] as const) {
          const icon = this.markIcon(name);
          if (icon === null) continue;
          for (const m of list ?? []) ctx.drawImage(icon, fit.x + (m.x / p.image.world.width) * fit.w - PREVIEW_MARK_SIZE / 2, fit.y + (1 - m.y / p.image.world.height) * fit.h - PREVIEW_MARK_SIZE / 2, PREVIEW_MARK_SIZE, PREVIEW_MARK_SIZE);
        }
      }
    }
    for (let i = 0; i < 8; i++) {
      const b = v.byRole(indexed(posRole, i));
      if (b === null) continue;
      const s = p?.starts[i];
      if (s === undefined || fit === null || p === null) { b.setHidden(true); continue; }
      b.setHidden(false);
      const bx = fit.x + (s.x / p.image.world.width) * fit.w - b.box.width / 2;
      const by = fit.y + (1 - s.y / p.image.world.height) * fit.h - b.box.height / 2;
      Object.assign(b.el.style, { left: `${Math.round(bx)}px`, top: `${Math.round(by)}px` });
      const holder = this.model?.slots.findIndex((x) => x.mode !== 'closed' && x.start === i + 1) ?? -1;
      b.set({ text: numbered && holder >= 0 ? String(holder + 1) : '', tooltip: this.art?.str('TOOLTIP:StartPosition', 'Starting Position') ?? null, textColor: holder >= 0 ? hexRgba(PLAYER_COLORS[this.model?.slots[holder]?.color ?? 0]?.hex ?? '#ffffff') : null });
    }
  }

  /** The official maps, then the custom ones: every map a setup can name. */
  private allMaps(): readonly SkirmishMapChoice[] { return this.setup === null ? [] : [...this.setup.maps, ...this.setup.customMaps]; }

  /** A radio of the map-select window: shows that list and, when the pick is not in it, selects its first map. */
  private showScope(scope: 'official' | 'custom'): void {
    this.mapScope = scope;
    const maps = this.scopedMaps();
    if (!maps.some((m) => m.id === this.mapPick)) this.mapPick = maps[0]?.id ?? this.mapPick;
    this.revealMap = true;
    this.render();
  }

  /** The list the map-select window shows. */
  private scopedMaps(): readonly SkirmishMapChoice[] { return this.mapScope === 'custom' ? this.setup?.customMaps ?? [] : this.setup?.maps ?? []; }

  private renderMapSelect(): void {
    const v = this.views.get('skirmishmapselectmenu') as WndLayoutView;
    const maps = this.scopedMaps();
    v.byRole(MAPSEL.system)?.setChecked(this.mapScope === 'official');
    v.byRole(MAPSEL.user)?.setChecked(this.mapScope === 'custom');
    const list = v.byRole(MAPSEL.list);
    const sel = Math.max(0, maps.findIndex((m) => m.id === this.mapPick));
    // MapUtil.cpp populateMapListbox: a two-column list holds the battle-honour image (the best AI beaten on the map) in column 0 and the name in column 1; there is no record
    // of honours here, so column 0 stays empty
    const cols = list?.w.data?.kind === 'list' ? list.w.data.columns : 1;
    list?.set({ items: maps.map((m) => ({ cells: cols > 1 ? ['', m.label] : [m.label], data: m.id })), selected: sel });
    if (this.revealMap && list !== null) { this.revealMap = false; list.reveal(sel); }
    const id = maps.find((m) => m.id === this.mapPick)?.id ?? maps[0]?.id;
    if (id !== undefined) this.drawPreview(v, MAPSEL.preview, MAPSEL.startPosition, id, false);
  }

  private fillOptions(v: WndLayoutView): void {
    const art = this.art as WndArt;
    v.byRole(OPTIONS.music)?.set({ value: this.options.music });
    v.byRole(OPTIONS.sound)?.set({ value: this.options.sound });
    v.byRole(OPTIONS.voice)?.set({ value: this.options.voice });
    v.byRole(OPTIONS.detail)?.set({ items: DETAIL.map((d) => ({ cells: [art.str(d.key, d.text)] })), selected: Math.max(0, DETAIL.findIndex((d) => d.id === this.options.detail)) });
    v.byRole(OPTIONS.resolution)?.set({ items: RESOLUTIONS.map((r) => ({ cells: [r.label] })), selected: Math.max(0, RESOLUTIONS.findIndex((r) => r.id === this.options.res)) });
    v.byRole(OPTIONS.gamma)?.set({ value: this.options.gamma });
    v.byRole(OPTIONS.scrollSpeed)?.set({ value: this.options.scroll });
    v.byRole(OPTIONS_WASD.checkbox)?.setChecked(this.options.wasd);
    v.byRole(OPTIONS.alternateMouse)?.setChecked(this.options.alternateMouse);
    v.byRole(OPTIONS.retaliation)?.setChecked(this.options.retaliation);
    v.byRole(OPTIONS.doubleClickGuard)?.setChecked(this.options.doubleClickGuard);
  }

  private renderOptions(): void {
    const v = this.views.get('optionsmenu') as WndLayoutView;
    if (v.root.dataset.filled !== '1') {
      // what is in force now (EA's `OptionsMenuInit` reads the preferences into the gadgets)
      const { audio, look, camera, options } = this.host.bridge;
      const kept = options?.get();
      const lod = look?.getLod().id;
      this.options = {
        music: Math.round((audio?.getVolume('music') ?? OPTION_DEFAULTS.music / 100) * 100),
        sound: Math.round((audio?.getVolume('sound') ?? OPTION_DEFAULTS.sound / 100) * 100),
        voice: Math.round((audio?.getVolume('voice') ?? OPTION_DEFAULTS.voice / 100) * 100),
        wasd: camera?.getWasd() ?? OPTION_DEFAULTS.wasd,
        detail: lod === 'low' || lod === 'medium' || lod === 'high' ? lod : OPTION_DEFAULTS.detail,
        gamma: kept?.gamma ?? OPTION_DEFAULTS.gamma, scroll: kept?.scroll ?? OPTION_DEFAULTS.scroll,
        retaliation: kept?.retaliation ?? OPTION_DEFAULTS.retaliation, doubleClickGuard: kept?.doubleClickGuard ?? OPTION_DEFAULTS.doubleClickGuard,
        alternateMouse: kept?.alternateMouse ?? OPTION_DEFAULTS.alternateMouse,
        res: kept?.res ?? OPTION_DEFAULTS.res,
        adaptiveQuality: this.host.bridge.quality?.get() ?? OPTION_DEFAULTS.adaptiveQuality, // the .wnd menu has no switch for it: kept as it is
      };
      this.fillOptions(v);
      v.root.dataset.filled = '1';
    }
    // LabelVersion has no role (EA writes "Version:Format2" with the registry version into it, OptionsMenu.cpp:1464-1485): this engine names itself there
    v.windows.find((w) => w.w.name.endsWith(':LabelVersion'))?.set({ text: 'threat_command' });
    // the Mod Units button's tooltip names the mod the next game plays ("Mod: Cheap tanks, 12 changes" / "Vanilla")
    v.windows.find((w) => w.w.name === MOD_UNITS_WINDOW)?.set({ tooltip: this.host.bridge.mods?.label() ?? null });
    // in a game EA disables what it cannot change there: the network choices, Detail and Resolution (OptionsMenu.cpp:1799-1814)
    const inGame = this.state.screen === 'game';
    v.byRole(OPTIONS.detail)?.setEnabled(!inGame);
    v.byRole(OPTIONS.resolution)?.setEnabled(!inGame);
  }

  /**
   * Accept (`saveOptions`, OptionsMenu.cpp:933): everything is applied and kept now. Detail and Resolution only out of a game (EA disables them in one). A changed resolution is applied
   * at once and the player is asked to keep it (`DoResolutionDialog`, MainMenu.cpp:781: OK keeps it, Cancel puts the old one back).
   */
  private acceptOptions(): void {
    const { audio, look, camera, options } = this.host.bridge;
    const o = this.options;
    audio?.setVolume('music', o.music / 100);
    audio?.setVolume('sound', o.sound / 100);
    audio?.setVolume('voice', o.voice / 100);
    camera?.setWasd(o.wasd);
    options?.apply({ scroll: o.scroll, gamma: o.gamma, retaliation: o.retaliation, doubleClickGuard: o.doubleClickGuard, alternateMouse: o.alternateMouse });
    const inGame = this.state.screen === 'game';
    if (!inGame && look !== undefined && look.getLod().id !== o.detail) look.setLod(lodFor(o.detail, this.loader.lod?.presets ?? null));
    const v = this.views.get('optionsmenu');
    if (v !== undefined) delete v.root.dataset.filled;
    const before = options?.get().res ?? '';
    this.act('closeOptions');
    if (!inGame && options !== undefined && o.res !== before) {
      options.setResolution(o.res);
      const label = RESOLUTIONS.find((r) => r.id === o.res)?.label ?? o.res;
      this.message = {
        title: this.art?.text('GUI:Resolution') ?? 'Resolution', text: `${this.art?.text('GUI:Resolution') ?? 'Resolution'}: ${label}`, buttons: ['ok', 'cancel'],
        then: (b) => { if (b === 'cancel') options.setResolution(before); },
      };
      this.render();
    }
  }

  private renderMessage(): void {
    const v = this.views.get('quitmessagebox') as WndLayoutView;
    const art = this.art as WndArt;
    const m = this.message ?? (this.state.overlay === 'confirmExit' ? { title: art.text('GUI:Exit'), text: art.str('GUI:QuitConfirmationMessage', 'Are you sure you want to exit?'), buttons: ['yes', 'no'] as ('ok' | 'yes' | 'no' | 'cancel')[] } : null);
    if (m === null) return;
    v.byRole(MSG.title)?.set({ text: m.title });
    v.byRole(MSG.text)?.set({ text: m.text });
    // EA moves the shown buttons to the message box's button slots (gogoMessageBox, messageBox.ts)
    const own = { ok: v.byRole(MSG.ok), yes: v.byRole(MSG.yes), no: v.byRole(MSG.no), cancel: v.byRole(MSG.cancel) };
    if (own.ok !== null && own.yes !== null && own.no !== null && own.cancel !== null) {
      const placed = messageButtonRects(m.buttons, { ok: own.ok.w.rect, yes: own.yes.w.rect, no: own.no.w.rect, cancel: own.cancel.w.rect });
      for (const b of ['ok', 'yes', 'no', 'cancel'] as const) { const w = own[b]; if (w !== null) v.moveWindow(w, placed[b] ?? null); }
    }
    v.byRole(MSG.ok)?.setHidden(!m.buttons.includes('ok'));
    v.byRole(MSG.yes)?.setHidden(!m.buttons.includes('yes'));
    v.byRole(MSG.no)?.setHidden(!m.buttons.includes('no'));
    v.byRole(MSG.cancel)?.setHidden(!m.buttons.includes('cancel'));
  }

  private renderLoad(): void {
    const v = this.views.get('multiplayerloadscreen') as WndLayoutView;
    const art = this.art as WndArt;
    const m = this.model ?? this.lastUi?.setup ?? null;
    if (m === null) return;
    const ui = this.lastUi;
    const human = m.slots.find((s) => s.mode === 'human');
    const faction = human !== undefined && human.side !== 'random' ? sideInfo(human.side).faction : ui !== null ? localFaction(ui) : null;
    const sa = sideArtOf(faction);
    v.byRole(LOAD.generalPortrait)?.set({ image: sa.portrait });
    v.byRole(LOAD.generalName)?.set({ text: sa.generalName !== null ? art.str(sa.generalName, art.text(sa.displayName)) : art.text(sa.displayName) });
    v.byRole(LOAD.generalFeatures)?.set({ text: '' });
    const open = m.slots.filter((s) => s.mode !== 'closed');
    const order = [...open.filter((s) => s.mode === 'human'), ...open.filter((s) => s.mode !== 'human')];
    for (let i = 0; i < 8; i++) {
      const s = order[i];
      const name = v.byRole(indexed(LOAD.playerName, i));
      const side = v.byRole(indexed(LOAD.side, i));
      const team = v.byRole(indexed(LOAD.team, i));
      const bar = v.byRole(indexed(LOAD.progress, i));
      for (const w of [name, side, team]) w?.setHidden(s === undefined);
      bar?.setHidden(s === undefined || s.mode !== 'human');
      if (s === undefined) continue;
      const color = hexRgba(PLAYER_COLORS[s.color]?.hex ?? '#ffffff');
      const label = s.mode === 'human' ? art.str('GUI:Player', 'Player') : art.str(AI_ROW_MODES.find((x) => x.mode === s.mode)?.key ?? 'GUI:EasyAI', AI_ROW_MODES.find((x) => x.mode === s.mode)?.text ?? 'Army');
      name?.set({ text: label, textColor: color });
      side?.set({ text: s.side === 'random' ? art.str('GUI:Random', 'Random') : art.str(`INI:${localName(sideInfo(s.side).faction)}`, sideLabel(s.side)), textColor: color });
      team?.set({ text: '-', textColor: color });
      bar?.set({ progress: this.loadPercent, image: `LoadingBar_ProgressCenter${s.color}` });
    }
    this.drawPreview(v, LOAD.preview, LOAD.startPosition, m.mapId, true);
  }

  private renderScore(): void {
    const v = this.views.get('scorescreen') as WndLayoutView;
    const e = this.end;
    const ui = this.lastUi;
    if (e === null) return;
    const art = this.art as WndArt;
    const faction = ui !== null ? localFaction(ui) : null;
    v.byRole(SCORE.root)?.set({ image: sideArtOf(faction).score });
    const m = ui?.setup ?? this.model;
    const open = m?.slots.filter((s) => s.mode !== 'closed') ?? [];
    const order = [...open.filter((s) => s.mode === 'human'), ...open.filter((s) => s.mode !== 'human')];
    const rows = scoreRows(e.rows, open.length);
    for (let i = 0; i < 8; i++) {
      const row = rows[i];
      const roles = [SCORE.rowPlayer, SCORE.rowUnitsBuilt, SCORE.rowUnitsLost, SCORE.rowUnitsKilled, SCORE.rowBuildingsBuilt, SCORE.rowBuildingsLost, SCORE.rowBuildingsKilled, SCORE.rowResources, SCORE.rowWinner, SCORE.rowObserver];
      for (const r of roles) v.byRole(indexed(r, i))?.setHidden(row === undefined || r === SCORE.rowObserver);
      if (row === undefined) continue;
      const color = ui !== null ? hexRgba(playerColor(ui, row.player)) : hexRgba(row.color);
      const st = row.stats;
      const set = (role: string, text: string): void => v.byRole(indexed(role, i))?.set({ text, textColor: color });
      set(SCORE.rowPlayer, `${row.name}${row.winner ? ' *' : ''}`);
      set(SCORE.rowUnitsBuilt, String(st.unitsBuilt)); set(SCORE.rowUnitsLost, String(st.unitsLost)); set(SCORE.rowUnitsKilled, String(st.unitsKilled));
      set(SCORE.rowBuildingsBuilt, String(st.structuresBuilt)); set(SCORE.rowBuildingsLost, String(st.structuresLost)); set(SCORE.rowBuildingsKilled, String(st.structuresKilled));
      set(SCORE.rowResources, formatMoney(st.moneyEarned));
      const slot = order[row.player - 1];
      const icon = slot === undefined || slot.side === 'random' ? null : sideArtOf(sideInfo(slot.side).faction).sideIcon;
      v.byRole(indexed(SCORE.rowWinner, i))?.set({ image: icon !== null && art.has(icon) ? icon : null });
    }
    v.byRole(SCORE.ok)?.set({});
    v.root.title = `${e.outcome === 'victory' ? 'Victory' : 'Defeat'}, ${gameClock(e.tick)}`;
  }

  /** QA: the screens and what is up. */
  report(): { screen: string; overlay: string | null; drawing: boolean; views: string[]; model: SetupModel | null; endKind: string | null } {
    return { screen: this.state.screen, overlay: this.state.overlay, drawing: this.drawing, views: [...this.views].filter(([, v]) => v.shown).map(([id]) => id), model: this.model, endKind: this.endKind };
  }

  viewOf(id: LayoutId): WndLayoutView | null { return this.views.get(id) ?? null; }
  /** The game is over (victory or defeat is up): the quit menu stays shut, as EA's does while the game ends. */
  private get ending(): boolean { return this.end !== null || (this.lastUi?.outcome ?? null) !== null; }

  /** `ToggleQuitMenu` opening (QuitMenu.cpp:357-449): the menu over the game, the promotion panel shut, and a skirmish paused. */
  openQuitMenu(): void {
    if (this.state.screen !== 'game' || this.state.overlay !== null || this.ending) return;
    this.onOpenQuit?.();
    this.act('quitMenu');
    this.host.bridge.actions.hud.pause(true);
  }

  // ---- save and load (PopupSaveLoad.cpp, SaveLoad.wnd) ----

  /** The layout of the save/load window here (the in-game popup or the main menu's screen) when the skin has it with its roles; null: the plain dialog stands in. */
  private saveLoadLayout(inGame: boolean): LayoutId | null {
    const id: LayoutId = inGame ? 'popupsaveload' : 'saveload';
    const l = this.loader.layout(id);
    return l !== null && l.windows.some((w) => w.role === SAVELOAD.list) ? id : null;
  }

  /** The quit menu's Save/Load and the main menu's Load Game. */
  openSaveLoad(): void {
    const port = this.host.bridge.saves;
    if (port === undefined) return;
    const inGame = this.state.screen === 'game';
    if (this.saveLoadLayout(inGame) === null) {
      openPlainSaves(port, inGame ? 'save' : 'load', () => { if (!this.loadingSave) this.render(); });
      return;
    }
    this.saveLoad = { entries: [], selected: 0, sub: null, status: '' };
    this.act('saveLoad');
    void this.refreshSaves();
  }

  private closeSaveLoad(): void {
    this.dropDescInput();
    this.saveLoad.sub = null;
    this.act('closeSaveLoad');
  }

  private async refreshSaves(): Promise<void> {
    const port = this.host.bridge.saves;
    try { this.saveLoad.entries = port === undefined ? [] : await port.list(); } catch { this.saveLoad.entries = []; }
    this.render();
  }

  /** The in-game window's first row is a new save (EA's empty slot); the main menu's lists saves only. */
  private get newRow(): boolean { return this.state.screen === 'game' && (this.host.bridge.saves?.canSave() ?? false); }
  private chosenSave(): Awaited<ReturnType<WndSavesPort['list']>>[number] | null {
    const i = this.saveLoad.selected - (this.newRow ? 1 : 0);
    return this.saveLoad.entries[i] ?? null;
  }

  /** Save (a new save asks for its description, an existing one asks to overwrite), Load and Delete ask first (PopupSaveLoad.cpp GBM_SELECTED). */
  private saveLoadAction(a: 'save' | 'load' | 'delete'): void {
    const chosen = this.chosenSave();
    if (a === 'save') { if (!this.newRow) return; this.saveLoad.sub = chosen === null ? 'desc' : 'overwrite'; }
    else if (chosen === null) return;
    else this.saveLoad.sub = a === 'load' ? 'loadConfirm' : 'deleteConfirm';
    this.render();
  }

  private async writeSave(overwrite: boolean): Promise<void> {
    const port = this.host.bridge.saves;
    const chosen = this.chosenSave();
    if (port === undefined) return;
    const title = overwrite ? chosen?.title ?? port.suggestTitle() : (this.descInput?.value.trim() || port.suggestTitle());
    this.saveLoad.sub = null;
    this.dropDescInput();
    try { await port.save(title, overwrite ? chosen?.id : undefined); this.saveLoad.status = ''; this.saveLoad.selected = this.newRow ? 1 : 0; } catch (e) { this.saveLoad.status = e instanceof Error ? e.message : String(e); }
    await this.refreshSaves();
  }

  private async deleteChosen(): Promise<void> {
    const chosen = this.chosenSave();
    this.saveLoad.sub = null;
    if (chosen !== null) await this.host.bridge.saves?.remove(chosen.id);
    this.saveLoad.selected = 0;
    await this.refreshSaves();
  }

  /** Load: the load screen comes up, the game behind goes, and the saved game starts and replays; a refusal goes back to the main menu with the reason on screen. */
  private async loadChosen(): Promise<void> {
    const port = this.host.bridge.saves;
    const chosen = this.chosenSave();
    if (port === undefined || chosen === null) return;
    this.dropDescInput();
    this.loadingSave = true;
    this.loadPercent = 0;
    this.act('loadSave');
    let ok = false;
    try { ok = await port.load(chosen.id); } finally { this.loadingSave = false; }
    this.act(ok ? 'loaded' : 'showMainMenu');
  }

  private renderSaveLoad(id: LayoutId): void {
    const v = this.views.get(id) as WndLayoutView;
    const st = this.saveLoad;
    const port = this.host.bridge.saves;
    const art = this.art as WndArt;
    const list = v.byRole(SAVELOAD.list);
    const cols = list?.w.data?.kind === 'list' ? list.w.data.columns : 1;
    const row = (title: string, rest: string): string[] => (cols > 1 ? [title, rest] : [rest === '' ? title : `${title} - ${rest}`]);
    const items = [
      ...(this.newRow ? [{ cells: row(art.str('GUI:NewSaveGame', '(New save)'), ''), data: null }] : []),
      ...st.entries.map((e) => { const at = new Date(e.savedAt); return { cells: row(e.title, `${saveClock(e.tick)}  ${at.toLocaleDateString()} ${at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`), data: e.id }; }),
    ];
    st.selected = Math.max(0, Math.min(st.selected, items.length - 1));
    list?.set({ items, selected: items.length === 0 ? -1 : st.selected });
    const chosen = this.chosenSave();
    v.byRole(SAVELOAD.save)?.setEnabled(this.newRow);
    v.byRole(SAVELOAD.load)?.setEnabled(chosen !== null);
    v.byRole(SAVELOAD.remove)?.setEnabled(chosen !== null);
    for (const [role, sub] of [[SAVELOAD.loadConfirm, 'loadConfirm'], [SAVELOAD.overwrite, 'overwrite'], [SAVELOAD.desc, 'desc'], [SAVELOAD.deleteConfirm, 'deleteConfirm']] as const) v.byRole(role)?.setHidden(st.sub !== sub);
    if (st.sub === 'desc' && port !== undefined) this.placeDescInput(v, port.suggestTitle()); else this.dropDescInput();
    v.root.dataset.status = st.status;
  }

  /** EA's description box is an entry gadget the renderer draws but does not edit: a real input sits over it while the description window is up. */
  private placeDescInput(v: WndLayoutView, initial: string): void {
    const w = v.byRole(SAVELOAD.descEntry);
    if (w === null) return;
    if (this.descInput === null) {
      const input = document.createElement('input');
      input.type = 'text';
      input.maxLength = 64;
      input.className = 'wnd-save-desc';
      input.dataset.act = 'wnd-save-desc';
      input.value = initial;
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); void this.writeSave(false); }
        else if (e.key === 'Escape') { e.preventDefault(); this.saveLoad.sub = null; this.render(); }
        e.stopPropagation();
      });
      document.body.append(input);
      this.descInput = input;
      setTimeout(() => { input.focus(); input.select(); }, 0);
    }
    const r = w.el.getBoundingClientRect();
    Object.assign(this.descInput.style, {
      position: 'fixed', left: `${r.left + 4}px`, top: `${r.top}px`, width: `${Math.max(40, r.width - 8)}px`, height: `${r.height}px`, zIndex: '70',
      background: 'transparent', border: '0', outline: 'none', color: '#f2f2f2', font: `${Math.max(11, Math.round(r.height * 0.6))}px Arial, sans-serif`, padding: '0',
    });
  }

  private dropDescInput(): void { this.descInput?.remove(); this.descInput = null; }

  /** `ToggleQuitMenu` closing (:325-356): the menu and any confirmation box go, the game resumes. */
  closeQuitMenu(): void {
    if (this.state.screen !== 'game' || this.state.overlay !== 'quit') return;
    this.message = null;
    this.act('returnToGame');
    this.host.bridge.actions.hud.pause(false);
  }

  /** The bar's Options button: `ToggleQuitMenu` (ControlBarCallback.cpp:438-441). */
  toggleQuitMenu(): void { if (this.state.overlay === 'quit') this.closeQuitMenu(); else this.openQuitMenu(); }

  /** Escape in a game (barLook.ts `escapeAction`); returns what it did, so the game's own handler can cancel an armed mode when this does nothing. */
  escape(modeActive: boolean): EscapeAction {
    const a = escapeAction({ inGame: this.state.screen === 'game', ending: this.ending, overlay: this.state.overlay, modeActive });
    if (a === 'openQuit') this.openQuitMenu();
    else if (a === 'closeQuit') this.closeQuitMenu();
    else if (a === 'closeOptions') {
      // the options menu's own Back (QuitMenu.cpp:304-312 sends it GBM_SELECTED)
      const back = this.views.get('optionsmenu')?.byRole(OPTIONS.back) ?? null;
      if (back?.onClick !== null && back?.onClick !== undefined) back.onClick('left'); else this.act('closeOptions');
    } else if (a === 'closeSaveLoad') this.closeSaveLoad();
    return a;
  }

  /** A yes / no box over the quit menu (`QuitMessageBoxYesNo`); yes runs `then`. */
  private confirm(titleKey: string, title: string, textKey: string, text: string, then: () => void): void {
    const art = this.art;
    this.message = { title: art?.str(titleKey, title) ?? title, text: art?.str(textKey, text) ?? text, buttons: ['yes', 'no'], then: (b) => { if (b === 'yes') then(); } };
    this.render();
  }

  /** Called as the quit menu opens (the bar shuts its promotion panel, `hidePurchaseScience`). */
  onOpenQuit: (() => void) | null = null;
  get layoutsOf(): Map<LayoutId, UiLayoutV0> { return new Map([...this.views].map(([id, v]) => [id, v.layout])); }

  dispose(): void { for (const v of this.views.values()) v.dispose(); this.root.remove(); }
}

/** The preview fitted into the window, centred, aspect kept (`findDrawPositions`). */
function fitPreview(img: MinimapImage, w: number, h: number): { x: number; y: number; w: number; h: number } {
  const s = Math.min(w / img.width, h / img.height);
  const dw = img.width * s;
  const dh = img.height * s;
  return { x: (w - dw) / 2, y: (h - dh) / 2, w: dw, h: dh };
}
