// The HUD (plan 11.1 `hud.ts`): top bar with the money and rank readouts, selection panel, status line, diagnostics drawer, scenario
// picker, the box-select rectangle and a short message line. Plain DOM; no framework. `Hud` holds no game state: the app calls its setters.
import { NO_TOAST, clearToast, formatMoney, rankStars, sayToast } from '@threat-command/client/ui/hudModel';
import type { ToastState } from '@threat-command/client/ui/hudModel';

export interface HudHandlers {
  onPause(paused: boolean): void;
  onStep(): void;
  onSpeed(speed: number): void;
  onDebug(channels: { paths: boolean; ranges: boolean; grid: boolean }): void;
  onRunScenario(id: string): void;
  onLoadMap(id: string): void;
  onOpenDev(): void;
  onOpenFolder(): void;
  /** Milestone 7: the "Tuning" button (and the `T` key in the app) opens or closes the tuning panel. */
  onTuning(): void;
  /** Save and load (docs/plans/save-load.md section 8): the plain save/load dialog. Optional: a HUD without it draws no button. */
  onSaves?(): void;
  /** The "WASD camera" checkbox changed. */
  onWasdCamera(on: boolean): void;
  onAlternateMouse(on: boolean): void;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> & { class?: string } = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  const { class: cls, ...rest } = props;
  if (cls) e.className = cls;
  Object.assign(e, rest);
  e.append(...kids);
  return e;
};

export interface SelectionSummary { count: number; byTemplate: [string, number][]; avgHealth: number }

export class Hud {
  readonly root: HTMLElement;
  private readonly status = el('div', { class: 'status', id: 'status' });
  private readonly selection = el('div', { class: 'panel selection', id: 'selection' });
  private readonly drawer = el('div', { class: 'panel drawer', id: 'diagnostics' });
  private readonly scenarioPanel = el('pre', { class: 'panel scenario', id: 'scenario-result', hidden: true });
  private readonly box = el('div', { class: 'box', id: 'box', hidden: true });
  private readonly pauseBtn = el('button', { type: 'button', id: 'btn-pause', textContent: 'Pause' });
  private paused = false;
  private readonly scenarioSelect = el('select', { id: 'scenario-select', title: 'Run a scenario file at full speed' });
  private readonly mapSelect = el('select', { id: 'map-select', title: 'Load a stock map into the skirmish sandbox', hidden: true });
  private readonly source = el('span', { class: 'chip', id: 'source-label' });
  private readonly devBtn = el('button', { type: 'button', id: 'btn-dev', textContent: 'Dev data', hidden: true });
  private readonly mode = el('span', { class: 'chip', id: 'mode-label' });
  /** Milestone 7 (plan 9.5): the stack in force next to the mode, `Vanilla` or the active overlay's label; hidden until the app sets it. */
  private readonly stack = el('span', { class: 'chip', id: 'stack-label', hidden: true });
  private readonly money = el('span', { class: 'money', id: 'money', textContent: '$0' });
  private readonly rank = el('span', { class: 'rank', id: 'rank', title: 'Rank' });
  private readonly toast = el('div', { class: 'toast', id: 'toast', hidden: true });
  private toastTimer = 0;
  private toastState: ToastState = NO_TOAST;
  /** The HTML UI's options screen is this one checkbox: "WASD camera" (solar.io, 2026-10-20). */
  private readonly wasdBox = el('input', { type: 'checkbox', id: 'opt-wasd-camera' });
  /** ...and "Alternate mouse" (EA `UseAlternateMouse`): unchecked is Zero Hour's mouse. */
  private readonly altMouseBox = el('input', { type: 'checkbox', id: 'opt-alternate-mouse' });

