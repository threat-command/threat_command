// The skirmish setup screen (Milestone 6 plan 7.4 item 4): the map list with a preview, one row per start position of the map (Human, Easy, Medium or Hard AI,
// or Closed; side; colour; start position), and the start money. Plain DOM over `SetupModel`; the model owns every rule (unique colours, one human).
// In `?ui=wnd` the same calls also reach the original skirmish menu through `wnd/shellLink.ts` (WP-D): the map list, the previews, the load progress and the handlers.
import type { MinimapImage } from '@threat-command/client/map/minimapBake';
import { activeContentSet } from '@threat-command/client/content/contentSet';
import { SIDE_CHOICES, sideLabel } from '@threat-command/client/ui/skirmishChoice';
import type { SideChoice, SkirmishMapChoice } from '@threat-command/client/ui/skirmishChoice';
import { CASH_CHOICES, PLAYER_COLORS, QUEUE_CHOICES, SLOT_MODES, defaultSetup, problems, queueChoiceIndex, setCash, setQueueLimit, setSlot } from '@threat-command/client/ui/skirmishSetup';
import type { SetupModel, SlotMode } from '@threat-command/client/ui/skirmishSetup';
import { rememberedQueue, saveQueueLimit } from '../settings';
import { shellLink } from './wnd/shellLink';
import { markCanvas } from '../flight/canvasRegistry';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  e.className = cls;
  e.append(...kids);
  return e;
};

export interface SetupHandlers {
  onStart(model: SetupModel): void;
  /** A preview picture and the start positions (world units) of a map; null when it cannot be made. */
  preview(mapId: string): Promise<{ image: MinimapImage; starts: { x: number; y: number }[] } | null>;
  onBack(): void;
}

export class SetupScreen {
  readonly root: HTMLElement;
  /** Every map the screen can pick: the official list, then the custom one. */
  private maps: readonly SkirmishMapChoice[] = [];
  private official: readonly SkirmishMapChoice[] = [];
  private custom: readonly SkirmishMapChoice[] = [];
  private readonly scopeBar = el('div', 'su-scope');
  private readonly scopeButtons = {
    official: el('button', 'su-scope-btn', 'Official Maps') as HTMLButtonElement,
    custom: el('button', 'su-scope-btn', 'Custom Maps') as HTMLButtonElement,
  };
  private readonly list = el('div', 'su-maps');
  private readonly slotsBox = el('div', 'su-slots');
  private readonly previewCanvas = el('canvas', 'su-preview');
  private readonly cash = el('select', 'su-select');
  /** "Build queue size": one button per choice, no native menu. */
  private readonly queue = el('div', 'su-queue');
  private readonly status = el('div', 'su-status');
  private readonly go = el('button', 'su-go', 'Start skirmish');
  private readonly back = el('button', 'su-back', 'Back');
  private model: SetupModel = { ...defaultSetup('', 2), ...rememberedQueue() };
  private previews = new Map<string, { image: MinimapImage; starts: { x: number; y: number }[] } | null>();
  private pickToken = 0;

  constructor(parent: HTMLElement, private readonly h: SetupHandlers) {
    this.cash.id = 'su-cash';
    for (const c of CASH_CHOICES) { const o = el('option', ''); o.value = String(c); o.textContent = `$${c.toLocaleString('en-US')}`; this.cash.append(o); }
    this.cash.addEventListener('change', () => { this.model = setCash(this.model, Number(this.cash.value)); });
    this.queue.id = 'su-queue';
    QUEUE_CHOICES.forEach((c) => {
      const b = el('button', 'su-queue-btn', c.label) as HTMLButtonElement;
      b.type = 'button';
      b.dataset.limit = c.limit === null ? 'original' : String(c.limit);
      b.addEventListener('click', () => { this.model = setQueueLimit(this.model, c.limit); saveQueueLimit(c.limit); this.renderQueue(); });
      this.queue.append(b);
    });
    this.go.type = 'button';
    this.go.id = 'su-go';
    this.back.type = 'button';
    this.back.id = 'su-back';
    this.list.id = 'su-maps';
    for (const k of ['official', 'custom'] as const) {
      const b = this.scopeButtons[k];
      b.type = 'button';
      b.id = `su-scope-${k}`;
      b.addEventListener('click', () => this.setScope(k));
      this.scopeBar.append(b);
    }
    this.slotsBox.id = 'su-slots';
    this.previewCanvas.width = 180;
    this.previewCanvas.height = 180;
    this.previewCanvas.id = 'su-preview';
    const field = (label: string, ...control: Node[]): HTMLElement => el('div', 'su-field', el('div', 'su-label', label), ...control);
    const right = el('div', 'su-form', this.previewCanvas, field('Players', this.slotsBox), field('Start money', this.cash), field('Build queue size', this.queue), this.status, el('div', 'su-buttons', this.back, this.go));
    const panel = el('div', 'su-panel', el('h1', 'su-title', 'Skirmish'), el('div', 'su-sub', 'Pick a map, then who plays which side.'), el('div', 'su-cols', el('div', 'su-maps-col', this.scopeBar, this.list), right));
    this.root = el('div', 'setup', panel);
    this.root.id = 'setup';
    this.root.hidden = true;
    this.go.addEventListener('click', () => this.submit());
    this.back.addEventListener('click', () => this.h.onBack());
    parent.append(this.root);
  }

