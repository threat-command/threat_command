// Owner: WP-D (The original UI and shell). Stub of the Look milestone phase 0 (docs/plans/milestone-look.md 11.1), filled by WP-D: the DOM renderer for `.wnd` layouts (decision
// L-D7): windows as absolutely positioned elements nested as EA parents them (hidden and disabled propagate, file order is paint order), gadgets behind the pure models of
// `@threat-command/client/ui/wnd/gadgets`, images as atlas crops, text in the font of `fonts.ts`. `mountWndUi` is the view `UiHost` mounts in `?ui=wnd` mode (ui/host.ts `mountStub`).
//
// What a window draws (the layout document keeps no draw callbacks): a gadget its W3D gadget draw; a `user` window EA's `W3DGameWinDefaultDraw` (its image when `image` is in
// its status, else its colour inside its border) unless it is `seeThru` (EA skips the draw) or a view marks it `noDraw` (the control bar's containers are `W3DNoDraw` in stock).
import type { UiLayoutV0, UiRgbaV0, UiWindowV0 } from '@threat-command/packs';
import { IDLE, STOCK_PARTS, buttonLook, passesInput, checkBoxImage, drawStateFor, isClick, listColumnWidths, listKey, listScrollBar, progressWidth, radioImages, reduceGadget, revealTop, scrollToShow, sliderBoxes, sliderValueAt, textColorOf } from '@threat-command/client/ui/wnd/gadgets';
import type { DrawState, GadgetEvent, GadgetState } from '@threat-command/client/ui/wnd/gadgets';
import { CENTERED, boxOf, fontGrowth, layoutTransform } from '@threat-command/client/ui/wnd/layout';
import type { UiAnchor, UiBox, UiScaleMode, UiTransform } from '@threat-command/client/ui/wnd/layout';
import { componentFor, rolesOf } from '@threat-command/client/ui/wnd/roles';
import type { WndComponent } from '@threat-command/client/ui/wnd/roles';
import type { CameoTone } from '@threat-command/client/ui/wnd/controlBarView';
import type { Label } from '@threat-command/client/ui/cameoBook';
import type { UiHost, UiView } from '../host';
import { WndArt } from './art';
import type { WndImage } from './art';
import './ports';

export interface WndView {
  readonly root: HTMLElement;
  dispose(): void;
}

const css = (c: UiRgbaV0 | null | undefined): string => (c === null || c === undefined ? 'transparent' : `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${(c[3] / 255).toFixed(3)})`);
const visible = (c: UiRgbaV0 | null | undefined): boolean => c !== null && c !== undefined && c[3] > 0;
function div(cls: string): HTMLDivElement { const d = document.createElement('div'); d.className = cls; return d; }

/** One item of a list box or combo box: its column texts and an optional colour. */

export interface WndItem { cells: string[]; color?: UiRgbaV0 | null; data?: unknown }

/** One window of a rendered layout: its element, its gadget state and what a view overrides (text, image, tone, clock, border, items). */
export class WndWindow {
  readonly el: HTMLDivElement;
  readonly component: WndComponent;
  state: GadgetState;
  hidden: boolean;
  /** Not drawn (`W3DNoDraw`): the window keeps its box and its children. */
  noDraw = false;
  /** A rectangle that replaces the layout's (a view that moves a window in code, as EA does for a message box's buttons); the layout document is not touched. */
  rectOverride: readonly [number, number, number, number] | null = null;
  /** Drawn by a view (radar, power meter ...): the renderer leaves the element's content to it. */
  custom = false;
  text: string | null = null;
  /** An image that replaces draw-data slot 0 (a cameo); undefined keeps the draw data. */
  image: WndImage = undefined;
  overlay = false;
  tone: CameoTone = 'color';
  clock: number | null = null;
  clockColor: UiRgbaV0 = [0, 0, 0, 160];
  border: UiRgbaV0 | null = null;
  corner: string | null = null;
  overImage: string | null = null;
  textColor: UiRgbaV0 | null = null;
  tooltip: string | null = null;
  items: WndItem[] = [];
  selected = -1;
  first = 0;
  open = false;
  value = 0;
  progress = 0;
  box: UiBox = { x: 0, y: 0, width: 0, height: 0 };
  private painted = '';
  onClick: ((button: 'left' | 'right') => void) | null = null;
  onSelect: ((index: number) => void) | null = null;
  onValue: ((value: number) => void) | null = null;
  onHover: ((hover: boolean) => void) | null = null;

