// The 2050 options screen (WP-4F): Sound, Picture and Controls, the options the Zero Hour path's menu has, through the same ports (optionsPorts.ts). Edits are held until Accept,
// as in EA's menu; Defaults puts the controls back without applying them; Cancel and Escape drop the edits. In a game, Detail and Resolution are greyed (EA disables them there).
// Controls → Keys opens the keys screen (keys.ts, K6), which has its own Accept; its layout (WASD or the arrow keys) replaced the "WASD camera" switch.
// Your data also resets the settings or deletes the downloaded files (each asks twice; saves and replays stay); Help copies or saves the log (support.ts).
// Colours (K7): the player colours drawn (standard or colour-blind safe) and relation colours; held until Accept like the rest, and only what is drawn changes.
import { optionDefaultsOf, SCROLL_MAX, SCROLL_MIN } from '@threat-command/client/ui/optionsModel';
import type { OptionValues } from '@threat-command/client/ui/optionsModel';
import { draftFrom, keysSummary } from '@threat-command/client/input/keyEdit';
import { COLOR_DEFAULTS, RELATION_COLORS, RELATION_NAMES, playerPalette } from '@threat-command/client/ui/colorVision';
import type { ColorOptions, PaletteId } from '@threat-command/client/ui/colorVision';
import { modsLine } from '../../../modsStatus';
import { button, h, segmented, showMenu, slider, toggle } from '../dom';
import { RESOLUTIONS, applyOptions, readOptions } from '../optionsPorts';
import type { Tips } from '../tips';
import type { OptionPorts } from '../optionsPorts';
import { setTip } from '../../tooltip';
import { SETTINGS_EXPORT_FILE, applySettingsExport, buildSettingsExport, parseSettingsExport } from '../../../settingsExport';
import { browserSupport } from '../support';
import type { SupportPort } from '../support';
import { KeysScreen } from './keys';

/** The screen belongs to the 2050 game: its Defaults are that game's (right click orders). */
const GAME = '2050';

const DETAIL_CHOICES: readonly { value: 'low' | 'medium' | 'high'; label: string; title: string }[] = [
  { value: 'low', label: 'Low', title: 'The fastest picture: fewer shadows, effects and details' },
  { value: 'medium', label: 'Medium', title: 'A balance of picture and speed' },
  { value: 'high', label: 'High', title: 'The most detailed picture, for a fast graphics card' },
];
/** The two resets: what each removes and keeps, shown before the second click does it. */
const RESETS = {
  settings: { label: 'Reset settings', again: 'Reset them?', tip: 'Put every option back to its default (asks once more)',
    words: 'Removes your options, keys, volumes, interface size and remembered setup. Keeps saves, replays, maps, mods, campaign progress, medals and downloaded files. The page reloads. Click again to do it.' },
  downloads: { label: 'Delete downloads', again: 'Delete them?', tip: 'Delete the game files this browser downloaded (asks once more)',
    words: 'Removes the downloaded game art and sounds. Nothing downloads again until you start a game or ask for it on the main menu. Keeps saves, replays, maps, mods, settings and progress. The page reloads. Click again to do it.' },
} as const;
type ResetKind = keyof typeof RESETS;
const IMPORT_TIP = 'Restore settings and progress from a file made by Export settings';
const IMPORT_IN_GAME_TIP = 'Import settings from the main menu, not during a game';
const RESET_IN_GAME_TIP = 'Reset from the main menu, not during a game';
const RES_TIP = 'The size the game is drawn at: the window\'s own size, or a fixed resolution';
const IN_GAME_TIP = 'Detail and resolution change from the main menu, not during a game';

/** The interface sizes offered (the shell keeps the same list as `UI_SCALES`). */
export const UI_SIZES: readonly number[] = [0.9, 1, 1.15, 1.3];

export class OptionsScreen {
  readonly el: HTMLElement;
  private values: OptionValues = optionDefaultsOf(GAME);
  private inGame = false;
  private onDone: () => void = () => {};
  /** A settings file was imported: storage holds its values and this page still the old ones, so nothing is written again and closing reloads. */
  private restored = false;
  private readonly set: Partial<Record<keyof OptionValues, (v: never) => void>> = {};
  private readonly resBtn: HTMLButtonElement;
  private readonly detailEl: HTMLElement;
  private readonly note = h('p', { class: 'sh-options__note' });
  private readonly modsStatus = h('p', { class: 'sh-options__mods-status', id: 'sh-options-mods-status', 'aria-live': 'polite' });

