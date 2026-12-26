// The hover tooltips of the 2050 game and the mod app (solar.io, 2026-11-13: "Everywhere there is a button, there should be a hover tooltip"). Every button says what it does in its
// `title`, and its key, when it has one, in `data-key` ("F10", "Esc or F10", "Ctrl+1"). One themed plate shows them: sooner than the browser's own tooltip (which waits about a
// second and a half, and which solar.io did not wait for), in the theme's face and colours, with the key as key caps. While it shows, the element's `title` is held in `data-tip-held`
// so the browser does not draw its own on top; it comes back when the pointer leaves. Without this layer (a test, the Zero Hour game) the `title` is the tooltip as before.
//
// The control bar's command buttons keep their own richer tooltip (controlBar.ts `cb-tip`: cost, time, strong and weak against); they carry no `title`, so this layer leaves them be.
import { keyParts } from '@threat-command/client/ui/helpKeys';
import './tooltip.css';

/** The wait before the first tooltip shows. */
export const TIP_DELAY_MS = 380;
/** For this long after a tooltip hides, the next one shows at once (moving along a row of buttons reads each one without waiting again). */
export const TIP_WARM_MS = 700;

const HELD = 'data-tip-held';
/** A label put on a button for screen readers while its `title` is held (one that had neither text nor a label of its own). */
const LENT = 'data-tip-lent';

/** What an element's tooltip says: its words and its key label, or null when it has none. Reads the held `title` while the tooltip shows. */
export function tipOf(el: Element): { text: string; key: string | null } | null {
  const text = (el.getAttribute('title') ?? el.getAttribute(HELD) ?? '').trim();
  if (text === '') return null;
  const key = el.getAttribute('data-key')?.trim() ?? '';
  return { text, key: key === '' ? null : key };
}

/** Sets an element's tooltip: what it does, and its key label (null: none). */
export function setTip(el: Element, text: string, key: string | null = null): void {
  if (el.hasAttribute(HELD)) el.setAttribute(HELD, text); else el.setAttribute('title', text);
  if (key === null || key === '') el.removeAttribute('data-key'); else el.setAttribute('data-key', key);
}

/** The nearest element at or above `t` that carries a tooltip. */
function tipped(t: EventTarget | null): HTMLElement | SVGElement | null {
  if (!(t instanceof Element)) return null;
  const el = t.closest<HTMLElement>('[title], [data-tip-held]');
  return el !== null && tipOf(el) !== null ? el : null;
}

export interface Tooltips {
  /** The plate. */
  readonly el: HTMLElement;
  /** The element whose tooltip shows, if any (QA). */
  readonly showing: Element | null;
  /** Shows `target`'s tooltip at once (QA and keyboard focus). */
  show(target: Element): void;
  hide(): void;
  dispose(): void;
}

let installed: Tooltips | null = null;

/**
 * Puts the tooltip layer on the page (once; a second call returns the first). `doc` is the page; `cls` names a theme class for the plate (the mod app's look is its own).
 */