  constructor(readonly view: WndLayoutView, readonly index: number, readonly w: UiWindowV0) {
    this.el = div('wnd-w');
    this.el.dataset.name = w.name;
    if (w.role !== null) this.el.dataset.role = w.role;
    this.el.dataset.gadget = w.gadget;
    this.component = componentFor(w);
    this.hidden = w.status.includes('hidden');
    this.state = { ...IDLE, enabled: w.status.includes('enabled') };
    if (w.data?.kind === 'slider') this.value = w.data.min;
    this.bind();
  }

  get role(): string | null { return this.w.role; }
  get takesInput(): boolean {
    if (passesInput(this.w.status) || this.hidden) return false;
    if (this.w.gadget !== 'user' && this.w.gadget !== 'track') return this.w.gadget !== 'text';
    return !this.w.status.includes('seeThru') && (this.onClick !== null || this.drawsSomething());
  }

  private drawsSomething(): boolean {
    if (this.noDraw || this.w.status.includes('seeThru')) return false;
    const d = this.w.draw.enabled[0];
    return this.w.status.includes('image') ? (this.image ?? d?.image ?? null) !== null : visible(d?.color) || visible(d?.border);
  }

  /** A view draws this window from now on: its own decoration goes, its child windows stay. */
  takeOver(): void {
    if (this.custom) return;
    this.custom = true;
    this.painted = '';
    this.el.replaceChildren(...[...this.el.children].filter((c) => (c as HTMLElement).classList.contains('wnd-w')));
  }

  setHidden(h: boolean): void { if (this.hidden !== h) { this.hidden = h; this.paint(); } }
  setEnabled(e: boolean): void { if (this.state.enabled !== e) { this.state = { ...this.state, enabled: e, pushed: e && this.state.pushed }; this.paint(); } }
  setChecked(c: boolean): void { if (this.state.checked !== c) { this.state = { ...this.state, checked: c }; this.paint(); } }
  /** Sets fields and repaints when any changed. */
  set(patch: Partial<Pick<WndWindow, 'text' | 'image' | 'overlay' | 'tone' | 'clock' | 'clockColor' | 'border' | 'corner' | 'overImage' | 'textColor' | 'tooltip' | 'items' | 'selected' | 'value' | 'progress' | 'noDraw' | 'custom'>>): void {
    Object.assign(this, patch);
    this.paint();
  }

  private bind(): void {
    const el = this.el;
    const step = (e: GadgetEvent, button: 'left' | 'right' = 'left'): void => {
      const before = this.state;
      if (button === 'left') this.state = reduceGadget(this.state, e);
      if (this.onClick !== null && isClick(before, e, this.w.status.includes('onMouseDown') || button === 'right')) {
        if (button === 'right' && !this.w.status.includes('rightClick') && this.component !== 'startPosition') return;
        this.onClick(button);
      }
      this.paint();
    };
    el.addEventListener('pointerenter', () => { step({ type: 'enter' }); this.onHover?.(true); this.view.hover(this, true); });
    el.addEventListener('pointerleave', () => { step({ type: 'leave' }); this.onHover?.(false); this.view.hover(this, false); });
    el.addEventListener('pointerdown', (ev) => {
      if (!this.takesInput) return;
      ev.stopPropagation();
      if (ev.button === 2) { step({ type: 'down' }, 'right'); return; }
      if (ev.button !== 0) return;
      this.view.unlockAudio();
      if (this.w.gadget === 'slider' && this.state.enabled) { this.dragSlider(ev); return; }
      if (this.w.gadget === 'checkbox' && this.state.enabled) { this.setChecked(!this.state.checked); this.onValue?.(this.state.checked ? 1 : 0); return; }
      if (this.w.gadget === 'combo' && this.state.enabled) { this.view.toggleCombo(this); return; }
      if (this.w.gadget === 'list' && this.state.enabled) { this.pickRow(ev); return; }
      step({ type: 'down' });
    });
    el.addEventListener('pointerup', (ev) => { if (ev.button === 0 && this.takesInput) { ev.stopPropagation(); step({ type: 'up' }); } });
    el.addEventListener('contextmenu', (ev) => ev.preventDefault());
    el.addEventListener('wheel', (ev) => {
      if (this.w.gadget !== 'list' || this.items.length === 0) return;
      ev.preventDefault();
      ev.stopPropagation();
      this.scrollBy(ev.deltaY > 0 ? 1 : -1);
    }, { passive: false });
  }

  private dragSlider(ev: PointerEvent): void {
    const data = this.w.data?.kind === 'slider' ? this.w.data : { min: 0, max: 100 };
    const move = (e: PointerEvent): void => {
      const r = this.el.getBoundingClientRect();
      const v = sliderValueAt(e.clientX - r.left, r.width, data.min, data.max);
      if (v !== this.value) { this.value = v; this.onValue?.(v); this.paint(); }
    };
    this.el.setPointerCapture(ev.pointerId);
    move(ev);
    const up = (): void => { this.el.removeEventListener('pointermove', move); this.el.removeEventListener('pointerup', up); };
    this.el.addEventListener('pointermove', move);
    this.el.addEventListener('pointerup', up);
  }

