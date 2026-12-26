// The category picker: a popover with type-to-filter, arrow keys and Enter. Never a native <select> (one click to open, and a
// native menu blocks browser automation).
import { icon } from './icons';

export interface PickOption {
  category: string;
  subcategory?: string;
  label: string;
  sub?: string;
  group: string;
  hint?: string;
  current?: boolean;
}

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

let open: { close: () => void } | null = null;

export const pickerOpen = (): boolean => open !== null;
export const closePicker = (): void => open?.close();

/** Shows the picker near `anchor` (or near the top of the screen). Calls `onPick` once, or nothing when dismissed. */
export function openPicker(options: PickOption[], title: string, anchor: DOMRect | null, onPick: (o: PickOption) => void, onClose?: () => void): void {
  closePicker();
  const scrim = document.createElement('div');
  scrim.className = 'scrim';
  scrim.style.background = 'transparent';
  const pop = document.createElement('div');
  pop.className = 'pop';
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', title);
  pop.innerHTML = `<label class="pin">${icon('search')}<input type="text" placeholder="${esc(title)}" aria-label="${esc(title)}" autocomplete="off" spellcheck="false"></label>
    <div class="plist scroll" role="listbox"></div>
    <div class="pfoot">↑↓ choose · Enter move · Esc cancel</div>`;
  document.body.append(scrim, pop);
  const input = pop.querySelector('input')!;
  const list = pop.querySelector<HTMLDivElement>('.plist')!;
  let shown: PickOption[] = options;
  let hl = Math.max(0, options.findIndex((o) => o.current));

  const render = (): void => {
    let html = '';
    let group = '';
    shown.forEach((o, i) => {
      if (o.group !== group) { group = o.group; html += `<div class="pgroup">${esc(group)}</div>`; }
      html += `<button type="button" class="popt${i === hl ? ' hl' : ''}${o.current ? ' cur' : ''}" role="option" aria-selected="${i === hl}" data-i="${i}">
        <span>${esc(o.label)}${o.sub ? ` <span class="sub">› ${esc(o.sub)}</span>` : ''}</span>${o.hint ? `<span class="hint">${esc(o.hint)}</span>` : ''}</button>`;
    });
    list.innerHTML = html || '<div class="pgroup">Nothing matches</div>';
    list.querySelector('.hl')?.scrollIntoView({ block: 'nearest' });
  };
  const filter = (): void => {
    const tokens = input.value.toLowerCase().split(/\s+/).filter(Boolean);
    shown = tokens.length ? options.filter((o) => { const hay = `${o.group} ${o.label} ${o.sub ?? ''} ${o.category} ${o.subcategory ?? ''}`.toLowerCase(); return tokens.every((t) => hay.includes(t)); }) : options;
    hl = tokens.length ? 0 : Math.max(0, shown.findIndex((o) => o.current));
    render();
  };
  const close = (): void => {
    scrim.remove();
    pop.remove();
    document.removeEventListener('keydown', onKey, true);
    open = null;
    onClose?.();
  };
  const pick = (i: number): void => {
    const o = shown[i];
    if (!o) return;
    close();
    onPick(o);
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      if (shown.length) hl = (hl + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length;
      render();
      return;
    }
    if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); pick(hl); return; }
    e.stopPropagation(); // typing belongs to the picker, not the page's shortcuts
  };
  document.addEventListener('keydown', onKey, true);
  input.addEventListener('input', filter);
  list.addEventListener('mousemove', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('.popt');
    if (!b) return;
    const i = Number(b.dataset.i);
    if (i !== hl) { hl = i; list.querySelectorAll('.popt').forEach((x, j) => x.classList.toggle('hl', j === hl)); }
  });
  list.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('.popt');
    if (b) pick(Number(b.dataset.i));
  });
  scrim.addEventListener('pointerdown', (e) => { e.preventDefault(); close(); });

  // place it under the anchor, or above it when there is no room, inside the viewport
  const w = Math.min(330, window.innerWidth - 24);
  const h = 460;
  let left = anchor ? anchor.left : (window.innerWidth - w) / 2;
  let top = anchor ? anchor.bottom + 6 : Math.max(60, window.innerHeight * 0.16);
  if (anchor && top + h > window.innerHeight - 12 && anchor.top - h - 6 > 12) top = anchor.top - h - 6;
  left = Math.max(12, Math.min(left, window.innerWidth - w - 12));
  top = Math.max(12, Math.min(top, window.innerHeight - 200));
  pop.style.left = `${left}px`;
  pop.style.top = `${top}px`;
  render();
  input.focus();
  open = { close };
}
