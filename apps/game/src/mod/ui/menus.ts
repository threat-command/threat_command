// In-page popovers and menus (plan 7 items 21, 25, 44 and 61). Never a native menu: a right-click menu or a native <select> popup blocks the shared browser
// for automation (rule 5 of the agent browser) and looks foreign. One popover is open at a time; a click outside, Escape or a choice closes it.
import { h, icon } from './dom';
import type { Child } from './dom';
import type { IconName } from './icons';

export interface MenuItem {
  label: string;
  icon?: IconName;
  meta?: string;
  tone?: 'danger';
  act?: string;
  disabled?: boolean;
  /** What choosing it does: its tooltip (else its label and meta). */
  title?: string;
  onSelect: () => void;
}

let current: { el: HTMLElement; anchor: HTMLElement; onClose?: () => void } | null = null;

export function closePopover(): boolean {
  if (current === null) return false;
  const c = current;
  current = null;
  c.el.remove();
  c.anchor.setAttribute('aria-expanded', 'false');
  c.onClose?.();
  return true;
}

export const popoverOpen = (): boolean => current !== null;

document.addEventListener('mousedown', (e) => {
  if (current === null) return;
  const t = e.target as Node;
  if (current.el.contains(t) || current.anchor.contains(t)) return;
  closePopover();
}, true);

/**
 * Opens `content` under `anchor` (whose parent must be `.md-pop-anchor`). A second call on the same anchor closes it (a toggle). `align` left opens to the
 * right of the anchor's left edge; the default opens to the left of its right edge, clamped to the window.
 */
export function openPopover(anchor: HTMLElement, content: Child | Child[], o: { width?: number; maxHeight?: number; align?: 'left' | 'right'; label: string; onClose?: () => void }): HTMLElement | null {
  if (current?.anchor === anchor) { closePopover(); return null; }
  closePopover();
  const el = h('div', { class: `md-pop md-scroll${o.align === 'left' ? ' left' : ''}`, role: 'dialog', 'aria-label': o.label });
  if (o.width) el.style.width = `${o.width}px`;
  if (o.maxHeight) { el.style.maxHeight = `${o.maxHeight}px`; el.style.overflowY = 'auto'; }
  for (const k of Array.isArray(content) ? content : [content]) if (k !== null && k !== undefined && k !== false) el.append(k);
  el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePopover(); anchor.focus(); } });
  (anchor.parentElement ?? document.body).append(el);
  anchor.setAttribute('aria-expanded', 'true');
  current = { el, anchor, ...(o.onClose ? { onClose: o.onClose } : {}) };
  // keep it on screen: a popover that would leave the window on the left opens from the anchor's left instead
  const r = el.getBoundingClientRect();
  if (r.left < 8) { el.classList.add('left'); }
  if (el.getBoundingClientRect().right > window.innerWidth - 8) { el.style.left = 'auto'; el.style.right = '0'; el.classList.remove('left'); }
  return el;
}

/** A menu of actions as a popover; the first item takes focus. */
export function openMenu(anchor: HTMLElement, items: readonly MenuItem[], o: { title?: string; width?: number; align?: 'left' | 'right'; label: string }): void {
  const buttons = items.map((it) => {
    const b = h('button', { type: 'button', class: `md-pop-item${it.tone === 'danger' ? ' danger' : ''}`, role: 'menuitem', 'data-act': it.act, disabled: it.disabled === true, title: it.title ?? (it.meta ? `${it.label} (${it.meta})` : it.label) },
      it.icon ? icon(it.icon) : null, h('span', { text: it.label }), it.meta ? h('span', { class: 'md-pop-meta', text: it.meta }) : null);
    b.addEventListener('click', () => { closePopover(); it.onSelect(); });
    return b;
  });
  const el = openPopover(anchor, [o.title ? h('div', { class: 'md-pop-title', text: o.title }) : null, h('div', { role: 'menu' }, ...buttons)], { width: o.width ?? 220, label: o.label, ...(o.align ? { align: o.align } : {}) });
  if (el !== null) buttons.find((b) => !b.disabled)?.focus();
}