  /** The list's scroll bar (`listScrollBar`) in this window's pixels; null when the list has none. */
  private scrollBar(): { x: number; width: number; creationWidth: number; thumbHeight: number; up: UiBox; down: UiBox; track: UiBox } | null {
    if (this.w.data?.kind !== 'list' || !this.w.data.scrollBar) return null;
    const t = this.view.t;
    const sb = listScrollBar(this.w.rect[2], this.w.rect[3]);
    const box = (b: { x: number; y: number; width: number; height: number }): UiBox => ({ x: b.x * t.sx, y: b.y * t.sy, width: b.width * t.sx, height: b.height * t.sy });
    return { x: sb.up.x * t.sx, width: (sb.width + 2) * t.sx, creationWidth: sb.width, thumbHeight: sb.thumbHeight * t.sy, up: box(sb.up), down: box(sb.down), track: box(sb.track) };
  }

  private drawScrollBar(sb: NonNullable<ReturnType<WndWindow['scrollBar']>>, rows: number): void {
    const v = this.view;
    const part = (box: UiBox, names: { enabled: string; disabled: string }, cls: string): void => {
      const name = this.state.enabled ? names.enabled : names.disabled;
      const host = div(`wnd-sb ${cls}`);
      Object.assign(host.style, { left: `${box.x}px`, top: `${box.y}px`, width: `${box.width}px`, height: `${box.height}px` });
      if (v.art.has(name)) v.imageFill(host, name);
      else host.classList.add('plain');
      this.el.append(host);
    };
    part(sb.up, STOCK_PARTS.scrollUp, 'up');
    part(sb.down, STOCK_PARTS.scrollDown, 'down');
    const extra = Math.max(0, this.items.length - rows);
    const th = Math.min(sb.track.height, sb.thumbHeight);
    const ty = sb.track.y + (extra === 0 ? 0 : ((sb.track.height - th) * this.first) / extra);
    part({ x: sb.track.x, y: ty, width: sb.track.width, height: th }, STOCK_PARTS.thumb, 'thumb');
  }

  /** Scrolls so `index` shows the way the map list does after a selection (`revealTop`, MapUtil.cpp:971-982). */
  reveal(index: number): void {
    this.first = revealTop(this.first, index, this.visibleRows(), this.items.length);
    this.paint();
  }

  private scrollBy(n: number): void {
    const next = Math.max(0, Math.min(Math.max(0, this.items.length - this.visibleRows()), this.first + n));
    if (next !== this.first) { this.first = next; this.paint(); }
  }

  private rowHeight(): number { return Math.max(8, Math.round(this.view.font(this.w).px * 1.25)); }
  visibleRows(): number { return Math.max(1, Math.floor((this.box.height - 4) / this.rowHeight())); }

  private pickRow(ev: PointerEvent): void {
    const r = this.el.getBoundingClientRect();
    const sb = this.scrollBar();
    if (sb !== null && ev.clientX - r.left >= sb.x) {
      const y = ev.clientY - r.top;
      if (y < sb.track.y) this.scrollBy(-1);
      else if (y >= sb.down.y) this.scrollBy(1);
      else this.scrollBy(y < sb.track.y + sb.track.height / 2 ? -this.visibleRows() : this.visibleRows());
      return;
    }
    const row = this.first + Math.floor((ev.clientY - r.top - 2) / this.rowHeight());
    if (row >= 0 && row < this.items.length) { this.selected = row; this.onSelect?.(row); this.paint(); }
  }

  /** Arrow keys on a focused list. */
  key(k: string): void {
    if (this.w.gadget !== 'list' || this.items.length === 0) return;
    const next = listKey(this.selected, this.items.length, k, this.visibleRows());
    if (next !== this.selected) { this.selected = next; this.first = scrollToShow(this.first, next, this.visibleRows(), this.items.length); this.onSelect?.(next); this.paint(); }
  }