  private uiScaleValue = 1;
  private readonly uiScaleSeg: { el: HTMLElement; set(v: string): void };

  /** `uiScale`: the shell's interface size (kept by the shell, applied on Accept like the rest). */
  /** The first-time tips switch (held until Accept, like the rest) and "Reset tips" (at once). */
  private tipsOn = true;
  private readonly tipsSwitch: { el: HTMLElement; set(v: boolean): void };
  /** "Your data": the note under Export/Import settings, and the Reload button an import shows (the game reads its settings when the page starts). */
  private readonly dataNote = h('p', { class: 'ed-hint sh-options__data-note', id: 'sh-options-data-note', 'aria-live': 'polite' });
  private reloadBtn: HTMLButtonElement | null = null;
  private readonly tipsNote = h('p', { class: 'ed-hint sh-options__tips-note', id: 'sh-options-tips-note', 'aria-live': 'polite' });
  private readonly resetBtns: Record<ResetKind, HTMLButtonElement>;
  private armed: ResetKind | null = null;
  private readonly logNote = h('p', { class: 'ed-hint', id: 'sh-options-log-note', 'aria-live': 'polite' });
  /** Controls → Keys: the screen (the shell puts its element on the page) and the row's button, which names the layout and how many actions the player changed. */
  readonly keys: KeysScreen;
  private readonly keysBtn: HTMLButtonElement;
  /** Colours (K7): held until Accept. The strip shows the eight colours of the palette picked, before it is applied. */
  private colors: ColorOptions = COLOR_DEFAULTS;
  private readonly paletteSeg: { el: HTMLElement; set(v: PaletteId): void };
  private readonly paletteStrip = h('div', { class: 'sh-palette', role: 'img' });
  private readonly relationsSwitch: { el: HTMLElement; set(v: boolean): void };