export function installTooltips(doc: Document = document, cls = ''): Tooltips {
  if (installed !== null) return installed;
  const win = doc.defaultView ?? window;
  const el = doc.createElement('div');
  el.className = `ui-tip${cls === '' ? '' : ` ${cls}`}`;
  el.id = 'ui-tip';
  el.setAttribute('role', 'tooltip');
  el.hidden = true;
  const text = doc.createElement('div');
  text.className = 'ui-tip__text';
  const keys = doc.createElement('div');
  keys.className = 'ui-tip__keys';
  el.append(text, keys);
  doc.body.append(el);

  let target: HTMLElement | SVGElement | null = null;
  let timer = 0;
  let watch = 0;
  let hiddenAt = -Infinity;
  /** Where the pointer came onto the current target: a button rebuilt under a still pointer (the power tiles redraw as they recharge) is found again there. */
  let at: { x: number; y: number } | null = null;
  const titles = new MutationObserver(() => {
    // the page wrote a new `title` on the element under the pointer (a countdown, a state): hold it again and show the new words
    if (target === null) return;
    const now = target.getAttribute('title');
    if (now !== null) { target.setAttribute(HELD, now); target.removeAttribute('title'); }
    if (!el.hidden) paint(target);
  });

  const hold = (t: HTMLElement | SVGElement): void => {
    const title = t.getAttribute('title');
    if (title !== null) { t.setAttribute(HELD, title); t.removeAttribute('title'); }
    if (t.getAttribute('aria-label') === null && (t.textContent ?? '').trim() === '') { t.setAttribute('aria-label', t.getAttribute(HELD) ?? ''); t.setAttribute(LENT, ''); }
    titles.observe(t, { attributes: true, attributeFilter: ['title'] });
  };
  const release = (t: HTMLElement | SVGElement): void => {
    titles.disconnect();
    const held = t.getAttribute(HELD);
    if (held !== null && t.getAttribute('title') === null) t.setAttribute('title', held);
    t.removeAttribute(HELD);
    if (t.hasAttribute(LENT)) { t.removeAttribute('aria-label'); t.removeAttribute(LENT); }
    if (t.getAttribute('aria-describedby') === el.id) t.removeAttribute('aria-describedby');
  };

  function paint(t: Element): void {
    const tip = tipOf(t);
    if (tip === null) { hide(); return; }
    text.textContent = tip.text;
    keys.replaceChildren(...(tip.key === null ? [] : keyParts(tip.key).map((p) => {
      if (!p.key) { const s = doc.createElement('span'); s.textContent = p.text.trim(); return s; }
      const k = doc.createElement('kbd');
      k.textContent = p.text;
      return k;
    })));
    keys.hidden = tip.key === null;
    place(t);
  }

  /** Above the element, centred on it; below when there is no room above, or for a button of a dialog (`role="alertdialog"`); beside it (`data-tip-side="right"`) for a column at the screen's edge. Never off the page. */
  function place(t: Element): void {
    const r = t.getBoundingClientRect();
    el.style.left = '0px';
    el.style.top = '0px';
    const w = el.offsetWidth;
    const hgt = el.offsetHeight;
    const vw = win.innerWidth;
    const vh = win.innerHeight;
    const gap = 8;
    // a dialog's buttons sit under its words: a tooltip above them would cover what the person is being asked to read
    const side = t.getAttribute('data-tip-side') ?? t.closest('[data-tip-side]')?.getAttribute('data-tip-side') ?? (t.closest('[role="alertdialog"]') === null ? null : 'below');
    let x: number;
    let y: number;
    if (side === 'right' && r.right + gap + w <= vw - gap) {
      x = r.right + gap;
      y = r.top + r.height / 2 - hgt / 2;
      el.dataset.side = 'right';
    } else {
      x = r.left + r.width / 2 - w / 2;
      const above = r.top - gap - hgt;
      const below = r.bottom + gap;
      const up = side === 'below' ? false : above >= gap || below + hgt > vh - gap;
      y = up ? above : below;
      el.dataset.side = up ? 'above' : 'below';
    }
    el.style.left = `${Math.round(Math.max(gap, Math.min(vw - w - gap, x)))}px`;
    el.style.top = `${Math.round(Math.max(gap, Math.min(vh - hgt - gap, y)))}px`;
  }

  function show(t: Element): void {
    const node = t as HTMLElement | SVGElement;
    if (target !== null && target !== node) release(target);
    if (target !== node) hold(node);
    target = node;
    el.hidden = false;
    paint(node);
    node.setAttribute('aria-describedby', el.id);
    win.clearInterval(watch);
    // the element left the page (the bar and the setup rebuild their buttons): the one drawn in its place under the pointer takes over, else the tooltip goes; one that moved is followed
    watch = win.setInterval(() => {
      if (target !== null && target.isConnected) { place(target); return; }
      const next = at === null ? null : tipped(doc.elementFromPoint(at.x, at.y));
      if (next === null || el.hidden) { hide(); return; }
      if (target !== null) release(target);
      target = null;
      show(next);
    }, 200);
  }

  function hide(): void {
    win.clearTimeout(timer);
    win.clearInterval(watch);
    if (target !== null) release(target);
    if (!el.hidden) hiddenAt = performance.now();
    target = null;
    at = null;
    el.hidden = true;
  }

  const onOver = (e: Event): void => {
    const t = tipped(e.target);
    if (t === target) return;
    if (t === null) { hide(); return; }
    win.clearTimeout(timer);
    // hold the title now, so the browser's own tooltip never starts its clock
    if (target !== null) release(target);
    target = t;
    at = { x: (e as PointerEvent).clientX, y: (e as PointerEvent).clientY };
    hold(t);
    const warm = !el.hidden || performance.now() - hiddenAt < TIP_WARM_MS;
    el.hidden = true;
    timer = win.setTimeout(() => {
      if (target !== t) return;
      if (t.isConnected) { show(t); return; }
      // rebuilt while the pointer waited (a recharging power tile redraws every second): the one drawn in its place takes over
      const next = at === null ? null : tipped(doc.elementFromPoint(at.x, at.y));
      release(t);
      target = null;
      if (next === null) { at = null; return; }
      show(next);
    }, warm ? 0 : TIP_DELAY_MS);
  };
  const onOut = (e: Event): void => {
    if (target === null) return;
    const to = (e as PointerEvent).relatedTarget;
    if (to instanceof Node && target.contains(to)) return;
    if (tipped(to) === null) hide();
  };
  // a keyboard user gets the tooltip of the control that takes the focus
  const onFocus = (e: Event): void => {
    const t = tipped(e.target);
    if (t === null || !(e.target instanceof Element) || !e.target.matches(':focus-visible')) return;
    win.clearTimeout(timer);
    show(t);
  };
  const onBlur = (e: Event): void => { if (target !== null && e.target === target) hide(); };
  const off = (): void => hide();
  const onKey = (e: KeyboardEvent): void => { if (e.key === 'Escape' || target === null || !(doc.activeElement === target)) hide(); };

  doc.addEventListener('pointerover', onOver, true);
  doc.addEventListener('pointerout', onOut, true);
  doc.addEventListener('focusin', onFocus, true);
  doc.addEventListener('focusout', onBlur, true);
  doc.addEventListener('pointerdown', off, true);
  doc.addEventListener('wheel', off, { capture: true, passive: true });
  doc.addEventListener('keydown', onKey, true);
  win.addEventListener('blur', off);

  installed = {
    el,
    get showing() { return el.hidden ? null : target; },
    show,
    hide,
    dispose: () => {
      hide();
      doc.removeEventListener('pointerover', onOver, true);
      doc.removeEventListener('pointerout', onOut, true);
      doc.removeEventListener('focusin', onFocus, true);
      doc.removeEventListener('focusout', onBlur, true);
      doc.removeEventListener('pointerdown', off, true);
      doc.removeEventListener('wheel', off, true);
      doc.removeEventListener('keydown', onKey, true);
      win.removeEventListener('blur', off);
      el.remove();
      installed = null;
    },
  };
  return installed;
}

/** The buttons of a page that have no tooltip: QA's check of a screen in the browser (`window.__tips.missing()` on a dev build), and the shape of the unit tests' walk. */
export const BUTTON_SELECTOR = 'button, [role="button"], a[href], [role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"], [role="radio"], [role="switch"], [role="tab"], [role="option"], input[type="checkbox"], summary';

/** A control with a tooltip of its own: a `title`, or one of the control bar's buttons, whose tooltip is its own plate. */
export const hasTip = (el: Element): boolean => tipOf(el) !== null || el.classList.contains('cb-btn');

/** The controls on screen with no tooltip, each as a short description (QA: `window.__tips.missing()` in a dev build lists them for the screen that is up). */
export function missingTips(root: ParentNode = document): string[] {
  const out: string[] = [];
  for (const el of root.querySelectorAll(BUTTON_SELECTOR)) {
    if (hasTip(el) || el.closest('[hidden]') !== null) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;
    const act = el.getAttribute('data-act');
    out.push(`${el.tagName.toLowerCase()}${el.id === '' ? '' : `#${el.id}`}${act === null ? `.${[...el.classList].join('.')}` : `[data-act=${act}]`} "${(el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 40)}"`);
  }
  return out;
}