  /** Redraws the window's own content (not its children) when anything it shows changed. */
  paint(): void {
    const el = this.el;
    el.hidden = this.hidden;
    el.classList.toggle('input', this.takesInput);
    el.classList.toggle('disabled', !this.state.enabled);
    if (this.tooltip !== null) el.title = this.tooltip; else el.removeAttribute('title');
    if (this.custom) return;
    // a USER window, static text or progress bar never lights up under the pointer (`HILITE_GADGETS`)
    const ds = drawStateFor(this.w.gadget, this.state);
    const key = JSON.stringify([this.box, ds, this.state, this.text, this.image, this.overlay, this.tone, this.clock, this.border, this.corner, this.overImage, this.textColor, this.items, this.selected, this.first, this.open, this.value, this.progress, this.noDraw, this.view.growth, this.view.artGen]);
    if (key === this.painted) return;
    this.painted = key;
    const kids = [...el.children].filter((c) => (c as HTMLElement).classList.contains('wnd-w'));
    el.replaceChildren();
    if (!this.noDraw && !this.w.status.includes('seeThru')) this.draw(ds);
    el.append(...kids);
  }

  /** The window's draw, by gadget (EA's W3D gadget draws). */
  private draw(ds: DrawState): void {
    const v = this.view;
    const w = this.w;
    switch (w.gadget) {
      case 'button': {
        const imageDraw = w.status.includes('image');
        const look = buttonLook<Exclude<WndImage, string | null | undefined>>(w.draw, this.state, this.overlay ? { overlay: true, image: this.image ?? null, imageDraw } : this.image !== undefined ? { image: this.image, imageDraw } : { imageDraw });
        if (look.kind === 'three') v.threePart(this.el, look.left, look.middle, look.right, this.box);
        else if (look.kind === 'one') {
          const c = v.imageFill(this.el, look.image);
          // overlay states (W3DPushButton.cpp:381-399): disabled draws grey, unless NOT_READY (a clock runs: colour) or ALWAYS_COLOR (can't afford: dimmed)
          if (c !== null) toneOf(c, !look.grey ? this.tone : this.clock !== null ? 'color' : this.tone === 'dim' ? 'dim' : 'grey');
        }
        else if (look.kind === 'color') v.colorFill(this.el, look.fill, look.border);
        if (this.overImage !== null) v.imageFill(this.el, this.overImage);
        if (this.text !== null || w.label !== null) v.text(this.el, this, this.labelOf(), ds, 'center');
        if (this.clock !== null) v.clock(this.el, this.clock, this.clockColor);
        if (this.overlay && this.state.enabled) {
          if (this.state.pushed || this.state.checked) v.imageFill(this.el, 'Cameo_push');
          else if (this.state.hover) v.imageFill(this.el, 'Cameo_hilited');
        }
        if (this.border !== null) v.outline(this.el, this.border);
        if (this.corner !== null) v.corner(this.el, this.corner, this);
        return;
      }
      case 'checkbox': {
        const img = checkBoxImage(w.draw, this.state);
        const side = Math.max(1, this.box.height - 6 * v.t.sy);
        if (img !== null) v.imageAt(this.el, img, 0, 3 * v.t.sy, side, side);
        v.text(this.el, this, this.labelOf(), ds, 'left', side + 4 * v.t.sx);
        return;
      }
      case 'radio': {
        const parts = radioImages(w.draw, this.state);
        if (parts !== null) v.threePart(this.el, parts[0], parts[1], parts[2], this.box);
        else v.colorFill(this.el, w.draw[ds][0]?.color ?? null, w.draw[ds][0]?.border ?? null);
        v.text(this.el, this, this.labelOf(), ds, 'center');
        return;
      }
      case 'text': {
        this.defaultFill(ds);
        const centered = w.data?.kind === 'text' ? w.data.centered : false;
        v.text(this.el, this, this.labelOf(), ds, centered ? 'center' : 'left', 7 * v.t.sx, true);
        return;
      }
      case 'progress': {
        const back = [w.draw[ds][0]?.image, w.draw[ds][1]?.image, w.draw[ds][2]?.image];
        if (back[0] && back[1] && back[2]) v.threePart(this.el, back[0], back[2], back[1], this.box);
        else v.colorFill(this.el, w.draw[ds][0]?.color ?? null, w.draw[ds][0]?.border ?? null);
        const fill = progressWidth(this.box.width, this.progress);
        if (fill > 0) {
          // a view may set the bar's centre image (the load screen's house-colour bar, `LoadingBar_ProgressCenter<colour>`)
          const own = typeof this.image === 'string' && v.art.has(this.image) ? this.image : null;
          const bar = own ?? w.draw[ds][6]?.image ?? null;
          const host = div('wnd-bar');
          host.style.width = `${fill}px`;
          this.el.append(host);
          if (bar !== null && v.art.has(bar)) v.imageFill(host, bar);
          else host.style.background = css(w.draw[ds][4]?.color ?? [255, 255, 255, 255]);
        }
        return;
      }
      case 'slider': {
        const data = w.data?.kind === 'slider' ? w.data : { min: 0, max: 100 };
        const fillImg = w.draw.disabled[0]?.image ?? null;
        const blankImg = w.draw.disabled[1]?.image ?? null;
        const hiImg = w.draw.hilite[0]?.image ?? null;
        const natural = v.art.crop(fillImg)?.width ?? 8;
        const b = sliderBoxes(this.box.width, natural * v.t.sx, this.value, data.min, data.max);
        const bw = Math.max(1, Math.floor(natural * v.t.sx));
        for (let i = 0; i < b.boxes; i++) {
          const x = b.inset + i * b.step;
          if (this.state.hover && hiImg !== null) v.imageAt(this.el, hiImg, x - b.step / 2, bw / 3, bw + 2, bw + 2);
          const img = i < b.filled ? fillImg : blankImg;
          if (img !== null && v.art.has(img)) v.imageAt(this.el, img, x, 0, bw, bw);
          else { const sq = div('wnd-sq'); Object.assign(sq.style, { left: `${x}px`, top: '0px', width: `${bw}px`, height: `${bw}px`, background: i < b.filled ? '#c8ff0c' : 'rgba(255,255,255,0.18)' }); this.el.append(sq); }
        }
        return;
      }
      case 'entry': {
        const parts = STOCK_PARTS.entry[ds];
        if (v.art.has(parts[0])) v.threePart(this.el, parts[0], parts[2], parts[1], this.box);
        else v.colorFill(this.el, w.draw[ds][0]?.color ?? null, w.draw[ds][0]?.border ?? null);
        v.text(this.el, this, { text: this.text ?? '', hotkey: null, hotkeyIndex: -1 }, ds, 'left', 6 * v.t.sx);
        return;
      }
      case 'combo': {
        const parts = STOCK_PARTS.entry[ds];
        const dd = this.box.height;
        const field = div('wnd-part');
        Object.assign(field.style, { left: '0px', top: '0px', width: `${Math.max(1, this.box.width - dd)}px`, height: `${this.box.height}px` });
        this.el.append(field);
        if (v.art.has(parts[0])) v.threePart(field, parts[0], parts[2], parts[1], { ...this.box, width: this.box.width - dd });
        else v.colorFill(field, [0, 0, 0, 200], w.draw[ds][0]?.border ?? [47, 55, 168, 255]);
        const item = this.items[this.selected];
        v.text(field, this, { text: this.text ?? item?.cells[0] ?? '', hotkey: null, hotkeyIndex: -1 }, ds, 'left', 6 * v.t.sx, false, item?.color ?? null);
        const btn = div('wnd-part wnd-dropdown');
        Object.assign(btn.style, { left: `${this.box.width - dd}px`, top: '0px', width: `${dd}px`, height: `${dd}px` });
        this.el.append(btn);
        const img = !this.state.enabled ? STOCK_PARTS.dropDown.disabled : this.open ? STOCK_PARTS.dropDown.pushed : this.state.hover ? STOCK_PARTS.dropDown.hilite : STOCK_PARTS.dropDown.enabled;
        if (v.art.has(img)) v.imageFill(btn, img);
        else btn.classList.add('wnd-arrow');
        return;
      }
      case 'list': {
        const back = w.draw.enabled[0]?.image ?? STOCK_PARTS.listBack;
        if (v.art.has(back)) v.imageFill(this.el, back);
        else v.colorFill(this.el, w.draw.enabled[0]?.color ?? [0, 0, 0, 255], w.draw.enabled[0]?.border ?? null);
        const rh = this.rowHeight();
        const rows = this.visibleRows();
        // GameWindowManager.cpp:2215-2250: one column is the width less the scroll bar and 2; several columns are percentages of the width less the scroll bar
        const sb = this.scrollBar();
        const inner = this.box.width - (sb === null ? 0 : sb.width);
        const widths = w.data?.kind === 'list'
          ? listColumnWidths(w.rect[2], w.data.columns, w.data.columnWidths, sb === null ? 0 : sb.creationWidth).map((c) => c * v.t.sx)
          : [this.box.width];
        for (let r = 0; r < rows; r++) {
          const i = this.first + r;
          const item = this.items[i];
          if (item === undefined) break;
          const row = div('wnd-row');
          Object.assign(row.style, { top: `${2 + r * rh}px`, height: `${rh}px`, width: `${inner}px` });
          if (i === this.selected) {
            const hl = STOCK_PARTS.rowSelected;
            if (v.art.has(hl[0])) v.threePart(row, hl[0], hl[2], hl[1], { x: 0, y: 0, width: inner, height: rh });
            else row.classList.add('sel');
          }
          let x = 4 * v.t.sx;
          item.cells.forEach((cell, c) => {
            const t = v.textSpan(cell, this.w, ds, item.color ?? null);
            Object.assign(t.style, { left: `${x}px`, width: `${(widths[c] ?? this.box.width) - 4}px` });
            row.append(t);
            x += widths[c] ?? 0;
          });
          this.el.append(row);
        }
        if (sb !== null) this.drawScrollBar(sb, rows);
        return;
      }
      default:
        this.defaultFill(ds);
    }
  }