  constructor(private readonly ports: OptionPorts, private readonly uiScale: { get(): number; set(v: number): void }, private readonly tips: Pick<Tips, 'enabled' | 'setEnabled' | 'reset' | 'shownCount'> | null = null, private readonly support: SupportPort = browserSupport) {
    const put = <K extends keyof OptionValues>(k: K, v: OptionValues[K]): void => { this.values = { ...this.values, [k]: v }; };
    const vol = (k: 'music' | 'sound' | 'voice', label: string): HTMLElement => {
      const s = slider({ key: k, label, min: 0, max: 100, step: 1, value: this.values[k], unit: '%', onInput: (v) => put(k, Math.round(v)) });
      this.set[k] = s.set as (v: never) => void;
      return s.el;
    };
    const gamma = slider({ key: 'gamma', label: 'Brightness', min: 0, max: 100, step: 1, value: this.values.gamma, onInput: (v) => put('gamma', Math.round(v)), hint: '50 leaves the picture as it is.' });
    this.set.gamma = gamma.set as (v: never) => void;
    const scroll = slider({ key: 'scroll', label: 'Scroll speed', min: SCROLL_MIN, max: SCROLL_MAX, step: 1, value: this.values.scroll, onInput: (v) => put('scroll', Math.round(v)) });
    this.set.scroll = scroll.set as (v: never) => void;
    const detail = segmented({ name: 'detail', label: 'Detail', value: this.values.detail, options: DETAIL_CHOICES, onChange: (v) => { put('detail', v); detail.set(v); } });
    this.set.detail = detail.set as (v: never) => void;
    this.detailEl = detail.el;
    this.resBtn = button({ label: 'Window size', act: 'resolution', iconEnd: true, icon: 'chevronDown', title: RES_TIP, attrs: { 'aria-haspopup': 'menu' }, onClick: () => {
      showMenu(this.resBtn, RESOLUTIONS.map((r) => ({ label: r.label, act: `res-${r.id || 'window'}`, title: r.id === '' ? 'Draw the game at the size of the window' : `Draw the game at ${r.label}`, checked: this.values.res === r.id, onSelect: () => { put('res', r.id); this.paintRes(); } })), { label: 'Resolution' });
    } });
    this.uiScaleSeg = segmented({ name: 'uiscale', label: 'Interface size', value: '1', options: UI_SIZES.map((v) => ({ value: String(v), label: `${Math.round(v * 100)}%`, title: `The menus and the command bar at ${Math.round(v * 100)}% of their size${v === 1 ? ' (fits a 1080p screen)' : ''}` })),
      onChange: (v) => { this.uiScaleValue = Number(v); this.uiScaleSeg.set(v); } });
    this.keys = new KeysScreen({
      read: () => ({ wasd: this.ports.camera?.getWasd() ?? true, overrides: this.ports.keys?.overrides() ?? {} }),
      write: (wasd, overrides) => { this.ports.keys?.setOverrides(overrides); this.ports.camera?.setWasd(wasd); },
    });
    this.keysBtn = button({ label: 'WASD', act: 'options-keys', icon: 'chevronRight', iconEnd: true, title: 'Every key of the game: the layout, and your own changes', attrs: { 'aria-haspopup': 'dialog' }, onClick: () => this.openKeys() });
    const sw = (k: 'alternateMouse' | 'retaliation' | 'doubleClickGuard' | 'adaptiveQuality', label: string, hint: string): HTMLElement => {
      const t = toggle({ key: k, label, on: this.values[k], hint, onChange: (v) => { put(k, v); t.set(v); } });
      this.set[k] = t.set as (v: never) => void;
      return t.el;
    };
    this.tipsSwitch = toggle({ key: 'tips', label: 'Tips', on: true, hint: 'A card the first time something new happens, with a link to its page in the Field Manual.', onChange: (v) => { this.tipsOn = v; this.tipsSwitch.set(v); } });
    const resetTips = button({ label: 'Reset tips', kind: 'ghost', act: 'options-reset-tips', title: 'Show every tip again the next time it comes up', onClick: () => { this.tips?.reset(); this.paintTips('Every tip will show again.'); } });
    this.paletteSeg = segmented<PaletteId>({ name: 'palette', label: 'Player colours', value: 'standard', options: [
      { value: 'standard', label: 'Standard', title: 'The eight player colours as they are' },
      { value: 'safe', label: 'Colour-blind safe', title: 'Shades of the eight colours that stay apart with red-green or blue-yellow colour blindness' }],
      onChange: (v) => { this.colors = { ...this.colors, palette: v }; this.paintColors(); } });
    this.relationsSwitch = toggle({ key: 'relations', label: 'Relation colours', on: false, hint: 'The minimap, the selection rings and the health bars show sides instead of players:',
      title: 'The minimap, the selection rings and the health bars show you, your allies and your enemies in three colours instead of each player\'s own',
      onChange: (v) => { this.colors = { ...this.colors, relations: v }; this.paintColors(); } });
    this.relationsSwitch.el.append(h('ul', { class: 'sh-relkey', 'aria-label': 'Relation colours' },
      ...(['own', 'ally', 'enemy'] as const).map((r) => h('li', { 'data-rel': r }, h('i', { class: 'sh-relkey__sw', style: `background:${RELATION_COLORS[r]}` }), h('span', { text: RELATION_NAMES[r] })))));
    const group = (title: string, ...kids: (Node | null)[]): HTMLElement => h('section', { class: 'sh-options__group' }, h('h2', { class: 'sh-section-title', text: title }), ...kids);
    // MOD-D3 (docs/plans/mod-app.md 5.2): the mod app of this game, opened at once in its named tab (not held until Accept)
    const modUnits = button({ label: 'Mod Units', icon: 'external', act: 'options-mods', title: 'Open the mod app for this game in its own tab', onClick: () => this.ports.mods?.open() });
    // the keys have their own screen and Reset: Defaults leaves the layout as it is
    const defaults = button({ label: 'Defaults', kind: 'ghost', act: 'options-defaults', title: 'Set every option here back to its default (your keys and resolution stay). Nothing changes until Accept.', onClick: () => {
      this.fill({ ...optionDefaultsOf(GAME), res: this.values.res, wasd: this.values.wasd }); this.uiScaleValue = 1; this.uiScaleSeg.set('1'); this.colors = COLOR_DEFAULTS; this.paintColors();
    } });
    const exportBtn = button({ label: 'Export settings',act: 'options-export', title: 'Save your settings and progress (options, keys, volumes, challenge medals) to a file you can keep', onClick: () => this.exportSettings() });
    const importBtn = button({ label: 'Import settings', act: 'options-import', title: IMPORT_TIP, onClick: () => this.pickSettingsFile() });
    this.reloadBtn = button({ label: 'Reload', act: 'options-reload', title: 'Reload the page so the restored settings take effect', onClick: () => this.support.reload() });
    this.reloadBtn.hidden = true;
    const resetBtn = (kind: ResetKind): HTMLButtonElement => button({ label: RESETS[kind].label, kind: 'danger', act: `options-reset-${kind}`, title: RESETS[kind].tip, onClick: () => void this.doReset(kind) });
    this.resetBtns = { settings: resetBtn('settings'), downloads: resetBtn('downloads') };
    const copyLog = button({ label: 'Copy log', act: 'options-copy-log', title: 'Copy the errors and warnings since the page started, to paste into a bug report', onClick: () => void this.copyLog() });
    const saveLog = button({ label: 'Save log', act: 'options-save-log', title: 'Save the same log to a text file', onClick: () => this.saveLog() });
    const cancel = button({ label: 'Cancel', act: 'options-cancel', title: 'Close and keep the options as they were', key: 'Esc', onClick: () => this.close() });
    const accept = button({ label: 'Accept', kind: 'primary', act: 'options-accept', title: 'Use these options and close', onClick: () => this.accept() });
    this.el = h('section', { class: 'sh-sheet sh-options', id: 'sh-options', hidden: true, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'sh-options-title' },
      h('div', { class: 'sh-sheet__panel' },
        h('header', { class: 'sh-sheet__head' }, h('div', { class: 'sh-kicker', text: 'Settings' }), h('h1', { class: 'sh-title', id: 'sh-options-title', text: 'Options' })),
        h('div', { class: 'sh-options__cols' },
          group('Sound', vol('music', 'Music'), vol('sound', 'Effects'), vol('voice', 'Voices')),
          group('Picture', h('div', { class: 'ed-field' }, h('div', { class: 'ed-field__label', text: 'Detail' }), this.detailEl),
            h('div', { class: 'ed-field' }, h('div', { class: 'ed-field__label', text: 'Resolution' }), this.resBtn), gamma.el,
            h('div', { class: 'ed-field' }, h('div', { class: 'ed-field__label', text: 'Interface size' }), this.uiScaleSeg.el, h('p', { class: 'ed-hint', text: 'The menus and the command bar. 100% fits a 1080p screen.' })),
            sw('adaptiveQuality', 'Adaptive quality', 'While frames run slow the picture is drawn at a lower scale, then without shadows, then with fewer particles; it comes back when they do not.'), this.note),
          ...(this.ports.colors === undefined ? [] : [group('Colours',
            h('div', { class: 'ed-field' }, h('div', { class: 'ed-field__label', text: 'Player colours' }), this.paletteSeg.el, this.paletteStrip,
              h('p', { class: 'ed-hint', text: 'Colour-blind safe keeps the eight colours apart with red-green or blue-yellow colour blindness. Every player keeps their colour; only its shade changes.' })),
            this.relationsSwitch.el)]),
          group('Controls', scroll.el,
            h('div', { class: 'ed-field' }, h('div', { class: 'ed-field__label', text: 'Keys' }), this.keysBtn, h('p', { class: 'ed-hint', text: 'The layout (WASD or the arrow keys) and every key of the game.' })),
            sw('alternateMouse', 'Right click orders', 'On (the 2050 default): a left click selects, a right click orders. Off: a left click orders, a right click deselects.'),
            sw('doubleClickGuard', 'Double-click guard', 'A double click of the order button on the ground guards it.'),
            sw('retaliation', 'Retaliation', 'Idle units fight back when a neighbour is attacked.')),
          ...(this.tips === null ? [] : [group('Tips', this.tipsSwitch.el, h('div', { class: 'sh-options__mods-row' }, resetTips, this.tipsNote))]),
          group('Your data', h('div', { class: 'sh-options__mods-row' }, exportBtn, importBtn, this.reloadBtn, this.resetBtns.settings, this.resetBtns.downloads, this.dataNote)),
          group('Help', h('div', { class: 'sh-options__mods-row' }, copyLog, saveLog, this.logNote)),
          group('Mods', this.modsStatus, h('div', { class: 'sh-options__mods-row' }, modUnits, h('p', { class: 'ed-hint', text: 'Change units and costs for this game, or restore any unit, or the whole game, to default.' })))),
        h('footer', { class: 'sh-sheet__foot' }, defaults, h('span', { class: 'sh-grow' }), cancel, accept)));
    this.paintMods();
    ports.mods?.onChange?.(() => this.paintMods());
    this.el.addEventListener('keydown', (e) => { if (e.key === 'Escape' && document.querySelector('.ed-menu') === null) { e.preventDefault(); e.stopPropagation(); this.close(); } });
  }

