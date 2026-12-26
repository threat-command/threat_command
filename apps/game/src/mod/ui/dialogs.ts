// In-page dialogs and toasts (plan 4: every restore confirms when Settings says so, and can be undone). Confirm, prompt, and a toast with an optional
// action (Undo). Focus moves into a dialog and back to where it was; Escape cancels; Enter confirms.
import { btn, h, icon } from './dom';
import type { Child } from './dom';

export interface ConfirmOpts {
  title: string;
  body: Child | Child[];
  confirm: string;
  tone?: 'danger' | 'primary';
  /** A box under the text (Reset unit: "Also reset ... for all N users"); its state comes back with the answer. */
  check?: { label: string; checked: boolean };
  /** `data-act` of the confirm button. */
  act?: string;
}

let open: HTMLElement | null = null;

/** A button with the key that does the same (its tooltip shows it). */
const keyed = (b: HTMLButtonElement, key: string): HTMLButtonElement => { b.dataset.key = key; return b; };

function trap(wrap: HTMLElement, dialog: HTMLElement, onCancel: () => void, onConfirm: (() => void) | null): void {
  wrap.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onCancel(); return; }
    if (e.key === 'Enter' && onConfirm !== null && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); e.stopPropagation(); onConfirm(); return; }
    if (e.key === 'Tab') {
      const items = [...dialog.querySelectorAll<HTMLElement>('button, input, [tabindex]:not([tabindex="-1"])')].filter((x) => !x.hasAttribute('disabled'));
      if (items.length === 0) return;
      const first = items[0] as HTMLElement;
      const last = items[items.length - 1] as HTMLElement;
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });
  wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) onCancel(); });
}

/** Resolves `{ ok, checked }`; `ok` is false on Cancel, Escape or a click outside. */
export function confirmDialog(o: ConfirmOpts): Promise<{ ok: boolean; checked: boolean }> {
  open?.remove();
  const before = document.activeElement as HTMLElement | null;
  return new Promise((resolve) => {
    const box = o.check ? h('input', { type: 'checkbox', 'data-act': 'confirm-check' }) as HTMLInputElement : null;
    if (box && o.check) box.checked = o.check.checked;
    const done = (ok: boolean): void => { wrap.remove(); open = null; before?.focus?.(); resolve({ ok, checked: box?.checked ?? false }); };
    const ok = btn({ label: o.confirm, cls: o.tone === 'primary' ? 'primary lg' : 'danger-solid lg', act: o.act ?? 'confirm-ok', title: `Yes: ${o.title.replace(/\?$/, '')}`, onClick: () => done(true) });
    ok.dataset.key = 'Enter';
    const cancel = btn({ label: 'Cancel', cls: 'lg', act: 'confirm-cancel', title: 'No: close and change nothing', onClick: () => done(false) });
    cancel.dataset.key = 'Esc';
    const titleId = `md-dlg-${Math.random().toString(36).slice(2)}`;
    const dialog = h('div', { class: 'md-dialog', role: 'alertdialog', 'aria-modal': 'true', 'aria-labelledby': titleId },
      h('h2', { class: 'md-dialog-title', id: titleId }, o.tone === 'primary' ? null : icon('warning'), o.title),
      h('div', { class: 'md-dialog-body' }, ...(Array.isArray(o.body) ? o.body : [o.body])),
      box && o.check ? h('label', { class: 'md-dialog-check' }, box, h('span', { text: o.check.label })) : null,
      h('div', { class: 'md-dialog-actions' }, cancel, ok));
    const wrap = h('div', { class: 'md-dialog-wrap' }, dialog);
    trap(wrap, dialog, () => done(false), () => done(true));
    document.body.append(wrap);
    open = wrap;
    ok.focus();
  });
}

export interface PromptOpts {
  title: string;
  label: string;
  value: string;
  confirm: string;
  /** A message when the text cannot be used, or null. */
  check?: (text: string) => string | null;
  act?: string;
}

/** Resolves the text, or null on Cancel. */
export function promptDialog(o: PromptOpts): Promise<string | null> {
  open?.remove();
  const before = document.activeElement as HTMLElement | null;
  return new Promise((resolve) => {
    const id = `md-prompt-${Math.random().toString(36).slice(2)}`;
    const input = h('input', { id, type: 'text', value: o.value, spellcheck: 'false', autocomplete: 'off', 'data-act': 'prompt-input' }) as HTMLInputElement;
    const err = h('div', { class: 'md-dialog-error', role: 'alert' });
    const done = (v: string | null): void => { wrap.remove(); open = null; before?.focus?.(); resolve(v); };
    const submit = (): void => {
      const msg = o.check?.(input.value) ?? (input.value.trim() === '' ? 'Enter a name.' : null);
      if (msg !== null) { err.textContent = msg; input.focus(); return; }
      done(input.value.trim());
    };
    const dialog = h('div', { class: 'md-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': `${id}-t` },
      h('h2', { class: 'md-dialog-title', id: `${id}-t`, text: o.title }),
      h('div', { class: 'md-dialog-field' }, h('label', { for: id, text: o.label }), input, err),
      h('div', { class: 'md-dialog-actions' }, keyed(btn({ label: 'Cancel', cls: 'lg', act: 'prompt-cancel', title: 'Close and change nothing', onClick: () => done(null) }), 'Esc'),
        keyed(btn({ label: o.confirm, cls: 'primary lg', act: o.act ?? 'prompt-ok', title: `${o.confirm} with this ${o.label.toLowerCase()}`, onClick: submit }), 'Enter')));
    const wrap = h('div', { class: 'md-dialog-wrap' }, dialog);
    trap(wrap, dialog, () => done(null), null);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
    document.body.append(wrap);
    open = wrap;
    input.focus();
    input.select();
  });
}

let toastHost: HTMLElement | null = null;

export interface ToastOpts { tone?: 'info' | 'error'; action?: { label: string; run: () => void }; ms?: number }

/** A short message over the status bar; with an action (Undo) it stays 9 s, else 5 s. */
export function toast(text: string, o: ToastOpts = {}): void {
  if (toastHost === null || !toastHost.isConnected) {
    toastHost = h('div', { class: 'md-toasts', role: 'status', 'aria-live': 'polite' });
    document.body.append(toastHost);
  }
  const el = h('div', { class: `md-toast${o.tone === 'error' ? ' error' : ''}`, 'data-toast': o.tone ?? 'info' }, h('span', { class: 'md-toast-text', text }));
  if (o.action) {
    const act = o.action;
    el.append(h('button', { type: 'button', class: 'md-toast-act', 'data-act': 'toast-action', title: `${act.label}: ${text.replace(/\.$/, '')}`, text: act.label, onclick: () => { el.remove(); act.run(); } }));
  }
  toastHost.append(el);
  while (toastHost.children.length > 3) toastHost.firstElementChild?.remove();
  setTimeout(() => el.remove(), o.ms ?? (o.action ? 9000 : 5000));
}

/** True while a dialog is up (the page's keyboard shortcuts stand down). */
export const dialogOpen = (): boolean => open !== null && open.isConnected;