  /** `W3DGameWinDefaultDraw`: the state's image when `image` is in the status, else its colour inside its one-pixel border. */
  private defaultFill(ds: DrawState): void {
    const w = this.w;
    if (w.status.includes('image') || this.image !== undefined) {
      const name = this.image !== undefined ? this.image : (w.draw[ds][0]?.image ?? w.draw.enabled[0]?.image ?? null);
      if (name !== null) { const c = this.view.imageFill(this.el, name); if (c !== null) toneOf(c, this.tone); }
      return;
    }
    const d = w.draw[ds][0];
    if (w.gadget === 'user' || w.gadget === 'track') this.view.colorFill(this.el, d?.color ?? null, d?.border ?? null);
  }

  labelOf(): Label {
    if (this.text !== null) return { text: this.text.replace(/&(?!&)/g, '').replace(/&&/g, '&'), hotkey: null, hotkeyIndex: -1 };
    return this.view.art.label(this.w.label);
  }
}

function toneOf(c: HTMLElement, tone: CameoTone): void {
  if (tone === 'grey') c.classList.add('wnd-grey');
  else if (tone === 'dim') c.classList.add('wnd-dim');
}

export interface RenderOptions { mode?: UiScaleMode; anchor?: UiAnchor; art?: WndArt; audioUnlock?: () => void }

