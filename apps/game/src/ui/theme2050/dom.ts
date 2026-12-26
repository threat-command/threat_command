// The shell's DOM pieces (WP-4F). The controls are the map editor's own (`editor/ui/dom.ts`: buttons, segmented choices, sliders, switches and its menu, never a native <select>),
// so the shell and the editor are one family by construction; this file adds the shell's few own shapes: a screen frame, a big menu item, a corner-marked frame, a player swatch.
import { h } from '../../editor/ui/dom';
import type { Child } from '../../editor/ui/dom';
import { glyph } from './glyphs';
import type { GlyphName } from './glyphs';

export { h, button, segmented, slider, toggle, showMenu, field, tag } from '../../editor/ui/dom';
export type { Child, MenuItem } from '../../editor/ui/dom';

/** A full-screen shell page: a header with an optional back button and title, a body, and a footer of actions. */
export function screen(o: { id: string; title?: string; kicker?: string; back?: { label: string; onClick: () => void } | null; body: Child[]; actions?: Child[]; cls?: string }): HTMLElement {
  const back = o.back === undefined || o.back === null ? null : h('button', { type: 'button', class: 'sh-back', 'data-act': 'back', title: o.back.label, onclick: o.back.onClick }, glyph('back', 18), h('span', { text: o.back.label }));
  const head = o.title === undefined ? null : h('header', { class: 'sh-screen__head' },
    back,
    h('div', { class: 'sh-screen__titles' }, o.kicker === undefined ? null : h('div', { class: 'sh-kicker', text: o.kicker }), h('h1', { class: 'sh-title', text: o.title })),
    o.actions === undefined ? null : h('div', { class: 'sh-screen__actions' }, ...o.actions));
  const el = h('section', { class: `sh-screen ${o.cls ?? ''}`.trim(), id: o.id, hidden: true }, head, h('div', { class: 'sh-screen__body' }, ...o.body));
  return el;
}

/** A main-menu entry: a large label, a short line under it, the glyph, and the key that opens it. */
export function menuItem(o: { act: string; label: string; line: string; glyph: GlyphName; primary?: boolean; onClick: () => void }): HTMLButtonElement {
  return h('button', { type: 'button', class: `sh-mi${o.primary === true ? ' sh-mi--primary' : ''}`, 'data-act': o.act, title: o.line, onclick: o.onClick },
    h('span', { class: 'sh-mi__glyph' }, glyph(o.glyph, 22)),
    h('span', { class: 'sh-mi__text' }, h('span', { class: 'sh-mi__label', text: o.label }), h('span', { class: 'sh-mi__line', text: o.line })),
    h('span', { class: 'sh-mi__go', 'aria-hidden': 'true' }, glyph('back', 16)));
}

/** A frame with the theme's corner marks (the one ornament: the four corners of an optic's reticle), around a picture or a map. */
export function marked(cls: string, ...kids: Child[]): HTMLElement {
  return h('div', { class: `sh-marked ${cls}` }, ...kids, h('span', { class: 'sh-mark sh-mark--tl' }), h('span', { class: 'sh-mark sh-mark--tr' }), h('span', { class: 'sh-mark sh-mark--bl' }), h('span', { class: 'sh-mark sh-mark--br' }));
}

/** The mark of the guided first game in the lists of matches and saves: the same words its offer, its end line and the menu use. Null for every other game. */
export const GUIDED_TAG = 'Guided game';
export const guidedTag = (e: { readonly guided?: true }): HTMLElement | null => (e.guided === true ? h('span', { class: 'sh-tag', text: GUIDED_TAG }) : null);

/** A small square of a player colour (decorative; the colour's name is said beside it). */
export const swatch = (color: string): HTMLElement => h('span', { class: 'sh-swatch', style: `background:${color}`, 'aria-hidden': 'true' });

/** `title`: what choosing the item does, its tooltip (else its label and note). */
export interface PickItem { label: string; act: string; lead?: Node; note?: string; title?: string; checked: boolean; disabled?: boolean; onSelect: () => void }

let openPick: { close(): void } | null = null;

/**
 * A choice menu under an anchor, in the editor's menu style, whose items may lead with a swatch or an emblem (the editor's `showMenu` takes icon names only). Closes on a choice,
 * a click outside or Escape; the arrow keys move between items and the current one has the focus.
 */
export function pickMenu(anchor: HTMLElement, items: readonly PickItem[], label: string): { close(): void } {
  openPick?.close();
  const list = h('div', { class: 'ed-menu sh-pick', role: 'menu', 'aria-label': label });
  const buttons = items.map((it) => {
    const b = h('button', { type: 'button', role: 'menuitemradio', class: 'ed-menu__item', 'data-act': it.act, 'aria-checked': String(it.checked), disabled: it.disabled === true, title: it.title ?? (it.note === undefined ? it.label : `${it.label}: ${it.note}`) },
      it.lead ?? h('span', { class: 'ed-menu__icon' }), h('span', { class: 'ed-menu__label' }, it.label, it.note === undefined ? null : h('span', { class: 'ed-menu__reason', text: it.note })));
    b.addEventListener('click', () => { if (b.disabled) return; close(); it.onSelect(); anchor.focus({ preventScroll: true }); });
    list.append(b);
    return b;
  });
  document.body.append(list);
  const r = anchor.getBoundingClientRect();
  const lw = list.offsetWidth;
  const lh = list.offsetHeight;
  list.style.left = `${Math.max(8, Math.min(window.innerWidth - lw - 8, r.left))}px`;
  list.style.top = `${r.bottom + lh + 8 > window.innerHeight ? Math.max(8, r.top - lh - 6) : r.bottom + 6}px`;
  anchor.setAttribute('aria-expanded', 'true');
  const onDown = (e: PointerEvent): void => { if (!list.contains(e.target as Node) && !anchor.contains(e.target as Node)) close(); };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(); anchor.focus({ preventScroll: true }); return; }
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
    if (openPick === handle) openPick = null;
  }
  window.addEventListener('pointerdown', onDown, true);
  window.addEventListener('keydown', onKey, true);
  (buttons.find((b, i) => items[i]?.checked === true && !b.disabled) ?? buttons.find((b) => !b.disabled))?.focus();
  const handle = { close };
  openPick = handle;
  return handle;
}

/** A button that shows a current choice and opens `pickMenu` (`lead` is a swatch or emblem shown before the label). */
export function pickButton(o: { act: string; label: string; title: string; cls?: string; onOpen: (anchor: HTMLButtonElement) => void }): { el: HTMLButtonElement; set(label: string, lead?: Node | null, disabled?: boolean): void } {
  const lead = h('span', { class: 'sh-pickbtn__lead' });
  const text = h('span', { class: 'sh-pickbtn__label', text: o.label });
  const el = h('button', { type: 'button', class: `sh-pickbtn ${o.cls ?? ''}`.trim(), 'data-act': o.act, title: o.title, 'aria-haspopup': 'menu', 'aria-expanded': 'false' }, lead, text,
    h('span', { class: 'sh-pickbtn__chev', 'aria-hidden': 'true' }));
  el.addEventListener('click', () => { if (!el.disabled) o.onOpen(el); });
  return {
    el,
    set: (label, l = null, disabled = false) => { text.textContent = label; lead.replaceChildren(...(l === null ? [] : [l])); lead.hidden = l === null; el.disabled = disabled; },
  };
}
