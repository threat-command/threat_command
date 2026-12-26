// Small DOM helpers and controls for the editor's screens (MK-9): an element builder, buttons, segmented choices, sliders with a typed value, switches, outline tags and a menu
// that is ours (never a native <select>, whose macOS menu blocks the browser for automation and looks foreign in a game). Every control takes its look from editor.css.
import { icon } from './icons';
import type { IconName } from './icons';

export type Child = Node | string | null | undefined | false;
type AttrValue = string | number | boolean | null | undefined | ((e: Event) => void);

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, AttrValue> = {}, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'text') el.textContent = String(v);
    else if (k === 'class') el.className = String(v);
    else if (k === 'value') (el as unknown as HTMLInputElement).value = String(v);
    else if (k === 'checked') (el as unknown as HTMLInputElement).checked = v === true;
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
  append(el, kids);
  return el;
}

export function append(el: Element, kids: Child[]): void {
  for (const k of kids) if (k !== null && k !== undefined && k !== false) el.append(k);
}

export interface ButtonOpts {
  label?: string;
  icon?: IconName;
  kind?: 'default' | 'primary' | 'ghost' | 'danger' | 'tool' | 'rail';
  /** The icon after the label (a menu button's chevron). */
  iconEnd?: boolean;
  /** `data-act`, the name a walkthrough finds the button by. */
  act?: string;
  /** What the button does, shown as its tooltip (ui/tooltip.ts) and read as its name when it has no label. */
  title?: string;
  /** The key that does the same, shown in the tooltip (`Esc`, `Ctrl+S`; `A or B` for two). */
  key?: string;
  disabled?: boolean;
  pressed?: boolean;
  size?: 'sm' | 'md';
  attrs?: Record<string, AttrValue>;
  onClick?: (e: MouseEvent) => void;
}

export function button(o: ButtonOpts): HTMLButtonElement {
  const cls = ['ed-btn', `ed-btn--${o.kind ?? 'default'}`, o.size === 'sm' ? 'ed-btn--sm' : '', o.label === undefined ? 'ed-btn--icon' : ''].filter(Boolean).join(' ');
  const b = h('button', { type: 'button', class: cls, 'data-act': o.act, title: o.title, 'data-key': o.key, 'aria-label': o.label === undefined ? o.title : undefined, disabled: o.disabled === true, ...(o.attrs ?? {}) });
  if (o.pressed !== undefined) b.setAttribute('aria-pressed', String(o.pressed));
  if (o.icon !== undefined && o.iconEnd !== true) b.append(icon(o.icon, o.kind === 'rail' ? 20 : 18));
  if (o.label !== undefined) b.append(h('span', { class: 'ed-btn__label', text: o.label }));
  if (o.icon !== undefined && o.iconEnd === true) b.append(icon(o.icon, 16));
  if (o.onClick !== undefined) { const fn = o.onClick; b.addEventListener('click', (e) => { if (!b.disabled) fn(e); }); }
  return b;
}

export function setPressed(b: HTMLElement, on: boolean): void { b.setAttribute('aria-pressed', String(on)); }

/** A row of choices, one selected (`role=radiogroup`). */
export function segmented<T extends string | number | null>(o: {
  name: string; value: T; options: readonly { value: T; label: string; icon?: IconName; title?: string; color?: string; disabled?: boolean }[]; onChange: (v: T) => void; attr?: string; compact?: boolean; grid?: boolean; label?: string;
}): { el: HTMLElement; set(v: T): void } {
  const el = h('div', { class: `ed-seg${o.compact === true ? ' ed-seg--compact' : ''}${o.grid === true ? ' ed-seg--grid' : ''}`, role: 'radiogroup', 'aria-label': o.label ?? o.name });
  const items = o.options.map((opt) => {
    const b = h('button', { type: 'button', class: 'ed-seg__item', role: 'radio', title: opt.title, disabled: opt.disabled, [o.attr ?? 'data-opt']: o.name, 'data-value': String(opt.value) });
    if (opt.color !== undefined) b.append(h('span', { class: 'ed-swatch-dot', style: `background:${opt.color}` }));
    if (opt.icon !== undefined) b.append(icon(opt.icon, 16));
    if (opt.label !== '') b.append(h('span', { text: opt.label }));
    else if (opt.title !== undefined) b.setAttribute('aria-label', opt.title);
    b.addEventListener('click', () => o.onChange(opt.value));
    el.append(b);
    return [opt.value, b] as const;
  });
  const set = (v: T): void => { for (const [val, b] of items) { const on = val === v; b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; } };
  set(o.value);
  return { el, set };
}