  private submit(): void {
    // the 2050 page mounts this screen hidden and never shows it: its Start skirmish button must do nothing there (a script that clicks the first "Start skirmish" in the page reached it and got "Could not start: open the game data first")
    if (this.root.hidden) return;
    const bad = problems(this.model);
    if (bad.length > 0) { this.status.textContent = bad.join(' '); return; }
    this.h.onStart(this.model);
  }

  /** The model as the screen holds it (QA and tests). */
  get current(): SetupModel { return this.model; }

  private change(index: number, patch: Parameters<typeof setSlot>[2]): void {
    this.model = setSlot(this.model, index, patch);
    this.renderSlots();
  }

  private renderSlots(): void {
    const rows = this.model.slots.map((s, i) => {
      const mode = el('select', 'su-select su-mode');
      for (const m of SLOT_MODES) { const o = el('option', ''); o.value = m.mode; o.textContent = m.label; mode.append(o); }
      mode.value = s.mode;
      mode.addEventListener('change', () => this.change(i, { mode: mode.value as SlotMode }));
      const side = el('select', 'su-select su-side');
      for (const v of SIDE_CHOICES) { const o = el('option', ''); o.value = v; o.textContent = sideLabel(v); side.append(o); }
      side.value = s.side;
      side.addEventListener('change', () => this.change(i, { side: side.value as SideChoice }));
      const color = el('select', 'su-select su-color');
      PLAYER_COLORS.forEach((c, ci) => { const o = el('option', ''); o.value = String(ci); o.textContent = c.name; color.append(o); });
      color.value = String(s.color);
      color.style.borderLeft = `10px solid ${PLAYER_COLORS[s.color]?.hex ?? '#888'}`;
      color.addEventListener('change', () => this.change(i, { color: Number(color.value) }));
      const start = el('select', 'su-select su-start');
      const rnd = el('option', ''); rnd.value = 'random'; rnd.textContent = 'Random'; start.append(rnd);
      for (let p = 1; p <= this.model.slots.length; p++) { const o = el('option', ''); o.value = String(p); o.textContent = `Position ${p}`; start.append(o); }
      start.value = String(s.start);
      start.addEventListener('change', () => this.change(i, { start: start.value === 'random' ? 'random' : Number(start.value) }));
      const closed = s.mode === 'closed';
      for (const c of [side, color, start]) c.disabled = closed;
      const row = el('div', closed ? 'su-slot closed' : 'su-slot', el('span', 'su-slot-n', String(i + 1)), mode, side, color, start);
      row.dataset.slot = String(i);
      return row;
    });
    this.slotsBox.replaceChildren(...rows);
    this.cash.value = String(CASH_CHOICES.includes(this.model.cash) ? this.model.cash : 10000);
    this.renderQueue();
    const bad = problems(this.model);
    this.status.textContent = bad.join(' ');
    this.go.disabled = bad.length > 0;
    this.drawPreview();
  }

  private renderQueue(): void {
    const at = queueChoiceIndex(this.model);
    [...this.queue.children].forEach((b, i) => b.classList.toggle('picked', i === at));
  }