/** A rendered layout: one element per window, laid out for a screen. */
export class WndLayoutView implements WndView {
  readonly root: HTMLDivElement;
  readonly windows: WndWindow[];
  private readonly roles: Map<string, number>;
  art: WndArt;
  t: UiTransform = { sx: 1, sy: 1, ox: 0, oy: 0 };
  growth = 1;
  private lastScreen: { width: number; height: number } | null = null;
  artGen = 0;
  mode: UiScaleMode;
  anchor: UiAnchor;
  private comboList: HTMLDivElement | null = null;
  private comboOwner: WndWindow | null = null;
  onHover: ((w: WndWindow, on: boolean) => void) | null = null;
  /** Where a creation rectangle goes on the screen; `boxOf` unless a view moves its windows apart (the control bar on a wide screen, barLook.ts `wideBox`). */
  place: ((rect: readonly [number, number, number, number], t: UiTransform) => UiBox) | null = null;
  private readonly audioUnlock: (() => void) | undefined;

  constructor(parent: HTMLElement, readonly layout: UiLayoutV0, opts: RenderOptions = {}) {
    this.mode = opts.mode ?? 'fit';
    this.anchor = opts.anchor ?? CENTERED;
    this.art = opts.art ?? new WndArt(null, null, null);
    this.audioUnlock = opts.audioUnlock;
    this.root = div('wnd-layout');
    this.root.dataset.layout = layout.id;
    this.windows = layout.windows.map((w, i) => new WndWindow(this, i, w));
    this.roles = rolesOf(layout);
    for (const win of this.windows) {
      const p = win.w.parent === null ? undefined : this.windows[win.w.parent];
      (p?.el ?? this.root).append(win.el);
    }
    parent.append(this.root);
  }

  byRole(role: string): WndWindow | null {
    const i = this.roles.get(role);
    return i === undefined ? null : (this.windows[i] ?? null);
  }

  /** Lays every window out for a screen of CSS pixels and repaints what changed. */
  layoutFor(screen: { width: number; height: number }): void {
    this.lastScreen = screen;
    this.t = layoutTransform(this.layout.creationRes, screen, this.mode, this.anchor);
    this.growth = fontGrowth(this.t, this.art.fonts?.resolutionFontAdjustment ?? 0.7);
    Object.assign(this.root.style, { width: `${screen.width}px`, height: `${screen.height}px` });
    for (const win of this.windows) {
      const box = this.boxOf(win.rectOverride ?? win.w.rect);
      win.box = box;
      const parent = win.w.parent === null ? null : this.windows[win.w.parent];
      const px = parent?.box.x ?? 0;
      const py = parent?.box.y ?? 0;
      Object.assign(win.el.style, { left: `${box.x - px}px`, top: `${box.y - py}px`, width: `${box.width}px`, height: `${box.height}px` });
    }
    // parents first so a child's box is relative to a laid-out parent
    for (const win of this.windows) win.paint();
  }