/** A labelled slider with its value shown and typeable. `scale` maps the stored value to the shown one (a width shown as twice the stored half width). */
export function slider(o: {
  key: string; label: string; min: number; max: number; step: number; value: number; unit?: string; onInput: (v: number) => void; scale?: number; hint?: string;
}): { el: HTMLElement; set(v: number): void } {
  const k = o.scale ?? 1;
  const id = `ed-f-${o.key}-${Math.random().toString(36).slice(2, 7)}`;
  const range = h('input', { type: 'range', class: 'ed-range', id, min: o.min, max: o.max, step: o.step, 'data-opt': o.key, 'aria-label': o.label });
  const num = h('input', { type: 'text', class: 'ed-num', inputmode: 'decimal', 'data-opt-value': o.key, 'aria-label': `${o.label} value` });
  const fill = (v: number): void => { const t = (Math.min(o.max, Math.max(o.min, v)) - o.min) / (o.max - o.min || 1); range.style.setProperty('--ed-fill', `${(t * 100).toFixed(1)}%`); };
  const show = (shown: number): string => (Number.isInteger(o.step) ? String(Math.round(shown)) : String(Math.round(shown * 100) / 100));
  range.addEventListener('input', () => { const v = Number(range.value); num.value = show(v); fill(v); o.onInput(v / k); });
  const commit = (): void => {
    const v = Number(num.value.replace(',', '.'));
    if (!Number.isFinite(v)) { num.value = show(Number(range.value)); return; }
    const c = Math.min(o.max, Math.max(o.min, v));
    range.value = String(c); num.value = show(c); fill(c); o.onInput(c / k);
  };
  num.addEventListener('change', commit);
  num.addEventListener('keydown', (e) => { if (e.key === 'Enter') { commit(); num.blur(); } if (e.key === 'Escape') { num.value = show(Number(range.value)); num.blur(); } });
  const el = h('div', { class: 'ed-field ed-field--slider' },
    h('div', { class: 'ed-field__head' }, h('label', { class: 'ed-field__label', for: id, text: o.label }), h('span', { class: 'ed-num-wrap' }, num, o.unit === undefined ? null : h('span', { class: 'ed-unit', text: o.unit }))),
    range, o.hint === undefined ? null : h('p', { class: 'ed-hint', text: o.hint }));
  const set = (v: number): void => {
    const shown = v * k;
    if (document.activeElement !== range) range.value = String(shown);
    if (document.activeElement !== num) num.value = show(shown);
    fill(shown);
  };
  set(o.value);
  return { el, set };
}

/** An on / off switch with its label. Its tooltip is `title`, else the hint under it. */
export function toggle(o: { key: string; label: string; on: boolean; onChange: (v: boolean) => void; hint?: string; title?: string }): { el: HTMLElement; set(v: boolean): void } {
  const b = h('button', { type: 'button', role: 'switch', class: 'ed-switch', 'data-opt': o.key, title: o.title ?? o.hint },h('span', { class: 'ed-switch__track' }, h('span', { class: 'ed-switch__thumb' })), h('span', { class: 'ed-switch__label', text: o.label }));
  b.addEventListener('click', () => o.onChange(b.getAttribute('aria-checked') !== 'true'));
  const el = o.hint === undefined ? b : h('div', { class: 'ed-field' }, b, h('p', { class: 'ed-hint', text: o.hint }));
  const set = (v: boolean): void => { b.setAttribute('aria-checked', String(v)); };
  set(o.on);
  return { el, set };
}

export function field(label: string, control: Node, hint?: string): HTMLElement {
  return h('div', { class: 'ed-field' }, h('div', { class: 'ed-field__label', text: label }), control, hint === undefined ? null : h('p', { class: 'ed-hint', text: hint }));
}

export type TagTone = 'ok' | 'warn' | 'error' | 'info' | 'muted';
/** A status tag: short upper-case text in a thin border of its colour. */
export function tag(text: string, tone: TagTone): HTMLElement { return h('span', { class: `ed-tag ed-tag--${tone}`, text }); }