  /** The Mods row's status line: the state of the game's mod as the App keeps it. */
  private paintMods(): void {
    const s = this.ports.mods?.status();
    this.modsStatus.textContent = s === undefined ? '' : modsLine(s);
  }

  private paintTips(said: string): void {
    const n = this.tips?.shownCount ?? 0;
    this.tipsNote.textContent = said !== '' ? said : n === 0 ? 'No tip has shown yet.' : `${n} of the tips have shown.`;
  }

  /** Colours: the switches as held, and the eight colours of the palette picked. */
  private paintColors(): void {
    this.paletteSeg.set(this.colors.palette);
    this.relationsSwitch.set(this.colors.relations);
    const colors = playerPalette(this.colors.palette);
    this.paletteStrip.setAttribute('aria-label', `${this.colors.palette === 'safe' ? 'Colour-blind safe' : 'Standard'} colours: ${colors.map((c) => c.name).join(', ')}`);
    this.paletteStrip.replaceChildren(...colors.map((c) => h('i', { class: 'sh-palette__sw', title: c.name, style: `background:${c.hex}` })));
  }

  /** The Keys row: the layout in force and how many actions the player moved. */
  private paintKeys(): void {
    const draft = draftFrom(GAME, this.values.wasd, this.ports.keys?.overrides() ?? {}, import.meta.env.DEV);
    (this.keysBtn.querySelector('.ed-btn__label') as HTMLElement).textContent = keysSummary(GAME, draft, import.meta.env.DEV);
  }

