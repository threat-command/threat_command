// The mod app's DOM helpers: an element builder (the editor's `h()` shape), its icons, and a few controls every screen uses. Plain DOM, no framework
// (decision MOD-D2). Menus are in-page (`menus.ts`), never native.
import { ICONS } from './icons';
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
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
  for (const c of kids) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

const SVG = 'http://www.w3.org/2000/svg';

/** An icon from the set, drawn in the text colour; decorative (the control carries the words). */
export function icon(name: IconName, cls = ''): SVGSVGElement {
  const def: { d: string; fill?: string } = ICONS[name];
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', `md-icon${cls ? ` ${cls}` : ''}`);
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  if (def.d) { const p = document.createElementNS(SVG, 'path'); p.setAttribute('d', def.d); svg.append(p); }
  if (def.fill) { const p = document.createElementNS(SVG, 'path'); p.setAttribute('d', def.fill); p.setAttribute('class', 'md-fill'); svg.append(p); }
  return svg;
}

export interface BtnOpts {
  label?: string;
  icon?: IconName;
  /** CSS modifiers after `md-btn` (`primary`, `danger`, `on`, `sm` ...). */
  cls?: string;
  title?: string;
  /** The words for a screen reader when the label is hidden at narrow widths or absent. */
  aria?: string;
  /** `data-act`: the name a walkthrough finds the button by. */
  act?: string;
  disabled?: boolean;
  pressed?: boolean;
  /** Wrap the label so CSS can hide it at narrow widths (`md-lbl`, `md-lbl-opt`, `md-lbl-small`). */
  labelCls?: string;
  onClick?: (e: MouseEvent) => void;
  extra?: Child;
}

export function btn(o: BtnOpts): HTMLButtonElement {
  const b = h('button', {
    type: 'button', class: `md-btn${o.cls ? ` ${o.cls}` : ''}`, title: o.title, 'aria-label': o.aria, 'data-act': o.act, disabled: o.disabled === true,
    'aria-pressed': o.pressed === undefined ? undefined : String(o.pressed),
  });
  if (o.icon) b.append(icon(o.icon));
  if (o.label) b.append(o.labelCls ? h('span', { class: o.labelCls, text: o.label }) : document.createTextNode(o.label));
  if (o.extra) b.append(o.extra);
  if (o.onClick) b.addEventListener('click', (e) => o.onClick?.(e as MouseEvent));
  return b;
}

export function iconBtn(name: IconName, label: string, onClick: (e: MouseEvent) => void, cls = 'md-iconbtn', act?: string): HTMLButtonElement {
  const b = h('button', { type: 'button', class: cls, 'aria-label': label, title: label, 'data-act': act });
  b.append(icon(name));
  b.addEventListener('click', (e) => onClick(e as MouseEvent));
  return b;
}

/** Forge's square check button, as a real checkbox for assistive tech (`aria-checked` can be `mixed`). Its label ("Select Airstrip") is its tooltip too. */
export function checkBox(state: boolean | 'mixed', label: string, onClick: (e: MouseEvent) => void, accent = false): HTMLButtonElement {
  const b = h('button', {
    type: 'button', role: 'checkbox', 'aria-checked': state === 'mixed' ? 'mixed' : String(state), 'aria-label': label, title: label,
    class: `md-check${accent ? ' accent' : ''}${state === true ? ' on' : state === 'mixed' ? ' some' : ''}`,
  });
  if (state === true) b.append(icon('check'));
  b.addEventListener('click', (e) => { e.stopPropagation(); onClick(e as MouseEvent); });
  return b;
}

/** A switch. `title` is its tooltip (what turning it on does); the label and whether it is on when absent. */
export function toggle(on: boolean, label: string, onChange: (next: boolean) => void, act?: string, title?: string): HTMLButtonElement {
  const b = h('button', { type: 'button', role: 'switch', 'aria-checked': String(on), 'aria-label': label, title: title ?? `${label}: ${on ? 'on' : 'off'}`, class: `md-toggle${on ? ' on' : ''}`, 'data-act': act });
  b.addEventListener('click', () => onChange(!on));
  return b;
}

/** Replaces an element's children. */
export function fill(el: Element, ...kids: Child[]): void {
  el.replaceChildren(...kids.filter((k): k is Node | string => k !== null && k !== undefined && k !== false));
}

/** "2h ago", "yesterday", "3d ago", or the date: History and the profile cards. */
export function ago(iso: string, now = Date.now()): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 45) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const hr = Math.round(m / 60);
  if (hr < 24) return `${hr}h ago`;
  const d = Math.round(hr / 24);
  if (d === 1) return 'yesterday';
  if (d < 14) return `${d}d ago`;
  return new Date(t).toISOString().slice(0, 10);
}

/** Puts a text file in the player's downloads (Export). */
export function download(name: string, text: string, type = 'application/json'): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