  private drawPreview(): void {
    const ctx = this.previewCanvas.getContext('2d') as CanvasRenderingContext2D;
    const { width: W, height: H } = this.previewCanvas;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#05070a';
    ctx.fillRect(0, 0, W, H);
    const p = this.previews.get(this.model.mapId);
    if (!p) return;
    const scale = Math.min(W / p.image.width, H / p.image.height);
    const c = markCanvas(document.createElement('canvas'), 'setup-map-preview');
    c.width = p.image.width;
    c.height = p.image.height;
    (c.getContext('2d') as CanvasRenderingContext2D).putImageData(new ImageData(p.image.data as Uint8ClampedArray<ArrayBuffer>, p.image.width, p.image.height), 0, 0);
    const dw = p.image.width * scale;
    const dh = p.image.height * scale;
    const ox = (W - dw) / 2;
    const oy = (H - dh) / 2;
    ctx.drawImage(c, ox, oy, dw, dh);
    p.starts.forEach((s, i) => {
      const slot = this.model.slots.find((x) => x.mode !== 'closed' && x.start === i + 1);
      const x = ox + (s.x / p.image.world.width) * dw;
      const y = oy + dh - (s.y / p.image.world.height) * dh;
      ctx.fillStyle = slot ? (PLAYER_COLORS[slot.color]?.hex ?? '#fff') : '#555';
      ctx.beginPath();
      ctx.arc(x, y, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#000';
      ctx.stroke();
      ctx.fillStyle = '#000';
      ctx.font = '700 9px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(String(i + 1), x, y + 3);
    });
  }

  private async pick(id: string): Promise<void> {
    const players = this.maps.find((m) => m.id === id)?.players ?? 2;
    const keep = this.model.mapId === id ? this.model : null;
    this.model = keep ?? { ...defaultSetup(id, players), cash: this.model.cash, ...(this.model.queueLimit === undefined ? {} : { queueLimit: this.model.queueLimit }) };
    for (const b of this.list.querySelectorAll('button')) b.classList.toggle('picked', (b as HTMLElement).dataset.id === id);
    this.renderSlots();
    const token = ++this.pickToken;
    if (!this.previews.has(id)) {
      try { this.previews.set(id, await this.h.preview(id)); } catch { this.previews.set(id, null); }
    }
    if (token === this.pickToken) this.drawPreview();
  }

  /** Which of the two lists the map column shows (EA's "system maps" and "user maps" radios, `SkirmishMapSelectMenu`). */
  private setScope(scope: 'official' | 'custom'): void {
    for (const k of ['official', 'custom'] as const) this.scopeButtons[k].classList.toggle('picked', k === scope);
    const shown = scope === 'official' ? this.official : this.custom;
    const rows: Node[] = shown.map((m) => {
      const b = el('button', 'su-map', el('span', 'su-map-name', m.name), el('span', 'su-map-players', `${m.players} players`)) as HTMLButtonElement;
      b.type = 'button';
      b.dataset.id = m.id;
      b.classList.toggle('picked', m.id === this.model.mapId);
      b.addEventListener('click', () => void this.pick(m.id));
      return b;
    });
    if (rows.length === 0) rows.push(el('div', 'su-maps-empty', scope === 'custom' ? 'No custom maps. Put a map folder in the Maps folder of your install and import again.' : 'No official maps.'));
    this.list.replaceChildren(...rows);
  }

  /** `maps` is the official list; `custom` the maps that are not EA's (`customSkirmishMaps`). */
  show(maps: readonly SkirmishMapChoice[], current?: string, given?: SetupModel, custom: readonly SkirmishMapChoice[] = []): void {
    // a model that names no build queue size takes the player's remembered one (a URL's `queue=` already set it)
    const initial = given !== undefined && given.queueLimit === undefined ? { ...given, ...rememberedQueue() } : given;
    this.official = maps;
    this.custom = custom;
    this.maps = [...maps, ...custom];
    const want = initial?.mapId ?? current;
    const first = this.maps.find((m) => m.id === want) ?? maps.find((m) => m.id === activeContentSet().defaultMap) ?? this.maps[0];
    this.setScope(first !== undefined && custom.some((m) => m.id === first.id) ? 'custom' : 'official');
    if (first !== undefined) {
      void this.pick(first.id).then(() => { if (initial && initial.mapId === first.id) { this.model = initial; this.renderSlots(); } });
    }
    this.busy(null);
    this.root.hidden = false;
    shellLink.post({
      kind: 'setup',
      info: { maps, customMaps: custom, current, initial, onStart: (m) => this.h.onStart(m), preview: (id) => this.h.preview(id), onBack: () => this.h.onBack() },
    });
  }

  hide(): void {
    this.root.hidden = true;
    if (shellLink.setup !== null) shellLink.post({ kind: 'setup', info: null });
  }

  /** Greys the button and shows progress while the map loads. */
  busy(text: string | null): void {
    this.go.disabled = text !== null || problems(this.model).length > 0;
    if (text !== null) this.status.textContent = text;
    if (shellLink.busy !== text) shellLink.post({ kind: 'busy', text });
  }

  get visible(): boolean { return !this.root.hidden; }
}