  /** Moves a window to a creation rectangle (null puts it back) and lays the view out again; does nothing when the rectangle is already in force. */
  moveWindow(win: WndWindow, rect: readonly [number, number, number, number] | null): void {
    const was = win.rectOverride;
    if (was === rect || (was !== null && rect !== null && was.every((v, i) => v === rect[i]))) return;
    win.rectOverride = rect;
    if (this.lastScreen !== null) this.layoutFor(this.lastScreen);
  }

  /** The screen box of a creation rectangle of this layout. */
  boxOf(rect: readonly [number, number, number, number]): UiBox { return this.place?.(rect, this.t) ?? boxOf(rect, this.t); }

  setArt(art: WndArt): void { this.art = art; this.artGen++; for (const w of this.windows) w.paint(); }
  repaint(): void { for (const w of this.windows) w.paint(); }

  hover(w: WndWindow, on: boolean): void { this.onHover?.(w, on); }
  unlockAudio(): void { this.audioUnlock?.(); }

  font(w: UiWindowV0): ReturnType<WndArt['font']> { return this.art.font(w.font, this.growth); }

  // ---- drawing primitives ----

  /** An image stretched over a host element (EA `winDrawImage` to the window's rectangle). */
  imageFill(host: HTMLElement, name: WndImage): HTMLCanvasElement | null {
    const c = this.art.canvas(name);
    if (c === null) return null;
    c.classList.add('wnd-img');
    host.append(c);
    return c;
  }

  imageAt(host: HTMLElement, name: WndImage, x: number, y: number, w: number, h: number): HTMLCanvasElement | null {
    const c = this.art.canvas(name);
    if (c === null) return null;
    c.classList.add('wnd-img', 'at');
    Object.assign(c.style, { left: `${Math.round(x)}px`, top: `${Math.round(y)}px`, width: `${Math.max(1, Math.round(w))}px`, height: `${Math.max(1, Math.round(h))}px` });
    host.append(c);
    return c;
  }

  /** EA's three-part draw: the ends at their own width (times the layout scale), the middle across the rest. */
  threePart(host: HTMLElement, left: string, middle: string, right: string, box: UiBox): void {
    const lw = (this.art.crop(left)?.width ?? 0) * this.t.sx;
    const rw = (this.art.crop(right)?.width ?? 0) * this.t.sx;
    if (lw + rw >= box.width) {
      this.imageAt(host, left, 0, 0, box.width / 2, box.height);
      this.imageAt(host, right, box.width / 2, 0, box.width / 2, box.height);
      return;
    }
    this.imageAt(host, middle, lw, 0, box.width - lw - rw, box.height);
    this.imageAt(host, left, 0, 0, lw, box.height);
    this.imageAt(host, right, box.width - rw, 0, rw, box.height);
  }

  colorFill(host: HTMLElement, fill: UiRgbaV0 | null, border: UiRgbaV0 | null): void {
    if (!visible(fill) && !visible(border)) return;
    const d = div('wnd-fill');
    if (visible(fill)) d.style.background = css(fill);
    if (visible(border)) d.style.border = `1px solid ${css(border)}`;
    host.append(d);
  }

  /** EA's one-pixel border just outside a button (`drawOpenRect(x - 1, y - 1, w + 2, h + 2)`). */
  outline(host: HTMLElement, c: UiRgbaV0): void {
    const d = div('wnd-outline');
    d.style.borderColor = css(c);
    host.append(d);
  }

  /** The inverse rect clock over the part not done (`drawRemainingRectClock`), sweeping clockwise from twelve o'clock. */
  clock(host: HTMLElement, percent: number, color: UiRgbaV0): void {
    const d = div('wnd-clock');
    const deg = Math.max(0, Math.min(100, percent)) * 3.6;
    d.style.background = `conic-gradient(transparent 0deg ${deg.toFixed(1)}deg, ${css(color)} ${deg.toFixed(1)}deg 360deg)`;
    host.append(d);
  }

  /** A small count or badge in a button's corner (queued units, the GLA toggle badges). */
  corner(host: HTMLElement, text: string, w: WndWindow): void {
    const t = this.textSpan(text, w.w, 'enabled', [255, 255, 255, 255]);
    t.classList.add('wnd-corner');
    host.append(t);
  }

  /** A text span in the window's font and the state's colours (EA draws the drop colour one pixel down-right). */
  textSpan(text: string, w: UiWindowV0, ds: DrawState, override: UiRgbaV0 | null = null): HTMLSpanElement {
    const f = this.font(w);
    const { color, drop } = textColorOf(w.textColors, ds);
    const span = document.createElement('span');
    span.className = 'wnd-text';
    span.textContent = text;
    span.style.font = `${f.weight} ${f.px.toFixed(2)}px ${f.family}`;
    span.style.color = css(override ?? color ?? [255, 255, 255, 255]);
    if (drop !== null) span.style.textShadow = `1px 1px 0 ${css(drop)}`;
    if (f.scaleX !== 1) span.style.setProperty('--sx', f.scaleX.toFixed(4));
    return span;
  }