/** `title`: what choosing it does (its tooltip); a disabled item shows its `reason` instead. */
export interface MenuItem { label: string; icon?: IconName; act?: string; title?: string; onSelect?: () => void; disabled?: boolean; reason?: string; danger?: boolean; checked?: boolean; separator?: boolean }

let openMenu: { close(): void } | null = null;

/** A menu under (or above) an anchor. Closes on a choice, a click outside, or Escape; arrow keys move between items. */
export function showMenu(anchor: HTMLElement, items: readonly MenuItem[], opts: { align?: 'start' | 'end'; up?: boolean; label?: string } = {}): { close(): void } {
  openMenu?.close();
  const list = h('div', { class: 'ed-menu', role: 'menu', 'aria-label': opts.label ?? 'Menu' });
  const buttons: HTMLButtonElement[] = [];
  for (const it of items) {
    if (it.separator === true) { list.append(h('div', { class: 'ed-menu__sep', role: 'separator' })); continue; }
    const b = h('button', { type: 'button', role: it.checked === undefined ? 'menuitem' : 'menuitemradio', class: `ed-menu__item${it.danger === true ? ' ed-menu__item--danger' : ''}`, 'data-act': it.act, disabled: it.disabled === true, title: it.disabled === true ? it.reason ?? it.title : it.title });
    if (it.checked !== undefined) b.setAttribute('aria-checked', String(it.checked));
    b.append(it.icon === undefined ? h('span', { class: 'ed-menu__icon' }) : icon(it.icon, 16), h('span', { class: 'ed-menu__label' }, it.label, it.disabled === true && it.reason !== undefined ? h('span', { class: 'ed-menu__reason', text: it.reason }) : null));
    b.addEventListener('click', () => { if (b.disabled) return; close(); it.onSelect?.(); });
    buttons.push(b);
    list.append(b);
  }
  document.body.append(list);
  const r = anchor.getBoundingClientRect();
  const lw = list.offsetWidth;
  const lh = list.offsetHeight;
  const left = opts.align === 'end' ? r.right - lw : r.left;
  list.style.left = `${Math.max(8, Math.min(window.innerWidth - lw - 8, left))}px`;
  list.style.top = `${opts.up === true ? Math.max(8, r.top - lh - 6) : Math.min(window.innerHeight - lh - 8, r.bottom + 6)}px`;
  anchor.setAttribute('aria-expanded', 'true');
  const onDown = (e: PointerEvent): void => { if (!list.contains(e.target as Node) && !anchor.contains(e.target as Node)) close(); };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(); anchor.focus(); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const live = buttons.filter((b) => !b.disabled);
      const i = live.indexOf(document.activeElement as HTMLButtonElement);
      live[(i + (e.key === 'ArrowDown' ? 1 : -1) + live.length) % live.length]?.focus();
    }
  };
  function close(): void {
    list.remove();
    anchor.setAttribute('aria-expanded', 'false');
    window.removeEventListener('pointerdown', onDown, true);
    window.removeEventListener('keydown', onKey, true);
    if (openMenu === handle) openMenu = null;
  }
  window.addEventListener('pointerdown', onDown, true);
  window.addEventListener('keydown', onKey, true);
  buttons.find((b) => !b.disabled)?.focus();
  const handle = { close };
  openMenu = handle;
  return handle;
}

/** Runs a render step only when its signature changed (the session emits on every pointer move). */
export class Sections {
  private readonly sigs = new Map<string, string>();
  when(name: string, sig: string, fn: () => void): void { if (this.sigs.get(name) !== sig) { this.sigs.set(name, sig); fn(); } }
  reset(name?: string): void { if (name === undefined) this.sigs.clear(); else this.sigs.delete(name); }
}

/** Hands bytes to the browser as a download named `name` (a `.tcmap`, a backup). The object URL lives long enough for a large file to be copied out. */
export function saveFile(name: string, bytes: Uint8Array, type = 'application/x-tar'): void {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
  const link = h('a', { href: url, download: name, hidden: true });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** A short-lived message at the bottom of the viewport. */
export function toast(root: HTMLElement, text: string, tone: 'info' | 'ok' | 'error' = 'info', ms = 3200): void {
  root.querySelector('.ed-toast')?.remove();
  const t = h('div', { class: `ed-toast ed-toast--${tone}`, role: tone === 'error' ? 'alert' : 'status', text });
  root.append(t);
  setTimeout(() => t.remove(), ms);
}