  constructor(parent: HTMLElement, private readonly h: HudHandlers) {
    const speed = el('select', { id: 'speed', title: 'Game speed' });
    for (const s of [0.5, 1, 2, 4]) speed.append(el('option', { value: String(s), textContent: `x${s}`, selected: s === 1 }));
    speed.addEventListener('change', () => h.onSpeed(Number(speed.value)));
    this.pauseBtn.addEventListener('click', () => this.setPaused(!this.paused, true));
    const step = el('button', { type: 'button', id: 'btn-step', textContent: 'Step', title: 'Run one tick (while paused)' });
    step.addEventListener('click', () => h.onStep());
    const toggles = ['paths', 'ranges', 'grid'].map((k) => {
      const cb = el('input', { type: 'checkbox', id: `dbg-${k}` });
      cb.addEventListener('change', () => h.onDebug(this.debugState()));
      return el('label', { class: 'toggle' }, cb, k);
    });
    this.wasdBox.addEventListener('change', () => h.onWasdCamera(this.wasdBox.checked));
    this.altMouseBox.addEventListener('change', () => h.onAlternateMouse(this.altMouseBox.checked));
    const altMouse = el('label', { class: 'toggle', title: 'Off: a left click orders and a right click deselects (Zero Hour). On: a left click selects and a right click orders.' }, this.altMouseBox, 'Alternate mouse');
    const wasd = el('label', { class: 'toggle', title: 'W, A, S, D scroll the camera; A attack-move, S stop and the other letters of the bar need Shift' }, this.wasdBox, 'WASD camera');
    const run = el('button', { type: 'button', id: 'btn-run-scenario', textContent: 'Run scenario' });
    run.addEventListener('click', () => { if (this.scenarioSelect.value) h.onRunScenario(this.scenarioSelect.value); });
    this.mapSelect.addEventListener('change', () => { if (this.mapSelect.value) h.onLoadMap(this.mapSelect.value); });
    this.devBtn.addEventListener('click', () => h.onOpenDev());
    const folder = el('button', { type: 'button', id: 'btn-folder', textContent: 'Open Zero Hour folder' });
    folder.addEventListener('click', () => h.onOpenFolder());
    const tuning = el('button', { type: 'button', id: 'btn-tuning', textContent: 'Tuning', title: 'Open the tuning panel (T)' });
    tuning.addEventListener('click', () => h.onTuning());
    const saves = el('button', { type: 'button', id: 'btn-saves', textContent: 'Saves', title: 'Save or load a game (F5 quicksave, Shift+F9 quickload)' });
    saves.addEventListener('click', () => h.onSaves?.());
    saves.hidden = h.onSaves === undefined;
    const help = el('span', { class: 'help', textContent: 'Left click: the order under the cursor (attack, move, enter, repair ...) or select; drag a box to select; right click deselects (Alternate mouse: left selects, right orders). Shift+A then click: attack-move. G then click a friendly unit or the ground: guard, P then drag on the ground: guard an area (the 2050 game), Shift+S stop (A and S alone when WASD camera is off), Ctrl+click: force fire. Arrows and WASD pan, wheel zoom, middle-drag or Q/E rotate, Space pause, . step, F1-F3 debug.' });
    const bar = el('header', { class: 'bar' }, el('strong', { textContent: 'threat_command' }), this.mode, this.stack, this.source, this.pauseBtn, step, speed, ...toggles, wasd, altMouse,
      this.mapSelect, this.scenarioSelect, run, this.devBtn, folder, tuning, saves, el('span', { class: 'readouts' }, this.rank, this.money));
    this.root = el('div', { class: 'hud' }, bar, this.selection, this.drawer, this.scenarioPanel, this.status, help, this.box, this.toast);
    parent.append(this.root);
    this.setSelection({ count: 0, byTemplate: [], avgHealth: 0 });
  }

  private debugState(): { paths: boolean; ranges: boolean; grid: boolean } {
    const on = (k: string): boolean => (document.getElementById(`dbg-${k}`) as HTMLInputElement).checked;
    return { paths: on('paths'), ranges: on('ranges'), grid: on('grid') };
  }

  setPaused(paused: boolean, notify = false): void {
    this.paused = paused;
    this.pauseBtn.textContent = paused ? 'Resume' : 'Pause';
    if (notify) this.h.onPause(paused);
  }
  get isPaused(): boolean { return this.paused; }
  toggleDebug(k: 'paths' | 'ranges' | 'grid'): void {
    const cb = document.getElementById(`dbg-${k}`) as HTMLInputElement;
    cb.checked = !cb.checked;
    this.h.onDebug(this.debugState());
  }

  /** Shows the option's state (the app owns it; this is only the checkbox). */
  setWasdCamera(on: boolean): void { this.wasdBox.checked = on; }
  setAlternateMouse(on: boolean): void { this.altMouseBox.checked = on; }