  /** A window's text: centred (buttons, centred static text) or from the left margin, wrapped to the width less 10 (static text), vertically centred. */
  text(host: HTMLElement, win: WndWindow, label: Label, ds: DrawState, align: 'center' | 'left', margin = 0, wrap = false, override: UiRgbaV0 | null = null): void {
    if (label.text === '') return;
    const box = div(`wnd-textbox ${align}${wrap || win.w.status.includes('wrapCentered') ? ' wrap' : ''}`);
    const span = this.textSpan(label.text, win.w, ds, override ?? win.textColor);
    if (label.hotkeyIndex >= 0 && win.w.status.includes('hotkeyText')) {
      const t = label.text;
      span.textContent = '';
      const u = document.createElement('span');
      u.className = 'wnd-hotkey';
      u.textContent = t.charAt(label.hotkeyIndex);
      span.append(t.slice(0, label.hotkeyIndex), u, t.slice(label.hotkeyIndex + 1));
    }
    box.style.paddingLeft = align === 'left' ? `${Math.round(margin)}px` : '0px';
    if (wrap) box.style.paddingRight = `${Math.round(10 * this.t.sx - margin > 0 ? 10 * this.t.sx - margin : 0)}px`;
    box.append(span);
    host.append(box);
  }

  // ---- combo box list ----

  toggleCombo(w: WndWindow): void {
    if (this.comboOwner === w) { this.closeCombo(); return; }
    this.closeCombo();
    if (w.items.length === 0) return;
    w.open = true;
    w.paint();
    this.comboOwner = w;
    const list = div('wnd-combo-list');
    const maxShown = w.w.data?.kind === 'combo' && w.w.data.maxDisplay > 0 ? w.w.data.maxDisplay : 8;
    const rh = Math.round(w.box.height);
    const shown = Math.min(maxShown, w.items.length);
    const below = w.box.y + w.box.height + shown * rh <= window.innerHeight;
    Object.assign(list.style, { left: `${w.box.x}px`, top: `${below ? w.box.y + w.box.height : w.box.y - shown * rh}px`, width: `${w.box.width}px`, maxHeight: `${shown * rh}px` });
    w.items.forEach((item, i) => {
      const row = div(`wnd-combo-row${i === w.selected ? ' sel' : ''}`);
      row.style.height = `${rh}px`;
      const t = this.textSpan(item.cells[0] ?? '', w.w, 'enabled', item.color ?? null);
      row.append(t);
      row.addEventListener('pointerdown', (ev) => { ev.stopPropagation(); this.closeCombo(); w.selected = i; w.onSelect?.(i); w.paint(); });
      row.addEventListener('pointerenter', () => row.classList.add('hi'));
      row.addEventListener('pointerleave', () => row.classList.remove('hi'));
      list.append(row);
    });
    this.root.append(list);
    this.comboList = list;
    const away = (ev: PointerEvent): void => { if (!list.contains(ev.target as Node) && !w.el.contains(ev.target as Node)) this.closeCombo(); };
    window.addEventListener('pointerdown', away, { capture: true, once: true });
  }

  closeCombo(): void {
    this.comboList?.remove();
    this.comboList = null;
    if (this.comboOwner !== null) { this.comboOwner.open = false; this.comboOwner.paint(); }
    this.comboOwner = null;
  }

  show(on: boolean): void { this.root.hidden = !on; if (!on) this.closeCombo(); }
  get shown(): boolean { return !this.root.hidden; }

  dispose(): void { this.closeCombo(); this.root.remove(); }
}

/** Renders a layout into `parent` (the generic draw of every window), laid out for the window's size. */
export function renderLayout(parent: HTMLElement, layout: UiLayoutV0, opts: RenderOptions = {}): WndLayoutView {
  const v = new WndLayoutView(parent, layout, opts);
  v.layoutFor({ width: window.innerWidth, height: window.innerHeight });
  return v;
}

/** The view `UiHost` mounts in `?ui=wnd` mode: the original control bar and shell (`ui.ts`). Loaded lazily so `?ui=html` never pays for it. */
export function mountWndUi(host: UiHost): UiView {
  let view: UiView | null = null;
  let disposed = false;
  void import('./ui').then((m) => { if (!disposed) view = m.createWndUi(host); }).catch((e: unknown) => console.error('wnd ui:', e));
  return {
    frame: (state, dt) => view?.frame(state, dt),
    dispose: () => { disposed = true; view?.dispose(); },
  };
}