  /** Opens the keys screen over this one; its Accept applies at once (the layout too, so this screen's held value follows it). */
  private openKeys(): void {
    this.keys.open((accepted) => {
      if (accepted) this.values = { ...this.values, wasd: this.ports.camera?.getWasd() ?? this.values.wasd };
      this.paintKeys();
      this.keysBtn.focus({ preventScroll: true });
    });
  }

  private paintRes(): void {
    const label = RESOLUTIONS.find((r) => r.id === this.values.res)?.label ?? this.values.res;
    (this.resBtn.querySelector('.ed-btn__label') as HTMLElement).textContent = label;
  }

  private fill(v: OptionValues): void {
    this.values = { ...v };
    for (const [k, set] of Object.entries(this.set)) (set as (x: unknown) => void)(v[k as keyof OptionValues]);
    this.paintRes();
  }

  /** Opens on what is in force. `inGame`: Detail and Resolution are greyed. `onDone` runs when it closes (Accept or Cancel). */
  open(inGame: boolean, onDone: () => void): void {
    this.inGame = inGame;
    this.onDone = onDone;
    this.fill(readOptions(this.ports));
    this.colors = this.ports.colors?.get() ?? COLOR_DEFAULTS;
    this.paintColors();
    this.paintKeys();
    this.paintMods();
    this.tipsOn = this.tips?.enabled() ?? true;
    this.tipsSwitch.set(this.tipsOn);
    this.paintTips('');
    this.dataNote.textContent = '';
    this.logNote.textContent = '';
    this.disarm();
    for (const [kind, b] of Object.entries(this.resetBtns)) { b.disabled = inGame; setTip(b, inGame ? RESET_IN_GAME_TIP : RESETS[kind as ResetKind].tip); }
    if (this.reloadBtn !== null) this.reloadBtn.hidden = !this.restored;
    this.uiScaleValue = this.uiScale.get();
    this.uiScaleSeg.set(String(this.uiScaleValue));
    this.detailEl.querySelectorAll('button').forEach((b, i) => { b.disabled = inGame; setTip(b, inGame ? IN_GAME_TIP : DETAIL_CHOICES[i]?.title ?? ''); });
    this.resBtn.disabled = inGame;
    setTip(this.resBtn, inGame ? IN_GAME_TIP : RES_TIP);
    this.note.textContent = inGame ? 'Detail and resolution change from the main menu.' : '';
    const importBtn = this.el.querySelector('[data-act="options-import"]') as HTMLButtonElement | null;
    if (importBtn !== null) { importBtn.disabled = inGame; setTip(importBtn, inGame ? IMPORT_IN_GAME_TIP : IMPORT_TIP); }
    this.el.hidden = false;
    (this.el.querySelector('[data-opt="music"]') as HTMLElement | null)?.focus({ preventScroll: true });
  }

  get isOpen(): boolean { return !this.el.hidden; }
  /** The values as the screen holds them (QA and tests). */
  get current(): OptionValues { return { ...this.values }; }
  /** The colour options as the screen holds them (QA and tests). */
  get currentColors(): ColorOptions { return { ...this.colors }; }