  setMode(text: string): void { this.mode.textContent = text; }

  /** The stack in force (`Vanilla` for the empty stack, else the active overlay's label); null hides the chip. */
  setStack(label: string | null): void {
    this.stack.textContent = label ?? '';
    this.stack.hidden = label === null;
  }

  /** The money readout, top right. */
  setMoney(n: number): void { this.money.textContent = formatMoney(n); }

  /** Rank stars, top right. */
  setRank(rank: number): void {
    const { filled, total } = rankStars(rank);
    this.rank.textContent = '\u2605'.repeat(filled) + '\u2606'.repeat(total - filled);
    this.rank.title = `Rank ${rank}`;
  }

  /** A short message in the middle of the top of the screen (a refused command, a hint); it clears itself. A `tag` lets the caller take its own message down with `clearSaid`. */
  say(text: string, ms = 3000, tag: string | null = null): void {
    this.toastState = sayToast(text, tag);
    this.paintToast();
    window.clearTimeout(this.toastTimer);
    if (text !== '' && ms > 0) this.toastTimer = window.setTimeout(() => { this.toastState = NO_TOAST; this.paintToast(); }, ms);
  }

  /** Takes the message tagged `tag` down, if it is still the one on screen. */
  clearSaid(tag: string): void {
    this.toastState = clearToast(this.toastState, tag);
    if (this.toastState === NO_TOAST) { window.clearTimeout(this.toastTimer); this.paintToast(); }
  }

  private paintToast(): void {
    this.toast.textContent = this.toastState.text;
    this.toast.hidden = this.toastState.text === '';
  }

  /** The base-building bar is up: the old selection panel gives way to it. */
  setSkirmishLayout(on: boolean): void { this.root.classList.toggle('skirmish', on); }
  setSource(text: string): void { this.source.textContent = text; }
  showDevButton(): void { this.devBtn.hidden = false; }
  setScenarios(ids: readonly string[], current: string | null): void {
    this.scenarioSelect.replaceChildren(el('option', { value: '', textContent: ids.length > 0 ? 'scenario...' : 'no scenario files' }), ...ids.map((id) => el('option', { value: id, textContent: id, selected: id === current })));
  }
  /** The map picker: `maps` replaces the list (null keeps it); `current` is the map shown. Hidden until game data has listed maps. */
  setMaps(maps: readonly { id: string; label: string }[] | null, current: string | null): void {
    if (maps) {
      this.mapSelect.replaceChildren(el('option', { value: '', textContent: 'map...' }), ...maps.map((m) => el('option', { value: m.id, textContent: m.label })));
      this.mapSelect.hidden = maps.length === 0;
    }
    this.mapSelect.value = current ?? '';
  }
  setStatus(text: string): void { this.status.textContent = text; }
  /** The status line as shown (tick, objects, fps, hash). */
  get statusText(): string { return this.status.textContent ?? ''; }

  setSelection(s: SelectionSummary): void {
    this.selection.replaceChildren(
      el('div', { class: 'title', textContent: s.count === 0 ? 'Nothing selected' : `${s.count} selected` }),
      ...s.byTemplate.map(([t, n]) => el('div', { textContent: `${n} x ${t}` })),
      ...(s.count > 0 ? [el('div', { textContent: `health ${(s.avgHealth * 100).toFixed(0)}%` })] : []),
    );
  }

  setDiagnostics(lines: readonly string[]): void {
    this.drawer.hidden = lines.length === 0;
    this.drawer.replaceChildren(el('div', { class: 'title', textContent: `Diagnostics (${lines.length})` }), ...lines.slice(-12).map((l) => el('div', { textContent: l })));
  }

  showScenario(headline: string, lines: readonly string[]): void {
    this.scenarioPanel.hidden = false;
    this.scenarioPanel.textContent = [headline, ...lines].join('\n');
  }

  setBox(rect: { x0: number; y0: number; x1: number; y1: number } | null): void {
    if (!rect) { this.box.hidden = true; return; }
    this.box.hidden = false;
    Object.assign(this.box.style, { left: `${Math.min(rect.x0, rect.x1)}px`, top: `${Math.min(rect.y0, rect.y1)}px`, width: `${Math.abs(rect.x1 - rect.x0)}px`, height: `${Math.abs(rect.y1 - rect.y0)}px` });
  }
}