  /** Downloads the settings file (storage blocked: says so). */
  private exportSettings(): void {
    let storage: Storage;
    try { storage = localStorage; } catch { this.dataNote.textContent = 'This browser keeps no settings to export.'; return; }
    const build = typeof __GEN_BUILD__ === 'undefined' ? null : __GEN_BUILD__.id;
    const doc = buildSettingsExport(storage, build);
    const url = URL.createObjectURL(new Blob([`${JSON.stringify(doc, null, 2)}\n`], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = SETTINGS_EXPORT_FILE;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    this.dataNote.textContent = `Saved ${Object.keys(doc.values).length} settings to ${SETTINGS_EXPORT_FILE}.`;
  }

  private pickSettingsFile(): void {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.addEventListener('change', () => { const f = input.files?.[0]; if (f !== undefined) void f.text().then((t) => this.importSettings(t), () => { this.dataNote.textContent = 'That file could not be read.'; }); });
    input.click();
  }

  /** Validates, then writes: a refused file changes nothing. The game reads its settings at start-up, so a restore asks for a reload. */
  importSettings(text: string): boolean {
    if (this.inGame) { this.dataNote.textContent = `${IMPORT_IN_GAME_TIP}.`; return false; }
    const r = parseSettingsExport(text);
    if (!r.ok) { this.dataNote.textContent = r.error; return false; }
    let n: number;
    try { n = applySettingsExport(localStorage, r.values); } catch { this.dataNote.textContent = 'This browser would not keep the settings.'; return false; }
    this.dataNote.textContent = `Restored ${n} settings. The page reloads to use them when you close this screen.`;
    this.restored = true;
    // the Keys screen and Reset tips write at once, from the values this page still holds
    this.keysBtn.disabled = true;
    const resetTips = this.el.querySelector('[data-act="options-reset-tips"]') as HTMLButtonElement | null;
    if (resetTips !== null) resetTips.disabled = true;
    if (this.reloadBtn !== null) this.reloadBtn.hidden = false;
    return true;
  }

  private disarm(): void {
    this.armed = null;
    for (const [kind, b] of Object.entries(this.resetBtns)) {
      (b.querySelector('.ed-btn__label') as HTMLElement).textContent = RESETS[kind as ResetKind].label;
      b.removeAttribute('data-armed');
    }
  }

  /** The first click says what goes and what stays; the second does it and reloads, so nothing in memory writes the old values back. */
  private async doReset(kind: ResetKind): Promise<void> {
    if (this.inGame) return;
    if (this.armed !== kind) {
      this.disarm();
      this.armed = kind;
      (this.resetBtns[kind].querySelector('.ed-btn__label') as HTMLElement).textContent = RESETS[kind].again;
      this.resetBtns[kind].setAttribute('data-armed', '');
      this.dataNote.textContent = RESETS[kind].words;
      return;
    }
    this.disarm();
    try {
      if (kind === 'settings') this.support.resetSettings(); else await this.support.removeDownloads();
    } catch (e) {
      console.warn(`${RESETS[kind].label} failed: ${e instanceof Error ? e.message : String(e)}`);
      this.dataNote.textContent = 'That did not work. Close other tabs of the game, allow this page to store data, then try again.';
      return;
    }
    this.support.reload();
  }

  private async copyLog(): Promise<void> {
    try { await this.support.copy(this.support.log()); this.logNote.textContent = 'Log copied.'; } catch { this.logNote.textContent = 'The browser would not copy it. Use Save log.'; }
  }

  private saveLog(): void {
    try { this.support.download(this.support.log()); this.logNote.textContent = 'Log saved to your downloads.'; } catch (e) {
      console.warn(`the log could not be saved: ${e instanceof Error ? e.message : String(e)}`);
      this.logNote.textContent = 'The log could not be saved. Use Copy log.';
    }
  }

  private accept(): void {
    if (this.restored) { this.close(); return; }
    applyOptions(this.ports, this.values, this.inGame);
    this.ports.colors?.set(this.colors);
    this.uiScale.set(this.uiScaleValue);
    this.tips?.setEnabled(this.tipsOn);
    this.close();
  }

  close(): void {
    if (this.el.hidden) return;
    this.keys.close(false);
    this.el.hidden = true;
    this.onDone();
    if (this.restored) this.support.reload();
  }
}
